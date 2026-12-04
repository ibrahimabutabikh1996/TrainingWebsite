import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import type { Session } from "@/lib/session";

/**
 * Who a Claude request is acting as.
 *
 * Claude calls /api/mcp with a token of its own rather than the browser's
 * cookie. That route checks the token, then runs the tool inside this scope,
 * and `getSession` in @/lib/authGuard answers with it. So every tool goes
 * through the same guards as the panel, and the token opens nothing but
 * /api/mcp.
 */
export const mcpSession = new AsyncLocalStorage<Session>();
