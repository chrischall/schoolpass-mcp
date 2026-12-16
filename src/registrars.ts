/**
 * The server's tool surface, in one list.
 *
 * Lives beside `index.ts` (not inside it) because `index.ts` boots a stdio
 * server at import time — importing it from a test would connect a transport.
 * Keeping the registrar list here lets `tests/index.test.ts` assert the REAL
 * roster against the same array the entry point uses, so the two can't drift.
 *
 * Order is cosmetic (it only sets registration order) but reads as the setup
 * story: prove you're connected, look at your students, then at their schedule
 * and the activities they can be moved to, then change it.
 *
 * The surface is parent-scoped. All tools are read-only except the confirm-gated
 * writes: the four in `./tools/drivers.ts` (add, update and remove a driver, set
 * a person's notifications) and the three in `./tools/changes.ts`: `schoolpass_submit_dismissal_change`
 * (whose body shape is derived from the SchoolPass app's own request),
 * `schoolpass_cancel_dismissal_change` and `schoolpass_cancel_dismissal_changes`
 * (all annotated destructive). Each returns a
 * preview plus a single-use `confirmToken` and only writes on a repeat call with
 * that token. The `.mcpb` manifest's `tools` array mirrors this roster
 * (asserted in tests/index.test.ts).
 */

import type { ToolRegistrar } from '@chrischall/mcp-utils';
import type { SchoolPassClient } from './client.js';
import { registerActivityTools } from './tools/activities.js';
import { registerChangeTools } from './tools/changes.js';
import { registerDismissalTools } from './tools/dismissal.js';
import { registerDriverTools } from './tools/drivers.js';
import { registerParentTools } from './tools/parent.js';
import { registerSessionTools } from './tools/session.js';
import type { StudentDirectory } from './students.js';

/**
 * The roster, with the student reads' (dismissal and activity) `student_id` publishing the labels in
 * `students` (listed once at start by `loadStudentDirectory`; null publishes
 * the plain id). Registrars run per served instance, so the listing is done by
 * the caller, never in here.
 */
export function toolRegistrars(students: StudentDirectory | null): ToolRegistrar<SchoolPassClient>[] {
  return [
    registerSessionTools,
    registerParentTools,
    registerDriverTools,
    (server, client) => registerDismissalTools(server, client, students),
    (server, client) => registerActivityTools(server, client, students),
    registerChangeTools,
  ];
}

/** The roster with no student labels — what a server that could not list them serves. */
export const TOOL_REGISTRARS: ToolRegistrar<SchoolPassClient>[] = toolRegistrars(null);
