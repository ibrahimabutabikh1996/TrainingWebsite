import { prisma } from "@/lib/db";
import { ownWorkScope, requireAdminPage, sessionCan, sessionMaySeeTrainee } from "@/lib/authGuard";
import { notFound } from "next/navigation";
import Link from "next/link";
import AppToaster from "@/components/ui/AppToaster";
import AccountManager from "@/components/admin/AccountManager";
import PendingRenewalCard from "@/components/admin/PendingRenewalCard";
import DeleteSubscriberZone from "@/components/admin/DeleteSubscriberZone";
import ProfileTabs from "@/components/admin/ProfileTabs";
import AdminSubscriptionTimeline from "@/components/admin/AdminSubscriptionTimeline";
import { PLAN_COLOUR_SLOT } from "@/lib/formLabels";
import { planNameFrom, resolvePlanDisplayNames } from "@/lib/planNames";
import { planTagStyle } from "@/lib/planCards";
import { getLandingContent } from "@/app/admin/cms/actions";
import "../../crm.css";
import type { JsonRecord } from "@/types";
import { Icon } from "@/components/Icon";
import LiveRefresh from "@/components/LiveRefresh";
import { formatTimestamp } from "@/lib/trainingDates";

export default async function ProfileDetailsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  /* The fullest view of one trainee there is — intake answers, health notes,
     measurements, photos, and the controls that delete them. The proxy covers
     /admin/*, but that is a list of paths and this is the page that would hurt
     most to have off it. It asks for itself. See @/lib/authGuard. */
  const session = await requireAdminPage("subscribers.view");

  const { id } = await params;
  /* The tab the page was left on, kept in the address by ProfileTabs. */
  const { tab } = await searchParams;

  /* The id is a path segment, so it is whatever was typed. The column is uuid,
     and handing Postgres anything else raises P2007 — which on a page is an
     unhandled error and a 500, where the honest answer is that there is no such
     subscriber. */
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    notFound();
  }

  /* A trainee the coach did not give this staff member is answered exactly as
     one that does not exist, so the address reveals nothing either way. */
  if (!sessionMaySeeTrainee(session, id)) {
    notFound();
  }

  const profile = await prisma.profiles.findUnique({
    where: { id }
  });

  if (!profile) {
    notFound();
  }

  /* The training-sheet button prints the trainee's current course, so a staff
     member sees it only when that course is one they made. */
  const courseIsViewers =
    session.isAdmin ||
    (profile.current_course_id !== null &&
      (await prisma.courses.findFirst({
        where: { id: profile.current_course_id, ...ownWorkScope(session) },
        select: { id: true },
      })) !== null);

  /* What the packages are called, from the panel rather than from a fixed copy
     in the code — the same names the card, the form and the sign-up email use. */
  const planNames = resolvePlanDisplayNames(
    (await getLandingContent())?.content_ar as JsonRecord | undefined
  );

  /* `|| {}` — the column is nullable, and `data.phone` below reads straight off
     it. */
  let data = (profile.data as JsonRecord) || {};
  if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch {
      data = {};
    }
  }

  /* Coerced before it is treated as text. The intake blob stores whatever the
     form last wrote, so a phone number may arrive as a number — truthy, and
     without a `.replace`. */
  const phone = data.phone || data.mobile;
  const cleanPhone = phone ? String(phone).replace(/[^0-9]/g, "") : "";

  let existingAccount = null;
  if (profile.user_id) {
    const acc = await prisma.accounts.findUnique({
      where: { id: profile.user_id }
    });
    if (acc) {
      existingAccount = { 
        username: acc.username,
        created_at: acc.created_at ? acc.created_at.toISOString() : null,
        activation_date: data.activation_date || null,
        renewals: data.renewals || [],
        // From columns, not the JSON blob.
        is_suspended: profile.is_suspended,
        subscription_ends_at: profile.subscription_ends_at
          ? profile.subscription_ends_at.toISOString()
          : null
      };
    }
  }

  return (
    <div className="crm-dashboard">
      {/* The trainee's side of the conversation. A weight logged on their phone,
          a workout recorded, a renewal requested — all of it lands in the rows
          this page reads on the server, and this is what tells the page to read
          them again. */}
      <LiveRefresh scope="profile" id={profile.id} />

      {/* This page had none, so every message AccountManager raised — including
          "account created" — was dropped silently. */}
      <AppToaster />
      <div className="crm-main-area">
        
        {/* Header */}
        <div className="sub-head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', borderBottom: '1px solid color-mix(in srgb, var(--border) 60%, transparent)' }}>
          <div className="sub-head-id" style={{ display: 'flex', minWidth: 0 }}>
            <div className="crm-modal-avatar sub-head-avatar" style={{ fontSize: '2rem', flexShrink: 0 }}>
              <Icon name="user_male" style={{ fontSize: 44 }} />
            </div>
            <div style={{ minWidth: 0 }}>
              <h2 className="sub-head-name" style={{ color: 'var(--text)', lineHeight: 1.3, fontWeight: 700 }}>
                {data.fullname || profile.username}
              </h2>
              <div className="sub-head-meta" style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                <p style={{ color: 'var(--text-muted)', margin: 0, fontSize: '0.95rem' }}>
                  تاريخ التسجيل: <strong style={{ color: 'var(--text-secondary)' }}>{formatTimestamp(profile.created_at)}</strong>
                </p>
                {cleanPhone && (
                  <a 
                    href={`https://wa.me/${cleanPhone}`} 
                    target="_blank" 
                    rel="noreferrer"
                    className="crm-btn-whatsapp"
                    title="مراسلة واتساب"
                    style={{ textDecoration: 'none' }}
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 448 512" fill="currentColor">
                      <path d="M380.9 97.1C339 55.1 283.2 32 223.9 32c-122.4 0-222 99.6-222 222 0 39.1 10.2 77.3 29.6 111L0 480l117.7-30.9c32.4 17.7 68.9 27 106.1 27h.1c122.3 0 224.1-99.6 224.1-222 0-59.3-23.1-115-65.1-157.1zM223.9 414.7c-33 0-65.3-8.9-93.6-25.7l-6.7-4-69.5 18.2L72.7 334l-4.4-7c-18.5-29.4-28.2-63.3-28.2-98.2 0-101.7 82.8-184.5 184.6-184.5 49.3 0 95.6 19.2 130.4 54.1 34.8 34.9 56.2 81.2 56.1 130.5 0 101.8-84.9 184.6-186.6 184.6zm101.2-138.2c-5.5-2.8-32.8-16.2-37.9-18-5.1-1.9-8.8-2.8-12.5 2.8-3.7 5.6-14.3 18-17.6 21.8-3.2 3.7-6.5 4.2-12 1.4-32.6-16.3-54-29.1-75.5-66-5.7-9.8 5.7-9.1 16.3-30.3 1.8-3.7.9-6.9-.5-9.7-1.4-2.8-12.5-30.1-17.1-41.2-4.5-10.8-9.1-9.3-12.5-9.5-3.2-.2-6.9-.2-10.6-.2-3.7 0-9.7 1.4-14.8 6.9-5.1 5.6-19.4 19-19.4 46.3 0 27.3 19.9 53.7 22.6 57.4 2.8 3.7 39.1 59.7 94.8 83.8 35.2 15.2 49 16.5 66.6 13.9 10.7-1.6 32.8-13.4 37.4-26.4 4.6-13 4.6-24.1 3.2-26.4-1.3-2.5-5-3.9-10.5-6.6z"/>
                    </svg>
                  </a>
                )}
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {/* The class was built by string surgery on the value — `"plan1".replace("plan", "plan-")`.
                    It produced the right class for exactly the three values it was written for and
                    left "offer1" untouched, naming a class that has no rules. */}
                {data.plan && <span className={`crm-tag ${PLAN_COLOUR_SLOT[String(data.plan)] ? `plan-${PLAN_COLOUR_SLOT[String(data.plan)]}` : ''}`} style={{ padding: '6px 14px', fontSize: '0.85rem', ...(planTagStyle(String(data.plan)) ?? {}) }}>{planNameFrom(planNames, data.plan)}</span>}
              </div>
            </div>
          </div>
          
          <div className="sub-head-acts">
            {data.plan_type !== 'diet' && Array.isArray(data.workouts) && data.workouts.length > 0 && courseIsViewers && (
              <a
                href={`/export-workout?profileId=${profile.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="crm-btn-secondary"
                style={{ textDecoration: 'none' }}
              >
                <Icon name="file_download" style={{ fontSize: '20px' }} />
                <span>تحميل النظام التدريبي PDF</span>
              </a>
            )}

            {data.plan_type !== 'diet' && sessionCan(session, "courses.edit") && (
              <Link
                href={`/admin/builder?traineeId=${profile.id}`}
                className="crm-btn-primary"
                style={{ textDecoration: 'none' }}
              >
                <Icon name="edit_document" style={{ fontSize: '20px' }} />
                <span>تصميم كورس</span>
              </Link>
            )}
            
            {data.plan_type !== 'training' && sessionCan(session, "diet.edit") && (
              <Link
                href={`/admin/diet/plan?traineeId=${profile.id}`}
                className="crm-btn-primary"
                style={{ textDecoration: 'none' }}
              >
                <Icon name="restaurant_menu" style={{ fontSize: '20px' }} />
                <span>تصميم نظام غذائي</span>
              </Link>
            )}
          </div>
        </div>

        {/* The page's settings in groups, one tab each, under the header: the
            subscription (validity, activations, a renewal waiting on a
            decision), the record of months with their courses, diets, answers,
            workouts and weigh-ins, and the account (sign-in details, then
            clearing the record or deleting the subscriber). */}
        <ProfileTabs
          initialTab={typeof tab === "string" ? tab : undefined}
          tabs={[
            {
              id: "subscription",
              label: "الاشتراك",
              icon: "event_available",
              content: (
                <>
                  {/* First, because it is the one thing on this page that is
                      waiting on a decision. It renders nothing at all when no
                      request is open. */}
                  <PendingRenewalCard
                    profileId={profile.id}
                    data={data}
                    planNames={planNames}
                    canDecide={sessionCan(session, "subscribers.renew")}
                  />
                  <AccountManager
                    view="subscription"
                    profileId={profile.id}
                    existingAccount={existingAccount}
                    canManageAccount={sessionCan(session, "subscribers.accounts")}
                    canSuspend={sessionCan(session, "subscribers.suspend")}
                  />
                </>
              ),
            },
            /* The month in progress: its course and diet, then what the
               trainee has done in it. The same loader serves all three of these
               tabs and reads the database once — see AdminSubscriptionTimeline. */
            {
              id: "programs",
              label: "البرامج",
              icon: "fitness_center",
              content: (
                <AdminSubscriptionTimeline
                  view="programs"
                  profileId={profile.id}
                  planNames={planNames}
                  canEdit={sessionCan(session, "subscribers.edit")}
                  madeBy={session.isAdmin ? undefined : session.userId}
                />
              ),
            },
            {
              id: "progress",
              label: "المتابعة",
              icon: "monitoring",
              content: (
                <AdminSubscriptionTimeline
                  view="progress"
                  profileId={profile.id}
                  planNames={planNames}
                  canEdit={sessionCan(session, "subscribers.edit")}
                  madeBy={session.isAdmin ? undefined : session.userId}
                />
              ),
            },
            {
              id: "history",
              label: "السجل",
              icon: "history",
              content: (
                /* The months already over, each read on its own: its course,
                   diet, answers, weights and weigh-ins narrowed to its dates. */
                <AdminSubscriptionTimeline
                  view="history"
                  profileId={profile.id}
                  planNames={planNames}
                  canEdit={sessionCan(session, "subscribers.edit")}
                  madeBy={session.isAdmin ? undefined : session.userId}
                />
              ),
            },
            {
              id: "account",
              label: "الحساب",
              icon: "account_box",
              content: (
                <>
                  <AccountManager
                    view="login"
                    profileId={profile.id}
                    existingAccount={existingAccount}
                    canManageAccount={sessionCan(session, "subscribers.accounts")}
                    canSuspend={sessionCan(session, "subscribers.suspend")}
                  />
                  {/* The history line answers to editing, the subscriber line to
                      deleting — it shows when either is held. */}
                  {(sessionCan(session, "subscribers.delete") || sessionCan(session, "subscribers.edit")) && (
                    <DeleteSubscriberZone
                      profileId={profile.id}
                      canDeleteSubscriber={sessionCan(session, "subscribers.delete")}
                      canEditHistory={sessionCan(session, "subscribers.edit")}
                      historyDeleted={
                        (Array.isArray(data.deleted_months) && data.deleted_months.length > 0) ||
                        Boolean(data.delete_all_history)
                      }
                    />
                  )}
                </>
              ),
            },
          ]}
        />
      </div>
    </div>
  );
}
