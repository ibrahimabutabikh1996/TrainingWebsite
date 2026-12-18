import { prisma } from "@/lib/db";
import { ownWorkScope, profileRowScope, requireAdminPage, sessionCan, traineeScope } from "@/lib/authGuard";
import LiveRefresh from "@/components/LiveRefresh";
import DietLibraryClient, { type LibraryPlan } from "./DietLibraryClient";
import { asMeals } from "@/types/diet";
import type { TraineeOption } from "@/types/admin";

export const dynamic = "force-dynamic";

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

export default async function DietLibraryPage() {
  /* The proxy already turned strangers away before this rendered — but a
     matcher is a list of paths, and this page reads every subscriber's diet.
     It proves the caller for itself rather than inheriting the answer.
     See @/lib/authGuard. */
  const session = await requireAdminPage("diet.view");

  let plans: LibraryPlan[] = [];
  let trainees: TraineeOption[] = [];

  try {
    /* Every plan there is, each with the name of whoever it was written for —
       or none, for a general plan. `profile_id` was NOT NULL until
       2026-09-06-general-diet-plans.sql; a null owner now means a plan the
       coach wrote before deciding who it is for, the diet side of a course
       saved with nobody on it. Both kinds live in this one list, which is the
       point of it. */
    const rows = await prisma.diet_plans.findMany({
      /* A staff member sees no prescribed plan of a trainee they were not given,
         and of the rest only the plans they made. */
      where: { ...profileRowScope(session), ...ownWorkScope(session) },
      orderBy: [{ created_at: "desc" }, { position: "asc" }],
      select: {
        id: true,
        name: true,
        group_name: true,
        position: true,
        group_id: true,
        meals_data: true,
        created_at: true,
        updated_at: true,
        pinned_at: true,
        created_by: true,
        created_by_name: true,
        profiles: { select: { id: true, username: true, data: true } },
      },
    });

    /* `profiles.data` is read here and goes no further: it holds phone numbers,
       health history and body-photo URLs, and all this list needs out of it is
       a name to print on a card. Same rule the plan builder and the course
       builder each state where they map their own trainee lists. */
    /* A card is a document, and a diet is one document with two alternatives
       inside it — so its rows are folded together here by whatever makes them
       alternatives of each other. For a general template that is the group; for
       a prescribed plan it is the trainee, because the builder holds both
       choices as tabs on one screen and writes them in a single press, and the
       PDF sheet already reads them back as one document. `byGroup` keeps
       insertion order, so the ordering of the query above survives the fold. */
    const byGroup = new Map<string, LibraryPlan>();

    /* A diet's name is a property of the card, so it is collected beside the
       fold rather than read off whichever row arrived first. Empty for a diet
       saved before `group_name` was kept on it, which is named by its first
       choice below. */
    const groupNames = new Map<string, string>();

    for (const row of rows) {
      const owner = row.profiles;
      const data = parseData(owner?.data);
      const fullname = typeof data.fullname === "string" ? data.fullname : "";
      const choice = {
        id: row.id,
        name: row.name,
        position: row.position,
        meals: asMeals(row.meals_data),
      };

      /* The owner is what groups a prescribed plan's choices — `group_id` is
         NULL on those rows and is not a second way to do it, which the schema
         says where it defines the column. Rows written before
         2026-09-06-general-diet-plan-choices.sql carry no group either, so an
         ownerless one stands alone under its own id — the same card it was
         before the column existed. */
      const groupKey = owner ? owner.id : row.group_id ?? "";

      /* A trainee's two choices may come from two named diets: the first slot's
         name wins. */
      if (groupKey && row.group_name && (row.position === 1 || !groupNames.has(groupKey))) {
        groupNames.set(groupKey, row.group_name);
      }

      /* The coach's badge on a staff member's work; "مشرف سابق" once that
         account is gone and only the copied name is left. */
      const madeBy =
        session.isAdmin && row.created_by_name
          ? `من عمل: ${row.created_by_name}${row.created_by ? "" : " (مشرف سابق)"}`
          : undefined;

      if (groupKey) {
        const existing = byGroup.get(groupKey);
        if (existing) {
          existing.choices.push(choice);
          /* The card is dated by the newest thing in it, and named by the
             diet — falling back to the first choice for one saved without a
             name of its own. The rows arrive newest-first, so only a lower
             position may rename it through that fallback. */
          if (row.updated_at.toISOString() > existing.updated_at) {
            existing.updated_at = row.updated_at.toISOString();
          }
          existing.choices.sort((a, b) => a.position - b.position);
          existing.name = groupNames.get(groupKey) || existing.choices[0].name;
          existing.madeBy ??= madeBy;
          existing.pinned ||= row.pinned_at !== null;
          continue;
        }
      }

      byGroup.set(groupKey || row.id, {
        key: groupKey || row.id,
        name: groupNames.get(groupKey) || row.name,
        choices: [choice],
        created_at: row.created_at.toISOString(),
        updated_at: row.updated_at.toISOString(),
        pinned: row.pinned_at !== null,
        /* Empty strings rather than nulls, so the client has one shape to
           render and `ownerId` stays the thing every link is built from. A
           general template is exactly the card where they are empty. */
        ownerId: owner?.id ?? "",
        ownerName: owner ? fullname || owner.username : "",
        ownerUsername: owner?.username ?? "",
        /* The group, never the owner standing in for one: `groupKey` is a
           profile id on a prescribed card, and every branch on the client reads
           a non-empty `groupId` as "this is a general template". */
        groupId: owner ? "" : groupKey,
        position: row.position,
        madeBy,
      });
    }

    plans = [...byGroup.values()];

    const profileRows = await prisma.profiles.findMany({
      /* The copy dialog lists only a staff member's own trainees. */
      where: traineeScope(session),
      orderBy: { created_at: "desc" },
      select: { id: true, username: true, data: true },
    });
    trainees = profileRows.map((p) => {
      const data = parseData(p.data);
      const fullname = typeof data.fullname === "string" ? data.fullname : "";
      return { id: p.id, name: fullname || p.username, username: p.username };
    });
  } catch (error) {
    console.error("Failed to fetch data for the diet library:", error);
  }

  /* A fragment because the client component brings its own page shell, exactly
     as the course library's page does. */
  return (
    <>
      {/* The panel fingerprint in /api/live already folds in diet_plans' count
          and max(updated_at), so a plan saved in another tab reaches this list
          without anything being added there. Safe on this screen for the reason
          LiveRefresh's own note gives: nothing here is composed, so a refresh
          arriving mid-read costs nothing — the search box and any open dialog
          survive it. */}
      <LiveRefresh scope="panel" />
      <DietLibraryClient
        initialPlans={plans}
        initialTrainees={trainees}
        canEdit={sessionCan(session, "diet.edit")}
      />
    </>
  );
}
