import { SITE_URL } from "@/lib/siteUrl";

/* The addresses Claude signs in through — see @/lib/mcp/oauth. */
export function GET() {
  return Response.json({
    issuer: SITE_URL,
    authorization_endpoint: `${SITE_URL}/connect-claude`,
    token_endpoint: `${SITE_URL}/api/mcp/token`,
    registration_endpoint: `${SITE_URL}/api/mcp/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: ["none"],
    code_challenge_methods_supported: ["S256"],
  });
}
