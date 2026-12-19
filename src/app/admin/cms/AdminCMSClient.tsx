"use client";

import { hasRealImage, PLACEHOLDER_IMAGE } from "@/lib/placeholderImage";
import { testimonialImages, type JsonRecord, type Testimonial } from "@/types";
import React, { useState, useEffect, useRef, useCallback } from "react";
import { saveLandingContent, saveLandingDraft, discardLandingDraft, listImagesServer, deleteImageServer } from "./actions";
import { uploadMediaWithProgress } from '@/lib/mediaUpload';
import { toast } from 'react-hot-toast';
import AppToaster from '@/components/ui/AppToaster';
import Cropper from 'react-easy-crop';
import FreeCropStage from "./FreeCropStage";
import MediaLibrary from "./MediaLibrary";
import getCroppedImg, { createImage, DEFAULT_MAX_EDGE } from '@/lib/cropUtils';
import { Icon } from "@/components/Icon";
import { previewSrc } from "@/lib/imageOptim";
import { Overlay } from "@/components/ui/Overlay";
import { CustomSelect } from "@/components/CustomSelect";
import { confirmDialog } from "@/lib/confirmDialog";
import {
  planCardFrom,
  CARD_LIST_DEFAULTS,
  MAX_CARD_ROWS,
  planOrderFrom,
  planNumberOf,
  nextPlanId,
  planAccent,
  type PlanRow,
} from "@/lib/planCards";
import { STORE_PROMO_TEXTS, STORE_PROMO_PRODUCT_KEYS, STORE_PROMO_DEFAULT_SLUGS } from "@/lib/storePromo";
import AdminModal from "../components/AdminModal";
import "./cms.css";

const DEFAULT_TEXTS: Record<string, string> = {
  /* The store card's texts as they read before they were editable. */
  ...STORE_PROMO_TEXTS,
  hero_title: "تدرب بقوة\\nتدرب بذكاء",
  hero_sub: "برامج لياقة بدنية نخبوية مصممة للمنجزين الجادين",
  hero_quote: "قاعدتي في الدايت: لا تدعه يستمر لأكثر من 3 أشهر",
  hero_btn: "تسجيل الدخول",
  login_title: "مرحباً بك مجدداً",
  login_subtitle: "الرجاء إدخال بياناتك لتسجيل الدخول.",
  coach_title: "تعرف على المدرب",
  coach_name: "إبراهيم أبو طبيخ",
  coach_cert: "مدرب شخصي وخبير تغذية معتمد",
  coach_bio1: "بخبرة تزيد عن 10 سنوات في تحويل الأجسام...",
  coach_bio2: "أنا لا أعطيك خطة فقط؛ أنا أعطيك أسلوب حياة جديد.",
  /* Placeholders for the three figures under the bio. Taken from
     `defaultContent` in LandingClient rather than written afresh, because these
     show through an empty field as what the page is rendering right now — and
     that is only true if they are the same six strings the page falls back to. */
  coach_stat1_num: "+10",
  coach_stat1_text: "سنوات خبرة",
  coach_stat2_num: "+500",
  coach_stat2_text: "تحولات",
  coach_stat3_num: "ISSA",
  coach_stat3_text: "معتمد",
  mem_title: "الخطط والاشتراكات",
  card1_badge: "خطة ذاتية التوجيه",
  card1_desc: "مناسبة للأشخاص الملتزمين الذين يحتاجون فقط إلى التوجيه الصحيح في التدريب والنظام الغذائي.",
  card1_p1_label: "عرض جدول تدريب + نظام غذائي",
  card1_p1_val: "25,000 دينار",
  card1_p2_label: "جدول تدريب فقط",
  card1_p2_val: "15,000 دينار",
  card1_p3_label: "نظام غذائي فقط",
  card1_p3_val: "15,000 دينار",
  card1_f1: "جدول تدريب ممتاز",
  card1_f2: "نظام غذائي ممتاز",
  card1_f3: "اعتمد على نفسك",
  card2_badge: "خطة المتابعة الأسبوعية",
  card2_desc: "مناسبة للأشخاص الذين يجدون صعوبة في الالتزام ويحتاجون إلى خطة منظمة وخطة المتابعة الأسبوعية للوصول إلى أهدافهم.",
  card2_p1_label: "الشهر الأول",
  card2_p1_val: "50,000 دينار",
  card2_p2_label: "الشهر الثاني (تجديد)",
  card2_p2_val: "30,000 دينار",
  card2_f1: "قواعد غذائية خاصة",
  card2_f2: "خطة المتابعة الأسبوعية",
  card2_f3: "تنظيم أسلوب حياتك",
  card3_badge: "خطة المتابعة اليومية",
  card3_desc: "هذه هي الطريقة الأكثر ضماناً للوصول إلى هدفك. المتابعة اليومية ستساعدك على الالتزام. مثالية للأشخاص الذين جربوا كل شيء ولم يستطيعوا الالتزام.",
  card3_p1_label: "خطة نظام غذائي كاملة لمدة 3 أشهر",
  card3_p1_val: "300,000 دينار",
  card3_p2_label: "دفع شهري (شهر واحد)",
  card3_p2_val: "120,000 دينار",
  card3_f1: "خطة المتابعة اليومية",
  card3_f2: "التزام مضمون",
  card3_f3: "أضمن طريق للوصول لهدفك",
  contact_eyebrow: "ابق على تواصل",
  contact_title: "معلومات التواصل",
  contact_phone: "+964 770 000 0000",
  contact_email: "info@ibrahiemgym.com",
  contact_ig: "@ibrahiem_gym",
};

interface CropArea { x: number; y: number; width: number; height: number }

const CMSContext = React.createContext<JsonRecord>({});

/** The content key that says whether a field's element is shown to visitors.
 *  Same shape and same reading as the section switches — absent means shown, so
 *  every field that has never been touched keeps behaving exactly as it did. */
export const visibilityKey = (fieldKey: string) => `${fieldKey}_active`;

const InputField = ({ label, fieldKey, isTextarea = false, forceDir, hideable = false }: { label: string, fieldKey: string, isTextarea?: boolean, forceDir?: "rtl" | "ltr", hideable?: boolean }) => {
  const { currentContent, setContent } = React.useContext(CMSContext);
  const defaultText = DEFAULT_TEXTS[fieldKey] || "";
  const shown = currentContent[visibilityKey(fieldKey)] !== "false";

  return (
    /* `data-cms-field` is how a click on the page in the frame finds this row. */
    <div className="cms-form-group" data-cms-field={fieldKey}>
      {/* The label and, where the field may be turned off, the eye beside it.
          `hideable` is opt-in rather than the default: this is one shared
          component behind all 39 text fields, and switching them all on at once
          would put a control on rows where hiding the element makes no sense —
          a price with no figure, a card left with an empty body. The four Hero
          rows carry it now; adding a fifth is one word on that row. */}
      <div className="cms-label-row">
        <label className="cms-label">{label}</label>
        {hideable && (
          <button
            type="button"
            className={`cms-visibility-toggle${shown ? "" : " is-hidden"}`}
            onClick={() => setContent(visibilityKey(fieldKey), shown ? "false" : "true")}
            aria-pressed={!shown}
            title={shown ? "إخفاء هذا العنصر من الصفحة" : "إظهار هذا العنصر في الصفحة"}
          >
            <Icon name={shown ? "visibility" : "visibility_off"} />
            <span>{shown ? "ظاهر" : "مخفي"}</span>
          </button>
        )}
      </div>
      {isTextarea ? (
        <textarea
          value={currentContent[fieldKey] || ""}
          onChange={(e) => setContent(fieldKey, e.target.value)}
          placeholder={defaultText}
          /* Two rows, not four. Every description on this screen is one or two
             sentences, and the box stays resizable for the ones that aren't. */
          rows={2}
          dir={forceDir ?? "rtl"}
          className="cms-textarea"
        />
      ) : (
        <input
          type="text"
          value={currentContent[fieldKey] || ""}
          onChange={(e) => setContent(fieldKey, e.target.value)}
          placeholder={defaultText}
          dir={forceDir ?? "rtl"}
          className="cms-input"
        />
      )}
    </div>
  );
};

/* One switch, everywhere on this screen.
   It was ten hand-written checkboxes tinted with an inline `accentColor`, at
   three different sizes (16px, 18px, 20px) depending on the call site, each
   wrapped in its own inline flex row. The visual is `.ui-switch` in
   globals.css; the `<input type="checkbox">` itself is untouched and only
   moved off-screen, so label association, the tab order and keyboard toggling
   are still the browser's, not ours. */
const Switch = ({ checked, onChange, label, disabled = false }: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: React.ReactNode;
  disabled?: boolean;
}) => (
  <label className="ui-switch">
    <input
      type="checkbox"
      checked={checked}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
    />
    <span className="ui-switch-track" aria-hidden="true" />
    {label != null && <span className="ui-switch-label">{label}</span>}
  </label>
);

const PhoneInputField = ({ label, fieldKey }: { label: string, fieldKey: string }) => {
  const { currentContent, setContent } = React.useContext(CMSContext);

  const val = currentContent[fieldKey] || "";
  let code = "+964", p1 = "", p2 = "", p3 = "";

  const parts = val.split(" ");
  if (parts.length >= 4) {
    code = parts[0]; p1 = parts[1]; p2 = parts[2]; p3 = parts.slice(3).join(" ");
  } else {
    const digits = val.replace(/\D/g, '');
    if (digits.startsWith('+964') && digits.length >= 14) {
      code = '+964'; p1 = digits.slice(4, 7); p2 = digits.slice(7, 10); p3 = digits.slice(10);
    } else if (digits.startsWith('0') && digits.length >= 11) {
      code = '+964'; p1 = digits.slice(1, 4); p2 = digits.slice(4, 7); p3 = digits.slice(7);
    } else {
      code = val;
    }
  }

  const update = (c: string, x1: string, x2: string, x3: string) => {
    setContent(fieldKey, `${c} ${x1} ${x2} ${x3}`.trim());
  };

  return (
    <div className="cms-form-group">
      <label className="cms-label">{label}</label>
      {/* The four segments are one control, so they share one border and one
          focus ring rather than each drawing its own separator. Geometry is in
          `.cms-phone`; the parsing above is unchanged. */}
      <div className="cms-phone">
        <input
          type="text"
          value={code}
          onChange={(e) => update(e.target.value, p1, p2, p3)}
          className="cms-phone-code"
          placeholder="+964"
          aria-label="مفتاح الدولة"
        />
        <span className="cms-phone-sep" />
        <input
          type="text"
          value={p1}
          onChange={(e) => update(code, e.target.value.replace(/\D/g, ''), p2, p3)}
          className="cms-phone-p1"
          maxLength={3}
          placeholder="787"
          aria-label="مقدمة الرقم"
        />
        <span className="cms-phone-sep" />
        <input
          type="text"
          value={p2}
          onChange={(e) => update(code, p1, e.target.value.replace(/\D/g, ''), p3)}
          className="cms-phone-p2"
          maxLength={3}
          placeholder="751"
          aria-label="وسط الرقم"
        />
        <span className="cms-phone-sep" />
        <input
          type="text"
          value={p3}
          onChange={(e) => update(code, p1, p2, e.target.value.replace(/\D/g, ''))}
          className="cms-phone-p3"
          maxLength={4}
          placeholder="1605"
          aria-label="نهاية الرقم"
        />
      </div>
    </div>
  );
};

const ImageUploadField = ({ label, fieldKey, recommendedSize }: { label: string, fieldKey: string, recommendedSize?: string }) => {
  const { currentContent, handleImageUpload, isUploading, openMediaSelector, handleDeleteImage, isSaving, setPreviewImageUrl } = React.useContext(CMSContext);
  const imageUrl = currentContent[fieldKey];
  const hasImage = hasRealImage(imageUrl);

  return (
    <div className="cms-form-group" data-cms-field={fieldKey}>
      <label className="cms-label">{label}</label>

      {/* One row: the thumbnail and the three things you can do to it.
          It used to be a 76px drop zone, then a full-width "choose from
          library" button, then a preview card up to 320px tall — ~500px per
          image, on a screen that has nine of them.
          The file input still covers the whole row, so dragging a file onto it
          works exactly as it did; the action buttons sit above it in the stack
          so their own clicks are not swallowed. */}
      <div className="ui-media-field">
        <input
          type="file"
          accept="image/*"
          onChange={(e) => handleImageUpload(e, fieldKey)}
          disabled={isUploading}
          className="cms-media-dropzone"
          title="اسحب صورة هنا أو انقر للاختيار"
          aria-label={`رفع ${label}`}
        />

        <div className={`ui-media-thumb${hasImage ? "" : " is-empty"}`}>
          {hasImage ? (
            <img
              /* 76x76 on screen; ask for twice that and no more. This box is
                 where the fifty-megapixel original used to land. */
              src={previewSrc(imageUrl, 152)}
              alt={label}
              decoding="async"
              onClick={() => setPreviewImageUrl(imageUrl)}
              style={{ cursor: "zoom-in" }}
            />
          ) : (
            <Icon name="image" />
          )}
        </div>

        <div className="ui-media-body">
          <span className="ui-media-hint">
            {isUploading
              ? "جاري معالجة ورفع الصورة..."
              : hasImage
                ? "اسحب صورة جديدة هنا لاستبدالها."
                : "اسحب الصورة هنا أو استخدم الأزرار أدناه."}
          </span>
          {recommendedSize && !isUploading && (
            <span className="cms-media-rec">الأبعاد الموصى بها: {recommendedSize}</span>
          )}

          <div className="ui-media-actions">
            <span className="ui-media-btn is-upload">
              <Icon name="upload" />
              <span>رفع</span>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => handleImageUpload(e, fieldKey)}
                disabled={isUploading}
                className="ui-media-file"
                aria-label={`رفع ${label}`}
              />
            </span>

            <button
              type="button"
              onClick={() => openMediaSelector(fieldKey)}
              disabled={isUploading}
              className="ui-media-btn"
            >
              <Icon name="photo_library" />
              <span>من المكتبة</span>
            </button>

            {hasImage && (
              <>
                <button
                  type="button"
                  onClick={() => setPreviewImageUrl(imageUrl)}
                  className="ui-media-btn"
                  title="عرض الصورة بالحجم الكامل"
                >
                  <Icon name="visibility" />
                  <span>عرض</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteImage(fieldKey)}
                  disabled={isUploading || isSaving}
                  className="ui-media-btn is-danger"
                  title="حذف الصورة"
                >
                  <Icon name="delete" />
                  <span>حذف</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

/* The eye that turns one part of a card off, for the parts that are lists
   rather than single fields.
 *
 * `InputField` carries its own copy of this for the text rows it renders. The
 * services table, the note and the features are not text rows, so they need the
 * same control standing on its own — same key convention (`<key>_active`), same
 * "absent means shown" reading, so the page needs no new rule to honour it. */
const SectionVisibility = ({ fieldKey, title }: { fieldKey: string; title: string }) => {
  const { currentContent, setContent } = React.useContext(CMSContext);
  const shown = currentContent[visibilityKey(fieldKey)] !== "false";

  return (
    <button
      type="button"
      className={`cms-visibility-toggle${shown ? "" : " is-hidden"}`}
      onClick={() => setContent(visibilityKey(fieldKey), shown ? "false" : "true")}
      aria-pressed={!shown}
      title={shown ? `إخفاء ${title} من الصفحة` : `إظهار ${title} في الصفحة`}
    >
      <Icon name={shown ? "visibility" : "visibility_off"} />
      <span>{shown ? "ظاهر" : "مخفي"}</span>
    </button>
  );
};

/* What an unnamed plan card is called until the coach names it.
 *
 * It used to be the card's id — "الخطة 8" for `card8` — which is a number the
 * coach has no reason to know and every reason to misread: a deleted plan's
 * number is never handed out again, so a coach with five plans could be looking
 * at "الخطة 8" and reasonably conclude something was broken.
 *
 * Its position in the row instead, which is the thing actually on the screen.
 * The offers tab beside this one already names its three cards this way.
 *
 * The id keeps doing the work it is good at, out of sight: it is what the plan
 * is stored under and what a subscriber's profile records. Only the label
 * changes. */
const PLAN_POSITION_NAMES = [
  "الأولى", "الثانية", "الثالثة", "الرابعة", "الخامسة",
  "السادسة", "السابعة", "الثامنة", "التاسعة", "العاشرة",
];

const planPlaceholderName = (index: number) =>
  index < PLAN_POSITION_NAMES.length
    ? `الخطة ${PLAN_POSITION_NAMES[index]}`
    : `الخطة ${index + 1}`;

/* A row of editor cards that scrolls, with a button at each end.
 *
 * The plans are a list the coach adds to, and the grid answered a fifth card by
 * wrapping it onto a second row — which on this screen means a card as tall as
 * the pane appearing below the fold, with nothing to say it is there. The cards
 * keep their width and the row scrolls instead.
 *
 * The buttons sit above the row rather than beside it, which is the one thing
 * this differs from the same control on the landing page. An editor card is as
 * tall as the fields it holds, so a button centred on it would be halfway down
 * the page and out of sight; above the row it is where the eye already is.
 *
 * No fade at the edges. The landing page softens its cut because a visitor is
 * looking at a finished thing; here a card sliced by the edge is a card the
 * coach can still see the fields of, and dimming it would only make it harder
 * to read.
 */
const CardScroller = ({ children }: { children: React.ReactNode }) => {
  const rowRef = React.useRef<HTMLDivElement | null>(null);
  const [state, setState] = React.useState({ scrollable: false, atStart: true, atEnd: true });

  /* Right-to-left, and the two conventions browsers have used for a scroller in
     that direction disagree about where the start edge is — one counts down
     into negatives, the other down from the maximum. Both are read into the
     same "distance from the beginning". */
  const startOf = (el: HTMLElement) => {
    const max = el.scrollWidth - el.clientWidth;
    if (getComputedStyle(el).direction !== "rtl") return el.scrollLeft;
    return el.scrollLeft <= 0 ? -el.scrollLeft : max - el.scrollLeft;
  };

  React.useEffect(() => {
    const el = rowRef.current;
    if (!el) return;

    const measure = () => {
      const max = el.scrollWidth - el.clientWidth;
      const start = startOf(el);
      setState({ scrollable: max > 2, atStart: start <= 1, atEnd: start >= max - 1 });
    };

    measure();
    el.addEventListener("scroll", measure, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    /* The number of cards changes as the coach adds and removes plans, and a
       child changing does not resize the row itself. */
    const children = new MutationObserver(measure);
    children.observe(el, { childList: true });

    return () => {
      el.removeEventListener("scroll", measure);
      observer.disconnect();
      children.disconnect();
    };
  }, []);

  const scrollBy = (direction: 1 | -1) => {
    const el = rowRef.current;
    if (!el) return;
    const card = el.querySelector<HTMLElement>(".cms-pricing-card");
    const step = card ? card.getBoundingClientRect().width + 14 : el.clientWidth;
    const physical = getComputedStyle(el).direction === "rtl" ? -direction : direction;
    el.scrollBy({ left: physical * step, behavior: "smooth" });
  };

  /* A card that has just been added is brought into view.
   *
   * Without this, "إضافة خطة جديدة" appears to do nothing: the new card goes on
   * the end of the row, the row is already full, and the view stays where it
   * was. The coach presses the button, the page does not change, and the only
   * hint that anything happened is a scrollbar that was probably there already.
   *
   * Keyed on the count growing rather than on any change, so deleting a card or
   * reordering the row leaves the view where the coach put it. */
  const count = React.Children.count(children);
  const previousCount = React.useRef(count);

  React.useEffect(() => {
    const el = rowRef.current;
    if (el && count > previousCount.current) {
      /* `inline: "end"` reaches the far edge whichever way the row runs, and
         `block: "nearest"` keeps it from scrolling the page vertically to a
         card that is already on screen. */
      el.lastElementChild?.scrollIntoView({ behavior: "smooth", inline: "end", block: "nearest" });
    }
    previousCount.current = count;
  }, [count]);

  return (
    <div className="cms-scroller">
      <div className="cms-scroll-controls" hidden={!state.scrollable}>
        <button
          type="button"
          className="cms-row-btn"
          onClick={() => scrollBy(-1)}
          disabled={state.atStart}
          title="السابق"
          aria-label="عرض البطاقات السابقة"
        >
          ›
        </button>
        <button
          type="button"
          className="cms-row-btn"
          onClick={() => scrollBy(1)}
          disabled={state.atEnd}
          title="التالي"
          aria-label="عرض البطاقات التالية"
        >
          ‹
        </button>
      </div>
      <div className="cms-pricing-grid cms-pricing-grid--scroll" ref={rowRef}>
        {children}
      </div>
    </div>
  );
};

/* One card's services, note and features — the three parts whose length the
   coach decides.
 *
 * These were fixed fields: two or three price rows and exactly three features,
 * decided in the markup of both this screen and the page. The panel and the
 * page disagreed about how many, which is how the second plan came to render a
 * third price nothing here could edit.
 *
 * Reading goes through `planCardFrom`, so a card still stored as numbered keys
 * opens with exactly the rows the page is showing — including the ones that
 * come from the shared defaults rather than from the database. That matters
 * more than it looks: two of the offer cards have nothing of their own stored,
 * and an editor that read only the saved row would have opened them empty and
 * then saved that emptiness over live content.
 *
 * Writing always produces the list shape. The first save of any card is its
 * migration; the numbered keys it came from are left where they are, read by
 * nothing, rather than deleted underneath a page that may still be open. */
const CardListsEditor = ({ prefix, allowWas }: { prefix: string; allowWas: boolean }) => {
  const { currentContent, setContent } = React.useContext(CMSContext);
  const card = planCardFrom(currentContent as JsonRecord, prefix, CARD_LIST_DEFAULTS);
  const { services, features } = card;

  const writeServices = (rows: PlanRow[]) => setContent(`${prefix}_services`, rows);
  const writeFeatures = (list: string[]) => setContent(`${prefix}_features`, list);

  /* Swap with the neighbour, or do nothing at either end. */
  function moved<T>(list: T[], index: number, direction: 1 | -1): T[] {
    const target = index + direction;
    if (target < 0 || target >= list.length) return list;
    const next = [...list];
    next[index] = list[target];
    next[target] = list[index];
    return next;
  }

  const patchRow = (index: number, patch: Partial<PlanRow>) =>
    writeServices(services.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  const rowActions = (index: number, list: unknown[], onMove: (d: 1 | -1) => void, onDelete: () => void) => (
    <div className="cms-list-actions">
      <button type="button" className="cms-row-btn" onClick={() => onMove(-1)} disabled={index === 0} title="تحريك لأعلى" aria-label="تحريك لأعلى">↑</button>
      <button type="button" className="cms-row-btn" onClick={() => onMove(1)} disabled={index === list.length - 1} title="تحريك لأسفل" aria-label="تحريك لأسفل">↓</button>
      <button type="button" className="cms-row-btn is-danger" onClick={onDelete} title="حذف السطر" aria-label="حذف السطر">
        <Icon name="delete" />
      </button>
    </div>
  );

  return (
    <>
      <div className="cms-card-divider">
        <div className="cms-label-row">
          <label className="cms-label">خدمات الخطة والأسعار</label>
          <SectionVisibility fieldKey={`${prefix}_services`} title="جدول الخدمات" />
        </div>

        {services.length === 0 ? (
          <p className="cms-empty">لا توجد خدمات — أضف السطر الأول.</p>
        ) : (
          services.map((row, i) => (
            <div className="cms-list-row" key={i}>
              <div className={allowWas ? "cms-price-row is-triple" : "cms-price-row"}>
                <div className="cms-form-group">
                  <input
                    type="text"
                    className="cms-input"
                    dir="rtl"
                    value={row.label}
                    placeholder="اسم الخدمة"
                    onChange={(e) => patchRow(i, { label: e.target.value })}
                    aria-label={`اسم الخدمة ${i + 1}`}
                  />
                </div>
                <div className="cms-form-group">
                  <input
                    type="text"
                    className="cms-input"
                    dir="rtl"
                    value={row.value}
                    placeholder="السعر"
                    onChange={(e) => patchRow(i, { value: e.target.value })}
                    aria-label={`سعر الخدمة ${i + 1}`}
                  />
                </div>
                {allowWas && (
                  <div className="cms-form-group">
                    <input
                      type="text"
                      className="cms-input"
                      dir="rtl"
                      value={row.was ?? ""}
                      placeholder="قبل الخصم (اختياري)"
                      onChange={(e) => patchRow(i, { was: e.target.value })}
                      aria-label={`السعر قبل الخصم للخدمة ${i + 1}`}
                    />
                  </div>
                )}
              </div>
              <div className="cms-list-actions">
                {/* The coloured figure. It used to be whichever row came first,
                    so nothing could emphasise a second price or leave a card
                    with none emphasised at all. */}
                <button
                  type="button"
                  className={`cms-row-btn${row.highlight ? " is-on" : ""}`}
                  onClick={() => patchRow(i, { highlight: !row.highlight })}
                  aria-pressed={Boolean(row.highlight)}
                  title={row.highlight ? "إلغاء تمييز السعر" : "تمييز السعر بلون بارز"}
                  aria-label="تمييز السعر"
                >
                  <Icon name="bolt" />
                </button>
                <button type="button" className="cms-row-btn" onClick={() => writeServices(moved(services, i, -1))} disabled={i === 0} title="تحريك لأعلى" aria-label="تحريك لأعلى">↑</button>
                <button type="button" className="cms-row-btn" onClick={() => writeServices(moved(services, i, 1))} disabled={i === services.length - 1} title="تحريك لأسفل" aria-label="تحريك لأسفل">↓</button>
                <button type="button" className="cms-row-btn is-danger" onClick={() => writeServices(services.filter((_, k) => k !== i))} title="حذف السطر" aria-label="حذف السطر">
                  <Icon name="delete" />
                </button>
              </div>
            </div>
          ))
        )}

        <button
          type="button"
          className="cms-btn-secondary"
          onClick={() => writeServices([...services, { label: "", value: "" }])}
          disabled={services.length >= MAX_CARD_ROWS}
          title={services.length >= MAX_CARD_ROWS ? `الحد الأقصى ${MAX_CARD_ROWS} أسطر` : "إضافة سطر خدمة"}
        >
          <Icon name="add" />
          <span>إضافة سطر</span>
        </button>
      </div>

      <div className="cms-card-divider">
        <div className="cms-label-row">
          <label className="cms-label">ملاحظة بارزة</label>
          <SectionVisibility fieldKey={`${prefix}_note`} title="الملاحظة" />
        </div>
        <textarea
          className="cms-textarea"
          rows={2}
          dir="rtl"
          value={typeof currentContent[`${prefix}_note`] === "string" ? (currentContent[`${prefix}_note`] as string) : card.note}
          placeholder="تظهر في صندوق بارز أسفل الأسعار — اتركها فارغة لإخفائها"
          onChange={(e) => setContent(`${prefix}_note`, e.target.value)}
        />
      </div>

      <div className="cms-card-divider">
        <div className="cms-label-row">
          <label className="cms-label">مميزات الخطة</label>
          <SectionVisibility fieldKey={`${prefix}_features`} title="المميزات" />
        </div>

        {features.length === 0 ? (
          <p className="cms-empty">لا توجد مميزات — أضف الأولى.</p>
        ) : (
          <div className="cms-feature-list">
            {features.map((feature, i) => (
              <div className="cms-list-row" key={i}>
                <div className="cms-form-group" style={{ marginBottom: 0, flex: 1 }}>
                  <input
                    type="text"
                    className="cms-input"
                    dir="rtl"
                    value={feature}
                    placeholder={`الميزة ${i + 1}`}
                    onChange={(e) => writeFeatures(features.map((f, k) => (k === i ? e.target.value : f)))}
                    aria-label={`الميزة ${i + 1}`}
                  />
                </div>
                {rowActions(
                  i,
                  features,
                  (d) => writeFeatures(moved(features, i, d)),
                  () => writeFeatures(features.filter((_, k) => k !== i)),
                )}
              </div>
            ))}
          </div>
        )}

        <button
          type="button"
          className="cms-btn-secondary"
          onClick={() => writeFeatures([...features, ""])}
          disabled={features.length >= MAX_CARD_ROWS}
          title={features.length >= MAX_CARD_ROWS ? `الحد الأقصى ${MAX_CARD_ROWS} مميزات` : "إضافة ميزة"}
        >
          <Icon name="add" />
          <span>إضافة ميزة</span>
        </button>
      </div>
    </>
  );
};

/** How many pictures one result may carry. */
const MAX_TESTIMONIAL_IMAGES = 10;

const TestimonialsEditor = () => {
  const { currentContent, setContent, processAndUploadImage, handleSave, isSaving } = React.useContext(CMSContext);
  const [expandedIndex, setExpandedIndex] = React.useState<number | null>(null);

  const testimonials: Testimonial[] = Array.isArray(currentContent.testimonials) ? currentContent.testimonials : [];

  const updateTestimonial = (index: number, key: keyof Testimonial, value: string) => {
    const updated = [...testimonials];
    updated[index] = { ...updated[index], [key]: value };
    setContent("testimonials", updated);
  };

  const patchTestimonial = (index: number, patch: Partial<Testimonial>) => {
    const updated = [...testimonials];
    updated[index] = { ...updated[index], ...patch };
    setContent("testimonials", updated);
  };

  /* An image result saved before `images` existed keeps its picture in
     `media_url`. The first change to its pictures moves it into the list, so
     the address is not left where a clip is expected. */
  const imagesPatch = (t: Testimonial, images: string[]): Partial<Testimonial> => ({
    images,
    ...(t.type === "image" && !Array.isArray(t.images) ? { media_url: "" } : {}),
  });

  const moveImage = (index: number, from: number, dir: 1 | -1) => {
    const images = testimonialImages(testimonials[index]);
    const to = from + dir;
    if (to < 0 || to >= images.length) return;
    [images[from], images[to]] = [images[to], images[from]];
    patchTestimonial(index, imagesPatch(testimonials[index], images));
  };

  const removeImage = (index: number, at: number) => {
    const images = testimonialImages(testimonials[index]).filter((_, i) => i !== at);
    patchTestimonial(index, imagesPatch(testimonials[index], images));
  };

  /* One after another, and written once at the end: the upload window covers
     the page meanwhile, so nothing else is edited in between. A file that is
     refused says so there and the rest still go in. */
  const handleImagesUpload = async (e: React.ChangeEvent<HTMLInputElement>, index: number) => {
    const input = e.target;
    const current = testimonialImages(testimonials[index]);
    const chosen = Array.from(input.files ?? []);
    const picked = chosen.slice(0, MAX_TESTIMONIAL_IMAGES - current.length);
    if (picked.length < chosen.length) {
      toast.error(`الحد الأقصى ${MAX_TESTIMONIAL_IMAGES} صور لكل نتيجة`);
    }

    const added: string[] = [];
    for (const file of picked) {
      const url = await processAndUploadImage(file);
      if (url) added.push(url);
    }
    if (added.length > 0) {
      patchTestimonial(index, imagesPatch(testimonials[index], [...current, ...added]));
    }
    input.value = "";
  };

  const handlePosterUpload = async (e: React.ChangeEvent<HTMLInputElement>, index: number) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    const url = await processAndUploadImage(file);
    if (url) patchTestimonial(index, { poster_url: url });
    input.value = "";
  };

  const addTestimonial = () => {
    setContent("testimonials", [{ type: "text", text: "", author_name: "", author_role: "", media_url: "" }, ...testimonials]);
    setExpandedIndex(0);
  };

  const removeTestimonial = (index: number) => {
    const updated = testimonials.filter((_, i) => i !== index);
    setContent("testimonials", updated);
    if (expandedIndex === index) setExpandedIndex(null);
  };

  const moveTestimonial = (index: number, dir: 1 | -1) => {
    if (index + dir < 0 || index + dir >= testimonials.length) return;
    const updated = [...testimonials];
    const temp = updated[index];
    updated[index] = updated[index + dir];
    updated[index + dir] = temp;
    setContent("testimonials", updated);

    if (expandedIndex === index) setExpandedIndex(index + dir);
    else if (expandedIndex === index + dir) setExpandedIndex(index);
  };

  const handleMediaUpload = async (e: React.ChangeEvent<HTMLInputElement>, index: number) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const file = e.target.files[0];
    if (processAndUploadImage) {
      const url = await processAndUploadImage(file);
      if (url) {
        updateTestimonial(index, "media_url", url);
      }
    }
    e.target.value = '';
  };

  return (
    <div className="cms-section-card">
      <div className="cms-media-head">
        <div className="cms-media-head-text">
          <h3 className="cms-card-title">نتائج المشتركين</h3>
          <p className="cms-media-info">إدارة النتائج وقصص النجاح التي تظهر في الصفحة الرئيسية.</p>
        </div>
        <button type="button" onClick={addTestimonial} className="cms-btn-primary">
          <Icon name="add" />
          <span>إضافة نتيجة جديدة</span>
        </button>
      </div>

      {testimonials.length === 0 ? (
        <p className="cms-empty">لا توجد نتائج مضافة حالياً. سيتم عرض الأمثلة الافتراضية في الموقع.</p>
      ) : (
        <div className="cms-testimonial-list">
          {testimonials.map((t, idx) => {
            const isExpanded = expandedIndex === idx;

            return (
              <div key={idx} className={`cms-testimonial${isExpanded ? " is-open" : ""}`}>

                {/* Accordion Header */}
                <div
                  onClick={() => setExpandedIndex(isExpanded ? null : idx)}
                  className="cms-testimonial-head"
                >
                  <div className="cms-testimonial-id">
                    <div className="cms-testimonial-num">{idx + 1}</div>
                    <div style={{ minWidth: 0 }}>
                      <div className="cms-testimonial-name">{t.author_name || "نتيجة جديدة (بدون اسم)"}</div>
                      <div className="cms-testimonial-meta">
                        النوع: {t.type === 'text' ? 'نص فقط' : t.type === 'image' ? 'صورة' : t.type === 'video' ? 'فيديو' : 'صوت'}
                      </div>
                    </div>
                  </div>

                  <div className="cms-testimonial-actions" onClick={e => e.stopPropagation()}>
                    <button type="button" onClick={() => moveTestimonial(idx, -1)} disabled={idx === 0} className="cms-row-btn" title="تحريك لأعلى" aria-label="تحريك لأعلى">↑</button>
                    <button type="button" onClick={() => moveTestimonial(idx, 1)} disabled={idx === testimonials.length - 1} className="cms-row-btn" title="تحريك لأسفل" aria-label="تحريك لأسفل">↓</button>
                    <button type="button" onClick={() => removeTestimonial(idx)} className="cms-row-btn is-danger">حذف</button>
                    <Icon name={isExpanded ? "expand_less" : "expand_more"} style={{ color: "var(--text-muted)" }} />
                  </div>
                </div>

                {/* Accordion Body */}
                {isExpanded && (
                  <div className="cms-testimonial-body">
                    <div className="ui-grid-2">
                      <div className="cms-form-group">
                        <label className="cms-label">النوع</label>
                        <CustomSelect
                          value={t.type || "text"}
                          onChange={(v) => patchTestimonial(idx, { ...imagesPatch(t, testimonialImages(t)), type: v })}
                          options={[
                            { value: "text", label: "نص فقط" },
                            { value: "image", label: "صور + نص" },
                            { value: "audio", label: "مقطع صوتي + نص" },
                            { value: "video", label: "مقطع فيديو + نص" },
                          ]}
                        />
                      </div>
                      <div className="cms-form-group">
                        <label className="cms-label">اسم المشترك</label>
                        <input type="text" value={t.author_name || ""} onChange={(e) => updateTestimonial(idx, "author_name", e.target.value)} className="cms-input" placeholder="مثال: أحمد علي" />
                      </div>
                    </div>

                    <div className="cms-form-group" style={{ marginBottom: 0 }}>
                      <label className="cms-label">الخطة المشترك بها</label>
                      <CustomSelect
                        value={t.author_role || ""}
                        onChange={(v) => updateTestimonial(idx, "author_role", v)}
                        placeholder="-- اختر الخطة --"
                        options={[
                          /* The empty row is kept as a real option, not just as
                             the placeholder, so the coach can clear a plan they
                             set by mistake — which the native <select> allowed. */
                          { value: "", label: "-- اختر الخطة --" },
                          ...[
                            currentContent.card1_badge || "خطة ذاتية التوجيه",
                            currentContent.card2_badge || "خطة المتابعة الأسبوعية",
                            currentContent.card3_badge || "خطة المتابعة اليومية",
                          ].map((badge) => ({
                            value: `مشترك في ${badge}`,
                            label: `مشترك في ${badge}`,
                          })),
                        ]}
                      />
                    </div>

                    {t.type !== "text" && t.type !== "image" && (
                      <div className="cms-testimonial-media">
                        <label className="cms-label">{t.type === "video" ? "ملف الفيديو" : "المقطع الصوتي"}</label>
                        <div className="cms-media-url-row">
                          <input type="text" value={t.media_url || ""} onChange={(e) => updateTestimonial(idx, "media_url", e.target.value)} className="cms-input" placeholder="رابط الملف المباشر..." dir="ltr" />
                          <span className="ui-media-btn is-upload">
                            <Icon name="upload" />
                            <span>رفع ملف</span>
                            <input
                              type="file"
                              accept={t.type === "video" ? "video/*" : "audio/*"}
                              onChange={(e) => handleMediaUpload(e, idx)}
                              className="ui-media-file"
                              aria-label="رفع ملف الوسائط"
                            />
                          </span>
                        </div>
                        {t.media_url && (
                          <div className="cms-media-preview">
                            {t.type === "video" && <video src={t.media_url} controls preload="none" />}
                            {t.type === "audio" && <audio src={t.media_url} controls />}
                          </div>
                        )}
                      </div>
                    )}

                    {t.type === "video" && (
                      <div className="cms-testimonial-media">
                        <label className="cms-label">صورة الكفر (اختياري) — تظهر قبل تشغيل الفيديو</label>
                        <div className="cms-media-url-row">
                          <span className="ui-media-btn is-upload">
                            <Icon name="upload" />
                            <span>{hasRealImage(t.poster_url) ? "تغيير الكفر" : "رفع كفر"}</span>
                            <input
                              type="file"
                              accept="image/*"
                              onChange={(e) => handlePosterUpload(e, idx)}
                              className="ui-media-file"
                              aria-label="رفع صورة كفر الفيديو"
                            />
                          </span>
                          {hasRealImage(t.poster_url) && (
                            <button type="button" onClick={() => patchTestimonial(idx, { poster_url: "" })} className="cms-row-btn is-danger">إزالة الكفر</button>
                          )}
                        </div>
                        {hasRealImage(t.poster_url) && (
                          <div className="cms-media-preview">
                            <img src={previewSrc(t.poster_url, 384)} alt="كفر الفيديو" loading="lazy" decoding="async" />
                          </div>
                        )}
                      </div>
                    )}

                    {(t.type === "image" || t.type === "audio") && (() => {
                      const images = testimonialImages(t);
                      return (
                        <div className="cms-testimonial-media">
                          <label className="cms-label">
                            {t.type === "audio" ? "صور المقطع الصوتي (اختياري)" : "الصور"} — {images.length} من {MAX_TESTIMONIAL_IMAGES}
                          </label>
                          {images.length > 0 && (
                            <div className="cms-testimonial-images">
                              {images.map((src, i) => (
                                <div key={`${src}-${i}`} className="cms-testimonial-image">
                                  <img src={previewSrc(src, 256)} alt={`الصورة ${i + 1}`} loading="lazy" decoding="async" />
                                  <div className="cms-testimonial-image-tools">
                                    <button type="button" onClick={() => moveImage(idx, i, -1)} disabled={i === 0} className="cms-row-btn" title="تقديم الصورة" aria-label={`تقديم الصورة ${i + 1}`}>
                                      <Icon name="chevron_right" />
                                    </button>
                                    <button type="button" onClick={() => moveImage(idx, i, 1)} disabled={i === images.length - 1} className="cms-row-btn" title="تأخير الصورة" aria-label={`تأخير الصورة ${i + 1}`}>
                                      <Icon name="chevron_left" />
                                    </button>
                                    <button type="button" onClick={() => removeImage(idx, i)} className="cms-row-btn is-danger" title="إزالة الصورة" aria-label={`إزالة الصورة ${i + 1}`}>
                                      <Icon name="delete" />
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                          {images.length < MAX_TESTIMONIAL_IMAGES && (
                            <div className="cms-media-url-row">
                              <span className="ui-media-btn is-upload">
                                <Icon name="upload" />
                                <span>رفع صور</span>
                                <input
                                  type="file"
                                  accept="image/*"
                                  multiple
                                  onChange={(e) => handleImagesUpload(e, idx)}
                                  className="ui-media-file"
                                  aria-label="رفع صور النتيجة"
                                />
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    <div className="cms-form-group" style={{ marginBottom: 0 }}>
                      <label className="cms-label">نص النتيجة</label>
                      <textarea
                        value={t.text || ""}
                        onChange={(e) => updateTestimonial(idx, "text", e.target.value)}
                        className="cms-textarea"
                        rows={3}
                        placeholder="اكتب قصة نجاح أو نتيجة المشترك هنا..."
                      />
                    </div>

                    <div className="cms-testimonial-save">
                      <button type="button" onClick={handleSave} disabled={isSaving} className="cms-btn-primary">
                        {isSaving ? (
                          <>
                            <div className="cms-spinner ui-spinner--inline" style={{ width: 14, height: 14, borderWidth: 2 }} />
                            <span>جاري الحفظ...</span>
                          </>
                        ) : (
                          <>
                            <Icon name="save" />
                            <span>حفظ التعديلات والنشر</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

const TABS = [
  { id: "hero", label: "الرئيسية (Hero)" },
  { id: "coach", label: "قسم المدرب" },
  { id: "membership", label: "الخطط والاشتراكات" },
  { id: "testimonials", label: "نتائج المشتركين" },
  { id: "contact", label: "معلومات التواصل" },
  { id: "storepromo", label: "قسم المتجر" },
  { id: "login", label: "صفحة الدخول" },
  /* Two different things used to answer to "العروض": this tab, which
     edits the promotional pop-up, and the offers *section* on the
     landing page — thirty-eight fields with no editor at all. The
     label now says which is which, and the section has its own. */
  { id: "offercards", label: "بطاقات العروض الخاصة" },
  { id: "offers", label: "النافذة الترويجية" },
  { id: "visibility", label: "اخفاء واظهار الاقسام" },
  { id: "media", label: "مكتبة الوسائط" }
] satisfies { id: string; label: string }[];

/* Which tab edits which section of the page, both ways: a pen in the frame
   opens the tab, and picking the tab scrolls the frame. The ids are the
   sections' own (`#home` is the hero). */
const TAB_OF_SECTION: Record<string, string> = {
  home: "hero",
  coach: "coach",
  testimonials: "testimonials",
  membership: "membership",
  offers: "offercards",
  contact: "contact",
  "store-promo": "storepromo",
};
const SECTION_OF_TAB: Record<string, string> = Object.fromEntries(
  Object.entries(TAB_OF_SECTION).map(([section, tab]) => [tab, section]),
);

/* The edited copy without a file the library has just deleted, or saving it
   would put the dead address back. The same rules as `scrub` in mediaActions,
   which did this to the stored copies. */
const withoutMedia = (value: unknown, url: string): unknown => {
  if (Array.isArray(value)) return value.filter((item) => item !== url).map((item) => withoutMedia(item, url));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      item === url ? (key === "media_url" || key === "poster_url" ? "" : PLACEHOLDER_IMAGE) : withoutMedia(item, url),
    ]),
  );
};

/* The widths the frame lays the page out at, then scales down to fit. A
   desktop at its real width rather than the leftover width beside the panel,
   which would show a tablet layout and call it the site. */
const FRAME_WIDTHS = { desktop: 1366, mobile: 390 } as const;

/** What the settings are drawn in: the page itself for "كل الإعدادات", a window
 *  over the framed site for the section or card a pen opened. */
function SettingsFrame({ page, children, ...modal }: { page: boolean } & React.ComponentProps<typeof AdminModal>) {
  if (page) return <div className="cms-settings-page">{children}</div>;
  return <AdminModal {...modal}>{children}</AdminModal>;
}

export default function AdminCMSClient({
  initialAr,
  publishedAr,
  canEdit = true,
  storeProducts = [],
}: {
  /** Where editing starts: the saved draft if there is one, else what is published. */
  initialAr: JsonRecord;
  /** What visitors see right now. */
  publishedAr?: JsonRecord;
  /** False for a staff member with view only: every field is read-only and
   *  there is nothing to save. */
  canEdit?: boolean;
  /** The store's active products, for the "قسم المتجر" tab's pickers. */
  storeProducts?: { slug: string; name: string }[];
}) {
  const [contentAr, setContentAr] = useState(initialAr);
  /* Snapshot of what is actually stored, so edits can be compared against it.
     Nothing tracked unsaved state before: switching tab or closing the tab
     discarded every pending edit without a word. */
  const [savedSnapshot, setSavedSnapshot] = useState(() => JSON.stringify(initialAr));
  /* What visitors are shown. `savedSnapshot` is what is stored — the draft
     when there is one — and the two differ exactly while a draft is waiting
     to be published. */
  const [publishedSnapshot, setPublishedSnapshot] = useState(() => JSON.stringify(publishedAr ?? initialAr));
  /* Compared as a whole rather than with a per-field flag: edits land in
     several nested shapes, and one snapshot cannot drift out of step with them
     the way a scattered set of flags would. */
  const isDirty = JSON.stringify(contentAr) !== savedSnapshot;
  /* Anything on this screen visitors do not yet have, saved or not. */
  const isUnpublished = JSON.stringify(contentAr) !== publishedSnapshot;
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [activeTab, setActiveTab] = useState("hero");
  /* The settings. A pen opens them in a window over the page, on one section or
     on one card (`card` is the prefix of that card's fields); "كل الإعدادات"
     puts them in the page's place with the tabs, for what has no place of its
     own on the page. */
  const [panel, setPanel] = useState<{ all: boolean; card: string | null } | null>(null);
  const focusCard = panel?.card ?? null;
  /* The screen opens on a choice between the page and all the settings; false
     until one of the two is picked. */
  const [entered, setEntered] = useState(false);

  const closePanel = () => {
    setPanel(null);
    /* That tab puts the sign-in screen in the frame; closing goes back to the
       page with the pens on it. */
    if (activeTab === "login") setActiveTab("hero");
  };

  /* The tab strip scrolls sideways with its scrollbar hidden, and it overflows
     on every screen narrower than 1920px — two of the ten tabs are off the end
     at 1366px, five at 768px, with nothing on screen saying so. These drive the
     arrows that make the hidden ones reachable, and go flat at each end so the
     strip says where it is. */
  const tabStripRef = useRef<HTMLDivElement>(null);
  const [tabScroll, setTabScroll] = useState({ start: false, end: false });

  const readTabScroll = useCallback(() => {
    const el = tabStripRef.current;
    if (!el) return;
    /* `scrollLeft` is negative in a right-to-left strip, so distance from each
       edge is taken as an absolute — the sign is the direction, not the amount. */
    const offset = Math.abs(el.scrollLeft);
    const max = el.scrollWidth - el.clientWidth;
    setTabScroll({ start: offset > 1, end: offset < max - 1 });
  }, []);

  useEffect(() => {
    readTabScroll();
    const el = tabStripRef.current;
    if (!el) return;
    el.addEventListener("scroll", readTabScroll, { passive: true });
    window.addEventListener("resize", readTabScroll);
    return () => {
      el.removeEventListener("scroll", readTabScroll);
      window.removeEventListener("resize", readTabScroll);
    };
  }, [readTabScroll, panel?.all]);

  const scrollTabs = (direction: 1 | -1) => {
    tabStripRef.current?.scrollBy({ left: direction * 240, behavior: "smooth" });
  };
  const [isSaving, setIsSaving] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [mediaLibrary, setMediaLibrary] = useState<{name: string, url: string}[]>([]);
  const [isLoadingMedia, setIsLoadingMedia] = useState(false);
  const [lastUploadUrl, setLastUploadUrl] = useState("");
  const previewWindowRef = React.useRef<Window | null>(null);

  /* The page itself, framed — see @/hooks/useInlineEditor for
     the half of this that runs inside it. */
  const frameRef = useRef<HTMLIFrameElement>(null);
  const frameBoxRef = useRef<HTMLDivElement>(null);
  const [frameDevice, setFrameDevice] = useState<keyof typeof FRAME_WIDTHS>("desktop");
  const [frameBox, setFrameBox] = useState({ width: 0, height: 0 });
  /* The latest draft, for the frame's "ready" message, which arrives outside
     any render. */
  const contentRef = useRef(initialAr);
  /* The field a click in the frame asked for. Stamped, so a second click on
     the same field marks it again. */
  const [locateField, setLocateField] = useState<{ key: string; at: number } | null>(null);

  useEffect(() => {
    const box = frameBoxRef.current;
    if (!box) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setFrameBox({ width, height });
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, [entered, panel?.all]);
  /* A `tabsRef` and a `scrollTabs` helper sat here to scroll the tab strip by
     250px at a time. Nothing held the ref and nothing called the helper — the
     arrow buttons they belonged to are not in this file — so both are removed.
     If the arrows come back, they come back with their own handler. */

  // Crop Modal States
  const [cropModalOpen, setCropModalOpen] = useState(false);
  const [cropImageSrc, setCropImageSrc] = useState<string | null>(null);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  /* The pixel rectangle the cropper reports back, and what the crop helper needs. */
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<CropArea | null>(null);
  const [cropFieldKey, setCropFieldKey] = useState<string | undefined>(undefined);
  const [cropAspect, setCropAspect] = useState<number | undefined>(undefined);
  /* Set only when the crop started from a picture already in the library, and
     holding that picture's address. It is what lets the field point back at the
     original instead of storing a second copy of it — see `handleConfirmCrop`.
     Null for a file being uploaded now, which has no address yet. */
  const [cropSourceUrl, setCropSourceUrl] = useState<string | null>(null);

  // Modal State
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [confirmAction, setConfirmAction] = useState<(() => void) | null>(null);
  const [confirmMessage, setConfirmMessage] = useState("");
  const [activeMediaSelectField, setActiveMediaSelectField] = useState<string | null>(null);

  /* Opens the home page as it will look once this draft is published.
   *
   * `/cms-preview` rather than `/?preview=true`: the preview is the coach's
   * screen and is gated as one, and giving it its own route is what lets it
   * render with the landing page's stylesheet alone and with the navigation a
   * signed-out visitor sees. See the page's own note.
   *
   * The sign-in screen has its own route now, `/cms-preview/login`, gated and
   * dressed the same way. It used to open the working `/login?preview=true` —
   * a live sign-in form with nothing to say it was a preview. */
  const handleOpenPreview = () => {
    let url = "/cms-preview";
    if (activeTab === "login") {
      url = "/cms-preview/login";
    } else if (activeTab === "contact") {
      url = "/cms-preview#contact";
    } else if (activeTab === "membership") {
      url = "/cms-preview#membership";
    } else if (activeTab === "coach") {
      url = "/cms-preview#coach";
    } else if (activeTab === "storepromo") {
      url = "/cms-preview#store-promo";
    }

    /* Written before the window opens so the draft is already there when the
       preview reads it on mount. Guarded for the same reason as the effect
       above: a full quota must not stop the preview from opening. */
    try {
      localStorage.setItem("cms_preview_data", JSON.stringify({ payload: contentAr }));
    } catch (error) {
      console.warn("Could not store the preview draft:", error);
    }

    previewWindowRef.current = window.open(url, "cms_preview");
    if (previewWindowRef.current) {
      previewWindowRef.current.focus();
    }
  };

  const loadMedia = async () => {
    setIsLoadingMedia(true);
    const { images } = await listImagesServer();
    setMediaLibrary(images);
    setIsLoadingMedia(false);
  };

  useEffect(() => {
    if (activeTab === "media") {
      loadMedia();
    }
  }, [activeTab]);

  /* Last line of defence: the browser's own confirmation when closing or
     reloading with edits that were never published. */
  useEffect(() => {
    if (!isDirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isDirty]);

  /* Publishing the draft to the preview, on a timer rather than on every change.
   *
   * `contentAr` changes on each keystroke, and this used to serialise the whole
   * document and write it to localStorage every time — a synchronous stringify
   * and a synchronous disk-backed write per character typed, which is exactly
   * the work that makes a long form feel like it is lagging behind the keyboard.
   * A quarter second of quiet is imperceptible to someone typing and collapses a
   * sentence's worth of writes into one.
   *
   * The write is also guarded now. localStorage throws when the origin's quota
   * is full, and an exception thrown from inside an effect with no handler takes
   * the editor down with it — losing the unsaved draft, which is the one thing
   * this feature exists to protect. */
  useEffect(() => {
    const timer = setTimeout(() => {
      const payload = JSON.stringify({ payload: contentAr });

      try {
        localStorage.setItem("cms_preview_data", payload);
      } catch (error) {
        console.warn("Could not store the preview draft:", error);
      }

      /* Addressed to this origin rather than "*". The preview is a window this
         page opened, but a window handle outlives what is loaded in it: if it
         is navigated elsewhere, a wildcard target hands the whole draft to
         whatever is there now. */
      if (previewWindowRef.current && !previewWindowRef.current.closed) {
        previewWindowRef.current.postMessage(
          { type: "CMS_PREVIEW", payload: contentAr },
          window.location.origin
        );
      }

      /* And the framed page, the same way. */
      frameRef.current?.contentWindow?.postMessage(
        { type: "CMS_PREVIEW", payload: contentAr },
        window.location.origin
      );
    }, 250);

    return () => clearTimeout(timer);
  }, [contentAr]);

  useEffect(() => {
    contentRef.current = contentAr;
  }, [contentAr]);

  /* What the framed page says. Read only from that frame, on this origin. */
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return;
      const frameWindow = frameRef.current?.contentWindow;
      if (!frameWindow || e.source !== frameWindow) return;
      const data = e.data;

      if (data?.type === "CMS_FRAME_READY") {
        /* The frame was drawn from what is stored; the edits made since go in
           now rather than on the next keystroke. */
        frameWindow.postMessage({ type: "CMS_PREVIEW", payload: contentRef.current }, window.location.origin);
      } else if (data?.type === "CMS_INLINE_EDIT") {
        if (!canEdit || typeof data.key !== "string" || !data.key || typeof data.value !== "string") return;
        setContentAr((prev: JsonRecord) => ({ ...prev, [data.key]: data.value }));
      } else if (data?.type === "CMS_INLINE_SELECT") {
        const tab = typeof data.section === "string" ? TAB_OF_SECTION[data.section] : undefined;
        if (tab) setActiveTab(tab);
        /* Text is written where it was clicked; only a pen or a photo opens
           the window. */
        if (tab && data.open === true) {
          setPanel({ all: false, card: typeof data.card === "string" ? data.card : null });
          if (typeof data.key === "string" && data.key) setLocateField({ key: data.key, at: Date.now() });
        }
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [canEdit]);

  /* Brings the field the coach clicked on into view and marks it for a moment.
     The window and this request are set in the same event, so they commit
     together and the row is already drawn when this runs. */
  useEffect(() => {
    if (!locateField) return;
    const row = document.querySelector<HTMLElement>(`.cms-content-pane [data-cms-field="${CSS.escape(locateField.key)}"]`);
    if (!row) return;
    row.scrollIntoView({ block: "center", behavior: "smooth" });
    row.classList.remove("is-located");
    void row.offsetWidth;
    row.classList.add("is-located");
    const timer = setTimeout(() => row.classList.remove("is-located"), 1600);
    return () => clearTimeout(timer);
  }, [locateField]);

  /* Picking a tab takes the framed page to its section. Only from the tab
     strip — a click on the page has already put the coach where they are. */
  const selectTab = (tab: string) => {
    setActiveTab(tab);
    const section = SECTION_OF_TAB[tab];
    if (section) {
      frameRef.current?.contentWindow?.postMessage({ type: "CMS_SCROLL_TO", id: section }, window.location.origin);
    }
  };

  /* Sent once the frame has loaded too. The home page asks for it itself, but
     the sign-in preview does not, and it reads its draft the same way. */
  const handleFrameLoad = () => {
    frameRef.current?.contentWindow?.postMessage({ type: "CMS_PREVIEW", payload: contentRef.current }, window.location.origin);
  };

  const currentContent = contentAr;
  /* Most fields are text, but `testimonials` is a list of records. The
     parameter said `string`, so every testimonial write cast itself to `any` to
     get past it — six casts to work around one signature that was too narrow
     for what the function already did. */
  const setContent = (key: string, value: string | Testimonial[] | PlanRow[] | string[]) => {
    setContentAr({ ...contentAr, [key]: value });
  };

  const handleSave = async () => {
    setIsSaving(true);
    const attempt = JSON.stringify(contentAr);
    const result = await saveLandingContent(contentAr);
    setIsSaving(false);
    if (result.success) {
      /* Marks exactly what was sent, so edits made while the request was in
         flight stay flagged as unsaved. */
      setSavedSnapshot(attempt);
      /* Publishing also cleared the stored draft, so what is stored and what
         is published are now the same thing. */
      setPublishedSnapshot(attempt);
      toast.success("تم حفظ المحتوى بنجاح!");
    } else {
      toast.error("حدث خطأ أثناء الحفظ.");
    }
  };

  /* Keeps the edits on the server without showing them to anyone. */
  const handleSaveDraft = async () => {
    setIsSavingDraft(true);
    const attempt = JSON.stringify(contentAr);
    const result = await saveLandingDraft(contentAr);
    setIsSavingDraft(false);
    if (result.success) {
      setSavedSnapshot(attempt);
      toast.success("تم حفظ المسودة — لم تُنشر للزبائن بعد.");
    } else {
      toast.error(result.error || "تعذّر حفظ المسودة.");
    }
  };

  /* Publishing is the one step visitors see, so it is asked about first. */
  const handlePublish = async () => {
    const go = await confirmDialog("سيظهر هذا التحديث لكل زوار الموقع فور النشر.", {
      title: "نشر التحديث للزبائن",
      confirmLabel: "نشر الآن",
      cancelLabel: "ليس الآن",
    });
    if (go) await handleSave();
  };

  /* Back to what visitors see, dropping the draft and any unsaved edits. */
  const handleDiscardDraft = async () => {
    const go = await confirmDialog("ستُحذف المسودة وكل التعديلات غير المنشورة، ويعود المحتوى كما يراه الزبائن الآن.", {
      title: "تجاهل التعديلات",
      confirmLabel: "تجاهل",
      cancelLabel: "إلغاء",
      danger: true,
    });
    if (!go) return;
    setIsSavingDraft(true);
    const result = await discardLandingDraft();
    setIsSavingDraft(false);
    if (result.success) {
      setContentAr(JSON.parse(publishedSnapshot));
      setSavedSnapshot(publishedSnapshot);
      toast.success("تمت العودة إلى المحتوى المنشور.");
    } else {
      toast.error(result.error || "تعذّر حذف المسودة.");
    }
  };

  /* Preparation and transfer both go through `uploadMediaWithProgress`, which
     reports into the upload window — the same window the trainees' attachments
     use. What stood here was a progress toast that counted from 50 to 90 on a
     300ms timer with no connection to the request: it read as a measurement and
     was not one, and it stopped at 90 however long the upload actually took.
     The compression rule itself is shared with the nutrition library, in
     `@/lib/imageUpload`. */
  const processAndUploadImage = async (imageFile: File, fieldKey?: string) => {
    setIsUploading(true);

    try {
      const url = await uploadMediaWithProgress(imageFile, { maxEdge: maxEdgeForField(fieldKey) });

      /* A refusal has already been named in the window, which stays open on a
         failure with the reason on the file it belongs to. */
      if (!url) return null;

      if (fieldKey) {
        setContentAr((prev: JsonRecord) => ({ ...prev, [fieldKey]: url }));
      }
      setMediaLibrary((prev) => [{ name: imageFile.name, url }, ...prev]);
      setLastUploadUrl(url);
      toast.success("تم رفع الملف بنجاح!");
      return url;
    } finally {
      setIsUploading(false);
    }
  };

  /* The fields whose crop has no ratio at all — the frame is dragged to
     whatever shape the coach wants. Only the hero, and only because it is asked
     for: its picture is painted `center/cover` across a full-bleed layer, so
     the page looks right whatever shape arrives and there is nothing for a
     ratio here to protect. The other fields land in boxes that do care, and
     they keep the ratios below. */
  const isFreeCropField = (key?: string) => key === "hero_bg_url";

  const getAspectForField = (key?: string) => {
    /* A plan's picture, whichever plan it belongs to.
     *
     * This was three cases — `card1_img_url` to `card3_img_url` — which was
     * right while there were exactly three plans and silently stopped being
     * right when they became a list: a fourth plan's picture matched nothing
     * here and was cropped freehand.
     *
     * Portrait rather than the square it used to ask for, because the picture
     * is no longer a band at the top of the card. It is the card's whole
     * background now, and a square crop of a tall card is a picture whose
     * middle is all that survives. 9/16 is the ratio the sign-in background
     * already uses in this table — a familiar frame to compose in, and
     * `object-fit: cover` takes care of the rest.
     *
     * Anchored, so `off_card1_img_url` does not match: the offers cards were
     * not asked to change and still crop the way they did. */
    if (key && /^card\d+_img_url$/.test(key)) return 9 / 16;

    switch(key) {
      case "hero_bg_url": return 16 / 9;
      case "coach_img_url":
      case "contact_img_url": return 4 / 5;
      case "login_bg_url": return 9 / 16;
      default: return undefined;
    }
  };

  /**
   * Longest edge to store for a field, in pixels.
   *
   * Sized from what each surface actually paints, doubled so it stays sharp on
   * a high-density screen, then rounded up to a round number:
   *
   *   hero_bg_url / login_bg_url  full-bleed behind the page — the one place a
   *                               wide desktop really can use the pixels.
   *   everything else             the widest of these is the membership card at
   *                               460 CSS pixels; the coach's portrait is 462.
   *
   * A field not named here is a media-library upload with no known home, so it
   * takes the shared default. */
  const maxEdgeForField = (key?: string) => {
    switch (key) {
      case "hero_bg_url":
      case "login_bg_url":
        return 1920;
      default:
        return DEFAULT_MAX_EDGE;
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>, fieldKey?: string) => {
    if (!e.target.files || e.target.files.length === 0) return;

    const imageFile = e.target.files[0];

    // If uploading directly to media library (no fieldKey), skip crop
    if (!fieldKey) {
      await processAndUploadImage(imageFile);
      e.target.value = '';
      return;
    }

    // Otherwise, open crop modal
    const reader = new FileReader();
    reader.addEventListener("load", () => {
      setCropImageSrc(reader.result?.toString() || null);
      setCropFieldKey(fieldKey);
      setCropAspect(getAspectForField(fieldKey));
      /* A file off the coach's disk. There is nothing in the bucket to point
         back at, so this one is stored however it is cropped. */
      setCropSourceUrl(null);
      setCropModalOpen(true);
      setCrop({ x: 0, y: 0 });
      setZoom(1);
    });
    reader.readAsDataURL(imageFile);
    e.target.value = '';
  };

  const onCropComplete = (_croppedArea: CropArea, croppedAreaPixels: CropArea) => {
    setCroppedAreaPixels(croppedAreaPixels);
  };

  const handleConfirmCrop = async () => {
    if (!cropImageSrc || !croppedAreaPixels) return;
    try {
      setCropModalOpen(false);

      /* A picture already in the library, taken whole, is used where it lies.
       *
       * Every selection from the library used to end here, be re-encoded and be
       * written to the bucket under a fresh name — `storageFilename` stamps
       * each upload with the clock and a uuid, so the same photograph chosen
       * for a second field became a second object, and the library filled with
       * copies of itself. Nothing was gained by it: the bytes were the same
       * ones already sitting at `cropSourceUrl`.
       *
       * Only when the frame still covers the whole picture, which is the case
       * this is about — the coach opened the library, picked a photograph and
       * changed nothing. A real crop is a different picture and is still
       * stored, because there is nothing to point at that holds it.
       *
       * The comparison is against the source's own pixels, which is the unit
       * `croppedAreaPixels` is already in, with a pixel or two of slack for the
       * rounding the cropper does. Slack in this direction only ever costs a
       * hair off an edge that was going to be kept anyway; being too eager
       * would silently ignore a crop, so the test stays tight. */
      if (cropSourceUrl && cropFieldKey) {
        const source = await createImage(cropImageSrc);
        const whole =
          Math.abs(croppedAreaPixels.x) <= 2 &&
          Math.abs(croppedAreaPixels.y) <= 2 &&
          Math.abs(croppedAreaPixels.width - source.naturalWidth) <= 2 &&
          Math.abs(croppedAreaPixels.height - source.naturalHeight) <= 2;

        if (whole) {
          setContentAr((prev: JsonRecord) => ({ ...prev, [cropFieldKey]: cropSourceUrl }));
          toast.success("تم استخدام الصورة من المكتبة دون تكرارها.");
          return;
        }
      }
      /* Resized here as well as during compression, and on purpose. The crop
         canvas is where the source photograph's own pixel scale enters; leaving
         it uncapped means building a 4000×4000 bitmap in memory and handing it
         to the compressor only to be thrown away — on a phone that alone is
         enough to end the tab. */
      const croppedImageFile = await getCroppedImg(
        cropImageSrc,
        croppedAreaPixels,
        0,
        { horizontal: false, vertical: false },
        maxEdgeForField(cropFieldKey)
      );
      if (croppedImageFile) {
        await processAndUploadImage(croppedImageFile, cropFieldKey);
      }
    } catch (e) {
      console.error(e);
      toast.error("حدث خطأ أثناء قص الصورة.");
    }
  };

  const handleDeleteImage = async (fieldKey: string) => {
    const urlToDelete = currentContent[fieldKey];
    if (!urlToDelete) return;

    setConfirmMessage("هل أنت متأكد من حذف هذه الصورة؟ سيتم إزالتها نهائياً من مساحة التخزين.");
    setConfirmAction(() => async () => {
      setIsUploading(true);
      const toastId = toast.loading("جاري حذف الصورة...");
      const success = await deleteImageServer(urlToDelete);
      setIsUploading(false);

      if (success) {
        if (fieldKey) {
          setContentAr((prev: JsonRecord) => ({ ...prev, [fieldKey]: PLACEHOLDER_IMAGE }));
        }
        if (activeTab === "media") {
          setMediaLibrary(mediaLibrary.filter(img => img.url !== urlToDelete));
        }
        toast.success("تم حذف الصورة بنجاح!", { id: toastId });
      } else {
        if (fieldKey) {
          setContentAr((prev: JsonRecord) => ({ ...prev, [fieldKey]: PLACEHOLDER_IMAGE }));
        }
        if (activeTab === "media") {
          setMediaLibrary(mediaLibrary.filter(img => img.url !== urlToDelete));
        }
        toast.error("تمت الإزالة من الواجهة. ملاحظة: قد تحتاج لمراجعة صلاحيات الحذف (DELETE) في Supabase.", { id: toastId, duration: 5000 });
      }
    });
    setShowConfirmModal(true);
  };

  /* The library deleted a file. The server took it out of what is stored; this
     takes it out of what is on screen, and out of the two snapshots, so the
     deletion itself does not read as an unsaved change. */
  const handleLibraryDeleted = (url: string) => {
    setMediaLibrary((prev) => prev.filter((img) => img.url !== url));
    setContentAr((prev: JsonRecord) => withoutMedia(prev, url) as JsonRecord);
    setSavedSnapshot((prev) => JSON.stringify(withoutMedia(JSON.parse(prev), url)));
    setPublishedSnapshot((prev) => JSON.stringify(withoutMedia(JSON.parse(prev), url)));
  };

  const openMediaSelector = (fieldKey: string) => {
    setActiveMediaSelectField(fieldKey);
    if (mediaLibrary.length === 0) {
      loadMedia();
    }
  };

  const handleSelectFromLibrary = async (url: string) => {
    if (activeMediaSelectField) {
      try {
        const toastId = toast.loading("جاري تجهيز الصورة...");
        const response = await fetch(url);
        const blob = await response.blob();
        const objectUrl = URL.createObjectURL(blob);

        toast.dismiss(toastId);

        setCropImageSrc(objectUrl);
        setCropFieldKey(activeMediaSelectField);
        setCropAspect(getAspectForField(activeMediaSelectField));
        /* Where this picture already lives. Kept so that choosing it and
           changing nothing can reuse it rather than store it twice. */
        setCropSourceUrl(url);
        setCropModalOpen(true);
        setCrop({ x: 0, y: 0 });
        setZoom(1);
        setActiveMediaSelectField(null);
      } catch (error) {
        console.error("Error loading image from library:", error);
        toast.error("فشل في تحميل الصورة، سيتم استخدامها مباشرة دون قص");
        setContentAr((prev: JsonRecord) => ({ ...prev, [activeMediaSelectField]: url }));
        setActiveMediaSelectField(null);
      }
    }
  };

  /* Two things were wrong with the one-liner this replaces.
   *
   * `navigator.clipboard` only exists in a secure context — HTTPS or localhost.
   * Over plain HTTP it is undefined, so the call threw a TypeError and the
   * button did nothing at all. In production the site is served over HTTPS and
   * this holds; it is not something to rely on without saying so.
   *
   * And `writeText` returns a promise. The success toast fired before it
   * settled, so a copy the browser refused — permission denied, or the document
   * not focused, which Safari does — still told the coach it had worked, and
   * they pasted whatever was in the clipboard before. */
  const handleCopyUrl = async (url: string) => {
    if (!navigator.clipboard?.writeText) {
      toast.error("النسخ غير متاح في هذا المتصفح — انسخ الرابط يدوياً");
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      toast.success("تم نسخ الرابط بنجاح!");
    } catch {
      toast.error("تعذّر النسخ — انسخ الرابط يدوياً");
    }
  };

  return (
    <CMSContext.Provider value={{ currentContent, setContent, isUploading, handleImageUpload, openMediaSelector, handleDeleteImage, isSaving, setPreviewImageUrl, processAndUploadImage, handleSave }}>
    <div className="cms-container">
      <AppToaster />

      {previewImageUrl && (
        <Overlay>
          <div className="cms-viewer" onClick={() => setPreviewImageUrl(null)}>
            <img src={previewSrc(previewImageUrl, 1200)} alt="معاينة" decoding="async" />
            <button type="button" className="cms-viewer-close" aria-label="إغلاق المعاينة">
              <Icon name="close" />
            </button>
          </div>
        </Overlay>
      )}

      {cropModalOpen && cropImageSrc && (
        <Overlay>
          <div className="cms-crop-overlay">
            <div className="cms-crop-stage">
              {/* The hero picks its own rectangle; every other field keeps the
                  cropper and its ratio. `FreeCropStage` reports the same
                  `{x, y, width, height}` in source pixels that `onCropComplete`
                  does, so `handleConfirmCrop` below cannot tell them apart. */}
              {isFreeCropField(cropFieldKey) ? (
                <FreeCropStage image={cropImageSrc} onChange={setCroppedAreaPixels} />
              ) : (
                <Cropper
                  image={cropImageSrc}
                  crop={crop}
                  zoom={zoom}
                  aspect={cropAspect}
                  onCropChange={setCrop}
                  onCropComplete={onCropComplete}
                  onZoomChange={setZoom}
                />
              )}
            </div>
            <div className="cms-crop-bar">
              <div className="cms-crop-hint">
                {isFreeCropField(cropFieldKey)
                  ? "اسحب أطراف الإطار لتحديد الجزء الذي تريده. لا توجد نسبة مفروضة."
                  : "قم بتحريك وتكبير الصورة لاقتطاع الجزء المناسب. المربع مقيد بالأبعاد الصحيحة."}
              </div>
              <div className="cms-crop-actions">
                <button type="button" onClick={() => setCropModalOpen(false)} className="cms-btn-secondary">
                  إلغاء
                </button>
                <button type="button" onClick={handleConfirmCrop} className="cms-btn-primary">
                  تأكيد وقص الصورة
                </button>
              </div>
            </div>
          </div>
        </Overlay>
      )}

        {!entered && (
        <div className="cms-entry">
          <h2 className="cms-header-title">محتوى الموقع</h2>
          <div className="cms-entry-options">
            <button type="button" className="ui-card cms-entry-option" onClick={() => setEntered(true)}>
              <span className="ui-icon-tile ui-icon-tile--lg"><Icon name="app_window" /></span>
              <span className="cms-entry-title">{canEdit ? "تعديل الموقع مباشرة" : "عرض الموقع"}</span>
              <span className="cms-entry-text">
                {canEdit
                  ? "يظهر الموقع أمامك، اضغط على أي نص أو صورة وعدّلها في مكانها."
                  : "يظهر الموقع أمامك بالمحتوى الحالي."}
              </span>
            </button>
            <button
              type="button"
              className="ui-card cms-entry-option"
              onClick={() => {
                setEntered(true);
                setPanel({ all: true, card: null });
              }}
            >
              <span className="ui-icon-tile ui-icon-tile--lg"><Icon name="settings" /></span>
              <span className="cms-entry-title">كل الإعدادات</span>
              <span className="cms-entry-text">
                كل الأقسام في مكان واحد، ومعها صفحة الدخول والنافذة الترويجية وإظهار الأقسام ومكتبة الوسائط.
              </span>
            </button>
          </div>
        </div>
        )}

        {/* The page itself, as it will be published, with the coach writing on
            it. Laid out at a real device width and scaled to fit the space,
            so a desktop is shown as a desktop. */}
        {entered && (
        <div className="cms-stage">
          <div className="cms-stage-bar">
            <div className="cms-stage-head">
              <h2 className="cms-header-title">{panel?.all ? "كل الإعدادات" : "محتوى الموقع"}</h2>
              <span className="cms-stage-hint">
                {panel?.all
                  ? "كل أقسام الموقع وإعداداته في مكان واحد."
                  : canEdit
                  ? "اضغط على أي نص واكتب مباشرة، أو على القلم لفتح الإعدادات."
                  : "هكذا يظهر الموقع بالمحتوى الحالي."}
              </span>
            </div>
            <div className="cms-stage-tools">
            {/* Three states, because there are three places an edit can be:
                only on this screen, saved as a draft, or in front of visitors. */}
            <div className="cms-footer-status">
              {isDirty ? (
                <span className="cms-dirty">تغييرات غير محفوظة</span>
              ) : isUnpublished ? (
                <span className="cms-draft">مسودة محفوظة — لم تُنشر بعد</span>
              ) : (
                <span className="cms-saved">
                  كل التغييرات منشورة
                </span>
              )}
              {canEdit && isUnpublished && (
                <button
                  type="button"
                  onClick={handleDiscardDraft}
                  disabled={isSaving || isSavingDraft || isUploading}
                  className="cms-btn-primary tone-danger"
                >
                  تجاهل التعديلات
                </button>
              )}
            </div>
            {panel?.all ? (
            <button type="button" onClick={closePanel} className="cms-btn-secondary">
              {canEdit ? "تعديل الموقع مباشرة" : "عرض الموقع"}
            </button>
            ) : (
            <>
            <button type="button" onClick={() => setPanel({ all: true, card: null })} className="cms-btn-secondary">
              كل الإعدادات
            </button>
              <div className="ui-segment" role="tablist" aria-label="حجم المعاينة">
                <button
                  type="button"
                  role="tab"
                  className="ui-tab"
                  aria-selected={frameDevice === "desktop"}
                  onClick={() => setFrameDevice("desktop")}
                >
                  كمبيوتر
                </button>
                <button
                  type="button"
                  role="tab"
                  className="ui-tab"
                  aria-selected={frameDevice === "mobile"}
                  onClick={() => setFrameDevice("mobile")}
                >
                  جوال
                </button>
              </div>
            </>
            )}
              <button
                type="button"
                onClick={handleOpenPreview}
                disabled={isSaving || isUploading}
                className="cms-btn-secondary"
              >
                فتح في نافذة مستقلة
              </button>
            {canEdit && (
            <button
              type="button"
              onClick={handleSaveDraft}
              /* Nothing new to keep when the screen matches what is stored. */
              disabled={isSaving || isSavingDraft || isUploading || !isDirty}
              className="cms-btn-secondary"
            >
              {isSavingDraft ? (
                <>
                  <div className="cms-spinner ui-spinner--inline" style={{ width: 16, height: 16 }}></div>
                  <span>جاري الحفظ...</span>
                </>
              ) : (
                <span>حفظ كمسودة</span>
              )}
            </button>
            )}

            {canEdit && (
            <button
              type="button"
              onClick={handlePublish}
              /* Nothing to publish when the screen matches what visitors see. */
              disabled={isSaving || isSavingDraft || isUploading || !isUnpublished}
              className="cms-btn-primary"
            >
              {isSaving ? (
                <>
                  <div className="cms-spinner ui-spinner--inline" style={{ width: 16, height: 16 }}></div>
                  <span>جاري النشر...</span>
                </>
              ) : (
                <>
                  <span>نشر للزبائن</span>
                </>
              )}
            </button>
            )}
            </div>
          </div>
      <SettingsFrame
        page={panel?.all === true}
        isOpen={panel !== null}
        onClose={closePanel}
        title={
          (focusCard && currentContent[`${focusCard}_badge`]) || TABS.find((tab) => tab.id === activeTab)?.label || ""
        }
        icon="edit"
        maxWidth={focusCard ? 640 : 1100}
        footer={
          <button type="button" className="cms-btn-primary" onClick={closePanel}>
            رجوع إلى الموقع
          </button>
        }
      >
            {panel?.all && (
            <div className="cms-tabs">
              <button
                type="button"
                className="cms-tab-nav"
                onClick={() => scrollTabs(1)}
                disabled={!tabScroll.start}
                aria-label="تمرير لليمين"
              >
                <Icon name="chevron_right" />
              </button>

            <div className="cms-sidebar" ref={tabStripRef}>
              {TABS.map(tab => (
                <button
                  key={tab.id}
                  onClick={() => selectTab(tab.id)}
                  className={`cms-tab-btn ${activeTab === tab.id ? "active" : ""}`}
                >
                    <span>{tab.label}</span>
                </button>
              ))}
            </div>

              <button
                type="button"
                className="cms-tab-nav"
                onClick={() => scrollTabs(-1)}
                disabled={!tabScroll.end}
                aria-label="تمرير لليسار"
              >
                <Icon name="chevron_left" />
              </button>
            </div>
            )}

          <div className="cms-content-pane">
            {!canEdit && (
              <p className="cms-readonly-note">
                <Icon name="visibility" />
                <span>وضع المشاهدة فقط — لا يمكنك تعديل محتوى الموقع.</span>
              </p>
            )}
            {/* One switch for every field, upload and delete below: a disabled
                fieldset disables each native control inside it. `contents` so
                it adds no box to the pane's layout. */}
            <fieldset disabled={!canEdit} style={{ display: "contents" }}>
            {activeTab === "visibility" && (
              <div className="cms-section-card">
                <h3 className="cms-card-title">
                  إدارة ظهور الأقسام
                </h3>
                <p className="cms-card-note">
                  قم بتفعيل أو إيقاف الأقسام التي تود عرضها في الصفحة الرئيسية.
                </p>
                {/* Seven switches in two columns of 40px rows. As a single column
                    of 16px-padded blocks they held ~360px to say five words
                    each. The keys and their `!== "false"` reading are
                    unchanged — only the row is. */}
                <div className="cms-switch-grid">
                  {([
                    { key: "section_coach_active", label: "قسم المدرب" },
                    { key: "section_membership_active", label: "الباقات والاشتراكات" },
                    { key: "section_testimonials_active", label: "نتائج المشتركين" },
                    { key: "section_offers_active", label: "العروض الخاصة" },
                    { key: "section_contact_active", label: "معلومات التواصل" },
                    { key: "section_store_active", label: "قسم المتجر" },
                    { key: "store_button_active", label: "زر المتجر في الواجهة الرئيسية" },
                  ] satisfies { key: string; label: string }[]).map(({ key, label }) => (
                    <div className="ui-switch-row" key={key}>
                      <Switch
                        checked={currentContent[key] !== "false"}
                        onChange={(checked) =>
                          setContentAr((prev: JsonRecord) => ({ ...prev, [key]: checked ? "true" : "false" }))
                        }
                        label={label}
                      />
                    </div>
                  ))}
                </div>
                {/* Outside the grid because it reads the other way: seasonal, so
                    off unless saved as "true", where the switches above are on
                    unless saved as "false". */}
                <div className="ui-switch-row">
                  <Switch
                    checked={currentContent.christmas_effect_active === "true"}
                    onChange={(checked) =>
                      setContentAr((prev: JsonRecord) => ({ ...prev, christmas_effect_active: checked ? "true" : "false" }))
                    }
                    label="تأثير الكريسماس (ثلج وزينة على الواجهة الرئيسية)"
                  />
                </div>
                <div className="ui-switch-row">
                  <Switch
                    checked={currentContent.distant_lights_active === "true"}
                    onChange={(checked) =>
                      setContentAr((prev: JsonRecord) => ({ ...prev, distant_lights_active: checked ? "true" : "false" }))
                    }
                    label="تأثير أضواء بعيدة (أضواء ناعمة وثلج على كامل الموقع، ويظهر بدل الكريسماس)"
                  />
                </div>
              </div>
            )}

            {/* The offers section on the landing page.
                Mirrors the subscriptions tab field for field, because the section
                itself is a copy of the subscriptions section — same markup, same
                classes, key names prefixed `off_`. Everything it renders was
                editable nowhere until now; the values came from literals in the
                page and could only be changed by editing the source. */}
            {activeTab === "offercards" && (
              <div className="cms-section-card">
                {!focusCard && (<>
                <h3 className="cms-card-title">
                  قسم العروض الخاصة
                </h3>
                <p className="cms-card-note">
                  البطاقات الثلاث التي تظهر في قسم «العروض الخاصة» على الصفحة الرئيسية.
                  لإظهار القسم أو إخفائه بالكامل استخدم تبويب «اخفاء واظهار الاقسام».
                </p>

                <div className="ui-grid-2">
                  <InputField label="العنوان العلوي للقسم" fieldKey="off_eyebrow" hideable />
                  <InputField label="عنوان القسم" fieldKey="off_title" hideable />
                  <InputField label="نص زر البطاقات" fieldKey="off_card_btn" hideable />
                </div>
                </>)}

                <CardScroller>
                  {([
                    { n: 1, title: "العرض الأول" },
                    { n: 2, title: "العرض الثاني" },
                    { n: 3, title: "العرض الثالث" },
                  ] as const).map(({ n, title }) => {
                    if (focusCard && focusCard !== `off_card${n}`) return null;
                    const activeKey = `off_card${n}_active`;
                    const isActive = currentContent[activeKey] !== "false";
                    return (
                      <div className="cms-pricing-card" key={n}>
                        <div className="cms-pricing-head">
                          <div className="cms-pricing-header">{title}</div>
                          <Switch
                            checked={isActive}
                            onChange={(checked) =>
                              setContentAr((prev: JsonRecord) => ({ ...prev, [activeKey]: checked ? "true" : "false" }))
                            }
                            label={isActive ? "نشط" : "موقف"}
                          />
                        </div>

                        <InputField label="العنوان الفرعي للعرض" fieldKey={`off_card${n}_badge`} hideable />
                        <InputField label="وصف العرض" fieldKey={`off_card${n}_desc`} isTextarea hideable />

                        {/* Label, before, after — one price on one line. The
                            "before" figure is optional; leaving it empty simply
                            shows the price with nothing struck through. The note
                            is offered on every offer card now, not only the
                            third: it was a field one card happened to have. */}
                        <CardListsEditor prefix={`off_card${n}`} allowWas />

                        <InputField label="النص البديل للصورة" fieldKey={`off_card${n}_alt`} />
                        <ImageUploadField label={`صورة ${title}`} fieldKey={`off_card${n}_img_url`} recommendedSize="600x600 (مربعة)" />
                      </div>
                    );
                  })}
                </CardScroller>
              </div>
            )}

            {activeTab === "offers" && (
              <div className="cms-section-card">
                {/* The pop-up's own switch.
                    It had none: the "العروض الخاصة" box in the visibility tab
                    turned the offers *section* on, and this window came with it —
                    so a coach who wanted the section without a modal covering the
                    page on arrival had no way to say so, despite this whole tab
                    existing to write its text.
                    Still subordinate to that switch on the page: the window's
                    button points at #offers, and sending a visitor to a hidden
                    section is worse than not showing the window at all. */}
                <div className="cms-card-head">
                  <h3 className="cms-card-title">
                    العروض الخاصة (النافذة المنبثقة)
                  </h3>
                  <div className="ui-switch-row">
                    <Switch
                      checked={currentContent.promo_popup_active !== "false"}
                      onChange={(checked) => setContentAr((prev: JsonRecord) => ({ ...prev, promo_popup_active: checked ? "true" : "false" }))}
                      label={currentContent.promo_popup_active !== "false" ? "النافذة فعّالة" : "النافذة موقفة"}
                    />
                  </div>
                </div>
                <p className="cms-card-note">
                  {currentContent.section_offers_active === "false"
                    ? "قسم العروض موقف حالياً من تبويب (اخفاء واظهار الاقسام)، ولن تظهر النافذة قبل تفعيله."
                    : "تظهر النافذة للزائر بعد ثوانٍ من فتح الصفحة الرئيسية. أوقفها من هنا إن أردت عرض قسم العروض دون نافذة تعترض الزائر."}
                </p>
                <div className="cms-section-split">
                  <div className="cms-split-main">
                    <InputField label="عنوان العرض" fieldKey="promo_title" />
                    <InputField label="وصف العرض" fieldKey="promo_desc" isTextarea />
                    <InputField label="نص الزر" fieldKey="promo_cta" />
                  </div>
                  <div className="cms-split-side">
                    <ImageUploadField label="صورة العرض" fieldKey="promo_img_url" recommendedSize="600x800 (عمودية)" />
                  </div>
                </div>
              </div>
            )}

            {activeTab === "hero" && (
              <div className="cms-section-card">
                <h3 className="cms-card-title">
                    القسم الرئيسي (Hero Section)
                </h3>
                <div className="cms-section-split">
                  <div className="cms-split-main">
                    <InputField label="العنوان الرئيسي" fieldKey="hero_title" hideable />
                    <InputField label="العنوان الفرعي" fieldKey="hero_sub" isTextarea hideable />
                    <InputField label="اقتباس أو نص قصير" fieldKey="hero_quote" hideable />
                    <InputField label="نص الزر" fieldKey="hero_btn" hideable />
                  </div>
                  <div className="cms-split-side">
                    <ImageUploadField label="صورة خلفية القسم" fieldKey="hero_bg_url" recommendedSize="1920x1080 (أفقية)" />
                  </div>
                </div>
              </div>
            )}

            {activeTab === "coach" && (
              <div className="cms-section-card">
                <h3 className="cms-card-title">
                  قسم المدرب (Coach Section)
                </h3>
                <div className="cms-section-split">
                  <div className="cms-split-main">
                    <InputField label="عنوان القسم" fieldKey="coach_title" hideable />
                    <InputField label="اسم المدرب" fieldKey="coach_name" hideable />
                    <InputField label="الشهادة الرئيسية" fieldKey="coach_cert" hideable />
                    <InputField label="النبذة الأولى" fieldKey="coach_bio1" isTextarea hideable />
                    <InputField label="النبذة الثانية" fieldKey="coach_bio2" isTextarea hideable />

                    {/* The three figures under the bio — «+10 سنوات خبرة» and
                        the two beside it. The landing page has read these six
                        keys through its `[data-i18n]` pass all along; there was
                        simply nowhere to type them, so they could only be
                        changed by editing LandingClient. Nothing on the page
                        needed touching to make this work.

                        Paired a row at a time rather than dropped into one grid:
                        `.cms-price-row` auto-fits, so a single grid of six would
                        put four on a row on a wide panel and split a figure from
                        its caption. Two per row keeps them together at every
                        width, and the row carries its own spacing.

                        Each field carries its own eye, and the row carries one
                        of its own — see the note on the heading below. Worth
                        knowing before using them: a figure and its caption are
                        the two halves of one `<li>`, so hiding a single half
                        leaves the other standing alone, and hiding both leaves
                        the item itself — an empty column between two dividers.
                        Neither is a fault to fix here; they are what the two
                        levels of switch mean. To drop a whole figure, hide the
                        row and keep two, or clear the fields. */}
                    <div className="cms-card-divider">
                      {/* The eye on the heading turns the whole row off; the six
                          beside the fields turn off one figure or one caption.
                          Two levels because they answer different questions — a
                          coach who has no third figure yet hides that one, and a
                          coach who wants the bio to end at the paragraphs hides
                          the row, rule and dividers included.

                          Only the row's switch needed anything on the page. The
                          six are `[data-i18n]` nodes, and the pass that hides
                          those already reads `<key>_active` for whatever key it
                          finds — the same convention `visibilityKey` writes. */}
                      <div className="cms-label-row">
                        <label className="cms-label">إحصائيات المدرب</label>
                        <SectionVisibility fieldKey="coach_stats" title="صف الإحصائيات" />
                      </div>
                      <p className="cms-card-note">
                        الأرقام الثلاثة التي تظهر أسفل النبذة، بالترتيب نفسه من اليمين إلى اليسار.
                      </p>
                      <div className="cms-price-row">
                        <InputField label="القيمة الأولى" fieldKey="coach_stat1_num" hideable />
                        <InputField label="تسميتها" fieldKey="coach_stat1_text" hideable />
                      </div>
                      <div className="cms-price-row">
                        <InputField label="القيمة الثانية" fieldKey="coach_stat2_num" hideable />
                        <InputField label="تسميتها" fieldKey="coach_stat2_text" hideable />
                      </div>
                      <div className="cms-price-row">
                        <InputField label="القيمة الثالثة" fieldKey="coach_stat3_num" hideable />
                        <InputField label="تسميتها" fieldKey="coach_stat3_text" hideable />
                      </div>
                    </div>
                  </div>
                  <div className="cms-split-side">
                    <ImageUploadField label="صورة المدرب" fieldKey="coach_img_url" recommendedSize="800x1000 (عمودية)" />
                  </div>
                </div>
              </div>
            )}

            {activeTab === "membership" && (
              <div className="cms-section-card">
                {/* The three switches below write `cardN_active`, which is what
                    `handleCardActivation` in LandingClient reads. They used to
                    write `off_cardN_active` — the offers section's key — while
                    sitting in this tab, beside this tab's `cardN_badge` and
                    `cardN_desc` fields. So the switch saved, and the plan it was
                    labelled for was never affected: the landing page was reading
                    `cardN_active`, which nothing on this screen ever set. */}
                {!focusCard && (<>
                <h3 className="cms-card-title">
                  إدارة خطط العضوية والاشتراكات
                </h3>
                <InputField label="عنوان قسم الخطط الرئيسي" fieldKey="mem_title" hideable />
                </>)}

                {/* The plans the coach has, in their order. This was three
                    entries written out here — which made three the ceiling,
                    since a fourth plan needed a fourth entry in this file. The
                    set lives in `plan_order` now; a document that has never
                    named one answers with the three that were here.

                    Deleting takes the card out of that list and leaves
                    `cardN_badge` where it is. That is deliberate: a subscriber
                    filed under `plan4` still has `plan4` in their profile, and
                    their record, their sheet and the subscriber list all read
                    the name from the content. Removing it would leave every one
                    of them showing a blank where their package should be.
                    `resolvePlanDisplayNames` is the half of that pair which
                    reads these leftovers. */}
                {(() => {
                  const order = planOrderFrom(currentContent as JsonRecord);
                  const move = (index: number, direction: 1 | -1) => {
                    const target = index + direction;
                    if (target < 0 || target >= order.length) return;
                    const next = [...order];
                    next[index] = order[target];
                    next[target] = order[index];
                    setContent("plan_order", next);
                  };

                  return (
                <>
                <CardScroller>
                  {order.map((id, index) => {
                    if (focusCard && focusCard !== id) return null;
                    const n = planNumberOf(id) ?? index + 1;
                    const title = (typeof currentContent[`${id}_badge`] === "string" && (currentContent[`${id}_badge`] as string).trim() !== "")
                      ? (currentContent[`${id}_badge`] as string)
                      : planPlaceholderName(index);
                    const accent = planAccent(n);
                    const activeKey = `${id}_active`;
                    const isActive = currentContent[activeKey] !== "false";
                    return (
                      <div className="cms-pricing-card" key={id}>
                        <div className="cms-pricing-head">
                          <div className="cms-pricing-header">
                            {/* The colour this plan is painted in on the site,
                                so the coach can see which card they are editing
                                without opening the preview. Generated past the
                                third — see `planAccent`. */}
                            <span
                              aria-hidden="true"
                              style={{
                                display: "inline-block",
                                width: 10,
                                height: 10,
                                borderRadius: "50%",
                                background: accent.fill,
                                marginInlineEnd: 8,
                                verticalAlign: "middle",
                              }}
                            />
                            {title}
                          </div>
                          <Switch
                            checked={isActive}
                            onChange={(checked) =>
                              setContentAr((prev: JsonRecord) => ({ ...prev, [activeKey]: checked ? "true" : "false" }))
                            }
                            label={isActive ? "نشطة" : "موقفة"}
                          />
                        </div>

                        <InputField label="اسم الخطة" fieldKey={`${id}_badge`} hideable />
                        <InputField label="وصف الخطة" fieldKey={`${id}_desc`} isTextarea hideable />

                        <CardListsEditor prefix={id} allowWas={false} />

                        <ImageUploadField label={`صورة ${title}`} fieldKey={`${id}_img_url`} recommendedSize="900x1600 (عمودية)" />

                        <div className="cms-list-actions" style={{ justifyContent: "flex-end", marginTop: 12 }}>
                          <button type="button" className="cms-row-btn" onClick={() => move(index, -1)} disabled={index === 0} title="تقديم الخطة" aria-label="تقديم الخطة">↑</button>
                          <button type="button" className="cms-row-btn" onClick={() => move(index, 1)} disabled={index === order.length - 1} title="تأخير الخطة" aria-label="تأخير الخطة">↓</button>
                          <button
                            type="button"
                            className="cms-row-btn is-danger"
                            onClick={async () => {
                              /* The panel's own dialog rather than the browser's,
                                 the way every other "are you sure?" here already
                                 asks — this was the last `window.confirm` left in
                                 the app. The question is the heading and the
                                 reassurance is the body, because the dialog draws
                                 its message as a paragraph and a paragraph
                                 collapses the blank line that used to separate
                                 the two. See @/lib/confirmDialog. */
                              if (!(await confirmDialog(
                                "المشتركون المسجّلون فيها يحتفظون باسمها في ملفاتهم.",
                                { title: `حذف «${title}» من الموقع؟`, danger: true }
                              ))) return;
                              setContent("plan_order", order.filter((_, k) => k !== index));
                              /* Its own window has nothing left to show. */
                              if (focusCard) setPanel(null);
                            }}
                            title="حذف الخطة"
                            aria-label="حذف الخطة"
                          >
                            <Icon name="delete" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </CardScroller>

                {!focusCard && (
                <button
                  type="button"
                  className="cms-btn-secondary"
                  style={{ marginTop: 16 }}
                  onClick={() => {
                    const id = nextPlanId(currentContent as JsonRecord, order);
                    /* The number is never one a deleted plan used, so a
                       subscriber filed under it cannot be refiled under a
                       package they never bought — see `nextPlanId`. */
                    setContentAr((prev: JsonRecord) => ({
                      ...prev,
                      plan_order: [...order, id],
                      [`${id}_badge`]: "",
                      [`${id}_desc`]: "",
                      [`${id}_services`]: [],
                      [`${id}_features`]: [],
                    }));
                  }}
                >
                  <Icon name="add" />
                  <span>إضافة خطة جديدة</span>
                </button>
                )}
                </>
                  );
                })()}
              </div>
            )}

            {activeTab === "testimonials" && <TestimonialsEditor />}

            {activeTab === "login" && (
              <div className="cms-section-card">
                <h3 className="cms-card-title">
                  إعدادات صفحة تسجيل الدخول
                </h3>
                <div className="cms-section-split">
                  <div className="cms-split-main">
                    <InputField label="العنوان الترحيبي الرئيسي" fieldKey="login_title" />
                    <InputField label="النص الفرعي للترحيب" fieldKey="login_subtitle" isTextarea />
                  </div>
                  <div className="cms-split-side">
                    <ImageUploadField label="صورة الخلفية (القسم الأيسر)" fieldKey="login_bg_url" recommendedSize="1080x1920 (عمودية)" />
                  </div>
                </div>
              </div>
            )}

            {/* The store card on the landing page — see @/lib/storePromo for
                its keys and defaults. Each text shows its default as the
                placeholder until the coach writes their own. */}
            {activeTab === "storepromo" && (
              <div className="cms-section-card">
                <h3 className="cms-card-title">
                  قسم المتجر في الصفحة الرئيسية
                </h3>
                <p className="cms-card-note">
                  نصوص بطاقة المتجر والمنتجات الثلاثة الظاهرة فيها. لإخفاء القسم كله استخدم تبويب &quot;اخفاء واظهار الاقسام&quot;.
                </p>
                <InputField label="الشارة الصغيرة" fieldKey="store_promo_badge" hideable />
                <InputField label="الكلمة الكبيرة خلف المنتجات" fieldKey="store_promo_word" hideable />
                <InputField label="العنوان" fieldKey="store_promo_title" hideable />
                <InputField label="الوصف" fieldKey="store_promo_desc" isTextarea hideable />
                <div className="ui-grid-2" style={{ marginTop: 4 }}>
                  <InputField label="الميزة الأولى" fieldKey="store_promo_perk1" hideable />
                  <InputField label="الميزة الثانية" fieldKey="store_promo_perk2" hideable />
                  <InputField label="الميزة الثالثة" fieldKey="store_promo_perk3" hideable />
                  <InputField label="نص الزر" fieldKey="store_promo_cta" hideable />
                </div>

                <h4 className="cms-label" style={{ marginTop: "var(--space-6)" }}>المنتجات الظاهرة في البطاقة</h4>
                {storeProducts.length === 0 ? (
                  <p className="cms-card-note">لا توجد منتجات ظاهرة في المتجر بعد.</p>
                ) : (
                  <div className="ui-grid-2">
                    {STORE_PROMO_PRODUCT_KEYS.map((key, i) => (
                      <div className="cms-form-group" key={key}>
                        <label className="cms-label">{`المنتج ${["الأول", "الثاني", "الثالث"][i]}`}</label>
                        <CustomSelect
                          value={typeof currentContent[key] === "string" && currentContent[key] ? String(currentContent[key]) : STORE_PROMO_DEFAULT_SLUGS[i]}
                          onChange={(v) => setContentAr((prev: JsonRecord) => ({ ...prev, [key]: v }))}
                          options={storeProducts.map((p) => ({ value: p.slug, label: p.name }))}
                          searchable
                          searchPlaceholder="ابحث عن منتج..."
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeTab === "contact" && (
              <div className="cms-section-card">
                <h3 className="cms-card-title">
                  معلومات التواصل والدعم
                </h3>
                <div className="cms-section-split">
                  <div className="cms-split-main">
                    <InputField label="عنوان قسم التواصل (العنوان الصغير)" fieldKey="contact_eyebrow" hideable />
                    <InputField label="العنوان الرئيسي للتواصل" fieldKey="contact_title" hideable />

                    {/* 260px floor: the phone field's own segments, icon,
                        separators and padding need ~265px, so the previous
                        180px minimum clipped its last group. */}
                    <div className="ui-grid-2" style={{ marginTop: 4 }}>
                      <PhoneInputField label="رقم الهاتف" fieldKey="contact_phone" />
                      <InputField label="البريد الإلكتروني" fieldKey="contact_email" forceDir="ltr" />
                      <InputField label="رابط/حساب الإنستغرام" fieldKey="contact_ig" forceDir="ltr" />
                    </div>
                  </div>
                  <div className="cms-split-side">
                    <ImageUploadField label="صورة قسم التواصل" fieldKey="contact_img_url" recommendedSize="800x1000 (عمودية)" />
                  </div>
                </div>
              </div>
            )}

            </fieldset>

            {/* Outside the fieldset: a viewer may still filter and open files.
                It hides uploading and deleting from them itself. */}
            {activeTab === "media" && (
              <MediaLibrary
                canEdit={canEdit}
                refreshKey={lastUploadUrl}
                onCopyUrl={handleCopyUrl}
                onDeleted={handleLibraryDeleted}
                uploadButton={
                  <div className="cms-upload-wrap">
                    <input
                      type="file"
                      accept="image/*,video/*,audio/*"
                      onChange={(e) => handleImageUpload(e)}
                      disabled={isUploading}
                      className="ui-media-file"
                      title="رفع ملف جديد"
                      aria-label="رفع ملف جديد إلى المكتبة"
                    />
                    <button type="button" className="cms-btn-primary" style={{ whiteSpace: "nowrap", pointerEvents: "none" }}>
                      <span>{isUploading ? "جاري الرفع..." : "رفع ملف"}</span>
                    </button>
                  </div>
                }
              />
            )}
          </div>
      </SettingsFrame>

          {!panel?.all && (
          <div className="cms-stage-box" ref={frameBoxRef}>
            {(() => {
              const width = FRAME_WIDTHS[frameDevice];
              const scale = frameBox.width ? Math.min(1, frameBox.width / width) : 1;
              const src = activeTab === "login" ? "/cms-preview/login" : `/cms-preview${canEdit ? "?edit=1" : ""}`;
              return (
                <iframe
                  ref={frameRef}
                  src={src}
                  title="الموقع كما سيظهر للزبائن"
                  className={`cms-stage-frame${width * scale < frameBox.width - 1 ? " is-device" : ""}`}
                  onLoad={handleFrameLoad}
                  style={{
                    width,
                    height: frameBox.height / scale,
                    left: Math.max(0, (frameBox.width - width * scale) / 2),
                    transform: `scale(${scale})`,
                  }}
                />
              );
            })()}
          </div>
          )}
        </div>
        )}

      {showConfirmModal && (
        <Overlay>
          <div className="cms-modal-overlay">
            <div className="cms-modal-card">
              <div className="cms-modal-icon-wrapper">
                <div className="cms-modal-icon">
                </div>
              </div>
              <h3 className="cms-modal-title">تأكيد الحذف نهائياً</h3>
              <p className="cms-modal-desc">{confirmMessage}</p>
              <div className="cms-modal-actions">
                <button
                  onClick={() => {
                    if (confirmAction) confirmAction();
                    setShowConfirmModal(false);
                  }}
                  className="cms-modal-btn-confirm"
                >
                  نعم، احذف
                </button>
                <button
                  onClick={() => setShowConfirmModal(false)}
                  className="cms-modal-btn-cancel"
                >
                  تراجع
                </button>
              </div>
            </div>
          </div>
        </Overlay>
      )}

      {activeMediaSelectField && (
        <Overlay>
          <div className="cms-modal-overlay">
            <div className="cms-modal-card is-wide">
              <div className="cms-selector-head">
                <h3 className="cms-selector-title">اختر صورة من مكتبة الوسائط</h3>
                <button
                  type="button"
                  onClick={() => setActiveMediaSelectField(null)}
                  className="cms-selector-close"
                  aria-label="إغلاق"
                >
                  <Icon name="close" />
                </button>
              </div>

              {isLoadingMedia ? (
                <div className="cms-loading-media">
                  <div className="cms-spinner"></div>
                  <p>جاري تحميل مكتبة الصور...</p>
                </div>
              ) : mediaLibrary.length === 0 ? (
                <p className="cms-empty">
                  لا توجد صور مرفوعة حالياً. ارفع صورة من تبويب «مكتبة الوسائط» أولاً.
                </p>
              ) : (
                <div className="cms-selector-scroll">
                  <div className="cms-selector-grid">
                    {mediaLibrary.map((img, idx) => (
                      <button
                        type="button"
                        key={idx}
                        onClick={() => handleSelectFromLibrary(img.url)}
                        className="cms-selector-img-card"
                        title={img.name}
                      >
                        <img src={previewSrc(img.url, 192)} alt={img.name} loading="lazy" decoding="async" />
                        <span className="cms-selector-hover-overlay">
                          <Icon name="check_circle" style={{ fontSize: 26 }} />
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="cms-selector-foot">
                <button
                  type="button"
                  onClick={() => setActiveMediaSelectField(null)}
                  className="cms-modal-btn-cancel"
                >
                  إلغاء
                </button>
              </div>
            </div>
          </div>
        </Overlay>
      )}
    </div>
    </CMSContext.Provider>
  );
}


