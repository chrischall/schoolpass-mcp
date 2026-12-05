// Suite-wide guard: no test may touch the developer's real session cache.
//
// `createSessionCache` resolves its path from MCP_DATA_DIR/HOME, so any test
// with SCHOOLPASS_EMAIL + SCHOOLPASS_PASSWORD set would read and write
// ~/.schoolpass-mcp/session.json — non-hermetic, order-dependent, and able to
// leave a real file behind.
//
// Two independent guards, deliberately belt-and-braces:
//   1. The cache is OFF by default, so the ordinary suite never constructs one.
//   2. The path is pinned into a temp dir anyway, so a test that turns the cache
//      ON to exercise it still cannot reach $HOME.
// Both work through process.env, and a client handed an INJECTED env bypasses
// them (it falls back to os.homedir()), so the home tripwire asserts the
// outcome: a suite that creates ~/.schoolpass-mcp fails, and the debris is
// removed so the next run fails on its own mistakes only.
import { installHomeLeakGuard, isolateStateDir } from '@chrischall/mcp-utils/test';

const { realHome } = isolateStateDir({
  prefix: 'schoolpass-test-cache-',
  env: {
    SCHOOLPASS_SESSION_CACHE: 'false',
    SCHOOLPASS_SESSION_FILE: (dir) => `${dir}/session.json`,
  },
});
installHomeLeakGuard({ home: realHome, stateDirs: ['.schoolpass-mcp'], removeCreated: true });
