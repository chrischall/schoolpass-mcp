/**
 * "Today" for the school, not for the server process.
 *
 * The read tools default their date to today. Read off the process clock that
 * is the HOST's zone, and a hosted server (mcp-host) runs in UTC, so after
 * about 8pm US Eastern every default rolled over to tomorrow and a parent asking
 * for today's pickup plan got the next day's with no warning (fleet-audit#689).
 * `SCHOOLPASS_TIMEZONE` names the school's IANA zone; when it is unset the
 * local zone is used, which is right for a server running on the parent's own
 * machine.
 */

import { readEnvVar, todayIso } from '@chrischall/mcp-utils';
import { SchoolPassConfigError } from './config.js';

/** Today's date as ISO `yyyy-MM-dd` in the school's timezone. */
export function schoolToday(env: NodeJS.ProcessEnv = process.env, now: Date = new Date()): string {
  const timeZone = readEnvVar('SCHOOLPASS_TIMEZONE', { env });
  if (timeZone === undefined) return todayIso(now);
  try {
    // todayIso throws a RangeError for an explicit zone Intl does not know.
    return todayIso({ now, timeZone });
  } catch {
    throw new SchoolPassConfigError(
      `SCHOOLPASS_TIMEZONE must be an IANA timezone such as America/New_York (got ${JSON.stringify(timeZone)}).`,
    );
  }
}

/** Zones a server reports when nobody set one: they say nothing about the school. */
const HOST_DEFAULT_ZONES = new Set(['UTC', 'Etc/UTC', 'GMT', 'Etc/GMT']);

/**
 * The school's current date and 24-hour `HH:MM` time, for comparing with a
 * same-day cutoff — or `undefined` when the school's zone is not known.
 *
 * Unlike {@link schoolToday} this does not trust a process zone of UTC when
 * `SCHOOLPASS_TIMEZONE` is unset. That is a hosted server's default, and 10 AM
 * Eastern read as 15:00 would refuse a change the school still accepts.
 */
export function schoolClock(
  env: NodeJS.ProcessEnv = process.env,
  now: Date = new Date(),
  processZone: string = Intl.DateTimeFormat().resolvedOptions().timeZone,
): { date: string; time: string } | undefined {
  const configured = readEnvVar('SCHOOLPASS_TIMEZONE', { env });
  if (configured === undefined && HOST_DEFAULT_ZONES.has(processZone)) return undefined;
  const timeZone = configured ?? processZone;
  const date = schoolToday({ SCHOOLPASS_TIMEZONE: timeZone }, now); // validates the zone
  const time = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
  return { date, time };
}
