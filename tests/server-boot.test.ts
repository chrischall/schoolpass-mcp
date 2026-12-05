/**
 * End-to-end boot guard: spawn the REAL built artifacts — the npm bin with
 * node_modules, and the `.mcpb` bundle copied ALONE into an empty dir — and run
 * the install-time handshake (`initialize` → `tools/list`) with NO credentials,
 * which also proves the deferred-config-error pattern end to end.
 *
 * `minTools` is a LOWER BOUND, never an exact count (tests/index.test.ts owns
 * the exact roster), so a branch that adds a tool never breaks this file.
 */
import { join } from 'node:path';
import { defineServerBootSuite } from '@chrischall/mcp-utils/test';

defineServerBootSuite({
  root: join(import.meta.dirname, '..'),
  minTools: 9,
  mustInclude: ['schoolpass_healthcheck', 'schoolpass_list_students'],
  blankEnv: ['SCHOOLPASS_EMAIL', 'SCHOOLPASS_PASSWORD', 'SCHOOLPASS_SCHOOL_CODE'],
});
