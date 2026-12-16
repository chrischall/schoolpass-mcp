import { describe, expect, it } from 'vitest';
import {
  callConfirmed,
  confirmPreview,
  createTestHarness,
  parseToolResult,
  restoreEnvAfterEach,
} from '@chrischall/mcp-utils/test';
import { parseFenced } from './_fence.js';
import type { SchoolPassClient } from '../src/client.js';
import { ENDPOINTS, SchoolPassApiError, SchoolPassTimeoutError } from '../src/protocol.js';
import { registerDriverTools } from '../src/tools/drivers.js';

restoreEnvAfterEach(['MCP_CONFIRM_MODE']);

const SELF = 90001;
const DANA = 90002; // no email on file, opted out
const REX = 90003; // real email, opted in
const PIN = '9876';

type Rec = Record<string, any>;

// Invented people only. The shapes (including `relationship: null` on the
// profile of a driver whose LIST record has one) were read live 2026-12-15.
const person = (id: number, parentId: number, over: Rec): Rec => ({
  quickPIN: PIN,
  otherPdNames: ['Pat Example', 'Dana Driver'],
  carpoolId: 70001,
  carpoolName: '12A - Example',
  studentNames: ['Ava Example'],
  pickupAreaNames: ['Carline'],
  notificationSettings: [
    { notificationMode: 2, userNotificationType: 0, allow: false },
    { notificationMode: 3, userNotificationType: 1, allow: false },
    { notificationMode: 3, userNotificationType: 2, allow: true },
    { notificationMode: 3, userNotificationType: 3, allow: true },
    { notificationMode: 3, userNotificationType: 4, allow: true },
    { notificationMode: 3, userNotificationType: 5, allow: true },
  ],
  dismissalNames: ['Daily Dismissal'],
  carpool: null,
  marital: 0,
  custody: '1',
  homePhone: '',
  parentId,
  primaryParentId: 80001,
  relationship: null,
  parentVehicles: [],
  user: { userType: 3, internalId: id },
  dateOfBirth: null,
  address: null,
  externalId: null,
  created: '2024-01-02T03:04:05.678',
  userDefinedField1: null,
  optOutEmail: true,
  quickPINForUser: null,
  ...over,
});

const FAMILY = (): Rec[] => [
  person(SELF, 80001, { primaryParentId: null, firstName: 'Pat', lastName: 'Example', email: 'pat@example.test', phoneNumber: '555-010-0001', optOutEmail: false }),
  person(DANA, 80002, { firstName: 'Dana', lastName: 'Driver', email: '5550100002@noemail', phoneNumber: '(555) 010-0002' }),
  person(REX, 80003, { firstName: 'Rex', lastName: 'Rider', email: 'rex@example.test', phoneNumber: '', optOutEmail: false }),
];

const PROFILE_ONLY = ['quickPIN', 'otherPdNames', 'carpoolId', 'carpoolName', 'studentNames', 'pickupAreaNames', 'notificationSettings', 'dismissalNames'];

function fakeClient(opts: {
  onWrite?: (method: string, path: string, n: number) => void;
  /** Accept writes with a 200 but change nothing. */
  ignoreWrites?: boolean;
  /** Runs after a profile PUT lands — a server side effect nobody asked for. */
  sideEffect?: (p: Rec) => void;
  failReadsAfterWrite?: boolean;
} = {}) {
  const family = FAMILY();
  const relationship = new Map<number, string | null>([[DANA, 'Caretaker']]);
  const writes: { method: string; path: string; query?: Rec; body?: any }[] = [];
  const find = (id: number) => family.find((p) => p.user.internalId === id);
  const client = {
    schoolCode: 1183,
    async getMemberId() {
      return SELF;
    },
    async get(path: string, query: Rec = {}) {
      if (opts.failReadsAfterWrite && writes.length > 0) throw new Error('read failed: 503');
      if (path === ENDPOINTS.parentDrivers) {
        return structuredClone(family).map((p) => {
          for (const k of PROFILE_ONLY) delete p[k];
          return { ...p, relationship: relationship.get(p.user.internalId) ?? null };
        });
      }
      if (path === ENDPOINTS.parentProfile) return structuredClone(find(query.memberId));
      throw new Error(`unexpected GET ${path}`);
    },
    async request(method: string, path: string, o: { query?: Rec; body?: any } = {}) {
      writes.push({ method, path, query: o.query, body: structuredClone(o.body) });
      opts.onWrite?.(method, path, writes.length);
      if (opts.ignoreWrites) return true;
      if (method === 'PUT' && path === ENDPOINTS.parentProfile) {
        const target = find(o.body.user.internalId)!;
        const { notificationSettings: _ignored, relationship: rel, ...rest } = o.body;
        Object.assign(target, rest);
        relationship.set(o.body.user.internalId, rel);
        opts.sideEffect?.(target);
      } else if (method === 'PUT' && path === ENDPOINTS.notificationPermission) {
        const cell = find(o.query!.InternalId)!.notificationSettings.find(
          (s: Rec) => s.notificationMode === o.body.notificationMode && s.userNotificationType === o.body.userNotificationType,
        );
        cell.allow = o.body.allow;
      } else if (method === 'POST' && path === ENDPOINTS.addDriver) {
        family.push(person(20001, 20002, { ...o.body, user: { userType: 3, internalId: 20001 }, parentId: 20002 }));
      } else if (method === 'DELETE' && path === ENDPOINTS.deleteDriver) {
        family.splice(family.findIndex((p) => p.user.internalId === o.query!.memberId), 1);
      } else throw new Error(`unexpected ${method} ${path}`);
      return true;
    },
  } as unknown as SchoolPassClient;
  return { client, writes, family };
}

const serve = (c: ReturnType<typeof fakeClient>) => createTestHarness((s) => registerDriverTools(s, c.client));
const errorOf = (raw: any) => parseToolResult<{ error: Rec }>(raw).error;
const timeout = () => new SchoolPassTimeoutError('https://x.test/api/parent/profile', 1, new Error('t'));
const rejected = () => new SchoolPassApiError(403, 'parent/profile', 'no');

const UPDATE = 'schoolpass_update_driver';
const NOTIFY = 'schoolpass_set_notifications';
const ADD = 'schoolpass_add_driver';
const REMOVE = 'schoolpass_remove_driver';

describe('schoolpass_list_notification_settings', () => {
  it('says, per person, which channels are on — and that a placeholder address cannot receive email', async () => {
    const h = await serve(fakeClient());
    const { people } = parseFenced<{ people: Rec[] }>(await h.callTool('schoolpass_list_notification_settings'));
    expect(people.map((p) => p.name)).toEqual(['Pat Example', 'Dana Driver', 'Rex Rider']);
    expect(people[0]).toMatchObject({ member_id: SELF, role: 'you', notifications: { email: true, text_messages: false } });
    expect(people[1]).toMatchObject({ role: 'driver', email: null, notifications: { email: false, push: { emergencies: true, wellness_reminders: false } } });
    expect(people[2]).toMatchObject({ email: 'rex@example.test', notifications: { email: true } });
    expect(JSON.stringify(people)).not.toContain(PIN);
  });

  it('one unreadable profile does not hide the others', async () => {
    const c = fakeClient();
    const get = c.client.get.bind(c.client);
    (c.client as any).get = (p: string, q: Rec) =>
      p === ENDPOINTS.parentProfile && q.memberId === DANA ? Promise.reject(new Error('boom')) : get(p, q as never);
    const h = await serve(c);
    const { people } = parseFenced<{ people: Rec[] }>(await h.callTool('schoolpass_list_notification_settings'));
    expect(people).toHaveLength(3);
    expect(people[1]!.error).toContain('boom');
    expect(people[1]!.notifications).toBeUndefined();
  });

  it("refuses a profile that is not the person asked for", async () => {
    const c = fakeClient();
    const get = c.client.get.bind(c.client);
    (c.client as any).get = (p: string, q: Rec) =>
      get(p, (p === ENDPOINTS.parentProfile && q.memberId === DANA ? { memberId: REX } : q) as never);
    const h = await serve(c);
    const { people } = parseFenced<{ people: Rec[] }>(await h.callTool('schoolpass_list_notification_settings'));
    expect(people[1]!.error).toContain(`did not return the profile of member ${DANA}`);
    expect((await h.callTool(UPDATE, { driver_id: DANA, first_name: 'Di' })).isError).toBe(true);
    expect(c.writes).toEqual([]);
  });

  it('labels the other parent, and a person with no name on file', async () => {
    const c = fakeClient();
    Object.assign(c.family[2]!, { primaryParentId: null, firstName: null, lastName: ' ' });
    const h = await serve(c);
    const { people } = parseFenced<{ people: Rec[] }>(await h.callTool('schoolpass_list_notification_settings'));
    expect(people[2]).toMatchObject({ role: 'parent 1', name: `member ${REX}` });
  });

  it('an unexpected list answer is an empty family', async () => {
    const c = fakeClient();
    (c.client as any).get = async () => null;
    const h = await serve(c);
    expect(parseFenced<{ people: Rec[] }>(await h.callTool('schoolpass_list_notification_settings')).people).toEqual([]);
  });
});

describe('schoolpass_update_driver', () => {
  const ARGS = { driver_id: DANA, cell_phone: '555-010-0099' };

  it('previews before → after, hides the QuickPIN, and writes nothing', async () => {
    const c = fakeClient();
    const h = await serve(c);
    const p = (await confirmPreview(h, UPDATE, ARGS)) as Rec;
    expect(p.status).toBe('confirmation-required');
    expect(p.preview.person).toEqual({ member_id: DANA, name: 'Dana Driver' });
    expect(p.preview.changes).toEqual({ cell_phone: { from: '(555) 010-0002', to: '555-010-0099' } });
    expect(JSON.stringify(p)).not.toContain(PIN);
    expect(c.writes).toEqual([]);
  });

  it('does not offer a relationship edit: SchoolPass answers 200 and ignores it', async () => {
    const c = fakeClient();
    const h = await serve(c);
    expect((await h.callTool(UPDATE, { driver_id: DANA, relationship: 'Aunt' })).isError).toBe(true);
    expect(c.writes).toEqual([]);
  });

  it('sends the whole profile back with only the change, keeping the relationship the profile read omits', async () => {
    const c = fakeClient();
    const h = await serve(c);
    const res = parseFenced<Rec>(await callConfirmed(h, UPDATE, ARGS));
    expect(c.writes).toHaveLength(1);
    const before = FAMILY()[1]!;
    expect(c.writes[0]).toEqual({
      method: 'PUT',
      path: ENDPOINTS.parentProfile,
      query: { skipNullQuickPin: true },
      body: { ...before, phoneNumber: '555-010-0099', relationship: 'Caretaker' },
    });
    expect(res).toMatchObject({ updated: true, verified: true, results: { cell_phone: 'applied' } });
    expect(res.unexpectedChanges).toBeUndefined();
  });

  it('an email edit says it is the login, and matches whatever case SchoolPass stores', async () => {
    const c = fakeClient({ sideEffect: (p) => { p.email = p.email.toLowerCase(); } });
    const h = await serve(c);
    const args = { driver_id: REX, email: 'Rex.New@example.test' };
    const p = (await confirmPreview(h, UPDATE, args)) as Rec;
    expect(p.preview.note).toMatch(/login/i);
    expect(parseFenced<Rec>(await callConfirmed(h, UPDATE, args))).toMatchObject({ verified: true, results: { email: 'applied' } });
  });

  it('a name edit, and a phone cleared to null, count as applied', async () => {
    const c = fakeClient({ sideEffect: (p) => { p.phoneNumber = null; } });
    const h = await serve(c);
    const res = parseFenced<Rec>(await callConfirmed(h, UPDATE, { driver_id: DANA, last_name: 'Driver-Example', cell_phone: '' }));
    expect(res).toMatchObject({ verified: true, results: { last_name: 'applied', cell_phone: 'applied' } });
  });

  it('a field SchoolPass blanked instead of setting is not applied', async () => {
    const c = fakeClient({ sideEffect: (p) => { p.firstName = null; p.email = null; } });
    const h = await serve(c);
    const res = parseFenced<Rec>(await callConfirmed(h, UPDATE, { driver_id: REX, first_name: 'Rexford', email: 'rexford@example.test' }));
    expect(res).toMatchObject({ verified: false, results: { first_name: 'not-applied', email: 'not-applied' } });
  });

  it('treats blank fields on the record as empty, not as changes', async () => {
    const c = fakeClient();
    Object.assign(c.family[1]!, { firstName: null, lastName: null, email: null, phoneNumber: null, homePhone: null });
    const h = await serve(c);
    const res = parseFenced<Rec>(await callConfirmed(h, UPDATE, { driver_id: DANA, home_phone: '555-010-0077' }));
    expect(res).toMatchObject({ verified: true, changes: { home_phone: { from: '', to: '555-010-0077' } } });
    expect(res.unexpectedChanges).toBeUndefined();
  });

  it('a 200 that changed nothing is reported as not applied, never as success', async () => {
    const h = await serve(fakeClient({ ignoreWrites: true }));
    const res = parseFenced<Rec>(await callConfirmed(h, UPDATE, ARGS));
    expect(res).toMatchObject({ verified: false, results: { cell_phone: 'not-applied' } });
  });

  it('reports a field that moved without being asked to, without printing a PIN', async () => {
    const h = await serve(fakeClient({ sideEffect: (p) => { p.optOutEmail = false; p.quickPIN = '1111'; } }));
    const raw = await callConfirmed(h, UPDATE, ARGS);
    const res = parseFenced<Rec>(raw);
    expect(res.verified).toBe(false);
    expect(res.unexpectedChanges).toEqual(expect.arrayContaining(['email notifications', 'QuickPIN']));
    expect(JSON.stringify(raw)).not.toContain('1111');
  });

  it('a timed-out write is unknown, not failed', async () => {
    const h = await serve(fakeClient({ onWrite: () => { throw timeout(); } }));
    const raw = await callConfirmed(h, UPDATE, ARGS);
    expect(raw.isError).toBeFalsy();
    expect(parseFenced<Rec>(raw)).toMatchObject({ updated: 'unknown', verified: false });
  });

  it('a rejected write surfaces as an error', async () => {
    const h = await serve(fakeClient({ onWrite: () => { throw rejected(); } }));
    expect((await callConfirmed(h, UPDATE, ARGS)).isError).toBe(true);
  });

  it('an accepted write whose re-read fails is reported, not thrown', async () => {
    const h = await serve(fakeClient({ failReadsAfterWrite: true }));
    const raw = await callConfirmed(h, UPDATE, ARGS);
    expect(raw.isError).toBeFalsy();
    expect(parseFenced<Rec>(raw)).toMatchObject({ updated: true, verified: false });
  });

  it('refuses the signed-in parent, whose details the school locks, and strangers', async () => {
    const c = fakeClient();
    const h = await serve(c);
    expect(errorOf(await h.callTool(UPDATE, { ...ARGS, driver_id: SELF })).code).toBe('NOT_A_DRIVER');
    const stranger = await h.callTool(UPDATE, { ...ARGS, driver_id: 99999 });
    expect(stranger.isError).toBe(true);
    expect(c.writes).toEqual([]);
  });

  it('asks for something to change, and says when it is already so', async () => {
    const c = fakeClient();
    const h = await serve(c);
    expect((await h.callTool(UPDATE, { driver_id: DANA })).isError).toBe(true);
    const same = parseFenced<Rec>(await h.callTool(UPDATE, { driver_id: DANA, first_name: 'Dana' }));
    expect(same.alreadyInPlace).toBe(true);
    expect(c.writes).toEqual([]);
  });

  it('a token does not survive the record changing underneath it', async () => {
    const c = fakeClient();
    const h = await serve(c);
    const p = (await confirmPreview(h, UPDATE, ARGS)) as Rec;
    c.family[1]!.lastName = 'Changed';
    const raw = await h.callTool(UPDATE, { ...ARGS, confirmToken: p.confirmToken });
    expect(raw.isError).toBe(true);
    expect(JSON.stringify(raw)).toContain('DRAFT_CHANGED');
    expect(c.writes).toEqual([]);
  });
});

describe('schoolpass_set_notifications', () => {
  it('email goes through the profile; texts and push through one narrow write each', async () => {
    const c = fakeClient();
    const h = await serve(c);
    const res = parseFenced<Rec>(
      await callConfirmed(h, NOTIFY, { member_id: REX, email: false, push: { wellness_reminders: true, school_messages: true } }),
    );
    // school_messages is already on, so it is not sent.
    expect(c.writes.map((w) => [w.method, w.path])).toEqual([
      ['PUT', ENDPOINTS.parentProfile],
      ['PUT', ENDPOINTS.notificationPermission],
    ]);
    expect(c.writes[0]!.body.optOutEmail).toBe(true);
    expect(c.writes[1]).toMatchObject({
      query: { UserType: 3, InternalId: REX },
      body: { notificationMode: 3, userNotificationType: 1, allow: true },
    });
    expect(res).toMatchObject({ updated: true, verified: true, results: { email: 'applied', 'push.wellness_reminders': 'applied' } });
  });

  it('works for the signed-in parent', async () => {
    const c = fakeClient();
    const h = await serve(c);
    const res = parseFenced<Rec>(await callConfirmed(h, NOTIFY, { member_id: SELF, text_messages: true }));
    expect(res.verified).toBe(true);
    expect(c.writes[0]!.body).toEqual({ notificationMode: 2, userNotificationType: 0, allow: true });
  });

  it.each([
    ['email to a placeholder address', { member_id: DANA, email: true }, 'NO_EMAIL_ADDRESS'],
    ['texts with no cell phone', { member_id: REX, text_messages: true }, 'NO_CELL_PHONE'],
  ])('refuses %s', async (_l, args, code) => {
    const c = fakeClient();
    const h = await serve(c);
    expect(errorOf(await h.callTool(NOTIFY, args)).code).toBe(code);
    expect(c.writes).toEqual([]);
  });

  it('warns before turning emergency alerts off', async () => {
    const h = await serve(fakeClient());
    const p = (await confirmPreview(h, NOTIFY, { member_id: DANA, push: { emergencies: false } })) as Rec;
    expect(p.preview.warning).toMatch(/emergenc/i);
  });

  it('a later write being rejected reports what did and did not land', async () => {
    const c = fakeClient({ onWrite: (_m, _p, n) => { if (n === 2) throw rejected(); } });
    const h = await serve(c);
    const raw = await callConfirmed(h, NOTIFY, { member_id: REX, email: false, push: { wellness_reminders: true, emergencies: false } });
    expect(raw.isError).toBeFalsy();
    const res = parseFenced<Rec>(raw);
    expect(c.writes).toHaveLength(2); // stopped at the failure
    expect(res).toMatchObject({
      updated: 'partial',
      verified: false,
      results: { email: 'applied', 'push.wellness_reminders': 'not-applied', 'push.emergencies': 'not-applied' },
    });
    expect(res.error).toContain('403');
  });

  it('already in place: no token, no write', async () => {
    const c = fakeClient();
    const h = await serve(c);
    expect(parseFenced<Rec>(await h.callTool(NOTIFY, { member_id: REX, email: true })).alreadyInPlace).toBe(true);
    expect((await h.callTool(NOTIFY, { member_id: REX, push: {} })).isError).toBe(true);
    expect(c.writes).toEqual([]);
  });
});

describe('schoolpass_add_driver', () => {
  const ARGS = { first_name: 'Nia', last_name: 'New', cell_phone: '555-010-0100', relationship: 'Aunt' };

  it('adds under Parent 1 and the family carpool, opted out when there is no email', async () => {
    const c = fakeClient();
    const h = await serve(c);
    const p = (await confirmPreview(h, ADD, ARGS)) as Rec;
    expect(p.preview.warning).toMatch(/authorized to pick up/i);
    expect(c.writes).toEqual([]);
    const res = parseFenced<Rec>(await callConfirmed(h, ADD, ARGS));
    expect(c.writes[0]).toMatchObject({
      method: 'POST',
      path: ENDPOINTS.addDriver,
      body: {
        user: { internalId: 0, userType: 0 }, parentId: 0, primaryParentId: 80001, carpoolId: 70001, carpoolName: '12A - Example',
        firstName: 'Nia', lastName: 'New', email: '', phoneNumber: '555-010-0100', relationship: 'Aunt', optOutEmail: true,
      },
    });
    expect(res).toMatchObject({ added: true, verified: true, driver: { member_id: 20001, name: 'Nia New' } });
  });

  it('email notifications follow email_notifications, and need an address', async () => {
    const c = fakeClient();
    const h = await serve(c);
    expect(errorOf(await h.callTool(ADD, { ...ARGS, email_notifications: true })).code).toBe('NO_EMAIL_ADDRESS');
    const withEmail = { ...ARGS, email: 'nia@example.test' };
    const p = (await confirmPreview(h, ADD, withEmail)) as Rec;
    expect(p.preview.note).toMatch(/account/i);
    await callConfirmed(h, ADD, { ...withEmail, email_notifications: true });
    expect(c.writes[0]!.body).toMatchObject({ email: 'nia@example.test', optOutEmail: false });
  });

  it('refuses a name already on the list, so a retry cannot duplicate a driver', async () => {
    const h = await serve(fakeClient());
    const err = errorOf(await h.callTool(ADD, { first_name: 'dana', last_name: 'DRIVER ' }));
    expect(err).toMatchObject({ code: 'ALREADY_A_DRIVER', member_id: DANA });
  });

  it('timeout → unknown; accepted but not listed → unverified', async () => {
    const h1 = await serve(fakeClient({ onWrite: () => { throw timeout(); } }));
    expect(parseFenced<Rec>(await callConfirmed(h1, ADD, ARGS))).toMatchObject({ added: 'unknown', verified: false });
    const h2 = await serve(fakeClient({ ignoreWrites: true }));
    expect(parseFenced<Rec>(await callConfirmed(h2, ADD, ARGS))).toMatchObject({ added: true, verified: false });
  });

  it('a refused add is an error; an add whose re-read fails is unverified', async () => {
    const h1 = await serve(fakeClient({ onWrite: () => { throw rejected(); } }));
    expect((await callConfirmed(h1, ADD, ARGS)).isError).toBe(true);
    const h2 = await serve(fakeClient({ failReadsAfterWrite: true }));
    const res = parseFenced<Rec>(await callConfirmed(h2, ADD, ARGS));
    expect(res).toMatchObject({ added: true, verified: false });
    expect(res.readError).toContain('503');
  });

  it('a name alone is enough, with or without a family carpool', async () => {
    const c = fakeClient();
    Object.assign(c.family[0]!, { carpoolId: null, carpoolName: null });
    const h = await serve(c);
    await callConfirmed(h, ADD, { first_name: 'Nia', last_name: 'New' });
    expect(c.writes[0]!.body).toMatchObject({ phoneNumber: '', homePhone: '', relationship: '', carpoolId: null, carpoolName: null });
  });
});

describe('schoolpass_remove_driver', () => {
  it('removes exactly the named driver after confirmation', async () => {
    const c = fakeClient();
    const h = await serve(c);
    const p = (await confirmPreview(h, REMOVE, { driver_id: DANA })) as Rec;
    expect(p.preview.person.name).toBe('Dana Driver');
    expect(p.preview.warning).toMatch(/cannot be undone/i);
    const res = parseFenced<Rec>(await callConfirmed(h, REMOVE, { driver_id: DANA }));
    expect(c.writes).toEqual([{ method: 'DELETE', path: ENDPOINTS.deleteDriver, query: { memberId: DANA }, body: undefined }]);
    expect(res).toMatchObject({ removed: true, verified: true });
    expect(res.drivers.map((d: Rec) => d.member_id)).toEqual([REX]);
  });

  it('never the signed-in parent or someone off the list', async () => {
    const c = fakeClient();
    const h = await serve(c);
    expect(errorOf(await h.callTool(REMOVE, { driver_id: SELF })).code).toBe('NOT_A_DRIVER');
    expect((await h.callTool(REMOVE, { driver_id: 4242 })).isError).toBe(true);
    expect(c.writes).toEqual([]);
  });

  it('flags another driver vanishing, and a driver still listed', async () => {
    const c = fakeClient();
    const request = c.client.request.bind(c.client);
    (c.client as any).request = async (...a: Parameters<typeof request>) => {
      const r = await request(...a);
      c.family.pop();
      return r;
    };
    const h = await serve(c);
    const res = parseFenced<Rec>(await callConfirmed(h, REMOVE, { driver_id: DANA }));
    expect(res.verified).toBe(false);
    expect(res.alsoMissing).toEqual([{ member_id: REX, name: 'Rex Rider' }]);
    const h2 = await serve(fakeClient({ ignoreWrites: true }));
    expect(parseFenced<Rec>(await callConfirmed(h2, REMOVE, { driver_id: DANA }))).toMatchObject({ removed: true, verified: false });
  });

  it('timeout → unknown; refused → error; a failed re-read is reported, not thrown', async () => {
    const run = async (opts: Parameters<typeof fakeClient>[0]) => callConfirmed(await serve(fakeClient(opts)), REMOVE, { driver_id: DANA });
    expect(parseFenced<Rec>(await run({ onWrite: () => { throw timeout(); } }))).toMatchObject({ removed: 'unknown', verified: false });
    expect((await run({ onWrite: () => { throw rejected(); } })).isError).toBe(true);
    const res = parseFenced<Rec>(await run({ failReadsAfterWrite: true }));
    expect(res).toMatchObject({ removed: true, verified: false });
    expect(res.readError).toContain('503');
  });
});
