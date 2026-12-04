import { CLAUDE_CLIENT_ID, isClaudeCallback } from "@/lib/mcp/oauth";

/* Claude introduces itself here before signing in. Anything whose address is
   not Claude's is refused; nothing is stored, since there is only one client. */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const redirectUris = Array.isArray(body?.redirect_uris) ? body.redirect_uris.filter(isClaudeCallback) : [];

  if (redirectUris.length === 0) {
    return Response.json(
      { error: "invalid_redirect_uri", error_description: "This server accepts connections from Claude only." },
      { status: 400 }
    );
  }

  return Response.json(
    {
      client_id: CLAUDE_CLIENT_ID,
      client_name: "Claude",
      redirect_uris: redirectUris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
    { status: 201 }
  );
}
