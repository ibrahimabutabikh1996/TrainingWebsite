import "server-only";
import { detectFileType, EXERCISE_VIDEO_RULE } from "@/lib/uploads";
import { r2Copy, r2Delete, r2GetHead, r2PresignedPut, r2PublicUrl, r2Size } from "@/lib/r2";

/**
 * An exercise's video, from the coach's browser to R2.
 *
 * The site plays exercise videos from R2 alone; Google Drive survives only as
 * the link printed in the PDF (`exercises.drive_url`). A clip is too large for
 * one request through the app, so it goes the way the content manager's
 * testimonials go — the browser PUTs it to a signed `pending/` slot, then asks
 * for it to be confirmed — with one difference: the confirm never reads the
 * video through the app. It reads the first bytes to learn what the file is,
 * and copies it to its place inside R2.
 *
 * Kept objects are sorted by muscle, the way the coach thinks of them:
 * `exercises/<muscle>/<exercise name>_<random>.<ext>`.
 */

const PENDING_PATH = /^pending\/exv_\d+_[0-9a-f]{8}$/;

/** Folder and file names come from the coach's words, so they are reduced to
 *  something that is safe as one path segment. */
function segment(value: string, fallback: string): string {
  const cleaned = value
    .replace(/[\\/<>:"|?*#%\x00-\x1f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/, "")
    .slice(0, 60);
  return cleaned || fallback;
}

export type ExerciseVideoSlot =
  | { ok: true; path: string; uploadUrl: string }
  | { ok: false; error: string };

export async function issueExerciseVideoSlot(): Promise<ExerciseVideoSlot> {
  const path = `pending/exv_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
  try {
    return { ok: true, path, uploadUrl: await r2PresignedPut(path) };
  } catch (error) {
    console.error("Failed to sign an exercise video upload URL:", error);
    return { ok: false, error: "تعذّر تجهيز الرفع" };
  }
}

export type StoredExerciseVideo = { ok: true; url: string } | { ok: false; error: string };

export async function confirmExerciseVideo(
  path: string,
  muscle: string,
  name: string
): Promise<StoredExerciseVideo> {
  /* Only a path `issueExerciseVideoSlot` could have named. */
  if (!PENDING_PATH.test(path)) {
    return { ok: false, error: "الملف غير موجود" };
  }

  try {
    const size = await r2Size(path);
    if (size === null) return { ok: false, error: "لم يُعثر على الملف المرفوع" };
    if (size === 0) return { ok: false, error: "الملف فارغ" };
    if (size > EXERCISE_VIDEO_RULE.maxBytes) {
      return {
        ok: false,
        error: `حجم الملف يتجاوز الحد المسموح (${Math.round(EXERCISE_VIDEO_RULE.maxBytes / (1024 * 1024))} ميغابايت)`,
      };
    }

    /* What the file is comes from its bytes, never from what the browser said. */
    const head = await r2GetHead(path, 32);
    if (!head.ok) return { ok: false, error: "لم يُعثر على الملف المرفوع" };
    const detected = detectFileType(new Uint8Array(await head.arrayBuffer()));
    if (!detected || !EXERCISE_VIDEO_RULE.allowed.includes(detected.type)) {
      return { ok: false, error: "الملف ليس فيديو مدعوماً (mp4 أو mov أو webm)" };
    }

    const unique = crypto.randomUUID().slice(0, 8);
    const key = `exercises/${segment(muscle, "بدون عضلة")}/${segment(name, "تمرين")}_${unique}.${detected.extension}`;
    const { error } = await r2Copy(path, key, detected.mime, "public, max-age=31536000, immutable");
    if (error) {
      console.error("Error storing an exercise video in R2:", error);
      return { ok: false, error: "تعذّر حفظ الملف في المخزن" };
    }
    return { ok: true, url: r2PublicUrl(key) };
  } catch (error) {
    console.error("Exception while confirming an exercise video:", error);
    return { ok: false, error: "حدث خطأ أثناء رفع الملف" };
  } finally {
    const { error } = await r2Delete(path);
    if (error) console.error(`Failed to delete a pending exercise video (${path}):`, error);
  }
}
