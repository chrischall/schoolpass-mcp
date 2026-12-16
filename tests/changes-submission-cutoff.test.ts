import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CallToolResult } from '@modelcontextprotocol/server';
import { callConfirmed, createTestHarness, parseToolResult, restoreEnvAfterEach } from '@chrischall/mcp-utils/test';
import type { SchoolPassClient } from '../src/client.js';
import { normalizeActivities } from '../src/activities.js';
import { ENDPOINTS, SchoolPassApiError } from '../src/protocol.js';
import { registerChangeTools } from '../src/tools/changes.js';

// Issue #124. Verified live 2026-12-15 (school 1183, pmCutoff 2:55 PM): an
// activity change for the same day was refused at 20:20 school time with the
// same 400 an early dismissal gets for a too-late PICKUP time.

const TOOL = 'schoolpass_submit_dismissal_change';
const TODAY = '2026-12-15'; // a Tuesday
const BEFORE = new Date('2026-12-15T15:00:00Z'); // 10:00 in New York, 15:00 UTC
const AT = new Date('2026-12-15T19:55:40Z'); // 14:55
const AFTER = new Date('2026-12-15T20:30:00Z'); // 15:30
const CUTOFFS = [1, 2, 3, 4, 5].map((day) => ({ day, earlyPickup: '2:10 PM', pmCutoff: '2:55 PM', amCutoff: '7:00 AM' }));
const CROSS_COUNTRY = 8486; // Mon–Fri, 2026-08-25 … 2027-10-15
const ACTIVITIES = normalizeActivities(
  (JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', 'activities-11.json'), 'utf8')) as { data: unknown[] })
    .data,
);
const CUTOFF_400 = 'This change is after the cutoff time and will not be accepted. Please contact the school.';
const refuse = (message = CUTOFF_400) => () =>
  Promise.reject(new SchoolPassApiError(400, ENDPOINTS.studentChange, message));

const ACTIVITY = { student_id: 11278, date: TODAY, change_type: 'activity', move_to_id: CROSS_COUNTRY };
const CARPOOL = { student_id: 11278, date: TODAY, change_type: 'carpool', move_to_id: 9001 };

restoreEnvAfterEach(['MCP_CONFIRM_MODE']);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.stubEnv('SCHOOLPASS_TIMEZONE', 'America/New_York');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function setup(now: Date, opts: { cutoffs?: () => unknown; submit?: () => Promise<unknown> } = {}) {
  vi.setSystemTime(now);
  const submits: unknown[] = [];
  let cutoffReads = 0;
  const client = {
    schoolCode: 1183,
    getMemberId: async () => 15348,
    getActivities: async () => ACTIVITIES,
    async submitStudentChange(body: unknown) {
      submits.push(body);
      return opts.submit?.() ?? { success: true };
    },
    async get(path: string) {
      if (path === ENDPOINTS.parentStudents) return [{ id: 11278, firstName: 'Ava', lastName: 'Example' }];
      if (path === ENDPOINTS.cutoffTimes) {
        cutoffReads++;
        return (opts.cutoffs ?? (() => CUTOFFS))();
      }
      return { dailyList: [] };
    },
  } as unknown as SchoolPassClient;
  const h = await createTestHarness((s) => registerChangeTools(s, client));
  return { h, submits, cutoffReads: () => cutoffReads };
}

const errorOf = (raw: CallToolResult) => parseToolResult<{ error: Record<string, any> }>(raw).error;
const isPreview = (raw: CallToolResult) =>
  !raw.isError && parseToolResult<{ status: string }>(raw).status === 'confirmation-required';

describe('same-day activity change after pmCutoff: refused up front', () => {
  it('gives a structured error with no token, and sends nothing', async () => {
    const { h, submits } = await setup(AFTER);
    const raw = await h.callTool(TOOL, ACTIVITY);
    expect(raw.isError).toBe(true);
    expect(JSON.stringify(raw)).not.toMatch(/confirmToken/);
    const err = errorOf(raw);
    expect(err).toMatchObject({ code: 'CHANGE_AFTER_SUBMISSION_CUTOFF', date: TODAY, cutoff: '14:55', now: '15:30' });
    expect(err.message).toMatch(/when the change is submitted/i);
    expect(err.suggestion).toMatch(/school/i);
    expect(submits).toHaveLength(0);
    await h.close();
  });

  it.each([
    ['before the cutoff', BEFORE],
    ['in the cutoff minute', AT],
  ])('lets a change through %s', async (_label, now) => {
    const { h } = await setup(now);
    expect(isPreview(await h.callTool(TOOL, ACTIVITY))).toBe(true);
    await h.close();
  });

  it('refuses a confirmation that arrives after the cutoff', async () => {
    const { h, submits } = await setup(AT);
    const { confirmToken } = parseToolResult<{ confirmToken: string }>(await h.callTool(TOOL, ACTIVITY));
    vi.setSystemTime(new Date('2026-12-15T19:56:00Z'));
    expect(errorOf(await h.callTool(TOOL, { ...ACTIVITY, confirmToken })).code).toBe('CHANGE_AFTER_SUBMISSION_CUTOFF');
    expect(submits).toHaveLength(0);
    await h.close();
  });

  it('leaves another day alone, without reading the cutoff', async () => {
    const { h, cutoffReads } = await setup(AFTER);
    expect(isPreview(await h.callTool(TOOL, { ...ACTIVITY, date: '2026-12-16' }))).toBe(true);
    expect(cutoffReads()).toBe(0);
    await h.close();
  });

  it('refuses a list of dates that includes today, naming today', async () => {
    const { h, submits } = await setup(AFTER);
    const { date: _date, ...rest } = ACTIVITY;
    const err = errorOf(await h.callTool(TOOL, { ...rest, dates: [TODAY, '2026-12-16'] }));
    expect(err).toMatchObject({ code: 'CHANGE_AFTER_SUBMISSION_CUTOFF', date: TODAY });
    expect(err.suggestion).toMatch(/other dates/i);
    expect(submits).toHaveLength(0);
    await h.close();
  });

  it('does not check when the cutoff cannot be read', async () => {
    const { h } = await setup(AFTER, { cutoffs: () => { throw new Error('HTTP 403'); } });
    expect(isPreview(await h.callTool(TOOL, ACTIVITY))).toBe(true);
    await h.close();
  });

  // Only the departure side was tested live; nothing is refused on a guess.
  it.each([
    ['an arrival-side activity change', { ...ACTIVITY, ad_type: 'arrival' }],
    ['a both-sides activity change', { ...ACTIVITY, ad_type: 'both' }],
    ['a carpool change', CARPOOL],
    ['a bus change', { ...CARPOOL, change_type: 'bus' }],
    ['an absence', { student_id: 11278, date: TODAY, change_type: 'absent' }],
  ])('does not refuse %s up front', async (_label, args) => {
    const { h } = await setup(AFTER);
    expect(isPreview(await h.callTool(TOOL, args))).toBe(true);
    await h.close();
  });
});

describe('SchoolPass’s own cutoff 400', () => {
  it.each([
    ['carpool', CARPOOL],
    ['bus', { ...CARPOOL, change_type: 'bus' }],
  ])('is translated for a %s change, with the cutoff and the time', async (_label, args) => {
    const { h, submits } = await setup(AFTER, { submit: refuse() });
    const raw = await callConfirmed(h, TOOL, args);
    expect(raw.isError).toBe(true);
    expect(errorOf(raw)).toMatchObject({
      code: 'CHANGE_AFTER_SUBMISSION_CUTOFF', date: TODAY, cutoff: '14:55', now: '15:30',
    });
    expect(submits).toHaveLength(1);
    await h.close();
  });

  it('is translated for an activity change when the cutoff was not known', async () => {
    const { h } = await setup(AFTER, { submit: refuse(), cutoffs: () => { throw new Error('HTTP 403'); } });
    const err = errorOf(await callConfirmed(h, TOOL, ACTIVITY));
    expect(err).toMatchObject({ code: 'CHANGE_AFTER_SUBMISSION_CUTOFF', cutoff: null, now: '15:30' });
    await h.close();
  });

  it('does not blame a cutoff that has not passed', async () => {
    const { h } = await setup(BEFORE, { submit: refuse() });
    const err = errorOf(await callConfirmed(h, TOOL, CARPOOL));
    expect(err).toMatchObject({ code: 'CHANGE_AFTER_SUBMISSION_CUTOFF', cutoff: '14:55', now: '10:00' });
    expect(err.message).toMatch(/not passed/i);
    expect(err.message).not.toMatch(/limit is on WHEN/);
    await h.close();
  });

  it('is translated for the first of several dates', async () => {
    const { h, submits } = await setup(AFTER, { submit: refuse() });
    const { date: _date, ...rest } = CARPOOL;
    const err = errorOf(await callConfirmed(h, TOOL, { ...rest, dates: [TODAY, '2026-12-16'] }));
    expect(err).toMatchObject({ code: 'CHANGE_AFTER_SUBMISSION_CUTOFF', date: TODAY, cutoff: '14:55' });
    expect(submits).toHaveLength(1);
    await h.close();
  });

  it('is still reported when SCHOOLPASS_TIMEZONE is invalid', async () => {
    vi.stubEnv('SCHOOLPASS_TIMEZONE', 'Mars/Olympus');
    const { h } = await setup(AFTER, { submit: refuse() });
    const err = errorOf(await callConfirmed(h, TOOL, CARPOOL));
    expect(err).toMatchObject({ code: 'CHANGE_AFTER_SUBMISSION_CUTOFF', cutoff: null, now: null });
    await h.close();
  });

  it('for another day reports no cutoff, since pmCutoff is a same-day limit', async () => {
    const { h } = await setup(AFTER, { submit: refuse() });
    const err = errorOf(await callConfirmed(h, TOOL, { ...CARPOOL, date: '2026-12-16' }));
    expect(err).toMatchObject({ code: 'CHANGE_AFTER_SUBMISSION_CUTOFF', date: '2026-12-16', cutoff: null });
    await h.close();
  });

  it.each([
    ['an arrival-side carpool change', { ...CARPOOL, ad_type: 'arrival' }, CUTOFF_400],
    ['an absence', { student_id: 11278, date: TODAY, change_type: 'absent' }, CUTOFF_400],
    ['a different 400', CARPOOL, 'Something else'],
  ])('passes %s through as SchoolPass worded it', async (_label, args, message) => {
    const { h } = await setup(AFTER, { submit: refuse(message) });
    const raw = await callConfirmed(h, TOOL, args);
    expect(raw.isError).toBe(true);
    expect(JSON.stringify(raw)).toContain(message);
    expect(JSON.stringify(raw)).not.toMatch(/CHANGE_AFTER_SUBMISSION_CUTOFF/);
    await h.close();
  });

  // The same 400 means two things for an early dismissal; the clock tells them apart.
  const EARLY = { student_id: 11278, date: TODAY, change_type: 'early_dismissal', time_of_day: '14:00' };

  it('for an early dismissal after pmCutoff is about the submission time, not the pickup time', async () => {
    const { h } = await setup(AFTER, { submit: refuse() });
    const err = errorOf(await callConfirmed(h, TOOL, EARLY));
    expect(err).toMatchObject({ code: 'CHANGE_AFTER_SUBMISSION_CUTOFF', cutoff: '14:55', now: '15:30' });
    await h.close();
  });

  it('for an early dismissal before pmCutoff stays about the pickup time', async () => {
    const { h } = await setup(BEFORE, { submit: refuse() });
    expect(errorOf(await callConfirmed(h, TOOL, EARLY)).code).toBe('EARLY_DISMISSAL_AFTER_CUTOFF');
    await h.close();
  });
});

// A hosted server's clock is UTC: 10:00 in New York would read as 15:00, past 14:55.
describe('with the school timezone unknown (unset, server in UTC)', () => {
  beforeEach(() => {
    vi.stubEnv('SCHOOLPASS_TIMEZONE', '');
    const real = new Intl.DateTimeFormat().resolvedOptions();
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ ...real, timeZone: 'UTC' });
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('never refuses up front on the server’s own clock', async () => {
    const { h, cutoffReads } = await setup(BEFORE);
    expect(isPreview(await h.callTool(TOOL, ACTIVITY))).toBe(true);
    expect(cutoffReads()).toBe(0);
    await h.close();
  });

  it('still translates SchoolPass’s refusal', async () => {
    const { h } = await setup(AFTER, { submit: refuse() });
    const err = errorOf(await callConfirmed(h, TOOL, ACTIVITY));
    expect(err).toMatchObject({ code: 'CHANGE_AFTER_SUBMISSION_CUTOFF', cutoff: null, now: null });
    await h.close();
  });
});
