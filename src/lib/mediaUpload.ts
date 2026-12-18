"use client";

import { DEFAULT_MAX_EDGE } from "@/lib/cropUtils";
import { compressForUpload } from "@/lib/imageUpload";
import { beginUpload } from "@/lib/uploadProgress";
import { uploadToSignedUrlWithProgress } from "@/lib/signedUpload";
import { parseJsonBody, xhrUpload } from "@/lib/xhrUpload";

/* The coach's side of an upload: prepare the picture, send it, report the whole
 * journey to the window.
 *
 * Two screens do this — the content manager, including its media library and
 * testimonials editor, and the nutrition library — and they used to do it
 * differently. The content manager compressed with a progress callback and then
 * counted to ninety on a `setInterval` while the request was in flight; the
 * nutrition form did neither and showed a disabled button. Both now go through
 * here, so the number on screen is the same number in both places and it is a
 * measurement rather than an estimate.
 *
 * Compression is the first fifteen percent of the bar and the transfer is the
 * rest — see `@/lib/uploadProgress` for why the transfer stops just short of a
 * hundred until the server has answered.
 */

interface MediaUploadOptions {
  /** Longest edge to keep, in pixels. Sized by the surface the image lands on. */
  maxEdge?: number;
  /** Shown in the window instead of the file's own name — a cropped file has none worth reading. */
  displayName?: string;
}

/**
 * Compresses `file` if it is an image, stores it, and returns its public
 * address — or null if anything refused it, having already said so in the
 * window.
 */
export async function uploadMediaWithProgress(
  file: File,
  { maxEdge = DEFAULT_MAX_EDGE, displayName }: MediaUploadOptions = {}
): Promise<string | null> {
  const task = beginUpload(displayName || file.name, file.size);

  try {
    /* Non-images come back untouched — `CMS_MEDIA_RULE` also allows video and
       audio for testimonials, and compressing those would mangle them. */
    const prepared = await compressForUpload(file, maxEdge, (percent: number) =>
      task.preparing(percent)
    );
    task.preparing(100);

    /* The bytes go straight to storage, not through the app: Vercel refuses a
       request body over ~4.5 MB, which a testimonial video easily is. The app
       names the slot first and checks the stored file afterwards — see
       `issueCmsMediaSlot` in `@/lib/cmsMedia`. */
    /* Everything waits in R2 instead of Supabase, pictures included, so an
       upload costs no Supabase egress even on the way in. `av` is the R2 slot's
       name from when only clips used it — see `CmsMediaTarget` in
       `@/lib/cmsMedia`. */
    const target = "av";

    const slotResponse = await fetch("/api/admin/media", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "slot", target }),
    });
    const slot = parseJsonBody<{
      bucket?: string;
      path?: string;
      token?: string;
      uploadUrl?: string;
      error?: string;
    }>(await slotResponse.text());

    if (!slotResponse.ok || !slot?.path || !(slot.uploadUrl || (slot.bucket && slot.token))) {
      task.fail(slot?.error ?? "تعذّر تجهيز الرفع");
      return null;
    }

    if (slot.uploadUrl) {
      /* A plain PUT of the file to the address the server signed. */
      const sent = await xhrUpload({
        url: slot.uploadUrl,
        method: "PUT",
        body: prepared,
        headers: { "Content-Type": prepared.type || "application/octet-stream" },
        onProgress: (percent) => task.uploading(percent),
      });
      if (sent.status < 200 || sent.status >= 300) {
        throw new Error("تعذّر رفع الملف");
      }
    } else {
      await uploadToSignedUrlWithProgress({
        bucket: slot.bucket!,
        path: slot.path,
        token: slot.token!,
        file: prepared,
        onProgress: (percent) => task.uploading(percent),
      });
    }

    const response = await fetch("/api/admin/media", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "confirm", path: slot.path, target }),
    });

    const parsed = parseJsonBody<{ url?: string; error?: string }>(await response.text());

    if (response.ok && parsed?.url) {
      task.done();
      return parsed.url;
    }

    task.fail(parsed?.error ?? "تعذّر رفع الملف");
    return null;
  } catch (error) {
    console.error("Media upload failed:", error);
    task.fail(error instanceof Error ? error.message : "تعذّر رفع الملف");
    return null;
  }
}
