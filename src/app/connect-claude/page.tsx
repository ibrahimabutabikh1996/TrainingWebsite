import type { Metadata } from "next";
import { prisma } from "@/lib/db";
import { requireAdminAction } from "@/lib/authGuard";
import { MCP_URL, readAuthorizeRequest } from "@/lib/mcp/oauth";
import { isMissingTable } from "@/lib/store/catalog";
import { ApproveConnection, Connections, SignIn } from "./ConnectClaudeClient";
import "./connect-claude.css";

/* Where the coach, or a staff member, links Claude to the site, and unlinks it.
 *
 * Claude opens it with a sign-in request in the address; opened without one it
 * lists what that account connected. It asks for a panel session itself rather than
 * through `requireAdminPage`, whose redirect to /login would lose the request
 * Claude is waiting on. */

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "ربط كلود",
  robots: { index: false },
};

export default async function ConnectClaudePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireAdminAction("any");
  const params = await searchParams;

  const query: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === "string") query[key] = value;
  }
  const asking = "redirect_uri" in params || "client_id" in params;

  let content;
  if (asking && !readAuthorizeRequest((name) => query[name])) {
    content = <p className="cc-text">طلب الربط غير صالح. هذا الموقع يقبل الربط من كلود فقط.</p>;
  } else if (!session) {
    content = <SignIn />;
  } else if (asking) {
    content = <ApproveConnection username={session.username} isAdmin={session.isAdmin} query={query} />;
  } else {
    content = <Connections url={MCP_URL} connections={await connectionsOf(session.userId)} />;
  }

  return (
    <main className="cc-page">
      <section className="ui-card cc-card">
        <h1 className="cc-title">ربط كلود بالموقع</h1>
        {content}
      </section>
    </main>
  );
}

async function connectionsOf(accountId: string) {
  const day = new Intl.DateTimeFormat("ar-IQ", { dateStyle: "medium", timeZone: "Asia/Baghdad" });
  try {
    const rows = await prisma.mcp_connections.findMany({
      where: { account_id: accountId, refresh_hash: { not: null } },
      orderBy: { created_at: "desc" },
      select: { id: true, created_at: true, last_used_at: true },
    });
    return rows.map((row) => ({
      id: row.id,
      connectedOn: day.format(row.created_at),
      lastUsedOn: row.last_used_at ? day.format(row.last_used_at) : null,
    }));
  } catch (error) {
    if (!isMissingTable(error)) console.error("[mcp] Failed to read connections:", error);
    return [];
  }
}
