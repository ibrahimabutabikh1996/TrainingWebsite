"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowRight, CircleCheck, House, Minus, Plus, ShoppingBag, Trash2, Truck, X, MessageCircle, ShieldCheck, Star,
} from "lucide-react";
import { optimizedSrc, optimizedSrcSet } from "@/lib/imageOptim";
import {
  IRAQ_GOVERNORATES,
  buildWhatsAppMessage,
  discountFor,
  formatIQD,
  makeOrderReference,
  normalizeIraqiPhone,
  phoneFromInput,
  pointsFor,
  unitDiscountFor,
  whatsAppUrl,
  type Coupon,
  type StoreSettings,
} from "@/lib/store/types";
import { CustomSelect } from "@/components/CustomSelect";
import toast from "react-hot-toast";
import AppToaster from "@/components/ui/AppToaster";
import { CartProvider, useCart } from "./cart";
import { ProductVisual } from "./ProductVisual";
import { StoreHomeLink } from "./StoreHomeLink";
import { Editable } from "./StoreEditable";

export default function StoreShell({ settings, children }: { settings: StoreSettings; children: React.ReactNode }) {
  return (
    <CartProvider settings={settings}>
      <div className="st-root" dir="rtl">
        {settings.announcement && <Editable as="div" field="announcement" className="st-announce">{settings.announcement}</Editable>}
        <StoreHeader />
        <main className="st-main">{children}</main>
        <StoreFooter settings={settings} />
        <CartDrawer />
        <AppToaster />
      </div>
    </CartProvider>
  );
}

function StoreHeader() {
  const { count, open } = useCart();
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header className={`st-header${scrolled ? " is-scrolled" : ""}`}>
      <div className="st-header-inner">
        <Link href="/store" className="st-header-logo" aria-current={pathname === "/store" ? "page" : undefined}>
          <img
            src={optimizedSrc("/images/logo/hLogo.png", 384)}
            srcSet={optimizedSrcSet("/images/logo/hLogo.png", [384, 640])}
            sizes="170px"
            alt="Ibrahim Abutabikh"
          />
          <span className="st-header-tag">STORE</span>
        </Link>

        <nav className="st-header-nav" aria-label="المتجر">
          <Link href="/store#catalog">المنتجات</Link>
          <StoreHomeLink className="ui-btn ui-btn--secondary st-header-main">
            <House aria-hidden="true" />
            <span>الموقع الرئيسي</span>
          </StoreHomeLink>
        </nav>

        <div className="st-header-actions">
          <StoreHomeLink className="ui-btn ui-btn--icon st-header-home" ariaLabel="العودة للموقع الرئيسي">
            <House aria-hidden="true" />
          </StoreHomeLink>
          <button type="button" className="st-cart-btn" onClick={open} aria-label={`السلة، ${count} منتج`}>
            <ShoppingBag aria-hidden="true" />
            {count > 0 && <span className="st-cart-badge">{count}</span>}
          </button>
        </div>
      </div>
    </header>
  );
}

function StoreFooter({ settings }: { settings: StoreSettings }) {
  return (
    <footer className="st-footer">
      <div className="st-footer-perks">
        <div><Truck aria-hidden="true" /><Editable field="trust_delivery">{settings.trust_delivery}</Editable></div>
        <div><ShieldCheck aria-hidden="true" /><Editable field="trust_original">{settings.trust_original}</Editable></div>
        <div><MessageCircle aria-hidden="true" /><Editable field="trust_whatsapp">{settings.trust_whatsapp}</Editable></div>
      </div>
      <p className="st-footer-copy">© {new Date().getFullYear()} Ibrahim Abutabikh · <Editable field="footer_text">{settings.footer_text}</Editable></p>
    </footer>
  );
}

/* ------------------------------------------------------------------ *
 * The cart drawer: lines → details → sent
 * ------------------------------------------------------------------ */

type Step = "cart" | "details" | "sent";

interface Details {
  name: string;
  phone: string;
  city: string;
  address: string;
  notes: string;
}

const EMPTY_DETAILS: Details = { name: "", phone: "", city: "", address: "", notes: "" };
const DETAILS_KEY = "store-checkout-details";

/* The required fields in the order they stand on screen, by the names they carry there. */
const REQUIRED_LABELS: [keyof Details, string][] = [
  ["name", "الاسم الكامل"],
  ["phone", "رقم الهاتف"],
  ["city", "المحافظة"],
  ["address", "العنوان بالتفصيل"],
];

function CartDrawer() {
  const cart = useCart();
  const { isOpen, close, lines, subtotal, deliveryFee, settings } = cart;
  const [step, setStep] = useState<Step>("cart");
  const [details, setDetails] = useState<Details>(EMPTY_DETAILS);
  const [errors, setErrors] = useState<Partial<Record<keyof Details, string>>>({});
  const [couponCode, setCouponCode] = useState("");
  const [coupon, setCoupon] = useState<Coupon | null>(null);
  const [couponError, setCouponError] = useState("");
  const [checkingCoupon, setCheckingCoupon] = useState(false);
  const phoneRef = useRef(details.phone);
  const discount = discountFor(lines, coupon);
  const total = cart.total - discount;
  const points = pointsFor(subtotal - discount, settings);
  const [sent, setSent] = useState<{ reference: string; url: string } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  /* Close on Escape, and hold the page still behind the drawer. */
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("keydown", onKey);
    document.body.classList.add("st-lock");
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.classList.remove("st-lock");
    };
  }, [isOpen, close]);

  /* A returning customer does not type their address twice. */
  useEffect(() => {
    try {
      const saved = localStorage.getItem(DETAILS_KEY);
      if (saved) {
        const stored = { ...EMPTY_DETAILS, ...JSON.parse(saved), notes: "" };
        stored.phone = normalizeIraqiPhone(String(stored.phone)) ?? "";
        phoneRef.current = stored.phone;
        // eslint-disable-next-line react-hooks/set-state-in-effect -- one read of stored data on mount
        setDetails(stored);
      }
    } catch {}
  }, []);

  const closeDrawer = () => {
    close();
    if (step === "sent") {
      setStep("cart");
      setSent(null);
    }
  };

  /* A code is checked against the number, so a new number drops it. */
  const changePhone = (raw: string) => {
    const phone = phoneFromInput(raw, details.phone);
    if (phone === details.phone) return;
    phoneRef.current = phone;
    setDetails((d) => ({ ...d, phone }));
    setCoupon(null);
    setCouponError("");
    if (errors.phone) setErrors((er) => ({ ...er, phone: undefined }));
  };

  const applyCoupon = async () => {
    if (checkingCoupon || !couponCode.trim()) return;
    const phone = normalizeIraqiPhone(details.phone);
    if (!phone) {
      setCouponError("اكتب رقم هاتفك أولاً");
      return;
    }
    setCheckingCoupon(true);
    setCouponError("");
    try {
      const res = await fetch("/api/store/coupons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: couponCode, phone }),
      });
      const data = await res.json();
      /* The number was changed while this was being answered. */
      if (phoneRef.current !== phone) return;
      if (res.ok) setCoupon(data);
      else {
        /* The line under the box can sit below the fold on a phone. */
        setCouponError(data.error || "تعذّر التحقق من الكوبون");
        toast.error(data.error || "تعذّر التحقق من الكوبون");
      }
    } catch {
      setCouponError("تعذّر التحقق من الكوبون");
    } finally {
      setCheckingCoupon(false);
    }
  };

  const removeCoupon = () => {
    setCoupon(null);
    setCouponCode("");
    setCouponError("");
  };

  const validate = (): boolean => {
    const next: typeof errors = {};
    if (details.name.trim().length < 2) next.name = "اكتب اسمك";
    if (!normalizeIraqiPhone(details.phone)) next.phone = "أكمل الرقم: 9 أرقام بعد 07";
    if (!details.city) next.city = "اختر المحافظة";
    if (details.address.trim().length < 4) next.address = "اكتب العنوان بالتفصيل";
    setErrors(next);
    /* The fields scroll inside the drawer while the button stays at its foot,
       so the red line under a field is often off screen on a phone: say which
       ones, and take the customer to the first. */
    const missing = REQUIRED_LABELS.filter(([key]) => next[key]);
    if (missing.length > 0) {
      toast.error(`يرجى إكمال: ${missing.map(([, label]) => label).join("، ")}`);
      const box = formRef.current?.querySelector<HTMLElement>(`[data-field="${missing[0][0]}"]`);
      box?.querySelector<HTMLElement>("input, textarea, button")?.focus({ preventScroll: true });
      box?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    return Object.keys(next).length === 0;
  };

  /* WhatsApp is opened inside the click — a window opened after an awaited
     request is one a browser may block. The order is recorded alongside it,
     and the server works the money out again for the panel. */
  const placeOrder = () => {
    if (!validate() || lines.length === 0) return;
    if (couponCode.trim() && !coupon) {
      setCouponError((e) => e || "اضغط تطبيق لتفعيل الكوبون، أو امسحه");
      toast.error("الكوبون غير مفعّل: اضغط تطبيق أو امسحه");
      return;
    }
    const phone = normalizeIraqiPhone(details.phone)!;
    const reference = makeOrderReference();
    const items = lines.map((l) => ({
      productId: l.productId,
      name: l.name,
      size: l.size,
      flavor: l.flavor,
      unitPrice: l.unitPrice,
      unitDiscount: unitDiscountFor(l.unitPrice, coupon) || undefined,
      qty: l.qty,
    }));
    const message = buildWhatsAppMessage({
      reference,
      customer_name: details.name.trim(),
      customer_phone: phone,
      city: details.city,
      address: details.address.trim(),
      notes: details.notes,
      items,
      subtotal,
      delivery_fee: deliveryFee,
      discount,
      coupon_code: coupon?.code ?? null,
      total,
      location: null,
      points,
    });
    const url = whatsAppUrl(settings.whatsapp, message);

    fetch("/api/store/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      keepalive: true,
      body: JSON.stringify({
        reference,
        customer_name: details.name,
        customer_phone: phone,
        city: details.city,
        address: details.address,
        notes: details.notes,
        coupon: coupon?.code,
        items: items.map(({ productId, size, flavor, qty }) => ({ productId, size, flavor, qty })),
      }),
    }).catch(() => {});

    try {
      localStorage.setItem(DETAILS_KEY, JSON.stringify({ ...details, notes: "" }));
    } catch {}

    window.open(url, "_blank", "noopener");
    setSent({ reference, url });
    setStep("sent");
    cart.clear();
    removeCoupon();
  };

  const field = (key: keyof Details) => ({
    value: details[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
      setDetails((d) => ({ ...d, [key]: e.target.value }));
      if (errors[key]) setErrors((er) => ({ ...er, [key]: undefined }));
    },
    "aria-invalid": errors[key] ? true : undefined,
  });

  return (
    <>
      <div className={`st-scrim${isOpen ? " is-open" : ""}`} onClick={closeDrawer} aria-hidden="true" />
      <aside
        className={`st-drawer${isOpen ? " is-open" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label="سلة المشتريات"
        aria-hidden={!isOpen}
        inert={!isOpen}
      >
        <div className="st-drawer-head">
          {step === "details" ? (
            <button type="button" className="st-icon-btn" onClick={() => setStep("cart")} aria-label="رجوع للسلة">
              <ArrowRight aria-hidden="true" />
            </button>
          ) : (
            <span className="st-drawer-icon"><ShoppingBag aria-hidden="true" /></span>
          )}
          <h2>{step === "cart" ? "سلتك" : step === "details" ? "معلومات التوصيل" : "تم إرسال الطلب"}</h2>
          <button type="button" className="st-icon-btn" onClick={closeDrawer} aria-label="إغلاق السلة">
            <X aria-hidden="true" />
          </button>
        </div>

        {step === "cart" && (
          <>
            {lines.length === 0 ? (
              <div className="st-drawer-empty">
                <ShoppingBag aria-hidden="true" />
                <p>سلتك فارغة</p>
                <span>ابدأ بإضافة منتجاتك المفضلة</span>
                <Link href="/store" className="btn-secondary st-btn st-btn--ghost" onClick={closeDrawer}>
                  تصفح المنتجات
                </Link>
              </div>
            ) : (
              <ul className="st-lines">
                {lines.map((line) => (
                  <li key={line.key} className="st-line">
                    <Link href={`/store/${line.slug}`} className="st-line-visual" onClick={closeDrawer} tabIndex={-1}>
                      <ProductVisual
                        name={line.name}
                        category={line.category}
                        accent={line.accent}
                        image_url={line.image_url}
                        size={88}
                      />
                    </Link>
                    <div className="st-line-body">
                      <Link href={`/store/${line.slug}`} className="st-line-name" onClick={closeDrawer}>
                        {line.name}
                      </Link>
                      {(line.size || line.flavor) && (
                        <span className="st-line-variant">{[line.size, line.flavor].filter(Boolean).join(" · ")}</span>
                      )}
                      <div className="st-line-row">
                        <div className="st-qty" role="group" aria-label="الكمية">
                          <button type="button" className="ui-btn ui-btn--icon" onClick={() => cart.setQty(line.key, line.qty + 1)} aria-label="زيادة">
                            <Plus aria-hidden="true" />
                          </button>
                          <span aria-live="polite">{line.qty}</span>
                          <button
                            type="button"
                            className="ui-btn ui-btn--icon"
                            onClick={() => (line.qty > 1 ? cart.setQty(line.key, line.qty - 1) : cart.remove(line.key))}
                            aria-label={line.qty > 1 ? "إنقاص" : "حذف"}
                          >
                            {line.qty > 1 ? <Minus aria-hidden="true" /> : <Trash2 aria-hidden="true" />}
                          </button>
                        </div>
                        <strong className="st-line-price"><LinePrice line={line} coupon={coupon} /></strong>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {lines.length > 0 && (
              <div className="st-drawer-foot">
                {settings.free_delivery_over > 0 && subtotal < settings.free_delivery_over && (
                  <div className="st-free-ship">
                    <span>
                      أضف {formatIQD(settings.free_delivery_over - subtotal)} واحصل على توصيل مجاني
                    </span>
                    <div className="st-free-ship-track">
                      <div style={{ width: `${Math.min(100, (subtotal / settings.free_delivery_over) * 100)}%` }} />
                    </div>
                  </div>
                )}
                <Totals subtotal={subtotal} perItem={coupon?.applies_to === "item"} discount={discount} deliveryFee={deliveryFee} total={total} />
                {points > 0 && <PointsNote points={points} />}
                {settings.store_open ? (
                  <button type="button" className="btn-primary st-btn st-btn--block" onClick={() => setStep("details")}>
                    إتمام الطلب
                  </button>
                ) : (
                  <p className="st-closed-note">المتجر لا يستقبل طلبات حالياً</p>
                )}
              </div>
            )}
          </>
        )}

        {step === "details" && (
          <form
            ref={formRef}
            className="st-checkout"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              placeOrder();
            }}
          >
            <div className="st-checkout-fields">
              <label className="st-field" data-field="name">
                <span>الاسم الكامل</span>
                <input type="text" autoComplete="name" placeholder="مثال: علي حسين" {...field("name")} />
                {errors.name && <em>{errors.name}</em>}
              </label>
              <label className="st-field" data-field="phone">
                <span>رقم الهاتف</span>
                <span className="st-phone" dir="ltr">
                  <span className="st-phone-prefix">07</span>
                  <input
                    type="tel"
                    dir="ltr"
                    inputMode="numeric"
                    autoComplete="tel"
                    placeholder="XXXXXXXXX"
                    value={details.phone.slice(2)}
                    onChange={(e) => changePhone(e.target.value)}
                    aria-invalid={errors.phone ? true : undefined}
                  />
                </span>
                {errors.phone && <em>{errors.phone}</em>}
              </label>
              <div className="st-field" data-field="city">
                <span id="st-city-label">المحافظة</span>
                <CustomSelect
                  className={`st-select${errors.city ? " is-invalid" : ""}`}
                  value={details.city}
                  onChange={(city) => {
                    setDetails((d) => ({ ...d, city }));
                    if (errors.city) setErrors((er) => ({ ...er, city: undefined }));
                  }}
                  placeholder="اختر المحافظة"
                  searchable
                  searchPlaceholder="ابحث عن محافظة…"
                  options={IRAQ_GOVERNORATES.map((g) => ({ value: g, label: g }))}
                />
                {errors.city && <em>{errors.city}</em>}
              </div>
              <label className="st-field" data-field="address">
                <span>العنوان بالتفصيل</span>
                <textarea rows={2} autoComplete="street-address" placeholder="المنطقة، الشارع، أقرب نقطة دالة" {...field("address")} />
                {errors.address && <em>{errors.address}</em>}
              </label>
              <label className="st-field">
                <span>ملاحظات <small>(اختياري)</small></span>
                <textarea rows={2} placeholder="وقت التوصيل المناسب، أي تفاصيل أخرى…" {...field("notes")} />
              </label>
              <div className="st-field">
                <span id="st-coupon-label">كوبون الخصم <small>(اختياري)</small></span>
                <div className="st-coupon">
                  <input
                    type="text"
                    dir="ltr"
                    autoComplete="off"
                    maxLength={20}
                    aria-labelledby="st-coupon-label"
                    value={couponCode}
                    readOnly={!!coupon || checkingCoupon}
                    onChange={(e) => {
                      setCouponCode(e.target.value.toUpperCase());
                      setCouponError("");
                    }}
                    onKeyDown={(e) => {
                      if (e.key !== "Enter") return;
                      e.preventDefault();
                      if (!coupon) void applyCoupon();
                    }}
                    aria-invalid={couponError ? true : undefined}
                  />
                  <button
                    type="button"
                    className="ui-btn ui-btn--secondary"
                    onClick={coupon ? removeCoupon : applyCoupon}
                    disabled={checkingCoupon || !couponCode.trim()}
                  >
                    {coupon ? "إزالة" : checkingCoupon ? "جارِ التحقق…" : "تطبيق"}
                  </button>
                </div>
                {couponError && <em role="alert">{couponError}</em>}
                {coupon && <small className="st-coupon-ok" role="status">تم تطبيق الخصم. الكوبون يُستخدم مرة واحدة لكل رقم.</small>}
              </div>
            </div>

            <div className="st-drawer-foot">
              <div className="st-summary-mini">
                {lines.map((l) => (
                  <div key={l.key}>
                    <span>{l.qty} × {l.name}</span>
                    <span><LinePrice line={l} coupon={coupon} /></span>
                  </div>
                ))}
              </div>
              <Totals subtotal={subtotal} perItem={coupon?.applies_to === "item"} discount={discount} deliveryFee={deliveryFee} total={total} />
              {points > 0 && <PointsNote points={points} />}
              <button type="submit" className="btn-primary st-btn st-btn--block st-btn--whatsapp">
                <MessageCircle aria-hidden="true" />
                تثبيت الطلب عبر واتساب
              </button>
              <p className="st-pay-note">الدفع نقداً عند الاستلام. سيتواصل معك الكابتن لتأكيد الطلب.</p>
            </div>
          </form>
        )}

        {step === "sent" && sent && (
          <div className="st-sent">
            <CircleCheck aria-hidden="true" className="st-sent-icon" />
            <h3>شكراً لطلبك!</h3>
            <p>رقم طلبك</p>
            <strong className="st-sent-ref" dir="ltr">{sent.reference}</strong>
            <p className="st-sent-hint">
              فُتحت محادثة واتساب مع الكابتن وفيها تفاصيل طلبك كاملة — فقط اضغط إرسال.
              إذا لم تُفتح، استخدم الزر أدناه.
            </p>
            <a href={sent.url} target="_blank" rel="noopener noreferrer" className="btn-primary st-btn st-btn--block st-btn--whatsapp">
              <MessageCircle aria-hidden="true" />
              فتح واتساب وإرسال الطلب
            </a>
            <button type="button" className="btn-secondary st-btn st-btn--ghost st-btn--block" onClick={closeDrawer}>
              متابعة التسوق
            </button>
          </div>
        )}
      </aside>
    </>
  );
}

function PointsNote({ points }: { points: number }) {
  return (
    <p className="st-points-note">
      <Star aria-hidden="true" /> ستكسب <strong>{points}</strong> نقطة مع هذا الطلب
    </p>
  );
}

/* A coupon on products shows on each line: the old price struck, the new beside it. */
function LinePrice({ line, coupon }: { line: { unitPrice: number; qty: number }; coupon: Coupon | null }) {
  const off = unitDiscountFor(line.unitPrice, coupon);
  return (
    <>
      {off > 0 && <del className="st-was">{formatIQD(line.unitPrice * line.qty)}</del>}
      {formatIQD((line.unitPrice - off) * line.qty)}
    </>
  );
}

function Totals({ subtotal, perItem, discount, deliveryFee, total }: { subtotal: number; perItem: boolean; discount: number; deliveryFee: number; total: number }) {
  return (
    <dl className="st-totals">
      <div><dt>{perItem ? "المجموع قبل الخصم" : "المجموع"}</dt><dd>{formatIQD(subtotal)}</dd></div>
      {discount > 0 && <div><dt>الخصم</dt><dd className="st-free">-{formatIQD(discount)}</dd></div>}
      <div><dt>التوصيل</dt><dd>{deliveryFee === 0 ? <span className="st-free">مجاني</span> : formatIQD(deliveryFee)}</dd></div>
      <div className="st-totals-grand"><dt>الإجمالي</dt><dd>{formatIQD(total)}</dd></div>
    </dl>
  );
}
