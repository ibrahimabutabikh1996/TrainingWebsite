import { MCP_URL } from "@/lib/mcp/oauth";
import { SITE_URL } from "@/lib/siteUrl";

/* Where Claude learns which server signs people in to /api/mcp. */
export function GET() {
  return Response.json({
    resource: MCP_URL,
    authorization_servers: [SITE_URL],
    bearer_methods_supported: ["header"],
  });
}
