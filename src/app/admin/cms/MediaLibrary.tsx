"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "react-hot-toast";
import { Music } from "lucide-react";
import { Icon } from "@/components/Icon";
import { Overlay } from "@/components/ui/Overlay";
import { attachmentSrc } from "@/lib/attachments";
import { previewSrc } from "@/lib/imageOptim";
import { deleteLibraryFileServer, listLibraryServer, type LibraryFile, type MediaKind } from "./mediaActions";

/* The "مكتبة الوسائط" tab: every file the panel uploaded, and — for the owner —
 * every file the trainees sent, with where each is used and a delete that means
 * it. The rules about who sees what are the server's; see `mediaActions`. */

const KIND_LABEL: Record<MediaKind, string> = {
  image: "صورة",
  video: "فيديو",
  audio: "مقطع صوتي",
  document: "مستند",
};
const KIND_FILTERS: Array<{ id: MediaKind; label: string }> = [
  { id: "image", label: "صور" },
  { id: "video", label: "فيديو" },
  { id: "audio", label: "صوت" },
  { id: "document", label: "مستندات" },
];
const KIND_ICON = {
  image: "image",
  video: "play_circle",
  document: "description",
} as const;

/* What a trainee's file is, read from the name the registration gave it:
   `<field>_<random>`. */
const FIELD_LABEL: Array<[string, string]> = [
  ["body_photos", "صورة الجسم"],
  ["payment_receipt", "وصل الدفع"],
  ["analysis_file", "تحليل طبي"],
  ["supplements_photo", "صورة المكملات"],
  ["diet_history_file", "ملف النظام الغذائي"],
];

/* The attachments a trainee's files can be narrowed to, whatever the file is —
   a receipt is a receipt as a photograph or as a PDF. */
const FIELD_FILTERS = [
  { id: "body_photos", label: "صورة جسم" },
  { id: "payment_receipt", label: "وصل دفع" },
  { id: "analysis_file", label: "تحليل طبي" },
];

const PAGE = 48;

const fileName = (file: LibraryFile) => decodeURIComponent(file.ref.split("/").pop() ?? "");

function titleOf(file: LibraryFile): string {
  if (file.owner === "admin") return KIND_LABEL[file.kind];
  const name = fileName(file);
  return FIELD_LABEL.find(([field]) => name.startsWith(field))?.[1] ?? KIND_LABEL[file.kind];
}

function usageOf(file: LibraryFile): string {
  if (file.inProgress) return "استمارة قيد التعبئة الآن";
  return file.usedIn.length > 0 ? file.usedIn.join("، ") : "غير مستخدم";
}

const isUnused = (file: LibraryFile) => file.usedIn.length === 0 && !file.inProgress;

function sizeText(bytes: number): string {
  if (bytes === 0) return "0 KB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

const sizeOf = (files: LibraryFile[]) => sizeText(files.reduce((sum, file) => sum + file.size, 0));

/* A panel file is read at its own address. A trainee's goes through the
   authorising reader, which signs a short-lived one. */
const sourceOf = (file: LibraryFile) => (file.owner === "admin" ? file.ref : attachmentSrc(file.ref) ?? "");

interface MediaLibraryProps {
  canEdit: boolean;
  /** Changes when something was uploaded, so the list is read again. */
  refreshKey: string;
  /** The upload button, which the content manager owns. */
  uploadButton: ReactNode;
  onCopyUrl: (url: string) => void;
  /** Told the address of each panel file that went, to drop it from the page being edited. */
  onDeleted: (url: string) => void;
}

export default function MediaLibrary({ canEdit, refreshKey, uploadButton, onCopyUrl, onDeleted }: MediaLibraryProps) {
  const [files, setFiles] = useState<LibraryFile[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [owner, setOwner] = useState<LibraryFile["owner"]>("admin");
  const [kind, setKind] = useState<MediaKind | null>(null);
  const [field, setField] = useState<string | null>(null);
  const [unusedOnly, setUnusedOnly] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [viewing, setViewing] = useState<LibraryFile | null>(null);
  /* What the confirmation is asking about: one file, or everything picked. */
  const [doomed, setDoomed] = useState<LibraryFile[] | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deletingAt, setDeletingAt] = useState(0);
  /* The refs picked for deletion. Null while files are not being picked. */
  const [picked, setPicked] = useState<Set<string> | null>(null);

  const load = useCallback(async () => {
    try {
      const listing = await listLibraryServer();
      setFiles(listing.ok ? listing.files : []);
      setProblem(listing.ok ? listing.warning : listing.error);
    } catch {
      setFiles((current) => current ?? []);
      setProblem("تعذّر تحميل مكتبة الوسائط. تأكد من الاتصال ثم افتح التبويب مرة أخرى.");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the server; state is set when it answers
    load();
  }, [load, refreshKey]);

  const hasTrainees = files?.some((file) => file.owner === "trainee") ?? false;
  const owned = useMemo(() => (files ?? []).filter((file) => file.owner === owner), [files, owner]);
  const inField = useMemo(
    () => (field ? owned.filter((file) => fileName(file).startsWith(field)) : owned),
    [owned, field]
  );
  const shown = useMemo(
    () => inField.filter((file) => (!kind || file.kind === kind) && (!unusedOnly || isUnused(file))),
    [inField, kind, unusedOnly]
  );

  const pickable = shown.filter((file) => !file.inProgress);
  const pickedFiles = picked ? pickable.filter((file) => picked.has(file.ref)) : [];
  const allPicked = pickable.length > 0 && pickedFiles.length === pickable.length;

  /* A changed filter drops what was picked: nothing is deleted that is not in
     the list on screen. */
  const choose = (change: () => void) => {
    change();
    setLimit(PAGE);
    setPicked((current) => current && new Set());
  };

  const togglePick = (ref: string) =>
    setPicked((current) => {
      const next = new Set(current);
      if (!next.delete(ref)) next.add(ref);
      return next;
    });

  /* One after another, never together: two deletions at once would each read the
     same page or the same trainee's answers, and the second to save would put
     the first one's address back. */
  const confirmDelete = async () => {
    if (!doomed || isDeleting) return;
    const batch = doomed;
    const many = batch.length > 1;
    setIsDeleting(true);
    const toastId = toast.loading("جاري الحذف النهائي...");
    const left = new Set(batch.map((file) => file.ref));
    const notes = new Set<string>();
    let error: string | null = null;

    for (const [index, file] of batch.entries()) {
      setDeletingAt(index + 1);
      try {
        const result = await deleteLibraryFileServer(file.ref);
        if (!result.ok) {
          error = result.error;
          continue;
        }
        left.delete(file.ref);
        result.notes.forEach((note) => notes.add(note));
        setFiles((current) => (current ?? []).filter((item) => item.ref !== file.ref));
        if (file.owner === "admin") onDeleted(file.ref);
      } catch {
        error = "انقطع الاتصال قبل تأكيد الحذف. راجع القائمة للتأكد.";
        break;
      }
    }

    if (error) {
      toast.error(many ? `حُذف ${batch.length - left.size} من ${batch.length}، وبقي ${left.size}. ${error}` : error, {
        id: toastId,
        duration: 9000,
      });
      /* What failed may have left the pages that used it. */
      load();
    } else {
      toast.success([many ? `تم الحذف النهائي. العدد: ${batch.length}.` : "تم حذف الملف نهائياً.", ...notes].join(" "), {
        id: toastId,
        duration: notes.size > 0 ? 9000 : 4000,
      });
    }
    /* What is left stays picked, ready to be tried again. */
    setPicked((current) => (current && left.size > 0 ? left : null));
    setIsDeleting(false);
    setDoomed(null);
  };

  const doomedUsed = (doomed ?? []).filter((file) => file.usedIn.length > 0);
  const doomedPlaces = [...new Set(doomedUsed.flatMap((file) => file.usedIn))];

  return (
    <div className="cms-section-card">
      <div className="cms-media-head">
        <div className="cms-media-head-text">
          <h3 className="cms-card-title">مكتبة الوسائط</h3>
          <p className="cms-media-info">
            كل الصور والفيديوهات والمقاطع الصوتية المرفوعة، ومكان استخدام كل منها. حذف الملف من هنا نهائي: يُمسح من
            المخزن ومن كل مكان يظهر فيه.
          </p>
        </div>
        {canEdit && uploadButton}
      </div>

      {problem && <p className="cms-library-problem">{problem}</p>}

      {files === null ? (
        <div className="cms-loading-media">
          <div className="cms-spinner"></div>
          <p>جاري تحميل مكتبة الوسائط...</p>
        </div>
      ) : (
        <>
          <div className="cms-library-filters">
            {hasTrainees && (
              <div className="ui-segment" role="tablist" aria-label="صاحب الملفات">
                {(["admin", "trainee"] as const).map((id) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={owner === id}
                    className="ui-tab"
                    onClick={() => choose(() => { setOwner(id); setKind(null); setField(null); })}
                  >
                    {id === "admin" ? "ملفات الموقع" : "ملفات المشتركين"}
                  </button>
                ))}
              </div>
            )}
            {owner === "trainee" && (
              <div className="cms-library-chips" role="group" aria-label="نوع المرفق">
                {[{ id: null, label: "كل المرفقات" }, ...FIELD_FILTERS].map(({ id, label }) => (
                  <button
                    key={label}
                    type="button"
                    className="ui-chip"
                    aria-pressed={field === id}
                    onClick={() => choose(() => { setField(id); setKind(null); })}
                  >
                    {label} ({id ? owned.filter((file) => fileName(file).startsWith(id)).length : owned.length})
                  </button>
                ))}
              </div>
            )}
            <div className="cms-library-chips" role="group" aria-label="نوع الملف">
              <button type="button" className="ui-chip" aria-pressed={kind === null} onClick={() => choose(() => setKind(null))}>
                الكل ({inField.length})
              </button>
              {KIND_FILTERS.map(({ id, label }) => {
                const count = inField.filter((file) => file.kind === id).length;
                if (count === 0) return null;
                return (
                  <button key={id} type="button" className="ui-chip" aria-pressed={kind === id} onClick={() => choose(() => setKind(id))}>
                    {label} ({count})
                  </button>
                );
              })}
              <button type="button" className="ui-chip" aria-pressed={unusedOnly} onClick={() => choose(() => setUnusedOnly(!unusedOnly))}>
                غير مستخدم ({inField.filter(isUnused).length})
              </button>
            </div>
            <div className="cms-library-summary">
              <p className="cms-library-total">
                {shown.length} ملف — {sizeOf(shown)}
              </p>
              {canEdit && !picked && pickable.length > 0 && (
                <button type="button" className="cms-btn-secondary" onClick={() => setPicked(new Set())}>
                  تحديد
                </button>
              )}
            </div>
          </div>

          {shown.length === 0 ? (
            <p className="cms-empty">لا توجد ملفات هنا.</p>
          ) : (
            <div className="cms-library-grid">
              {shown.slice(0, limit).map((file) => (
                <div
                  key={file.ref}
                  className={`cms-library-card${picked ? " is-picking" : ""}${picked?.has(file.ref) ? " is-picked" : ""}`}
                >
                  {/* While picking, this one button covers the whole card. */}
                  <button
                    type="button"
                    className="cms-library-thumb"
                    onClick={() => (picked ? togglePick(file.ref) : setViewing(file))}
                    disabled={picked !== null && file.inProgress}
                    aria-pressed={picked ? picked.has(file.ref) : undefined}
                    aria-label={`${picked ? "تحديد" : "عرض"} ${titleOf(file)} — ${usageOf(file)}`}
                  >
                    {/* Only the panel's pictures are drawn in the grid. A trainee's
                        photograph is the full-size original with no small copy, so
                        it is fetched when it is opened and not before. */}
                    {file.owner === "admin" && file.kind === "image" ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={previewSrc(file.ref, 264)} alt="" loading="lazy" decoding="async" />
                    ) : file.kind === "audio" ? (
                      <Music size="1em" aria-hidden="true" />
                    ) : (
                      <Icon name={KIND_ICON[file.kind]} />
                    )}
                    {picked && !file.inProgress && (
                      <span className="cms-library-check">{picked.has(file.ref) && <Icon name="check" />}</span>
                    )}
                  </button>
                  <div className="cms-library-body">
                    <span className="cms-library-title">{titleOf(file)}</span>
                    <span className={`cms-library-usage${isUnused(file) ? " is-unused" : ""}`} title={usageOf(file)}>
                      {usageOf(file)}
                    </span>
                    <span className="cms-library-meta" dir="ltr">
                      {sizeText(file.size)} · {file.time.slice(0, 10)}
                    </span>
                    {!picked && (
                      <div className="cms-library-actions">
                        <button type="button" className="cms-row-btn" onClick={() => setViewing(file)} title="عرض" aria-label="عرض">
                          <Icon name="visibility" />
                        </button>
                        {file.owner === "admin" && (
                          <button type="button" className="cms-row-btn" onClick={() => onCopyUrl(file.ref)} title="نسخ الرابط" aria-label="نسخ الرابط">
                            <Icon name="content_copy" />
                          </button>
                        )}
                        {canEdit && (
                          <button
                            type="button"
                            className="cms-row-btn is-danger"
                            onClick={() => setDoomed([file])}
                            disabled={isDeleting || file.inProgress}
                            title="حذف نهائي"
                            aria-label="حذف نهائي"
                          >
                            <Icon name="delete" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {shown.length > limit && (
            <div className="cms-library-more">
              <button type="button" className="cms-btn-secondary" onClick={() => setLimit(limit + PAGE)}>
                عرض المزيد ({shown.length - limit})
              </button>
            </div>
          )}

          {picked && (
            <div className="cms-library-bar">
              <span className="cms-library-bar-count" role="status">
                المحدد: {pickedFiles.length}
                {pickedFiles.length > 0 && ` — ${sizeOf(pickedFiles)}`}
              </span>
              <button
                type="button"
                className="cms-btn-secondary"
                onClick={() => setPicked(new Set(allPicked ? [] : pickable.map((file) => file.ref)))}
              >
                {allPicked ? "إلغاء تحديد الكل" : `تحديد الكل (${pickable.length})`}
              </button>
              <button
                type="button"
                className="cms-btn-primary tone-danger"
                onClick={() => setDoomed(pickedFiles)}
                disabled={pickedFiles.length === 0 || isDeleting}
              >
                حذف المحدد
              </button>
              <button type="button" className="cms-btn-secondary" onClick={() => setPicked(null)}>
                إلغاء
              </button>
            </div>
          )}
        </>
      )}

      {viewing && (
        <Overlay>
          <div className="cms-viewer" onClick={() => setViewing(null)}>
            <div className="cms-library-view" onClick={(e) => e.stopPropagation()}>
              {viewing.kind === "image" && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={viewing.owner === "admin" ? previewSrc(viewing.ref, 1200) : sourceOf(viewing)} alt={titleOf(viewing)} />
              )}
              {viewing.kind === "video" && <video src={sourceOf(viewing)} controls autoPlay playsInline />}
              {viewing.kind === "audio" && <audio src={sourceOf(viewing)} controls autoPlay />}
              <p>
                {titleOf(viewing)} — {usageOf(viewing)}
              </p>
              <a className="cms-btn-secondary" href={sourceOf(viewing)} target="_blank" rel="noopener noreferrer">
                فتح الملف الأصلي
              </a>
            </div>
            <button type="button" className="cms-viewer-close" onClick={() => setViewing(null)} aria-label="إغلاق">
              <Icon name="close" />
            </button>
          </div>
        </Overlay>
      )}

      {doomed && (
        <Overlay>
          <div className="cms-modal-overlay">
            <div className="cms-modal-card" role="alertdialog" aria-modal="true" aria-labelledby="cms-library-delete">
              <h3 className="cms-modal-title" id="cms-library-delete">
                {doomed.length > 1 ? "حذف الملفات المحددة نهائياً؟" : "حذف الملف نهائياً؟"}
              </h3>
              <p className="cms-modal-desc">
                {doomed.length > 1 ? `عدد الملفات: ${doomed.length}` : titleOf(doomed[0])} ({sizeOf(doomed)}). لا يمكن
                الاسترجاع بعد الحذف.
              </p>
              {doomedPlaces.length > 0 ? (
                <div className="cms-library-places">
                  <span>
                    {doomed.length > 1 && `المستخدم منها الآن: ${doomedUsed.length}. `}
                    {doomed[0].owner === "trainee" ? "سيُزال من بيانات المشترك:" : "سيُزال من:"}
                  </span>
                  <ul>
                    {doomedPlaces.map((place) => (
                      <li key={place}>{place}</li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="cms-modal-desc">غير مستخدم في أي مكان.</p>
              )}
              <div className="cms-modal-actions">
                <button type="button" onClick={confirmDelete} disabled={isDeleting} className="cms-modal-btn-confirm">
                  {!isDeleting ? "نعم، احذف" : doomed.length > 1 ? `${deletingAt} من ${doomed.length}` : "جاري الحذف..."}
                </button>
                <button type="button" onClick={() => setDoomed(null)} disabled={isDeleting} className="cms-modal-btn-cancel">
                  تراجع
                </button>
              </div>
            </div>
          </div>
        </Overlay>
      )}
    </div>
  );
}
