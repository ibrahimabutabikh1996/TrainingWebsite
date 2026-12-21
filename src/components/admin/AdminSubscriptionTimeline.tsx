import React, { cache } from "react";
import { prisma } from "@/lib/db";
import { asMeals, type DietPlan } from "@/types/diet";
import { readIntakeData } from "@/lib/intakeData";
import { toISODate } from "@/lib/trainingCycle";
import { activityLabel, answerLabel, answerList } from "@/lib/formLabels";
import { planNameFrom, type PlanNames } from "@/lib/planNames";
import { buildSubscriptionMonths } from "@/lib/subscriptionMonths";
import type { MonthlyArchive, UserProfile, JsonRecord } from "@/types";
import { isSupersetExercise, type Day } from "@/types/admin";
import { SubscriptionHistoryTimeline } from "@/components/dashboard/SubscriptionHistoryTimeline";
import type { WorkoutLogRow } from "@/components/admin/WorkoutProgress";
import type { TrainedDay } from "@/components/dashboard/TrainingCalendarMonth";

interface Props {
  profileId: string;
  planNames: PlanNames;
  /** False draws the record without its delete and restore controls. */
  canEdit?: boolean;
  /** A staff member's account id: the record then shows only the courses and
   *  diets that account made. Absent for the coach, who sees everything. */
  madeBy?: string;
}

/**
 * Everything the timeline needs, or null if it cannot be assembled.
 *
 * Split out from the component so the `try` covers the queries and the shaping
 * — the things that can actually fail here — and not the JSX. Wrapping the
 * markup too, as this file used to, catches nothing extra: a component throws
 * while React renders it, long after this function has returned, so the `catch`
 * never sees it. What it did instead was make the whole panel disappear on any
 * database hiccup and claim, in the log line, that the timeline had failed to
 * generate. Rendering failures belong to an error boundary; this belongs here.
 */
async function loadTimeline({ profileId, planNames, madeBy }: Props) {
  try {
    const profile = await prisma.profiles.findUnique({
      where: { id: profileId },
      include: { courses: true },
    });

    if (!profile) return null;

    /* Handed to the timeline as `raw_answers`, so it reaches the browser whole. */
    const data: JsonRecord = readIntakeData(profile.data);

    let courseData = null;
    if (profile.courses) {
      courseData = typeof profile.courses.days_data === "string"
        ? JSON.parse(profile.courses.days_data)
        : (profile.courses.days_data || null);
    }

    const dietPlanRows = await prisma.diet_plans.findMany({
      where: { profile_id: profile.id, ...(madeBy ? { created_by: madeBy } : {}) },
      orderBy: { position: "asc" },
      select: { id: true, name: true, position: true, meals_data: true },
    });

    const dietPlans: DietPlan[] = dietPlanRows.map((row) => ({
      id: row.id,
      name: row.name,
      position: row.position,
      meals: asMeals(row.meals_data),
    }));


    const clientCourses = await prisma.client_courses.findMany({
      where: { client_id: profile.id },
      include: { courses: true },
      orderBy: { assigned_at: "asc" },
    });

    const defaultWorkouts: Day[] = Array.isArray(courseData) ? courseData : (courseData?.workouts || []);
    const defaultCourseName = profile.courses?.name || "البرنامج التدريبي المخصص للمتدرب";

    /* The months the subscription actually had, from the renewals that created
       them. This used to be arithmetic on the calendar — one month per thirty
       days since registration — which disagreed with the details tabs below,
       where a month has always meant a renewal. Two panels on one page, two
       answers to how long somebody had been subscribed. See
       @/lib/subscriptionMonths. */
    /* Every weight the trainee logged, read here rather than in the component
       that draws them.
     *
       `WorkoutProgress` used to run this query itself and render on the server.
       It now sits inside each month of the timeline, and the timeline is a
       client component — which cannot render an async server component. So the
       query lives here, on the same page and behind the same `requireAdminPage`
       guard it was always protected by, and the rows are handed down to be
       split per month.

       A failure is logged and left as an empty list: a profile page that cannot
       show the weights is better than one that does not render. */
    let workoutLogs: WorkoutLogRow[] = [];
    try {
      const logs = await prisma.workout_logs.findMany({
        /* The logged sets name the exercises of the course they were done on,
           so a staff member sees only the sets done on a course they made. */
        where: { profile_id: profile.id, ...(madeBy ? { courses: { created_by: madeBy } } : {}) },
        orderBy: [{ session_date: "asc" }, { exercise_name: "asc" }, { set_index: "asc" }],
        select: {
          exercise_id: true,
          exercise_name: true,
          set_index: true,
          reps: true,
          weight: true,
          session_date: true,
        },
      });
      workoutLogs = logs.map((l) => ({
        ...l,
        weight: l.weight === null ? null : Number(l.weight),
        session_date: l.session_date.toISOString().slice(0, 10),
      }));
    } catch (error) {
      console.error("Failed to load workout logs:", error);
    }

    /* The muscle each logged exercise works, read from the exercise itself in
       the library — not from the course, which may since have dropped or
       replaced it. An exercise the trainee's courses still hold names its
       library row exactly (`refId`); one they no longer hold is found by its
       name, the oldest row first when two share it. Failure leaves the rows
       without a muscle, and the card falls back to the course's copy. */
    if (workoutLogs.length > 0) {
      try {
        const refByItem = new Map<string, string>();
        for (const course of [profile.courses, ...clientCourses.map((cc) => cc.courses)]) {
          if (!course) continue;
          const raw = typeof course.days_data === "string" ? JSON.parse(course.days_data) : course.days_data;
          const days: Day[] = Array.isArray(raw) ? raw : (raw?.workouts || []);
          for (const day of days) {
            for (const ex of (day.exercises ?? []).flatMap((e) => (isSupersetExercise(e) ? e.items ?? [] : [e]))) {
              if (ex.id && typeof ex.refId === "string") refByItem.set(ex.id, ex.refId);
            }
          }
        }
        const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
        const refIds = [...new Set(workoutLogs.flatMap((r) => refByItem.get(r.exercise_id) ?? []))].filter(isUuid);
        const names = [...new Set(workoutLogs.map((r) => r.exercise_name))];
        const library = await prisma.exercises.findMany({
          where: { OR: [{ id: { in: refIds } }, { name_ar: { in: names } }] },
          orderBy: { created_at: "asc" },
          select: { id: true, name_ar: true, target_muscle: true },
        });
        const muscleById = new Map(library.map((e) => [e.id, e.target_muscle]));
        const muscleByName = new Map<string, string | null>();
        for (const e of library) if (!muscleByName.has(e.name_ar)) muscleByName.set(e.name_ar, e.target_muscle);
        workoutLogs = workoutLogs.map((r) => {
          const ref = refByItem.get(r.exercise_id);
          return {
            ...r,
            target_muscle: (ref && muscleById.get(ref)) || muscleByName.get(r.exercise_name) || null,
          };
        });
      } catch (error) {
        console.error("Failed to load exercise muscles:", error);
      }
    }

    /* The days the trainee recorded a workout on — the same read the calendar
       on their own dashboard makes through `?view=dates`, made here because the
       coach's timeline is a client component and this page is already a server
       one behind `requireAdminPage`. They draw the calendar in the progress
       section, and they give that section a column per training day: a day
       marked done with no weight typed into it is not a day that never
       happened. Failure is logged and left empty, as above. */
    let trainedDays: TrainedDay[] = [];
    try {
      const sessions = await prisma.training_sessions.findMany({
        where: {
          performed_on: { not: null },
          /* Same rule as the logged sets above, through the cycle's course. */
          training_cycles: {
            profile_id: profile.id,
            ...(madeBy ? { courses: { created_by: madeBy } } : {}),
          },
        },
        orderBy: { performed_on: "asc" },
        select: {
          day_number: true,
          performed_on: true,
          training_cycles: { select: { cycle_number: true } },
        },
      });
      trainedDays = sessions.flatMap((s) =>
        s.performed_on
          ? [
              {
                date: toISODate(s.performed_on),
                day_number: s.day_number,
                cycle_number: s.training_cycles.cycle_number,
              },
            ]
          : []
      );
    } catch (error) {
      console.error("Failed to load trained days:", error);
    }

    const months = buildSubscriptionMonths(data, profile.created_at);

    const deletedMonths = Array.isArray(data.deleted_months) ? (data.deleted_months as number[]) : [];
    const deleteAllHistory = Boolean(data.delete_all_history);

    /* Newest first, so "the course in effect on that date" is the first match. */
    const coursesNewestFirst = [...clientCourses].reverse();

    const monthlyHistory: MonthlyArchive[] = [];

    for (const month of months) {
      /* Clearing the record hides the months already over. The month in
         progress stays: its course, diet and logs are the «البرامج» and
         «المتابعة» tabs, not the record. */
      if (!month.isCurrent && (deleteAllHistory || deletedMonths.includes(month.monthNumber))) {
        continue;
      }

      /* The course the trainee was on during that month: the last one assigned
         at or before it ended.
       *
         The rule this replaces fell back to `clientCourses[m - 1]` — the m-th
         course for the m-th month — whenever no course had been assigned inside
         the month's own window. That pairing is invented. It put the second
         course in the second month however long the first had actually run, and
         a trainee kept on one course for a year was shown a different programme
         every month. A course stays in effect until another replaces it, so
         that is what is looked up. */
      const asOf = month.endDate ? new Date(month.endDate) : new Date();
      const inEffect = coursesNewestFirst.find(
        (cc) => new Date(cc.assigned_at).getTime() <= asOf.getTime(),
      );

      let courseName = defaultCourseName;
      let days: Day[] = month.isCurrent ? defaultWorkouts : [];
      let courseId = profile.courses?.id;
      /* Who made the course shown for this month — read beside `courseId` so the
         two always describe the same course. */
      let courseCreator = profile.courses?.created_by ?? null;

      if (inEffect?.courses) {
        courseId = inEffect.courses.id;
        courseCreator = inEffect.courses.created_by;
        courseName = inEffect.courses.name;
        const parsedDays = typeof inEffect.courses.days_data === "string"
          ? JSON.parse(inEffect.courses.days_data)
          : (inEffect.courses.days_data || null);
        days = Array.isArray(parsedDays) ? parsedDays : (parsedDays?.workouts || []);
      }

      monthlyHistory.push({
        monthNumber: month.monthNumber,
        monthName: month.label,
        startDate: month.startDate ? toISODate(new Date(month.startDate)) : "",
        endDate: month.endDate ? toISODate(new Date(month.endDate)) : "",
        status: month.isCurrent ? "current" : "completed",
        /* A staff member is shown a month's course only if they made it. */
        workout: days.length > 0 && (!madeBy || courseCreator === madeBy) ? {
          courseId,
          courseName,
          daysCount: days.length,
          daysData: days,
        } : null,
        /* Only the month still running.
         *
           Every month used to be handed the same `dietPlans` array — the diets
           that exist right now — which read as a record of what the trainee ate
           in each of them. It is not one. `diet_plans` has no assignment
           history: there is one set of plans per trainee, edited in place, and
           nothing anywhere says which of them was in force last March. Showing
           today's diet under a month that closed before it was written is not a
           duplicate of a fact, it is a fact the database does not hold. */
        diet: month.isCurrent && dietPlans.length > 0 ? {
          name: dietPlans[0].name || "النظام الغذائي المخصص",
          mealsData: dietPlans,
        } : null,
      });
    }

    const mockProfile = {
      id: profile.id,
      fullname: data.fullname || profile.username || "المشترك",
      plan: planNameFrom(planNames, data.plan, "خطة تدريب وتغذية"),
      age: data.age || "غير محدد",
      weight: data.weight || "غير محدد",
      height: data.height || "غير محدد",
      activity: activityLabel(data.activity, "غير محدد"),
      goal: answerLabel(data.sub_goal || data.goal, "لم تتم الإجابة"),
      gender: data.gender || "male",
      allergies: answerList(data.allergies, "لم تتم الإجابة"),
      measurements: data.measurements || null,
      raw_answers: data,
      created_at: profile.created_at ? profile.created_at.toISOString() : undefined,
      activation_date: data.activation_date || (profile.created_at ? profile.created_at.toISOString() : null),
      subscription_ends_at: profile.subscription_ends_at ? profile.subscription_ends_at.toISOString() : null,
      monthlyHistory,
    } as unknown as UserProfile;

    return { mockProfile, monthCount: monthlyHistory.length, workoutLogs, trainedDays };
  } catch (err) {
    console.error("Failed to load the admin subscription timeline:", err);
    return null;
  }
}

/* The page draws this three times, one per tab, and the three would read the
   same rows three times over. `cache` makes it one read per request: the same
   arguments — the page hands each the same `planNames` object — return the
   same promise. */
const loadTimelineOnce = cache((profileId: string, madeBy: string | undefined, planNames: PlanNames) =>
  loadTimeline({ profileId, planNames, madeBy }),
);

export default async function AdminSubscriptionTimeline({
  profileId,
  planNames,
  canEdit = true,
  madeBy,
  view = "history",
}: Props & { view?: "history" | "programs" | "progress" }) {
  const loaded = await loadTimelineOnce(profileId, madeBy, planNames);
  if (!loaded) return null;

  const { mockProfile, workoutLogs, trainedDays } = loaded;

  return (
    <SubscriptionHistoryTimeline
      profile={mockProfile}
      isAdminView={true}
      planNames={planNames}
      workoutLogs={workoutLogs}
      trainedDays={trainedDays}
      canEdit={canEdit}
      view={view}
    />
  );
}
