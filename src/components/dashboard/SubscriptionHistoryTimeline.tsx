"use client";

import React, { useState } from "react";
import type { JsonRecord, UserProfile, MonthlyArchive } from "@/types";
import { Icon, type IconName } from "@/components/Icon";
import toast from "react-hot-toast";
import {
  deleteMonthHistoryAction,
  restoreHistoryAction,
} from "@/app/admin/profile/actions";
import { DEFAULT_PLAN_NAMES, type PlanNames } from "@/lib/planNames";
import { buildSubscriptionMonths } from "@/lib/subscriptionMonths";
import { MonthSection } from "@/components/admin/ProfileMonthlyRecord";
import WorkoutProgress, { type WorkoutLogRow } from "@/components/admin/WorkoutProgress";
import type { TrainedDay } from "@/components/dashboard/TrainingCalendarMonth";
import WeightLog from "@/components/dashboard/WeightLog";
import { confirmDialog } from "@/lib/confirmDialog";

/* Whether an ISO date falls inside a month of the subscription.
 *
 * The bounds are `YYYY-MM-DD` strings and so is every date being tested, so this
 * is a string comparison — no Date parsing, no timezone to get wrong. An open
 * end means the month still running, which has no upper bound yet.
 *
 * This is what makes a month readable on its own: the weights and the weigh-ins
 * shown under it are the ones recorded during it, not a running total that
 * happens to be displayed there. */
const withinMonth = (date: string, start: string, end: string) => {
  if (!date) return false;
  if (start && date < start) return false;
  if (end && date > end) return false;
  return true;
};

interface Props {
  profile: UserProfile;
  isAdminView?: boolean;
  /* Every weight the trainee logged, read by the server component above and
     split per month here. Absent on any tree that does not supply it, which
     simply means no weights are shown. */
  workoutLogs?: WorkoutLogRow[];
  trainedDays?: TrainedDay[];
  /* The coach's names for the packages. Optional with the dictionary as the
     default, because this renders inside two different trees and only the one
     with a server component above it can supply them. */
  planNames?: PlanNames;
  /* False for a staff member who may look at a subscriber but not change
     their record: the delete and restore controls are not drawn. */
  canEdit?: boolean;
  /* Which part of the record to draw: the current month's details and the
     months already over (inside «الاشتراك»), or the course and diet («البرامج») or what was done («المتابعة») of the month
     in progress. */
  view?: "history" | "programs" | "progress";
}

export function SubscriptionHistoryTimeline({
  profile,
  planNames = DEFAULT_PLAN_NAMES,
  isAdminView = false,
  workoutLogs = [],
  trainedDays = [],
  canEdit = true,
  view = "history",
}: Props) {
  /* Only the subscriber's own details still open in place. The training sheet
     and the diet used to expand here too, each behind its own "view" button
     beside a "download" one; both cards now carry a single button that opens
     the page the sheet is actually printed from, so the two panels and the
     state that drove them are gone. */
  const [selectedInfoMonth, setSelectedInfoMonth] = useState<number | null>(
    null,
  );
  const [openMonths, setOpenMonths] = useState<Record<number, boolean>>({});

  /* The intake blob and the measurements inside it. JsonRecord is the project's
     one documented escape hatch for a shape the form decides — see @/types. */
  const raw = (profile.raw_answers || {}) as JsonRecord;
  const history: MonthlyArchive[] = profile.monthlyHistory || [];
  const totalMonths = history.length || 1;

  const emptyCard = (title: string, icon: IconName, note: string) => (
    <section className="ui-card sub-card" style={{ display: "flex", flexDirection: "column" }}>
      <div className="sub-sec-head">
        <span className="ui-icon-tile"><Icon name={icon} /></span>
        <h3 className="sub-sec-title">{title}</h3>
      </div>
      <p className="sub-note">{note}</p>
    </section>
  );

  /* The record was cleared or never began. The history tab says so and offers
     it back; the two tabs for the month in progress say only that there is none. */
  if (history.length === 0) {
    if (!isAdminView) return null;
    if (view === "programs") return emptyCard("البرامج", "fitness_center", "لا يوجد شهر اشتراك جارٍ لعرض برامجه.");
    if (view === "progress") return emptyCard("المتابعة", "monitoring", "لا يوجد شهر اشتراك جارٍ لعرض متابعته.");
    const canRestore =
      canEdit &&
      ((Array.isArray(raw.deleted_months) && (raw.deleted_months as number[]).length > 0) ||
        Boolean(raw.delete_all_history));
    return (
      <section className="ui-card sub-card" style={{ display: "flex", flexDirection: "column" }}>
        <div className="sub-sec-head">
          <span className="ui-icon-tile"><Icon name="history" /></span>
          <h3 className="sub-sec-title">السجل التاريخي</h3>
        </div>
        <p className="sub-note">
          السجل التاريخي فارغ: إما حذفه المدرب، أو لا توجد أشهر سابقة لهذا المشترك.
        </p>
        {canRestore && (
          <div className="sub-btns">
            <button
              type="button"
              onClick={async () => {
                if (await confirmDialog("هل أنت متأكد من استعادة السجل التاريخي والإبقاء على البيانات؟")) {
                  const res = await restoreHistoryAction(profile.id);
                  if (res.success) {
                    toast.success("تم استعادة السجل التاريخي بنجاح!");
                  } else {
                    toast.error(res.error || "فشل الاستعادة");
                  }
                }
              }}
              className="ui-btn ui-btn--secondary"
            >
              <Icon name="restore" />
              <span>استعادة السجل</span>
            </button>
          </div>
        )}
      </section>
    );
  }

  const firstMonth = history[0];

  /* The same month list `ProfileMonthlyRecord` builds, from the same function
     and the same blob — so the record shown inside a month here is the record
     that panel showed for it, not a second reading of the archive. Matched to
     the timeline's own months by number, because the timeline's list omits the
     months the coach has hidden and this one does not. */
  const recordMonths = buildSubscriptionMonths(raw, profile.created_at ?? null);

  /* Every weigh-in the trainee recorded, as the chart component wants them. */
  const allWeightLogs = Array.isArray(raw.weightLogs)
    ? (raw.weightLogs as { date: string; weight: number }[]).filter(
        (l) => l && typeof l.date === "string" && typeof l.weight === "number",
      )
    : [];

  /* A month's own slices of the record, narrowed to its dates. `index` is the
     position in `history` that the delete actions edit — the month still
     running has no entry there, hence null. */
  const sliceOf = (item: MonthlyArchive) => {
    const recordIndex = recordMonths.findIndex((m) => m.monthNumber === item.monthNumber);
    const recordMonth = recordIndex >= 0 ? recordMonths[recordIndex] : null;
    return {
      recordMonth,
      monthRecord: recordMonth
        ? { month: recordMonth, index: recordMonth.isCurrent ? null : recordIndex }
        : null,
      workoutRows: workoutLogs.filter((r) => withinMonth(r.session_date, item.startDate, item.endDate)),
      trainedDays: trainedDays.filter((d) => withinMonth(d.date, item.startDate, item.endDate)),
      weightLogs: allWeightLogs.filter((l) => withinMonth(l.date, item.startDate, item.endDate)),
      /* The weight the trainee reported when this month began — the answer on
         that month's own form, not their first ever. */
      startWeight: recordMonth?.data?.weight as string | number | undefined,
    };
  };

  const daysLabel = (n: number) => `${n} ${n >= 3 && n <= 10 ? "أيام" : "يوم"}`;
  const dietName = (item: MonthlyArchive) =>
    item.diet?.name === "النظام الأول" ? "نظامين للتغذية" : item.diet?.name || "نظامين للتغذية";

  /* The month's course: its name and length, and the page its sheet is printed
     from. Both keys go in the link, not just the course: the sheet prints the
     subscriber's name, date, weight, height and goal across the top from the
     profile. No course means no sheet, and that is said plainly. */
  const coursePart = (item: MonthlyArchive) => (
    <div className="sub-part">
      <h4 className="sub-part-head">
        <Icon name="fitness_center" />
        <span className="sub-part-title">النظام التدريبي</span>
        {item.workout?.daysCount ? <span className="ui-badge">{daysLabel(item.workout.daysCount)}</span> : null}
      </h4>
      {item.workout?.courseId ? (
        <>
          <ul className="sub-rows">
            <li className="sub-row">
              <span className="sub-row-label">الكورس</span>
              <span className="sub-row-val">{item.workout.courseName}</span>
            </li>
          </ul>
          <div className="sub-btns">
            <a
              href={`/export-workout?courseId=${item.workout.courseId}&profileId=${profile.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="ui-btn ui-btn--secondary"
            >
              <Icon name="file_download" />
              <span>فتح صفحة التحميل</span>
            </a>
          </div>
        </>
      ) : (
        <p className="sub-note">لم يُسند كورس لهذا الشهر.</p>
      )}
    </div>
  );

  const dietPart = (item: MonthlyArchive) => (
    <div className="sub-part">
      <h4 className="sub-part-head">
        <Icon name="restaurant" />
        <span className="sub-part-title">النظام الغذائي</span>
      </h4>
      <ul className="sub-rows">
        <li className="sub-row">
          <span className="sub-row-label">النظام</span>
          <span className="sub-row-val">{dietName(item)}</span>
        </li>
      </ul>
      <div className="sub-btns">
        <a
          href={`/export-diet?profileId=${profile.id}`}
          target="_blank"
          rel="noopener noreferrer"
          className="ui-btn ui-btn--secondary"
        >
          <Icon name="file_download" />
          <span>فتح صفحة التحميل</span>
        </a>
      </div>
    </div>
  );

  /* What the trainee did in a month: the weights lifted and the weigh-ins.
     Each a part of whichever card holds it. */
  const followParts = (item: MonthlyArchive, open: boolean) => {
    const slice = sliceOf(item);
    return (
      <>
        <WorkoutProgress
          rows={slice.workoutRows}
          trainedDays={slice.trainedDays}
          calendarDays={trainedDays}
          planDays={item.workout?.daysData}
          emptyNote={`لم تُسجَّل أي أوزان تمارين خلال ${item.monthName}.`}
          defaultOpen={open}
        />

        {/* Collapsed here rather than inside `WeightLog`, which the trainee's
            dashboard also renders as a full page section. `embedded` only
            drops the heading this summary already carries. */}
        <details className="sub-part sub-month-info" open={open || undefined}>
          <summary className="sub-part-head">
            <Icon name="monitor_weight" />
            <span className="sub-part-title">سجل الوزن الأسبوعي</span>
            <span className="ui-badge">{slice.weightLogs.length} قراءة</span>
            <Icon name="expand_more" className="sub-sec-chev" />
          </summary>
          <div style={{ marginTop: "var(--space-3)" }}>
          <WeightLog
            profile={{
              id: profile.id,
              weightLogs: slice.weightLogs,
              /* The month's own opening weight, not the trainee's first ever:
                 each renewal form carries the weight they were at when that
                 month began, and that is what the chart starts from here. */
              weight: slice.startWeight,
              created_at: item.startDate || undefined,
              raw_answers: slice.recordMonth?.data,
            }}
            readonly
            embedded
          />
          </div>
        </details>
      </>
    );
  };

  /* The month's answers and files — the very component the standalone
     "سجل الأشهر" panel was built from. Its groups are the parts. */
  const infoPart = (item: MonthlyArchive) => {
    const { monthRecord } = sliceOf(item);
    return monthRecord ? (
      <div className="sub-part sub-month-info">
        <MonthSection
          month={monthRecord.month}
          monthIndex={monthRecord.index}
          profileId={profile.id}
          planNames={planNames}
          canEdit={canEdit}
        />
      </div>
    ) : null;
  };

  const monthHead = (item: MonthlyArchive, extra?: React.ReactNode) => (
    <>
      <span className="ui-icon-tile">{item.monthNumber}</span>
      <h3 className="sub-sec-title">
        {item.monthName}
        <span className="sub-sec-sub">من {item.startDate} إلى {item.endDate || "اليوم"}</span>
      </h3>
      {extra}
    </>
  );

  const current = history.find((m) => m.status === "current") ?? null;

  /* «البرامج»: the course and the diet of the month in progress. */
  if (view === "programs") {
    if (!current) return emptyCard("البرامج", "fitness_center", "لا يوجد شهر اشتراك جارٍ لعرض برامجه.");
    return (
      <section className="ui-card sub-card" style={{ display: "flex", flexDirection: "column" }}>
        <div className="sub-sec-head">
          {monthHead(current, <span className="ui-badge">الشهر الحالي</span>)}
        </div>
        {coursePart(current)}
        {dietPart(current)}
      </section>
    );
  }

  /* «المتابعة»: what the trainee has done in the month in progress, open. */
  if (view === "progress") {
    if (!current) return emptyCard("المتابعة", "monitoring", "لا يوجد شهر اشتراك جارٍ لعرض متابعته.");
    return (
      <section className="ui-card sub-card" style={{ display: "flex", flexDirection: "column" }}>
        <div className="sub-sec-head">
          {monthHead(current, <span className="ui-badge">الشهر الحالي</span>)}
        </div>
        {followParts(current, true)}
      </section>
    );
  }

  /* Inside «الاشتراك»: the current month's answers and files, then the months
     already over, each closed until opened. The current month's course and
     logs have their own two tabs. */
  const past = history.filter((m) => m.status !== "current");
  const currentOpen = current ? openMonths[current.monthNumber] ?? false : false;
  const toggleCurrent = () => {
    if (current) setOpenMonths((prev) => ({ ...prev, [current.monthNumber]: !currentOpen }));
  };

  return (
    <>
      {current && (
        <section className="ui-card sub-card" style={{ display: "flex", flexDirection: "column" }}>
          <div
            className={`sub-sec-head is-toggle${currentOpen ? "" : " is-closed"}`}
            role="button"
            tabIndex={0}
            aria-expanded={currentOpen}
            onClick={toggleCurrent}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                toggleCurrent();
              }
            }}
          >
            <span className="ui-icon-tile"><Icon name="account_box" /></span>
            <h3 className="sub-sec-title">
              تفاصيل المشترك
              <span className="sub-sec-sub">الإجابات والمرفقات والصور، {current.monthName}</span>
            </h3>
            <span className="ui-badge">الشهر الحالي</span>
            <Icon name="expand_more" className="sub-sec-chev" />
          </div>
          {currentOpen && infoPart(current)}
        </section>
      )}

      <section className="ui-card sub-card" style={{ display: "flex", flexDirection: "column" }}>
        <div className="sub-sec-head">
          <span className="ui-icon-tile"><Icon name="history" /></span>
          <h3 className="sub-sec-title">السجل التاريخي</h3>
          {past.length > 0 && (
            <span className="ui-badge">{past.length} {past.length >= 3 && past.length <= 10 ? "أشهر سابقة" : "شهر سابق"}</span>
          )}
        </div>
        <ul className="sub-rows">
          <li className="sub-row">
            <span className="sub-row-label">مدة الاشتراك الكلية</span>
            <span className="sub-row-val">{totalMonths} {totalMonths >= 3 && totalMonths <= 10 ? "أشهر" : "شهر"}</span>
          </li>
          <li className="sub-row">
            <span className="sub-row-label">بداية الاشتراك</span>
            <span className="sub-row-val">{firstMonth?.startDate || "--"}</span>
          </li>
        </ul>
      </section>

      {past.map((item) => {
        const isOpen = openMonths[item.monthNumber] ?? false;
        const isInfoOpen = selectedInfoMonth === item.monthNumber;
        const toggle = () => setOpenMonths((prev) => ({ ...prev, [item.monthNumber]: !isOpen }));

        return (
          <section
            key={item.monthNumber}
            className="ui-card sub-card"
            style={{ display: "flex", flexDirection: "column" }}
          >
            <div
              className={`sub-sec-head is-toggle${isOpen ? "" : " is-closed"}`}
              role="button"
              tabIndex={0}
              aria-expanded={isOpen}
              onClick={toggle}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  toggle();
                }
              }}
            >
              {monthHead(
                item,
                <>
                  <span className="ui-badge tone-success">مكتمل</span>
                  <Icon name="expand_more" className="sub-sec-chev" />
                </>,
              )}
            </div>

            {isOpen && (
              <>
                {coursePart(item)}
                {dietPart(item)}

                <div className="sub-part">
                  <h4 className="sub-part-head">
                    <Icon name="monitoring" />
                    <span className="sub-part-title">متابعة الشهر</span>
                  </h4>
                  <p className="sub-part-desc">التمارين والوزن والإجابات والمرفقات والصور لهذا الشهر.</p>
                  <div className="sub-btns">
                    <button
                      type="button"
                      onClick={() => setSelectedInfoMonth(isInfoOpen ? null : item.monthNumber)}
                      className={`ui-btn ${isInfoOpen ? "ui-btn--primary" : "ui-btn--secondary"}`}
                    >
                      <Icon name={isInfoOpen ? "close" : "visibility"} />
                      <span>{isInfoOpen ? "إخفاء المتابعة" : "عرض المتابعة"}</span>
                    </button>
                  </div>
                </div>

                {isInfoOpen && followParts(item, false)}
                {isInfoOpen && infoPart(item)}

                {isAdminView && canEdit && (
                  <div className="sub-part">
                    <h4 className="sub-part-head">
                      <Icon name="delete" />
                      <span className="sub-part-title">حذف هذا الشهر</span>
                    </h4>
                    <p className="sub-part-desc">يخفي هذا الشهر من السجل، ويمكن استعادته من تبويب «الحساب».</p>
                    <div className="sub-btns">
                      <button
                        type="button"
                        className="ui-btn ui-btn--secondary ui-btn--danger"
                        style={{ color: "var(--error-text)" }}
                        onClick={async () => {
                          if (
                            await confirmDialog(
                              `هل أنت متأكد من حذف ( ${item.monthName} ) من السجل التاريخي للاعب؟`,
                            )
                          ) {
                            const res = await deleteMonthHistoryAction(profile.id, item.monthNumber);
                            if (res.success) {
                              toast.success(`تم حذف ${item.monthName} من السجل بنجاح!`);
                            } else {
                              toast.error(res.error || "فشل الحذف");
                            }
                          }
                        }}
                      >
                        <Icon name="delete" />
                        <span>حذف من السجل</span>
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        );
      })}
    </>
  );
}
