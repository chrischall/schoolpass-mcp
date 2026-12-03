import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { McpToolError } from '@chrischall/mcp-utils';
import {
  ACTIVITY_GROUPS,
  activityMeetsOn,
  inSpan,
  normalizeActivities,
  resolveActivity,
  type Activity,
} from '../src/activities.js';

function fixture(name: string): unknown[] {
  const raw = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', name), 'utf8')) as {
    data: unknown[];
  };
  return raw.data;
}

const eleven = normalizeActivities(fixture('activities-11.json'));
const four = normalizeActivities(fixture('activities-4.json'));

function resolveError(list: Activity[], query: string | number): McpToolError {
  try {
    resolveActivity(list, query);
  } catch (err) {
    return err as McpToolError;
  }
  throw new Error(`expected resolveActivity(${String(query)}) to throw`);
}

describe('normalizeActivities', () => {
  it('normalizes every captured activity', () => {
    expect(eleven).toHaveLength(11);
    expect(four).toHaveLength(4);
  });

  it('maps HOSA to a Thursday-only General activity with date-only span', () => {
    const hosa = eleven.find((a) => a.id === 8896)!;
    expect(hosa).toEqual({
      id: 8896,
      name: 'HOSA',
      description: 'HOSA Meeting',
      group: 'General',
      groupId: 3,
      daysOfWeek: [4],
      startDate: '2026-09-23',
      endDate: '2027-06-04',
      startTime: expect.anything(),
      endTime: expect.anything(),
      active: true,
      allowOccasionalUse: expect.any(Boolean),
    });
  });

  it('carries the activity times and group names', () => {
    const math = eleven.find((a) => a.id === 8301)!;
    expect(math.startTime).toBe('3:15 PM');
    expect(math.endTime).toBe('5:00 PM');
    expect(math.daysOfWeek).toEqual([3]);
    expect(eleven.find((a) => a.id === 8488)!.group).toBe('Aftercare Program');
    expect(eleven.find((a) => a.id === 8490)!.group).toBe('Sport');
  });

  it('is tolerant of junk input', () => {
    expect(normalizeActivities(null)).toEqual([]);
    expect(normalizeActivities({ data: [] })).toEqual([]);
    expect(normalizeActivities([null, 'x', { name: 'no id' }, { id: '12' }])).toEqual([]);
  });

  it('fills sensible defaults for sparse records and reads weekend flags', () => {
    const [a] = normalizeActivities([{ id: 1, dateSat: true, dateSun: true, dateMon: true }]);
    expect(a).toEqual({
      id: 1,
      name: '',
      description: '',
      group: 'group 0',
      groupId: 0,
      daysOfWeek: [1, 6, 7],
      startDate: '',
      endDate: '',
      startTime: null,
      endTime: null,
      active: false,
      allowOccasionalUse: false,
    });
  });

  it('maps unknown group ids and prefers a non-null activityGroupName', () => {
    const [a, b] = normalizeActivities([
      { id: 1, activityGroupId: 9 },
      { id: 2, activityGroupId: 3, activityGroupName: 'Clubs' },
    ]);
    expect(a!.group).toBe('group 9');
    expect(b!.group).toBe('Clubs');
    expect(ACTIVITY_GROUPS[2]).toBe('Sport');
  });
});

describe('resolveActivity', () => {
  it.each([
    ['hosa', 8896],
    ['HOSA', 8896],
    ['superlative', 8488],
    ['chess', 8491],
    ['strings', 8311],
    ['basketball', 8490],
    ['8896', 8896],
    [8896, 8896],
  ] as const)('resolves %s to %d', (query, id) => {
    expect(resolveActivity(eleven, query).id).toBe(id);
  });

  it('resolves against the smaller sibling list too', () => {
    expect(resolveActivity(four, 'Chess').id).toBe(8491);
  });

  it('an exact name match beats substring matches', () => {
    const list = normalizeActivities([
      { id: 1, name: 'Art' },
      { id: 2, name: 'Art Club' },
    ]);
    expect(resolveActivity(list, 'art').id).toBe(1);
  });

  it('matches against the description as well', () => {
    expect(resolveActivity(eleven, 'piano and violin').id).toBe(8311);
  });

  it('names every candidate when ambiguous', () => {
    const err = resolveError(eleven, 'club');
    expect(err).toBeInstanceOf(McpToolError);
    expect(err.message).toContain('8488 The Superlative Club');
    expect(err.message).toContain('8659 Club/Activity/Sport');
    expect(err.message).toMatch(/more specific/i);
  });

  it('lists all names and hints at list_activities when nothing matches', () => {
    const err = resolveError(four, 'lacrosse');
    expect(err).toBeInstanceOf(McpToolError);
    expect(err.message).toContain('lacrosse');
    expect(err.message).toContain('Charlotte Chess Center');
    expect(err.message).toContain('The Superlative Club');
    expect(err.hint).toContain('schoolpass_list_activities');
  });

  it('an unknown numeric id is not found', () => {
    expect(resolveError(eleven, 1).message).toContain('1');
    expect(resolveError(eleven, '42')).toBeInstanceOf(McpToolError);
  });

  it('says so when the student has no activities at all', () => {
    expect(resolveError([], 'chess').message).toContain('(none)');
  });

  it('a query of only punctuation matches nothing', () => {
    expect(resolveError(eleven, '  ')).toBeInstanceOf(McpToolError);
  });
});

describe('activityMeetsOn / inSpan', () => {
  const hosa = eleven.find((a) => a.id === 8896)!;

  it('is true on a meeting weekday inside the span', () => {
    expect(activityMeetsOn(hosa, '2026-12-03')).toBe(true); // Thursday
    expect(activityMeetsOn(hosa, '2026-09-24')).toBe(true);
  });

  it('is false on a non-meeting weekday', () => {
    expect(activityMeetsOn(hosa, '2026-12-02')).toBe(false); // Wednesday
  });

  it('is false outside the span even on the right weekday', () => {
    expect(activityMeetsOn(hosa, '2026-09-17')).toBe(false); // Thursday before start
    expect(activityMeetsOn(hosa, '2027-06-10')).toBe(false); // Thursday after end
    expect(inSpan(hosa, '2026-09-17')).toBe(false);
  });

  it('inSpan is inclusive at both ends and ignores weekday', () => {
    expect(inSpan(hosa, '2026-09-23')).toBe(true);
    expect(inSpan(hosa, '2027-06-04')).toBe(true);
    expect(inSpan(hosa, '2026-12-02')).toBe(true);
  });

  it('handles a Sunday meeting day', () => {
    const [sun] = normalizeActivities([
      { id: 1, dateSun: true, startDate: '2026-01-01T00:00:00', endDate: '2026-12-31T00:00:00' },
    ]);
    expect(activityMeetsOn(sun!, '2026-12-06')).toBe(true); // Sunday
  });
});
