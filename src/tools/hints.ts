/**
 * Context-group hints, published on each tool as `_meta.mint` (mcp-host's
 * `mintHintSchema`, spec 2026-11-03 D4), built by `@chrischall/mcp-utils/mint`.
 * Every tool here is in the `school` domain. The healthcheck carries none: it
 * joins no group (the host's `all` connector only).
 */
import { mintMeta } from '@chrischall/mcp-utils/mint';

/** `_meta` for a SchoolPass tool: `schoolMeta('whats-on', { canonical: true })`. */
export const schoolMeta = mintMeta('school');
