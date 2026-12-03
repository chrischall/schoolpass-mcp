import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CallToolResult } from '@modelcontextprotocol/server';
import { createTestHarness, parseToolResult, type TestHarness } from '@chrischall/mcp-utils/test';
import { parseFenced } from './_fence.js';
import type { SchoolPassClient } from '../src/client.js';
import { buildCancelOccurrencesBody } from '../src/client.js';
import { AdType, ENDPOINTS, SchoolPassTimeoutError, StudentChangeType } from '../src/protocol.js';
import { registerChangeTools } from '../src/tools/changes.js';

// Invented names only, never a real record.
const STUDENTS = [
  { id: 11278, firstName: 'Ava', lastName: 'Example', gradeId: 3 },
  { id: 1, firstName: 'Ben', lastName: 'Example', gradeId: 1 },
];
const PARENT = { userId: 15348, userType: 3, firstName: 'Pat', lastName: 'Example' };

const TOOL = 'schoolpass_cancel_dismissal_changes';
const SERIES = 29791;
const ACTIVITY = 8896;

const saved = process.env.MCP_CONFIRM_MODE;
beforeEach(() => {
  // keep_dates / all read from the school's "today": pin it.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-02T15:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
  if (saved === undefined) delete process.env.MCP_CONFIRM_MODE;
  else process.env.MCP_CONFIRM_MODE = saved;
});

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

const THURSDAYS = [
  '2026-12-03', '2026-12-10', '2026-12-17', '2026-12-24', '2026-12-31',
  '2027-01-07', '2027-01-14', '2027-01-21', '2027-01-28',
  '2027-02-04', '2027-02-11', '2027-02-18', '2027-02-25',
  '2027-03-04', '2027-03-11', '2027-03-18', '2027-03-25',
  '2027-04-01', '2027-04-08', '2027-04-15', '2027-04-22', '2027-04-29',
  '2027-05-06', '2027-05-13', '2027-05-20', '2027-05-27',
];
const KEEP = ['2027-01-07', '2027-02-04', '2027-03-04', '2027-04-01', '2027-05-06'];

/** The occurrence's changeId (= pickupChangeId), one per date. */
const idOf = (date: string): number => 82000 + THURSDAYS.indexOf(date);

const occurrence = (date: string): Entry => ({
  timestamp: `${date}T00:00:00`,
  isDefault: false,
  changeId: idOf(date),
  changeSeriesId: SERIES,
  studentChangeType: StudentChangeType.Activity,
  adType: AdType.Departure,
  moveToId: ACTIVITY,
  description: 'HOSA',
});
const defaultDay = (date: string): Entry => ({
  timestamp: `${date}T00:00:00`,
  isDefault: true,
  changeId: null,
  changeSeriesId: null,
  studentChangeType: StudentChangeType.Carpool,
  adType: AdType.Departure,
  moveToId: 8553,
});

/**
 * A stateful fake: the series' 26 Thursdays (plus default entries), and a
 * cancel that removes exactly the ids it is given unless scripted otherwise.
 */
function fakeClient(opts: {
  initial?: Entry[];
  cancel?: (ids: number[]) => Promise<unknown> | undefined;
  /** Leave these ids in place even when cancelled (a lagging/ignored cancel). */
  sticky?: number[];
  /** Ids that disappear on a cancel without being asked for. */
  alsoRemove?: number[];
  calendarThrowsAfterCancel?: boolean;
} = {}) {
  let store: Entry[] = [...(opts.initial ?? [...THURSDAYS.map(occurrence), ...THURSDAYS.map(defaultDay)])];
  const cancels: { studentId: number; pickupChangeIds: number[] }[] = [];
  const reads: { startDate: string; endDate: string }[] = [];
  const other: string[] = [];
  const client = {
    schoolCode: 1183,
    async getMemberId() {
      return PARENT.userId;
    },
    async getIdentity() {
      return PARENT;
    },
    async cancelChangeOccurrences(args: { studentId: number; pickupChangeIds: number[] }) {
      cancels.push({ studentId: args.studentId, pickupChangeIds: [...args.pickupChangeIds] });
      const scripted = opts.cancel?.(args.pickupChangeIds);
      if (scripted) return scripted;
      const gone = new Set([
        ...args.pickupChangeIds.filter((id) => !(opts.sticky ?? []).includes(id)),
        ...(opts.alsoRemove ?? []),
      ]);
      store = store.filter((e) => e.changeId == null || !gone.has(e.changeId));
      return '';
    },
    async submitStudentChange() {
      other.push('submit');
      throw new Error('must not submit');
    },
    async deleteStudentChange() {
      other.push('delete');
      throw new Error('must not delete');
    },
    async get(path: string, query: Record<string, any> = {}) {
      if (path === ENDPOINTS.parentStudents) return STUDENTS;
      if (path !== ENDPOINTS.studentCalendar) throw new Error(`unexpected GET ${path}`);
      reads.push({ startDate: query.startDate, endDate: query.endDate });
      if (opts.calendarThrowsAfterCancel && cancels.length > 0) throw new Error('SchoolPass API error: 503');
      return {
        dailyList: store.filter(
          (e) => e.timestamp.slice(0, 10) >= query.startDate && e.timestamp.slice(0, 10) <= query.endDate,
        ),
      };
    },
  } as unknown as SchoolPassClient;
  return { client, cancels, reads, other, store: () => store };
}

interface PhaseOne {
  status: string;
  confirmToken: string;
  preview: Record<string, any>;
}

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

describe('schoolpass_cancel_dismissal_changes — keep_dates', () => {
  it('a 26-Thursday series keeping 5 previews 21 cancels, every date, a warning, and the exact body', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const p = await phase1(h, { student_id: 11278, change_series_id: SERIES, keep_dates: KEEP });
    expect(p.status).toBe('confirmation-required');
    const cancelDates = THURSDAYS.filter((d) => !KEEP.includes(d));
    expect(cancelDates).toHaveLength(21);

    expect(Object.keys(p.preview)[0]).toBe('warning');
    for (const d of cancelDates) expect(p.preview.warning).toContain(d);
    expect(p.preview.student).toEqual({ id: 11278, name: 'Ava Example' });
    expect(p.preview.changeSeriesId).toBe(SERIES);
    expect(p.preview.descriptions).toEqual(['HOSA']);
    expect(p.preview.willCancel).toEqual(cancelDates);
    expect(p.preview.willKeep).toEqual(KEEP);
    expect(p.preview.counts).toEqual({ cancel: 21, keep: 5 });

    const ids = cancelDates.map(idOf);
    expect(p.preview.willSend).toEqual({
      method: 'PUT',
      endpoint: ENDPOINTS.cancelChangeSeries,
      query: { schoolCode: 1183 },
      body: buildCancelOccurrencesBody({
        studentId: 11278,
        pickupChangeIds: ids,
        memberId: 15348,
        firstName: 'Pat',
        lastName: 'Example',
      }),
    });
    expect(p.preview.willSend.body.isSingleOccurrence).toBe(true);
    expect(p.preview.willSend.body.selectedPickupChangeIds).toEqual(ids);
    // Ownership first, then ONE window read from the school's today.
    expect(c.reads).toEqual([{ startDate: '2026-12-02', endDate: '2028-01-06' }]);
    expect(c.cancels).toEqual([]);
    await h.close();
  });

  it('confirming sends exactly one PUT with the previewed ids, and verifies cancelled and kept dates', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const raw = await confirmed(h, { student_id: 11278, change_series_id: SERIES, keep_dates: KEEP });
    expect(raw.isError, textOf(raw)).toBeFalsy();
    const cancelDates = THURSDAYS.filter((d) => !KEEP.includes(d));
    expect(c.cancels).toEqual([{ studentId: 11278, pickupChangeIds: cancelDates.map(idOf) }]);
    expect(c.other).toEqual([]);
    const res = parseFenced<Record<string, any>>(raw);
    expect(res.cancelled).toBe(true);
    expect(res.verified).toBe(true);
    expect(res.dates).toEqual(cancelDates.map((date) => ({ date, status: 'cancelled' })));
    expect(res.kept).toEqual(KEEP.map((date) => ({ date, status: 'keptIntact' })));
    // The remaining store holds exactly the kept occurrences.
    expect(c.store().filter((e) => !e.isDefault).map((e) => e.timestamp.slice(0, 10))).toEqual(KEEP);
    await h.close();
  });

  it('keep dates that are not in the series are a warning, not a refusal', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const p = await phase1(h, {
      student_id: 11278,
      change_series_id: SERIES,
      keep_dates: [...KEEP, '2027-01-08'],
    });
    expect(p.preview.keepDatesNotInSeries).toEqual({
      dates: ['2027-01-08'],
      warning: expect.stringContaining('2027-01-08'),
    });
    expect(p.preview.counts).toEqual({ cancel: 21, keep: 5 });
    await h.close();
  });

  it('keeping every occurrence leaves nothing to cancel and is refused', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const raw = await h.callTool(TOOL, { student_id: 11278, change_series_id: SERIES, keep_dates: THURSDAYS });
    expect(raw.isError).toBe(true);
    expect(errorOf(raw).code).toBe('NOTHING_TO_CANCEL');
    expect(c.cancels).toEqual([]);
    await h.close();
  });
});

describe('schoolpass_cancel_dismissal_changes — fencing and annotations', () => {
  it('the phase-1 preview (carrying the series descriptions) is fenced as untrusted content', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const raw = await h.callTool(TOOL, { student_id: 11278, change_series_id: SERIES, all: true });
    expect(parseToolResult<Record<string, unknown>>(raw).untrusted_content).toBe(true);
    await h.close();
  });

  it('is advertised destructive, non-idempotent and openWorld', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const { tools } = await h.client.listTools();
    const tool = tools.find((t) => t.name === TOOL)!;
    expect(tool.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true,
    });
    expect(tool.description).toContain('keep_dates');
    await h.close();
  });
});

describe('schoolpass_cancel_dismissal_changes — dates', () => {
  it('reads min..max of the dates and cancels only those occurrences', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const p = await phase1(h, { student_id: 11278, change_series_id: SERIES, dates: ['2027-01-14', '2026-12-10'] });
    expect(c.reads).toEqual([{ startDate: '2026-12-10', endDate: '2027-01-14' }]);
    expect(p.preview.willCancel).toEqual(['2026-12-10', '2027-01-14']);
    expect(p.preview).not.toHaveProperty('warning');
    // The series' other occurrences inside the window are kept.
    expect(p.preview.willKeep).toEqual(['2026-12-17', '2026-12-24', '2026-12-31', '2027-01-07']);
    expect(p.preview.willSend.body.selectedPickupChangeIds).toEqual([idOf('2026-12-10'), idOf('2027-01-14')]);
    await h.close();
  });

  it('a date that is not an occurrence of the series is refused with NOT_IN_SERIES', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const raw = await h.callTool(TOOL, {
      student_id: 11278,
      change_series_id: SERIES,
      dates: ['2026-12-10', '2026-12-11'],
    });
    expect(raw.isError).toBe(true);
    const err = errorOf(raw);
    expect(err.code).toBe('NOT_IN_SERIES');
    expect(err.dates).toEqual(['2026-12-11']);
    expect(err.seriesDates).toEqual(['2026-12-10']);
    expect(c.cancels).toEqual([]);
    await h.close();
  });
});

describe('schoolpass_cancel_dismissal_changes — all and range', () => {
  it('all:true cancels every occurrence by id, never the whole-series form', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const p = await phase1(h, { student_id: 11278, change_series_id: SERIES, all: true });
    expect(p.preview.willCancel).toEqual(THURSDAYS);
    expect(p.preview.willKeep).toEqual([]);
    expect(p.preview.willSend.body).toMatchObject({
      isSingleOccurrence: true,
      selectedPickupChangeIds: THURSDAYS.map(idOf),
    });
    const raw = await h.callTool(TOOL, { student_id: 11278, change_series_id: SERIES, all: true, confirmToken: p.confirmToken });
    expect(raw.isError, textOf(raw)).toBeFalsy();
    expect(c.cancels).toEqual([{ studentId: 11278, pickupChangeIds: THURSDAYS.map(idOf) }]);
    await h.close();
  });

  it('start_date + end_date cancels the occurrences inside the inclusive range', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const p = await phase1(h, {
      student_id: 11278,
      change_series_id: SERIES,
      start_date: '2027-02-04',
      end_date: '2027-02-25',
    });
    expect(c.reads).toEqual([{ startDate: '2027-02-04', endDate: '2027-02-25' }]);
    const feb = ['2027-02-04', '2027-02-11', '2027-02-18', '2027-02-25'];
    expect(p.preview.willCancel).toEqual(feb);
    expect(p.preview.counts).toEqual({ cancel: 4, keep: 0 });
    expect(Object.keys(p.preview)[0]).toBe('warning');
    expect(p.preview.willSend.body.selectedPickupChangeIds).toEqual(feb.map(idOf));
    await h.close();
  });

  it('a backwards range is refused', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const raw = await h.callTool(TOOL, {
      student_id: 11278,
      change_series_id: SERIES,
      start_date: '2027-02-25',
      end_date: '2027-02-04',
    });
    expect(raw.isError).toBe(true);
    expect(c.reads).toEqual([]);
    await h.close();
  });
});

describe('schoolpass_cancel_dismissal_changes — selection and ownership', () => {
  it.each([
    ['no selection', {}],
    ['two selections', { all: true, dates: ['2026-12-10'] }],
    ['keep_dates with a range', { keep_dates: KEEP, start_date: '2026-12-03', end_date: '2026-12-31' }],
    ['start_date without end_date', { start_date: '2026-12-03' }],
  ])('%s is refused before anything is read', async (_label, sel) => {
    const c = fakeClient();
    const h = await harness(c);
    const raw = await h.callTool(TOOL, { student_id: 11278, change_series_id: SERIES, ...sel });
    expect(raw.isError).toBe(true);
    expect(c.reads).toEqual([]);
    expect(c.cancels).toEqual([]);
    await h.close();
  });

  it('a student who is not this parent\'s is refused before the calendar is read', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const raw = await h.callTool(TOOL, { student_id: 99999, change_series_id: SERIES, all: true });
    expect(raw.isError).toBe(true);
    expect(textOf(raw)).toContain('not one of this parent');
    expect(c.reads).toEqual([]);
    await h.close();
  });

  it('a series with no occurrences in the window is an error', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const raw = await h.callTool(TOOL, { student_id: 11278, change_series_id: 12345, all: true });
    expect(raw.isError).toBe(true);
    expect(textOf(raw)).toContain('12345');
    await h.close();
  });

  it('dedupes occurrences by changeId', async () => {
    const c = fakeClient({ initial: [occurrence('2026-12-10'), occurrence('2026-12-10'), occurrence('2026-12-17')] });
    const h = await harness(c);
    const p = await phase1(h, { student_id: 11278, change_series_id: SERIES, all: true });
    expect(p.preview.willSend.body.selectedPickupChangeIds).toEqual([idOf('2026-12-10'), idOf('2026-12-17')]);
    expect(p.preview.willCancel).toEqual(['2026-12-10', '2026-12-17']);
    await h.close();
  });

  it('a token for one selection does not authorise another', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const p = await phase1(h, { student_id: 11278, change_series_id: SERIES, keep_dates: KEEP });
    const raw = await h.callTool(TOOL, { student_id: 11278, change_series_id: SERIES, all: true, confirmToken: p.confirmToken });
    expect(c.cancels).toEqual([]);
    expect(raw.isError).toBe(true);
    await h.close();
  });
});

describe('schoolpass_cancel_dismissal_changes — after the PUT', () => {
  it('reports still-present for an occurrence the re-read still shows, and verified:false', async () => {
    const c = fakeClient({ sticky: [idOf('2026-12-10')] });
    const h = await harness(c);
    const raw = await confirmed(h, { student_id: 11278, change_series_id: SERIES, dates: ['2026-12-03', '2026-12-10'] });
    expect(raw.isError, textOf(raw)).toBeFalsy();
    const res = parseFenced<Record<string, any>>(raw);
    expect(res.cancelled).toBe(true);
    expect(res.verified).toBe(false);
    expect(res.dates).toEqual([
      { date: '2026-12-03', status: 'cancelled' },
      { date: '2026-12-10', status: 'still-present' },
    ]);
    expect(res.note).toContain('2026-12-10');
    await h.close();
  });

  it('reports a kept occurrence that vanished as missing', async () => {
    // Something else removes the kept 12-10 occurrence along with the cancels.
    const c = fakeClient({ alsoRemove: [idOf('2026-12-10')] });
    const h = await harness(c);
    const raw = await confirmed(h, { student_id: 11278, change_series_id: SERIES, dates: ['2026-12-03', '2026-12-17'] });
    const res = parseFenced<Record<string, any>>(raw);
    expect(res.dates.map((d: any) => d.status)).toEqual(['cancelled', 'cancelled']);
    expect(res.kept).toEqual([{ date: '2026-12-10', status: 'missing' }]);
    expect(res.verified).toBe(false);
    expect(res.note).toContain('2026-12-10');
    await h.close();
  });

  it('a timed-out PUT is reported as cancelled:"unknown" with re-read advice, not thrown', async () => {
    const c = fakeClient({ cancel: () => Promise.reject(new SchoolPassTimeoutError('https://x/api/v2/StudentChange/CancelStudentChangesSeries', 30000, null)) });
    const h = await harness(c);
    const raw = await confirmed(h, { student_id: 11278, change_series_id: SERIES, all: true });
    expect(raw.isError).toBeFalsy();
    const res = parseFenced<Record<string, any>>(raw);
    expect(res.cancelled).toBe('unknown');
    expect(res.verified).toBe(false);
    expect(res.note).toMatch(/schoolpass_get_calendar/);
    expect(c.cancels).toHaveLength(1);
    await h.close();
  });

  it('a rejected PUT is an error', async () => {
    const c = fakeClient({ cancel: () => Promise.reject(new Error('SchoolPass API error: 500')) });
    const h = await harness(c);
    const raw = await confirmed(h, { student_id: 11278, change_series_id: SERIES, all: true });
    expect(raw.isError).toBe(true);
    await h.close();
  });

  it('a failed re-read after a successful PUT is verified:false, not an error', async () => {
    const c = fakeClient({ calendarThrowsAfterCancel: true });
    const h = await harness(c);
    const raw = await confirmed(h, { student_id: 11278, change_series_id: SERIES, all: true });
    expect(raw.isError).toBeFalsy();
    const res = parseFenced<Record<string, any>>(raw);
    expect(res.cancelled).toBe(true);
    expect(res.verified).toBe(false);
    expect(res.readError).toContain('503');
    await h.close();
  });
});

describe('schoolpass_cancel_dismissal_changes — edge branches', () => {
  it('orders two occurrences on the same date by changeId', async () => {
    const twin = { ...occurrence('2026-12-10'), changeId: 99999 };
    const c = fakeClient({ initial: [twin, occurrence('2026-12-10')] });
    const h = await harness(c);
    const p = await phase1(h, { student_id: 11278, change_series_id: SERIES, all: true });
    expect(p.preview.willSend.body.selectedPickupChangeIds).toEqual([idOf('2026-12-10'), 99999]);
    await h.close();
  });

  it('sends empty parent names when the identity carries none', async () => {
    const c = fakeClient();
    (c.client as unknown as { getIdentity: () => Promise<unknown> }).getIdentity = async () => ({ userId: 15348, userType: 3 });
    const h = await harness(c);
    const p = await phase1(h, { student_id: 11278, change_series_id: SERIES, dates: ['2026-12-03'] });
    expect(p.preview.willSend.body).toMatchObject({ firstName: '', lastName: '', lastModifiedId: 15348 });
    await h.close();
  });

  it('words the not-in-series warning for several keep dates in the plural', async () => {
    const c = fakeClient();
    const h = await harness(c);
    const p = await phase1(h, {
      student_id: 11278,
      change_series_id: SERIES,
      keep_dates: [...KEEP, '2027-01-08', '2027-01-09'],
    });
    expect(p.preview.keepDatesNotInSeries.dates).toEqual(['2027-01-08', '2027-01-09']);
    expect(p.preview.keepDatesNotInSeries.warning).toContain('are not');
    await h.close();
  });

  it('a same-series entry without a changeId left on a cancelled date reads as still-present', async () => {
    const orphan = { ...occurrence('2026-12-03'), changeId: null };
    const c = fakeClient({ initial: [occurrence('2026-12-03'), occurrence('2026-12-10'), orphan] });
    const h = await harness(c);
    const raw = await confirmed(h, { student_id: 11278, change_series_id: SERIES, dates: ['2026-12-03'] });
    const res = parseFenced<Record<string, any>>(raw);
    expect(res.dates).toEqual([{ date: '2026-12-03', status: 'still-present' }]);
    expect(res.verified).toBe(false);
    await h.close();
  });

  it('words several vanished kept dates in the plural', async () => {
    const c = fakeClient({ alsoRemove: [idOf('2026-12-10'), idOf('2026-12-24')] });
    const h = await harness(c);
    const raw = await confirmed(h, { student_id: 11278, change_series_id: SERIES, dates: ['2026-12-03', '2026-12-31'] });
    const res = parseFenced<Record<string, any>>(raw);
    expect(res.kept.filter((k: any) => k.status === 'missing').map((k: any) => k.date)).toEqual(['2026-12-10', '2026-12-24']);
    expect(res.note).toContain('kept dates 2026-12-10, 2026-12-24 no longer show the change');
    await h.close();
  });
});
