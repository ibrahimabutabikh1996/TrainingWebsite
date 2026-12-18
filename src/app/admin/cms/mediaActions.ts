"use server";

import { dangerouslyDeleteBySrcImage } from "@vercel/functions";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireAdminAction } from "@/lib/authGuard";
import { isPrivatePath, isStoragePath } from "@/lib/attachments";
import { PLACEHOLDER_IMAGE } from "@/lib/placeholderImage";
import { PUBLIC_MEDIA_BUCKET, storagePathOf, supabaseAdmin, UPLOADS_BUCKET } from "@/lib/supabaseAdmin";
import { r2Delete, r2KeyOf, r2List, r2PublicUrl, R2_MEDIA_PREFIX } from "@/lib/r2";
import type { JsonRecord } from "@/types";

/* The media library: every file the panel uploaded and every file a trainee
 * sent in, where each is used, and deleting one for good.
 *
 * Two kinds of file, with different rules. What the panel uploads is public
 * page content, open to anyone who may manage the site's content. What a
 * trainee sends — body photographs, receipts, medical analyses — is the owner's
 * alone to see here, whatever a staff member has been given.
 *
 * A file is named by what the rest of the project already calls it: its public
 * address for the panel's, its storage path for a trainee's. Exercise videos
 * are not part of this and cannot be reached through it — `r2KeyOf` refuses
 * everything outside `media/`. */

export type MediaKind = "image" | "video" | "audio" | "document";

export interface LibraryFile {
  /** The public address of a panel file, or the storage path of a trainee's. */
  ref: string;
  owner: "admin" | "trainee";
  kind: MediaKind;
  /** Bytes. */
  size: number;
  /** ISO time it was stored. */
  time: string;
  /** Where the site uses it, in words. Empty when nothing does. */
  usedIn: string[];
  /** A trainee is still filling in the form this belongs to. */
  inProgress: boolean;
}

export type LibraryListing =
  | { ok: true; files: LibraryFile[]; warning: string | null }
  | { ok: false; error: string };

export type LibraryDeletion =
  /* `notes` is what is left to know about a file that did go. */
  | { ok: true; notes: string[] }
  | { ok: false; error: string };

const DENIED = "غير مصرح لك بهذا الإجراء";

/* ------------------------------------------------------------------ *
 * Naming a file
 * ------------------------------------------------------------------ */

type Target =
  | { store: "r2"; key: string }
  | { store: "public"; path: string }
  | { store: "trainee"; path: string };

/** What `ref` points at, or null when it is not a file this library manages. */
function targetOf(ref: unknown): Target | null {
  if (typeof ref !== "string" || !ref) return null;

  const key = r2KeyOf(ref);
  if (key) return { store: "r2", key };

  const path = isStoragePath(ref) ? ref : storagePathOf(ref);
  if (!path || !isStoragePath(path)) return null;
  return { store: isPrivatePath(path) ? "trainee" : "public", path };
}

/** One string per file, the same for every address that has ever named it. */
function identity(ref: unknown): string | null {
  const target = targetOf(ref);
  if (!target) return null;
  return target.store === "r2" ? `r2:${target.key}` : `${target.store}:${target.path}`;
}

function kindOf(mime: string, name: string): MediaKind {
  const [family] = mime.split("/");
  if (family === "image" || family === "video" || family === "audio") return family;
  if (/\.(mp4|mov|webm|m4v)$/i.test(name)) return "video";
  if (/\.(mp3|m4a|wav|ogg|aac)$/i.test(name)) return "audio";
  if (/\.(jpe?g|png|webp|gif|avif|heic)$/i.test(name)) return "image";
  return "document";
}

/* ------------------------------------------------------------------ *
 * Where files are used
 * ------------------------------------------------------------------ */

/** Walks stored JSON and reports each string with the top-level key it sits under. */
function eachString(value: unknown, visit: (text: string, topKey: string) => void, topKey = ""): void {
  if (typeof value === "string") visit(value, topKey);
  else if (Array.isArray(value)) value.forEach((item) => eachString(item, visit, topKey));
  else if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) eachString(item, visit, topKey || key);
  }
}

const PAGE_PLACES: Array<[RegExp, string]> = [
  [/^testimonials$/, "نتائج المشتركين"],
  [/^hero_/, "الرئيسية"],
  [/^coach_/, "قسم المدرب"],
  [/^card\d+_/, "الخطط والاشتراكات"],
  [/^off_card/, "بطاقات العروض الخاصة"],
  [/^contact_/, "معلومات التواصل"],
  [/^login_/, "صفحة الدخول"],
];

function settingsPlace(rowId: string, key: string): string {
  if (rowId === "store_settings") return "إعدادات المتجر";
  const place = PAGE_PLACES.find(([pattern]) => pattern.test(key))?.[1] ?? "محتوى الموقع";
  return rowId === "landing_draft" ? `${place} (مسودة)` : place;
}

/** Every place a panel file is used, by the file's identity. */
async function panelUsage(): Promise<Map<string, Set<string>>> {
  const [settings, products, courses, challenges] = await Promise.all([
    prisma.site_settings.findMany({ select: { id: true, content_ar: true } }),
    prisma.store_products.findMany({
      select: { name: true, image_url: true, images: true, flavor_images: true },
    }),
    prisma.courses.findMany({
      where: { cover_image: { not: null } },
      select: { name: true, cover_image: true },
    }),
    prisma.challenges.findMany({
      where: { video_url: { not: null } },
      select: { title: true, video_url: true },
    }),
  ]);

  const usage = new Map<string, Set<string>>();
  const add = (ref: unknown, place: string) => {
    const id = identity(ref);
    if (!id) return;
    const places = usage.get(id) ?? new Set<string>();
    places.add(place);
    usage.set(id, places);
  };

  for (const row of settings) {
    eachString(row.content_ar, (text, key) => add(text, settingsPlace(row.id, key)));
  }
  for (const p of products) {
    eachString([p.image_url, p.images, p.flavor_images], (text) => add(text, `منتج: ${p.name}`));
  }
  for (const c of courses) add(c.cover_image, `غلاف كورس: ${c.name}`);
  for (const c of challenges) add(c.video_url, `تحدٍّ: ${c.title}`);

  return usage;
}

/* ------------------------------------------------------------------ *
 * Listing
 * ------------------------------------------------------------------ */

interface StoredObject {
  bucket_id: string;
  name: string;
  size: number;
  mime: string;
  time: string;
}

async function r2Files(): Promise<Array<{ url: string; size: number; time: string }>> {
  const files: Array<{ url: string; size: number; time: string }> = [];
  let token: string | undefined;
  do {
    const page = await r2List(R2_MEDIA_PREFIX, token);
    for (const object of page.objects) {
      files.push({ url: r2PublicUrl(object.key), size: object.size, time: object.lastModified });
    }
    token = page.next ?? undefined;
  } while (token);
  return files;
}

export async function listLibraryServer(): Promise<LibraryListing> {
  const session = await requireAdminAction("cms.view");
  if (!session) return { ok: false, error: DENIED };
  const seesTrainees = session.isAdmin;

  try {
    /* Read from Supabase's own index of its objects. The storage API lists one
       folder per request, and every registration has a folder of its own. */
    const buckets = seesTrainees ? [PUBLIC_MEDIA_BUCKET, UPLOADS_BUCKET] : [PUBLIC_MEDIA_BUCKET];
    const [objects, r2, usage, traineeRefs, openItems] = await Promise.all([
      prisma.$queryRaw<StoredObject[]>`
        SELECT bucket_id,
               name,
               COALESCE((metadata->>'size')::float8, 0) AS size,
               COALESCE(metadata->>'mimetype', '') AS mime,
               to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS time
        FROM storage.objects
        WHERE bucket_id = ANY(${buckets})`,
      /* R2 not answering leaves the rest listed, and the screen says so. */
      r2Files().catch((error) => {
        console.error("Failed to list R2 media:", error);
        return null;
      }),
      panelUsage(),
      seesTrainees
        ? prisma.$queryRaw<Array<{ path: string; fullname: string | null }>>`
            SELECT DISTINCT v #>> '{}' AS path, p.d->>'fullname' AS fullname
            FROM (
              SELECT CASE WHEN jsonb_typeof(data) = 'string' THEN (data #>> '{}')::jsonb ELSE data END AS d
              FROM public.profiles
            ) p
            CROSS JOIN LATERAL jsonb_path_query(
              p.d, 'strict $.** ? (@.type() == "string" && @ starts with "usersData/")'
            ) v`
        : [],
      seesTrainees
        ? prisma.upload_items.findMany({
            where: { upload_sessions: { status: "open", expires_at: { gt: new Date() } } },
            select: { storage_path: true },
          })
        : [],
    ]);

    const trainees = new Map<string, Set<string>>();
    for (const { path, fullname } of traineeRefs) {
      const names = trainees.get(path) ?? new Set<string>();
      names.add(fullname?.trim() || "مشترك بلا اسم");
      trainees.set(path, names);
    }
    const open = new Set(openItems.map((item) => item.storage_path));

    const files: LibraryFile[] = [];
    for (const object of objects) {
      const base = { kind: kindOf(object.mime, object.name), size: object.size, time: object.time };

      if (object.bucket_id === UPLOADS_BUCKET) {
        if (!isStoragePath(object.name) || !isPrivatePath(object.name)) continue;
        const usedIn = [...(trainees.get(object.name) ?? [])];
        files.push({
          ...base,
          ref: object.name,
          owner: "trainee",
          usedIn,
          inProgress: usedIn.length === 0 && open.has(object.name),
        });
        continue;
      }

      if (!object.name.startsWith("images/") || object.name.endsWith(".emptyFolderPlaceholder")) continue;
      const ref = supabaseAdmin.storage.from(PUBLIC_MEDIA_BUCKET).getPublicUrl(object.name).data.publicUrl;
      files.push({
        ...base,
        ref,
        owner: "admin",
        usedIn: [...(usage.get(`public:${object.name}`) ?? [])],
        inProgress: false,
      });
    }

    for (const { url, size, time } of r2 ?? []) {
      files.push({
        ref: url,
        owner: "admin",
        kind: kindOf("", url),
        size,
        time,
        usedIn: [...(usage.get(identity(url) ?? "") ?? [])],
        inProgress: false,
      });
    }

    files.sort((a, b) => (Date.parse(b.time) || 0) - (Date.parse(a.time) || 0));
    return {
      ok: true,
      files,
      warning: r2 === null ? "تعذّر الاتصال بـ Cloudflare، فالملفات المخزونة هناك غير ظاهرة الآن." : null,
    };
  } catch (error) {
    console.error("Failed to list the media library:", error);
    return { ok: false, error: "تعذّر تحميل مكتبة الوسائط" };
  }
}

/* ------------------------------------------------------------------ *
 * Deleting
 * ------------------------------------------------------------------ */

/**
 * Takes one file out of stored JSON, in place. Returns whether it was there.
 *
 * Out of a list it is removed; a clip's or a cover's field is emptied; any other
 * field is a picture the page expects, and gets the placeholder.
 * `withoutMedia` in AdminCMSClient does the same to the copy being edited.
 */
function scrub(value: unknown, id: string, blank: (key: string) => string): boolean {
  if (!value || typeof value !== "object") return false;
  let changed = false;

  if (Array.isArray(value)) {
    for (let i = value.length - 1; i >= 0; i--) {
      if (typeof value[i] === "string" && identity(value[i]) === id) {
        value.splice(i, 1);
        changed = true;
      } else if (scrub(value[i], id, blank)) changed = true;
    }
    return changed;
  }

  const record = value as JsonRecord;
  for (const key of Object.keys(record)) {
    if (typeof record[key] === "string" && identity(record[key]) === id) {
      record[key] = blank(key);
      changed = true;
    } else if (scrub(record[key], id, blank)) changed = true;
  }
  return changed;
}

async function unlinkPanelFile(id: string): Promise<void> {
  const [settings, products, courses, challenges] = await Promise.all([
    prisma.site_settings.findMany({ select: { id: true, content_ar: true } }),
    prisma.store_products.findMany({
      select: { id: true, image_url: true, images: true, flavor_images: true },
    }),
    prisma.courses.findMany({
      where: { cover_image: { not: null } },
      select: { id: true, cover_image: true },
    }),
    prisma.challenges.findMany({
      where: { video_url: { not: null } },
      select: { id: true, video_url: true },
    }),
  ]);

  const writes = [];
  for (const row of settings) {
    const content = row.content_ar;
    const blank = (key: string) =>
      row.id === "store_settings" || key === "media_url" || key === "poster_url" ? "" : PLACEHOLDER_IMAGE;
    if (content && scrub(content, id, blank)) {
      writes.push(prisma.site_settings.update({ where: { id: row.id }, data: { content_ar: content } }));
    }
  }

  for (const row of products) {
    const images = row.images.filter((src) => identity(src) !== id);
    const flavors = Array.isArray(row.flavor_images) ? row.flavor_images : [];
    const flavorImages = flavors.filter((item) => identity((item as JsonRecord | null)?.src) !== id);
    const wasCover = identity(row.image_url) === id;
    if (!wasCover && images.length === row.images.length && flavorImages.length === flavors.length) continue;
    writes.push(
      prisma.store_products.update({
        where: { id: row.id },
        data: {
          images,
          image_url: wasCover ? images[0] ?? null : row.image_url,
          flavor_images: flavorImages as object,
        },
      })
    );
  }

  const covers = courses.filter((c) => identity(c.cover_image) === id).map((c) => c.id);
  if (covers.length > 0) {
    writes.push(
      prisma.courses.updateMany({ where: { id: { in: covers } }, data: { cover_image: PLACEHOLDER_IMAGE } })
    );
  }
  const clips = challenges.filter((c) => identity(c.video_url) === id).map((c) => c.id);
  if (clips.length > 0) {
    writes.push(prisma.challenges.updateMany({ where: { id: { in: clips } }, data: { video_url: null } }));
  }

  if (writes.length === 0) return;
  /* All or none: a half-unlinked file would be listed as still in use. */
  await prisma.$transaction(writes);
  revalidatePath("/");
  revalidatePath("/store", "layout");
  revalidatePath("/admin/store", "layout");
}

/** Drops the path out of a trainee's answers, the kept months included. */
function dropPath(value: unknown, id: string): boolean {
  if (!value || typeof value !== "object") return false;
  let changed = false;

  if (Array.isArray(value)) {
    for (let i = value.length - 1; i >= 0; i--) {
      if (typeof value[i] === "string" && identity(value[i]) === id) {
        value.splice(i, 1);
        changed = true;
      } else if (dropPath(value[i], id)) changed = true;
    }
    return changed;
  }

  const record = value as JsonRecord;
  for (const key of Object.keys(record)) {
    const item = record[key];
    if (typeof item === "string" && identity(item) === id) {
      delete record[key];
      changed = true;
    } else if (dropPath(item, id)) {
      if (Array.isArray(item) && item.length === 0) delete record[key];
      changed = true;
    }
  }
  return changed;
}

async function unlinkTraineeFile(path: string): Promise<void> {
  const holders = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT id::text AS id FROM public.profiles WHERE strpos(data::text, ${path}) > 0`;

  for (const { id } of holders) {
    const profile = await prisma.profiles.findUnique({ where: { id }, select: { data: true } });
    if (!profile) continue;
    const blob = (typeof profile.data === "string" ? JSON.parse(profile.data) : profile.data) as JsonRecord;
    if (!dropPath(blob, `trainee:${path}`)) continue;
    await prisma.profiles.update({ where: { id }, data: { data: blob } });
    revalidatePath(`/admin/profile/${id}`);
  }
}

/**
 * Asks Cloudflare to forget its cached copy of an R2 address.
 *
 * Measured: a picture deleted from the bucket goes on being served from that
 * cache, and it is stored as good for a year. Purging needs a token R2's own
 * keys do not cover, so without these two variables nothing is asked, and the
 * check after it tells the coach the copy is still there.
 */
async function purgeCloudflare(url: string): Promise<void> {
  const zone = process.env.CLOUDFLARE_ZONE_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!zone || !token) return;
  const response = await fetch(`https://api.cloudflare.com/client/v4/zones/${zone}/purge_cache`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ files: [url] }),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`Cloudflare purge answered ${response.status}`);
}

/** Whether a public address still answers, from a cache in front of the store. */
async function stillServed(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, {
      method: "HEAD",
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Deletes one file for good: out of every record that uses it, then out of the
 * store that holds it, then out of the copies made of it.
 *
 * In that order on purpose. A failure before the file goes leaves it listed, so
 * the same button can be pressed again; the other way round, the records would
 * be left pointing at a file the library can no longer show.
 */
export async function deleteLibraryFileServer(ref: string): Promise<LibraryDeletion> {
  const session = await requireAdminAction("cms.edit");
  if (!session) return { ok: false, error: DENIED };

  const target = targetOf(ref);
  if (!target) return { ok: false, error: "هذا الملف ليس من ملفات المكتبة" };
  if (target.store === "trainee" && !session.isAdmin) return { ok: false, error: DENIED };

  try {
    if (target.store === "trainee") {
      const pending = await prisma.upload_items.findFirst({
        where: {
          storage_path: target.path,
          upload_sessions: { status: "open", expires_at: { gt: new Date() } },
        },
        select: { id: true },
      });
      if (pending) {
        return { ok: false, error: "صاحب هذا الملف ما زال يعبّئ الاستمارة. حاول بعد ساعة." };
      }
      await unlinkTraineeFile(target.path);
    } else {
      await unlinkPanelFile(identity(ref)!);
    }
  } catch (error) {
    console.error("Failed to unlink a library file:", error);
    return { ok: false, error: "تعذّرت إزالة الملف من أماكن استخدامه، ولم يُحذف من المخزن. حاول مرة أخرى." };
  }

  try {
    const { error } =
      target.store === "r2"
        ? await r2Delete(target.key)
        : await supabaseAdmin.storage
            .from(target.store === "trainee" ? UPLOADS_BUCKET : PUBLIC_MEDIA_BUCKET)
            .remove([target.path]);
    if (error) throw error;
  } catch (error) {
    console.error("Failed to delete a library file from storage:", error);
    return { ok: false, error: "أُزيل الملف من الموقع، لكن حذفه من المخزن فشل. احذفه مرة أخرى من المكتبة." };
  }

  const notes: string[] = [];
  if (target.store === "trainee") {
    /* The upload's own record. Nothing reads it once the file is gone. */
    await prisma.upload_items
      .deleteMany({ where: { storage_path: target.path } })
      .catch((error) => console.error("Failed to delete an upload record:", error));
    return { ok: true, notes };
  }

  /* The resized copies Vercel keeps for a month. Outside Vercel it does nothing. */
  try {
    await dangerouslyDeleteBySrcImage(ref);
  } catch (error) {
    console.error("Failed to purge optimised copies:", error);
    notes.push("النسخ المصغّرة المؤقتة في Vercel لم تُمسح، وتنتهي خلال 30 يوماً.");
  }
  if (target.store === "r2") {
    await purgeCloudflare(ref).catch((error) => console.error("Failed to purge the Cloudflare copy:", error));
  }
  if (await stillServed(ref)) {
    notes.push(
      target.store === "r2"
        ? "لكن Cloudflare ما زال يعرض نسخة مؤقتة لمن يملك رابط الملف المباشر."
        : "قد يبقى رابط الملف المباشر مفتوحاً نحو دقيقة، ثم يتوقف تلقائياً."
    );
  }
  return { ok: true, notes };
}
