"use client";

import { useState, type CSSProperties } from "react";
import { formatDate, weekdayName } from "@/lib/trainingDates";
import { Icon } from "@/components/Icon";
import { isSupersetExercise, type Day, type DayExercise } from "@/types/admin";
import { arabicCount, EXERCISE } from "@/lib/arabicCount";
import { getEmbedUrl, safeVideoUrl } from "@/lib/videoEmbed";
import VideoPlayer from "@/components/VideoPlayer";
import AdminModal from "@/app/admin/components/AdminModal";
import { DayMuscles, ExerciseFacts, ExerciseMuscle, ExerciseVideoButton, RestFact, restLabel } from "@/components/ExerciseFacts";
import {
  TrainingCalendarMonth,
  dayAccent,
  type TrainedDay,
} from "@/components/dashboard/TrainingCalendarMonth";

/* Coach-side view of what the trainee actually lifted.

   Columns are the days the trainee said they trained on, not the days the
   numbers were typed in — `redateSessionLogs` files each set under the date its
   workout was recorded under.

   Presentation only. It used to run its own Prisma query and render on the
   server, which was right while it stood alone at the bottom of the profile
   page. It now appears once inside each month of the subscription timeline —
   and that timeline is a client component, which cannot render an async server
   component. So the query moved up to `AdminSubscriptionTimeline`, which is a
   server component behind the same `requireAdminPage` guard, and this takes the
   rows it is given. The authorisation is unchanged: the same coach, on the same
   page, behind the same guard. */

export interface WorkoutLogRow {
  exercise_id: string;
  exercise_name: string;
  set_index: number;
  reps: string | null;
  weight: number | null;
  /** `YYYY-MM-DD`, which is what makes filtering a month a string comparison. */
  session_date: string;
  /** The muscle the exercise works, from the exercise library — see
   *  `AdminSubscriptionTimeline`. Absent when it could not be found there. */
  target_muscle?: string | null;
}

type Row = WorkoutLogRow;

/**
 * @param rows  already narrowed to whatever period the caller is showing
 * @param trainedDays  still accepted so the callers that pass it keep
 *                     compiling, and no longer read: it fed the progression
 *                     table's columns, which was removed at the owner's
 *                     request.
 * @param calendarDays  every day the trainee ever recorded — the calendar is
 *                      theirs and navigates their whole history, so it is not
 *                      narrowed to the period.
 * @param emptyNote  what to say when there are none — a month with no sessions
 *                   is a different statement from a trainee who never logged
 * @param planDays  the period's course, whose order the day's exercises follow
 */
export default function WorkoutProgress({
  rows,
  calendarDays = [],
  planDays,
  emptyNote = "لم يسجّل المشترك أي أوزان بعد. تظهر هنا الأوزان التي يدخلها أثناء التمرين.",
  defaultOpen = false,
}: {
  rows: Row[];
  trainedDays?: TrainedDay[];
  calendarDays?: TrainedDay[];
  planDays?: Day[];
  emptyNote?: string;
  /** Open on arrival: the month in progress, where this is what is looked at. */
  defaultOpen?: boolean;
}) {
  /* The day the coach pressed on in the calendar, or null for none yet.
     Declared above the empty-state return because a hook cannot sit behind one. */
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [video, setVideo] = useState<{ url: string; name: string } | null>(null);

  if (rows.length === 0 && calendarDays.length === 0) {
    return (
      <div className="sub-part">
        <h4 className="sub-part-head">
          <Icon name="monitoring" />
          <span className="sub-part-title">سجل التمارين</span>
        </h4>
        <p className="sub-note">{emptyNote}</p>
      </div>
    );
  }

  /* The one day the coach pressed on, read straight off the same rows: every
     exercise of that day with its rounds, and nothing but the weight and the
     reps. Built only while a day is selected — nothing is listed otherwise,
     and this would be an empty map every other render. */
  const dayExercises = new Map<
    string,
    { name: string; muscle: string | null; sets: Map<number, Row> }
  >();
  if (selectedDate) {
    for (const r of rows) {
      if (r.session_date !== selectedDate) continue;
      let ex = dayExercises.get(r.exercise_id);
      if (!ex) {
        ex = { name: r.exercise_name, muscle: null, sets: new Map() };
        dayExercises.set(r.exercise_id, ex);
      }
      ex.name = r.exercise_name;
      ex.muscle = r.target_muscle ?? ex.muscle;
      ex.sets.set(r.set_index, r);
    }
  }

  /* Which course day the selected date was — "اليوم 2" — read off the
     calendar's own marks. A date can hold two sessions, hence a list. */
  const selectedDayNumbers = selectedDate
    ? [...new Set(calendarDays.filter((d) => d.date === selectedDate).map((d) => d.day_number))]
    : [];

  /* The rows in the order the plan lists them, not the alphabetical order the
     query returns. An exercise the plan no longer holds goes last, in the order
     it came. */
  const planOrder = new Map<string, number>();
  for (const d of planDays ?? []) {
    for (const e of (d.exercises ?? []).flatMap((e) => (isSupersetExercise(e) ? e.items ?? [] : [e]))) {
      if (!planOrder.has(e.id)) planOrder.set(e.id, planOrder.size);
    }
  }
  /* The exercises inside a superset frame, whose rows carry a tint of their own. */
  const supersetIds = new Set<string>();
  /* What the course asks of each exercise, and the frame a superset's are in. */
  const planned = new Map<string, { ex: DayExercise; superset?: DayExercise }>();
  for (const d of planDays ?? []) {
    for (const e of d.exercises ?? []) {
      if (isSupersetExercise(e)) for (const it of e.items ?? []) planned.set(it.id, { ex: it, superset: e });
      else planned.set(e.id, { ex: e });
    }
  }
  for (const d of planDays ?? []) {
    for (const s of (d.exercises ?? []).filter(isSupersetExercise)) {
      for (const it of s.items ?? []) supersetIds.add(it.id);
    }
  }
  /* Each exercise's target muscle as the course copied it — the fallback when
     the library could not give one (`target_muscle` on the rows comes first). */
  const exerciseMuscle = new Map<string, string>();
  for (const d of planDays ?? []) {
    for (const e of (d.exercises ?? []).flatMap((e) => (isSupersetExercise(e) ? e.items ?? [] : [e]))) {
      if (e.target_muscle) exerciseMuscle.set(e.id, e.target_muscle);
    }
  }
  /* The muscles the selected day targets: what the coach chose for that course
     day, or — for a course saved before days carried muscles — the target
     muscles of the exercises logged on it. */
  const dayMuscles = [
    ...new Set(
      selectedDayNumbers.flatMap((n) => planDays?.[n - 1]?.muscles ?? []),
    ),
  ];
  if (dayMuscles.length === 0) {
    for (const [id, ex] of dayExercises) {
      const m = ex.muscle ?? exerciseMuscle.get(id);
      if (m && !dayMuscles.includes(m)) dayMuscles.push(m);
    }
  }
  const dayRows = [...dayExercises.entries()].sort(
    ([a], [b]) =>
      (planOrder.get(a) ?? planOrder.size) -
      (planOrder.get(b) ?? planOrder.size),
  );
  /* A superset's rest is said once, on the first of its exercises listed. */
  const saysSupersetRest = (id: string) => {
    const frame = planned.get(id)?.superset;
    return !!frame && dayRows.find(([other]) => planned.get(other)?.superset === frame)?.[0] === id;
  };

  /* A part of whichever card holds it: its heading drawn like every other part
     of the subscriber page — see "One way to draw each level" in crm.css. */
  return (
    <details className="sub-part" open={defaultOpen || undefined}>
      <summary className="sub-part-head">
        <Icon name="monitoring" />
        <span className="sub-part-title">سجل التمارين</span>
        <Icon name="expand_more" className="sub-sec-chev" />
      </summary>

      {/* Calendar and log side by side, each in its own outlined panel — the two
          were stacked and ran into one another with nothing to say where one
          ended. The row is RTL, so the calendar sits on the right by being first
          in the source; no `left`/`right` anywhere. It wraps on its own once the
          two bases no longer fit, which is the narrow layout. */}
      <div
        style={{
          marginTop: "var(--space-3)",
          display: "flex",
          alignItems: "flex-start",
          gap: "var(--space-5)",
          flexWrap: "wrap",
        }}
      >
        {/* The trainee's own calendar, exactly as their home tab draws it and just
          as inert — it marks days and takes no choice. Fixed at a width that
          holds seven columns: a seven-column grid across a desktop-wide card
          stops reading as a month. */}
        {calendarDays.length > 0 && (
          <div
            style={{
              flex: "0 0 400px",
              maxWidth: "100%",
              padding: "var(--space-4)",
              border: "1px solid var(--border-strong)",
              borderRadius: "var(--radius-lg)",
            }}
          >
            <TrainingCalendarMonth
              days={calendarDays}
              selectedDate={selectedDate}
              /* Pressing the open day again closes it, so the list clears from
             wherever the eye already is. */
              onSelectDay={(d) =>
                setSelectedDate((cur) => (cur === d ? null : d))
              }
            />
          </div>
        )}

        {/* `min-width: 0` or the table's own min-content width becomes the flex
          item's floor and the overflow box below never scrolls. */}
        <div
          style={{
            flex: "1 1 420px",
            minWidth: 0,
            padding: "var(--space-4)",
            border: "1px solid var(--border-strong)",
            borderRadius: "var(--radius-lg)",
          }}
        >
          {/* A day is pressed: this side becomes that day alone — its exercises,
          their sets, the reps and the weight, and nothing else. Until one is,
          it says so and shows nothing. */}
          {selectedDate ? (
            <>
              {/* The day itself, set apart as a heading in two rows: one line
                  with the weekday, the date, which course day it was and how
                  many exercises, then the muscles it targets under it.
                  Coloured as the day's mark in the calendar beside it — the
                  first course day when a date holds two. */}
              <div
                className="crm-wp-day-head"
                style={
                  selectedDayNumbers.length > 0
                    ? ({ "--day-accent": dayAccent(selectedDayNumbers[0]) } as CSSProperties)
                    : undefined
                }
              >
                <div className="crm-wp-day-main">
                  <span className="crm-wp-day-icon">
                    <Icon name="calendar_month" />
                  </span>
                  <span className="crm-wp-day-name">{weekdayName(selectedDate)}</span>
                  <span className="crm-wp-day-date">{formatDate(selectedDate)}</span>
                  <div className="crm-wp-day-badges">
                    {selectedDayNumbers.map((n) => (
                      <span key={n} className="crm-wp-tag crm-wp-tag--day">
                        اليوم {n}
                      </span>
                    ))}
                    {dayExercises.size > 0 && (
                      <span className="crm-wp-tag">
                        {arabicCount(dayExercises.size, EXERCISE)}
                      </span>
                    )}
                  </div>
                </div>
                <DayMuscles muscles={dayMuscles} />
              </div>

              {dayExercises.size === 0 ? (
                /* The rows this component is handed are narrowed to the period it sits
         in, while the calendar carries the trainee's whole history — so a day
         pressed outside this month is a day with nothing here to say. */
                <p
                  style={{
                    margin: 0,
                    color: "var(--text-muted)",
                    fontSize: "0.9rem",
                  }}
                >
                  لا توجد أوزان مسجّلة في هذا اليوم ضمن هذه الفترة.
                </p>
              ) : (
                /* One card per exercise, in the course's order and numbered by it,
                   and one line per round inside it: the round, its weight, its
                   reps. Each exercise lists only the rounds it has. Round 999 is
                   not a round — it is the "finished" button on the trainee's
                   screen (WorkoutPlan) — so it shows as a tag, not as a line. */
                <ol
                  className="crm-wp-list"
                  /* The day's colour again, for the superset rows. */
                  style={
                    selectedDayNumbers.length > 0
                      ? ({ "--day-accent": dayAccent(selectedDayNumbers[0]) } as CSSProperties)
                      : undefined
                  }
                >
                  {dayRows.map(([exId, ex], i) => {
                    const sets = [...ex.sets.entries()]
                      .filter(([setIndex]) => setIndex !== 999)
                      .sort(([a], [b]) => a - b);
                    const finishedByHand = ex.sets.has(999);
                    const plan = planned.get(exId);
                    const videoUrl = safeVideoUrl(plan?.ex.video_url || "");
                    return (
                      <li
                        key={exId}
                        className={`crm-wp-card${supersetIds.has(exId) ? " is-superset" : ""}`}
                      >
                        <div className="crm-wp-card-head">
                          <span className="crm-wp-num">{i + 1}</span>
                          <div className="xf-title">
                            <span className="crm-wp-ex-name">{ex.name}</span>
                            {(ex.muscle ?? exerciseMuscle.get(exId)) && (
                              <ExerciseMuscle>{ex.muscle ?? exerciseMuscle.get(exId)}</ExerciseMuscle>
                            )}
                          </div>
                          {videoUrl && getEmbedUrl(videoUrl) && (
                            <ExerciseVideoButton
                              name={ex.name}
                              onClick={() => setVideo({ url: videoUrl, name: ex.name })}
                            />
                          )}
                        </div>
                        {plan && (
                          <ExerciseFacts
                            sets={plan.ex.sets}
                            reps={plan.ex.reps}
                            rest={plan.superset ? undefined : restLabel(plan.ex)}
                          />
                        )}
                        {(supersetIds.has(exId) || finishedByHand) && (
                          <div className="crm-wp-card-tags">
                            {supersetIds.has(exId) && (
                              <span className="crm-wp-tag crm-wp-tag--accent">
                                <Icon name="layers" />
                                سوبر سيت
                              </span>
                            )}
                            {plan?.superset && saysSupersetRest(exId) && (
                              <RestFact rest={restLabel(plan.superset)} />
                            )}
                            {finishedByHand && (
                              <span className="crm-wp-tag">
                                <Icon name="check_circle" />
                                أنهاه يدوياً
                              </span>
                            )}
                          </div>
                        )}
                        {sets.length > 0 && (
                          <ul className="crm-wp-sets">
                            {sets.map(([setIndex, cell]) => (
                              <li key={setIndex} className="crm-wp-set-row">
                                <span className="crm-wp-set-label">سيت {setIndex + 1}</span>
                                <span className="crm-wp-weight">
                                  {cell.weight != null ? cell.weight : "—"}
                                  {cell.weight != null && <small>كغم</small>}
                                </span>
                                <span className="crm-wp-reps">
                                  {cell.reps ? (
                                    <>
                                      <i>× </i>
                                      <b>{cell.reps}</b> <small>تكرار</small>
                                    </>
                                  ) : (
                                    "—"
                                  )}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    );
                  })}
                </ol>
              )}
            </>
          ) : rows.length === 0 ? (
            <p
              style={{
                margin: 0,
                color: "var(--text-muted)",
                fontSize: "0.9rem",
              }}
            >
              {emptyNote}
            </p>
          ) : (
            /* No day pressed yet. The progression table that used to stand here —
         a column per date, with the ▲ mark and its footnote — was removed at
         the owner's request: the day view is what this side is for now. */
            <p
              style={{
                margin: 0,
                color: "var(--text-muted)",
                fontSize: "0.9rem",
              }}
            >
              اختر يوماً من التقويم لعرض تمارين ذلك اليوم.
            </p>
          )}
        </div>
      </div>

      <AdminModal
        isOpen={!!video}
        onClose={() => setVideo(null)}
        title={video?.name ?? ""}
        icon="play_circle"
        maxWidth={800}
      >
        {video && <VideoPlayer key={video.url} url={video.url} title={video.name} />}
      </AdminModal>
    </details>
  );
}
