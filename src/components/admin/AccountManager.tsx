"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-hot-toast";
import { isSubscriptionExpired, daysRemaining } from "@/lib/subscription";
import { Icon } from "@/components/Icon";
import { formatTimestamp } from "@/lib/trainingDates";
import { confirmDialog } from "@/lib/confirmDialog";

interface AccountManagerProps {
  profileId: string;
  existingAccount: {
    username: string;
    created_at?: string | null;
    activation_date?: string | null;
    subscription_ends_at?: string | null;
    renewals?: { date: string, label: string }[];
    is_suspended?: boolean;
  } | null;
  /** Creating the account and changing its username or password. False hides
   *  those buttons for a staff member not granted them. */
  canManageAccount?: boolean;
  /** Suspending and reactivating. False hides that button. */
  canSuspend?: boolean;
  /** Which card to draw: the sign-in details and their controls («الحساب»
   *  tab), or the subscription's validity and activations («الاشتراك» tab). */
  view: "login" | "subscription";
}

export default function AccountManager({
  profileId,
  existingAccount: initialAccount,
  canManageAccount = true,
  canSuspend = true,
  view,
}: AccountManagerProps) {
  const router = useRouter();
  const [account, setAccount] = useState(initialAccount);
  const [isCreating, setIsCreating] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const renewals = initialAccount?.renewals ?? [];

  /* Held in state so the toggle can flip it straight away rather than waiting
     for the server round trip, but it still has to follow the prop when the
     page revalidates. React's recipe for state that follows a prop: remember
     the prop this was derived from, and adjust during the render that brings a
     new one. It used to be an effect, which showed the stale badge for a render
     first. */
  const suspendedProp = initialAccount?.is_suspended ?? false;
  const [isSuspended, setIsSuspended] = useState(suspendedProp);
  const [syncedWith, setSyncedWith] = useState(suspendedProp);

  if (suspendedProp !== syncedWith) {
    setSyncedWith(suspendedProp);
    setIsSuspended(suspendedProp);
  }

  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [isPasswordLoading, setIsPasswordLoading] = useState(false);
  const [isSuspendLoading, setIsSuspendLoading] = useState(false);

  const [isChangingUsername, setIsChangingUsername] = useState(false);
  const [nextUsername, setNextUsername] = useState("");
  const [isUsernameLoading, setIsUsernameLoading] = useState(false);

  const handleToggleSuspend = async () => {
    if (!(await confirmDialog(isSuspended ? "هل أنت متأكد من تفعيل الحساب؟" : "هل أنت متأكد من تعطيل الحساب؟"))) return;
    setIsSuspendLoading(true);
    try {
      const res = await fetch("/api/admin/suspend-account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profileId, isSuspended: !isSuspended }),
      });
      const data = await res.json();
      if (res.ok) {
        setIsSuspended(data.is_suspended);
        toast.success(data.is_suspended ? "تم تعطيل الحساب" : "تم تفعيل الحساب");
        /* The subscription card on the other tab is a second instance of this
           component and shows the same state in its badge; reading the page
           again hands it the new value. */
        router.refresh();
      } else {
        toast.error(data.error || "حدث خطأ");
      }
    } catch {
      toast.error("حدث خطأ في الاتصال بالخادم");
    } finally {
      setIsSuspendLoading(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPassword || newPassword.length < 8) {
      toast.error("كلمة المرور يجب أن تكون 8 أحرف على الأقل");
      return;
    }
    setIsPasswordLoading(true);
    try {
      const res = await fetch("/api/admin/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profileId, newPassword }),
      });
      const data = await res.json();
      if (res.ok) {
        toast.success("تم تغيير كلمة المرور بنجاح");
        setIsChangingPassword(false);
        setNewPassword("");
      } else {
        toast.error(data.error || "حدث خطأ");
      }
    } catch {
      toast.error("حدث خطأ في الاتصال بالخادم");
    } finally {
      setIsPasswordLoading(false);
    }
  };

  const handleChangeUsername = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nextUsername) {
      toast.error("يرجى إدخال اسم المستخدم الجديد");
      return;
    }
    /* Said plainly before it happens, because it is the part the coach cannot
       see: the server disowns the trainee's token, so they are signed out
       wherever they are and have to come back with the new name. */
    if (!(await confirmDialog("سيتم تسجيل خروج المشترك من جميع أجهزته وسيحتاج للدخول بالاسم الجديد. هل أنت متأكد؟"))) return;
    setIsUsernameLoading(true);
    try {
      const res = await fetch("/api/admin/change-username", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profileId, newUsername: nextUsername }),
      });
      const data = await res.json();
      if (res.ok) {
        /* The stored name comes back from the server rather than being assumed
           from the field: it is trimmed and lowercased there, and the card has
           to show what was actually written. */
        setAccount((prev) => (prev ? { ...prev, username: data.username } : prev));
        toast.success("تم تغيير اسم المستخدم بنجاح");
        setIsChangingUsername(false);
        setNextUsername("");
      } else {
        toast.error(data.error || "حدث خطأ");
      }
    } catch {
      toast.error("حدث خطأ في الاتصال بالخادم");
    } finally {
      setIsUsernameLoading(false);
    }
  };
  
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username || !password) {
      toast.error("يرجى إدخال اسم المستخدم وكلمة المرور");
      return;
    }
    if (password.length < 8) {
      toast.error("يجب أن تتكون كلمة المرور من 8 أحرف على الأقل");
      return;
    }

    setIsLoading(true);
    try {
      const res = await fetch("/api/admin/create-account", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          profileId,
          username,
          password,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        toast.error(data.error || "حدث خطأ أثناء إنشاء الحساب");
        return;
      }

      toast.success("تم إنشاء الحساب بنجاح!");
      setAccount({ username: data.username });
      setIsSuspended(true);
      setIsCreating(false);
      router.refresh();
    } catch {
      toast.error("حدث خطأ في الاتصال بالخادم");
    } finally {
      setIsLoading(false);
    }
  };


  if (account) {
    const baseDate = account.activation_date || account.created_at || new Date().toISOString();
    const effectiveEndsAt = account.subscription_ends_at || new Date(new Date(baseDate).getTime() + 30 * 86400000).toISOString();
    const isExpired = isSubscriptionExpired(effectiveEndsAt);
    const remaining = daysRemaining(effectiveEndsAt);

    /* One word for the state, said the same way in the badge and in its line. */
    const statusTone = isSuspended ? "tone-warning" : isExpired ? "tone-danger" : "tone-success";
    const statusText = isSuspended ? "موقوف" : isExpired ? "منتهي" : "فعّال";
    const statusClass = isSuspended ? "is-warn" : isExpired ? "is-bad" : "is-good";

    const activationDateFormatted = account.activation_date
      ? formatTimestamp(account.activation_date)
      : account.created_at
      ? formatTimestamp(account.created_at)
      : "--";

    /* The page draws this card twice, once per tab: the sign-in details with
       their controls under «الحساب», the subscription's validity and
       activations under «الاشتراك». Both are drawn with the page's levels — see
       "One way to draw each level" in crm.css. */
    if (view === "login") {
      return (
        <section className="crm-modal-section ui-card sub-card" style={{ display: "flex", flexDirection: "column" }}>
          <div className="sub-sec-head">
            <span className="ui-icon-tile"><Icon name="person" /></span>
            <h3 className="sub-sec-title">بيانات الدخول</h3>
            <span className={`ui-badge ${isSuspended ? "tone-warning" : "tone-success"}`}>
              {isSuspended ? "الدخول موقوف" : "الدخول مسموح"}
            </span>
          </div>

          <div className="sub-part">
            <ul className="sub-rows">
              <li className="sub-row">
                <span className="sub-row-label">اسم المستخدم</span>
                <span className="sub-row-val" dir="ltr">{account.username}</span>
              </li>
            </ul>

            <div className="sub-btns">
              {canManageAccount && (
                <button
                  type="button"
                  onClick={() => setIsChangingPassword(!isChangingPassword)}
                  className={`ui-btn ${isChangingPassword ? "ui-btn--primary" : "ui-btn--secondary"}`}
                >
                  <Icon name="lock" />
                  <span>تغيير كلمة المرور</span>
                </button>
              )}
              {canManageAccount && (
                <button
                  type="button"
                  onClick={() => setIsChangingUsername(!isChangingUsername)}
                  className={`ui-btn ${isChangingUsername ? "ui-btn--primary" : "ui-btn--secondary"}`}
                >
                  <Icon name="badge" />
                  <span>تغيير اسم المستخدم</span>
                </button>
              )}
              {canSuspend && (
                <button
                  type="button"
                  onClick={handleToggleSuspend}
                  disabled={isSuspendLoading}
                  className={`ui-btn ui-btn--secondary ${isSuspended ? "ui-btn--success" : "ui-btn--danger"}`}
                  style={{ color: isSuspended ? "var(--success-text)" : "var(--error-text)" }}
                >
                  <Icon name={isSuspended ? "check_circle" : "block"} />
                  <span>{isSuspendLoading ? "جاري الحفظ..." : isSuspended ? "تفعيل الحساب" : "تعطيل الحساب"}</span>
                </button>
              )}
            </div>
          </div>

          {isChangingPassword && (
            <form onSubmit={handleChangePassword} className="sub-part">
              <h4 className="sub-part-head">
                <Icon name="lock" />
                <span className="sub-part-title">كلمة المرور الجديدة</span>
              </h4>
              <input
                type="text"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="8 أحرف على الأقل"
                aria-label={`كلمة المرور الجديدة للمشترك ${account.username}`}
                className="ui-field-control"
                required
                minLength={8}
              />
              <div className="sub-btns">
                <button type="submit" disabled={isPasswordLoading} className="ui-btn ui-btn--primary">
                  {isPasswordLoading ? "جاري الحفظ..." : "حفظ كلمة المرور"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsChangingPassword(false);
                    setNewPassword("");
                  }}
                  className="ui-btn ui-btn--secondary"
                >
                  إلغاء
                </button>
              </div>
            </form>
          )}

          {isChangingUsername && (
            <form onSubmit={handleChangeUsername} className="sub-part">
              <h4 className="sub-part-head">
                <Icon name="badge" />
                <span className="sub-part-title">اسم المستخدم الجديد</span>
              </h4>
              <input
                type="text"
                value={nextUsername}
                /* Lowercased as it is typed, not only on the server: the coach
                   has to see the name that will actually be stored, or they
                   dictate one casing over the phone and the account carries
                   another. */
                onChange={(e) => setNextUsername(e.target.value.trim().toLowerCase())}
                placeholder="حروف إنجليزية أو أرقام أو . _ - (3 إلى 32 خانة)"
                aria-label={`اسم المستخدم الجديد للمشترك ${account.username}`}
                className="ui-field-control"
                required
                minLength={3}
                maxLength={32}
              />
              <p className="sub-part-desc">سيتم تسجيل خروج المشترك فوراً، وعليه الدخول بالاسم الجديد.</p>
              <div className="sub-btns">
                <button type="submit" disabled={isUsernameLoading} className="ui-btn ui-btn--primary">
                  {isUsernameLoading ? "جاري الحفظ..." : "حفظ اسم المستخدم"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsChangingUsername(false);
                    setNextUsername("");
                  }}
                  className="ui-btn ui-btn--secondary"
                >
                  إلغاء
                </button>
              </div>
            </form>
          )}
        </section>
      );
    }

    return (
      <section className="crm-modal-section ui-card sub-card" style={{ display: "flex", flexDirection: "column" }}>
        <div className="sub-sec-head">
          <span className="ui-icon-tile"><Icon name="event_available" /></span>
          <h3 className="sub-sec-title">الاشتراك</h3>
          <span className={`ui-badge ${statusTone}`}>{statusText}</span>
        </div>

        <div className="sub-part">
          <h4 className="sub-part-head">
            <Icon name="schedule" />
            <span className="sub-part-title">الصلاحية</span>
          </h4>
          <ul className="sub-rows">
            <li className="sub-row">
              <span className="sub-row-label">{isExpired ? "انتهى في" : "ينتهي في"}</span>
              <span className={`sub-row-val ${statusClass}`}>{formatTimestamp(effectiveEndsAt)}</span>
            </li>
            {!isExpired && remaining !== null && (
              <li className="sub-row">
                <span className="sub-row-label">الأيام المتبقية</span>
                <span className="sub-row-val">{remaining} يوماً</span>
              </li>
            )}
          </ul>
        </div>

        <div className="sub-part">
          <h4 className="sub-part-head">
            <Icon name="calendar_month" />
            <span className="sub-part-title">سجل التفعيلات</span>
            <span className="ui-badge">{1 + renewals.length} تفعيل</span>
          </h4>
          <ul className="sub-rows">
            <li className="sub-row">
              <span className="sub-row-label">الشهر الأول (التفعيل)</span>
              <span className="sub-row-val">{activationDateFormatted}</span>
            </li>
            {renewals.map((r, idx) => (
              <li key={idx} className="sub-row">
                <span className="sub-row-label">{r.label}</span>
                <span className="sub-row-val">{formatTimestamp(r.date)}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>
    );
  }

  /* No account yet: it is created from the «الحساب» tab, so this one says so. */
  if (view === "subscription") {
    return (
      <section className="crm-modal-section ui-card sub-card" style={{ display: "flex", flexDirection: "column" }}>
        <div className="sub-sec-head">
          <span className="ui-icon-tile"><Icon name="event_available" /></span>
          <h3 className="sub-sec-title">الاشتراك</h3>
        </div>
        <p className="sub-note">لا يوجد حساب دخول لهذا المشترك بعد. أنشئه من تبويب «الحساب».</p>
      </section>
    );
  }

  return (
    <section className="crm-modal-section ui-card sub-card" style={{ display: "flex", flexDirection: "column" }}>
      <div className="sub-sec-head">
        <span className="ui-icon-tile"><Icon name="person_add" /></span>
        <h3 className="sub-sec-title">بيانات الدخول</h3>
        <span className="ui-badge tone-warning">لا يوجد حساب</span>
      </div>

      {!isCreating ? (
        <div className="sub-part">
          <p className="sub-part-desc">لم يتم إنشاء حساب دخول لهذا المشترك بعد.</p>
          {canManageAccount && (
            <div className="sub-btns">
              <button type="button" onClick={() => setIsCreating(true)} className="ui-btn ui-btn--primary">
                <Icon name="person_add" />
                <span>إنشاء حساب</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        <form onSubmit={handleCreateAccount} className="sub-part">
          <h4 className="sub-part-head">
            <Icon name="person_add" />
            <span className="sub-part-title">حساب جديد</span>
          </h4>
          <input
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="اسم المستخدم، مثال: ahmed123"
            aria-label="اسم المستخدم"
            className="ui-field-control"
            required
          />
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="كلمة المرور (8 أحرف على الأقل)"
            aria-label="كلمة المرور"
            className="ui-field-control"
            required
            minLength={8}
          />
          <div className="sub-btns">
            <button type="submit" className="ui-btn ui-btn--primary" disabled={isLoading}>
              {isLoading ? "جاري الإنشاء..." : "حفظ الحساب"}
            </button>
            <button type="button" onClick={() => setIsCreating(false)} className="ui-btn ui-btn--secondary" disabled={isLoading}>
              إلغاء
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
