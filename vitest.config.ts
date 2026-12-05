import { defineFleetConfig } from '@chrischall/mcp-utils/test/vitest';

// Coverage-enforced: `npm run test:coverage` (wired into CI) fails the build on
// any regression below 100%. Genuinely-unreachable defensive branches are
// excluded inline with `/* v8 ignore next */`. The bare `npm test` stays
// coverage-free for fast local iteration.
export default defineFleetConfig({
  // Pins the session cache off and into a temp dir, and fails the suite if
  // anything reaches the developer's real ~/.schoolpass-mcp — see tests/_setup.ts.
  setupFiles: ['./tests/_setup.ts'],
  // Nested checkouts of this same repo outside `.claude/` (agent worktrees).
  exclude: ['**/worktrees/**'],
  coverage100: true,
});
