import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { checkManifestRoster, createTestHarness } from '@chrischall/mcp-utils/test';
import { TOOL_REGISTRARS } from '../src/registrars.js';
import { SchoolPassClient } from '../src/client.js';

/** The exact tool roster this server registers. Update deliberately. */
const EXPECTED_TOOLS = [
  'schoolpass_healthcheck',
  'schoolpass_whoami',
  'schoolpass_list_students',
  'schoolpass_get_profile',
  'schoolpass_list_drivers',
  'schoolpass_list_notification_settings',
  'schoolpass_set_notifications',
  'schoolpass_update_driver',
  'schoolpass_add_driver',
  'schoolpass_remove_driver',
  'schoolpass_get_calendar',
  'schoolpass_list_pickup_changes',
  'schoolpass_list_dismissal_locations',
  'schoolpass_get_school_info',
  'schoolpass_list_activities',
  'schoolpass_submit_dismissal_change',
  'schoolpass_cancel_dismissal_change',
  'schoolpass_cancel_dismissal_changes',
].sort();

/** Apply every registrar with a no-credential client (registration does no I/O). */
async function harnessWithAllTools() {
  const client = new SchoolPassClient({ env: {} });
  return createTestHarness((server) => {
    for (const register of TOOL_REGISTRARS) register(server, client);
  });
}

describe('tool roster', () => {
  it('registers exactly the expected tools', async () => {
    const h = await harnessWithAllTools();
    const names = (await h.listTools()).map((t) => t.name).sort();
    expect(names).toEqual(EXPECTED_TOOLS);
    await h.close();
  });

  it('every registered tool has a non-empty description', async () => {
    const h = await harnessWithAllTools();
    const result = await h.client.listTools();
    for (const tool of result.tools) {
      expect(tool.description, `${tool.name} description`).toBeTruthy();
      expect((tool.description ?? '').length).toBeGreaterThan(20);
    }
    await h.close();
  });
});

describe('manifest.json tools', () => {
  // The .mcpb manifest's `tools` array is what a hosted enabledTools allowlist
  // and the marketplace listing read; an absent or stale list shows zero (or
  // the wrong) tools there. Pin it (and the README's table) to the real roster.
  it('lists exactly the registered tools, each described, as does the README', () => {
    expect(
      checkManifestRoster({ root: join(import.meta.dirname, '..'), registered: EXPECTED_TOOLS, readme: true, prefix: 'schoolpass' }),
    ).toEqual([]);
  });
});
