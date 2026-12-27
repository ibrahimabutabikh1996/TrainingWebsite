"use client";

import { useState } from "react";
import toast from "react-hot-toast";
import { Plus, TicketPercent, Trash2 } from "lucide-react";
import { confirmDialog } from "@/lib/confirmDialog";
import { formatIQD, isCouponLive, type CouponKind, type CouponScope, type StoreCoupon } from "@/lib/store/types";
import { createCoupon, deleteCoupon, setCouponActive } from "../actions";

const EMPTY = { code: "", kind: "percent" as CouponKind, value: "", applies_to: "order" as CouponScope, expires_on: "" };

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Asia/Baghdad" });

export default function CouponsClient({ initialCoupons, tablesMissing }: { initialCoupons: StoreCoupon[]; tablesMissing: boolean }) {
  const [coupons, setCoupons] = useState(initialCoupons);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const res = await createCoupon({ ...form, value: Number(form.value) });
    setSaving(false);
    if (!res.success) {
      toast.error(res.error);
      return;
    }
    if (res.data) setCoupons([res.data, ...coupons]);
    setForm(EMPTY);
    toast.success("تمت إضافة الكوبون");
  };

  const toggle = async (coupon: StoreCoupon) => {
    const is_active = !coupon.is_active;
    const res = await setCouponActive(coupon.id, is_active);
    if (!res.success) {
      toast.error(res.error);
      return;
    }
    setCoupons((list) => list.map((c) => (c.id === coupon.id ? { ...c, is_active } : c)));
    toast.success(is_active ? "تم تفعيل الكوبون" : "تم إيقاف الكوبون");
  };

  const remove = async (coupon: StoreCoupon) => {
    const used = coupon.uses.length;
    const ok = await confirmDialog(
      used > 0
        ? `سيُحذف الكوبون ${coupon.code} نهائياً. الأشخاص الذين استخدموه (${used}) يبقى استخدامهم مسجلاً في الطلبات، ولا يمكنهم استخدام الكود نفسه إذا أضفته من جديد.`
        : `سيُحذف الكوبون ${coupon.code} نهائياً.`,
      { title: "حذف الكوبون", confirmLabel: "حذف", danger: true }
    );
    if (!ok) return;
    const res = await deleteCoupon(coupon.id);
    if (!res.success) {
      toast.error(res.error);
      return;
    }
    setCoupons((list) => list.filter((c) => c.id !== coupon.id));
    toast.success("تم حذف الكوبون");
  };

  return (
    <div className="sa-page">
      <header className="sa-head">
        <div>
          <h1>الكوبونات</h1>
          <p>كل كوبون يُستخدم مرة واحدة لكل رقم هاتف. الخصم على المنتجات فقط، بدون التوصيل.</p>
        </div>
      </header>

      {tablesMissing && (
        <div className="sa-setup" role="status">
          <strong>جداول الكوبونات غير موجودة بعد.</strong>
          <span>شغّل الملف <code dir="ltr">prisma/manual/2026-12-25-store-coupons.sql</code> في Supabase.</span>
        </div>
      )}

      <form className="admin-card sa-panel" onSubmit={submit}>
        <h2>كوبون جديد</h2>
        <div className="sa-grid-2">
          <label className="sa-field">
            <span>الكود</span>
            <input
              dir="ltr"
              required
              maxLength={20}
              autoComplete="off"
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
              placeholder="IBRAHIM10"
            />
            <small>من 3 إلى 20 حرفاً إنكليزياً أو رقماً.</small>
          </label>
          <label className="sa-field">
            <span>نوع الخصم</span>
            <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as CouponKind })}>
              <option value="percent">نسبة مئوية</option>
              <option value="fixed">مبلغ ثابت</option>
            </select>
          </label>
          <label className="sa-field">
            <span>{form.kind === "percent" ? "النسبة (%)" : "المبلغ (د.ع)"}</span>
            <input
              type="number"
              dir="ltr"
              required
              min={1}
              max={form.kind === "percent" ? 100 : undefined}
              value={form.value}
              onChange={(e) => setForm({ ...form, value: e.target.value })}
            />
          </label>
          <label className="sa-field">
            <span>الخصم على</span>
            <select value={form.applies_to} onChange={(e) => setForm({ ...form, applies_to: e.target.value as CouponScope })}>
              <option value="order">مجموع الطلب</option>
              <option value="item">كل منتج على حدة</option>
            </select>
            <small>{form.applies_to === "order" ? "يُخصم مرة واحدة من مجموع المنتجات." : "يُخصم من سعر كل قطعة في السلة."}</small>
          </label>
          <label className="sa-field">
            <span>آخر يوم للاستخدام (اختياري)</span>
            <input type="date" dir="ltr" value={form.expires_on} onChange={(e) => setForm({ ...form, expires_on: e.target.value })} />
          </label>
        </div>
        <button type="submit" className="btn-primary sa-btn" disabled={saving || tablesMissing}>
          <Plus aria-hidden="true" /> {saving ? "جارِ الحفظ…" : "إضافة الكوبون"}
        </button>
      </form>

      {coupons.length === 0 ? (
        <div className="admin-card sa-empty">
          <TicketPercent aria-hidden="true" />
          <p>لا توجد كوبونات بعد</p>
        </div>
      ) : (
        coupons.map((c) => (
          <section key={c.id} className="admin-card sa-panel">
            <div className="sa-panel-head">
              <h2 dir="ltr">{c.code}</h2>
              <span className={`sa-tag${isCouponLive(c) ? "" : " sa-tag--muted"}`}>
                {!c.is_active ? "موقف" : isCouponLive(c) ? "فعّال" : "منتهي"}
              </span>
            </div>
            <div className="sa-field">
              <span>
                خصم {c.kind === "percent" ? `${c.value}%` : formatIQD(c.value)}
                {c.applies_to === "item" ? " على كل منتج" : " على مجموع الطلب"}
                {c.expires_at && ` · لغاية ${day(c.expires_at)}`}
                {` · استخدمه ${c.uses.length}`}
              </span>
            </div>
            <div className="sa-row-actions">
              {c.uses.length > 0 && (
                <button type="button" className="btn-secondary sa-btn" aria-expanded={openId === c.id} onClick={() => setOpenId(openId === c.id ? null : c.id)}>
                  {openId === c.id ? "إخفاء الأرقام" : "الأرقام التي استخدمته"}
                </button>
              )}
              <button type="button" className="btn-secondary sa-btn" onClick={() => toggle(c)}>
                {c.is_active ? "إيقاف" : "تفعيل"}
              </button>
              <button type="button" className="btn-secondary sa-btn tone-danger" onClick={() => remove(c)}>
                <Trash2 aria-hidden="true" /> حذف
              </button>
            </div>
            {openId === c.id && (
              <div className="sa-table-wrap">
                <table className="sa-table">
                  <thead><tr><th>رقم الهاتف</th><th>رقم الطلب</th><th>التاريخ</th></tr></thead>
                  <tbody>
                    {c.uses.map((u) => (
                      <tr key={u.phone}>
                        <td><span dir="ltr">{u.phone}</span></td>
                        <td><span dir="ltr">{u.order_reference}</span></td>
                        <td>{day(u.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        ))
      )}
    </div>
  );
}
