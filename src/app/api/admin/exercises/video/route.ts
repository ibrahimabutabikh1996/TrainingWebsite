import { NextResponse, type NextRequest } from "next/server";
import { requireAdmin } from "@/lib/authGuard";
import { confirmExerciseVideo, issueExerciseVideoSlot } from "@/lib/exerciseVideo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/admin/exercises/video — the coach uploads an exercise's video to R2.
 *
 *   { action: "slot" }                          → { path, uploadUrl }
 *   { action: "confirm", path, muscle, name }   → { url }
 *
 * The bytes go from the browser straight to the signed URL in between; see
 * `@/lib/exerciseVideo`. Same permission as saving the exercise itself.
 */
export async function POST(request: NextRequest) {
  const auth = await requireAdmin("exercises.edit");
  if (!auth.ok) return auth.response;

  try {
    const body = (await request.json().catch(() => null)) as
      | { action?: unknown; path?: unknown; muscle?: unknown; name?: unknown }
      | null;

    if (body?.action === "slot") {
      const slot = await issueExerciseVideoSlot();
      if (!slot.ok) return NextResponse.json({ error: slot.error }, { status: 500 });
      return NextResponse.json({ path: slot.path, uploadUrl: slot.uploadUrl });
    }

    if (body?.action === "confirm" && typeof body.path === "string") {
      const stored = await confirmExerciseVideo(
        body.path,
        typeof body.muscle === "string" ? body.muscle : "",
        typeof body.name === "string" ? body.name : ""
      );
      if (!stored.ok) return NextResponse.json({ error: stored.error }, { status: 400 });
      return NextResponse.json({ url: stored.url });
    }

    return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
  } catch (error) {
    console.error("Failed to handle an exercise video upload:", error);
    return NextResponse.json({ error: "تعذّر رفع الملف" }, { status: 500 });
  }
}
