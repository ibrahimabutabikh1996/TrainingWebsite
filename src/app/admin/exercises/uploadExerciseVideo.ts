"use client";

import { beginUpload } from "@/lib/uploadProgress";
import { parseJsonBody, xhrUpload } from "@/lib/xhrUpload";

/**
 * Sends one exercise video to R2 and returns its public address, or null if
 * anything refused it — having already said why in the upload window.
 *
 * Three steps, all through `POST /api/admin/exercises/video`: ask for a signed
 * slot, PUT the bytes straight to it (Vercel refuses bodies over ~4.5 MB, and
 * these are tens of megabytes), then confirm — which checks the file and files
 * it under its muscle. See `@/lib/exerciseVideo`.
 */
export async function uploadExerciseVideo(
  file: File,
  muscle: string,
  name: string
): Promise<string | null> {
  const task = beginUpload(file.name, file.size);
  const endpoint = "/api/admin/exercises/video";

  try {
    task.preparing(100);
    const slotResponse = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "slot" }),
    });
    const slot = parseJsonBody<{ path?: string; uploadUrl?: string; error?: string }>(
      await slotResponse.text()
    );
    if (!slotResponse.ok || !slot?.path || !slot.uploadUrl) {
      task.fail(slot?.error ?? "تعذّر تجهيز الرفع");
      return null;
    }

    const sent = await xhrUpload({
      url: slot.uploadUrl,
      method: "PUT",
      body: file,
      headers: { "Content-Type": file.type || "application/octet-stream" },
      onProgress: (percent) => task.uploading(percent),
    });
    if (sent.status < 200 || sent.status >= 300) {
      throw new Error("تعذّر رفع الملف");
    }

    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "confirm", path: slot.path, muscle, name }),
    });
    const parsed = parseJsonBody<{ url?: string; error?: string }>(await response.text());
    if (response.ok && parsed?.url) {
      task.done();
      return parsed.url;
    }

    task.fail(parsed?.error ?? "تعذّر رفع الملف");
    return null;
  } catch (error) {
    console.error("Exercise video upload failed:", error);
    task.fail(error instanceof Error ? error.message : "تعذّر رفع الملف");
    return null;
  }
}
