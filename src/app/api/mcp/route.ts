import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/server";
import { requireAdmin } from "@/lib/authGuard";
import { sessionFromAccessToken } from "@/lib/mcp/oauth";
import { mcpSession } from "@/lib/mcp/sessionScope";
import { createSiteServer } from "@/lib/mcp/server";
import { SITE_URL } from "@/lib/siteUrl";

/* The address Claude talks to. Signing in is in @/lib/mcp/oauth, and what
   Claude may do is in @/lib/mcp/server. */

export const runtime = "nodejs";

/* Claude starts signing in when it sees this answer, and only then. */
function signInFirst() {
  return Response.json(
    { error: "unauthorized" },
    {
      status: 401,
      headers: {
        "WWW-Authenticate": `Bearer resource_metadata="${SITE_URL}/.well-known/oauth-protected-resource/api/mcp"`,
      },
    }
  );
}

async function handle(request: Request) {
  const token = /^Bearer (.+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  const session = token ? await sessionFromAccessToken(token) : null;
  if (!session) return signInFirst();

  return mcpSession.run(session, async () => {
    /* The same check the panel makes, which also refuses a connection approved
       before the account's last password change. "any" lets staff in; which
       tools they get is decided in createSiteServer. */
    const auth = await requireAdmin("any");
    if (!auth.ok) return signInFirst();

    /* One server per request and a plain JSON answer: nothing is kept in memory
       between requests, which a serverless deployment could not honour. */
    if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
    const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
    await createSiteServer(auth.session).connect(transport);
    return transport.handleRequest(request);
  });
}

export { handle as GET, handle as POST, handle as DELETE };
