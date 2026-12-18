"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { createdBy, ownWorkScope, profileRowScope, requireAdminAction, sessionMaySeeTrainee } from "@/lib/authGuard";
import { asMeals, MAX_PLANS_PER_TRAINEE } from "@/types/diet";
import { arabicCount, CHOICE, PLAN } from "@/lib/arabicCount";

/* A server action is a public HTTP endpoint however it reads at the call site,
   so this one asks who is calling before it reads its input — the same rule the
   plan builder's actions and the course builder's actions each state for
   themselves. Deleting from this page reuses `deleteDietPlanAction` in
   ../plan/actions.ts rather than restating it here. */

const DENIED = { success: false as const, error: "غير مصرح لك بهذا الإجراء" };

/* Both ids arrive from the browser, and the columns are uuid. Handing Postgres
   a non-uuid raises P2007 — caught below, but it costs a round trip and buries
   a real stack trace in the logs. */
const isValidUUID = (value: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

/**
 * Gives a trainee a diet plan of their own.
 *
 * A whole general template is handed over as it is — the same rows, so
 * assigning does not leave a twin of it in the library. Everything else is
 * copied: another trainee's plan, one choice out of a template that keeps its
 * others, and a template a staff member made.
 *
 * Never a shared row — the same rule `assignCourseAction` was rewritten
 * to obey, and for the same reason: two people pointed at one `meals_data` blob
 * means editing it for one silently rewrites the other's, with nothing on
 * screen to say the document is shared. Here the stakes are higher than a
 * programme, because what a trainee may eat is decided by their own allergies
 * and injuries — see the intake panel the plan builder opens.
 *
 * Passing the plan's own owner as `traineeId` is a legitimate call: it lands in
 * their free slot and is how this page duplicates a plan in place.
 */
export async function copyDietPlanToTraineeAction(input: {
  /** Named rows — a prescribed card's choices, or the one of them the coach
      narrowed the copy to. */
  planIds?: string[];
  /** A whole general template — every choice in it. */
  groupId?: string;
  traineeId: string;
}) {
  const session = await requireAdminAction("diet.edit");
  if (!session) return DENIED;

  const { planIds, groupId, traineeId } = input;

  /* A staff member copies only to a trainee the coach gave them. */
  if (!sessionMaySeeTrainee(session, traineeId)) return DENIED;

  if (!isValidUUID(traineeId)) {
    return { success: false as const, error: "طلب غير صالح" };
  }
  /* An array reached over HTTP is whatever the request carried, so it is proved
     to be a list of uuids before it is counted as a source — and capped at the
     most rows a card can hold, so no request turns this into a bulk read. */
  const ids = Array.isArray(planIds) ? planIds : [];
  /* Exactly one source. Both would be a caller that does not know what it is
     copying, and neither has nothing to copy. */
  if ((ids.length > 0) === !!groupId) {
    return { success: false as const, error: "طلب غير صالح" };
  }
  if (ids.length > MAX_PLANS_PER_TRAINEE || !ids.every(isValidUUID)) {
    return { success: false as const, error: "طلب غير صالح" };
  }
  if (groupId && !isValidUUID(groupId)) {
    return { success: false as const, error: "طلب غير صالح" };
  }

  try {
    /* A template's choices come across together and in slot order, so the
       trainee's first choice is the template's first choice. Named rows are
       read in slot order too, for the same reason, and a copy narrowed to one
       choice is simply a list of one — which is what lets everything below
       treat every source the same. */
    const sourceFields = {
      id: true,
      name: true,
      group_name: true,
      meals_data: true,
      profile_id: true,
      group_id: true,
      created_by_name: true,
    } as const;
    const [sources, target] = await Promise.all([
      groupId
        ? prisma.diet_plans.findMany({
            /* A staff member copies only from a template they made. */
            where: { group_id: groupId, profile_id: null, ...ownWorkScope(session) },
            orderBy: { position: "asc" },
            select: sourceFields,
          })
        : prisma.diet_plans.findMany({
            /* …and only from a plan they can see in the library. */
            where: { id: { in: ids }, ...profileRowScope(session), ...ownWorkScope(session) },
            orderBy: { position: "asc" },
            select: sourceFields,
          }),
      prisma.profiles.findUnique({
        where: { id: traineeId },
        select: { id: true },
      }),
    ]);

    if (sources.length === 0) {
      return { success: false as const, error: "النظام الغذائي غير موجود" };
    }
    if (!target) return { success: false as const, error: "المشترك غير موجود" };

    const existing = await prisma.diet_plans.findMany({
      where: { profile_id: traineeId },
      select: { position: true, name: true },
    });

    /* The slots the target is not already using. `MAX_PLANS_PER_TRAINEE` is an
       application rule, not a constraint on the table — so it is enforced here,
       exactly as the builder enforces it when adding a plan. */
    const taken = new Set(existing.map((p) => p.position));
    const free: number[] = [];
    for (let p = 1; p <= MAX_PLANS_PER_TRAINEE; p++) {
      if (!taken.has(p)) free.push(p);
    }

    if (free.length < sources.length) {
      return {
        success: false as const,
        /* Counted through arabicCount rather than interpolated: the noun
           changes with the number, and "2 أنظمة" is the exact shape that file
           was written to stop. */
        error:
          free.length === 0
            ? `لدى المشترك ${arabicCount(MAX_PLANS_PER_TRAINEE, PLAN)} بالفعل — احذف أحدها أولاً`
            : /* The dialog now carries a select for exactly this case, so the
                 refusal names it before it names the destructive way out. */
              `هذا النظام يحمل ${arabicCount(sources.length, CHOICE)} ولدى المشترك خانة واحدة فارغة — اختر خياراً واحداً لنسخه، أو احذف أحد أنظمته أولاً`,
      };
    }

    /* Names are not unique in the database and do not need to be, but two rows
       with the same name are two tabs the coach cannot tell apart — which is
       what happens when a plan is duplicated onto its own owner. Capped at the
       same 120 characters `saveDietPlanAction` caps at, so a copy can never be
       longer than a plan saved by hand. */
    const usedNames = new Set(existing.map((p) => p.name));
    const rows = sources.map((source, i) => {
      const name = (usedNames.has(source.name) ? `${source.name} (نسخة)` : source.name).slice(0, 120);
      usedNames.add(name);
      return {
        profile_id: traineeId,
        position: free[i],
        name,
        /* The diet's own name travels with it, apart from its choices' names. */
        group_name: source.group_name,
        /* Re-narrowed on the way out rather than trusted: `asMeals` is the same
           function every reader of this column goes through, so the copy cannot
           carry a shape the original's readers would have rejected. */
        meals_data: asMeals(source.meals_data),
        ...createdBy(session),
      };
    });

    /* Handed over rather than copied when it is a general template, whole, and
       not a staff member's work under the coach's hand. Named rows are whole
       when their template has no other choice left behind. */
    const { group_id: sourceGroup } = sources[0];
    const handOver =
      sources.every(
        (s) =>
          s.profile_id === null &&
          s.group_id === sourceGroup &&
          !(session.isAdmin && s.created_by_name !== null)
      ) &&
      (!!groupId ||
        !sourceGroup ||
        (await prisma.diet_plans.count({
          where: { group_id: sourceGroup, id: { notIn: sources.map((s) => s.id) } },
        })) === 0);

    /* All of a template's choices land, or none do. Created one at a time
       outside a transaction, a failure on the second would leave the trainee
       holding half a diet the coach believes they gave whole. */
    await prisma.$transaction(
      rows.map((data, i) =>
        handOver
          ? prisma.diet_plans.update({
              /* Still nobody's, or the whole assignment fails: a template
                 someone else has just been given must not be taken from them. */
              where: { id: sources[i].id, profile_id: null },
              data: {
                profile_id: traineeId,
                group_id: null,
                position: data.position,
                name: data.name,
              },
            })
          : prisma.diet_plans.create({ data })
      )
    );

    revalidatePath("/admin/diet/library");
    revalidatePath("/admin/diet/plan");
    revalidatePath(`/admin/profile/${traineeId}`);

    /* The diet's own name, or the first choice's for a diet that has none. */
    return { success: true as const, name: sources[0].group_name || rows[0].name, choices: rows.length };
  } catch (error) {
    /* Two copies racing for the same free slot both pass the scan above and
       then meet uq_diet_plans_profile_position. That is the unique index doing
       its job, not a fault — say so in the coach's terms. */
    if (typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002") {
      return { success: false as const, error: "خانة النظام مشغولة الآن — أعد المحاولة" };
    }
    console.error("Failed to copy diet plan:", error);
    return { success: false as const, error: "تعذّر نسخ النظام الغذائي" };
  }
}

/**
 * Pins a library card to the top, or takes the pin off. `planIds` are every
 * choice of the card, so it is pinned and unpinned whole.
 */
export async function setDietPinnedAction(planIds: string[], pinned: boolean) {
  const session = await requireAdminAction("diet.edit");
  if (!session) return DENIED;

  const ids = Array.isArray(planIds) ? planIds : [];
  if (ids.length === 0 || ids.length > MAX_PLANS_PER_TRAINEE || !ids.every(isValidUUID)) {
    return { success: false as const, error: "طلب غير صالح" };
  }

  try {
    /* A staff member pins only a plan they can see in the library. */
    const rows = await prisma.diet_plans.findMany({
      where: { id: { in: ids }, ...profileRowScope(session), ...ownWorkScope(session) },
      select: { id: true },
    });
    if (rows.length === 0) return { success: false as const, error: "النظام الغذائي غير موجود" };

    /* Raw, because a client update also writes `updated_at` and the library
       would read a pin as an edit. */
    await prisma.$executeRaw`
      UPDATE public.diet_plans
      SET pinned_at = ${pinned === true ? new Date() : null}::timestamptz
      WHERE id = ANY(${rows.map((row) => row.id)}::uuid[])
    `;

    revalidatePath("/admin/diet/library");
    return { success: true as const };
  } catch (error) {
    console.error("Failed to change a diet pin:", error);
    return { success: false as const, error: "تعذّر تغيير تثبيت النظام الغذائي" };
  }
}

/**
 * `base`, or `base 2`, `base 3`… — whichever no template is using.
 *
 * Names are not unique in the database and do not need to be. They are how the
 * coach finds a template in a list of them, though, and three cards reading
 * "نظام التنشيف (نسخة)" are three cards nobody can tell apart. Only general
 * rows are scanned: a trainee's prescribed plan is not in this list and cannot
 * collide with it.
 */
async function uniqueGeneralName(base: string): Promise<string> {
  const taken = new Set(
    (
      await prisma.diet_plans.findMany({
        where: { profile_id: null, group_name: { startsWith: base } },
        select: { group_name: true },
      })
    ).map((row) => row.group_name)
  );

  if (!taken.has(base)) return base;
  for (let n = 2; n < 500; n++) {
    if (!taken.has(`${base} ${n}`)) return `${base} ${n}`;
  }
  return `${base} ${Date.now()}`;
}

/**
 * Copies a diet into the library as a general template, owned by nobody.
 *
 * The counterpart of `duplicateCourseAction`, and the same act: it creates
 * something and destroys nothing, so it asks no confirmation and the copy is
 * one press of the delete button away.
 *
 * Whatever the source, the result is a general template — that is what this
 * button means, on both kinds of card. Duplicating a template gives a second
 * template to edit apart from the first; duplicating a trainee's prescribed
 * diet lifts it into the library so it can be handed to other people, which is
 * the one route the panel had no way of taking. The trainee's own plan is not
 * touched either way, and neither is anyone already copied from the original.
 */
export async function duplicateDietPlanAction(input: {
  /** Named rows — every choice of a prescribed card. */
  planIds?: string[];
  /** A whole general template — every choice in it. */
  groupId?: string;
}) {
  const session = await requireAdminAction("diet.edit");
  if (!session) return DENIED;

  const { planIds, groupId } = input;

  /* Proved to be a list of uuids and capped, for the reason the copy action
     gives where it does the same. */
  const ids = Array.isArray(planIds) ? planIds : [];
  /* Exactly one source, for the reason the copy action gives. */
  if ((ids.length > 0) === !!groupId) {
    return { success: false as const, error: "طلب غير صالح" };
  }
  if (ids.length > MAX_PLANS_PER_TRAINEE || !ids.every(isValidUUID)) {
    return { success: false as const, error: "طلب غير صالح" };
  }
  if (groupId && !isValidUUID(groupId)) {
    return { success: false as const, error: "طلب غير صالح" };
  }

  try {
    const sources = groupId
      ? await prisma.diet_plans.findMany({
          /* A staff member duplicates only a template they made. */
          where: { group_id: groupId, profile_id: null, ...ownWorkScope(session) },
          orderBy: { position: "asc" },
          select: { name: true, group_name: true, meals_data: true },
        })
      : await prisma.diet_plans.findMany({
          /* A staff member duplicates only a plan they can see in the library. */
          where: { id: { in: ids }, ...profileRowScope(session), ...ownWorkScope(session) },
          orderBy: { position: "asc" },
          select: { name: true, group_name: true, meals_data: true },
        });

    if (sources.length === 0) {
      return { success: false as const, error: "النظام الغذائي غير موجود" };
    }

    /* The template's own name is what the card reads, so it is the one that has
       to be distinguishable — falling back to the first choice's name for a
       source that has none: a prescribed card being lifted into the library, or
       a template saved before templates carried a name. The choices keep their
       names either way: they are read inside the template, on tabs that already
       sit beside each other. */
    const name = await uniqueGeneralName(`${sources.find((s) => s.group_name)?.group_name || sources[0].name} (نسخة)`);
    const newGroupId = crypto.randomUUID();

    const rows = sources.map((source, i) => ({
      profile_id: null,
      group_id: newGroupId,
      group_name: name,
      position: i + 1,
      name: source.name.slice(0, 120),
      /* Read through the same narrowing every reader of this column uses, so a
         legacy row's shape is normalised on the way into the copy rather than
         carried forward for another year. */
      meals_data: asMeals(source.meals_data),
      ...createdBy(session),
    }));

    /* One transaction: a template that exists with only half its choices is not
       a template the coach asked for. */
    await prisma.$transaction(rows.map((data) => prisma.diet_plans.create({ data })));

    revalidatePath("/admin/diet/library");
    revalidatePath("/admin/diet/plan");

    return { success: true as const, name, groupId: newGroupId, choices: rows.length };
  } catch (error) {
    console.error("Failed to duplicate diet plan:", error);
    return { success: false as const, error: "تعذّر نسخ النظام الغذائي" };
  }
}
