import { describe, expect, it } from 'vitest';
import { annotationProblems, listRegisteredTools } from '@chrischall/mcp-utils/test';
import { TOOL_REGISTRARS } from '../src/registrars.js';
import { SchoolPassClient } from '../src/client.js';

/**
 * The fleet annotation meta-test (mcp-utils `annotationProblems`), read off the
 * ADVERTISED tool list — what a client sees on the wire, not a hand-kept table.
 * Every tool talks to the SchoolPass API, so every one must declare openWorld.
 */
async function advertised() {
  const client = new SchoolPassClient({ env: {} });
  return listRegisteredTools(TOOL_REGISTRARS.map((register) => (server) => register(server, client)));
}

describe('tool annotations', () => {
  it('meets the fleet annotation rules on every tool', async () => {
    expect(annotationProblems(await advertised())).toEqual([]);
  });

  it('marks every tool openWorld (each one talks to the SchoolPass API)', async () => {
    const closed = (await advertised()).filter((t) => t.annotations?.openWorldHint !== true).map((t) => t.name);
    expect(closed).toEqual([]);
  });

  it('holds the write set at exactly the confirm-gated dismissal and driver tools', async () => {
    // All reach the school (a submitted change lands in front of dismissal
    // staff; a cancel deletes a child's real arrangement), so none has an
    // inverse that can un-notify anyone: all stay destructive. The driver tools
    // decide who may collect a child and who hears about it: same.
    const writes = (await advertised())
      .filter((t) => t.annotations?.readOnlyHint !== true)
      .map((t) => [t.name, t.annotations?.destructiveHint]);
    expect(writes.sort()).toEqual([
      ['schoolpass_add_driver', true],
      ['schoolpass_cancel_dismissal_change', true],
      ['schoolpass_cancel_dismissal_changes', true],
      ['schoolpass_remove_driver', true],
      ['schoolpass_set_notifications', true],
      ['schoolpass_submit_dismissal_change', true],
      ['schoolpass_update_driver', true],
    ]);
  });
});
