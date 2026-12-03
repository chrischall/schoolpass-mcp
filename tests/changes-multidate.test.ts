import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { McpToolError } from '@chrischall/mcp-utils';
import type { CallToolResult } from '@modelcontextprotocol/server';
import { createTestHarness, parseToolResult, type TestHarness } from '@chrischall/mcp-utils/test';
import { parseFenced } from './_fence.js';
import type { SchoolPassClient } from '../src/client.js';
import { normalizeActivities, type Activity } from '../src/activities.js';
import { AdType, ENDPOINTS, SchoolPassApiError, SchoolPassTimeoutError, StudentChangeType } from '../src/protocol.js';
import { MAX_DATES, expandDates, registerChangeTools } from '../src/tools/changes.js';

// Invented names only, never a real record.
const STUDENTS = [
  { id: 11278, firstName: 'Ava', lastName: 'Example', gradeId: 3 },
  { id: 1, firstName: 'Ben', lastName: 'Example', gradeId: 1 },
];

/** The 11-activity list from the live capture (redacted). */
const ELEVEN: Activity[] = normalizeActivities(
  (JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', 'activities-11.json'), 'utf8')) as { data: unknown[] })
    .data,
);
const HOSA = 8896; // Thursdays, 2026-09-23 … 2027-06-04
const STRINGS = 8311; // Tuesdays, 2026-09-15 … 2026-12-08
const CROSS_COUNTRY = 8486; // Mon–Fri, 2026-08-25 … 2027-10-15

const saved = process.env.MCP_CONFIRM_MODE;
afterEach(() => {
  if (saved === undefined) delete process.env.MCP_CONFIRM_MODE;
  else process.env.MCP_CONFIRM_MODE = saved;
});

interface PhaseOne {
  status: string;
  confirmToken: string;
  preview: Record<string, any>;
}

interface Entry {
  timestamp: string;
  isDefault: boolean;
  changeId: number | null;
  changeSeriesId: number | null;
  studentChangeType: number;
  adType: number;
  moveToId: number | null;
  description?: string;
}

const at = (date: string, e: Omit<Entry, 'timestamp'>): Entry => ({ timestamp: `${date}T00:00:00`, ...e });
const defaultCarpool = (date: string): Entry =>
  at(date, { isDefault: true, changeId: null, changeSeriesId: null, studentChangeType: StudentChangeType.Carpool, adType: AdType.Departure, moveToId: 8553 });

/**
 * A stateful fake: a calendar store the submits write into (one entry per
 * POST on the body's single day, a fresh series id each), activities from the
 * live fixture, and a record of every calendar read's range.
 */
function fakeClient(opts: {
  initial?: Entry[];
  submit?: (body: Record<string, any>, n: number) => Promise<unknown> | undefined;
  onSubmit?: (body: Record<string, any>, store: Entry[], series: number) => void;
  calendarThrowsAfterSubmit?: boolean;
  cutoffs?: unknown;
  activities?: Activity[];
} = {}) {
  const store: Entry[] = [...(opts.initial ?? [])];
  const submits: Record<string, any>[] = [];
  const reads: { startDate: string; endDate: string }[] = [];
  let nextSeries = 90000;
  const client = {
    schoolCode: 1183,
    async getMemberId() {
      return 15348;
    },
    async getActivities(studentId: number) {
      return opts.activities ?? (studentId === 11278 ? ELEVEN : []);
    },
    async submitStudentChange(body: Record<string, any>) {
      submits.push(body);
      const scripted = opts.submit?.(body, submits.length);
      if (scripted) return scripted;
      const series = nextSeries++;
      const date = body.dateSet.startDate as string;
      store.push(
        at(date, {
          isDefault: false,
          changeId: series * 10,
          changeSeriesId: series,
          studentChangeType: body.changeType,
          adType: body.adType,
          moveToId: body.moveToId,
        }),
      );
      opts.onSubmit?.(body, store, series);
      return { success: true };
    },
    async get(path: string, query: Record<string, any> = {}) {
      if (path === ENDPOINTS.parentStudents) return STUDENTS;
      if (path === ENDPOINTS.cutoffTimes) return opts.cutoffs ?? [];
      reads.push({ startDate: query.startDate, endDate: query.endDate });
      if (opts.calendarThrowsAfterSubmit && submits.length > 0) throw new Error('SchoolPass API error: 503');
      return {
        dailyList: store.filter((e) => e.timestamp.slice(0, 10) >= query.startDate && e.timestamp.slice(0, 10) <= query.endDate),
      };
    },
  } as unknown as SchoolPassClient;
  return { client, submits, reads, store };
}

const TOOL = 'schoolpass_submit_dismissal_change';

async function harness(c: ReturnType<typeof fakeClient>) {
  return createTestHarness((s) => registerChangeTools(s, c.client));
}

async function phase1(h: TestHarness, args: Record<string, unknown>): Promise<PhaseOne> {
  const raw = await h.callTool(TOOL, args);
  expect(raw.isError, JSON.stringify(raw)).toBeFalsy();
  return parseToolResult<PhaseOne>(raw);
}

async function confirmed(h: TestHarness, args: Record<string, unknown>): Promise<CallToolResult> {
  const p = await phase1(h, args);
  return h.callTool(TOOL, { ...args, confirmToken: p.confirmToken });
}

const errorOf = (raw: CallToolResult) => parseToolResult<{ error: Record<string, any> }>(raw).error;
const textOf = (raw: CallToolResult) => (raw.content[0] as { text: string }).text;

const HOSA_THURSDAYS = [
  '2026-12-03', '2026-12-10', '2026-12-17', '2026-12-24', '2026-12-31',
  '2027-01-07', '2027-01-14', '2027-01-21', '2027-01-28',
  '2027-02-04', '2027-02-11', '2027-02-18', '2027-02-25',
  '2027-03-04', '2027-03-11', '2027-03-18', '2027-03-25',
  '2027-04-01', '2027-04-08', '2027-04-15', '2027-04-22', '2027-04-29',
  '2027-05-06', '2027-05-13', '2027-05-20', '2027-05-27',
];

describe('expandDates', () => {
  it('a single date is itself', () => {
    expect(expandDates({ date: '2026-12-03' })).toEqual(['2026-12-03']);
  });

  it('an explicit list is deduped and sorted', () => {
    expect(expandDates({ dates: ['2026-12-10', '2026-12-03', '2026-12-10'] })).toEqual(['2026-12-03', '2026-12-10']);
  });

  it('a weekly recurrence expands to every matching weekday in the span (inclusive)', () => {
    expect(expandDates({ start_date: '2026-12-03', end_date: '2027-05-27', days_of_week: ['thursday'] })).toEqual(
      HOSA_THURSDAYS,
    );
  });

  it('several weekdays, crossing a month', () => {
    expect(
      expandDates({ start_date: '2026-11-27', end_date: '2026-12-04', days_of_week: ['friday', 'monday'] }),
    ).toEqual(['2026-11-27', '2026-11-30', '2026-12-04']);
  });

  it('weekends expand too (sunday = ISO 7)', () => {
    expect(expandDates({ start_date: '2026-12-05', end_date: '2026-12-06', days_of_week: ['saturday', 'sunday'] })).toEqual(
      ['2026-12-05', '2026-12-06'],
    );
  });

  it('every_n_weeks counts weeks from the Monday-start week containing start_date', () => {
    // 2026-12-02 is a Wednesday: week 0 is Mon 11-30 … Sun 12-06, so Mon 11-30
    // is before the start and only Thu 12-03 qualifies; week 1 is skipped;
    // week 2 is 12-14 … 12-20; week 4 is 12-28 … 01-03.
    expect(
      expandDates({
        start_date: '2026-12-02',
        end_date: '2026-12-31',
        days_of_week: ['monday', 'thursday'],
        every_n_weeks: 2,
      }),
    ).toEqual(['2026-12-03', '2026-12-14', '2026-12-17', '2026-12-28', '2026-12-31']);
  });

  it('a start on a Sunday belongs to the week that began the Monday before', () => {
    // Sun 2026-12-06 is in week 0 (Mon 11-30); Mon 12-07 is week 1 (skipped);
    // Mon 12-14 is week 2.
    expect(
      expandDates({ start_date: '2026-12-06', end_date: '2026-12-14', days_of_week: ['sunday', 'monday'], every_n_weeks: 2 }),
    ).toEqual(['2026-12-06', '2026-12-14']);
  });

  it('returns more than MAX_DATES unchanged — the caller refuses them', () => {
    const out = expandDates({
      start_date: '2026-12-01',
      end_date: '2027-03-31',
      days_of_week: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'],
    });
    expect(out.length).toBeGreaterThan(MAX_DATES);
  });

  it.each([
    ['no mode at all', {}],
    ['date + dates', { date: '2026-12-03', dates: ['2026-12-10'] }],
    ['date + a recurrence', { date: '2026-12-03', start_date: '2026-12-01', end_date: '2026-12-31', days_of_week: ['monday'] }],
    ['dates + a recurrence', { dates: ['2026-12-03'], start_date: '2026-12-01', end_date: '2026-12-31', days_of_week: ['monday'] }],
    ['dates + every_n_weeks', { dates: ['2026-12-03'], every_n_weeks: 2 }],
    ['a recurrence without end_date', { start_date: '2026-12-01', days_of_week: ['monday'] }],
    ['a recurrence without days_of_week', { start_date: '2026-12-01', end_date: '2026-12-31' }],
    ['end_date before start_date', { start_date: '2026-12-31', end_date: '2026-12-01', days_of_week: ['monday'] }],
    ['a recurrence that produces no dates', { start_date: '2026-12-01', end_date: '2026-12-03', days_of_week: ['saturday'] }],
    ['an empty days_of_week', { start_date: '2026-12-01', end_date: '2026-12-31', days_of_week: [] }],
    ['an empty dates list', { dates: [] }],
  ])('refuses %s with an McpToolError explaining the modes', (_label, sel) => {
    expect(() => expandDates(sel as never)).toThrow(McpToolError);
  });

  it('the mode error names all three modes', () => {
    try {
      expandDates({ date: '2026-12-03', dates: ['2026-12-10'] });
      expect.unreachable();
    } catch (err) {
      const text = `${(err as Error).message} ${(err as McpToolError).hint ?? ''}`;
      expect(text).toMatch(/date\b/);
      expect(text).toMatch(/dates\b/);
      expect(text).toMatch(/start_date/);
      expect(text).toMatch(/days_of_week/);
    }
  });
});

describe('schoolpass_submit_dismissal_change — activity target', () => {
  it('resolves an activity by name to its id: moveToId 8896 in the body, named in the preview', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const args = { student_id: 11278, date: '2026-12-03', change_type: 'activity', activity: 'HOSA' };
    const p = await phase1(h, args);
    expect(p.preview.willSend.body).toMatchObject({ changeType: StudentChangeType.Activity, moveToId: HOSA });
    expect(p.preview.activity).toMatchObject({
      id: HOSA,
      name: 'HOSA',
      weekdays: ['Thursday'],
      span: { start: '2026-09-23', end: '2027-06-04' },
    });
    expect(p.preview.change).toMatchObject({ type: 'activity', moveToId: HOSA, moveToKind: 'activity id' });
    const res = parseFenced<{ submitted: boolean; verified: boolean }>(
      await h.callTool(TOOL, { ...args, confirmToken: p.confirmToken }),
    );
    expect(res).toMatchObject({ submitted: true, verified: true });
    expect(c.submits).toHaveLength(1);
    expect(c.submits[0]!.moveToId).toBe(HOSA);
    await h.close();
  });

  it('accepts a move_to_id that is on the student’s activity list', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const p = await phase1(h, { student_id: 11278, date: '2026-12-03', change_type: 'activity', move_to_id: HOSA });
    expect(p.preview.activity.name).toBe('HOSA');
    await h.close();
  });

  it('accepts move_to_id and activity together when they agree', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const p = await phase1(h, {
      student_id: 11278, date: '2026-12-03', change_type: 'activity', move_to_id: HOSA, activity: 'hosa',
    });
    expect(p.preview.willSend.body.moveToId).toBe(HOSA);
    await h.close();
  });

  it('refuses an activity that is not on the student’s list, naming the ones that are', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const raw = await h.callTool(TOOL, {
      student_id: 11278, date: '2026-12-03', change_type: 'activity', activity: 'Underwater Basket Weaving',
    });
    expect(raw.isError).toBe(true);
    expect(textOf(raw)).toMatch(/HOSA/);
    expect(c.submits).toHaveLength(0);
    await h.close();
  });

  it('refuses a move_to_id that is not one of the student’s activities, naming the ones that are', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const raw = await h.callTool(TOOL, { student_id: 11278, date: '2026-12-03', change_type: 'activity', move_to_id: 505 });
    expect(raw.isError).toBe(true);
    expect(textOf(raw)).toMatch(/505/);
    expect(textOf(raw)).toMatch(/HOSA/);
    expect(textOf(raw)).toMatch(/schoolpass_list_activities/);
    expect(c.submits).toHaveLength(0);
    await h.close();
  });

  it('refuses move_to_id and activity that disagree', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const raw = await h.callTool(TOOL, {
      student_id: 11278, date: '2026-12-03', change_type: 'activity', move_to_id: STRINGS, activity: 'HOSA',
    });
    expect(raw.isError).toBe(true);
    expect(textOf(raw)).toMatch(/disagree|does not match|different/i);
    expect(c.submits).toHaveLength(0);
    await h.close();
  });

  it('refuses an activity change with no target, pointing at schoolpass_list_activities', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const raw = await h.callTool(TOOL, { student_id: 11278, date: '2026-12-03', change_type: 'activity' });
    expect(raw.isError).toBe(true);
    expect(textOf(raw)).toMatch(/schoolpass_list_activities/);
    expect(c.submits).toHaveLength(0);
    await h.close();
  });

  it('refuses `activity` on a change that is not an activity change', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const raw = await h.callTool(TOOL, {
      student_id: 11278, date: '2026-12-03', change_type: 'carpool', move_to_id: 505, activity: 'HOSA',
    });
    expect(raw.isError).toBe(true);
    expect(textOf(raw)).toMatch(/activity/);
    expect(c.submits).toHaveLength(0);
    await h.close();
  });

  it('refuses a date outside the activity’s span before any token: OUTSIDE_ACTIVITY_SPAN', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const raw = await h.callTool(TOOL, {
      student_id: 11278,
      dates: ['2026-12-01', '2026-12-08', '2026-12-15', '2026-12-22'],
      change_type: 'activity',
      move_to_id: STRINGS,
    });
    expect(raw.isError).toBe(true);
    expect(JSON.stringify(raw)).not.toMatch(/confirmToken/);
    const err = errorOf(raw);
    expect(err.code).toBe('OUTSIDE_ACTIVITY_SPAN');
    expect(err.dates).toEqual(['2026-12-15', '2026-12-22']);
    expect(err.message).toMatch(/2026-12-08/);
    expect(c.submits).toHaveLength(0);
    await h.close();
  });

  it('refuses a single date outside the span too', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const raw = await h.callTool(TOOL, { student_id: 11278, date: '2026-12-15', change_type: 'activity', move_to_id: STRINGS });
    expect(errorOf(raw).code).toBe('OUTSIDE_ACTIVITY_SPAN');
    await h.close();
  });

  it('allows a date the activity does not meet on, but lists it as offSchedule with a warning', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const p = await phase1(h, {
      student_id: 11278, dates: ['2026-12-03', '2026-12-09'], change_type: 'activity', activity: 'HOSA',
    });
    expect(p.preview.offSchedule.dates).toEqual(['2026-12-09']);
    expect(p.preview.offSchedule.warning).toMatch(/Thursday/);
    await h.close();
  });

  it('flags offSchedule on the single-date path as well', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const p = await phase1(h, { student_id: 11278, date: '2026-12-09', change_type: 'activity', activity: 'HOSA' });
    expect(p.preview.offSchedule.dates).toEqual(['2026-12-09']);
    await h.close();
  });

  it('says (none) when the student has no activities at all', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const raw = await h.callTool(TOOL, { student_id: 1, date: '2026-12-03', change_type: 'activity', move_to_id: HOSA });
    expect(raw.isError).toBe(true);
    expect(textOf(raw)).toMatch(/\(none\)/);
    await h.close();
  });

  it('words offSchedule for several off days, and for an activity with no listed weekday', async () => {
    const c = fakeClient();
    let h = await harness(c);
    let p = await phase1(h, {
      student_id: 11278, dates: ['2026-12-03', '2026-12-08', '2026-12-09'], change_type: 'activity', activity: 'HOSA',
    });
    expect(p.preview.offSchedule.dates).toEqual(['2026-12-08', '2026-12-09']);
    expect(p.preview.offSchedule.warning).toMatch(/are not on those days/);
    await h.close();

    const noDays = { ...ELEVEN.find((a) => a.id === HOSA)!, daysOfWeek: [] };
    h = await harness(fakeClient({ activities: [noDays] }));
    p = await phase1(h, { student_id: 11278, date: '2026-12-03', change_type: 'activity', move_to_id: HOSA });
    expect(p.preview.offSchedule.warning).toMatch(/no listed weekday/);
    await h.close();
  });

  it('does not read activities for a student that is not this parent’s', async () => {
    const c = fakeClient();
    let activityReads = 0;
    const orig = c.client.getActivities.bind(c.client);
    (c.client as unknown as { getActivities: typeof orig }).getActivities = async (id: number) => {
      activityReads++;
      return orig(id);
    };
    const h = await harness(c);
    const raw = await h.callTool(TOOL, { student_id: 99999, date: '2026-12-03', change_type: 'activity', activity: 'HOSA' });
    expect(raw.isError).toBe(true);
    expect(activityReads).toBe(0);
    await h.close();
  });
});

describe('schoolpass_submit_dismissal_change — several dates', () => {
  const CARPOOL_DATES = { student_id: 11278, dates: ['2026-12-09', '2026-12-07', '2026-12-08'], change_type: 'carpool', move_to_id: 505 };

  it('previews EVERY date, reads the calendar once, and sends one POST per date after ONE confirmation', async () => {
    const c = fakeClient({ initial: ['2026-12-07', '2026-12-08', '2026-12-09'].map(defaultCarpool) });
    const h = await harness(c);
    const p = await phase1(h, CARPOOL_DATES);
    expect(c.reads).toEqual([{ startDate: '2026-12-07', endDate: '2026-12-09' }]);
    expect(p.preview.student).toEqual({ id: 11278, name: 'Ava Example' });
    expect(p.preview.dates).toEqual(['2026-12-07', '2026-12-08', '2026-12-09']);
    expect(p.preview.dateCount).toBe(3);
    expect(p.preview.warning).toBeUndefined(); // three or fewer: no warning
    expect(p.preview.existingChanges).toEqual([]);
    expect(p.preview.willSend).toMatchObject({ method: 'POST', endpoint: ENDPOINTS.studentChange, requests: 3 });
    expect(p.preview.willSend.query).toEqual({ schoolCode: 1183, parentMemberId: 15348 });
    expect(p.preview.willSend.bodies.map((b: any) => b.dateSet.startDate)).toEqual(['2026-12-07', '2026-12-08', '2026-12-09']);
    for (const b of p.preview.willSend.bodies) {
      expect(b.dateSet.startDate).toBe(b.dateSet.endDate); // single-day ranges only
      expect(b.modifiedBy).toBe(15348);
    }
    expect(c.submits).toHaveLength(0);

    const raw = await h.callTool(TOOL, { ...CARPOOL_DATES, confirmToken: p.confirmToken });
    expect(raw.isError).toBeFalsy();
    const res = parseFenced<Record<string, any>>(raw);
    expect(c.submits).toHaveLength(3);
    expect(c.submits.map((b) => b.dateSet.startDate)).toEqual(['2026-12-07', '2026-12-08', '2026-12-09']);
    expect(c.submits.every((b) => b.dateSet.endDate === b.dateSet.startDate)).toBe(true);
    expect(res.allVerified).toBe(true);
    expect(res.dates).toEqual([
      { date: '2026-12-07', status: 'verified' },
      { date: '2026-12-08', status: 'verified' },
      { date: '2026-12-09', status: 'verified' },
    ]);
    expect(res.unexpectedDates).toEqual([]);
    await h.close();
  });

  it('a recurrence previews a warning (first key) that counts and lists all 26 dates', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const args = {
      student_id: 11278, change_type: 'activity', activity: 'HOSA',
      start_date: '2026-12-03', end_date: '2027-05-27', days_of_week: ['thursday'],
    };
    const p = await phase1(h, args);
    expect(Object.keys(p.preview)[0]).toBe('warning');
    expect(p.preview.warning).toMatch(/26 separate changes/);
    for (const d of HOSA_THURSDAYS) expect(p.preview.warning).toContain(d);
    expect(p.preview.warning).toMatch(/Check every date before confirming/);
    expect(p.preview.dates).toEqual(HOSA_THURSDAYS);
    expect(p.preview.dateCount).toBe(26);
    expect(p.preview.willSend.requests).toBe(26);
    expect(p.preview.willSend.bodies).toHaveLength(26);
    expect(p.preview.offSchedule).toBeUndefined();
    expect(c.reads).toEqual([{ startDate: '2026-12-03', endDate: '2027-05-27' }]);
    await h.close();
  });

  it('every_n_weeks reaches the tool: a fortnightly recurrence previews every other week', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const p = await phase1(h, {
      student_id: 11278, change_type: 'absent',
      start_date: '2026-12-02', end_date: '2026-12-31', days_of_week: ['monday', 'thursday'], every_n_weeks: 2,
    });
    expect(p.preview.dates).toEqual(['2026-12-03', '2026-12-14', '2026-12-17', '2026-12-28', '2026-12-31']);
    expect(p.preview.warning).toMatch(/5 separate changes/);
    await h.close();
  });

  it('refuses mixed date modes before anything is read', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const raw = await h.callTool(TOOL, { ...CARPOOL_DATES, date: '2026-12-07' });
    expect(raw.isError).toBe(true);
    expect(textOf(raw)).toMatch(/start_date/);
    expect(c.reads).toHaveLength(0);
    expect(c.submits).toHaveLength(0);
    await h.close();
  });

  it('refuses no date at all', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const raw = await h.callTool(TOOL, { student_id: 11278, change_type: 'absent' });
    expect(raw.isError).toBe(true);
    expect(c.submits).toHaveLength(0);
    await h.close();
  });

  it('refuses more than 60 dates with TOO_MANY_DATES, suggesting a split', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const raw = await h.callTool(TOOL, {
      student_id: 11278, change_type: 'absent',
      start_date: '2026-12-01', end_date: '2027-03-31', days_of_week: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'],
    });
    expect(raw.isError).toBe(true);
    const err = errorOf(raw);
    expect(err.code).toBe('TOO_MANY_DATES');
    expect(err.count).toBeGreaterThan(60);
    expect(err.max).toBe(60);
    expect(err.suggestion).toMatch(/split/i);
    expect(c.reads).toHaveLength(0);
    await h.close();
  });

  it('lists existing changes on the same side that SchoolPass may replace, and dates already in place', async () => {
    const absentBoth = at('2026-12-08', {
      isDefault: false, changeId: 501, changeSeriesId: 50, studentChangeType: StudentChangeType.Absent, adType: AdType.Both, moveToId: null, description: 'Absent',
    });
    const alreadyThere = at('2026-12-09', {
      isDefault: false, changeId: 601, changeSeriesId: 60, studentChangeType: StudentChangeType.Carpool, adType: AdType.Departure, moveToId: 505,
    });
    const arrivalOnly = at('2026-12-07', {
      isDefault: false, changeId: 701, changeSeriesId: 70, studentChangeType: StudentChangeType.LateArrival, adType: AdType.Arrival, moveToId: null,
    });
    const offTarget = at('2026-12-10', {
      isDefault: false, changeId: 801, changeSeriesId: 80, studentChangeType: StudentChangeType.Absent, adType: AdType.Both, moveToId: null,
    });
    const c = fakeClient({ initial: [defaultCarpool('2026-12-07'), arrivalOnly, absentBoth, alreadyThere, offTarget] });
    const h = await harness(c);
    const p = await phase1(h, { ...CARPOOL_DATES, dates: ['2026-12-07', '2026-12-08', '2026-12-09'] });
    expect(p.preview.existingChanges).toEqual([
      expect.objectContaining({ date: '2026-12-08', changeSeriesId: 50, change: 'absent', side: 'both', description: 'Absent' }),
    ]);
    expect(p.preview.existingChangesNote).toMatch(/may replace/i);
    expect(p.preview.alreadyInPlace).toEqual(['2026-12-09']);
    await h.close();
  });

  it('binds the dates: a token minted for some dates does not submit others', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const p = await phase1(h, CARPOOL_DATES);
    const raw = await h.callTool(TOOL, {
      ...CARPOOL_DATES, dates: ['2026-12-07', '2026-12-08', '2026-12-10'], confirmToken: p.confirmToken,
    });
    expect(raw.isError).toBe(true);
    // The token's target names the dates, so other dates do not match it at all.
    const res = parseToolResult<{ status: string; dispatched: boolean; error: string }>(raw);
    expect(res).toMatchObject({ status: 'confirmation-rejected', dispatched: false, error: 'TOKEN_INVALID' });
    expect(c.submits).toHaveLength(0);
    await h.close();
  });

  it('binds every target day: a change appearing on any of them between preview and confirm is DRAFT_CHANGED', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const p = await phase1(h, CARPOOL_DATES);
    c.store.push(at('2026-12-09', {
      isDefault: false, changeId: 1, changeSeriesId: 1, studentChangeType: StudentChangeType.Absent, adType: AdType.Both, moveToId: null,
    }));
    const raw = await h.callTool(TOOL, { ...CARPOOL_DATES, confirmToken: p.confirmToken });
    expect(raw.isError).toBe(true);
    expect(parseFenced<{ error: string }>(raw).error).toBe('DRAFT_CHANGED');
    expect(c.submits).toHaveLength(0);
    await h.close();
  });

  it('a failure at date 3 RETURNS (not throws) what landed, what failed, and what was not sent', async () => {
    const c = fakeClient({
      submit: (_b, n) => (n === 3 ? Promise.reject(new SchoolPassApiError(500, ENDPOINTS.studentChange, 'boom')) : undefined),
    });
    const h = await harness(c);
    const args = { ...CARPOOL_DATES, dates: ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'] };
    const raw = await confirmed(h, args);
    expect(raw.isError).toBeFalsy();
    const res = parseFenced<Record<string, any>>(raw);
    expect(c.submits).toHaveLength(3);
    expect(res.dates.map((d: any) => d.status)).toEqual(['verified', 'verified', 'failed', 'not-sent', 'not-sent']);
    expect(res.submittedDates).toEqual(['2026-12-07', '2026-12-08']);
    expect(res.failed).toMatchObject({ date: '2026-12-09' });
    expect(res.failed.error).toMatch(/boom/);
    expect(res.notSent).toEqual(['2026-12-10', '2026-12-11']);
    expect(res.allVerified).toBe(false);
    expect(res.note).toMatch(/do not resubmit/i);
    expect(res.note).toMatch(/2026-12-10/);
    await h.close();
  });

  it('a failure at the FIRST date throws as before (nothing landed)', async () => {
    const c = fakeClient({
      submit: (_b, n) => (n === 1 ? Promise.reject(new SchoolPassApiError(400, ENDPOINTS.studentChange, 'nope')) : undefined),
    });
    const h = await harness(c);
    const raw = await confirmed(h, CARPOOL_DATES);
    expect(raw.isError).toBe(true);
    expect(c.submits).toHaveLength(1);
    await h.close();
  });

  it('a timeout marks that date unknown, stops, and leaves the rest not-sent', async () => {
    const c = fakeClient({
      submit: (_b, n) =>
        n === 2
          ? Promise.reject(new SchoolPassTimeoutError('https://x/api/studentchange', 30_000, new DOMException('t', 'TimeoutError')))
          : undefined,
    });
    const h = await harness(c);
    const raw = await confirmed(h, CARPOOL_DATES);
    expect(raw.isError).toBeFalsy();
    const res = parseFenced<Record<string, any>>(raw);
    expect(c.submits).toHaveLength(2);
    expect(res.dates.map((d: any) => d.status)).toEqual(['verified', 'unknown', 'not-sent']);
    expect(res.unknown).toMatchObject({ date: '2026-12-08' });
    expect(res.note).toMatch(/do not resubmit/i);
    await h.close();
  });

  it('a timeout at the first date is unknown too, not an error', async () => {
    const c = fakeClient({
      submit: (_b, n) =>
        n === 1 ? Promise.reject(new SchoolPassTimeoutError('https://x/api/studentchange', 30_000, new DOMException('t', 'TimeoutError'))) : undefined,
    });
    const h = await harness(c);
    const res = parseFenced<Record<string, any>>(await confirmed(h, CARPOOL_DATES));
    expect(res.dates.map((d: any) => d.status)).toEqual(['unknown', 'not-sent', 'not-sent']);
    expect(res.submittedDates).toEqual([]);
    await h.close();
  });

  it('a date SchoolPass accepted but the calendar does not show is unverified', async () => {
    const c = fakeClient({
      submit: (_b, n) => (n === 2 ? Promise.resolve({ success: true }) : undefined),
    });
    const h = await harness(c);
    const res = parseFenced<Record<string, any>>(await confirmed(h, CARPOOL_DATES));
    expect(res.dates.map((d: any) => d.status)).toEqual(['verified', 'unverified', 'verified']);
    expect(res.allVerified).toBe(false);
    await h.close();
  });

  it('never fails when the re-read throws after the POSTs landed', async () => {
    const c = fakeClient({ calendarThrowsAfterSubmit: true });
    const h = await harness(c);
    const raw = await confirmed(h, CARPOOL_DATES);
    expect(raw.isError).toBeFalsy();
    const res = parseFenced<Record<string, any>>(raw);
    expect(res.dates.map((d: any) => d.status)).toEqual(['unverified', 'unverified', 'unverified']);
    expect(res.readError).toMatch(/503/);
    expect(res.allVerified).toBe(false);
    expect(res.note).toMatch(/do not resubmit/i);
    await h.close();
  });

  it('flags new changes on dates that were NOT requested (server-side expansion tripwire)', async () => {
    // Simulates addmobilechange-style expansion: the POST for 12-03 also lands
    // the same series on later Thursdays, past the requested range.
    const c = fakeClient({
      onSubmit: (body, store, series) => {
        if (body.dateSet.startDate !== '2026-12-03') return;
        for (const d of ['2026-12-17', '2027-01-07']) {
          store.push(at(d, {
            isDefault: false, changeId: series * 10 + 1, changeSeriesId: series,
            studentChangeType: body.changeType, adType: body.adType, moveToId: body.moveToId,
          }));
        }
      },
    });
    const h = await harness(c);
    const res = parseFenced<Record<string, any>>(
      await confirmed(h, { student_id: 11278, dates: ['2026-12-03', '2026-12-10'], change_type: 'activity', activity: 'HOSA' }),
    );
    expect(res.unexpectedDates.map((u: any) => u.date)).toEqual(['2026-12-17', '2027-01-07']);
    expect(res.note).toMatch(/NOT requested/);
    await h.close();
  });

  it('does not flag a pre-existing series beyond the requested range as unexpected', async () => {
    const preExisting = at('2027-01-14', {
      isDefault: false, changeId: 3, changeSeriesId: 333, studentChangeType: StudentChangeType.Absent, adType: AdType.Both, moveToId: null,
    });
    const c = fakeClient({ initial: [preExisting] });
    const h = await harness(c);
    const res = parseFenced<Record<string, any>>(
      await confirmed(h, { student_id: 11278, dates: ['2026-12-03', '2026-12-10'], change_type: 'activity', activity: 'HOSA' }),
    );
    expect(res.unexpectedDates).toEqual([]);
    expect(res.allVerified).toBe(true);
    await h.close();
  });

  it('flags a new change inside the requested range on a date that was not requested', async () => {
    const c = fakeClient({
      onSubmit: (body, store) => {
        if (body.dateSet.startDate !== '2026-12-07') return;
        store.push(at('2026-12-08', {
          isDefault: false, changeId: 9, changeSeriesId: 12345, studentChangeType: StudentChangeType.Absent, adType: AdType.Both, moveToId: null,
        }));
      },
    });
    const h = await harness(c);
    const res = parseFenced<Record<string, any>>(await confirmed(h, { ...CARPOOL_DATES, dates: ['2026-12-07', '2026-12-09'] }));
    expect(res.unexpectedDates).toEqual([expect.objectContaining({ date: '2026-12-08', changeSeriesId: 12345 })]);
    await h.close();
  });

  it('extends the activity re-read to the activity’s end, capped at 200 days past the last date', async () => {
    const hosa = fakeClient();
    let h = await harness(hosa);
    await confirmed(h, { student_id: 11278, dates: ['2026-12-03', '2026-12-10'], change_type: 'activity', activity: 'HOSA' });
    expect(hosa.reads.at(-1)).toEqual({ startDate: '2026-12-03', endDate: '2027-06-04' });
    await h.close();

    const xc = fakeClient();
    h = await harness(xc);
    await confirmed(h, { student_id: 11278, dates: ['2026-12-01', '2026-12-02'], change_type: 'activity', move_to_id: CROSS_COUNTRY });
    expect(xc.reads.at(-1)).toEqual({ startDate: '2026-12-01', endDate: '2027-06-20' });
    await h.close();
  });

  it('checks the early-dismissal cutoff for EVERY date before any token', async () => {
    // Fridays close earlier than the rest of the week.
    const cutoffs = [1, 2, 3, 4, 5].map((day) => ({ day, earlyPickup: day === 5 ? '1:00 PM' : '2:10 PM' }));
    const c = fakeClient({ cutoffs });
    const h = await harness(c);
    const raw = await h.callTool(TOOL, {
      student_id: 11278, dates: ['2026-12-03', '2026-12-04'], change_type: 'early_dismissal', time_of_day: '14:00',
    });
    expect(raw.isError).toBe(true);
    expect(JSON.stringify(raw)).not.toMatch(/confirmToken/);
    const err = errorOf(raw);
    expect(err).toMatchObject({ code: 'EARLY_DISMISSAL_AFTER_CUTOFF', latestAllowed: '13:00', dates: ['2026-12-04'] });
    expect(c.submits).toHaveLength(0);
    await h.close();
  });

  it('reads each weekday’s cutoff once and names the strictest one when several dates are too late', async () => {
    const cutoffs = [1, 2, 3, 4, 5].map((day) => ({ day, earlyPickup: day === 5 ? '1:00 PM' : day === 4 ? '1:30 PM' : '2:10 PM' }));
    const c = fakeClient({ cutoffs });
    let cutoffReads = 0;
    const get = c.client.get.bind(c.client);
    (c.client as unknown as { get: typeof get }).get = async (path: string, q?: Record<string, unknown>) => {
      if (path === ENDPOINTS.cutoffTimes) cutoffReads++;
      return get(path, q as never);
    };
    const h = await harness(c);
    const raw = await h.callTool(TOOL, {
      student_id: 11278,
      dates: ['2026-12-03', '2026-12-04', '2026-12-10', '2026-12-11', '2026-12-07'],
      change_type: 'early_dismissal',
      time_of_day: '14:00',
    });
    const err = errorOf(raw);
    expect(err).toMatchObject({ code: 'EARLY_DISMISSAL_AFTER_CUTOFF', latestAllowed: '13:00' });
    expect(err.dates).toEqual(['2026-12-03', '2026-12-04', '2026-12-10', '2026-12-11']);
    expect(cutoffReads).toBe(3); // Mon, Thu, Fri — not once per date
    await h.close();
  });

  it('translates SchoolPass’s cutoff 400 on the first date, as for one date', async () => {
    const cutoffs = [1, 2, 3, 4, 5].map((day) => ({ day, earlyPickup: '2:10 PM' }));
    const c = fakeClient({
      cutoffs,
      submit: (_b, n) =>
        n === 1
          ? Promise.reject(new SchoolPassApiError(400, ENDPOINTS.studentChange, 'This change is after the cutoff time and will not be accepted. Please contact the school.'))
          : undefined,
    });
    const h = await harness(c);
    const raw = await confirmed(h, {
      student_id: 11278, dates: ['2026-12-03', '2026-12-04'], change_type: 'early_dismissal', time_of_day: '14:00',
    });
    expect(raw.isError).toBe(true);
    expect(errorOf(raw)).toMatchObject({ code: 'EARLY_DISMISSAL_AFTER_CUTOFF', requested: '14:00', latestAllowed: '14:10' });
    expect(c.submits).toHaveLength(1);
    await h.close();
  });

  it('a non-cutoff 400 on the first early-dismissal date is thrown untranslated', async () => {
    const c = fakeClient({
      submit: (_b, n) => (n === 1 ? Promise.reject(new SchoolPassApiError(400, ENDPOINTS.studentChange, 'Something else')) : undefined),
    });
    const h = await harness(c);
    const raw = await confirmed(h, {
      student_id: 11278, dates: ['2026-12-03', '2026-12-04'], change_type: 'early_dismissal', time_of_day: '14:00',
    });
    expect(raw.isError).toBe(true);
    expect(JSON.stringify(raw)).toMatch(/Something else/);
    expect(JSON.stringify(raw)).not.toMatch(/EARLY_DISMISSAL_AFTER_CUTOFF/);
    await h.close();
  });

  it('ignores pre-existing changes on unrequested days and entries with no date', async () => {
    const between = at('2026-12-08', {
      isDefault: false, changeId: 5, changeSeriesId: 555, studentChangeType: StudentChangeType.Absent, adType: AdType.Both, moveToId: null,
    });
    const undated = { ...between, timestamp: undefined, changeSeriesId: 556 } as unknown as Entry;
    const c = fakeClient({ initial: [between] });
    // An entry without a timestamp shows up in every read; it belongs to no date.
    const get = c.client.get.bind(c.client);
    (c.client as unknown as { get: typeof get }).get = async (path: string, q?: Record<string, unknown>) => {
      const out = (await get(path, q as never)) as { dailyList?: Entry[] };
      return path === ENDPOINTS.studentCalendar ? { dailyList: [...out.dailyList!, undated] } : out;
    };
    const h = await harness(c);
    const p = await phase1(h, { ...CARPOOL_DATES, dates: ['2026-12-07', '2026-12-09'] });
    expect(p.preview.existingChanges).toEqual([]);
    const res = parseFenced<Record<string, any>>(
      await h.callTool(TOOL, { ...CARPOOL_DATES, dates: ['2026-12-07', '2026-12-09'], confirmToken: p.confirmToken }),
    );
    expect(res.allVerified).toBe(true);
    expect(res.unexpectedDates).toEqual([]);
    await h.close();
  });

  it('lets an early dismissal within every date’s cutoff through to the preview', async () => {
    const cutoffs = [1, 2, 3, 4, 5].map((day) => ({ day, earlyPickup: '2:10 PM' }));
    const c = fakeClient({ cutoffs });
    const h = await harness(c);
    const p = await phase1(h, {
      student_id: 11278, dates: ['2026-12-03', '2026-12-04'], change_type: 'early_dismissal', time_of_day: '14:00',
    });
    expect(p.preview.dateCount).toBe(2);
    await h.close();
  });

  it('the confirmation message names every date', async () => {
    // MCP_CONFIRM_MODE=refuse returns the gate's refusal; the preview message
    // is what an elicitation prompt shows, so check it via the phase-1 envelope.
    const c = fakeClient();
    const h = await harness(c);
    const raw = await h.callTool(TOOL, CARPOOL_DATES);
    const text = textOf(raw);
    for (const d of ['2026-12-07', '2026-12-08', '2026-12-09']) expect(text).toContain(d);
    await h.close();
  });

  it('the tool description explains activity, dates, recurrences and one change per date', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const { tools } = await h.client.listTools();
    const desc = tools.find((t) => t.name === TOOL)!.description!;
    expect(desc).toMatch(/activity/);
    expect(desc).toMatch(/schoolpass_list_activities/);
    expect(desc).toMatch(/dates/);
    expect(desc).toMatch(/days_of_week/);
    expect(desc).toMatch(/every_n_weeks/);
    expect(desc).toMatch(/its own change/i);
    expect(desc).toMatch(/every date/i);
    await h.close();
  });
});
