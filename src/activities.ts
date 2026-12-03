/**
 * Activities a student may be moved to (`GET activity/getactivitiesforstudent`),
 * normalized, plus name resolution and meeting-day checks.
 *
 * The API exposes only an activity's meeting WEEKDAYS (`dateMon` … `dateFri`)
 * and its school-year span — never specific meeting dates — so
 * {@link activityMeetsOn} is the best available answer to "does it meet that
 * day". See `docs/SCHOOLPASS-API.md`, "Activities, multi-date changes, and
 * series cancel".
 */

import { McpToolError } from '@chrischall/mcp-utils';

export interface Activity {
  /** The `moveToId` for an Activity change. */
  id: number;
  name: string;
  description: string;
  /** Human group label (see {@link ACTIVITY_GROUPS}). */
  group: string;
  groupId: number;
  /** ISO weekday numbers, Monday=1 … Sunday=7, ascending. */
  daysOfWeek: number[];
  /** `YYYY-MM-DD`, or `''` when the API sent none. */
  startDate: string;
  /** `YYYY-MM-DD`, or `''` when the API sent none. */
  endDate: string;
  /** e.g. `"3:15 PM"`. */
  startTime: string | null;
  endTime: string | null;
  active: boolean;
  allowOccasionalUse: boolean;
}

/**
 * `activityGroupId` → label, matched against the web portal's grouping (the API
 * itself returns `activityGroupName: null`).
 */
export const ACTIVITY_GROUPS: Readonly<Record<number, string>> = {
  1: 'Aftercare Program',
  2: 'Sport',
  3: 'General',
};

/** Weekday flags in ISO order (index + 1 = weekday number). */
const DAY_FLAGS = ['dateMon', 'dateTue', 'dateWed', 'dateThu', 'dateFri', 'dateSat', 'dateSun'] as const;

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strOrNull = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

function normalizeOne(rec: Record<string, unknown>): Activity | undefined {
  const id = rec['id'];
  if (typeof id !== 'number' || !Number.isFinite(id)) return undefined;
  const groupId = typeof rec['activityGroupId'] === 'number' ? rec['activityGroupId'] : 0;
  const groupName = rec['activityGroupName'];
  return {
    id,
    name: str(rec['name']),
    description: str(rec['description']),
    group:
      typeof groupName === 'string' && groupName !== ''
        ? groupName
        : (ACTIVITY_GROUPS[groupId] ?? `group ${groupId}`),
    groupId,
    daysOfWeek: DAY_FLAGS.flatMap((flag, i) => (rec[flag] === true ? [i + 1] : [])),
    startDate: str(rec['startDate']).slice(0, 10),
    endDate: str(rec['endDate']).slice(0, 10),
    startTime: strOrNull(rec['activityStartTime']),
    endTime: strOrNull(rec['activityEndTime']),
    active: rec['active'] === true,
    allowOccasionalUse: rec['allowOccasionalUse'] === true,
  };
}

/**
 * Normalize the raw activity list. Tolerant: a non-array yields `[]`, and an
 * element without a numeric `id` is skipped.
 */
export function normalizeActivities(raw: unknown): Activity[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((el) =>
    typeof el === 'object' && el !== null ? (normalizeOne(el as Record<string, unknown>) ?? []) : [],
  );
}

/** Lowercase; runs of non-alphanumerics collapse to one space; trimmed. */
function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const label = (a: Activity) => `${a.id} ${a.name}`;

/**
 * Resolve a user's activity reference against a student's list.
 *
 *  - A number, or an all-digit string, is an exact `id` match.
 *  - Otherwise an exact case-insensitive name match wins.
 *  - Otherwise a normalized substring match against name OR description; exactly
 *    one hit resolves, several throw naming every candidate.
 *  - Nothing matching throws, listing every activity on the list.
 */
export function resolveActivity(list: Activity[], query: string | number): Activity {
  const text = String(query).trim();
  const notFound = () =>
    new McpToolError(
      `No activity matches "${text}". This student's activities: ` +
        (list.length ? list.map((a) => a.name).join('; ') : '(none)') +
        '.',
      { hint: 'Call schoolpass_list_activities to see the exact names and ids.' },
    );

  if (typeof query === 'number' || /^\d+$/.test(text)) {
    const id = Number(text);
    const hit = list.find((a) => a.id === id);
    if (!hit) throw notFound();
    return hit;
  }

  const lower = text.toLowerCase();
  const exact = list.find((a) => a.name.toLowerCase() === lower);
  if (exact) return exact;

  const needle = normalizeText(text);
  if (needle === '') throw notFound();
  const hits = list.filter(
    (a) => normalizeText(a.name).includes(needle) || normalizeText(a.description).includes(needle),
  );
  if (hits.length === 1) return hits[0]!;
  if (hits.length > 1) {
    throw new McpToolError(
      `"${text}" matches more than one activity: ${hits.map(label).join('; ')}. ` +
        'Be more specific, or pass the activity id.',
    );
  }
  throw notFound();
}

/** ISO weekday (Monday=1 … Sunday=7) of a `YYYY-MM-DD` date. */
function isoWeekday(isoDate: string): number {
  const day = new Date(`${isoDate}T00:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

/** Whether `isoDate` falls inside the activity's start/end span (inclusive). */
export function inSpan(activity: Activity, isoDate: string): boolean {
  return activity.startDate <= isoDate && isoDate <= activity.endDate;
}

/** Whether the activity meets on `isoDate`: a meeting weekday inside its span. */
export function activityMeetsOn(activity: Activity, isoDate: string): boolean {
  return activity.daysOfWeek.includes(isoWeekday(isoDate)) && inSpan(activity, isoDate);
}
