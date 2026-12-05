import { NextResponse } from "next/server";
import { endSession, getSession } from "@/lib/authGuard";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

/* Signing out is now a server matter: the session cookie is httpOnly, so the
   browser cannot clear it on its own the way it used to clear `localStorage`.
 *
 * No auth check — asking to be signed out is not a privileged request, and
 * refusing it for an already-expired cookie would leave the stale hint cookie
 * behind on exactly the visitors who most need it gone. */
export async function POST() {
  /* Clearing the cookie only empties this browser; a copy taken earlier would
     still be good. Its id is recorded so the guards refuse it. A failure here
     must not keep anyone signed in, so the cookie is cleared regardless. */
  const session = await getSession();
  if (session?.sessionId) {
    try {
      await prisma.revoked_sessions.deleteMany({ where: { expires_at: { lt: new Date() } } });
      await prisma.revoked_sessions.createMany({
        data: [
          {
            id: session.sessionId,
            account_id: session.userId,
            expires_at: new Date(session.expiresAt * 1000),
          },
        ],
        skipDuplicates: true,
      });
    } catch (error) {
      console.error("[logout] Failed to record the signed-out session:", error);
    }
  }

  await endSession();
  return NextResponse.json({ success: true });
}
