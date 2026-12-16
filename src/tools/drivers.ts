/**
 * Pickup drivers and who in the family gets notified: one read, and four
 * confirm-gated writes (add, update, remove a driver; set a person's
 * notifications).
 *
 * **Verified live for a driver's email and texts; add and remove are not**
 * (docs/SCHOOLPASS-API.md, "Drivers and notifications"): those requests come from
 * the SchoolPass web app's own code and the API spec. The portal offers a parent
 * no edit control, though the API accepts one. Every write re-reads the account
 * and reports each requested setting as `applied` or `not-applied` from what
 * SchoolPass now says — never from the 200 — plus anything else that moved.
 *
 * Same confirm gate as `./changes.ts`: the token is bound to the exact request
 * and to the person's record as it was read.
 */

import {
  UNTRUSTED_DESCRIPTION_SUFFIX,
  confirmTokenParam,
  confirmationFromEnv,
  hashConfirmPayload,
  messageOf,
  requireConfirmationWithFallback,
  toolAnnotations,
  McpToolError,
} from '@chrischall/mcp-utils';
import type { CallToolResult, McpServer, ServerContext } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { SchoolPassClient } from '../client.js';
import {
  NotificationMode,
  NotificationType,
  PUSH_TYPES,
  allowed,
  describeNotifications,
  fullName,
  isDriver,
  readFamily,
  readNotificationSettings,
  readPerson,
  realEmail,
  snapshot,
  type Profile,
  type PushName,
} from '../family.js';
import { ENDPOINTS, UserType } from '../protocol.js';
import { fenceConfirmationGate, spsUntrustedResult } from '../view.js';
import { outcomeUnknown, structuredError } from './changes.js';
import { schoolMeta } from './hints.js';

const CONFIRM_NOTE =
  'CONFIRM-GATED: a client that supports MCP elicitation gets a confirmation prompt; otherwise the first call ' +
  'makes NO change and returns a preview plus a confirmToken, and only a repeat call with that token proceeds. ' +
  'Afterwards it re-reads the account: verified:false means SchoolPass did not show the change — say so, and ' +
  're-read with schoolpass_list_notification_settings rather than repeating the call.';

const CHECK_FIRST = 'Check with schoolpass_list_notification_settings before trying again.';

const Phone = z
  .string()
  .trim()
  .max(30)
  .refine((s) => s === '' || (/^[\d\s()+.x-]+$/i.test(s) && s.replace(/\D/g, '').length >= 7), 'Not a phone number.');
const Name = z.string().trim().min(1).max(50);

/** One HTTP write. */
interface Write {
  method: 'POST' | 'PUT' | 'DELETE';
  endpoint: string;
  query?: Record<string, string | number | boolean>;
  body?: unknown;
}

const send = (client: SchoolPassClient, w: Write): Promise<unknown> =>
  client.request(w.method, w.endpoint, { query: w.query, body: w.body });

/** A write as previews show it: exact, except that a QuickPIN is never printed. */
function shown(w: Write): Write {
  const body = w.body as Record<string, unknown> | undefined;
  if (!body || body['quickPIN'] == null) return w;
  return { ...w, body: { ...body, quickPIN: '(unchanged, hidden)' } };
}

/**
 * The whole profile back with `changes` on top — the only update SchoolPass's
 * own app makes. `skipNullQuickPin` because a person may have no PIN, and the
 * server validates it on this route.
 */
const profileWrite = (profile: Profile, changes: Partial<Profile>): Write => ({
  method: 'PUT',
  endpoint: ENDPOINTS.parentProfile,
  query: { skipNullQuickPin: true },
  body: { ...profile, ...changes },
});

const who = (p: Profile) => ({ member_id: p.user.internalId, name: fullName(p) });
const samePhone = (a: string | null, b: string): boolean => (a ?? '').replace(/\D/g, '') === b.replace(/\D/g, '');

function notADriver(p: Profile): CallToolResult {
  return structuredError({
    code: 'NOT_A_DRIVER',
    message:
      `${fullName(p)} is a parent on this account, not an added driver. The school manages that record, so it ` +
      'cannot be edited or removed here. Nothing was sent.',
    suggestion: 'Contact the school to change it. Notifications can still be set with schoolpass_set_notifications.',
  });
}

function noEmailAddress(name: string): CallToolResult {
  return structuredError({
    code: 'NO_EMAIL_ADDRESS',
    message: `${name} has no email address in SchoolPass, so email notifications would reach nobody. Nothing was sent.`,
    suggestion: 'Give an email address first (`email` on schoolpass_add_driver or schoolpass_update_driver).',
  });
}

/** One requested setting: how previews name it, and whether a re-read shows it. */
interface Wanted {
  key: string;
  from: unknown;
  to: unknown;
  /** The {@link snapshot} field it moves. */
  field: string;
  landed: (p: Profile) => boolean;
}

export function registerDriverTools(server: McpServer, client: SchoolPassClient): void {
  /** Gate, send and verify changes to one existing person. */
  async function applyToPerson(
    ctx: ServerContext,
    o: {
      tool: string;
      action: string;
      title: string;
      args: Record<string, unknown>;
      confirmToken?: string;
      person: Profile;
      wanted: Wanted[];
      writes: Write[];
      extra?: Record<string, unknown>;
    },
  ) {
    const { person, wanted, writes } = o;
    const memberId = person.user.internalId;
    const before = snapshot(person);
    const changes = Object.fromEntries(wanted.map((w) => [w.key, { from: w.from, to: w.to }]));
    const preview = { ...o.extra, person: who(person), changes, willSend: writes.map(shown) };
    const gate = await requireConfirmationWithFallback(
      ctx,
      confirmationFromEnv({
        action: o.action,
        message: `${o.title} ${fullName(person)}: ${wanted.map((w) => `${w.key} → ${JSON.stringify(w.to)}`).join(', ')}?`,
        details: preview,
        tool: o.tool,
        account: String(await client.getMemberId()),
        args: o.args,
        confirmToken: o.confirmToken,
        subject: () => ({
          target: String(memberId),
          revision: hashConfirmPayload(before),
          payload: writes,
          preview,
        }),
      }),
    );
    if (gate) return fenceConfirmationGate(gate);

    let sent = 0;
    let failure: unknown;
    for (const w of writes) {
      try {
        await send(client, w);
        sent += 1;
      } catch (err) {
        // Refused outright with nothing before it: nothing changed, so an error.
        if (sent === 0 && !outcomeUnknown(err)) throw err;
        failure = err;
        break;
      }
    }
    const updated = failure === undefined ? true : outcomeUnknown(failure) ? 'unknown' : 'partial';
    const base = {
      updated,
      person: who(person),
      changes,
      ...(failure === undefined ? {} : { error: messageOf(failure) }),
    };

    // Something may have been written: from here never throw.
    let after: Profile;
    try {
      after = await readPerson(client, memberId);
    } catch (err) {
      return spsUntrustedResult({
        ...base,
        verified: false,
        readError: messageOf(err),
        note: `The request was sent, but re-reading the account to verify it failed. ${CHECK_FIRST}`,
      });
    }
    const results = Object.fromEntries(wanted.map((w) => [w.key, w.landed(after) ? 'applied' : 'not-applied']));
    const touched = new Set(wanted.map((w) => w.field));
    const now = snapshot(after);
    const unexpectedChanges = Object.keys(before).filter((k) => !touched.has(k) && before[k] !== now[k]);
    const missed = Object.keys(results).filter((k) => results[k] === 'not-applied');
    const verified = missed.length === 0 && unexpectedChanges.length === 0 && failure === undefined;
    const notes = [
      ...(updated === 'unknown' ? [`A request timed out, so it may still land. ${CHECK_FIRST}`] : []),
      ...(missed.length > 0 ? [`SchoolPass does not show: ${missed.join(', ')}. ${CHECK_FIRST}`] : []),
      ...(unexpectedChanges.length > 0
        ? [`Something that was not asked for also changed: ${unexpectedChanges.join(', ')}. Tell the user.`]
        : []),
    ];
    return spsUntrustedResult({
      ...base,
      verified,
      results,
      ...(unexpectedChanges.length > 0 ? { unexpectedChanges } : {}),
      notifications: describeNotifications(after),
      ...(notes.length > 0 ? { note: notes.join(' ') } : {}),
    });
  }

  const alreadyInPlace = (p: Profile) =>
    spsUntrustedResult({
      alreadyInPlace: true,
      person: who(p),
      notifications: describeNotifications(p),
      note: 'Everything asked for is already set. Nothing was sent.',
    });

  server.registerTool(
    'schoolpass_list_notification_settings',
    {
      description:
        'Who in the family gets SchoolPass notifications: for the parent and every pickup driver, whether email, ' +
        'text messages and each kind of push alert are on, with their member_id, email (null when none is on ' +
        `file), cell phone and relationship. ${UNTRUSTED_DESCRIPTION_SUFFIX}`,
      annotations: toolAnnotations({
        title: 'List notification settings',
        readOnly: true,
        idempotent: true,
        openWorld: true,
      }),
      _meta: schoolMeta('lookup', { aliases: ['who gets notifications', 'alerts', 'email opt-out', 'text alerts'] }),
      inputSchema: z.object({}),
    },
    async () => spsUntrustedResult({ people: await readNotificationSettings(client) }),
  );

  server.registerTool(
    'schoolpass_set_notifications',
    {
      description:
        'Choose which SchoolPass notifications one person gets — the signed-in parent or a pickup driver. Give ' +
        'only the settings to change: `email`, `text_messages` (non-emergency texts) and/or `push` (by kind). ' +
        `${CONFIRM_NOTE} ${UNTRUSTED_DESCRIPTION_SUFFIX}`,
      annotations: toolAnnotations({
        title: 'Set notifications',
        readOnly: false,
        destructive: true,
        idempotent: true,
        openWorld: true,
      }),
      _meta: schoolMeta('change', { aliases: ['notifications on', 'notifications off', 'stop emails', 'text alerts'] }),
      inputSchema: z.object({
        member_id: z.number().int().positive().describe('The person (schoolpass_list_notification_settings).'),
        email: z.boolean().optional().describe('Email notifications on or off.'),
        text_messages: z.boolean().optional().describe('Non-emergency text messages on or off.'),
        push: z
          .object({
            wellness_reminders: z.boolean().optional(),
            school_messages: z.boolean().optional(),
            emergencies: z.boolean().optional(),
            activity_check_in_out: z.boolean().optional(),
            offender_checks: z.boolean().optional(),
          })
          .optional()
          .describe('App push alerts on or off, by kind.'),
        confirmToken: confirmTokenParam,
      }),
    },
    async ({ confirmToken, ...args }, ctx: ServerContext) => {
      const push = Object.entries(args.push ?? {}).filter((e): e is [PushName, boolean] => e[1] !== undefined);
      if (args.email === undefined && args.text_messages === undefined && push.length === 0) {
        throw new McpToolError('No notification setting was given to change.', {
          hint: 'Give email, text_messages and/or push.',
        });
      }
      const person = await readPerson(client, args.member_id);
      const name = fullName(person);
      if (args.email && !realEmail(person)) return noEmailAddress(name);
      if (args.text_messages && !person.phoneNumber?.trim()) {
        return structuredError({
          code: 'NO_CELL_PHONE',
          message: `${name} has no cell phone in SchoolPass, so texts would reach nobody. Nothing was sent.`,
          suggestion: 'Add one with schoolpass_update_driver first.',
        });
      }

      const wanted: Wanted[] = [];
      const writes: Write[] = [];
      if (args.email !== undefined && args.email === person.optOutEmail) {
        const on = args.email;
        wanted.push({
          key: 'email',
          field: 'email notifications',
          from: !on,
          to: on,
          landed: (p) => p.optOutEmail === !on,
        });
        writes.push(profileWrite(person, { optOutEmail: !on }));
      }
      const cell = (key: string, mode: NotificationMode, type: NotificationType, on: boolean) => {
        const from = allowed(person, mode, type);
        if (from === on) return;
        wanted.push({ key, field: key, from, to: on, landed: (p) => allowed(p, mode, type) === on });
        writes.push({
          method: 'PUT',
          endpoint: ENDPOINTS.notificationPermission,
          query: { UserType: UserType.Parent, InternalId: args.member_id },
          body: { notificationMode: mode, userNotificationType: type, allow: on },
        });
      };
      if (args.text_messages !== undefined) {
        cell('text_messages', NotificationMode.Sms, NotificationType.All, args.text_messages);
      }
      for (const [kind, on] of push) cell(`push.${kind}`, NotificationMode.Push, PUSH_TYPES[kind], on);
      if (wanted.length === 0) return alreadyInPlace(person);

      const losesEmergencies = wanted.some((w) => w.key === 'push.emergencies' && w.to === false);
      return applyToPerson(ctx, {
        tool: 'schoolpass_set_notifications',
        action: 'schoolpass.notifications.set',
        title: 'Change notifications for',
        args,
        confirmToken,
        person,
        wanted,
        writes,
        ...(losesEmergencies
          ? { extra: { warning: `${name} will stop getting push alerts about school emergencies.` } }
          : {}),
      });
    },
  );

  server.registerTool(
    'schoolpass_update_driver',
    {
      description:
        "Edit an existing pickup driver's name, email or phones. Give only the fields to change. Relationship cannot " +
        "be edited: SchoolPass ignores it. The parent's own record is managed by the school and is refused. For who " +
        `gets notified use schoolpass_set_notifications. ${CONFIRM_NOTE} ${UNTRUSTED_DESCRIPTION_SUFFIX}`,
      annotations: toolAnnotations({
        title: 'Edit driver',
        readOnly: false,
        destructive: true,
        idempotent: true,
        openWorld: true,
      }),
      _meta: schoolMeta('change', { aliases: ['edit driver', 'change driver phone', 'update pickup person'] }),
      inputSchema: z.object({
        driver_id: z.number().int().positive().describe("The driver's member_id (schoolpass_list_notification_settings)."),
        first_name: Name.optional(),
        last_name: Name.optional(),
        email: z.email().optional().describe("Also the driver's SchoolPass login."),
        cell_phone: Phone.optional().describe('"" clears it.'),
        home_phone: Phone.optional().describe('"" clears it.'),
        confirmToken: confirmTokenParam,
      }),
    },
    async ({ confirmToken, ...args }, ctx: ServerContext) => {
      const FIELDS = [
        ['first_name', 'firstName', 'first name'],
        ['last_name', 'lastName', 'last name'],
        ['email', 'email', 'login email'],
        ['cell_phone', 'phoneNumber', 'cell phone'],
        ['home_phone', 'homePhone', 'home phone'],
      ] as const;
      const given = FIELDS.filter(([arg]) => args[arg] !== undefined);
      if (given.length === 0) throw new McpToolError('No driver field was given to change.');
      const person = await readPerson(client, args.driver_id);
      if (!isDriver(person, await client.getMemberId())) return notADriver(person);

      const changes: Partial<Profile> = {};
      const wanted: Wanted[] = [];
      for (const [arg, prop, field] of given) {
        const to = args[arg]!;
        const from = person[prop] ?? '';
        if (from === to) continue;
        changes[prop] = to;
        // SchoolPass may reformat a number or re-case an address.
        const landed = (p: Profile): boolean =>
          arg === 'cell_phone' || arg === 'home_phone'
            ? samePhone(p[prop], to)
            : arg === 'email'
              ? (p.email ?? '').toLowerCase() === to.toLowerCase()
              : (p[prop] ?? '') === to;
        wanted.push({ key: arg, field, from, to, landed });
      }
      if (wanted.length === 0) return alreadyInPlace(person);
      return applyToPerson(ctx, {
        tool: 'schoolpass_update_driver',
        action: 'schoolpass.driver.update',
        title: 'Edit driver',
        args,
        confirmToken,
        person,
        wanted,
        writes: [profileWrite(person, changes)],
        ...(changes.email === undefined ? {} : { extra: { note: "The email is also this driver's SchoolPass login." } }),
      });
    },
  );

  server.registerTool(
    'schoolpass_add_driver',
    {
      description:
        'Add a person authorized to pick up this family\'s children. Check the name with the parent first: the ' +
        'school releases children to people on this list. Leave `email` out unless the driver should have their ' +
        `own SchoolPass account. ${CONFIRM_NOTE} ${UNTRUSTED_DESCRIPTION_SUFFIX}`,
      annotations: toolAnnotations({
        title: 'Add driver',
        readOnly: false,
        destructive: true,
        idempotent: false,
        openWorld: true,
      }),
      _meta: schoolMeta('change', { aliases: ['add driver', 'authorize pickup', 'new pickup person'] }),
      inputSchema: z.object({
        first_name: Name,
        last_name: Name,
        cell_phone: Phone.optional(),
        home_phone: Phone.optional(),
        relationship: z.string().trim().max(50).optional().describe('e.g. "Grandparent".'),
        email: z.email().optional().describe('Gives the driver their own SchoolPass account.'),
        email_notifications: z.boolean().default(false).describe('Email this driver notifications. Needs email.'),
        confirmToken: confirmTokenParam,
      }),
    },
    async ({ confirmToken, ...args }, ctx: ServerContext) => {
      const name = `${args.first_name} ${args.last_name}`;
      if (args.email_notifications && !args.email) return noEmailAddress(name);
      const sameName = (p: Profile): boolean => fullName(p).toLowerCase() === name.toLowerCase();
      const before = await readFamily(client);
      const existing = before.find(sameName);
      if (existing) {
        return structuredError({
          code: 'ALREADY_A_DRIVER',
          message: `${fullName(existing)} is already on this family's driver list. Nothing was sent.`,
          member_id: existing.user.internalId,
          suggestion: 'Use schoolpass_update_driver to change their details.',
        });
      }
      const selfId = await client.getMemberId();
      const self = await readPerson(client, selfId);
      // The web app's own create request (its "Add Driver" dialog), filed under
      // Parent 1. `custody` / `marital` are what portal-added drivers carry.
      const write: Write = {
        method: 'POST',
        endpoint: ENDPOINTS.addDriver,
        body: {
          user: { internalId: 0, userType: 0 },
          parentId: 0,
          primaryParentId: self.primaryParentId || self.parentId,
          firstName: args.first_name,
          lastName: args.last_name,
          email: args.email ?? '',
          phoneNumber: args.cell_phone ?? '',
          homePhone: args.home_phone ?? '',
          relationship: args.relationship ?? '',
          optOutEmail: !args.email_notifications,
          address: '',
          custody: '1',
          marital: 0,
          externalId: '',
          userDefinedField1: '',
          carpoolId: self.carpoolId ?? null,
          carpoolName: self.carpoolName ?? null,
        },
      };
      const preview = {
        warning: `${name} will be authorized to pick up this family's children.`,
        driver: args,
        ...(args.email ? { note: `${name} gets their own SchoolPass account at ${args.email} and may be emailed.` } : {}),
        willSend: write,
      };
      const gate = await requireConfirmationWithFallback(
        ctx,
        confirmationFromEnv({
          action: 'schoolpass.driver.add',
          message: `Authorize ${name} to pick up this family's children?`,
          details: preview,
          tool: 'schoolpass_add_driver',
          account: String(selfId),
          args,
          confirmToken,
          subject: () => ({
            target: name.toLowerCase(),
            revision: hashConfirmPayload(before.map((p) => p.user.internalId).sort()),
            payload: write,
            preview,
          }),
        }),
      );
      if (gate) return fenceConfirmationGate(gate);

      let added: true | 'unknown' = true;
      try {
        await send(client, write);
      } catch (err) {
        if (!outcomeUnknown(err)) throw err;
        added = 'unknown';
      }
      const known = new Set(before.map((p) => p.user.internalId));
      let found: Profile | undefined;
      let readError: string | undefined;
      try {
        found = (await readFamily(client)).find((p) => !known.has(p.user.internalId) && sameName(p));
      } catch (err) {
        readError = messageOf(err);
      }
      if (found) {
        return spsUntrustedResult({
          added: true,
          verified: true,
          driver: who(found),
          emailNotifications: !found.optOutEmail && realEmail(found) !== null,
        });
      }
      return spsUntrustedResult({
        added,
        verified: false,
        ...(readError ? { readError } : {}),
        note:
          (added === 'unknown'
            ? `The request timed out, so ${name} MAY have been added. `
            : `SchoolPass accepted the request, but ${name} could not be confirmed on the driver list. `) +
          'Do not add them again before checking schoolpass_list_drivers.',
      });
    },
  );

  server.registerTool(
    'schoolpass_remove_driver',
    {
      description:
        'Remove a pickup driver, so they are no longer authorized to collect this family\'s children. ' +
        `${CONFIRM_NOTE} ${UNTRUSTED_DESCRIPTION_SUFFIX}`,
      annotations: toolAnnotations({
        title: 'Remove driver',
        readOnly: false,
        destructive: true,
        idempotent: false,
        openWorld: true,
      }),
      _meta: schoolMeta('change', { aliases: ['remove driver', 'delete driver', 'revoke pickup'] }),
      inputSchema: z.object({
        driver_id: z.number().int().positive().describe("The driver's member_id (schoolpass_list_notification_settings)."),
        confirmToken: confirmTokenParam,
      }),
    },
    async ({ driver_id, confirmToken }, ctx: ServerContext) => {
      const person = await readPerson(client, driver_id);
      const selfId = await client.getMemberId();
      if (!isDriver(person, selfId)) return notADriver(person);
      const before = await readFamily(client);
      const write: Write = { method: 'DELETE', endpoint: ENDPOINTS.deleteDriver, query: { memberId: driver_id } };
      const preview = {
        warning: `${fullName(person)} will no longer be authorized to pick up. This cannot be undone; adding them again makes a new record.`,
        person: { ...who(person), relationship: person.relationship, cell_phone: person.phoneNumber },
        willSend: write,
      };
      const gate = await requireConfirmationWithFallback(
        ctx,
        confirmationFromEnv({
          action: 'schoolpass.driver.remove',
          message: `Remove ${fullName(person)} from this family's authorized drivers?`,
          details: preview,
          tool: 'schoolpass_remove_driver',
          account: String(selfId),
          args: { driver_id },
          confirmToken,
          subject: () => ({
            target: String(driver_id),
            revision: hashConfirmPayload(snapshot(person)),
            payload: write,
            preview,
          }),
        }),
      );
      if (gate) return fenceConfirmationGate(gate);

      let removed: true | 'unknown' = true;
      try {
        await send(client, write);
      } catch (err) {
        if (!outcomeUnknown(err)) throw err;
        removed = 'unknown';
      }
      let after: Profile[];
      try {
        after = await readFamily(client);
      } catch (err) {
        return spsUntrustedResult({
          removed,
          verified: false,
          person: who(person),
          readError: messageOf(err),
          note: 'The request was sent, but re-reading the driver list failed. Check schoolpass_list_drivers before trying again.',
        });
      }
      const left = new Set(after.map((p) => p.user.internalId));
      const gone = !left.has(driver_id);
      const alsoMissing = before
        .filter((p) => p.user.internalId !== driver_id && !left.has(p.user.internalId))
        .map(who);
      return spsUntrustedResult({
        removed: gone ? true : removed,
        verified: gone && alsoMissing.length === 0,
        person: who(person),
        drivers: after.filter((p) => isDriver(p, selfId)).map(who),
        ...(alsoMissing.length > 0 ? { alsoMissing } : {}),
        ...(gone && alsoMissing.length === 0
          ? {}
          : {
              note: gone
                ? 'Someone else is no longer on the list either. Tell the user.'
                : `${fullName(person)} is still on the driver list. Check schoolpass_list_drivers before trying again.`,
            }),
      });
    },
  );
}
