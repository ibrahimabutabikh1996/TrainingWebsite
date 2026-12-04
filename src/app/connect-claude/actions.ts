"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireAdminAction } from "@/lib/authGuard";
import { approve, readAuthorizeRequest } from "@/lib/mcp/oauth";
import { isMissingTable } from "@/lib/store/catalog";

/* `requireAdminAction()` with no permission named: the coach only. */

const DENIED = { success: false as const, error: "هذه الصفحة للأدمن فقط" };

/** Approves the connection and returns Claude's address to go back to. */
export async function approveConnection(
  query: Record<string, string>
): Promise<{ success: true; redirectTo: string } | { success: false; error: string }> {
  const session = await requireAdminAction();
  if (!session) return DENIED;

  /* Read again here: the page's own check ran on what the browser was shown. */
  const request = readAuthorizeRequest((name) => query?.[name]);
  if (!request) return { success: false, error: "طلب الربط غير صالح" };

  try {
    return { success: true, redirectTo: await approve(session.userId, request) };
  } catch (error) {
    if (isMissingTable(error)) {
      return {
        success: false,
        error: "جدول الربط غير موجود بعد — شغّل ملف prisma/manual/2026-12-04-mcp-connections.sql في Supabase",
      };
    }
    console.error("[mcp] Failed to approve a connection:", error);
    return { success: false, error: "تعذّر إتمام الربط" };
  }
}

/** Disconnects one Claude. It stops working on its next request. */
export async function revokeConnection(id: string): Promise<{ success: boolean; error?: string }> {
  const session = await requireAdminAction();
  if (!session) return DENIED;

  try {
    await prisma.mcp_connections.deleteMany({ where: { id: String(id), account_id: session.userId } });
    revalidatePath("/connect-claude");
    return { success: true };
  } catch (error) {
    console.error("[mcp] Failed to revoke a connection:", error);
    return { success: false, error: "تعذّر إلغاء الربط" };
  }
}
