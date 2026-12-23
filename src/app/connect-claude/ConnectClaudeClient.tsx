"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { notifySessionChanged } from "@/lib/clientSession";
import { approveConnection, revokeConnection } from "./actions";

const OFFLINE = "حدث خطأ في الاتصال بالخادم";

function ErrorLine({ message }: { message: string | null }) {
  return message ? (
    <div className="ui-alert ui-alert--danger" role="alert">
      {message}
    </div>
  ) : null;
}

/** Signs in without leaving the page, so Claude's request is still there after. */
export function SignIn() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password, remember: false }),
      });
      const data = await res.json();
      if (!res.ok) return setError(data.error || OFFLINE);
      notifySessionChanged();
      if (!data.isAdmin && !data.isStaff) return setError("هذا الحساب ليس حساب أدمن أو مشرف");
      router.refresh();
    } catch {
      setError(OFFLINE);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="cc-stack">
      <p className="cc-text">سجّل الدخول بحساب الأدمن أو المشرف للمتابعة.</p>
      <ErrorLine message={error} />
      <div className="ui-field">
        <label className="ui-field-label" htmlFor="cc-username">اسم المستخدم</label>
        <input
          id="cc-username"
          className="ui-field-control"
          dir="ltr"
          autoComplete="username"
          required
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
      </div>
      <div className="ui-field">
        <label className="ui-field-label" htmlFor="cc-password">كلمة المرور</label>
        <input
          id="cc-password"
          className="ui-field-control"
          type="password"
          dir="ltr"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>
      <button type="submit" className="ui-btn ui-btn--primary ui-btn--block" disabled={busy}>
        {busy ? "جاري الدخول…" : "تسجيل الدخول"}
      </button>
    </form>
  );
}

export function ApproveConnection({
  username,
  isAdmin,
  query,
}: {
  username: string;
  isAdmin: boolean;
  query: Record<string, string>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const approve = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await approveConnection(query);
      if (result.success) {
        /* Leaves the site, so the button stays busy. Not a form post: the
           site's policy only lets forms submit to itself. */
        window.location.assign(result.redirectTo);
        return;
      }
      setError(result.error);
    } catch {
      setError(OFFLINE);
    }
    setBusy(false);
  };

  return (
    <div className="cc-stack">
      <p className="cc-text">
        كلود يطلب الاتصال بالموقع باسم <bdi>{username}</bdi>. بعد الموافقة يستطيع أن:
      </p>
      {isAdmin ? (
        <ul className="cc-list">
          <li>يعرض المشتركين وبياناتهم، والكورسات، والأنظمة الغذائية، والتمارين، والتحديات، والمتجر</li>
          <li>يجدد ويوقف الاشتراكات، ويعيّن الكورسات والأنظمة الغذائية</li>
          <li>يعدّل التمارين والتحديات وحالة الطلبات والمخزون</li>
        </ul>
      ) : (
        <ul className="cc-list">
          <li>يعرض ويعدّل ما تسمح به صلاحياتك في الموقع فقط</li>
          <li>يصل إلى المشتركين المسندين إليك فقط</li>
        </ul>
      )}
      <p className="cc-text">لا يستطيع الحذف، ولا تغيير كلمات المرور، ولا إدارة الموظفين.</p>
      <ErrorLine message={error} />
      <button type="button" className="ui-btn ui-btn--primary ui-btn--block" onClick={approve} disabled={busy}>
        {busy ? "جاري الربط…" : "موافق، اربط كلود"}
      </button>
    </div>
  );
}

interface Connection {
  id: string;
  connectedOn: string;
  lastUsedOn: string | null;
}

export function Connections({ url, connections }: { url: string; connections: Connection[] }) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const revoke = async (id: string) => {
    setBusyId(id);
    setError(null);
    try {
      const result = await revokeConnection(id);
      if (!result.success) setError(result.error ?? OFFLINE);
    } catch {
      setError(OFFLINE);
    }
    setBusyId(null);
  };

  return (
    <div className="cc-stack">
      <p className="cc-text">أضف هذا الرابط في كلود من إعدادات الكونكترات:</p>
      <code className="cc-url" dir="ltr">{url}</code>
      <ErrorLine message={error} />
      {connections.length === 0 ? (
        <p className="cc-text">لا يوجد كلود مربوط حالياً.</p>
      ) : (
        connections.map((c) => (
          <div key={c.id} className="cc-row">
            <div>
              <div>مربوط منذ {c.connectedOn}</div>
              <div className="cc-meta">{c.lastUsedOn ? `آخر استخدام ${c.lastUsedOn}` : "لم يُستخدم بعد"}</div>
            </div>
            <button
              type="button"
              className="ui-btn ui-btn--secondary ui-btn--sm ui-btn--danger"
              onClick={() => revoke(c.id)}
              disabled={busyId === c.id}
            >
              إلغاء الربط
            </button>
          </div>
        ))
      )}
    </div>
  );
}
