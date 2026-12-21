import Link from "next/link";
import {
  AlertTriangle, CalendarClock, ChevronLeft, Dumbbell, Hourglass, Package, RefreshCw,
  ShoppingBag, Store, TrendingUp, UserPlus, Users, UserX,
} from "lucide-react";
import { prisma } from "@/lib/db";
import { requireAdminPage } from "@/lib/authGuard";
import { isMissingTable } from "@/lib/store/catalog";
import { formatIQD } from "@/lib/store/types";
import { SUBSCRIPTION_DAYS, daysRemaining, isSubscriptionExpired } from "@/lib/subscription";
import { DAY_MS, formatShortDate, toISODate } from "@/lib/trainingDates";
import type { JsonRecord } from "@/types";
import { getLandingContent } from "../cms/actions";
import { planNameFrom, planOptions, resolvePlanDisplayNames } from "@/lib/planNames";
import "./overview.css";

export const dynamic = "force-dynamic";

/* The coach's front page: where things stand today and what needs doing.
 *
 * The coach's alone — no permission is passed to the guard, the same rule as
 * Analytics, since it reads every trainee and the store's takings. Every figure
 * is counted the way the Analytics screen counts it (active = activated, not
 * suspended, not expired; idle = a course to follow and nothing recorded for
 * IDLE_DAYS), so the two screens never disagree. */

const IDLE_DAYS = 14;
/* "بدون حساب" lists only who signed up this recently: the whole count is
   everyone who ever filled the form, and the old ones drown the new. */
const NEW_DAYS = 30;

/* A card's tone, as the system's tone class on its icon tile. Primary needs
   none; muted has none, and its tile is left unlit. */
const TILE_TONE: Record<string, string> = {
  primary: "",
  success: "tone-success",
  warning: "tone-warning",
  danger: "tone-danger",
  muted: "",
};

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

/* `tone` colours the note when it tells a state: "bad" is red, "warn" amber. */
type Person = { id: string; name: string; note: string; sort?: number; tone?: "bad" | "warn" };

interface StoreSnapshot {
  newOrders: number;
  monthSales: number;
  lowStock: number;
}

async function storeSnapshot(monthStart: Date): Promise<StoreSnapshot | null> {
  try {
    const [newOrders, sales, products] = await Promise.all([
      prisma.store_orders.count({ where: { seen_at: null } }),
      prisma.store_orders.aggregate({
        _sum: { total: true },
        where: { status: { not: "cancelled" }, created_at: { gte: monthStart } },
      }),
      prisma.store_products.findMany({ where: { stock: { not: null } }, select: { stock: true, low_stock_threshold: true } }),
    ]);
    return {
      newOrders,
      monthSales: sales._sum.total ?? 0,
      lowStock: products.filter((p) => (p.stock ?? 0) <= p.low_stock_threshold).length,
    };
  } catch (error) {
    if (!isMissingTable(error)) console.error("[overview] Failed to read the store:", error);
    return null;
  }
}

export default async function AdminOverviewPage() {
  await requireAdminPage();

  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const daysAgo = (n: number) => new Date(today.getTime() - n * DAY_MS);
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));

  let failed = false;
  const counts = { active: 0, expiringSoon: 0, renewalPending: 0, joinedThisMonth: 0, total: 0 };
  const renewals: Person[] = [];
  const expiring: Person[] = [];
  const unprepared: Person[] = [];
  const idle: Person[] = [];
  const withoutAccount: Person[] = [];
  /* Subscribers per package, keyed by the stored plan value, with how many of
     them are active by the same rule as the headline figure. */
  const plans = new Map<string, { total: number; active: number }>();
  const week = Array.from({ length: 7 }, (_, i) => {
    const iso = toISODate(daysAgo(6 - i));
    return { iso, label: formatShortDate(iso), count: 0 };
  });
  let weekTotal = 0;
  let weekTrainees = 0;

  const store = await storeSnapshot(monthStart);
  /* The packages as the coach named them — the same names the subscriber list shows. */
  const planNames = resolvePlanDisplayNames(
    (await getLandingContent())?.content_ar as JsonRecord | undefined
  );

  try {
    const [profiles, lastWorkouts, dietTrainees, sessions] = await Promise.all([
      /* Five keys of the intake blob, picked in Postgres — the whole record is
         every measurement and each renewal's copy of it. */
      prisma.$queryRaw<
        Array<{
          id: string;
          username: string;
          created_at: Date;
          is_suspended: boolean;
          subscription_ends_at: Date | null;
          current_course_id: string | null;
          has_account: boolean;
          data: unknown;
        }>
      >`
        SELECT
          p.id,
          COALESCE(a.username, p.username) AS username,
          p.created_at,
          p.is_suspended,
          p.subscription_ends_at,
          p.current_course_id,
          p.user_id IS NOT NULL AS has_account,
          CASE
            WHEN jsonb_typeof(p.data) = 'object' THEN jsonb_build_object(
              'fullname', p.data -> 'fullname',
              'plan', p.data -> 'plan',
              'plan_type', p.data -> 'plan_type',
              'renewal_pending', p.data -> 'renewal_pending',
              'activation_date', p.data -> 'activation_date'
            )
            ELSE p.data
          END AS data
        FROM public.profiles p
        LEFT JOIN public.accounts a ON a.id = p.user_id
      `,
      prisma.$queryRaw<Array<{ profile_id: string; last_on: Date }>>`
        SELECT c.profile_id, MAX(s.performed_on) AS last_on
        FROM public.training_sessions s
        JOIN public.training_cycles c ON c.id = s.cycle_id
        WHERE s.performed_on IS NOT NULL
        GROUP BY c.profile_id
      `,
      prisma.diet_plans.findMany({ where: { profile_id: { not: null } }, select: { profile_id: true } }),
      prisma.training_sessions.findMany({
        where: { performed_on: { gte: daysAgo(6) } },
        select: { performed_on: true, training_cycles: { select: { profile_id: true } } },
      }),
    ]);

    const withDiet = new Set(dietTrainees.map((d) => d.profile_id as string));
    const lastOf = new Map(lastWorkouts.map((r) => [r.profile_id, r.last_on]));
    counts.total = profiles.length;

    for (const p of profiles) {
      const blob = readBlob(p.data);
      const name = (typeof blob.fullname === "string" && blob.fullname.trim()) || p.username;
      if (p.created_at >= monthStart) counts.joinedThisMonth += 1;
      if (!p.has_account && p.created_at >= daysAgo(NEW_DAYS - 1)) {
        withoutAccount.push({ id: p.id, name, sort: -p.created_at.getTime(), note: `سجّل ${formatShortDate(toISODate(p.created_at))}` });
      }
      const planKey = typeof blob.plan === "string" || typeof blob.plan === "number" ? String(blob.plan) : "";
      const plan = plans.get(planKey) ?? { total: 0, active: 0 };
      plan.total += 1;
      plans.set(planKey, plan);
      if (blob.renewal_pending === true) {
        counts.renewalPending += 1;
        renewals.push({ id: p.id, name, note: "بانتظار الموافقة" });
      }
      /* Most trainees have no stored end date. The account card the coach
         opens (AccountManager) and the trainee's own dashboard read that as
         thirty days from activation, or from sign-up when there is no
         activation date; read it the same way here, or this page calls them
         all inactive while their cards say active. */
      const endsAt =
        p.subscription_ends_at ??
        new Date(new Date(typeof blob.activation_date === "string" ? blob.activation_date : p.created_at).getTime() + SUBSCRIPTION_DAYS * DAY_MS);
      if (p.is_suspended || Number.isNaN(endsAt.getTime()) || isSubscriptionExpired(endsAt, now)) continue;

      counts.active += 1;
      plan.active += 1;
      const left = daysRemaining(endsAt, now);
      if (left !== null && left <= 7) {
        counts.expiringSoon += 1;
        expiring.push({ id: p.id, name, sort: left, tone: left <= 1 ? "bad" : "warn", note: left <= 0 ? "ينتهي اليوم" : left === 1 ? "باقي يوم واحد" : `باقي ${left} أيام` });
      }

      const planType = String(blob.plan_type ?? "both");
      const missing = [
        planType !== "diet" && !p.current_course_id ? "كورس" : null,
        planType !== "training" && !withDiet.has(p.id) ? "نظام غذائي" : null,
      ].filter(Boolean);
      if (missing.length) unprepared.push({ id: p.id, name, note: missing.length === 2 ? "بدون كورس ونظام" : `بدون ${missing[0]}` });

      if (p.current_course_id) {
        const last = lastOf.get(p.id) ?? null;
        const since = last ?? new Date(endsAt.getTime() - SUBSCRIPTION_DAYS * DAY_MS);
        const days = Math.floor((today.getTime() - since.getTime()) / DAY_MS);
        if (days >= IDLE_DAYS) idle.push({ id: p.id, name, sort: -days, note: last ? `قبل ${days} يوم` : "ولا تمرين" });
      }
    }

    expiring.sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
    idle.sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
    withoutAccount.sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
    const byDay = new Map(week.map((d, i) => [d.iso, i]));
    const trainees = new Set<string>();
    for (const s of sessions) {
      if (!s.performed_on) continue;
      const i = byDay.get(toISODate(s.performed_on));
      if (i === undefined) continue;
      week[i].count += 1;
      weekTotal += 1;
      trainees.add(s.training_cycles.profile_id);
    }
    weekTrainees = trainees.size;
  } catch (error) {
    failed = true;
    console.error("[overview] Failed to build the overview:", error);
  }

  const peak = Math.max(1, ...week.map((d) => d.count));
  /* `planOptions` marks an offer that shares its plan's name, as the subscriber filter does. */
  const planLabels = new Map(planOptions(planNames).map((o) => [o.value, o.label]));
  const planRows = [...plans.entries()]
    .map(([key, n]) => ({ key, name: planLabels.get(key) ?? planNameFrom(planNames, key, "غير محدد"), ...n }))
    .sort((a, b) => b.total - a.total);
  const planPeak = Math.max(1, ...planRows.map((r) => r.total));
  const hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: false, timeZone: "Asia/Baghdad" }).format(now));
  const greeting = hour < 12 ? "صباح الخير" : "مساء الخير";
  const dateLine = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Baghdad" }).format(now);

  const stats = [
    { label: "مشترك فعّال", value: counts.active, icon: Users, tone: "primary", href: "/admin" },
    { label: "ينتهي خلال 7 أيام", value: counts.expiringSoon, icon: Hourglass, tone: "warning", href: "#expiring" },
    { label: "طلبات تجديد", value: counts.renewalPending, icon: RefreshCw, tone: "danger", href: "#renewals" },
    { label: "جديد هذا الشهر", value: counts.joinedThisMonth, icon: UserPlus, tone: "success", href: "/admin" },
  ].map((s) => (s.value === 0 ? { ...s, tone: "muted" } : s));

  /* In the order they want deciding. `tag` is how a list is named beside a
     name that also stands in another one, so a name met twice says so. */
  const attention = [
    { key: "renewals", tag: "طلب تجديد", title: "طلبات التجديد", icon: RefreshCw, tone: "danger", people: renewals, empty: "لا توجد طلبات معلّقة" },
    { key: "expiring", tag: "ينتهي قريباً", title: "اشتراكات تنتهي قريباً", icon: CalendarClock, tone: "warning", people: expiring, empty: "لا شيء ينتهي هذا الأسبوع" },
    { key: "unprepared", tag: "بدون برنامج", title: "بانتظار التجهيز", icon: AlertTriangle, tone: "primary", people: unprepared, empty: "كل المشتركين لديهم برامجهم" },
    { key: "no-account", tag: "بدون حساب", title: `بدون حساب (آخر ${NEW_DAYS} يوم)`, icon: UserX, tone: "warning", people: withoutAccount, empty: "كل المسجّلين حديثاً لديهم حسابات" },
    { key: "idle", tag: "متوقف", title: `متوقفون عن التمرين (${IDLE_DAYS}+ يوم)`, icon: Dumbbell, tone: "muted", people: idle, empty: "الجميع يتمرّن 💪" },
  ];
  const listsOf = new Map<string, string[]>();
  for (const group of attention) {
    for (const p of group.people) listsOf.set(p.id, [...(listsOf.get(p.id) ?? []), group.key]);
  }
  const tagOf = new Map(attention.map((g) => [g.key, g.tag]));

  return (
    <div className="ov-page" dir="rtl">
      <header className="ov-head">
        <div>
          <p className="ov-date">{dateLine}</p>
          <h1>{greeting} كابتن 👋</h1>
          <p className="ov-sub">
            {failed ? "تعذّر تحميل بعض الأرقام — حاول تحديث الصفحة." : `${counts.total} مشترك مسجّل، ${counts.active} منهم فعّال الآن.`}
          </p>
        </div>
      </header>

      <div className="ov-stats">
        {stats.map((s) => (
          <Link key={s.label} href={s.href} className={`admin-card ov-stat ov-tone--${s.tone}`}>
            <span className={`ov-stat-icon ui-icon-tile ${s.tone === "muted" ? "" : "ui-icon-tile--lit"} ${TILE_TONE[s.tone]}`}><s.icon aria-hidden="true" /></span>
            <strong className="ov-stat-value">{s.value}</strong>
            <span className="ov-stat-label">{s.label}</span>
          </Link>
        ))}
      </div>

      <section className="ov-section" aria-labelledby="ov-attention">
        <h2 id="ov-attention" className="ov-title">يحتاج انتباهك</h2>
        <div className="ov-cards">
          {attention.map((group) => (
            <article key={group.key} id={group.key} className={`admin-card ov-card ov-tone--${group.tone}`}>
              <header className="ov-sec-head">
                <span className={`ui-icon-tile ${TILE_TONE[group.tone]}`}><group.icon aria-hidden="true" /></span>
                <h3 className="ov-sec-title">{group.title}</h3>
                {group.people.length > 0 && <span className="ui-badge">{group.people.length}</span>}
              </header>
              {group.people.length === 0 ? (
                <p className="ov-note">{group.empty}</p>
              ) : (
                <ul className="ov-people">
                    {group.people.map((p) => {
                      const also = (listsOf.get(p.id) ?? []).filter((k) => k !== group.key);
                      return (
                        <li key={p.id}>
                          <Link href={`/admin/profile/${p.id}`}>
                            <span className="ov-avatar" aria-hidden="true">{p.name.trim().charAt(0)}</span>
                            <span className="ov-person">
                              <strong>{p.name}</strong>
                              {also.length > 0 && (
                                <span className="ov-also">
                                  {also.map((k) => <span key={k} className="ui-badge">{tagOf.get(k)}</span>)}
                                </span>
                              )}
                            </span>
                            <span className={`ov-val${p.tone ? ` is-${p.tone}` : ""}`}><bdi>{p.note}</bdi></span>
                            <ChevronLeft aria-hidden="true" className="ov-chev" />
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
              )}
            </article>
          ))}
        </div>
      </section>

      <section className="ov-section" aria-labelledby="ov-figures">
        <h2 id="ov-figures" className="ov-title">الأرقام</h2>
        <div className="ov-cards">
          <section className="admin-card ov-card">
            <header className="ov-sec-head">
              <span className="ui-icon-tile"><Package aria-hidden="true" /></span>
              <h3 className="ov-sec-title">الباقات</h3>
            </header>
            {planRows.length === 0 ? (
              <p className="ov-note">لا يوجد مشتركون بعد</p>
            ) : (
              <ul className="ov-rows" aria-label="عدد المشتركين في كل باقة">
                {planRows.map((r) => (
                  <li key={r.key || "none"} className="ov-row ov-row--bar">
                    <span className="ov-row-label">{r.name}</span>
                    <span className="ov-row-val">{r.total} مشترك · {r.active} فعّال</span>
                    <div className="ui-progress" role="presentation">
                      <span className="ui-progress-fill" style={{ width: `${(r.total / planPeak) * 100}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <div className="ov-btns">
              <Link href="/admin" className="ui-btn ui-btn--secondary">
                <Users aria-hidden="true" />
                <span>المشتركين</span>
              </Link>
            </div>
          </section>

          <section className="admin-card ov-card">
            <header className="ov-sec-head">
              <span className="ui-icon-tile"><Dumbbell aria-hidden="true" /></span>
              <h3 className="ov-sec-title">التمارين هذا الأسبوع</h3>
              {weekTotal > 0 && <span className="ui-badge">{weekTotal} تمرين</span>}
            </header>
            {weekTotal === 0 ? (
              <p className="ov-note">ما في تمارين مسجّلة هالأسبوع.</p>
            ) : (
              <>
                <ul className="ov-rows">
                  <li className="ov-row">
                    <span className="ov-row-label">مشتركون تمرّنوا</span>
                    <span className="ov-row-val">{weekTrainees}</span>
                  </li>
                </ul>
                <ol className="ov-chart" aria-label="عدد التمارين لكل يوم">
                  {week.map((d) => (
                    <li key={d.iso} title={`${d.label}: ${d.count}`}>
                      <span className="ov-bar-value">{d.count || ""}</span>
                      <span className="ov-bar" style={{ height: `${Math.max(4, (d.count / peak) * 100)}%` }} />
                      <span className="ov-bar-label">{d.label}</span>
                    </li>
                  ))}
                </ol>
              </>
            )}
            <div className="ov-btns">
              <Link href="/admin/analytics" className="ui-btn ui-btn--secondary">
                <TrendingUp aria-hidden="true" />
                <span>التحليلات</span>
              </Link>
            </div>
          </section>

          <section className="admin-card ov-card">
            <header className="ov-sec-head">
              <span className="ui-icon-tile tone-success"><ShoppingBag aria-hidden="true" /></span>
              <h3 className="ov-sec-title">المتجر</h3>
            </header>
            {store ? (
              <ul className="ov-rows">
                <li className="ov-row">
                  <span className="ov-row-label">طلبات جديدة</span>
                  <span className="ov-row-val">{store.newOrders}</span>
                </li>
                <li className="ov-row">
                  <span className="ov-row-label">مبيعات الشهر</span>
                  <span className="ov-row-val">{formatIQD(store.monthSales)}</span>
                </li>
                <li className="ov-row">
                  <span className="ov-row-label">منتجات قاربت على النفاد</span>
                  <span className={`ov-row-val${store.lowStock > 0 ? " is-warn" : ""}`}>{store.lowStock}</span>
                </li>
              </ul>
            ) : (
              <p className="ov-note">يبدأ عرض الطلبات والمبيعات بعد تشغيل ملفات قاعدة بيانات المتجر.</p>
            )}
            <div className="ov-btns">
              <Link href="/admin/store" className="ui-btn ui-btn--secondary">
                <ShoppingBag aria-hidden="true" />
                <span>لوحة المتجر</span>
              </Link>
              <Link href="/store" target="_blank" prefetch={false} className="ui-btn ui-btn--secondary">
                <Store aria-hidden="true" />
                <span>فتح المتجر</span>
              </Link>
            </div>
          </section>
        </div>
      </section>
    </div>
  );
}
