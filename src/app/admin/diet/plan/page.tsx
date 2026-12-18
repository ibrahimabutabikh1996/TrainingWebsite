import { prisma } from "@/lib/db";
import { ownWorkScope, profileRowScope, requireAdminPage, sessionMaySeeTrainee, traineeScope } from "@/lib/authGuard";
import DietPlanBuilder, { type DietTemplate } from "./DietPlanBuilder";
import { asMeals, type DietPlan } from "@/types/diet";
import type { NutritionSource, TraineeOption } from "@/types/admin";

export const dynamic = "force-dynamic";

// Simple UUID validation, so a hand-edited query string can't reach Prisma.
const isValidUUID = (uuid: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(uuid);

function parseData(raw: unknown): Record<string, unknown> {
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) ?? {};
    } catch {
      return {};
    }
  }
  return (raw as Record<string, unknown>) ?? {};
}

export default async function DietPlanPage({
  searchParams,
}: {
  searchParams: Promise<{ traineeId?: string; groupId?: string }>;
}) {
  /* The proxy already turned strangers away before this rendered — but a
     matcher is a list of paths, and this page reads every subscriber it can
     find. It proves the caller for itself rather than inheriting the answer.
     See @/lib/authGuard. */
  /* Edit, not view: like the course builder, this screen is an editor, and a
     staff member who may only look at plans reads them in the library. */
  const session = await requireAdminPage("diet.edit");

  const { traineeId, groupId } = await searchParams;
  /* A staff member may only open a trainee the coach gave them. */
  const selectedTraineeId =
    traineeId && isValidUUID(traineeId) && sessionMaySeeTrainee(session, traineeId) ? traineeId : "";

  /* With no trainee named, this screen writes a general template — a diet with
     no owner, the way the programme builder saves a course with nobody on it.
     `?groupId=` edits one that already exists, with both of its choices;
     without it the coach starts a new one. A trainee in the query wins: the two
     are different documents and `?traineeId=` is the more specific address. */
  const generalGroupId = !selectedTraineeId && groupId && isValidUUID(groupId) ? groupId : "";

  let trainees: TraineeOption[] = [];
  let sources: NutritionSource[] = [];
  let plans: DietPlan[] = [];
  /* Slots of the trainee held by plans this viewer may not see — the coach's,
     for a staff member. Always empty for the coach, who sees every plan. */
  let blockedPositions: number[] = [];
  /* The diet's own name, a template's or a trainee's. Empty for one saved
     without it — the coach names that one the next time it is saved. */
  let generalName = "";
  /* Every diet already written, for the "start from an existing one" picker.
     Stays empty while a saved diet is being edited. */
  let templates: DietTemplate[] = [];

  try {
    const profiles = await prisma.profiles.findMany({
      /* A staff member's picker lists only their own trainees. */
      where: traineeScope(session),
      orderBy: { created_at: "desc" },
      select: { id: true, username: true, data: true },
    });

    /* Only the id and a display name cross to the browser — the intake blob
       holds phone numbers and health history, and a dropdown needs neither. */
    trainees = profiles.map((p) => {
      const data = parseData(p.data);
      const fullname = typeof data.fullname === "string" ? data.fullname : "";
      return { id: p.id, name: fullname || p.username, username: p.username };
    });

    const rows = await prisma.nutrition_sources.findMany({
      orderBy: [{ category: "asc" }, { name: "asc" }],
    });
    sources = rows.map((r) => ({
      id: r.id,
      name: r.name,
      category: r.category,
      calories: r.calories ? Number(r.calories) : null,
      protein: r.protein ? Number(r.protein) : null,
      carbs: r.carbs ? Number(r.carbs) : null,
      fats: r.fats ? Number(r.fats) : null,
      serving_size: r.serving_size,
      notes: r.notes,
      created_at: r.created_at,
    }));

    if (selectedTraineeId) {
      const planRows = await prisma.diet_plans.findMany({
        where: { profile_id: selectedTraineeId },
        orderBy: { position: "asc" },
        select: { id: true, name: true, group_name: true, position: true, meals_data: true, created_by: true },
      });
      /* A staff member works only on the plans they made; the others still hold
         their slots, so the builder is told which ones to leave alone. */
      const mine = session.isAdmin ? planRows : planRows.filter((row) => row.created_by === session.userId);
      blockedPositions = planRows.filter((row) => !mine.includes(row)).map((row) => row.position);
      /* The first choice that has it, the same name the library card reads. */
      generalName = mine.find((row) => row.group_name)?.group_name ?? "";
      plans = mine.map((row) => ({
        id: row.id,
        name: row.name,
        position: row.position,
        meals: asMeals(row.meals_data),
      }));
    } else if (generalGroupId) {
      /* Both choices of the template, in slot order — the same shape and the
         same ordering the trainee branch above reads, so the builder's tabs
         work on either without knowing which it is looking at.

         `profile_id: null` is part of the lookup, not something checked after
         it: a hand-edited ?groupId= cannot reach a prescribed diet, and no
         prescribed row carries a group_id in the first place. */
      const rows = await prisma.diet_plans.findMany({
        /* A staff member opens only a template they made. */
        where: { group_id: generalGroupId, profile_id: null, ...ownWorkScope(session) },
        orderBy: { position: "asc" },
        select: { id: true, name: true, group_name: true, position: true, meals_data: true },
      });
      /* Any row of the group answers this — the save writes the name to all of
         them — so the first one does. */
      generalName = rows[0]?.group_name ?? "";
      plans = rows.map((row) => ({
        id: row.id,
        name: row.name,
        position: row.position,
        meals: asMeals(row.meals_data),
      }));
    }

    if (!generalGroupId && plans.length === 0) {
      const rows = await prisma.diet_plans.findMany({
        /* A staff member starts only from a plan they can see in the library. */
        where: { ...profileRowScope(session), ...ownWorkScope(session) },
        orderBy: [{ updated_at: "desc" }, { position: "asc" }],
        select: {
          id: true,
          name: true,
          group_name: true,
          group_id: true,
          position: true,
          meals_data: true,
          profiles: { select: { id: true, username: true, data: true } },
        },
      });

      /* Folded into one entry per document, the way the library folds its
         cards. The rows arrive last-saved first and a Map keeps insertion
         order, so each entry sits where its newest choice puts it. Meals are
         counted here so they never leave the server. */
      const groups = new Map<string, typeof rows>();
      for (const row of rows) {
        const key = row.profiles?.id ?? row.group_id ?? row.id;
        const group = groups.get(key);
        if (group) group.push(row);
        else groups.set(key, [row]);
      }
      templates = [...groups].map(([key, group]) => {
        group.sort((a, b) => a.position - b.position);
        const owner = group[0].profiles;
        const fullname = parseData(owner?.data).fullname;
        return {
          key,
          planIds: group.map((row) => row.id),
          name: group.find((row) => row.group_name)?.group_name || group[0].name,
          ownerName: owner ? (typeof fullname === "string" && fullname) || owner.username : "",
          meals: group.reduce((sum, row) => sum + asMeals(row.meals_data).length, 0),
        };
      });
    }
  } catch (error) {
    console.error("Failed to fetch data for diet plan builder:", error);
  }

  return (
    <div className="crm-dashboard">
      <div className="crm-main-area">
        <DietPlanBuilder
          /* Builder state is seeded from these props, so switching trainee —
             or moving between general plans — has to remount rather than keep
             the previous document's meals on screen. */
          key={selectedTraineeId || `general:${generalGroupId || "new"}`}
          trainees={trainees}
          sources={sources}
          initialPlans={plans}
          initialTraineeId={selectedTraineeId}
          initialGeneralGroupId={generalGroupId}
          initialGeneralName={generalName}
          blockedPositions={blockedPositions}
          initialTemplates={templates}
        />
      </div>
    </div>
  );
}
