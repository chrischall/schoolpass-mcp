/**
 * The family's people as SchoolPass holds them: the drivers list, each person's
 * full profile, and the notification matrix on it. Pure shapes and reads — the
 * tools are in `./tools/drivers.ts`.
 *
 * Two facts, both read live 2026-12-15, shape this file:
 *
 *  - **Who gets notified is two separate stores on one profile.** Email is the
 *    single `optOutEmail` flag; texts and push are `notificationSettings`, a
 *    mode × type list in no fixed order.
 *  - **`parent/profile` answers `relationship: null` for a driver whose
 *    `parent/parentdrivers` record has one.** A profile sent back as it was read
 *    would erase it, so {@link readPerson} takes it from the list.
 */

import { McpToolError, hashConfirmPayload, messageOf } from '@chrischall/mcp-utils';
import type { SchoolPassClient } from './client.js';
import { ENDPOINTS } from './protocol.js';

/** `NotificationModeEnum` (API spec). Email (1) never appears in the matrix. */
export enum NotificationMode {
  Sms = 2,
  Push = 3,
}

/** `UserNotificationTypeEnum` (API spec). */
export enum NotificationType {
  All = 0,
  WellnessReminder = 1,
  EnnMessage = 2,
  EnnEmergency = 3,
  ActivityCheck = 4,
  OffenderCheck = 5,
}

/** The push switches, by the name the tools take. */
export const PUSH_TYPES = {
  wellness_reminders: NotificationType.WellnessReminder,
  school_messages: NotificationType.EnnMessage,
  emergencies: NotificationType.EnnEmergency,
  activity_check_in_out: NotificationType.ActivityCheck,
  offender_checks: NotificationType.OffenderCheck,
} as const;
export type PushName = keyof typeof PUSH_TYPES;

interface NotificationCell {
  notificationMode: number;
  userNotificationType: number;
  allow: boolean;
}

/** The `ParentProfile` fields this server reads; the rest are carried through. */
export interface Profile extends Record<string, unknown> {
  user: { userType: number; internalId: number };
  parentId: number;
  primaryParentId: number | null;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phoneNumber: string | null;
  homePhone: string | null;
  relationship: string | null;
  optOutEmail: boolean;
  quickPIN?: string | null;
  carpoolId?: number | null;
  carpoolName?: string | null;
  notificationSettings?: NotificationCell[] | null;
}

export const fullName = (p: Profile): string =>
  [p.firstName, p.lastName]
    .map((s) => s?.trim())
    .filter(Boolean)
    .join(' ') || `member ${p.user.internalId}`;

/** SchoolPass files a person with no email under a `<digits>@noemail` login. */
export function realEmail(p: Profile): string | null {
  const email = p.email?.trim();
  return email && !/@noemail$/i.test(email) ? email : null;
}

/**
 * Whether this is the signed-in parent or the family's Parent 1. The school
 * owns those records — the portal locks their fields — so they are never
 * edited or removed as "a driver".
 */
export const isDriver = (p: Profile, selfId: number): boolean =>
  p.user.internalId !== selfId && p.primaryParentId != null && p.primaryParentId !== 0;

/** The family's people, from the list read (no notification settings). */
export async function readFamily(client: SchoolPassClient): Promise<Profile[]> {
  const memberId = await client.getMemberId();
  const list = await client.get(ENDPOINTS.parentDrivers, { memberId, includeCarpool: false });
  if (!Array.isArray(list)) return [];
  return (list as Profile[]).filter((p) => typeof p?.user?.internalId === 'number');
}

/** One person's full profile, with the relationship only the list reports. */
export async function readProfile(client: SchoolPassClient, listed: Profile): Promise<Profile> {
  const memberId = listed.user.internalId;
  const profile = (await client.get(ENDPOINTS.parentProfile, { memberId })) as Profile | null;
  // A write is built from this read, so it must be the person asked for.
  if (profile?.user?.internalId !== memberId) {
    throw new McpToolError(`SchoolPass did not return the profile of member ${memberId}.`);
  }
  return { ...profile, relationship: listed.relationship ?? profile.relationship ?? null };
}

/**
 * Resolve a member id to one of THIS family's people. The API takes any member
 * id, so an id off the list is refused before anything else is read.
 */
export async function readPerson(client: SchoolPassClient, memberId: number): Promise<Profile> {
  const listed = (await readFamily(client)).find((p) => p.user.internalId === memberId);
  if (!listed) {
    throw new McpToolError(`Member ${memberId} is not on this family's driver list.`, {
      hint: 'Call schoolpass_list_notification_settings and use one of the member_id values it returns.',
    });
  }
  return readProfile(client, listed);
}

/** One text/push switch, or `null` when the profile does not list it. */
export function allowed(p: Profile, mode: NotificationMode, type: NotificationType): boolean | null {
  const cell = p.notificationSettings?.find((c) => c.notificationMode === mode && c.userNotificationType === type);
  return cell ? cell.allow : null;
}

/** Who-gets-what in the words the tools use. */
export function describeNotifications(p: Profile): {
  email: boolean;
  text_messages: boolean | null;
  push: Record<PushName, boolean | null>;
} {
  const push = Object.fromEntries(
    Object.entries(PUSH_TYPES).map(([name, type]) => [name, allowed(p, NotificationMode.Push, type)]),
  ) as Record<PushName, boolean | null>;
  return {
    // An opted-in placeholder address still receives nothing.
    email: !p.optOutEmail && realEmail(p) !== null,
    text_messages: allowed(p, NotificationMode.Sms, NotificationType.All),
    push,
  };
}

/** Every family member with their notification settings; a failed read is reported in place. */
export async function readNotificationSettings(client: SchoolPassClient): Promise<Record<string, unknown>[]> {
  const selfId = await client.getMemberId();
  const family = await readFamily(client);
  return Promise.all(
    family.map(async (listed) => {
      const who = {
        member_id: listed.user.internalId,
        name: fullName(listed),
        role: listed.user.internalId === selfId ? 'you' : isDriver(listed, selfId) ? 'driver' : 'parent 1',
        relationship: listed.relationship || null,
        email: realEmail(listed),
        cell_phone: listed.phoneNumber || null,
      };
      try {
        return { ...who, notifications: describeNotifications(await readProfile(client, listed)) };
      } catch (err) {
        return { ...who, error: messageOf(err) };
      }
    }),
  );
}

/** Flat, comparable view of everything a write here could disturb. */
export function snapshot(p: Profile): Record<string, unknown> {
  const n = describeNotifications(p);
  return {
    'first name': p.firstName ?? '',
    'last name': p.lastName ?? '',
    'login email': p.email ?? '',
    'cell phone': p.phoneNumber ?? '',
    'home phone': p.homePhone ?? '',
    relationship: p.relationship ?? '',
    'email notifications': !p.optOutEmail,
    text_messages: n.text_messages,
    ...Object.fromEntries(Object.entries(n.push).map(([k, v]) => [`push.${k}`, v])),
    // Compared, never reported by value.
    QuickPIN: p.quickPIN ?? '',
    custody: p['custody'] ?? '',
    marital: p['marital'] ?? null,
    'external id': p['externalId'] ?? '',
    'primary parent': p.primaryParentId ?? null,
    carpool: p.carpoolId ?? null,
    vehicles: hashConfirmPayload(p['parentVehicles'] ?? []),
  };
}
