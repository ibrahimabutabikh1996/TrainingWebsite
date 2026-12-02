"use client";

import { UserProfile } from "@/types";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@/components/Icon";
import { isCustomExercise, isSupersetExercise } from "@/types/admin";
import { useNow } from "@/hooks/useNow";
import { formatDayAndDate, todayISODate } from "@/lib/trainingDates";
import VideoPlayer from "@/components/VideoPlayer";
import "./workout-log.css";
import { CustomDatePicker } from "@/components/dashboard/CustomDatePicker";
import { WorkoutCompletionModal } from "@/components/dashboard/WorkoutCompletionModal";

type SaveState = "idle" | "saving" | "saved" | "error";

interface LogRow {
  exercise_id: string;
  exercise_name: string;
  set_index: number;
  reps: string | null;
  weight: number | null;
}

interface SessionRow {
  id: string;
  day_number: number;
  performed_on: string | null;
  notes: string | null;
  logs: LogRow[];
}

interface CycleRow {
  id: string;
  cycle_number: number;
  isCurrent: boolean;
  isEditable: boolean;
  /** The plan this cycle was performed against, frozen when it opened. */
  plan: PlanDay[];
  sessions: SessionRow[];
}

interface PlanExercise {
  id: string;
  name_ar: string;
  video_url?: string;
  target_muscle?: string;
  sets?: number;
  reps?: string[];
  rest_time?: string;
  rest_from?: string;
  rest_from_unit?: string;
  rest_to?: string;
  rest_to_unit?: string;
  /* A custom row: a free-text line the coach wrote, carrying a title and four
     columns instead of sets/reps/rest. See isCustomExercise in types/admin. */
  refId?: string;
  is_custom?: boolean;
  custom_col_1?: string;
  custom_col_2?: string;
  custom_col_3?: string;
  custom_col_4?: string;
  /* A superset frame: its exercises in `items`, one rest window for all. */
  is_superset?: boolean;
  items?: PlanExercise[];
}

interface PlanDay {
  id?: string;
  /* Copied verbatim into the cycle's frozen plan_data snapshot from the course's
     days_data, so a day designed with target muscles carries them to the
     trainee even after the course is later edited. */
  muscles?: string[];
  exercises?: PlanExercise[];
}

const key = (sessionId: string, exId: string, setIndex: number) =>
  `${sessionId}|${exId}|${setIndex}`;

function formatRestShorthand(ex: PlanExercise): string {
  const uMap: Record<string, string> = {
    ثانية: "sec",
    sec: "sec",
    دقيقة: "min",
    min: "min",
  };
  if (ex.rest_from && ex.rest_to) {
    const fVal = ex.rest_from.trim();
    const fU =
      uMap[(ex.rest_from_unit || "").trim()] || ex.rest_from_unit || "sec";
    const tVal = ex.rest_to.trim();
    const tU = uMap[(ex.rest_to_unit || "").trim()] || ex.rest_to_unit || "sec";
    if (fU === tU && fVal === tVal) return `${fVal} ${fU}`;
    if (fU === tU) return `${fVal}-${tVal} ${fU}`;
    return `${fVal} ${fU} - ${tVal} ${tU}`;
  } else if (ex.rest_from) {
    const fVal = ex.rest_from.trim();
    const fU =
      uMap[(ex.rest_from_unit || "").trim()] || ex.rest_from_unit || "sec";
    return `${fVal} ${fU}`;
  } else if (ex.rest_to) {
    const tVal = ex.rest_to.trim();
    const tU = uMap[(ex.rest_to_unit || "").trim()] || ex.rest_to_unit || "sec";
    return `${tVal} ${tU}`;
  }

  if (ex.rest_time) {
    const str = ex.rest_time
      .replace(/^من\s+/, "")
      .replace(/\s+إلى\s+/, " - ")
      .replace(/ثانية/g, "sec")
      .replace(/دقيقة/g, "min")
      .trim();
    const match = str.match(/^(\d+)\s+(sec|min)\s*-\s*(\d+)\s+(sec|min)$/i);
    if (match && match[2].toLowerCase() === match[4].toLowerCase()) {
      return `${match[1]}-${match[3]} ${match[2]}`;
    }
    return str;
  }
  return "60-90 sec";
}

/**
 * Which cycles may still be written to, by the same rule the server applies: the
 * open one, and the one just closed for as long as the cycle after it is
 * untouched. Recomputed locally so that recording the first workout of a new
 * cycle visibly closes the door on the previous one.
 */
function withEditability(rows: CycleRow[]): CycleRow[] {
  const last = rows.length - 1;
  const lastUntouched =
    last >= 0 &&
    rows[last].sessions.every(
      (s) => s.performed_on === null && s.logs.length === 0,
    );
  return rows.map((w, i) => ({
    ...w,
    isEditable: w.isCurrent || i === last || (i === last - 1 && lastUntouched),
  }));
}

const DAY_ACCENT_COLORS = [
  "#E8C96A", // Day 1 - Vibrant Yellow / Gold
  "#F97316", // Day 2 - Sunset Orange (distinct from system primary colors)
  "#10B981", // Day 3 - Emerald Green
  "#A855F7", // Day 4 - Royal Purple
  "#EF4444", // Day 5 - Crimson Red
  "#EC4899", // Day 6 - Vibrant Magenta
  "#14B8A6", // Day 7 - Mint Teal
  "#8B5CF6", // Day 8 - Violet Amethyst
];

const getDayAccent = (dayNum: number) =>
  DAY_ACCENT_COLORS[(Math.max(1, dayNum) - 1) % DAY_ACCENT_COLORS.length];

export function WorkoutPlan({ profile }: { profile: UserProfile }) {
  /* The currently assigned course, used only to decide whether the trainee has a
     programme at all. The exercises themselves come from each cycle's own copy of
     the plan, so a course reassigned or edited later cannot re-label weights
     already recorded — see `plan` on each cycle below. */
  const assignedPlan: PlanDay[] = useMemo(
    () => (profile.workouts as unknown as PlanDay[]) || [],
    [profile.workouts],
  );

  const [cycles, setCycles] = useState<CycleRow[]>([]);
  const [activeCycleId, setActiveCycleId] = useState<string | null>(null);
  const [activeDay, setActiveDay] = useState(1);
  const [loading, setLoading] = useState(true);
  /* A date chosen in the picker and not yet filed. Touching the calendar used to
     write it straight away, which took the recording out of the trainee's hands:
     the workout is recorded by the finish button, and until it is pressed the
     choice is a draft. Keyed by session, so each training day keeps its own
     choice and moving between days needs no resetting. */
  const [pendingDates, setPendingDates] = useState<Record<string, string>>({});
  /* The day the celebration is about, captured when the button is pressed.
     Recording the last workout of a cycle reshapes the list and sends the screen
     back to day 1, which would otherwise re-label the modal under the trainee. */
  const [celebrationDay, setCelebrationDay] = useState<number | null>(null);
  /* The exercise on screen, one at a time, keyed by session so each training
     day remembers where the trainee stopped. */
  const [exIndexBySession, setExIndexBySession] = useState<Record<string, number>>({});
  const exTopRef = useRef<HTMLDivElement | null>(null);

  const [weights, setWeights] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<Record<string, number | null>>({});
  const [states, setStates] = useState<Record<string, SaveState>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [noteStates, setNoteStates] = useState<Record<string, SaveState>>({});
  const [dateStates, setDateStates] = useState<Record<string, SaveState>>({});
  /* `dateError` and `restCleared` were kept here and written to on every save,
     and nothing ever read either one. The message a rejected date produces
     reaches the trainee through `triggerToast`, on the same line that used to
     store it. */
  /** Number of the cycle just completed, announced once then dismissed. */
  const [showCelebration, setShowCelebration] = useState(false);
  const [toastAlert, setToastAlert] = useState<{
    title: string;
    desc?: string;
    type: "warning" | "error";
  } | null>(null);
  const [finishNote, setFinishNote] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const triggerToast = useCallback(
    (title: string, desc?: string, type: "warning" | "error" = "error") => {
      setToastAlert({ title, desc, type });
      if (toastTimer.current) clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => {
        setToastAlert((cur) => (cur && cur.title === title ? null : cur));
      }, 7000);
    },
    [],
  );

  /* Its counterpart, `checkSessionHasWeights` — "is there at least one weight
     in this session" — was removed with the `hasSessionWeights` value that was
     its only caller and which nothing read. This one answers "are they all
     filled in", and drives the finish button's wording. */
  const checkSessionHasAllWeights = (
    sessId: string,
    exList: PlanExercise[],
  ): boolean => {
    for (const ex of exList.flatMap((e) => (isSupersetExercise(e) ? e.items ?? [] : [e]))) {
      const setCount = ex.sets ?? ex.reps?.length ?? 3;
      for (let i = 0; i < setCount; i++) {
        const k = key(sessId, ex.id, i);
        const val = weights[k];
        const valExists =
          val !== undefined && val !== null && String(val).trim() !== "";
        const savedExists =
          saved[k] !== undefined &&
          saved[k] !== null &&
          String(saved[k]).trim() !== "";
        if (!valExists && !savedExists) {
          return false;
        }
      }
    }
    return true;
  };

  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  /* One request returns every cycle the trainee has been through, the open one
     included — created on the fly if the previous cycle has just closed. */
  const load = useCallback(
    async (focusCurrent = false) => {
      if (!profile.id) return;
      try {
        const res = await fetch(`/api/training-cycles?profileId=${profile.id}`);
        if (!res.ok) return;
        const body = await res.json();
        if (!Array.isArray(body.cycles)) return;

        const rows: CycleRow[] = body.cycles;
        setCycles(rows);
        setActiveCycleId((prev) =>
          focusCurrent
            ? (body.currentCycleId ?? rows[rows.length - 1]?.id ?? prev)
            : (prev ??
              body.currentCycleId ??
              rows[rows.length - 1]?.id ??
              null),
        );

        const w: Record<string, string> = {};
        const s: Record<string, number | null> = {};
        const n: Record<string, string> = {};
        rows.forEach((cycle) =>
          cycle.sessions.forEach((sess) => {
            n[sess.id] = sess.notes ?? "";
            sess.logs.forEach((l) => {
              const k = key(sess.id, l.exercise_id, l.set_index);
              s[k] = l.weight;
              if (l.weight !== null) w[k] = String(l.weight);
            });
          }),
        );
        setWeights(w);
        setSaved(s);
        setNotes(n);
      } finally {
        setLoading(false);
      }
    },
    [profile.id],
  );

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const pending = timers.current;
    return () => Object.values(pending).forEach(clearTimeout);
  }, []);

  /* `profile.isExpired` is the server's answer, computed when the profile was
     fetched. The second half re-checks it against the clock so a subscription
     that lapses while the tab is left open stops accepting writes without a
     reload — through the hook, so the render stays idempotent. */
  const now = useNow();
  const isSubscriptionExpired = Boolean(
    profile.isExpired ||
    (profile.subscription_ends_at &&
      new Date(profile.subscription_ends_at).getTime() <= now),
  );
  const activeCycle = cycles.find((w) => w.id === activeCycleId) ?? null;
  const editable = !isSubscriptionExpired && (activeCycle?.isEditable ?? false);

  const saveWeight = useCallback(
    async (
      sessionId: string,
      ex: PlanExercise,
      setIndex: number,
      reps: string,
      value: string,
    ) => {
      const k = key(sessionId, ex.id, setIndex);
      setStates((s) => ({ ...s, [k]: "saving" }));
      try {
        const res = await fetch("/api/workout-logs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            profileId: profile.id,
            sessionId,
            dayId: sessionId, // the session identifies the training instance
            exerciseId: ex.id,
            exerciseName: ex.name_ar,
            setIndex,
            reps,
            weight: value,
          }),
        });
        if (!res.ok) throw new Error("save failed");
        const body = await res.json();
        setSaved((s) => ({ ...s, [k]: body.log?.weight ?? null }));
        setStates((s) => ({ ...s, [k]: "saved" }));
      } catch {
        setStates((s) => ({ ...s, [k]: "error" }));
      }
    },
    [profile.id],
  );

  const onWeight = (
    sessionId: string,
    ex: PlanExercise,
    setIndex: number,
    reps: string,
    value: string,
  ) => {
    const k = key(sessionId, ex.id, setIndex);
    setWeights((w) => ({ ...w, [k]: value }));
    setStates((s) => ({ ...s, [k]: "idle" }));
    clearTimeout(timers.current[k]);
    timers.current[k] = setTimeout(
      () => saveWeight(sessionId, ex, setIndex, reps, value),
      700,
    );
  };

  const flushWeight = (
    sessionId: string,
    ex: PlanExercise,
    setIndex: number,
    reps: string,
  ) => {
    const k = key(sessionId, ex.id, setIndex);
    const value = weights[k] ?? "";
    if (String(saved[k] ?? "") === String(value)) return;
    clearTimeout(timers.current[k]);
    saveWeight(sessionId, ex, setIndex, reps, value);
  };

  const saveNote = async (sessionId: string, value: string) => {
    setNoteStates((s) => ({ ...s, [sessionId]: "saving" }));
    try {
      const res = await fetch("/api/training-cycles", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, notes: value }),
      });
      if (!res.ok) throw new Error("note failed");
      setNoteStates((s) => ({ ...s, [sessionId]: "saved" }));
    } catch {
      setNoteStates((s) => ({ ...s, [sessionId]: "error" }));
    }
  };

  const onNote = (sessionId: string, value: string) => {
    setNotes((n) => ({ ...n, [sessionId]: value }));
    setNoteStates((s) => ({ ...s, [sessionId]: "idle" }));
    clearTimeout(timers.current[`n:${sessionId}`]);
    timers.current[`n:${sessionId}`] = setTimeout(
      () => saveNote(sessionId, value),
      900,
    );
  };

  /**
   * Files a workout under the day the trainee says it happened — or takes that
   * date back off. Recording the last workout the plan asks for is what ends the
   * cycle, so the answer tells us whether a new one has just begun.
   *
   * Answers whether the date was taken, so the finish button can hold its
   * celebration back when the server refused — the refusal has already been put
   * in front of the trainee by then.
   */
  const saveDate = async (
    cycleId: string,
    sessionId: string,
    date: string | null,
  ): Promise<boolean> => {
    const cycle = cycles.find((c) => c.id === cycleId);
    const wasComplete = cycle ? !cycle.isCurrent : false;

    setDateStates((s) => ({ ...s, [sessionId]: "saving" }));

    try {
      const res = await fetch("/api/training-cycles", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, performedOn: date }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const errMsg = body.error || "لا يمكن اختيار هذا التاريخ";
        setDateStates((s) => ({ ...s, [sessionId]: "error" }));
        triggerToast("لا يمكن اختيار هذا التاريخ", errMsg, "error");
        /* Refused because the cycle closed for good — read the list back so the
           schedule shows as the record it now is. */
        if (res.status === 409) await load();
        return false;
      }

      setDateStates((s) => ({ ...s, [sessionId]: "saved" }));

      /* A cycle that just closed brings the next one with it, and re-opening one
         removes the empty cycle that had been started on top — both reshape the
         list, so read it back. */
      if (
        body.cycleCompleted ||
        (wasComplete && body.cycle && !body.cycle.completed)
      ) {
        setActiveDay(1);
        await load(true);
        return true;
      }

      setCycles((rows) =>
        withEditability(
          rows.map((w) =>
            w.id !== cycleId
              ? w
              : {
                  ...w,
                  sessions: w.sessions.map((s) =>
                    s.id === sessionId
                      ? {
                          ...s,
                          performed_on: body.session?.performed_on ?? null,
                        }
                      : s,
                  ),
                },
          ),
        ),
      );
      return true;
    } catch {
      setDateStates((s) => ({ ...s, [sessionId]: "error" }));
      triggerToast(
        "خطأ في الاتصال 🌐",
        "تعذّر الاتصال بالخادم في الوقت الحالي. يُرجى المحاولة مرة أخرى.",
        "error",
      );
      return false;
    }
  };

  /* Nothing assigned and nothing ever recorded — there is no programme to show. A
     trainee who has cycles keeps seeing them even after a course is unassigned,
     because the cycles hold their own copy of the plan. */
  if (!assignedPlan.length && cycles.length === 0) {
    return (
      <div className="dashboard-card">
        <div className="dashboard-card-title">البرنامج التدريبي</div>
        <div className="wl-root">
          <div className="wl-empty">
            {loading
              ? "جاري تحميل برنامجك..."
              : "لم يتم تعيين برنامج تدريبي لك بعد."}
          </div>
        </div>
      </div>
    );
  }

  const session =
    activeCycle?.sessions.find((s) => s.day_number === activeDay) ?? null;
  const isSessionEditable = editable;
  /* Exercises come from the cycle being viewed, not from whatever course happens
     to be assigned now, so a finished cycle reads exactly as it was performed. */
  const planDays: PlanDay[] = activeCycle?.plan ?? [];
  /* Day N of the cycle follows day N of that plan. */
  const template = planDays[activeDay - 1];
  const recorded = session?.performed_on ?? "";
  /* The date waiting to be filed for the day on screen, if one was chosen. */
  const pendingDate = session ? (pendingDates[session.id] ?? "") : "";
  /* The day the finish button files this workout under: the one just chosen in
     the picker, else the one already recorded, else today. A trainee who trains
     and finishes on the spot never has to open the picker at all. */
  const finishDate = pendingDate || recorded || todayISODate();
  /* One exercise (a superset counts as one) is shown at a time. */
  const dayExercises = template?.exercises || [];
  const exIndex = session
    ? Math.min(exIndexBySession[session.id] ?? 0, Math.max(0, dayExercises.length - 1))
    : 0;
  const isLastEx = exIndex >= dayExercises.length - 1;
  const goToEx = (i: number) => {
    if (!session) return;
    setExIndexBySession((s) => ({ ...s, [session.id]: i }));
    exTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  /* A day's tap glides to its card over 800ms — the browser's own smooth
     scroll is ~250ms and cannot be slowed. Eased in and out, lands where
     `scrollIntoView` would (the anchor's `scroll-margin-top` honoured), jumps
     straight there under reduced motion, and lets go the moment the trainee
     touches or scrolls the page themselves. */
  const glideToExercise = () => {
    const el = exTopRef.current;
    if (!el) return;
    const margin = parseFloat(getComputedStyle(el).scrollMarginTop) || 0;
    const from = window.scrollY;
    const to = Math.max(0, el.getBoundingClientRect().top + from - margin);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      window.scrollTo({ top: to, behavior: "instant" });
      return;
    }
    const duration = 800;
    const start = performance.now();
    let frame = 0;
    const stop = () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchstart", stop);
    };
    window.addEventListener("wheel", stop, { passive: true });
    window.addEventListener("touchstart", stop, { passive: true });
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      /* `instant`, so a page-wide `scroll-behavior: smooth` cannot animate
         each frame's step on top of this one. */
      window.scrollTo({ top: from + (to - from) * eased, behavior: "instant" });
      if (t < 1) frame = requestAnimationFrame(step);
      else stop();
    };
    frame = requestAnimationFrame(step);
  };

  /* Finishing the day — what the "إنهاء" button in the exercise bar runs on the
     last exercise. Gated on the cycle still being editable, not on whether any
     weight was typed in. */
  const finishDay = async () => {
    if (!session || !activeCycle || !isSessionEditable) return;

    /* This is what records the workout: a day that carries
       a date is done, and weights are optional. The date
       chosen in the picker is filed here and nowhere else,
       so nothing is written until this is pressed — and
       nothing is celebrated if the server refuses. */
    if (finishDate !== recorded) {
      const taken = await saveDate(
        activeCycle.id,
        session.id,
        finishDate,
      );
      if (!taken) return;
      setPendingDates((s) => {
        const next = { ...s };
        delete next[session.id];
        return next;
      });
    }

    const hasAllWeights =
      session && template?.exercises
        ? checkSessionHasAllWeights(
            session.id,
            template.exercises,
          )
        : false;
    setFinishNote(
      hasAllWeights
        ? "تم تسجيل الاوزان"
        : "لم يتم تسجيل الاوزان",
    );
    setCelebrationDay(activeDay);

    triggerToast(
      "تم إتمام وتوثيق اليوم التدريبي! 🏆",
      "يمكنك مراجعة وتعديل الأوزان أو الملاحظات في أي وقت.",
      "warning",
    );
    setShowCelebration(true);
  };

  return (
    <div className="dashboard-card">
      <div className="dashboard-card-title" style={{ marginBottom: 16 }}>
        البرنامج التدريبي
      </div>

      <div className="wl-root">
        {loading ? (
          <div className="wl-empty">جاري تحميل جدول التمارين...</div>
        ) : !activeCycle ? (
          <div className="wl-empty">لم يبدأ أي جدول تدريبي بعد.</div>
        ) : (
          <>
            {isSubscriptionExpired ? null : activeCycle.isCurrent ? null : editable ? (
              /* The editing window closes once the next schedule is started, so
                 the wording promises only what it can keep. */
              <div className="wl-hint">
                <Icon name="edit_calendar" />
                <span>
                  اكتمل هذا الجدول. ما زال بإمكانك تصحيح تاريخ أي تمرين فيه ما
                  دمت لم تبدأ تسجيل الجدول التالي.
                </span>
              </div>
            ) : (
              <div className="wl-locked">
                <Icon name="lock" />
                <span>اكتمل هذا الجدول — محفوظ للمراجعة ولا يمكن تعديله.</span>
              </div>
            )}

            <div className="wl-days">
              {activeCycle.sessions.map((s) => {
                const dayColor = getDayAccent(s.day_number);
                const isSelected = activeDay === s.day_number;
                return (
                  <button
                    key={s.id}
                    className="wl-day-btn"
                    aria-pressed={isSelected}
                    data-logged={s.performed_on !== null}
                    onClick={() => {
                      /* A finished day (it carries a date) reopens on its
                         first exercise; an unfinished one keeps its place. */
                      if (s.performed_on) {
                        setExIndexBySession((m) => ({ ...m, [s.id]: 0 }));
                      }
                      setActiveDay(s.day_number);
                    }}
                    style={
                      {
                        /* The day's hue is the tone of its tab: the lit
                           edge of the selected one is drawn in it. */
                        "--day-accent": dayColor,
                        "--primary": dayColor,
                        "--primary-light": dayColor,
                        "--primary-active": dayColor,
                        fontWeight: isSelected ? 800 : 700,
                      } as React.CSSProperties
                    }
                  >
                    <span
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "6px",
                      }}
                    >
                      <span
                        style={{
                          width: "8px",
                          height: "8px",
                          borderRadius: "50%",
                          background: dayColor,
                        }}
                      />
                      <span>اليوم {s.day_number}</span>
                    </span>
                    <small
                      style={{
                        color: "var(--text-muted)",
                      }}
                    >
                      {s.performed_on
                        ? formatDayAndDate(s.performed_on)
                        : `${(planDays[s.day_number - 1]?.exercises || []).length} تمارين`}
                    </small>
                  </button>
                );
              })}
            </div>

            {!session ? (
              <div className="wl-empty">لم يُضف هذا اليوم إلى جدولك.</div>
            ) : (
              <div
                style={
                  {
                    "--day-accent": getDayAccent(activeDay),
                    "--primary": getDayAccent(activeDay),
                    "--border-primary": `color-mix(in srgb, ${getDayAccent(activeDay)} 45%, var(--border))`,
                    "--primary-dim": `color-mix(in srgb, ${getDayAccent(activeDay)} 15%, transparent)`,
                    "--primary-light": getDayAccent(activeDay),
                    "--primary-active": getDayAccent(activeDay),
                  } as React.CSSProperties
                }
              >
                {/* Rest is chosen separately now, so an empty day means the plan
                    is short of what the trainee committed to — not a day off. */}
                {!template || !(template.exercises || []).length ? (
                  <div className="wl-empty" style={{ marginBottom: "15px" }}>
                    لم يضع الكابتن تمارين لهذا اليوم بعد — راجعه ليكمل جدولك.
                  </div>
                ) : (
                  <>
                    {(() => {
                      // Prefer live course muscles if available, just like the PDF export does
                      const liveTemplate = (profile.workouts || [])[
                        activeDay - 1
                      ];
                      const dayMuscles =
                        activeCycle.isCurrent && liveTemplate?.muscles
                          ? liveTemplate.muscles
                          : template.muscles || [];

                      let finalMuscles: string[] = [];

                      if (dayMuscles.length > 0) {
                        finalMuscles = dayMuscles.filter(
                          (m) =>
                            typeof m === "string" &&
                            m.trim() !== "" &&
                            m !== "الكل",
                        );
                      }

                      /* No muscles named on the day, so they are read off the
                         exercises instead.

                         This block used to appear twice, identically, one after
                         the other — the second guarded by the same
                         `finalMuscles.length === 0` the first had just tried to
                         satisfy, so it could only ever repeat a computation that
                         had already come back empty.

                         Both copies also consulted `(profile as any).muscleMap`.
                         There is no such field on the profile the dashboard
                         loads — the export page builds one, this screen does
                         not — so all three lookups were always misses and the
                         answer always came from `ex.target_muscle`. The cast is
                         what kept that quiet; reading the field directly is what
                         the code was doing anyway. */
                      if (finalMuscles.length === 0) {
                        const exMuscles = new Set<string>();
                        (template.exercises || []).forEach((ex) => {
                          const mStr = ex.target_muscle || "";
                          mStr.split(/[,،]/).forEach((m: string) => {
                            const cleaned = m.trim();
                            if (
                              cleaned &&
                              cleaned !== "عام" &&
                              cleaned !== "الكل"
                            ) {
                              exMuscles.add(cleaned);
                            }
                          });
                        });
                        finalMuscles = Array.from(exMuscles);
                      }

                      let finalArray =
                        finalMuscles.length > 0
                          ? finalMuscles
                          : ["تمارين شاملة"];

                      // Split by commas just in case multiple muscles were saved as a single string
                      const splitMuscles = new Set<string>();
                      finalArray.forEach((m) => {
                        if (typeof m === "string") {
                          m.split(/[,،]/).forEach((sub) => {
                            const cleaned = sub.trim();
                            if (cleaned) splitMuscles.add(cleaned);
                          });
                        }
                      });
                      finalArray = Array.from(splitMuscles);

                      return (
                        <div className="wl-day-muscles" style={{ marginBottom: "15px" }}>
                          <span className="wl-day-muscles-lbl">
                            العضلات:
                          </span>
                          {finalArray.map((m) => (
                            <span key={m} className="wl-day-muscle-chip">
                              {m}
                            </span>
                          ))}

                          {/* The session's date, at the far end of the same row. */}
                          <div className="wl-day-date">
                            <CustomDatePicker
                              value={pendingDate || recorded}
                              disabled={!isSessionEditable}
                              placeholder="التاريخ"
                              onChange={(date) => {
                                /* Erasing a recorded date is a correction that stands on
                                   its own, so it is filed at once — the finish button has
                                   no way to store "no date". Choosing one is a draft, and
                                   waits for that button. */
                                if (date === null) {
                                  setPendingDates((s) => {
                                    const next = { ...s };
                                    delete next[session.id];
                                    return next;
                                  });
                                  saveDate(activeCycle.id, session.id, null);
                                  return;
                                }
                                setPendingDates((s) => ({ ...s, [session.id]: date }));
                                /* A date picked means the session is starting:
                                   once the calendar has closed, glide to the card. */
                                requestAnimationFrame(glideToExercise);
                              }}
                            />

                            {dateStates[session.id] === "saving" && (
                              <span
                                className="wl-spin"
                                aria-hidden="true"
                                title="جارٍ الحفظ..."
                              />
                            )}
                          </div>
                        </div>
                      );
                    })()}
                    <div ref={exTopRef} style={{ scrollMarginTop: "var(--space-20)" }} />
                    {(template.exercises || []).slice(exIndex, exIndex + 1).map(function renderEx(ex: PlanExercise): ReactNode {
                      /* A superset: one frame holding its exercises, each logged
                         like any other. The rest is taken after the last one,
                         so the ones before it carry no rest of their own. */
                      if (isSupersetExercise(ex)) {
                        const items = ex.items || [];
                        return (
                          <div key={ex.id} className="wl-ex" style={{ marginBottom: "15px", background: "color-mix(in srgb, var(--primary) 12%, var(--bg2))", borderColor: "var(--border-primary)" }}>
                            <div className="wl-ex-head">
                              <div>
                                <h4 className="wl-ex-name">سوبر سيت</h4>
                              </div>
                              <div className="wl-ex-meta">
                                <span className="wl-ex-sets">{items.length} تمارين</span>
                              </div>
                            </div>
                            {items.map((item, itemIdx) =>
                              renderEx(
                                itemIdx === items.length - 1
                                  ? {
                                      ...item,
                                      rest_from: ex.rest_from,
                                      rest_from_unit: ex.rest_from_unit,
                                      rest_to: ex.rest_to,
                                      rest_to_unit: ex.rest_to_unit,
                                      rest_time: ex.rest_time,
                                    }
                                  : { ...item, rest_from: "", rest_to: "", rest_time: "بدون راحة" },
                              ),
                            )}
                          </div>
                        );
                      }

                      /* A custom row is a free-text line the coach wrote: a title
                       and four columns, with no sets, reps or rest. Sending it
                       through the logging table below gave it "0 سيت" and an
                       empty grid — or, for rows saved before the builder stopped
                       inventing them, three sets of 10 at 60–90s that nobody
                       entered. There is also nothing to log against it, so the
                       weight table is dropped entirely. */
                      if (isCustomExercise(ex)) {
                        const cols = [
                          ex.custom_col_1,
                          ex.custom_col_2,
                          ex.custom_col_3,
                          ex.custom_col_4,
                        ]
                          .map((c) => (c || "").trim())
                          .filter(Boolean);
                        return (
                          <div key={ex.id} className="wl-ex" style={{ marginBottom: "15px" }}>
                            <div className="wl-ex-head">
                              <div>
                                <h4 className="wl-ex-name">
                                  {ex.name_ar || "تمرين غير مسمى"}
                                </h4>
                              </div>
                            </div>
                            {cols.length > 0 && (
                              <div className="wl-custom-cols">
                                {cols.map((c, cIdx) => (
                                  <span key={cIdx} className="wl-custom-col">
                                    {c}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      }

                      const reps = ex.reps || [];
                      const setCount = ex.sets ?? reps.length;

                      const manualCompleteKey = key(session.id, ex.id, 999);
                      const isManuallyCompleted =
                        states[manualCompleteKey] === "saved" ||
                        states[manualCompleteKey] === "saving";

                      const isExCompleted =
                        isManuallyCompleted ||
                        Array.from({ length: setCount }).every((_, i) => {
                          const k = key(session.id, ex.id, i);
                          const w = weights[k];
                          const s = saved[k];
                          return (
                            (w !== undefined &&
                              w !== null &&
                              String(w).trim() !== "") ||
                            (s !== undefined &&
                              s !== null &&
                              String(s).trim() !== "")
                          );
                        });

                      return (
                        <div key={ex.id} className="wl-ex wl-ex--v2" style={{ marginBottom: "15px" }}>
                          <div className="wl-ex-top">
                            <div className="wl-ex-title-row">
                              <h4 className="wl-ex-name">
                                {ex.name_ar}
                                {isExCompleted && (
                                  <Icon
                                    name="check_circle"
                                    style={{
                                      color: "var(--success-text)",
                                      fontSize: "20px",
                                    }}
                                    title="تم إكمال التمرين"
                                  />
                                )}
                              </h4>
                            </div>
                            <div className="wl-ex-facts">
                              {ex.target_muscle && (
                                <span className="wl-ex-muscle">
                                  {ex.target_muscle}
                                </span>
                              )}
                              <span className="wl-ex-fact">
                                <Icon name="layers" />
                                <span>عدد السيتات:</span>
                                <span className="wl-ex-fact-val">{setCount}</span>
                              </span>
                              <span className="wl-ex-fact">
                                <Icon name="schedule" />
                                <span>وقت الاستراحة بين السيتات والتمارين:</span>
                                <bdi className="wl-ex-fact-val" dir="ltr">
                                  {formatRestShorthand(ex)}
                                </bdi>
                              </span>
                            </div>
                          </div>

                          {ex.video_url && (
                            <div className="wl-video">
                              {/* Was an <iframe> per exercise, built here by a
                                  second copy of the address translation that
                                  lives in @/lib/videoEmbed — and mounted for
                                  every row of the day at once, whether or not
                                  the trainee had scrolled to it. Each of those
                                  frames was Drive's viewer application, on a
                                  phone, several times over.

                                  The player fetches the file itself where it
                                  can and defers the frame where it cannot, and
                                  `preload="metadata"` is the part that matters
                                  in a list: the still is what loads, not the
                                  video. Same box, same border, same 16/9 —
                                  `aspect-ratio` now rather than the padding
                                  trick, which is the same geometry. */}
                              {/* The border and radius this used to wrap the
                                  player in are the player's own now: it takes
                                  the shape of the clip, and these clips are
                                  portrait, so a full-width box would have been
                                  drawn around a narrow video with nothing in
                                  the corners. Capped shorter than a dialog's
                                  player — every exercise of the day has one of
                                  these, and the day still has to scroll. */}
                              <VideoPlayer
                                url={ex.video_url}
                                title={ex.name_ar}
                                preload="metadata"
                                maxHeight="52vh"
                                deferFrame
                              />
                            </div>
                          )}

                          <div className="wl-table-wrap">
                            <table className="wl-exercise-table">
                              <thead>
                                <tr>
                                  <th scope="col" className="center">السيت</th>
                                  <th scope="col" className="center">التكرار</th>
                                  <th scope="col" className="center">الوزن</th>
                                  <th scope="col" className="center" aria-label="الحالة" />
                                </tr>
                              </thead>
                              <tbody>
                                {Array.from({ length: setCount }).map((_, i) => {
                                  const k = key(session.id, ex.id, i);
                                  const targetReps =
                                    reps[i] ?? reps[reps.length - 1] ?? "10";
                                  const state = states[k] ?? "idle";
                                  const value = saved[k];
                                  const shownState =
                                    state === "saved" ||
                                    (state === "idle" && value != null)
                                      ? "saved"
                                      : state;
                                  const stateLabel =
                                    shownState === "saving"
                                      ? "جارٍ الحفظ"
                                      : shownState === "error"
                                        ? "خطأ في الحفظ"
                                        : shownState === "saved"
                                          ? "تم الحفظ"
                                          : "ينتظر";

                                  return (
                                    <tr key={i} data-state={shownState}>
                                      <td className="center">
                                        <span className="wl-set-num">{i + 1}</span>
                                      </td>
                                      <td className="center wl-td-reps">
                                        {targetReps}
                                      </td>
                                      <td className="center">
                                        {isSessionEditable ? (
                                          <div className="wl-weight-input-wrap">
                                            <input
                                              type="number"
                                              inputMode="decimal"
                                              min={0}
                                              max={1000}
                                              step="0.5"
                                              placeholder="—"
                                              aria-label={`وزن السيت ${i + 1} لتمرين ${ex.name_ar}`}
                                              value={weights[k] ?? ""}
                                              onChange={(e) =>
                                                onWeight(
                                                  session.id,
                                                  ex,
                                                  i,
                                                  targetReps,
                                                  e.target.value,
                                                )
                                              }
                                              onBlur={() =>
                                                flushWeight(
                                                  session.id,
                                                  ex,
                                                  i,
                                                  targetReps,
                                                )
                                              }
                                              onKeyDown={(e) => {
                                                if (e.key === "Enter") {
                                                  e.preventDefault();
                                                  flushWeight(
                                                    session.id,
                                                    ex,
                                                    i,
                                                    targetReps,
                                                  );
                                                  (
                                                    e.target as HTMLInputElement
                                                  ).blur();
                                                }
                                              }}
                                            />
                                            <span className="unit">كغم</span>
                                          </div>
                                        ) : (
                                          <span className="wl-readonly-badge">
                                            {value != null ? `${value} كغم` : "—"}
                                          </span>
                                        )}
                                      </td>
                                      <td className="center">
                                        <span
                                          className="wl-status"
                                          data-state={shownState}
                                          title={stateLabel}
                                          aria-label={stateLabel}
                                          role="img"
                                        >
                                          {shownState === "saving" ? (
                                            <span className="wl-spin" aria-hidden="true" />
                                          ) : shownState === "error" ? (
                                            <Icon name="error" />
                                          ) : shownState === "saved" ? (
                                            <Icon name="check_circle" />
                                          ) : (
                                            <Icon name="schedule" />
                                          )}
                                        </span>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>

                          {!isExCompleted && isSessionEditable && (
                            <button
                              type="button"
                              className="ui-btn ui-btn--secondary ui-btn--block"
                              onClick={() =>
                                saveWeight(session.id, ex, 999, "0", "")
                              }
                              disabled={states[manualCompleteKey] === "saving"}
                            >
                              {states[manualCompleteKey] === "saving" ? (
                                <>
                                  <span className="wl-spin" aria-hidden="true" />
                                  جارٍ الحفظ...
                                </>
                              ) : (
                                <>
                                  <Icon name="check" />
                                  تم الانتهاء من التمرين
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      );
                    })}
                    {dayExercises.length > 0 && (
                      <div className="wl-ex-nav">
                        <button
                          type="button"
                          className="ui-btn ui-btn--secondary"
                          disabled={exIndex === 0}
                          onClick={() => goToEx(exIndex - 1)}
                          style={{ flex: "1 1 0", minWidth: 0, maxWidth: "180px", paddingInline: "var(--space-3)" }}
                        >
                          <Icon name="chevron_right" />
                          السابق
                        </button>
                        <span
                          style={{
                            color: "var(--text-secondary)",
                            fontSize: "var(--text-sm)",
                            fontWeight: 700,
                            whiteSpace: "nowrap",
                          }}
                        >
                          التمرين {exIndex + 1} من {dayExercises.length}
                        </span>
                        {isLastEx ? (
                          <button
                            type="button"
                            className="ui-btn ui-btn--primary"
                            disabled={!isSessionEditable}
                            onClick={finishDay}
                            style={{ flex: "1 1 0", minWidth: 0, maxWidth: "180px", paddingInline: "var(--space-3)" }}
                          >
                            <Icon name="emoji_events" />
                            إنهاء
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="ui-btn ui-btn--primary"
                            onClick={() => goToEx(exIndex + 1)}
                            style={{ flex: "1 1 0", minWidth: 0, maxWidth: "180px", paddingInline: "var(--space-3)" }}
                          >
                            التالي
                            <Icon name="chevron_left" />
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )}

                {isLastEx && (
                <div className="wl-ex" style={{ marginBottom: "15px" }}>
                  <h5 className="wl-session-title">
                    <Icon name="edit_note" />
                    ملاحظات اليوم {activeDay}
                  </h5>
                  <div className="wl-notes">
                    <textarea
                      placeholder={
                        isSessionEditable
                          ? "كيف كان أداؤك؟ أي إصابة أو ملاحظة للكابتن..."
                          : "لا توجد ملاحظات"
                      }
                      value={notes[session.id] ?? ""}
                      disabled={!isSessionEditable}
                      onChange={(e) => onNote(session.id, e.target.value)}
                      onBlur={() => {
                        clearTimeout(timers.current[`n:${session.id}`]);
                        if (isSessionEditable)
                          saveNote(session.id, notes[session.id] ?? "");
                      }}
                    />
                    {isSessionEditable &&
                      noteStates[session.id] === "saved" && (
                        <label style={{ color: "var(--success-text)" }}>
                          تم حفظ الملاحظة
                        </label>
                      )}
                    {isSessionEditable &&
                      noteStates[session.id] === "error" && (
                        <label style={{ color: "var(--error-text)" }}>
                          فشل حفظ الملاحظة
                        </label>
                      )}
                  </div>
                </div>
                )}

                {/* What finishing found, under the day's notes: the finish
                    itself is the last button of the exercise bar. */}
                {isLastEx && finishNote && (
                  <p
                    style={{
                      margin: "0 0 16px",
                      textAlign: "center",
                      fontSize: "0.95rem",
                      color:
                        finishNote === "تم تسجيل الاوزان"
                          ? "var(--success-text)"
                          : "var(--warning-text)",
                      fontWeight: 700,
                    }}
                  >
                    {finishNote}
                  </p>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Celebratory Modal */}
      <WorkoutCompletionModal
        isOpen={showCelebration}
        dayNumber={celebrationDay ?? activeDay}
        onClose={() => setShowCelebration(false)}
      />

      {/* Luxury Transient Toast Notification Popup */}
      {toastAlert &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className={`ui-window ${toastAlert.type === "warning" ? "tone-warning" : "tone-danger"}`}
            style={{
              position: "fixed",
              bottom: "38px",
              left: "50%",
              transform: "translateX(-50%)",
              zIndex: 999999,
              display: "flex",
              alignItems: "flex-start",
              gap: "18px",
              padding: "18px 22px",
              color: "var(--text)",
              animation:
                "toastSlideUp 0.4s cubic-bezier(0.16, 1, 0.3, 1) forwards",
              maxWidth: "92vw",
              width: "560px",
            }}
            role="alert"
          >
            <div className="ui-icon-tile ui-icon-tile--lit" style={{ marginTop: "2px" }}>
              <Icon
                name={
                  toastAlert.type === "warning"
                    ? "error_outline"
                    : "report_problem"
                }
              />
            </div>

            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "6px",
                flex: 1,
                paddingTop: "2px",
              }}
            >
              <h5
                style={{
                  margin: 0,
                  fontSize: "1.02rem",
                  fontWeight: 800,
                  color: "var(--primary-light)",
                  letterSpacing: "0.1px",
                }}
              >
                {toastAlert.title}
              </h5>
              {toastAlert.desc && (
                <p
                  style={{
                    margin: 0,
                    fontSize: "0.9rem",
                    color: "var(--text-secondary)",
                    lineHeight: "1.65",
                    fontWeight: 500,
                  }}
                >
                  {toastAlert.desc}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => setToastAlert(null)}
              className="ui-btn ui-btn--icon ui-btn--sm"
              title="إغلاق التنبيه"
            >
              <Icon name="close" />
            </button>
          </div>,
          document.body,
        )}
    </div>
  );
}
