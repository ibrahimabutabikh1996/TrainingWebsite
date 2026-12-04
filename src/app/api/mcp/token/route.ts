import { exchangeCode, refreshTokens } from "@/lib/mcp/oauth";

/* Where Claude turns an approval into a token, and renews it. */
export async function POST(request: Request) {
  const form = new URLSearchParams(await request.text());
  const field = (name: string) => form.get(name) ?? "";

  try {
    const grant = field("grant_type");
    if (grant !== "authorization_code" && grant !== "refresh_token") {
      return Response.json({ error: "unsupported_grant_type" }, { status: 400 });
    }

    const tokens =
      grant === "authorization_code"
        ? await exchangeCode(field("code"), field("code_verifier"), field("redirect_uri"))
        : await refreshTokens(field("refresh_token"));

    return tokens
      ? Response.json(tokens)
      : Response.json({ error: "invalid_grant" }, { status: 400 });
  } catch (error) {
    console.error("[mcp] Token request failed:", error);
    return Response.json({ error: "server_error" }, { status: 500 });
  }
}
