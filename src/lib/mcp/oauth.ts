import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import { isAdminUsername, type Session } from "@/lib/session";
import { SITE_URL } from "@/lib/siteUrl";

/* Signing Claude in to the site.
 *
 * The coach, or a staff member, adds MCP_URL to Claude. Claude sends them to /connect-claude, they
 * approve, and Claude is handed a one-time code that it exchanges at
 * /api/mcp/token. Two rules decide who gets in, and both live in this folder's
 * callers rather than in anything Claude sends:
 *
 *   only Claude     the code is only ever sent to CLAUDE_CALLBACKS, so another
 *                   assistant that starts the same flow never receives one
 *   only the panel  approval needs an admin or staff session, and the account is
 *                   checked again on every request
 */

export const MCP_URL = `${SITE_URL}/api/mcp`;

export const CLAUDE_CLIENT_ID = "claude";

/** Claude's own addresses. The second is the one Anthropic has said it may move to. */
const CLAUDE_CALLBACKS = [
  "https://claude.ai/api/mcp/auth_callback",
  "https://claude.com/api/mcp/auth_callback",
];

export function isClaudeCallback(uri: unknown): uri is string {
  return typeof uri === "string" && CLAUDE_CALLBACKS.includes(uri);
}

const CODE_SECONDS = 5 * 60;
const ACCESS_SECONDS = 60 * 60;
/** A connection Claude has not refreshed for this long has to be approved again. */
const REFRESH_DAYS = 90;
const REFRESH_GRACE_SECONDS = 60;

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const newToken = () => randomBytes(32).toString("base64url");
const inSeconds = (seconds: number) => new Date(Date.now() + seconds * 1000);

/* ------------------------------------------------------------------ *
 * Approval
 * ------------------------------------------------------------------ */

export interface AuthorizeRequest {
  redirectUri: string;
  codeChallenge: string;
  state: string;
}

/** The request Claude opened the approval page with, or null if it is not one of Claude's. */
export function readAuthorizeRequest(get: (name: string) => unknown): AuthorizeRequest | null {
  const redirectUri = get("redirect_uri");
  const codeChallenge = get("code_challenge");
  const state = get("state");
  if (get("response_type") !== "code" || get("client_id") !== CLAUDE_CLIENT_ID) return null;
  if (!isClaudeCallback(redirectUri)) return null;
  if (get("code_challenge_method") !== "S256") return null;
  if (typeof codeChallenge !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(codeChallenge)) return null;
  return { redirectUri, codeChallenge, state: typeof state === "string" ? state : "" };
}

/** Records the approval and returns the address to send the browser back to. */
export async function approve(accountId: string, request: AuthorizeRequest): Promise<string> {
  /* Approvals Claude never came back for. */
  await prisma.mcp_connections.deleteMany({
    where: { refresh_hash: null, code_expires_at: { lt: new Date() } },
  });

  const code = newToken();
  await prisma.mcp_connections.create({
    data: {
      account_id: accountId,
      code_hash: hash(code),
      code_challenge: request.codeChallenge,
      redirect_uri: request.redirectUri,
      code_expires_at: inSeconds(CODE_SECONDS),
    },
  });

  const url = new URL(request.redirectUri);
  url.searchParams.set("code", code);
  if (request.state) url.searchParams.set("state", request.state);
  return url.toString();
}

/* ------------------------------------------------------------------ *
 * Tokens
 * ------------------------------------------------------------------ */

export interface TokenPair {
  access_token: string;
  refresh_token: string;
  token_type: "Bearer";
  expires_in: number;
}

function newPair() {
  const access = newToken();
  const refresh = newToken();
  const pair: TokenPair = {
    access_token: access,
    refresh_token: refresh,
    token_type: "Bearer",
    expires_in: ACCESS_SECONDS,
  };
  return {
    pair,
    columns: {
      access_hash: hash(access),
      access_expires_at: inSeconds(ACCESS_SECONDS),
      refresh_hash: hash(refresh),
      refreshed_at: new Date(),
    },
  };
}

/** Null when the code is unknown, used, expired, or not this caller's. */
export async function exchangeCode(
  code: string,
  verifier: string,
  redirectUri: string
): Promise<TokenPair | null> {
  const { pair, columns } = newPair();
  /* One statement, so the same code sent twice at once succeeds once. */
  const used = await prisma.mcp_connections.updateMany({
    where: {
      code_hash: hash(code),
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      redirect_uri: redirectUri,
      code_expires_at: { gt: new Date() },
    },
    data: { ...columns, code_hash: null, code_challenge: null, code_expires_at: null },
  });
  return used.count === 1 ? pair : null;
}

/** Null when the refresh token is unknown, replaced, or too old. */
export async function refreshTokens(refreshToken: string): Promise<TokenPair | null> {
  const presented = hash(refreshToken);
  const row = await prisma.mcp_connections.findFirst({
    where: { OR: [{ refresh_hash: presented }, { previous_refresh_hash: presented }] },
    select: { id: true, refresh_hash: true, refreshed_at: true },
  });
  if (!row?.refresh_hash || !row.refreshed_at) return null;

  const age = (Date.now() - row.refreshed_at.getTime()) / 1000;
  if (row.refresh_hash === presented ? age > REFRESH_DAYS * 86_400 : age > REFRESH_GRACE_SECONDS) {
    /* Too old, or a replaced token turning up later — which is what a stolen
       one looks like. Either way the coach approves again. */
    await prisma.mcp_connections.deleteMany({ where: { id: row.id } });
    return null;
  }

  const { pair, columns } = newPair();
  await prisma.mcp_connections.updateMany({
    where: { id: row.id },
    data: { ...columns, previous_refresh_hash: row.refresh_hash },
  });
  return pair;
}

/**
 * The coach or staff member this access token acts for, or null. What a staff
 * member may do is not read here: the guards look it up on every request.
 *
 * `issuedAt` is when the connection was approved, so the guards refuse it after
 * a password change exactly as they refuse an old browser session.
 */
export async function sessionFromAccessToken(token: string): Promise<Session | null> {
  const row = await prisma.mcp_connections.findUnique({
    where: { access_hash: hash(token) },
    select: { id: true, account_id: true, access_expires_at: true, created_at: true },
  });
  if (!row?.access_expires_at || row.access_expires_at <= new Date()) return null;

  const account = await prisma.accounts.findUnique({
    where: { id: row.account_id },
    select: { id: true, username: true, staff_accounts: { select: { account_id: true } } },
  });
  if (!account) return null;
  const isAdmin = isAdminUsername(account.username);
  if (!isAdmin && !account.staff_accounts) return null;

  await prisma.mcp_connections.updateMany({
    where: { id: row.id },
    data: { last_used_at: new Date() },
  });

  return {
    userId: account.id,
    username: account.username,
    isAdmin,
    isStaff: !isAdmin,
    issuedAt: Math.floor(row.created_at.getTime() / 1000),
    expiresAt: Math.floor(row.access_expires_at.getTime() / 1000),
  };
}
