import type { ReactNode } from "react";
import { Icon } from "@/components/Icon";
import { arabicCount } from "@/lib/arabicCount";
import type { DayExercise } from "@/types/admin";
import "./ExerciseFacts.css";

/* How an exercise is told, once, for every screen that tells it: the course
   library, the subscriber's page and the trainee's own. Its name with the
   muscle beside it, then its sets, its reps and its rest, always in that order,
   under those names and in those colours. The PDF has its own sheet. */

const SET = { one: "سيت واحد", two: "سيتان", few: "سيتات", many: "سيت" };

export function setsLabel(sets: unknown): string {
  const n = Number(sets);
  return sets && Number.isInteger(n) ? arabicCount(n, SET) : `${sets || "—"} سيتات`;
}

/** The reps of each set as a list, however the row stored them. */
export function repsList(reps: DayExercise["reps"] | null): string[] {
  if (Array.isArray(reps)) return reps.map(String);
  if (typeof reps === "string") return reps.split(/\s*[-–,،]\s*/).filter(Boolean);
  return [String(reps || "10")];
}

type Rest = Pick<DayExercise, "rest_from" | "rest_from_unit" | "rest_to" | "rest_to_unit" | "rest_time">;

/* "60-90 ثانية", from the two boxes the builder fills, or from the sentence an
   older row holds ("من 60 ثانية إلى 90 ثانية"). Anything typed by hand stays as
   it was written. */
export function restLabel(ex: Rest): string {
  const from = (ex.rest_from || "").trim();
  const to = (ex.rest_to || "").trim();
  const fromUnit = ex.rest_from_unit || "ثانية";
  const toUnit = ex.rest_to_unit || "ثانية";
  if (from && to) {
    if (fromUnit !== toUnit) return `من ${from} ${fromUnit} إلى ${to} ${toUnit}`;
    return from === to ? `${from} ${fromUnit}` : `${from}-${to} ${fromUnit}`;
  }
  if (from) return `${from} ${fromUnit}`;
  if (to) return `${to} ${toUnit}`;
  return (ex.rest_time || "من 60 ثانية إلى 90 ثانية").replace(
    /^من (\d+) (\S+) إلى (\d+) \2$/,
    "$1-$3 $2",
  );
}

export function ExerciseMuscle({ children }: { children: ReactNode }) {
  return <span className="xf-muscle">{children}</span>;
}

export function RestFact({ rest }: { rest: string }) {
  return (
    <span className="xf-fact xf-fact--rest">
      <small>الراحة</small> {rest}
    </span>
  );
}

/** Leave `rest` out inside a superset: its rest is said once, by its title. */
export function ExerciseFacts({
  sets,
  reps,
  rest,
}: {
  sets: unknown;
  reps: DayExercise["reps"] | null;
  rest?: string;
}) {
  return (
    <div className="xf-facts">
      <span className="xf-fact xf-fact--sets">{setsLabel(sets)}</span>
      <span className="xf-fact xf-fact--reps">
        {repsList(reps).join(" · ")} <small>تكرار</small>
      </span>
      {rest && <RestFact rest={rest} />}
    </div>
  );
}

export function ExerciseVideoButton({ name, onClick }: { name?: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="ui-btn ui-btn--secondary xf-video"
      onClick={onClick}
      aria-label={`مشاهدة فيديو ${name || "التمرين"}`}
    >
      <Icon name="play_circle" />
      <span>الفيديو</span>
    </button>
  );
}

/** The muscles a day works, under its name on both admin screens. */
export function DayMuscles({ muscles }: { muscles: string[] }) {
  if (muscles.length === 0) return null;
  return (
    <div className="xf-day-muscles">
      <span className="xf-day-muscles-label">العضلات المستهدفة</span>
      {muscles.map((m) => (
        <ExerciseMuscle key={m}>{m}</ExerciseMuscle>
      ))}
    </div>
  );
}
