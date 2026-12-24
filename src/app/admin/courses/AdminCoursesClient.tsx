"use client";

import { useState, useCallback, useEffect, useRef, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { preconnect } from "react-dom";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Course,
  CourseAssignments,
  Day,
  TraineeOption,
  asDays,
  countDays,
  countExercises,
  isCustomExercise,
  isSupersetExercise,
} from "@/types/admin";
import AdminModal from "../components/AdminModal";
import { deleteCourseAction, assignCourseAction, duplicateCourseAction, setCoursePinnedAction } from "../builder/actions";
import { arabicCount, DAY, EXERCISE, TRAINEE } from "@/lib/arabicCount";
import { toast } from "react-hot-toast";
import AppToaster from "@/components/ui/AppToaster";
import { Icon } from "@/components/Icon";
import { CustomSelect } from "@/components/CustomSelect";
import { Overlay } from "@/components/ui/Overlay";
import { formatTimestamp } from "@/lib/trainingDates";
import { getEmbedUrl, safeVideoUrl } from "@/lib/videoEmbed";
import VideoPlayer from "@/components/VideoPlayer";
import { DayMuscles, ExerciseFacts, ExerciseMuscle, ExerciseVideoButton, RestFact, repsList, restLabel } from "@/components/ExerciseFacts";
import { dayAccent } from "@/components/dashboard/TrainingCalendarMonth";
import "../crm.css";
import "./courses.css";
import { normalizeArabic, arabicIncludes } from "@/lib/arabicSearch";
import { InstallAppButton } from "@/components/pwa/InstallAppButton";

const SORTS: [string, string][] = [
  ["newest", "الأحدث"],
  ["oldest", "الأقدم"],
  ["name", "الاسم"],
];

/* Which courses the list shows, apart from how it is ordered. */
const FILTERS: [string, string][] = [
  ["all", "الكل"],
  ["assigned", "معيّنة"],
  ["unassigned", "غير معيّنة"],
  ["pinned", "المثبّتة"],
];

/* Duplicating a course appends "(نسخة)", and a copy of a copy stacks them.
   The card shows the name once with a badge that says how many times over it
   is a copy, which is what tells two of them apart; the stored name is not
   touched. */
const COPY_TAIL = /(?:\s*\(نسخة\))+\s*$/;
function splitCopy(name: string): { base: string; copies: number } {
  const base = name.replace(COPY_TAIL, "").trim();
  if (!base) return { base: name, copies: 0 };
  return { base, copies: name.match(COPY_TAIL)?.[0].match(/نسخة/g)?.length ?? 0 };
}

/* A day saved before days carried muscles takes them from its exercises. */
const musclesOf = (day: Day): string[] =>
  day.muscles?.length
    ? day.muscles
    : [...new Set((day.exercises ?? [])
        .flatMap((ex) => (isSupersetExercise(ex) ? ex.items ?? [] : [ex]))
        .map((ex) => ex.target_muscle)
        .filter((m): m is string => !!m && m !== "عام"))];

/* What can be done to one course, opened from the "⋯" on its card. Only on a
   phone: a wider screen has room for the actions themselves.
   Drawn at the end of <body>, since the table's card clips what leaves it, and
   closed by whatever would leave it hanging away from its row: a press outside,
   Escape, Tab, or the page moving. */
function RowMenu({ anchor, label, onClose, children }: {
  anchor: HTMLElement;
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const items = () =>
    [...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [])];

  useEffect(() => {
    const menu = ref.current;
    if (!menu) return;
    const row = anchor.getBoundingClientRect();
    const gap = 8;
    const below = row.bottom + gap;
    /* Above the button when the menu would run under the phone's bar. */
    const fits = below + menu.offsetHeight <= window.innerHeight - 72;
    menu.style.top = `${fits ? below : Math.max(gap, row.top - gap - menu.offsetHeight)}px`;
    menu.style.left = `${Math.max(gap, Math.min(row.left, window.innerWidth - menu.offsetWidth - gap))}px`;
    menu.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
    window.addEventListener("scroll", onClose, true);
    window.addEventListener("resize", onClose);
    return () => {
      window.removeEventListener("scroll", onClose, true);
      window.removeEventListener("resize", onClose);
    };
  }, [anchor, onClose]);

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === "Escape" || e.key === "Tab") {
      e.preventDefault();
      onClose();
      anchor.focus();
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const list = items();
    const at = list.indexOf(document.activeElement as HTMLElement);
    list[(at + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length]?.focus();
  };

  return (
    <>
      <div className="co-menu-catcher" onClick={onClose} />
      <div ref={ref} className="co-menu" role="menu" aria-label={label} onKeyDown={onKeyDown}>
        {children}
      </div>
    </>
  );
}

export default function AdminCoursesClient({
  initialCourses,
  initialTrainees = [],
  initialAssignments = {},
  assignedIds = {},
  exerciseVideos = {},
  canEdit = true,
}: {
  initialCourses: Course[],
  initialTrainees?: TraineeOption[],
  initialAssignments?: CourseAssignments,
  /** The ids behind those names, in the same order. Empty when the viewer may
   *  not open a subscriber's page, and the names are then plain text. */
  assignedIds?: CourseAssignments,
  /** Library videos keyed by exercise id and by name — the fallback for
   *  programmes saved before an exercise carried its own `video_url`. */
  exerciseVideos?: Record<string, string>,
  /** False for a staff member with view only: courses can be opened and
   *  printed, not created, copied, assigned, edited or deleted. */
  canEdit?: boolean,
}) {
  /* Same video host the exercise library opens early, for the same reason: the
     player here is one click away from a course the coach is already reading. */
  const videoHost = safeVideoUrl(Object.values(exerciseVideos ?? {})[0]);
  if (videoHost) preconnect(new URL(videoHost).origin);

  const router = useRouter();
  /* Only the id is held in state. Keeping the whole course object meant the
     drawer kept rendering a stale snapshot after router.refresh() — an edit or
     a new assignment wouldn't show until the drawer was reopened. */
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState<string | null>(null);
  const [showAssignModal, setShowAssignModal] = useState<string | null>(null);
  const [selectedTraineeId, setSelectedTraineeId] = useState<string>("");
  const [isActionLoading, setIsActionLoading] = useState(false);
  /* The video the play button in the table asked for. Held separately from the
     course so closing the player returns to the course rather than dismissing
     both. */
  const [videoUrl, setVideoUrl] = useState<string | null>(null);

  /* Escape closes the dialog on top — the player first, since it opens over
     the course. AdminModal has no key handling of its own. A key the trainee
     picker already used to close its list (it prevents the default) is left
     alone, and so are the two dialogs while their action is running, as their
     cancel buttons are. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (videoUrl) { setVideoUrl(null); return; }
      if (isActionLoading) return;
      if (showDeleteConfirm) { setShowDeleteConfirm(null); return; }
      if (showAssignModal) { setShowAssignModal(null); setSelectedTraineeId(""); return; }
      if (selectedCourseId) setSelectedCourseId(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [videoUrl, isActionLoading, showDeleteConfirm, showAssignModal, selectedCourseId]);

  /* What the video column shows for one row.
     The programme's own copy first, then the library by origin id, then by
     name — the order the export sheet uses. `safeVideoUrl` has the final word:
     this column ends up as an iframe `src`, and `javascript:` in that database
     field is exactly the thing that guard was written for. */
  const videoFor = (ex: { video_url?: string | null; refId?: string; name_ar?: string }) =>
    safeVideoUrl(
      ex.video_url || exerciseVideos[ex.refId || ""] || exerciseVideos[ex.name_ar || ""] || ""
    );

  const courses = initialCourses || [];
  const trainees = initialTrainees || [];
  const assignments = initialAssignments || {};
  const [searchTerm, setSearchTerm] = useState("");
  const [activeFilter, setActiveFilter] = useState("newest");
  const [usageFilter, setUsageFilter] = useState("all");
  const [pageSize, setPageSize] = useState("20");
  const [page, setPage] = useState(1);
  const listRef = useRef<HTMLDivElement>(null);
  const [rowMenu, setRowMenu] = useState<{ course: Course; anchor: HTMLElement } | null>(null);
  const closeRowMenu = useCallback(() => setRowMenu(null), []);

  /* Back to the first page whenever what the list shows changes, as the
     subscriber list does it. */
  const listKey = [searchTerm, activeFilter, usageFilter, pageSize].join("\u0000");
  const [seenListKey, setSeenListKey] = useState(listKey);
  if (listKey !== seenListKey) {
    setSeenListKey(listKey);
    setPage(1);
  }

  /* Derived from the latest props, so it can never go stale. Also self-heals if
     the course is deleted from under the drawer. */
  const selectedCourse = courses.find((c) => c.id === selectedCourseId) ?? null;

  /* The day open in the course window. Kept with the course it was chosen in,
     so another course always opens on its first day. */
  const [openDay, setOpenDay] = useState<{ courseId: string; index: number } | null>(null);
  const activeDay = openDay && openDay.courseId === selectedCourse?.id
    && openDay.index < asDays(selectedCourse.days_data).length ? openDay.index : 0;

  const assignedTo = (courseId: string) => assignments[courseId] ?? [];

  /* A subscriber's name, opening their page. By id: two can share a name. */
  const traineeName = (courseId: string, index: number) => {
    const name = assignedTo(courseId)[index];
    const id = assignedIds[courseId]?.[index];
    if (!id) return name;
    return (
      <Link
        className="co-trainee"
        href={`/admin/profile/${id}`}
        aria-label={`فتح صفحة المشترك ${name}`}
        onClick={(e) => e.stopPropagation()}
      >
        {name}
      </Link>
    );
  };

  /* Folded, so a coach typing "اضخم" finds a course stored as "أضخم" — see
     `normalizeArabic`. Both sides go through it. */
  const query = normalizeArabic(searchTerm);
  const inUsageFilter = (c: Course, filter: string) =>
    filter === "assigned" ? assignedTo(c.id).length > 0
    : filter === "unassigned" ? assignedTo(c.id).length === 0
    : filter === "pinned" ? !!c.pinned
    : true;
  const filteredCourses = courses
    .filter((c) => {
      if (!inUsageFilter(c, usageFilter)) return false;
      const matchesQuery =
        !query ||
        arabicIncludes(c.name, query) ||
        arabicIncludes(c.description, query) ||
        assignedTo(c.id).some((n) => arabicIncludes(n, query));
      return matchesQuery;
    })
    .sort((a, b) => {
      /* Pinned courses lead whatever the order is. */
      if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
      const at = new Date(a.created_at).getTime();
      const bt = new Date(b.created_at).getTime();
      if (activeFilter === "oldest") return at - bt;
      if (activeFilter === "name") return a.name.localeCompare(b.name, "ar");
      /* Last saved first: a course the coach just edited comes back to the top. */
      const au = new Date(a.updated_at ?? a.created_at).getTime();
      const bu = new Date(b.updated_at ?? b.created_at).getTime();
      return bu - au;
    });

  /* Clamped as well: deleting the last course of the last page leaves `page`
     pointing one past the end. */
  const perPage = Number(pageSize);
  const pageCount = Math.max(1, Math.ceil(filteredCourses.length / perPage));
  const currentPage = Math.min(page, pageCount);
  const pageStart = (currentPage - 1) * perPage;
  const pagedCourses = filteredCourses.slice(pageStart, pageStart + perPage);
  /* The pager is under the list, so a new page starts from its first row. */
  const goToPage = (n: number) => {
    setPage(n);
    listRef.current?.scrollIntoView({ block: "start" });
  };

  const handleDeleteCourse = async () => {
    if (!showDeleteConfirm) return;
    setIsActionLoading(true);
    const toastId = toast.loading("جاري حذف الكورس...");
    
    try {
      const result = await deleteCourseAction(showDeleteConfirm);
      if (result.success) {
        toast.success("تم حذف الكورس بنجاح!", { id: toastId });
        setShowDeleteConfirm(null);
        if (selectedCourseId === showDeleteConfirm) setSelectedCourseId(null);
        router.refresh();
      } else {
        toast.error(result.error || "فشل حذف الكورس.", { id: toastId });
      }
    } catch (error) {
      console.error(error);
      toast.error("حدث خطأ غير متوقع أثناء حذف الكورس.", { id: toastId });
    } finally {
      setIsActionLoading(false);
    }
  };

  /* Copying is deliberately not behind a confirmation. It creates something and
     destroys nothing, and the copy is one press of the delete button away. */
  const handleDuplicateCourse = async (courseId: string) => {
    setIsActionLoading(true);
    const toastId = toast.loading("جاري نسخ الكورس...");

    try {
      const result = await duplicateCourseAction(courseId);
      if (result.success) {
        toast.success(`تم إنشاء «${result.name}» — نسخة مستقلة يمكن تعديلها وإسنادها.`, {
          id: toastId,
          duration: 5000,
        });
        router.refresh();
      } else {
        toast.error(result.error || "فشل نسخ الكورس.", { id: toastId });
      }
    } catch (error) {
      console.error(error);
      toast.error("حدث خطأ غير متوقع أثناء نسخ الكورس.", { id: toastId });
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleTogglePin = async (course: Course) => {
    setIsActionLoading(true);
    try {
      const result = await setCoursePinnedAction(course.id, !course.pinned);
      if (result.success) {
        toast.success(course.pinned ? "تم إلغاء تثبيت الكورس" : "تم تثبيت الكورس في البداية");
        router.refresh();
      } else {
        toast.error(result.error || "تعذّر تغيير تثبيت الكورس");
      }
    } catch (error) {
      console.error(error);
      toast.error("تعذّر تغيير تثبيت الكورس");
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleAssignCourse = async () => {
    if (!showAssignModal || !selectedTraineeId) return;
    setIsActionLoading(true);
    const toastId = toast.loading("جاري تعيين الكورس...");

    try {
      const result = await assignCourseAction(showAssignModal, selectedTraineeId);
      if (result.success) {
        toast.success("تم التعيين — الكورس الآن خاص بهذا المشترك وحده.", { id: toastId });
        setShowAssignModal(null);
        setSelectedTraineeId("");
        router.refresh();
      } else {
        toast.error(result.error || "فشل تعيين الكورس.", { id: toastId });
      }
    } catch (error) {
      console.error(error);
      toast.error("حدث خطأ غير متوقع أثناء تعيين الكورس.", { id: toastId });
    } finally {
      setIsActionLoading(false);
    }
  };

  // Stats
  const totalCourses = courses.length;

  return (
    <div className="crm-dashboard">
      <AppToaster />

      <div className="crm-split-layout">
        
        {/* Main List Area */}
        <div className="crm-main-area co-page co-page--courses">

          <header className="co-header">
            <div className="co-header-text">
              <h1>مكتبة الكورسات</h1>
              {/* The one count the list is about: all of them, or how many the
                  search and filter left. */}
              <p className="crm-hero-subtitle">
                {filteredCourses.length === totalCourses
                  ? `${totalCourses} كورس`
                  : `${filteredCourses.length} من أصل ${totalCourses} كورس`}
              </p>
            </div>

            <div className="co-header-actions">
            <InstallAppButton />
            {canEdit && (
            <Link href="/admin/builder" className="co-add-btn">
              <Icon name="add" style={{ fontSize: 20 }} />
              <span>إنشاء كورس جديد</span>
            </Link>
            )}
            </div>
          </header>

          <div className="co-toolbar">
            <div className="co-toolbar-row">
              <div className="co-search">
                <Icon name="search" />
                <input
                  type="text"
                  placeholder="ابحث بالاسم أو الهدف أو اسم المشترك..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Escape") setSearchTerm(""); }}
                />
                {searchTerm && (
                  <button className="co-search-clear" onClick={() => setSearchTerm("")} aria-label="مسح البحث">
                    <Icon name="close" style={{ fontSize: 16 }} />
                  </button>
                )}
              </div>

              {/* Was a plain dropdown; a segmented control shows the active sort
                  without having to open it. */}
              <div className="co-segment" role="group" aria-label="الترتيب">
                {SORTS.map(([v, label]) => (
                  <button key={v} type="button" onClick={() => setActiveFilter(v)} aria-pressed={activeFilter === v}>
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="co-filters" role="group" aria-label="التصفية">
              {FILTERS.map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  className={`ui-chip ${usageFilter === v ? "is-active" : ""}`}
                  aria-pressed={usageFilter === v}
                  onClick={() => setUsageFilter(v)}
                >
                  {label}
                  <span className="co-filter-count">{courses.filter((c) => inUsageFilter(c, v)).length}</span>
                </button>
              ))}
            </div>
          </div>

          <div ref={listRef} className="co-list-area">
            {filteredCourses.length === 0 ? (
              /* A fruitless search is not the same as an empty library. */
              <div className="co-empty">
                <Icon name={courses.length === 0 ? "library_books" : "search_off"} />
                <p>
                  {courses.length === 0
                    ? "لا توجد كورسات بعد — ابدأ بإنشاء كورس جديد"
                    : usageFilter === "pinned" && !courses.some((c) => c.pinned)
                      ? "لا توجد كورسات مثبّتة — ثبّت أي كورس من خياراته حتى يطلع هنا"
                      : "لا توجد كورسات تطابق البحث أو التصفية الحالية"}
                </p>
                {courses.length === 0 ? (
                  canEdit && <Link href="/admin/builder" className="co-add-btn">
                    <Icon name="add" style={{ fontSize: 20 }} />
                    <span>إنشاء كورس جديد</span>
                  </Link>
                ) : (
                  <button
                    className="co-add-btn"
                    onClick={() => { setSearchTerm(""); setUsageFilter("all"); }}
                  >
                    <Icon name="filter_alt_off" style={{ fontSize: 20 }} />
                    <span>إزالة التصفية</span>
                  </button>
                )}
              </div>
            ) : (
              <>
              <div className="crm-table-wrap">
                <table className="crm-table co-list">
                  <thead>
                    <tr>
                      <th scope="col">الكورس</th>
                      <th scope="col">المشترك</th>
                      <th scope="col">الأيام والتمارين</th>
                      <th scope="col" className="co-list-date">تاريخ الإنشاء</th>
                      {canEdit && <th scope="col"><span className="crm-sr-only">الخيارات</span></th>}
                    </tr>
                  </thead>
                  <tbody>
                    {pagedCourses.map((course) => {
                      const daysCount = countDays(course.days_data);
                      const exCount = countExercises(course.days_data);
                      const assigned = assignedTo(course.id);
                      const { base, copies } = splitCopy(course.name);

                      /* The whole row opens the course for a mouse. The name is
                         a real button so the keyboard has a tab stop: its click
                         bubbles to the row's handler. */
                      return (
                        <tr key={course.id} onClick={() => setSelectedCourseId(course.id)}>
                          <td className="co-list-main">
                            <span className="co-list-name">
                              {course.pinned && <Icon name="push_pin" title="مثبّت" />}
                              <button type="button" className="crm-table-name" title={course.name} aria-label={`عرض تفاصيل ${course.name}`}>
                                {base}
                              </button>
                              {copies > 0 && <span className="ui-badge">{copies > 1 ? `نسخة ×${copies}` : "نسخة"}</span>}
                            </span>
                            {course.description?.trim() && <span className="co-list-desc">{course.description}</span>}
                          </td>
                          {/* One subscriber by name; more by count, all in the title. */}
                          <td className="co-list-who" title={assigned.join("، ") || undefined}>
                            {assigned.length === 0
                              ? <span className="crm-table-none">غير معيّن</span>
                              : assigned.length === 1 ? traineeName(course.id, 0) : arabicCount(assigned.length, TRAINEE)}
                          </td>
                          <td className="co-list-size">
                            {daysCount === 0
                              ? <span className="crm-table-status is-pending">برنامج فارغ</span>
                              : `${arabicCount(daysCount, DAY)} · ${arabicCount(exCount, EXERCISE)}`}
                          </td>
                          <td className="co-list-date">
                            {formatTimestamp(course.created_at)}
                            {course.madeBy && <span className="co-list-desc">{course.madeBy}</span>}
                          </td>
                          {canEdit && (
                            <td className="co-list-acts" onClick={(e) => e.stopPropagation()}>
                              <div>
                                <Link
                                  className="co-icon-btn"
                                  href={`/admin/builder?courseId=${course.id}`}
                                  title="تعديل"
                                  aria-label={`تعديل ${course.name}`}
                                >
                                  <Icon name="edit" />
                                </Link>
                                <button
                                  type="button"
                                  className="co-icon-btn"
                                  title="تعيين لمشترك"
                                  aria-label={`تعيين ${course.name} لمشترك`}
                                  onClick={() => setShowAssignModal(course.id)}
                                >
                                  <Icon name="person_add" />
                                </button>
                                <button
                                  type="button"
                                  className="co-icon-btn"
                                  title="نسخ الكورس"
                                  aria-label={`نسخ ${course.name}`}
                                  disabled={isActionLoading}
                                  onClick={() => handleDuplicateCourse(course.id)}
                                >
                                  <Icon name="content_copy" />
                                </button>
                                <button
                                  type="button"
                                  className={`co-icon-btn ${course.pinned ? "co-act-on" : ""}`}
                                  title={course.pinned ? "إلغاء التثبيت" : "تثبيت في البداية"}
                                  aria-label={`تثبيت ${course.name} في البداية`}
                                  aria-pressed={course.pinned}
                                  disabled={isActionLoading}
                                  onClick={() => handleTogglePin(course)}
                                >
                                  <Icon name="push_pin" />
                                </button>
                                <button
                                  type="button"
                                  className="co-icon-btn danger co-act-delete"
                                  title="حذف"
                                  aria-label={`حذف ${course.name}`}
                                  onClick={() => setShowDeleteConfirm(course.id)}
                                >
                                  <Icon name="delete" />
                                </button>
                                <button
                                  type="button"
                                  className="co-icon-btn co-more"
                                  aria-haspopup="menu"
                                  aria-expanded={rowMenu?.course.id === course.id}
                                  title="خيارات الكورس"
                                  aria-label={`خيارات ${course.name}`}
                                  onClick={(e) => setRowMenu({ course, anchor: e.currentTarget })}
                                >
                                  <span aria-hidden="true">⋯</span>
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="crm-pager crm-pager--bar">
                <div className="crm-pager-size">
                  <CustomSelect
                    value={pageSize}
                    onChange={setPageSize}
                    options={["10", "20", "50", "100"].map((n) => ({ value: n, label: n }))}
                  />
                  <span>صف</span>
                </div>
                <span className="crm-pager-range">
                  {pageStart + 1}-{pageStart + pagedCourses.length} من {filteredCourses.length}
                </span>
                <button
                  type="button"
                  className="crm-pager-btn"
                  onClick={() => goToPage(currentPage - 1)}
                  disabled={currentPage <= 1}
                  aria-label="الصفحة السابقة"
                  title="الصفحة السابقة"
                >
                  <Icon name="chevron_right" />
                </button>
                <span className="crm-pager-page">صفحة {currentPage} من {pageCount}</span>
                <button
                  type="button"
                  className="crm-pager-btn"
                  onClick={() => goToPage(currentPage + 1)}
                  disabled={currentPage >= pageCount}
                  aria-label="الصفحة التالية"
                  title="الصفحة التالية"
                >
                  <Icon name="chevron_left" />
                </button>
              </div>
              </>
            )}
          </div>
        </div>

        {rowMenu && (
          <Overlay>
            <RowMenu anchor={rowMenu.anchor} label={`خيارات ${rowMenu.course.name}`} onClose={closeRowMenu}>
              <Link role="menuitem" className="admin-dropdown-item" href={`/admin/builder?courseId=${rowMenu.course.id}`}>
                <Icon name="edit" />
                <span>تعديل</span>
              </Link>
              <button type="button" role="menuitem" className="admin-dropdown-item" onClick={() => { closeRowMenu(); setShowAssignModal(rowMenu.course.id); }}>
                <Icon name="person_add" />
                <span>تعيين لمشترك</span>
              </button>
              <button type="button" role="menuitem" className="admin-dropdown-item" disabled={isActionLoading} onClick={() => { closeRowMenu(); handleDuplicateCourse(rowMenu.course.id); }}>
                <Icon name="content_copy" />
                <span>نسخ الكورس</span>
              </button>
              <button type="button" role="menuitem" className="admin-dropdown-item" disabled={isActionLoading} onClick={() => { closeRowMenu(); handleTogglePin(rowMenu.course); }}>
                <Icon name="push_pin" />
                <span>{rowMenu.course.pinned ? "إلغاء التثبيت" : "تثبيت في البداية"}</span>
              </button>
              <button type="button" role="menuitem" className="admin-dropdown-item danger" onClick={() => { closeRowMenu(); setShowDeleteConfirm(rowMenu.course.id); }}>
                <Icon name="delete" />
                <span>حذف</span>
              </button>
            </RowMenu>
          </Overlay>
        )}

        {/* Centered Modal for Course Details.
            The widest of the admin dialogs on purpose: this one lays out a
            whole course — days, and the exercises under each — where the
            others ask a single question and stay narrow. */}
        {selectedCourse && (
          <AdminModal
            isOpen={!!selectedCourse}
            onClose={() => setSelectedCourseId(null)}
            title={selectedCourse.name}
            icon="fitness_center"
            maxWidth={900}
            footer={
              /* Four buttons with long labels — this row measures ~900px, and
                 the dialog it sits in clips its own overflow. Below 430px the
                 first two were cut clean off: not squeezed, gone, along with
                 the only link to the PDF. A class rather than an inline
                 `display: flex` so `.admin-modal-foot-row` in crm.css can wrap
                 it, which is all it needed. */
              <div className="admin-modal-foot-row co-details-foot" style={{ direction: "rtl" }}>
                <a
                  href={`/export-workout?courseId=${selectedCourse.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => {
                    /* Installed as an app, a new tab leaves it: on an iPhone it
                       opens Safari, whose cookies are not the app's, so the
                       export page asked the coach to sign in. The app opens it
                       in place; that page has its own back button. */
                    const standalone =
                      window.matchMedia("(display-mode: standalone)").matches ||
                      (navigator as Navigator & { standalone?: boolean }).standalone === true;
                    if (!standalone) return;
                    e.preventDefault();
                    router.push(`/export-workout?courseId=${selectedCourse.id}`);
                  }}
                  className="crm-btn-secondary co-foot-btn"
                  aria-label="تحميل النظام التدريبي PDF"
                  title="تحميل النظام التدريبي PDF"
                >
                  <Icon name="file_download" style={{ fontSize: 18 }} />
                  <span>تحميل النظام التدريبي PDF</span>
                </a>
                {canEdit && (
                <>
                <button
                  onClick={() => { handleDuplicateCourse(selectedCourse.id); setSelectedCourseId(null); }}
                  disabled={isActionLoading}
                  className="crm-btn-secondary co-foot-btn"
                  aria-label="نسخ الكورس"
                  title="نسخ الكورس"
                >
                  <Icon name="content_copy" style={{ fontSize: 18 }} />
                  <span>نسخ الكورس</span>
                </button>
                <button
                  onClick={() => { setShowAssignModal(selectedCourse.id); setSelectedCourseId(null); }}
                  className="crm-btn-secondary co-foot-btn"
                  aria-label="تعيين لمشترك"
                  title="تعيين لمشترك"
                >
                  <Icon name="person_add" style={{ fontSize: 18 }} />
                  <span>تعيين لمشترك</span>
                </button>
                <Link
                  href={`/admin/builder?courseId=${selectedCourse.id}`}
                  className="crm-btn-primary co-foot-btn co-foot-btn--main"
                >
                  <Icon name="edit" style={{ fontSize: 18 }} />
                  <span>تعديل البرنامج</span>
                </Link>
                </>
                )}
              </div>
            }
          >
            <div className="co-details">
              <dl className="co-facts">
                {/* Who is on this course. Previously invisible anywhere in the UI. */}
                <div>
                  <dt>{assignedTo(selectedCourse.id).length > 1 ? "المشتركون" : "المشترك"}</dt>
                  {assignedTo(selectedCourse.id).length > 0 ? (
                    <dd>
                      {assignedTo(selectedCourse.id).map((name, i) => (
                        <span key={`${name}-${i}`}>{i > 0 && "، "}{traineeName(selectedCourse.id, i)}</span>
                      ))}
                    </dd>
                  ) : (
                    <dd className="is-none">غير معيّن</dd>
                  )}
                </div>
                {selectedCourse.description?.trim() && (
                  <div>
                    <dt>الوصف</dt>
                    <dd>{selectedCourse.description}</dd>
                  </div>
                )}
                <div>
                  <dt>عدد الأيام والتمارين</dt>
                  <dd>
                    {arabicCount(countDays(selectedCourse.days_data), DAY)} · {arabicCount(countExercises(selectedCourse.days_data), EXERCISE)}
                  </dd>
                </div>
                <div>
                  <dt>تاريخ الإنشاء</dt>
                  <dd>{formatTimestamp(selectedCourse.created_at)}</dd>
                </div>
              </dl>

              <div className="co-days">
                {asDays(selectedCourse.days_data).length === 0 ? (
                  <div className="crm-empty-state" style={{ padding: "32px 16px" }}>
                    <Icon name="inventory_2" />
                    <p style={{ margin: 0, fontSize: "0.95rem" }}>لا توجد أيام تدريبية مضافة لهذا الكورس.</p>
                  </div>
                ) : (
                  <>
                  <div className="ui-segment co-day-tabs" role="tablist" aria-label="أيام الكورس">
                    {asDays(selectedCourse.days_data).map((day, dIndex) => (
                      <button
                        key={day.id || dIndex}
                        type="button"
                        role="tab"
                        id={`co-day-tab-${dIndex}`}
                        aria-controls={`co-day-panel-${dIndex}`}
                        aria-selected={activeDay === dIndex}
                        className="ui-tab"
                        onClick={() => setOpenDay({ courseId: selectedCourse.id, index: dIndex })}
                      >
                        اليوم {dIndex + 1}
                      </button>
                    ))}
                  </div>
                  {asDays(selectedCourse.days_data).map((day, dIndex) => (
                    <div
                      key={day.id || dIndex}
                      role="tabpanel"
                      id={`co-day-panel-${dIndex}`}
                      aria-labelledby={`co-day-tab-${dIndex}`}
                      hidden={activeDay !== dIndex}
                      className="co-day"
                    >

                      {/* The day's head, as the subscriber's page draws it. */}
                      <div className="crm-wp-day-head" style={{ "--day-accent": dayAccent(dIndex + 1) } as CSSProperties}>
                        <div className="crm-wp-day-main">
                          <span className="crm-wp-day-icon"><Icon name="calendar_month" /></span>
                          <span className="crm-wp-day-name">اليوم {dIndex + 1}</span>
                          <div className="crm-wp-day-badges">
                            <span className="crm-wp-tag">{arabicCount(day.exercises?.length ?? 0, EXERCISE)}</span>
                          </div>
                        </div>
                        <DayMuscles muscles={musclesOf(day)} />
                      </div>

                      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        {!day.exercises || day.exercises.length === 0 ? (
                          <div style={{ color: "var(--admin-outline)", fontSize: "0.85rem", padding: "6px 0" }}>
                            لا توجد تمارين مضافة في هذا اليوم.
                          </div>
                        ) : (
                          <div className="co-day-table">
                            <table className="co-minimal-table">
                              <thead>
                                <tr>
                                  <th style={{ textAlign: "start" }}>التمرين</th>
                                  <th className="co-c-sets">السيتات</th>
                                  <th style={{ textAlign: "start" }}>التكرارات</th>
                                  <th className="co-c-rest">وقت الراحة</th>
                                  <th className="co-c-video">الفيديو</th>
                                </tr>
                              </thead>
                              <tbody>
                                {day.exercises.map((ex, exIndex) => {
                                  /* A superset: a title row, then one row per
                                     exercise, sharing a single rest cell. */
                                  if (isSupersetExercise(ex)) {
                                    const items = ex.items ?? [];
                                    return [
                                      <tr key={ex.id || exIndex} className="co-row-superset">
                                        <td colSpan={5} className="co-c-full">
                                          <div className="co-exercise-title">
                                            <span className="co-exercise-num">{exIndex + 1}.</span>
                                            <span>سوبر سيت</span>
                                          </div>
                                          {/* On a phone the rows stack, so the rest its
                                              exercises share is said once, up here. */}
                                          <span className="co-superset-rest"><RestFact rest={restLabel(ex)} /></span>
                                        </td>
                                      </tr>,
                                      ...items.map((item, itemIndex) => {
                                        const url = videoFor(item);
                                        return (
                                          <tr key={item.id || `${exIndex}-${itemIndex}`}>
                                            <td className="co-c-name">
                                              <div className="co-exercise-cell">
                                                <div className="co-exercise-title">
                                                  <span className="co-exercise-num">{exIndex + 1}.{itemIndex + 1}</span>
                                                  <span>{item.name_ar || "تمرين غير مسمى"}</span>
                                                </div>
                                                {item.target_muscle && (
                                                  <ExerciseMuscle>{item.target_muscle}</ExerciseMuscle>
                                                )}
                                              </div>
                                            </td>
                                            <td className="co-c-facts"><ExerciseFacts sets={item.sets} reps={item.reps} /></td>
                                            <td className="co-c-sets">
                                              <span className="co-val co-val--sets">{item.sets || "—"}</span>
                                            </td>
                                            <td className="co-c-reps">
                                              <div className="co-reps-container">
                                                {repsList(item.reps).map((rep, rIdx) => (
                                                  <span key={rIdx} className="co-val co-val--reps" title={`السيت ${rIdx + 1}: ${rep} تكرار`}>
                                                    {rep}
                                                  </span>
                                                ))}
                                              </div>
                                            </td>
                                            {itemIndex === 0 && (
                                              <td rowSpan={items.length} className="co-c-rest co-c-rest--shared">
                                                <span className="co-val co-val--rest">{restLabel(ex)}</span>
                                              </td>
                                            )}
                                            <td className="co-c-video">
                                              {url ? (
                                                <ExerciseVideoButton name={item.name_ar} onClick={() => setVideoUrl(url)} />
                                              ) : (
                                                <span className="co-video-empty" aria-label="لا يوجد فيديو">—</span>
                                              )}
                                            </td>
                                          </tr>
                                        );
                                      }),
                                    ];
                                  }

                                  /* A custom row is a title plus four free-text
                                     columns the coach wrote. It has no sets,
                                     reps or rest, so rendering it through the
                                     standard cells below invented a 3×10 and a
                                     60–90s rest that were never entered. Show
                                     what was actually typed instead, laid out
                                     like the four inputs in the builder. */
                                  if (isCustomExercise(ex)) {
                                    const cols = [ex.custom_col_1, ex.custom_col_2, ex.custom_col_3, ex.custom_col_4]
                                      .map((c) => (c || "").trim())
                                      .filter(Boolean);
                                    return (
                                      <tr key={ex.id || exIndex}>
                                        <td className="co-c-name">
                                          <div className="co-exercise-cell">
                                            <div className="co-exercise-title">
                                              <span className="co-exercise-num">{exIndex + 1}.</span>
                                              <span>{ex.name_ar || "تمرين غير مسمى"}</span>
                                            </div>
                                          </div>
                                        </td>
                                        <td colSpan={4} className="co-c-full">
                                          {cols.length > 0 ? (
                                            <div className="co-custom-cols">
                                              {cols.map((c, cIdx) => (
                                                <span key={cIdx} className="co-custom-col">{c}</span>
                                              ))}
                                            </div>
                                          ) : (
                                            <span style={{ color: "var(--text-muted)" }}>—</span>
                                          )}
                                        </td>
                                      </tr>
                                    );
                                  }

                                  const repItems = repsList(ex.reps);

                                  return (
                                    <tr key={ex.id || exIndex}>
                                      <td className="co-c-name">
                                        <div className="co-exercise-cell">
                                          <div className="co-exercise-title">
                                            <span className="co-exercise-num">{exIndex + 1}.</span>
                                            <span>{ex.name_ar || "تمرين غير مسمى"}</span>
                                          </div>
                                          {ex.target_muscle && (
                                            <ExerciseMuscle>{ex.target_muscle}</ExerciseMuscle>
                                          )}
                                        </div>
                                      </td>
                                      <td className="co-c-facts"><ExerciseFacts sets={ex.sets} reps={ex.reps} rest={restLabel(ex)} /></td>
                                      <td className="co-c-sets">
                                        <span className="co-val co-val--sets">
                                          {ex.sets || "—"}
                                        </span>
                                      </td>
                                      <td className="co-c-reps">
                                        <div className="co-reps-container">
                                          {repItems.map((rep, rIdx) => (
                                            <span
                                              key={rIdx}
                                              className="co-val co-val--reps"
                                              title={`السيت ${rIdx + 1}: ${rep} تكرار`}
                                            >
                                              {rep}
                                            </span>
                                          ))}
                                        </div>
                                      </td>
                                      <td className="co-c-rest">
                                        <span className="co-val co-val--rest">{restLabel(ex)}</span>
                                      </td>
                                      <td className="co-c-video">
                                        {(() => {
                                          const url = videoFor(ex);
                                          return url ? (
                                            <ExerciseVideoButton name={ex.name_ar} onClick={() => setVideoUrl(url)} />
                                          ) : (
                                            <span className="co-video-empty" aria-label="لا يوجد فيديو">—</span>
                                          );
                                        })()}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                  </>
                )}
              </div>
            </div>
          </AdminModal>
        )}

        {/* Opens over the course it was launched from, and closing it returns
            there — `videoUrl` is its own piece of state for that reason.
            Same player as the exercise library's, down to the message: an
            address `getEmbedUrl` refuses is one a browser should not be
            pointed at, and nothing is framed in that case. */}
        <AdminModal
          isOpen={!!videoUrl}
          onClose={() => setVideoUrl(null)}
          title="معاينة الفيديو"
          icon="play_circle"
          maxWidth={800}
          zIndex={10000}
        >
          {videoUrl && getEmbedUrl(videoUrl) ? (
            <VideoPlayer key={videoUrl} url={videoUrl} title="معاينة الفيديو" />
          ) : videoUrl ? (
            <p style={{ padding: "var(--space-6)", textAlign: "center", color: "var(--text-muted)" }}>
              رابط الفيديو غير صالح — عدّله من صفحة التمارين.
            </p>
          ) : null}
        </AdminModal>
      </div>

      {/* Assignment Modal (kept as centered modal as it requires select input) */}
      {showAssignModal && (
        <AdminModal
          isOpen={!!showAssignModal}
          onClose={() => { setShowAssignModal(null); setSelectedTraineeId(""); }}
          title="تعيين الكورس لمشترك"
          icon="person_add"
          maxWidth={500}
        >
          <div style={{ padding: 24, direction: "rtl", textAlign: "start" }}>
            <p style={{ margin: "0 0 16px 0", fontSize: "0.9rem", color: "var(--admin-outline)", lineHeight: 1.7 }}>
              الكورس: <strong style={{ color: "var(--admin-on-surface)" }}>{courses.find((c) => c.id === showAssignModal)?.name}</strong>
              {assignedTo(showAssignModal).length > 0 && (
                <>
                  <br />
                  معيَّن حالياً إلى: {assignedTo(showAssignModal).join("، ")}
                </>
              )}
            </p>
            <label style={{ display: "block", fontSize: "0.95rem", color: "var(--admin-on-surface)", marginBottom: 12, fontWeight: 500 }}>
              اختر المشترك الذي ترغب في تعيين الكورس له:
            </label>
            {/* Which of the two happens — the course itself moving to the
                trainee, or a copy — decides whether the coach still has it in
                the library afterwards, so it is said before they press. */}
            <p style={{ margin: "0 0 12px 0", fontSize: "0.82rem", color: "var(--admin-outline)", lineHeight: 1.7 }}>
              الكورس الذي لم يُعيَّن لأحد من قبل يصبح{" "}
              <strong style={{ color: "var(--admin-on-surface)" }}>هو نفسه خاصاً بالمشترك</strong> دون إنشاء نسخة ثانية —
              انسخه قبل التعيين إن أردت الاحتفاظ به. أما الكورس المعيَّن سابقاً أو الذي أنشأه مشرف، فيحصل المشترك على
              نسخة خاصة به منه ويبقى الأصل كما هو.
            </p>
            <div style={{ marginBottom: 24 }}>
              {/* The one list in the panel as long as the subscriber roll, and
                  the coach is looking for one person in it by name. Every other
                  select here offers a handful of fixed choices and is left
                  alone. */}
              <CustomSelect
                searchable
                searchPlaceholder="ابحث باسم المشترك..."
                value={selectedTraineeId}
                onChange={setSelectedTraineeId}
                placeholder="-- اختر مشترك --"
                options={[
                  { value: "", label: "-- اختر مشترك --" },
                  ...trainees.map((t) => ({
                    value: t.id,
                    label: `${t.name}${t.username && t.username !== t.name ? ` (@${t.username})` : ""}`,
                  })),
                ]}
              />
            </div>
            <div style={{ display: "flex", gap: 12, justifyContent: "flex-end" }}>
              <button 
                onClick={() => { setShowAssignModal(null); setSelectedTraineeId(""); }} 
                disabled={isActionLoading}
                className="crm-btn-secondary"
              >
                إلغاء
              </button>
              <button 
                onClick={handleAssignCourse}
                disabled={isActionLoading || !selectedTraineeId}
                className="crm-btn-primary"
                style={{ opacity: (isActionLoading || !selectedTraineeId) ? 0.6 : 1 }}
              >
                {isActionLoading ? "جاري التعيين..." : "تعيين الجدول"}
              </button>
            </div>
          </div>
        </AdminModal>
      )}

      {/* Delete Confirmation Modal */}
      {showDeleteConfirm && (
        <AdminModal
          isOpen={!!showDeleteConfirm}
          onClose={() => setShowDeleteConfirm(null)}
          title="تأكيد الحذف"
          icon="delete"
          maxWidth={400}
        >
          <div style={{ padding: 24, textAlign: "center", direction: "rtl" }}>
            <p style={{ margin: "0 0 16px 0", color: "var(--admin-on-surface)", fontSize: "1rem", lineHeight: 1.6 }}>
              هل أنت متأكد من رغبتك في حذف كورس{" "}
              <strong>«{courses.find((c) => c.id === showDeleteConfirm)?.name}»</strong>؟
            </p>
            {/* Name the affected trainees — the old copy warned about unassigning
                "المتدربين" without saying whether any actually existed. */}
            {assignedTo(showDeleteConfirm).length > 0 && (
              <p className="ui-alert ui-alert--danger" style={{ display: "block", margin: "0 0 16px 0", lineHeight: 1.7 }}>
                هذا الكورس معيَّن حالياً إلى {arabicCount(assignedTo(showDeleteConfirm).length, TRAINEE)}:{" "}
                <strong>{assignedTo(showDeleteConfirm).join("، ")}</strong>
                <br />
                سيفقد البرنامج التدريبي عند الحذف.
              </p>
            )}
            <p style={{ margin: "0 0 24px 0", color: "var(--error-text)", fontSize: "0.85rem" }}>
              لا يمكن التراجع عن هذا الإجراء.
            </p>
            <div style={{ display: "flex", gap: 12, justifyContent: "center" }}>
              <button 
                onClick={() => setShowDeleteConfirm(null)} 
                disabled={isActionLoading}
                className="crm-btn-secondary"
                style={{ flex: 1 }}
              >
                تراجع
              </button>
              <button 
                onClick={handleDeleteCourse}
                disabled={isActionLoading}
                className="crm-btn-primary ui-btn--danger"
                style={{ flex: 1 }}
              >
                {isActionLoading ? "جاري الحذف..." : "نعم، احذف"}
              </button>
            </div>
          </div>
        </AdminModal>
      )}
    </div>
  );
}
