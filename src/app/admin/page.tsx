import { prisma } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { requireAdminPage, sessionCan, sessionMaySeeTrainee } from "@/lib/authGuard";
import { getSubmissions } from "./challenges/data";
import AdminCRMClient from "./AdminCRMClient";
import LiveRefresh from "@/components/LiveRefresh";
import type { JsonRecord } from "@/types";
import { getLandingContent } from "./cms/actions";
import { resolvePlanDisplayNames } from "@/lib/planNames";
import { subscriptionEndFrom } from "@/lib/subscription";

export const dynamic = "force-dynamic";

/**
 * The intake fields the subscriber list actually draws.
 *
 * `data` is the whole intake record: injuries, allergies, diet history, the URLs
 * of the body photographs, every measurement — and `history`, which holds a full
 * copy of all of the above for each month the trainee has renewed. All of it was
 * being serialised into the page for every subscriber at once, to render a table
 * that reads ten keys.
 *
 * That is a payload that grows with each renewal of each trainee, and it puts a
 * person's health answers into the HTML of a page that is merely listing names.
 * The panel can still show any of it — the profile page fetches what it needs,
 * for one trainee, when the coach opens them.
 */
const LIST_FIELDS = [
  "fullname",
  "phone",
  "plan",
  "plan_type",
  "is_new",
  "is_renewal",
  /* One boolean, so the list can mark who is waiting on a decision. Without it
     a pending renewal was visible only after opening the trainee, which for a
     request that blocks a paid month is the wrong way round. */
  "renewal_pending",
  /* The bell's entries, read and unread — see /api/submit-form. */
  "notifications",
  "activation_date",
  "renewals",
  /* For the list's gender filter. "male" / "female", from the intake form. */
  "gender",
] as const;

/** The blob as it is stored, or an empty record — the column is free-form. */
function readBlob(value: unknown): JsonRecord {
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return value && typeof value === "object" && !Array.isArray(value) ? (value as JsonRecord) : {};
}

/* When the subscription ends, as an ISO string, for the list's status column.
   Most trainees have no stored end date: read it as thirty days from
   activation, or from sign-up without one, as the overview and the account
   card do, so the three never disagree. Null when no date parses. */
function endsAtOf(stored: Date | null, activation: unknown, createdAt: Date): string | null {
  const end = stored ?? subscriptionEndFrom(new Date(typeof activation === "string" ? activation : createdAt));
  return Number.isNaN(end.getTime()) ? null : end.toISOString();
}

function listFieldsOnly(value: unknown): JsonRecord {
  const blob = readBlob(value);
  const picked: JsonRecord = {};
  for (const key of LIST_FIELDS) {
    if (blob[key] !== undefined) picked[key] = blob[key];
  }
  return picked;
}

export default async function AdminDashboardPage() {
  /* The proxy already turned strangers away before this rendered — but a
     matcher is a list of paths, and this page reads every subscriber it can
     find. It proves the caller for itself rather than inheriting the answer.
     See @/lib/authGuard. */
  const session = await requireAdminPage("subscribers.view");

  /* The account row carries the current username; the profile row can hold a
     stale copy of it, so the list reads through the relation — but only that one
     column of it. `include: { accounts: true }` pulled the whole row, password
     hash included, to read a name. */
  let profiles: Array<{
    id: string;
    username: string;
    created_at: Date;
    data: unknown;
    is_suspended: boolean;
    subscription_ends_at: Date | null;
    diet_updated_at: Date | null;
    course_assigned_at: Date | null;
  }> = [];

  try {
    /* The ten keys are picked in Postgres, not here.
     *
     * `select: { data: true }` reads the whole intake record for every
     * subscriber — every measurement, every injury, and `history`, which holds a
     * full copy of all of it for each month the trainee has renewed. That is a
     * transfer that grows with each renewal of each person, spent on a table
     * that draws ten fields. Filtering it in JavaScript, as this did, only
     * moves the cost: the rows have already crossed the wire by then.
     *
     * Prisma cannot select part of a JSON column, so this is raw. It stays one
     * query and one round trip.
     *
     * The CASE is the careful part. `data` is free-form and `readBlob` below
     * has always allowed for a row holding JSON *as a string* rather than as an
     * object — double-encoded somewhere in this app's history. Unwrapping that
     * in SQL would mean parsing a string that might not parse, and a raised
     * exception aborts the statement rather than returning `{}` the way
     * `readBlob` does. So object rows take the fast path and anything else is
     * handed back untouched, exactly as it arrives today, for `listFieldsOnly`
     * to deal with. The odd row costs what it always cost; every ordinary one
     * now costs ten keys. */
    profiles = await prisma.$queryRaw<typeof profiles>`
      SELECT
        p.id,
        COALESCE(a.username, p.username) AS username,
        p.created_at,
        p.is_suspended,
        p.subscription_ends_at,
        /* Whether the trainee's two plans are written yet, for the list's
           "done / not done" tags. NULL means not written. The course falls back
           to its own creation date: older rows can point at a course with no
           matching client_courses row (see builder/actions.ts). */
        (SELECT max(d.updated_at) FROM public.diet_plans d WHERE d.profile_id = p.id) AS diet_updated_at,
        CASE WHEN p.current_course_id IS NULL THEN NULL ELSE COALESCE(
          (SELECT max(cc.assigned_at) FROM public.client_courses cc
            WHERE cc.client_id = p.id AND cc.course_id = p.current_course_id),
          (SELECT c.created_at FROM public.courses c WHERE c.id = p.current_course_id)
        ) END AS course_assigned_at,
        CASE
          WHEN jsonb_typeof(p.data) = 'object' THEN COALESCE(
            (
              SELECT jsonb_object_agg(e.k, e.v)
              FROM jsonb_each(p.data) AS e(k, v)
              WHERE e.k IN (${Prisma.join([...LIST_FIELDS])})
            ),
            '{}'::jsonb
          )
          ELSE p.data
        END AS data
      FROM public.profiles p
      LEFT JOIN public.accounts a ON a.id = p.user_id
      ORDER BY p.created_at DESC
    `;
  } catch (error) {
    console.error("Failed to fetch profiles for admin CRM:", error);
  }

  /* A staff member sees only the trainees the coach gave them. Filtered after
     the query rather than inside it: the rows are ten keys each, and the raw
     statement above stays exactly as it was. */
  profiles = profiles.filter((p) => sessionMaySeeTrainee(session, p.id));

  // Pass JSON serializable profiles
  const serializedProfiles = profiles.map(p => ({
    id: p.id,
    /* The account row carries the current username and the profile row can hold
       a stale copy; the COALESCE above already preferred the account's. */
    username: p.username,
    created_at: p.created_at.toISOString(),
    /* Still filtered here. The query narrows the ordinary row to these keys
       already, so this is a no-op for it — and it is what reads the one shape
       SQL deliberately left alone. */
    data: listFieldsOnly(p.data),
    // Authoritative flag, from the column rather than the JSON blob.
    is_suspended: p.is_suspended,
    diet_updated_at: p.diet_updated_at ? p.diet_updated_at.toISOString() : null,
    course_assigned_at: p.course_assigned_at ? p.course_assigned_at.toISOString() : null,
    ends_at: endsAtOf(p.subscription_ends_at, readBlob(p.data).activation_date, p.created_at),
  }));

  /* The packages as the coach named them, so the subscriber list, its filter
     and the CSV it exports all say what the panel says. */
  const planNames = resolvePlanDisplayNames(
    (await getLandingContent())?.content_ar as JsonRecord | undefined
  );

  /* Challenge submissions for the bell: every pending one, and the latest
     reviewed ones under "read". Only for someone allowed to review them, and a
     staff member's own trainees only — `getSubmissions` scopes it. */
  const challengeNotices = sessionCan(session, "challenges.view")
    ? ((await getSubmissions(session, 100)) ?? []).map((s) => ({
        id: s.id,
        profileId: s.profile_id,
        name: s.trainee_name,
        title: s.challenge_title,
        reference: s.reference,
        status: s.status,
        at: s.submitted_at,
        reviewedAt: s.reviewed_at,
      }))
    : [];

  /* The staff members and the trainees each was given, for the list's "staff
     member" filter. The coach only: a staff member sees their own trainees
     already, and has no business reading who else works here. */
  let staffMembers: { id: string; name: string; traineeIds: string[] }[] = [];
  if (session.isAdmin) {
    try {
      const rows = await prisma.staff_accounts.findMany({
        orderBy: { created_at: "asc" },
        select: {
          account_id: true,
          accounts: { select: { username: true } },
          staff_trainees: { select: { profile_id: true } },
        },
      });
      staffMembers = rows.map((row) => ({
        id: row.account_id,
        name: row.accounts.username,
        traineeIds: row.staff_trainees.map((t) => t.profile_id),
      }));
    } catch (error) {
      console.error("Failed to fetch staff for admin CRM:", error);
    }
  }

  /* A fragment because this page returns the client component bare — there is
     no wrapper here to hang it inside, and adding one would change the layout
     for the sake of a component that renders nothing. */
  return (
    <>
      <LiveRefresh scope="panel" />
      <AdminCRMClient initialProfiles={serializedProfiles} planNames={planNames} challengeNotices={challengeNotices} staffMembers={staffMembers} />
    </>
  );
}
