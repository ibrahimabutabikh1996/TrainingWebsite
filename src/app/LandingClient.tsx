"use client";
import { testimonialImages, type JsonRecord, type Testimonial } from "@/types";
import "./landing.css";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { getPublicLandingContent } from "./admin/cms/actions";
import { useAuth } from "@/hooks/useAuth";
import { isAdminUsername, useCurrentUsername } from "@/lib/clientSession";
import { RICH_TEXT_KEYS, safeMediaUrl, setRichText, setText } from "@/lib/richText";
import { optimizedCssUrl, optimizedSrc, optimizedSrcSet } from "@/lib/imageOptim";
import { useParallax } from "@/hooks/useParallax";
import {
  planCardFrom,
  isShown,
  CARD_LIST_DEFAULTS,
  planOrderFrom,
  planNumberOf,
  planValueOf,
  planAccent,
  type PlanCard,
} from "@/lib/planCards";
import { PromotionalPopup } from "@/components/PromotionalPopup";
import { StoreShowcase } from "@/components/landing/StoreShowcase";
import { StoreHeroButton } from "@/components/landing/StoreHeroButton";
import type { ShowcaseProduct } from "@/lib/storePromo";
import { PreviewBar } from "@/components/ui/PreviewBar";
import { Icon } from "@/components/Icon";
import { hasRealImage } from "@/lib/placeholderImage";
import { usePreviewGuard } from "@/hooks/usePreviewGuard";
import { useInlineEditor } from "@/hooks/useInlineEditor";
import dynamic from "next/dynamic";

/* Fetched only when `christmas_effect_active` is on, so with the switch off
   the effect costs the visitor nothing. */
const ChristmasEffect = dynamic(() => import("@/components/landing/ChristmasEffect"), { ssr: false });
/* The same, for `distant_lights_active`. With both on, only this one is shown. */
const DistantLights = dynamic(() => import("@/components/seasonal/DistantLights"), { ssr: false });

/* The services table, the note and the features of one card.
 *
 * These three lists were written out as fixed markup six times — three plans
 * and three offers — with a `data-i18n` key on every span, and the DOM pass
 * filled them in. That is why a card could not gain a row: the nodes existed
 * before the content did, so the count lived in the markup rather than in what
 * the coach had written.
 *
 * They render from the content itself now, the way the testimonials on this
 * page already do. No `data-i18n` on anything below: that pass writes over
 * whatever it finds, and these belong to React.
 *
 * The one piece of geometry that has to be carried across is the last row's
 * gap. `.price-row:last-of-type` gives it 24px, which is right when features
 * follow — but where a note follows, the note carries that gap itself and the
 * row above it must give the space back. That was the inline `marginBottom: 0`
 * on the third plan and the third offer, and it is the same rule here. */
function CardLists({ card, showServices, showNote, showFeatures }: {
  card: PlanCard;
  showServices: boolean;
  showNote: boolean;
  showFeatures: boolean;
}) {
  const note = showNote && card.note.trim() !== "" ? card.note : "";

  /* A row the coach has started and not filled in is not drawn.
   *
   * The lists hold exactly what the editor holds, blanks included, because the
   * editor needs an empty row to put a field on. The page has never shown one:
   * the numbered keys it read before skipped a price whose label and figure
   * were both empty, and a feature with nothing in it. Same rule, applied where
   * the drawing happens rather than where the reading does. */
  const services = showServices
    ? card.services.filter((row) => row.label.trim() !== "" || row.value.trim() !== "" || (row.was ?? "").trim() !== "")
    : [];
  const features = showFeatures ? card.features.filter((feature) => feature.trim() !== "") : [];

  return (
    <>
      {services.map((row, i) => (
          <div
            key={i}
            className="price-row"
            style={note && i === services.length - 1 ? { marginBottom: 0 } : undefined}
          >
            <span className="price-label">{row.label}</span>
            {row.was ? (
              <span className="price-was" aria-label="السعر قبل الخصم">
                {row.was}
              </span>
            ) : null}
            <span className={row.highlight ? "price-amount highlight" : "price-amount"}>
              {row.value}
            </span>
          </div>
        ))}

      {note ? <div className="price-note">{note}</div> : null}

      {features.length > 0 ? (
        <ul className="membership-features">
          {features.map((feature, i) => (
            <li key={i}>{feature}</li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

/* What a plan card shows before the coach has uploaded a picture for it.
 *
 * The three hand-written cards each carried a different stock photograph in
 * their markup, which only worked while the set of cards was written out by
 * hand. `setImageSrc` replaces this the moment `cardN_img_url` holds anything,
 * so it is what a card with no picture of its own falls back to — including a
 * card the coach has only just created. */
const PLAN_CARD_FALLBACK_IMAGE =
  "https://images.unsplash.com/photo-1540497077202-7c8a3999166f?w=600&q=80&fit=crop";

/* Baseline copy. Anything the coach edits in the CMS overrides these at runtime
   through the [data-i18n] pass below. */
const defaultContent: JsonRecord = {
  site_title: "Ibrahim Abutabikh – تدرب بقوة، تدرب بذكاء",
  nav_logo_text: "Ibrahim Abutabikh",
  nav_home: "الرئيسية",
  nav_coach: "المدرب",
  nav_membership: "الاشتراكات",
  nav_testimonials: "النتائج",
  nav_offers: "العروض",
  nav_contact: "تواصل معنا",
  nav_cta: "تسجيل الدخول",
  skip_link: "تخطي إلى المحتوى",
  hero_eyebrow: "تدريب شخصي وتغذية",
  hero_title: "تدرب بقوة<br /><em>تدرب بذكاء</em>",
  hero_quote: "شعاري بالدايت بأن ما اخلي يستمر لأكثر من 3 اشهر",
  hero_sub: "برامج لياقة بدنية مصممة للملتزمين الجادين",
  hero_btn: "تسجيل الدخول",
  hero_btn2: "تصفح الاشتراكات",
  coach_eyebrow: "الملف الشخصي الكامل",
  coach_title: "تعرف على المدرب",
  coach_img_alt: "صورة المدرب",
  coach_name: "إبراهيم أبو طبيخ",
  coach_cert: "مدرب شخصي وأخصائي تغذية معتمد لنخبة الرياضيين",
  coach_bio1:
    "مع أكثر من 10 سنوات من الخبرة في تحويل الأجسام، أتخصص في تصميم أنظمة غذائية وبرامج تدريبية مخصصة بدقة عالية. فلسفتي بسيطة: الانضباط، البرمجة الذكية، ولا أعذار.",
  coach_bio2:
    "لقد نجحت في تدريب مئات العملاء بدءاً من الرياضيين المحترفين إلى المدراء التنفيذيين المشغولين، مساعداً إياهم في الوصول إلى ذروة لياقتهم البدنية.",
  coach_stat1_num: "+10",
  coach_stat1_text: "سنوات خبرة",
  coach_stat2_num: "+500",
  coach_stat2_text: "تحولات",
  coach_stat3_num: "ISSA",
  coach_stat3_text: "معتمد",
  mem_eyebrow: "اختر مسارك",
  mem_title: "الاشتراكات",
  card1_alt: "خطة ذاتية التوجيه",
  card1_badge: "خطة ذاتية التوجيه",
  card1_desc:
    "مناسبة للأشخاص الملتزمين الذين يحتاجون فقط إلى التوجيه الصحيح في التدريب والنظام الغذائي.",
  /* The services, features and notes the six cards fall back to. Shared with
     the content manager so the editor reads the same copy the page renders —
     see @/lib/planCards. */
  ...CARD_LIST_DEFAULTS,
  card_btn: "اختر الخطة",
  card2_alt: "خطة المتابعة الأسبوعية",
  card2_badge: "خطة المتابعة الأسبوعية",
  card2_desc:
    "مناسبة للأشخاص الذين يجدون صعوبة في الالتزام ويحتاجون إلى خطة منظمة وخطة المتابعة الأسبوعية للوصول إلى أهدافهم.",
  card3_alt: "خطة المتابعة اليومية",
  card3_badge: "خطة المتابعة اليومية",
  card3_desc:
    "هذه هي الطريقة الأكثر ضماناً للوصول إلى هدفك. المتابعة اليومية ستساعدك على الالتزام. مثالية للأشخاص الذين جربوا كل شيء ولم يستطيعوا الالتزام.",
  testi_eyebrow: "قصص نجاح حقيقية",
  testi_title: "نتائج المشتركين",
  off_eyebrow: "اكتشف العروض",
  off_title: "العروض الخاصة",
  off_card1_alt: "عرض خطة ذاتية التوجيه",
  off_card1_badge: "خطة ذاتية التوجيه",
  off_card1_desc:
    "برنامج تدريبي للمبتدئين يركز أساسيات بناء القوة وتوجيهك خطوة بخطوة في رحلتك الرياضية الأولى.",
  off_card_btn: "اشترك الآن",
  off_card2_alt: "عرض المتابعة الأسبوعية",
  off_card2_badge: "خطة المتابعة الأسبوعية",
  off_card2_desc:
    "برنامج تدريبي مكثف مصمم خصيصاً لمن يطمحون للوصول إلى أعلى مستويات اللياقة البدنية وبناء كتل عضلية.",
  off_card3_alt: "عرض المتابعة اليومية",
  off_card3_badge: "خطة المتابعة اليومية",
  off_card3_desc:
    "لمن هم مستعدون لصعود المسرح والمنافسة على الألقاب. تدريبات وبرامج تغذية مصممة خصيصاً للوصول لأفضل نتيجة في وقت قياسي والتفوق بالمرحلة.",
  contact_eyebrow: "تواصل معنا",
  contact_title: "معلومات التواصل",
  contact_phone_label: "رقم الهاتف",
  contact_phone: "+964 787 751 1605",
  contact_email_label: "البريد الإلكتروني",
  contact_email: "ibrahim1996.im@gmail.com",
  contact_ig_label: "إنستغرام",
  contact_ig: "@ibrahim-abutabikh",
  contact_img_alt: "صورة المدرب",
  footer_tagline: "شعاري بالدايت بأن ما اخلي يستمر لأكثر من 3 اشهر",
  footer_brand_text: "Ibrahim Abutabikh",
  footer_links_title: "روابط سريعة",
  footer_copy: "© جميع الحقوق محفوظة 2026",
};

/**
 * Applies preview content to state, but only when it is genuinely different.
 *
 * The effect that reads the preview draft lists `cmsData` in its dependencies
 * and calls `setCmsData` from inside itself. The value it sets is a fresh object
 * every time — `JSON.parse` builds a fresh record on each read — so the
 * reference always changed, the effect always re-ran, and it parsed and set
 * again: an unbounded render loop, thrown at `setCmsData(payload)`.
 *
 * It only bit under `?preview=true` with a draft in storage, which is precisely
 * the content manager's preview window.
 *
 * Returning `prev` unchanged is what stops it: React compares with `Object.is`
 * and skips the re-render when the state is the same object, so the second pass
 * ends the cycle instead of starting another. Comparison is on the serialised
 * form because the two objects are never the same reference by construction.
 */
function sameContent(a: JsonRecord | null, b: JsonRecord): boolean {
  if (!a) return false;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

/* The media on a testimonial card, and what happens when it is not there.
 *
 * Two of the pictures the content manager points at are gone from storage — the
 * bucket answers "Object not found" — and a broken <img> still occupies its full
 * 16:9 box, so the card kept a grey hole exactly where a photograph should have
 * been. Nothing here can bring the file back. What it can do is stop the card
 * reserving room for something that is never going to arrive, which is the
 * difference between a card that looks short and a card that looks broken. */
function TestimonialMedia({
  testimonial,
  onOpen,
}: {
  testimonial: Testimonial;
  onOpen: (images: string[], index: number) => void;
}) {
  const { type, media_url: url } = testimonial;
  const [failedClip, setFailedClip] = useState(false);
  const [failedImages, setFailedImages] = useState<string[]>([]);

  const images =
    type === "image" || type === "audio"
      ? testimonialImages(testimonial).filter((src) => !failedImages.includes(src))
      : [];
  const clip = (type === "video" || type === "audio") && url && !failedClip ? url : null;
  if (images.length === 0 && !clip) return null;

  return (
    <div className="testimonial-media">
      {images.length > 0 && (
        /* Uploaded from a phone at full camera resolution and shown in a card a
           third that wide — through the optimiser like every other photograph
           on this page. */
        <button
          type="button"
          className="testimonial-shot"
          onClick={() => onOpen(images, 0)}
          aria-label={images.length > 1 ? `عرض الصور (${images.length})` : "عرض الصورة كاملة"}
        >
          <img
            className="testimonial-media-img"
            src={optimizedSrc(images[0], 828)}
            srcSet={optimizedSrcSet(images[0])}
            sizes="(max-width: 680px) 92vw, 400px"
            alt={testimonial.author_name || "نتيجة مشترك"}
            loading="lazy"
            onError={() => setFailedImages((prev) => [...prev, images[0]])}
          />
          <span className="testimonial-shot-badge" aria-hidden="true">
            <Icon name={images.length > 1 ? "photo_library" : "zoom_in"} />
            {images.length > 1 && <span>{images.length}</span>}
          </span>
        </button>
      )}
      {clip && type === "video" && (
        <TestimonialVideo
          key={`${clip} ${testimonial.poster_url ?? ""}`}
          url={clip}
          poster={hasRealImage(testimonial.poster_url) ? testimonial.poster_url : null}
          onFail={() => setFailedClip(true)}
        />
      )}
      {clip && type === "audio" && (
        <audio
          className="testimonial-audio"
          src={clip}
          controls
          preload="none"
          onError={() => setFailedClip(true)}
        />
      )}
    </div>
  );
}

/* A clip, behind its cover when the coach gave it one.
 *
 * The player is in the page from the start, hidden, rather than mounted on the
 * press: Safari only lets a clip start with sound from a `play()` inside the
 * press itself. */
function TestimonialVideo({ url, poster, onFail }: { url: string; poster: string | null; onFail: () => void }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  const [covered, setCovered] = useState(poster !== null);

  const play = () => {
    setCovered(false);
    /* Refused or interrupted, the player is on screen with its own button. */
    ref.current?.play().catch(() => {});
  };

  return (
    <>
      {poster && covered && (
        <button type="button" className="testimonial-cover" onClick={play} aria-label="تشغيل الفيديو">
          <img
            src={optimizedSrc(poster, 828)}
            srcSet={optimizedSrcSet(poster)}
            sizes="(max-width: 680px) 92vw, 400px"
            alt=""
            loading="lazy"
            onError={() => setCovered(false)}
          />
          <span className="testimonial-cover-play" aria-hidden="true">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor">
              <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" />
            </svg>
          </span>
        </button>
      )}
      {/* `metadata` rather than `none` when there is no cover, and only because
          the shape depends on it. A video that has loaded nothing reports no
          natural ratio — measured, not assumed: `videoWidth` and `videoHeight`
          are both 0 — so the stylesheet's `auto` has nothing to resolve against
          and the card would sit at the fallback until someone pressed play, then
          jump to the real shape under them. This asks for the headers only, not
          the clip; the frames still wait for the visitor. Behind a cover there
          is no shape to hold, so nothing is fetched until the press. */}
      <video
        ref={ref}
        className="testimonial-video"
        src={poster ? url : `${url}#t=0.1`}
        controls
        playsInline
        hidden={covered}
        preload={covered ? "none" : "metadata"}
        onError={onFail}
      />
    </>
  );
}

/* How far a row has travelled from its beginning, in either right-to-left
   convention — see the plans row in LandingClient. */
const scrollStart = (el: HTMLElement) => {
  const max = el.scrollWidth - el.clientWidth;
  if (getComputedStyle(el).direction !== "rtl") return el.scrollLeft;
  return el.scrollLeft <= 0 ? -el.scrollLeft : max - el.scrollLeft;
};

/* One kind of result in a row of its own, scrolled the same way as the plans:
   its own ref and flags, measured from the element, and one card per press. */
function TestimonialRow({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  const rowRef = useRef<HTMLDivElement | null>(null);
  const [scroll, setScroll] = useState({ scrollable: false, atStart: true, atEnd: true });

  useEffect(() => {
    const el = rowRef.current;
    if (!el) return;

    const measure = () => {
      const max = el.scrollWidth - el.clientWidth;
      const start = scrollStart(el);
      setScroll({
        scrollable: max > 2,
        atStart: start <= 1,
        atEnd: start >= max - 1,
      });
    };

    measure();
    el.addEventListener("scroll", measure, { passive: true });

    const observer = new ResizeObserver(measure);
    observer.observe(el);

    return () => {
      el.removeEventListener("scroll", measure);
      observer.disconnect();
    };
  }, [count]);

  const scrollRow = (direction: 1 | -1) => {
    const el = rowRef.current;
    if (!el) return;
    const card = el.querySelector<HTMLElement>(".testimonial-card");
    const step = card ? card.getBoundingClientRect().width + 24 : el.clientWidth;
    const physical = getComputedStyle(el).direction === "rtl" ? -direction : direction;
    el.scrollBy({ left: physical * step, behavior: "smooth" });
  };

  return (
    <div className="testimonials-row">
      <h3 className="testimonials-row-title">{title}</h3>
      <div className="membership-scroller">
        <button
          type="button"
          className="membership-nav membership-nav--prev"
          onClick={() => scrollRow(-1)}
          disabled={scroll.atStart}
          hidden={!scroll.scrollable}
          aria-label={`${title}: عرض السابق`}
        >
          <Icon name="chevron_right" />
        </button>
        <button
          type="button"
          className="membership-nav membership-nav--next"
          onClick={() => scrollRow(1)}
          disabled={scroll.atEnd}
          hidden={!scroll.scrollable}
          aria-label={`${title}: عرض التالي`}
        >
          <Icon name="chevron_left" />
        </button>
        <div
          className={`testimonials-grid membership-grid--scroll${scroll.atStart ? "" : " is-faded-start"}${scroll.atEnd ? "" : " is-faded-end"}`}
          ref={rowRef}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

/* The window a result's picture opens in: the whole picture, and what the
 * result says under it.
 *
 * A native <dialog>, so the page behind is inert, Escape closes it and focus
 * returns to the card it came from. Every way out goes through `close()`, and
 * `onClose` follows from the event that fires. */
function TestimonialWindow({
  testimonial,
  images,
  startIndex,
  onClose,
}: {
  testimonial: Testimonial;
  images: string[];
  startIndex: number;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const [index, setIndex] = useState(startIndex);
  const many = images.length > 1;

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
    };
  }, []);

  const step = (by: 1 | -1) => setIndex((i) => (i + by + images.length) % images.length);

  return (
    <dialog
      ref={ref}
      className="testimonial-window"
      aria-label={testimonial.author_name ? `نتيجة ${testimonial.author_name}` : "نتيجة مشترك"}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) ref.current?.close();
      }}
      onKeyDown={(e) => {
        if (!many) return;
        /* The page reads right to left, so the next picture is on the left. */
        if (e.key === "ArrowLeft") step(1);
        if (e.key === "ArrowRight") step(-1);
      }}
    >
      <div className="ui-window testimonial-window-card">
        <div className="testimonial-window-stage">
          <img
            key={images[index]}
            src={optimizedSrc(images[index], 1200)}
            srcSet={optimizedSrcSet(images[index], [640, 828, 1200, 1920])}
            sizes="(max-width: 920px) 94vw, 880px"
            alt={`${testimonial.author_name || "نتيجة مشترك"}${many ? ` — صورة ${index + 1} من ${images.length}` : ""}`}
          />
          <button
            type="button"
            className="ui-btn ui-btn--icon testimonial-window-close"
            onClick={() => ref.current?.close()}
            aria-label="إغلاق"
          >
            <Icon name="close" />
          </button>
        </div>

        {many && (
          <div className="testimonial-window-nav">
            <button type="button" className="ui-btn ui-btn--icon" onClick={() => step(-1)} aria-label="الصورة السابقة">
              <Icon name="chevron_right" />
            </button>
            <span dir="ltr" aria-live="polite">
              {index + 1} / {images.length}
            </span>
            <button type="button" className="ui-btn ui-btn--icon" onClick={() => step(1)} aria-label="الصورة التالية">
              <Icon name="chevron_left" />
            </button>
          </div>
        )}

        {(testimonial.author_name || testimonial.author_role || testimonial.text) && (
          <div className="testimonial-window-details">
            {testimonial.author_name && <h4>{testimonial.author_name}</h4>}
            {testimonial.author_role && <p className="testimonial-window-role">{testimonial.author_role}</p>}
            {testimonial.text && <p className="testimonial-text">{testimonial.text}</p>}
          </div>
        )}
      </div>
    </dialog>
  );
}

/** The rows of the results section, top to bottom. */
const TESTIMONIAL_ROWS = [
  { kind: "video", title: "الفيديوهات" },
  { kind: "image", title: "الصور" },
  { kind: "audio", title: "المقاطع الصوتية" },
  { kind: "text", title: "آراء المشتركين" },
] as const;

/** Which row a result belongs in. One whose file was never added has only its
 *  words to show, so it sits with the written ones. */
function testimonialKind(t: Testimonial): (typeof TESTIMONIAL_ROWS)[number]["kind"] {
  if ((t.type === "video" || t.type === "audio") && t.media_url) return t.type;
  if (t.type === "image" && testimonialImages(t).length > 0) return "image";
  return "text";
}

export default function LandingClient({
  initialCmsData,
  /**
   * Rendered for the content manager's preview at `/cms-preview` rather than for
   * a visitor.
   *
   * It arrives as a prop from the server, not read from the address on the
   * client, and that is what makes the navigation below honest: the coach is
   * signed in, so without this the preview would show them the dashboard and
   * sign-out buttons — the one part of the page a visitor never sees. Deciding
   * it during rendering, on both sides, means there is no frame in which the
   * wrong nav is drawn.
   */
  isPreview = false,
  /** The store's active products, for the store card to pick its three from. */
  storeProducts,
  /**
   * The content manager has framed this preview to write on it in place — see
   * @/hooks/useInlineEditor. Only ever true alongside `isPreview`.
   */
  isEditing = false,
}: {
  initialCmsData?: JsonRecord | null;
  isPreview?: boolean;
  storeProducts?: ShowcaseProduct[];
  isEditing?: boolean;
}) {
  const { logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);

  /* Read from the session hint cookie rather than copied into state inside an
     effect. The effect version rendered "sign in" for one frame to a visitor
     who was already signed in — and it read localStorage, which anybody can
     write, so the header was drawn from a value the visitor chose. */
  /* The hook is called unconditionally and the preview flag applied to its
     result — `!isPreview && useCurrentUsername()` would short-circuit the call
     itself, which is a conditional hook. */
  const currentUsername = useCurrentUsername();
  const isLoggedIn = !isPreview && currentUsername !== null;

  /* The coach's panel lives at /admin, the trainee's at /dashboard, and this
     link used to name the second one for everybody. A signed-in coach clicking
     it landed on the trainee dashboard — the proxy has no reason to turn them
     away from it, so the wrong screen simply opened. Which panel to draw is a
     drawing decision, which is exactly what the username hint is for; the
     server still decides what either screen may show. */
  const panelHref = isAdminUsername(currentUsername) ? "/admin/overview" : "/dashboard";

  /* Nothing on a preview may be operated — see @/hooks/usePreviewGuard, which
     is where the effect that used to do this below now lives. The second
     argument keeps the legacy `?preview=true` path armed exactly as it was:
     this page still reads its draft on that flag, and the two have to agree. */
  usePreviewGuard(isPreview, true);
  useInlineEditor(isPreview && isEditing);

  const handleLogout = (e: React.MouseEvent) => {
    e.preventDefault();
    logout();
  };

  // Lock the page behind the mobile drawer, and let Escape close it
  useEffect(() => {
    document.body.classList.toggle("nav-open", menuOpen);
    if (!menuOpen) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  useEffect(() => {
    return () => document.body.classList.remove("nav-open");
  }, []);

  /* The arrow that travels with the reader.
   *
   * The hero's own cue scrolls away with the hero, and from there down the page
   * says nothing about how much of it is left or how to get back. This one is
   * fixed to the viewport: it takes over once the hero is behind you, points
   * down while there is more to read, and turns around at the end to offer the
   * way back to the top.
   *
   * Three states rather than a boolean, because "not shown" and "pointing up"
   * are different things and the markup needs to say which. */
  const [followerState, setFollowerState] = useState<"hidden" | "down" | "up">("hidden");
  const followerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const update = () => {
      const y = window.scrollY;
      const viewport = window.innerHeight;
      const documentHeight = document.documentElement.scrollHeight;

      /* Nothing while the hero is still on screen — its own arrow is there, and
         two of them saying the same thing is one too many. */
      if (y < viewport * 0.6) {
        setFollowerState("hidden");
        return;
      }

      /* Within 80px of the end there is nothing further down to offer, so the
         arrow turns around. The margin covers the fractional viewport heights
         a phone reports as its address bar collapses. */
      setFollowerState(y + viewport >= documentHeight - 80 ? "up" : "down");
    };

    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  const handleFollowerClick = () => {
    /* The ring is driven from here rather than from `:active`, which ends the
       moment the finger lifts and would cut the animation off halfway. Removing
       the class and reading a layout property forces the restart, so a second
       press plays it again instead of doing nothing. */
    const button = followerRef.current;
    if (button) {
      button.classList.remove("is-pressed");
      void button.offsetWidth;
      button.classList.add("is-pressed");
    }

    /* Someone who has asked for less movement is sent there directly rather
       than being taken on the ride. */
    const behavior: ScrollBehavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth";

    if (followerState === "up") {
      window.scrollTo({ top: 0, behavior });
    } else {
      /* Just under a screenful, so the line being read at the fold stays in
         sight instead of being scrolled past. */
      window.scrollBy({ top: window.innerHeight * 0.9, behavior });
    }
  };

  useEffect(() => {
    // Nav scroll effect
    const navbar = document.getElementById("navbar");
    const handleScroll = () => {
      if (navbar) navbar.classList.toggle("scrolled", window.scrollY > 60);
    };
    window.addEventListener("scroll", handleScroll, { passive: true });

    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    /* The hero's own parallax used to live here, writing `transform: scale()`
       straight onto the background element. Two problems: scaling a layer whose
       paint is a `background-size: cover` photograph re-rasterises it every
       frame rather than just recompositing it, and it owned the element's only
       `transform` slot so nothing else could move. It is now one layer among
       several in `useParallax`, which translates on the GPU and leaves the
       stylesheet in charge of composition.

       The `loaded` class that was set alongside it went with it — no rule in
       landing.css, or anywhere else, ever selected on it. */

    // Nav active links
    const sections = document.querySelectorAll<HTMLElement>("section[id]");
    const navLinks = document.querySelectorAll(".nav-links a");
    const scrollSpy = () => {
      let current = "";
      sections.forEach((s) => {
        /* A section switched off in the content manager is `display: none`, and
           `offsetTop` reports 0 for one of those — which reads as "you have
           scrolled past it" from the very top of the page. With a hidden
           section last in the markup, `current` ended up pinned to it and no
           navigation link was ever marked active. `offsetParent` is null for
           exactly the elements that have no box, and for nothing else. */
        if (s.offsetParent === null) return;
        if (window.scrollY >= s.offsetTop - 130) current = s.id;
      });
      navLinks.forEach((a) => {
        a.classList.toggle("active", a.getAttribute("href") === `#${current}`);
      });
    };
    window.addEventListener("scroll", scrollSpy, { passive: true });

    // Scroll reveal
    const reveals = document.querySelectorAll(".reveal");
    const obs = new IntersectionObserver(
      (entries) => {
        entries.forEach((e, i) => {
          if (e.isIntersecting) {
            setTimeout(() => e.target.classList.add("visible"), i * 100);
            obs.unobserve(e.target);
          }
        });
      },
      { threshold: 0.1 },
    );
    reveals.forEach((r) => obs.observe(r));

    /* The coach's figures get their staggered entrance (`is-counted`) the first
     * time the row comes into view. The count-up itself is the effect further
     * down that holds each figure's width; only one of the two may write the
     * numbers, or they race over the same text. */
    const stats = document.querySelector<HTMLElement>(".coach-stats");
    const statsObs = new IntersectionObserver(
      (entries) => {
        if (!stats || !entries.some((e) => e.isIntersecting)) return;
        statsObs.disconnect();
        stats.classList.add("is-counted");
      },
      { threshold: 0.4 },
    );
    if (stats) statsObs.observe(stats);

    // Smooth scroll — delegated so it survives re-renders and CMS DOM swaps
    const handleAnchorClick = (e: MouseEvent) => {
      const anchor = (e.target as HTMLElement | null)?.closest?.(
        'a[href^="#"]',
      );
      if (!anchor) return;
      const href = anchor.getAttribute("href");
      // A bare "#" is not a valid selector — treat it as "back to top"
      if (!href || href === "#") {
        e.preventDefault();
        window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
        return;
      }
      const target = document.querySelector(href);
      if (!target) return;
      e.preventDefault();
      target.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" });
    };
    document.addEventListener("click", handleAnchorClick);

    return () => {
      window.removeEventListener("scroll", handleScroll);
      window.removeEventListener("scroll", scrollSpy);
      document.removeEventListener("click", handleAnchorClick);
      obs.disconnect();
      statsObs.disconnect();
    };
  }, []);

  /* Arriving with a section already named in the address.
   *
   * `#membership` in the URL is honoured by the browser on a full page load —
   * the section is in the server-rendered HTML, so it is there to be found —
   * but not when the router brings someone here from another route. The two
   * "تسجيل جديد" buttons on the sign-in page are `<Link href="/#membership">`,
   * and a client-side navigation renders this page a few hundred milliseconds
   * after the router has already looked for that element and not found it.
   * Measured: the id does not exist at 400ms and does at 700ms. The address
   * ends up correct and the page stays at the top.
   *
   * So the page honours its own hash once it exists. On a full load this runs
   * after the browser has already arrived and scrolls to the same place, which
   * costs nothing; on a client-side navigation it is the only thing that will.
   *
   * `instant` rather than the smooth used for in-page links: this is an
   * arrival, and it matches what a full page load already does. Anything the
   * hash does not name, or names but is switched off in the content manager
   * and therefore `display: none`, is left alone. */
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!id) return;
    const target = document.getElementById(decodeURIComponent(id));
    target?.scrollIntoView({ behavior: "instant" });
  }, []);

  const [cmsData, setCmsData] = useState<JsonRecord | null>(initialCmsData || null);
  const activeData = { ...defaultContent, ...(cmsData || initialCmsData || {}) };
  /* A section switched off is left out of a visitor's page, not just hidden: its
     text would still be in the page source. The preview keeps it, hidden, so
     switching it on there shows it at once. */
  const sectionInPage = (name: string) => isPreview || activeData[`section_${name}_active`] !== "false";

  /* Scrolling the plan row.
   *
   * The cards keep their width and the row scrolls, so the two arrows have to
   * know three things: whether there is anything to scroll at all, and whether
   * either end has been reached. Measured from the element rather than counted
   * from the number of plans — the card width is a CSS calculation and the
   * viewport decides how many fit.
   *
   * `scrollLeft` is the awkward part. This page is RTL, and the two conventions
   * browsers have used for a right-to-left scroller disagree about where the
   * start edge is: one counts down from zero into negatives, the other counts
   * down from the maximum. `scrollStart` above reads either into the same
   * "distance travelled from the beginning", so the buttons behave the same
   * whichever the browser does. */
  const planRowRef = useRef<HTMLDivElement | null>(null);
  const [planScroll, setPlanScroll] = useState({ scrollable: false, atStart: true, atEnd: true });

  useEffect(() => {
    const el = planRowRef.current;
    if (!el) return;

    const measure = () => {
      const max = el.scrollWidth - el.clientWidth;
      const start = scrollStart(el);
      setPlanScroll({
        /* A pixel of slack: a fractional layout can leave a scrollWidth a hair
           over the client width with nothing actually off the edge. */
        scrollable: max > 2,
        atStart: start <= 1,
        atEnd: start >= max - 1,
      });
    };

    measure();
    el.addEventListener("scroll", measure, { passive: true });

    /* The card width is a percentage of the row, so the answer changes with the
       window — and with the number of plans, which is why this is keyed on the
       content below rather than run once. */
    const observer = new ResizeObserver(measure);
    observer.observe(el);

    return () => {
      el.removeEventListener("scroll", measure);
      observer.disconnect();
    };
  }, [cmsData]);

  /* One card plus its gap, so a press lands the next card where the last one
     was rather than at an arbitrary offset. `scrollBy` takes a physical
     direction, so on this page "forward" is to the left. */
  const scrollPlans = (direction: 1 | -1) => {
    const el = planRowRef.current;
    if (!el) return;
    const card = el.querySelector<HTMLElement>(".membership-card");
    const step = card ? card.getBoundingClientRect().width + 24 : el.clientWidth;
    const physical = getComputedStyle(el).direction === "rtl" ? -direction : direction;
    el.scrollBy({ left: physical * step, behavior: "smooth" });
  };

  /* Written by the content manager's testimonials tab. Narrowed here rather than
     trusted: the column is free-form JSON, so a hand-edited or older row can
     hold anything, and the section below maps over this directly. */
  const testimonials: Testimonial[] = Array.isArray(activeData.testimonials)
    ? (activeData.testimonials as Testimonial[]).filter(
        (t): t is Testimonial => Boolean(t) && typeof t === "object"
      )
    : [];

  /* Each testimonial takes the colour of the plan its role line names, e.g.
     "مشترك في خطة المتابعة اليومية". Matched against the same plan names the
     membership cards show; the longest name wins, so one plan's name sitting
     inside another's cannot claim the card. No match leaves the card blue. */
  const testimonialPlans = planOrderFrom(activeData)
    .map((id, index) => ({
      n: planNumberOf(id) ?? index + 1,
      badge: typeof activeData[`${id}_badge`] === "string" ? (activeData[`${id}_badge`] as string).trim() : "",
    }))
    .filter((p) => p.badge)
    .sort((a, b) => b.badge.length - a.badge.length);
  const testimonialPlanOf = (role?: string) =>
    role ? testimonialPlans.find((p) => role.includes(p.badge))?.n : undefined;

  const testimonialRows = TESTIMONIAL_ROWS.map((row) => ({
    ...row,
    items: testimonials.filter((t) => testimonialKind(t) === row.kind),
  })).filter((row) => row.items.length > 0);

  /* The result whose picture is open in the window, if any. */
  const [openShot, setOpenShot] = useState<{ testimonial: Testimonial; images: string[]; index: number } | null>(null);

  /* Every `[data-parallax]` layer in the markup below, driven from one scroll
     pass. Keyed on `cmsData` rather than left to run once: the testimonials
     section only exists once a testimonial has been written, so the set of
     layers on the page changes with the content. */
  useParallax(cmsData);

  useEffect(() => {
    /* Saved content, unless an unsaved draft is being previewed.
     *
     * The effect below reads `cms_preview_data` and applies it, synchronously,
     * on mount. This fetch resolves a moment later and used to overwrite it with
     * whatever is in the database — so the preview window opened by the content
     * manager showed the *saved* page, which is the one thing it is not for. The
     * coach's unsaved edits appeared for an instant and were replaced.
     *
     * The draft the manager writes is the whole document, not a patch, so
     * standing aside here leaves nothing missing. */
    /* The editing frame never fetches: it was rendered from the saved draft and
       the manager pushes every edit after that, so the published copy arriving
       late would overwrite the draft being written on. */
    const previewingDraft =
      (isPreview && isEditing) ||
      (typeof window !== "undefined" &&
        (isPreview || window.location.search.includes("preview=true")) &&
        !!localStorage.getItem("cms_preview_data"));

    if (!previewingDraft) {
      getPublicLandingContent().then((res) => {
        /* The column holds free-form JSON; only an object is usable as content. */
        const asRecord = (v: unknown): JsonRecord =>
          v && typeof v === "object" && !Array.isArray(v)
            ? (v as JsonRecord)
            : {};
        if (res) {
          setCmsData(asRecord(res.content_ar));
        }
      });
    }

    /* The blocking that used to sit here moved to `usePreviewGuard`, called at
       the top of this component, so the sign-in preview runs the same code
       rather than a second copy of it. Semantics are unchanged. */
  }, [isPreview, isEditing]);

  useEffect(() => {
    const content: JsonRecord = { ...defaultContent, ...(cmsData || {}) };

    const applyDOMUpdates = (activeData: JsonRecord) => {
      document.querySelectorAll("[data-i18n]").forEach((el) => {
        /* The element the coach is typing in already says what it should —
           rewriting it from the echo of their own keystroke would throw the
           caret back to the start. See @/hooks/useInlineEditor. */
        if (el === document.activeElement && (el as HTMLElement).isContentEditable) return;
        const key = el.getAttribute("data-i18n") as string;
        // Use activeData if available, otherwise fall back to the baseline copy
        const val = activeData[key] || content[key];
        if (val) {
          /* Text as text. These strings come out of a database column, and a
             column is not a trust boundary — `el.innerHTML = val` made every one
             of these forty-odd fields a fragment of the document. `hero_title` is
             the single field written with markup (`<br />` and an `<em>`), so it
             goes through the sanitiser; the rest are sentences and go in as
             text. See @/lib/richText. */
          if (RICH_TEXT_KEYS.has(key)) setRichText(el, String(val));
          else setText(el, String(val));
        }
      });

      /* Fields the coach has switched off.
       *
       * One pass over the same `[data-i18n]` nodes the loop above just filled,
       * because every one of those attributes already names the element that
       * carries the field — `data-i18n="hero_btn"` is on the button itself, not
       * on a span inside it, so hiding the node hides the control rather than
       * leaving an empty one. That is what makes this general instead of
       * thirty-nine special cases.
       *
       * Written on every pass, both ways, never only when the flag is set: a
       * "hide it if false" loop cannot put anything back, so switching a field
       * on again would leave it hidden until a reload. The same reasoning as
       * the `_was` pass below.
       *
       * Absent means shown, so a field nobody has ever touched is untouched. */
      document.querySelectorAll<HTMLElement>("[data-i18n]").forEach((el) => {
        const key = el.getAttribute("data-i18n") as string;
        const flag = activeData[`${key}_active`] ?? content[`${key}_active`];
        el.hidden = flag === "false";
      });

      /* The "before the discount" figures on the offers cards.
       *
       * Their own pass, because they are the only optional fields on the page:
       * every other `[data-i18n]` node always has something to show, so the loop
       * above can leave the markup alone when a value is missing. These start
       * `hidden` and must stay that way until the coach fills one in — and go
       * back to hidden when the field is cleared again, which a "set it if
       * truthy" loop cannot do: it would leave the last struck-through price on
       * screen after the discount ended. */
      document.querySelectorAll<HTMLElement>('[data-i18n$="_was"]').forEach((el) => {
        if (el === document.activeElement && el.isContentEditable) return;
        const key = el.getAttribute("data-i18n") as string;
        const raw = activeData[key] ?? content[key];
        const text = typeof raw === "string" ? raw.trim() : "";
        el.textContent = text;
        el.hidden = text === "";
      });

      document.querySelectorAll("[data-i18n-alt]").forEach((el) => {
        const key = el.getAttribute("data-i18n-alt") as string;
        const val = activeData[key] || content[key];
        if (val) {
          el.setAttribute("alt", val);
        }
      });

      if (activeData) {
        /* A stored address interpolated into `url('...')` is a CSS injection:
           a quote and a closing paren end the declaration and everything after
           it is applied to the page as rules. `safeMediaUrl` returns null for
           anything carrying one, and null leaves the stylesheet's own value in
           place. It rejects `javascript:` for the image sources below too. */
        /* The hero fills the screen, so it is asked for at two widths and the
           stylesheet picks between them — a phone has no use for the 1920px
           re-encode and cannot afford it either. The scrim travels as its own
           property because it differs from the stylesheet's default one. */
        const heroBg = safeMediaUrl(activeData.hero_bg_url);
        const heroBgEl = document.getElementById("heroBg");
        if (heroBgEl && heroBg) {
          heroBgEl.style.setProperty("--hero-scrim", "linear-gradient(to bottom, rgba(0,0,0,0.5), var(--bg))");
          heroBgEl.style.setProperty("--hero-image", optimizedCssUrl(heroBg, 1920));
          heroBgEl.style.setProperty("--hero-image-sm", optimizedCssUrl(heroBg, 828));
        }

        /* Every picture here is a photograph the coach uploaded at whatever size
           their camera produced, painted into a box a few hundred pixels wide.
           `sizes` describes that box to the browser, `srcset` gives it the
           widths to choose from, and it downloads exactly one of them. */
        const setImageSrc = (id: string, value: unknown, sizes: string) => {
          const el = document.getElementById(id) as HTMLImageElement | null;
          const src = safeMediaUrl(value);
          if (!el || !src) return;
          /* The plain `src` is the fallback for anything that ignores srcset. */
          el.src = optimizedSrc(src, 828);
          el.srcset = optimizedSrcSet(src);
          el.sizes = sizes;
        };

        /* Three cards across on a desktop, one per row below 680px. */
        const CARD_SIZES = "(max-width: 680px) 92vw, 400px";
        /* A single portrait: beside the text on a desktop, above it on a phone. */
        const PORTRAIT_SIZES = "(max-width: 680px) 92vw, 520px";

        setImageSrc("coach-img-el", activeData.coach_img_url, PORTRAIT_SIZES);
        /* One per plan on offer rather than three by name — the set is content
           now, and a fourth card's picture is as much the coach's as the first
           card's. */
        for (const id of planOrderFrom(activeData)) {
          setImageSrc(`${id}-img-el`, activeData[`${id}_img_url`], CARD_SIZES);
        }
        /* The offers cards' images. They were left pointing at the stock photos
           hard-coded in the markup — three requests to images.unsplash.com on
           every visit, for pictures the coach had no way to replace. */
        setImageSrc("off-card1-img-el", activeData.off_card1_img_url, CARD_SIZES);
        setImageSrc("off-card2-img-el", activeData.off_card2_img_url, CARD_SIZES);
        setImageSrc("off-card3-img-el", activeData.off_card3_img_url, CARD_SIZES);
        setImageSrc("contact-img-el", activeData.contact_img_url, PORTRAIT_SIZES);

        const phoneLink = document.getElementById(
          "contact-phone-link",
        ) as HTMLAnchorElement;
        if (phoneLink && activeData.contact_phone) {
          phoneLink.href = `tel:${activeData.contact_phone.replace(/\\s+/g, "")}`;
        }

        const emailLink = document.getElementById(
          "contact-email-link",
        ) as HTMLAnchorElement;
        if (emailLink && activeData.contact_email) {
          emailLink.href = `mailto:${activeData.contact_email}`;
        }

        const igLink = document.getElementById(
          "contact-ig-link",
        ) as HTMLAnchorElement;
        if (igLink && activeData.contact_ig) {
          igLink.href = `https://instagram.com/${activeData.contact_ig.replace("@", "")}`;
        }

        /* Handle card active/deactivated states.
         *
         * Addressed by `data-plan-card`, not by position.
         *
         * This used to take the nth match of `.membership-grid .membership-card`
         * across the whole document — and the page has two of those grids, the
         * subscriptions and the offers below them. It picked the right three
         * only because the subscriptions happen to come first in the markup. Move
         * the sections, or add a third grid with the same classes, and the
         * subscription switches would silently start deactivating offer cards
         * instead: the coach turns off "الخطة الأولى" and an offer disappears.
         *
         * An attribute the card carries itself cannot be thrown off by either. */
        const handleCardActivation = (
          attribute: string,
          cardIndex: number,
          isActive: boolean,
        ) => {
          const cardEl = document.querySelector(
            `[${attribute}="${cardIndex}"]`,
          ) as HTMLElement | null;
          if (!cardEl) return;

          // Remove existing overlay if any
          const existingOverlay = cardEl.querySelector(
            ".cms-unavailable-overlay",
          );
          if (existingOverlay) existingOverlay.remove();

          if (!isActive) {
            cardEl.classList.add("cms-card-deactivated");

            // Create unavailable overlay screen
            const overlay = document.createElement("div");
            overlay.className = "cms-unavailable-overlay";

            const titleEl = document.createElement("div");
            titleEl.className = "cms-unavailable-title";
            titleEl.innerHTML = `
              <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color: var(--danger);">
                <circle cx="12" cy="12" r="10"></circle>
                <line x1="4.93" y1="4.93" x2="19.07" y2="19.07"></line>
              </svg>
              <span>غير متوفرة حالياً</span>
            `;

            const descEl = document.createElement("div");
            descEl.className = "cms-unavailable-desc";
            descEl.innerText =
              "هذه الباقة متوقفة في الوقت الحالي. يرجى مراجعة الباقات الأخرى أو التواصل مع المدرب لمزيد من التفاصيل.";

            overlay.appendChild(titleEl);
            overlay.appendChild(descEl);
            cardEl.appendChild(overlay);
          } else {
            cardEl.classList.remove("cms-card-deactivated");
          }
        };

        for (const id of planOrderFrom(activeData)) {
          const n = planNumberOf(id);
          if (n !== null) handleCardActivation("data-plan-card", n, activeData[`${id}_active`] !== "false");
        }

        /* The offers cards get the same "غير متوفرة حالياً" treatment as the
           plans, from their own switches in the content manager. */
        handleCardActivation("data-offer-card", 1, activeData.off_card1_active !== "false");
        handleCardActivation("data-offer-card", 2, activeData.off_card2_active !== "false");
        handleCardActivation("data-offer-card", 3, activeData.off_card3_active !== "false");

        // Toggle Sections Visibility
        const sectionToggles = [
          { id: "coach", flag: activeData.section_coach_active },
          { id: "membership", flag: activeData.section_membership_active },
          { id: "offers", flag: activeData.section_offers_active },
          { id: "contact", flag: activeData.section_contact_active },
          { id: "store-promo", flag: activeData.section_store_active },
        ];

        /* The store button is a link to /store, not to a section, so it is not
           reached by the loop below. "" hands it back to the stylesheet. */
        document.querySelectorAll<HTMLElement>(".nav-store-btn").forEach((btn) => {
          btn.style.display = activeData.store_button_active === "false" ? "none" : "";
        });

        sectionToggles.forEach((s) => {
          const el = document.getElementById(s.id);
          if (el) {
            el.style.display = s.flag === "false" ? "none" : "";
          }
          const navLinks = document.querySelectorAll(`a[href="#${s.id}"]`);
          navLinks.forEach((link) => {
            if (link.parentElement && link.parentElement.tagName === "LI") {
              link.parentElement.style.display =
                s.flag === "false" ? "none" : "";
            } else {
              (link as HTMLElement).style.display =
                s.flag === "false" ? "none" : "";
            }
          });

          if (s.id === "offers") {
            if (s.flag !== "false") {
              document.body.classList.add("offers-active");
            } else {
              document.body.classList.remove("offers-active");
            }
          }
        });
      }
    };

    // Initial Apply
    applyDOMUpdates(content);

    const isPreviewMode =
      isPreview ||
      (typeof window !== "undefined" &&
        window.location.search.includes("preview=true"));

    if (isPreviewMode) {
      /* Draft in, page updated. Three ways in, one thing done with it. */
      const show = (payload: JsonRecord) => {
        applyDOMUpdates(payload);
        setCmsData((prev) => (sameContent(prev, payload) ? prev : payload));
      };

      // 1. Initial load from localStorage
      const savedData = localStorage.getItem("cms_preview_data");
      if (savedData) {
        try {
          const { payload } = JSON.parse(savedData);
          show(payload);
        } catch {}
      }

      // 2. Listen to storage changes (across tabs)
      const handleStorage = (e: StorageEvent) => {
        if (e.key === "cms_preview_data" && e.newValue) {
          try {
            const { payload } = JSON.parse(e.newValue);
            show(payload);
          } catch {}
        }
      };

      /* 3. postMessage — how the open panel pushes each edit into this tab as it
         is typed. The origin is checked now: the panel already addresses this
         window by origin rather than "*", and this is the other half of that —
         without it, any page that got a handle on this tab could post a payload
         and have it rendered as the coach's own draft. */
      const handleMessage = (event: MessageEvent) => {
        if (event.origin !== window.location.origin) return;
        if (event.data?.type === "CMS_PREVIEW") {
          show(event.data.payload);
        }
      };

      window.addEventListener("storage", handleStorage);
      window.addEventListener("message", handleMessage);

      return () => {
        window.removeEventListener("storage", handleStorage);
        window.removeEventListener("message", handleMessage);
      };
    }
  }, [cmsData, isPreview]);

  /* The coach's numbers count up from zero the first time they come into view.
   *
   * Declared after the DOM pass above on purpose: that pass is what writes these
   * fields, on load, after the fetch and on every change of content, and effects
   * run in declaration order — so by the time this one reads an element, it
   * holds the value the page is meant to show. Each run zeroes the numbers that
   * have not counted yet, and its cleanup puts them back for the pass to
   * overwrite.
   *
   * The count gives way to anything else that writes to the element: a frame
   * that finds text it did not put there stops, and the newer value stands. That
   * is the content manager's live preview, which rewrites these fields without
   * always re-rendering. Anything that is not one run of digits with optional
   * text either side ("ISSA", "1,000") is left alone. The width is held in `ch`
   * while counting, so the dividers between the columns do not move as digits
   * are added, and it follows the font size at every breakpoint. */
  const countedStats = useRef(new WeakSet<Element>());

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    type Stat = { original: string; prefix: string; target: number; suffix: string; zero: string };
    const pending = new Map<HTMLElement, Stat>();
    const frames = new Map<HTMLElement, number>();

    const run = (el: HTMLElement, s: Stat) => {
      const duration = 1400;
      let start = 0;
      let written = s.zero;
      const step = (now: number) => {
        if (el.textContent !== written) {
          frames.delete(el);
          el.style.minInlineSize = "";
          return;
        }
        if (!start) start = now;
        const t = Math.min((now - start) / duration, 1);
        written =
          t < 1 ? `${s.prefix}${Math.round(s.target * (1 - Math.pow(1 - t, 3)))}${s.suffix}` : s.original;
        el.textContent = written;
        if (t < 1) {
          frames.set(el, requestAnimationFrame(step));
        } else {
          frames.delete(el);
          el.style.minInlineSize = "";
        }
      };
      frames.set(el, requestAnimationFrame(step));
    };

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (!e.isIntersecting) return;
          const el = e.target as HTMLElement;
          observer.unobserve(el);
          countedStats.current.add(el);
          const s = pending.get(el);
          if (s) run(el, s);
        });
      },
      { threshold: 0.5 },
    );

    document.querySelectorAll<HTMLElement>(".coach-stats strong").forEach((el) => {
      if (countedStats.current.has(el)) return;
      const original = el.textContent ?? "";
      const match = original.trim().match(/^(\D*)(\d+)(\D*)$/);
      if (!match) return;
      const [, prefix, digits, suffix] = match;
      const zero = `${prefix}0${suffix}`;
      el.style.minInlineSize = `${original.trim().length}ch`;
      el.textContent = zero;
      pending.set(el, { original, prefix, target: Number(digits), suffix, zero });
      observer.observe(el);
    });

    return () => {
      observer.disconnect();
      /* A count cut off halfway, or a zero still waiting for its turn, goes back
         to the full value for the DOM pass to overwrite. */
      pending.forEach((s, el) => {
        const id = frames.get(el);
        if (id !== undefined) {
          cancelAnimationFrame(id);
          el.textContent = s.original;
        } else if (el.textContent === s.zero) {
          el.textContent = s.original;
        }
        el.style.minInlineSize = "";
      });
    };
  }, [cmsData]);

  /* How far down the page the reader is, as a hairline along the top edge.
     Written straight to the element's transform rather than kept in state: it
     changes on every scroll event, and a render per event is a render for
     nothing. One write per frame at most. */
  const progressRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const bar = progressRef.current;
    if (!bar) return;

    let frame = 0;
    const update = () => {
      frame = 0;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const progress = max > 0 ? Math.min(Math.max(window.scrollY / max, 0), 1) : 0;
      bar.style.transform = `scaleX(${progress})`;
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };

    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div className="landing-wrapper">
      <a href="#main" className="skip-link" data-i18n="skip_link">
        تخطي إلى المحتوى
      </a>

      <div ref={progressRef} className="reading-progress" aria-hidden="true" />

      {/* NAV */}
      <nav id="navbar">
        {/* One picture where there used to be two things: the mark and a
          wordmark typeset beside it. `hLogo` is the horizontal lockup — icon
          and name drawn together, already used by the intake form and the
          admin sidebar — so the brand name can no longer disagree with the
          image it sits next to.
          The mark is no longer aria-hidden: with the wordmark gone the alt
          text is the only accessible name this link has, and hidden it would
          announce as a link with nothing in it. */}
        <a href="#home" className="nav-logo">
          <span className="nav-logo-mark">
            {/* 5170px wide as a file, 288 on screen. */}
            <img
              src={optimizedSrc("/images/logo/hLogo.png", 384)}
              srcSet={optimizedSrcSet("/images/logo/hLogo.png", [384, 640, 828])}
              sizes="288px"
              alt="Ibrahim Abutabikh Logo"
            />
          </span>
        </a>
        <ul
          id="primaryNav"
          className={`nav-links${menuOpen ? " active" : ""}`}
          onClick={() => setMenuOpen(false)}
        >
          <li>
            <a href="#home" className="active" data-i18n="nav_home">
              الرئيسية
            </a>
          </li>
          <li style={{ display: activeData.section_coach_active === "false" ? "none" : undefined }}>
            <a href="#coach" data-i18n="nav_coach">
              المدرب
            </a>
          </li>
          {/* Hidden with the section itself, and also when there is nothing to
              scroll to — a nav link to an anchor that does not exist goes
              nowhere. */}
          {testimonials.length > 0 && (
            <li style={{ display: activeData.section_testimonials_active === "false" ? "none" : undefined }}>
              <a href="#testimonials" data-i18n="nav_testimonials">
                {activeData.nav_testimonials}
              </a>
            </li>
          )}
          <li style={{ display: activeData.section_membership_active === "false" ? "none" : undefined }}>
            <a href="#membership" data-i18n="nav_membership">
              الاشتراكات
            </a>
          </li>
          <li style={{ display: activeData.section_offers_active === "false" ? "none" : undefined }}>
            <a
              href="#offers"
              className="nav-highlight-btn"
              data-i18n="nav_offers"
            >
              العروض
            </a>
          </li>
          <li style={{ display: activeData.section_contact_active === "false" ? "none" : undefined }}>
            <a href="#contact" data-i18n="nav_contact">
              تواصل معنا
            </a>
          </li>
          <li className="nav-drawer-cta">
            {isLoggedIn ? (
              <div
                style={{ display: "flex", gap: "8px", flexDirection: "column" }}
              >
                <Link
                  href={panelHref}
                  className="nav-cta nav-cta-dashboard"
                >
                  الانتقال الى لوحة التحكم
                </Link>
                <button onClick={handleLogout} className="nav-cta">
                  تسجيل الخروج
                </button>
              </div>
            ) : (
              <Link href="/login" className="nav-cta" data-i18n="nav_cta">
                تسجيل الدخول
              </Link>
            )}
          </li>
        </ul>
        <div className="nav-actions">
          {isLoggedIn ? (
            <div className="nav-actions-auth">
              <Link
                href={panelHref}
                className="nav-cta nav-cta-dashboard"
              >
                الانتقال الى لوحة التحكم
              </Link>
              <button onClick={handleLogout} className="nav-cta">
                تسجيل الخروج
              </button>
            </div>
          ) : (
            <Link href="/login" className="nav-cta" data-i18n="nav_cta">
              تسجيل الدخول
            </Link>
          )}
          <button
            type="button"
            className={`burger-menu${menuOpen ? " active" : ""}`}
            id="burgerMenu"
            aria-label="القائمة"
            aria-expanded={menuOpen}
            aria-controls="primaryNav"
            onClick={() => setMenuOpen((v) => !v)}
          >
            <span></span>
            <span></span>
            <span></span>
          </button>
        </div>
      </nav>
      <div
        className={`nav-overlay${menuOpen ? " active" : ""}`}
        onClick={() => setMenuOpen(false)}
        aria-hidden="true"
      />

      {/* HERO */}
      <main id="main">
        <section className="hero" id="home">
          {/* The deepest layer on the page. Anchored to the scroll position so
              it sits exactly where it was designed to on arrival, and held to a
              third of the reader's speed — slow enough to read as distance,
              never fast enough to expose the edge of its own box. */}
          <div
            className="hero-bg"
            id="heroBg"
            data-parallax="0.3"
            data-parallax-scroll
            data-parallax-max="400"
            style={safeMediaUrl(activeData.hero_bg_url) ? ({
              "--hero-scrim": "linear-gradient(to bottom, rgba(0,0,0,0.5), var(--bg))",
              "--hero-image": optimizedCssUrl(safeMediaUrl(activeData.hero_bg_url)!, 1920),
              "--hero-image-sm": optimizedCssUrl(safeMediaUrl(activeData.hero_bg_url)!, 828),
            } as React.CSSProperties) : undefined}
          ></div>
          <div className="hero-scrim"></div>
          <div className="hero-accent-line"></div>
          {/* The nearest layer, and the only one that fades. It leaves upward
              slightly faster than the page scrolls, which is what separates it
              from the photograph behind it. */}
          <div
            className="hero-content"
            data-parallax="-0.12"
            data-parallax-scroll
            data-parallax-max="140"
            data-parallax-fade
          >
            <div className="hero-eyebrow" data-i18n="hero_eyebrow">
              تدريب شخصي وتغذية
            </div>
            <h1 data-i18n="hero_title">
              تدرب بقوة
              <br />
              <em>تدرب بذكاء</em>
            </h1>
            <p className="hero-quote" data-i18n="hero_quote">
              شعاري بالدايت بأن ما اخلي يستمر لأكثر من 3 اشهر
            </p>
            <p className="hero-sub" data-i18n="hero_sub">
              برامج لياقة بدنية مصممة للملتزمين الجادين
            </p>
            <div className="hero-btns">
              {isLoggedIn ? (
                <>
                  <Link href={panelHref} className="btn-secondary">
                    الانتقال الى لوحة التحكم
                  </Link>
                  <button onClick={handleLogout} className="btn-primary">
                    تسجيل الخروج
                  </button>
                </>
              ) : (
                <Link
                  href="/login"
                  className="btn-primary"
                  data-i18n="hero_btn"
                >
                  تسجيل الدخول
                </Link>
              )}
              <div className="hero-btn-stack">
                <a
                  href="#membership"
                  className="btn-secondary"
                  data-i18n="hero_btn2"
                >
                  تصفح الاشتراكات
                </a>
                <StoreHeroButton hidden={activeData.store_button_active === "false"} />
              </div>
            </div>
          </div>
          {/* The cue that says the page continues. It used to be the word
              "انزل" above a line, and it was hidden outright below 680px — so
              on the screen where a hero fills the whole viewport and nothing
              else is visible, nothing said there was anything under it.
              An arrow now, no wording: the label stays for screen readers,
              which is where the sentence belongs. */}
          <a href="#coach" className="hero-scroll-cue" aria-label="انزل للأسفل">
            <span className="cue-track" aria-hidden="true"></span>
            <svg
              className="cue-arrow"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </a>
        </section>

        {/* MEET THE COACH */}
        {sectionInPage("coach") && (
        <section id="coach" style={{ display: activeData.section_coach_active === "false" ? "none" : undefined }}>
          {/* The soft texture behind the section, and the parallax layer
              furthest from the reader. It replaced an oversized English word —
              COACH here, PLANS, OFFERS and CONTACT in the sections below —
              which was legible enough to read as content on a page that is
              otherwise entirely Arabic. A pattern says the same thing about
              depth without saying a word.

              It carries no meaning at all now, so it stays out of the
              accessibility tree. Empty by design: everything it shows comes
              from `background-image` in landing.css. */}
          <div
            className="section-texture"
            data-parallax="0.07"
            data-parallax-max="70"
            aria-hidden="true"
          />
          <div className="coach-inner">
            <div className="coach-header reveal">
              <div className="section-eyebrow" data-i18n="coach_eyebrow">
                الملف الشخصي الكامل
              </div>
              <div className="section-title" data-parallax="0.05" data-parallax-max="28" data-i18n="coach_title">
                تعرف على المدرب
              </div>
              <div className="primary-divider"></div>
            </div>
            <div className="coach-layout reveal">
              <div className="coach-image-wrapper">
                <div className="coach-image-frame"></div>
                <img
                  id="coach-img-el"
                  src="https://images.unsplash.com/photo-1581009146145-b5ef050c2e1e?w=800&q=80&fit=crop"
                  alt="صورة المدرب"
                  data-i18n-alt="coach_img_alt"
                  className="coach-img" data-parallax="0.05" data-parallax-max="18"
                />
              </div>
              <div className="coach-info">
                <h3 data-i18n="coach_name">إبراهيم أبو طبيخ</h3>
                <p className="coach-cert" data-i18n="coach_cert">
                  مدرب شخصي وأخصائي تغذية معتمد لنخبة الرياضيين
                </p>
                <div className="coach-bio">
                  <p data-i18n="coach_bio1">
                    مع أكثر من 10 سنوات من الخبرة في تحويل الأجسام، أتخصص في
                    تصميم أنظمة غذائية وبرامج تدريبية مخصصة بدقة عالية. فلسفتي
                    بسيطة: الانضباط، البرمجة الذكية، ولا أعذار.
                  </p>
                  <p data-i18n="coach_bio2">
                    لقد نجحت في تدريب مئات العملاء بدءاً من الرياضيين المحترفين
                    إلى المدراء التنفيذيين المشغولين، مساعداً إياهم في الوصول
                    إلى ذروة لياقتهم البدنية.
                  </p>
                </div>
                {/* The six figures inside carry their own switches already: each
                    one is a `[data-i18n]` node, and the pass that hides those
                    reads `<key>_active` for any key it finds, so the panel's
                    eyes needed nothing here. The row as a whole had no switch —
                    hiding all six left the rule above them, the three columns
                    and the dividers between them standing over nothing. This is
                    the same `display` line the sections carry, on the one
                    element that owns the rule and the columns. */}
                <ul className="coach-stats" style={{ display: activeData.coach_stats_active === "false" ? "none" : undefined }}>
                  <li>
                    <strong data-i18n="coach_stat1_num">+10</strong>
                    <span data-i18n="coach_stat1_text">سنوات خبرة</span>
                  </li>
                  <li>
                    <strong data-i18n="coach_stat2_num">+500</strong>
                    <span data-i18n="coach_stat2_text">تحولات</span>
                  </li>
                  <li>
                    <strong data-i18n="coach_stat3_num">ISSA</strong>
                    <span data-i18n="coach_stat3_text">معتمد</span>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>
        )}

        {/* TESTIMONIALS
            The markup for this section was missing while landing.css carried a
            full stylesheet for it — #testimonials, .testimonials-grid,
            .testimonial-card, .testimonial-media and the rest. Rebuilt against
            those existing rules rather than styled afresh, so it matches what
            the section was designed to look like.

            Rendered only when the coach has actually written a testimonial: a
            heading over an empty rail is worse than no section at all. It
            appears on its own as soon as the first one is added in the content
            manager. */}
        {testimonials.length > 0 && sectionInPage("testimonials") && (
          <section
            id="testimonials"
            style={{ display: activeData.section_testimonials_active === "false" ? "none" : undefined }}
          >
            <div className="testimonials-inner">
              <div className="testimonials-header reveal">
                <div className="section-eyebrow" data-i18n="testi_eyebrow">
                  {activeData.testi_eyebrow}
                </div>
                <div className="section-title" data-parallax="0.05" data-parallax-max="28" data-i18n="testi_title">
                  {activeData.testi_title}
                </div>
                <div className="primary-divider"></div>
              </div>

              {testimonialRows.map((row) => (
              <TestimonialRow key={row.kind} title={row.title} count={row.items.length}>
                {row.items.map((t, i) => {
                  const planN = testimonialPlanOf(t.author_role);
                  const accent = planN ? planAccent(planN) : null;
                  return (
                  <article
                    className="testimonial-card reveal"
                    key={i}
                    data-plan={planN}
                    style={accent ? ({
                      "--primary": accent.fill,
                      "--primary-rgb": accent.rgb,
                      "--plan-text": accent.text,
                    } as React.CSSProperties) : undefined}
                  >
                    <div className="testimonial-content">
                      <TestimonialMedia
                        testimonial={t}
                        onOpen={(images, index) => setOpenShot({ testimonial: t, images, index })}
                      />

                      {t.text && (
                        <div className="testimonial-quote">
                          <svg className="quote-icon" width="32" height="32" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                            <path d="M7.17 6A5.17 5.17 0 0 0 2 11.17V18h6.83v-6.83H5.17A2 2 0 0 1 7.17 9zm10 0A5.17 5.17 0 0 0 12 11.17V18h6.83v-6.83h-3.66a2 2 0 0 1 2-2.17z" />
                          </svg>
                          <p className="testimonial-text">{t.text}</p>
                        </div>
                      )}
                    </div>

                    {(t.author_name || t.author_role) && (
                      <div className="testimonial-author">
                        <div className="author-avatar" aria-hidden="true">
                          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                            <circle cx="12" cy="7" r="4" />
                          </svg>
                        </div>
                        <div className="author-info">
                          <h4>{t.author_name || "مشترك"}</h4>
                          {t.author_role && <p>{t.author_role}</p>}
                        </div>
                      </div>
                    )}
                  </article>
                  );
                })}
              </TestimonialRow>
              ))}
            </div>
          </section>
        )}

        {/* MEMBERSHIP */}
        {sectionInPage("membership") && (
        <section id="membership" style={{ display: activeData.section_membership_active === "false" ? "none" : undefined }}>
          <div
            className="section-texture"
            data-parallax="0.07"
            data-parallax-max="70"
            aria-hidden="true"
          />
          <div className="membership-inner">
            <div className="membership-header reveal">
              <div className="section-eyebrow" data-i18n="mem_eyebrow">
                اختر مسارك
              </div>
              <div className="section-title" data-parallax="0.05" data-parallax-max="28" data-i18n="mem_title">
                الاشتراكات
              </div>
              <div className="primary-divider"></div>
            </div>
            {/* The row and the two controls beside it. The wrapper is what the
                buttons are positioned against; it adds no box of its own. */}
            <div className="membership-scroller">
              <button
                type="button"
                className="membership-nav membership-nav--prev"
                onClick={() => scrollPlans(-1)}
                disabled={planScroll.atStart}
                hidden={!planScroll.scrollable}
                aria-label="عرض الخطط السابقة"
              >
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </button>
              <button
                type="button"
                className="membership-nav membership-nav--next"
                onClick={() => scrollPlans(1)}
                disabled={planScroll.atEnd}
                hidden={!planScroll.scrollable}
                aria-label="عرض الخطط التالية"
              >
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <polyline points="15 18 9 12 15 6" />
                </svg>
              </button>
            <div
              /* A side fades while it still has cards behind it — both
                 at once in the middle of the row. Same two flags the
                 buttons read, so the fade and the disabled state can
                 never disagree about where the row is. */
              className={`membership-grid membership-grid--scroll${planScroll.atStart ? "" : " is-faded-start"}${planScroll.atEnd ? "" : " is-faded-end"}`}
              ref={planRowRef}
            >
              {/* One card per plan the coach has on offer.
                  These were three blocks written out by hand, identical but
                  for a number, and the number was the ceiling: a fourth plan
                  meant a fourth block. `plan_order` decides the set now, and a
                  document that has never named one answers with the three that
                  were here — so this renders exactly what it used to until
                  somebody adds to it.

                  The accent is set here rather than by the `:nth-child` rules
                  in landing.css. Those still stand and still say the same thing
                  for the first three, but they are positional and there are
                  only three of them; an inline custom property is per-plan,
                  outranks them, and is the only way a fourth card gets a
                  colour at all. `planAccent` answers with the hand-written
                  values for 1 to 3, so nothing here moves. */}
              {planOrderFrom(activeData).map((id, index) => {
                const n = planNumberOf(id) ?? index + 1;
                const accent = planAccent(n);
                const badge = typeof activeData[`${id}_badge`] === "string" ? (activeData[`${id}_badge`] as string) : "";
                const desc = typeof activeData[`${id}_desc`] === "string" ? (activeData[`${id}_desc`] as string) : "";

                return (
                  <div
                    /* `featured` lifts whichever card sits in the middle of the
                       row, which is where the eye lands. It was written on the
                       second of three; it follows the position rather than the
                       plan so a coach reordering their packages does not have
                       to think about it. */
                    className={`membership-card${index === 1 ? " featured" : ""} reveal`}
                    data-plan-card={n}
                    key={id}
                    style={{
                      "--primary": accent.fill,
                      "--primary-rgb": accent.rgb,
                      "--primary-on-tint": "var(--primary-light)",
                      "--border-primary": `rgba(${accent.rgb}, 0.35)`,
                      "--primary-dim": `rgba(${accent.rgb}, 0.12)`,
                      "--plan-text": accent.text,
                    } as React.CSSProperties}
                  >
                    <div className="membership-card-media">
                      <img
                        id={`${id}-img-el`}
                        className="membership-card-img"
                        data-parallax="0.06"
                        data-parallax-max="20"
                        loading="lazy"
                        src={PLAN_CARD_FALLBACK_IMAGE}
                        alt={badge}
                        data-i18n-alt={`${id}_alt`}
                      />
                    </div>
                    <div className="membership-card-body">
                      <div className="membership-badge" data-i18n={`${id}_badge`}>
                        {badge}
                      </div>
                      <p className="membership-desc" data-i18n={`${id}_desc`}>
                        {desc}
                      </p>
                      <CardLists
                        card={planCardFrom(activeData, id, defaultContent)}
                        showServices={isShown(activeData, `${id}_services`)}
                        showNote={isShown(activeData, `${id}_note`)}
                        showFeatures={isShown(activeData, `${id}_features`)}
                      />
                      <Link
                        href={`/form?plan=${planValueOf(id)}`}
                        className={`btn-card plan${n}-btn`}
                        data-i18n="card_btn"
                      >
                        اختر الخطة
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
            </div>
          </div>
        </section>
        )}

        {/* OFFERS */}
        {sectionInPage("offers") && (
        <section id="offers" style={{ display: activeData.section_offers_active === "false" ? "none" : undefined }}>
          <div
            className="section-texture"
            data-parallax="0.07"
            data-parallax-max="70"
            aria-hidden="true"
          />
          <div className="membership-inner">
            <div className="membership-header reveal">
              <div className="section-eyebrow" data-i18n="off_eyebrow">
                اكتشف العروض
              </div>
              <div className="section-title" data-parallax="0.05" data-parallax-max="28" data-i18n="off_title">
                العروض الخاصة
              </div>
              <div className="primary-divider"></div>
            </div>
            <div className="membership-grid reveal">
              {/* Card 1 */}
              <div className="membership-card reveal" data-offer-card="1">
                <div className="membership-card-media">
                  <img
                    id="off-card1-img-el"
                    className="membership-card-img" data-parallax="0.06" data-parallax-max="20"
                    loading="lazy"
                    src="https://images.unsplash.com/photo-1517836357463-d25dfeac3438?w=500&q=80&fit=crop"
                    alt="صمم مسيرتك الرياضية"
                    data-i18n-alt="off_card1_alt"
                  />
                </div>
                <div className="membership-card-body">
                  <div className="membership-badge" data-i18n="off_card1_badge">
                    خطة ذاتية التوجيه
                  </div>
                  <p className="membership-desc" data-i18n="off_card1_desc">
                    برنامج تدريبي للمبتدئين يركز أساسيات بناء القوة وتوجيهك خطوة
                    بخطوة في رحلتك الرياضية الأولى.
                  </p>
                  <CardLists
                    card={planCardFrom(activeData, "off_card1", defaultContent)}
                    showServices={isShown(activeData, "off_card1_services")}
                    showNote={isShown(activeData, "off_card1_note")}
                    showFeatures={isShown(activeData, "off_card1_features")}
                  />
                  <Link
                    href="/form?plan=offer1"
                    className="btn-card plan1-btn"
                    data-i18n="off_card_btn"
                  >
                    اشترك الآن
                  </Link>
                </div>
              </div>
              {/* Card 2 */}
              <div className="membership-card featured reveal" data-offer-card="2">
                <div className="membership-card-media">
                  <img
                    id="off-card2-img-el"
                    className="membership-card-img" data-parallax="0.06" data-parallax-max="20"
                    loading="lazy"
                    src="https://images.unsplash.com/photo-1571019614242-c5c5dee9f50b?w=500&q=80&fit=crop"
                    alt="خطة المتابعة الأسبوعية"
                    data-i18n-alt="off_card2_alt"
                  />
                </div>
                <div className="membership-card-body">
                  <div className="membership-badge" data-i18n="off_card2_badge">
                    خطة المتابعة الأسبوعية
                  </div>
                  <p className="membership-desc" data-i18n="off_card2_desc">
                    برنامج تدريبي مكثف مصمم خصيصاً لمن يطمحون للوصول إلى أعلى
                    مستويات اللياقة البدنية وبناء كتل عضلية.
                  </p>
                  <CardLists
                    card={planCardFrom(activeData, "off_card2", defaultContent)}
                    showServices={isShown(activeData, "off_card2_services")}
                    showNote={isShown(activeData, "off_card2_note")}
                    showFeatures={isShown(activeData, "off_card2_features")}
                  />
                  <Link
                    href="/form?plan=offer2"
                    className="btn-card plan2-btn"
                    data-i18n="off_card_btn"
                  >
                    اشترك الآن
                  </Link>
                </div>
              </div>
              {/* Card 3 */}
              <div className="membership-card reveal" data-offer-card="3">
                <div className="membership-card-media">
                  <img
                    id="off-card3-img-el"
                    className="membership-card-img" data-parallax="0.06" data-parallax-max="20"
                    loading="lazy"
                    src="https://images.unsplash.com/photo-1541534741688-6078c6bfb5c5?w=500&q=80&fit=crop"
                    alt="خطة المتابعة اليومية"
                    data-i18n-alt="off_card3_alt"
                  />
                </div>
                <div className="membership-card-body">
                  <div className="membership-badge" data-i18n="off_card3_badge">
                    خطة المتابعة اليومية
                  </div>
                  <p className="membership-desc" data-i18n="off_card3_desc">
                    لمن هم مستعدون لصعود المسرح والمنافسة على الألقاب. تدريبات
                    وبرامج تغذية مصممة خصيصاً للوصول لأفضل نتيجة في وقت قياسي
                    والتفوق بالمرحلة.
                  </p>
                  <CardLists
                    card={planCardFrom(activeData, "off_card3", defaultContent)}
                    showServices={isShown(activeData, "off_card3_services")}
                    showNote={isShown(activeData, "off_card3_note")}
                    showFeatures={isShown(activeData, "off_card3_features")}
                  />
                  <Link
                    href="/form?plan=offer3"
                    className="btn-card plan3-btn"
                    data-i18n="off_card_btn"
                  >
                    اشترك الآن
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>
        )}

        {/* STORE — one card that leads into the supplements store. */}
        {sectionInPage("store") && (
        <StoreShowcase hidden={activeData.section_store_active === "false"} content={activeData} products={storeProducts} />
        )}

        {/* CONTACT */}
        {sectionInPage("contact") && (
        <section id="contact" style={{ display: activeData.section_contact_active === "false" ? "none" : undefined }}>
          <div
            className="section-texture"
            data-parallax="0.07"
            data-parallax-max="70"
            aria-hidden="true"
          />
          <div className="contact-inner">
            <div className="contact-header reveal">
              <div className="section-eyebrow" data-i18n="contact_eyebrow">
                تواصل معنا
              </div>
              <div className="section-title" data-parallax="0.05" data-parallax-max="28" data-i18n="contact_title">
                معلومات التواصل
              </div>
              <div className="primary-divider"></div>
            </div>
            <div className="contact-layout reveal">
              <div className="contact-info">
                <a
                  id="contact-phone-link"
                  className="contact-item"
                  href="tel:+9647877511605"
                >
                  <div className="contact-icon">
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                    </svg>
                  </div>
                  <div>
                    <h4 data-i18n="contact_phone_label">رقم الهاتف</h4>
                    <p dir="ltr" data-i18n="contact_phone">
                      07877511605
                    </p>
                  </div>
                </a>
                <a
                  id="contact-email-link"
                  className="contact-item"
                  href="mailto:ibrahim1996.im@gmail.com"
                >
                  <div className="contact-icon">
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                      <polyline points="22,6 12,13 2,6" />
                    </svg>
                  </div>
                  <div>
                    <h4 data-i18n="contact_email_label">البريد الإلكتروني</h4>
                    <p dir="ltr" data-i18n="contact_email">
                      ibrahim1996.im@gmail.com
                    </p>
                  </div>
                </a>
                <a
                  id="contact-ig-link"
                  className="contact-item"
                  href="https://instagram.com/ibrahim-abutabikh"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <div className="contact-icon">
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
                      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                      <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
                    </svg>
                  </div>
                  <div>
                    <h4 data-i18n="contact_ig_label">إنستغرام</h4>
                    <p dir="ltr" data-i18n="contact_ig">
                      @ibrahim-abutabikh
                    </p>
                  </div>
                </a>
              </div>
              <div className="contact-image-wrapper">
                <img
                  id="contact-img-el"
                  src="https://images.unsplash.com/photo-1517836357463-d25dfeac3438?w=600&q=80&fit=crop"
                  alt="صورة المدرب"
                  data-i18n-alt="contact_img_alt"
                  loading="lazy"
                  className="trainer-image" data-parallax="0.05" data-parallax-max="18"
                />
              </div>
            </div>
          </div>
        </section>
        )}
      </main>

      {/* FOOTER */}
      <footer>
        <div className="footer-inner">
          <div className="footer-top reveal">
            <div>
              {/* The same horizontal lockup the nav carries, for the same
                  reason — one drawing of the brand rather than a mark and a
                  wordmark that have to be kept in agreement. Not aria-hidden
                  now that the text beside it is gone. */}
              <div className="footer-brand">
                <span className="footer-brand-mark">
                  <img
                    src={optimizedSrc("/images/logo/hLogo.png", 384)}
                    srcSet={optimizedSrcSet("/images/logo/hLogo.png", [384, 640, 828])}
                    sizes="350px"
                    alt="Ibrahim Abutabikh Logo"
                  />
                </span>
              </div>
              <p className="footer-tagline" data-i18n="footer_tagline">
                شعاري بالدايت بأن ما اخلي يستمر لأكثر من 3 اشهر
              </p>
            </div>
            <div className="footer-grid">
              <div className="footer-col">
                <h4 data-i18n="footer_links_title">روابط سريعة</h4>
                <ul>
                  <li>
                    <a href="#home" data-i18n="nav_home">
                      الرئيسية
                    </a>
                  </li>
                  <li style={{ display: activeData.section_coach_active === "false" ? "none" : undefined }}>
                    <a href="#coach" data-i18n="nav_coach">
                      المدرب
                    </a>
                  </li>
                  <li style={{ display: activeData.section_membership_active === "false" ? "none" : undefined }}>
                    <a href="#membership" data-i18n="nav_membership">
                      الاشتراكات
                    </a>
                  </li>
                  <li style={{ display: activeData.section_offers_active === "false" ? "none" : undefined }}>
                    <a
                      href="#offers"
                      className="nav-highlight-btn"
                      data-i18n="nav_offers"
                    >
                      العروض
                    </a>
                  </li>
                  <li style={{ display: activeData.section_contact_active === "false" ? "none" : undefined }}>
                    <a href="#contact" data-i18n="nav_contact">
                      تواصل معنا
                    </a>
                  </li>
                </ul>
              </div>
            </div>
          </div>
          <div className="footer-bottom">
            <p data-i18n="footer_copy">© جميع الحقوق محفوظة 2026</p>
          </div>
        </div>
      </footer>

      {/* Two switches, not one. `section_offers_active` decides whether the
          offers exist on the page at all; `promo_popup_active` decides whether
          they announce themselves in a modal on arrival. The second is read
          under the first because this window's button points at #offers — with
          the section hidden it would send the visitor nowhere.
          Both default to on when absent, so a row saved before the pop-up had
          its own switch keeps behaving as it did. */}
      {/* Kept out of the tab order and away from screen readers while hidden:
          a button nobody can see is not one anybody should land on. */}
      <button
        type="button"
        ref={followerRef}
        className="scroll-follower"
        data-state={followerState}
        onAnimationEnd={(e) => {
          if (e.animationName.startsWith("followerRipple")) {
            e.currentTarget.classList.remove("is-pressed");
          }
        }}
        aria-hidden={followerState === "hidden"}
        tabIndex={followerState === "hidden" ? -1 : 0}
        aria-label={followerState === "up" ? "العودة إلى أعلى الصفحة" : "متابعة النزول"}
        onClick={handleFollowerClick}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {cmsData &&
        cmsData.section_offers_active !== "false" &&
        cmsData.promo_popup_active !== "false" && (
        <PromotionalPopup
          title={cmsData.promo_title || "🔥 عروض حصرية لفترة محدودة!"}
          description={
            cmsData.promo_desc ||
            "لدينا عروض مميزة متاحة الآن لفترة محدودة، لا تفوت الفرصة واكتشف باقاتنا الجديدة بأسعار لا تقبل المنافسة."
          }
          imageUrl={
            cmsData.promo_img_url ||
            "https://images.unsplash.com/photo-1534438327276-14e5300c3a48?w=600&q=80&fit=crop"
          }
          ctaText={cmsData.promo_cta || "تصفح العروض الآن"}
          ctaLink="#offers"
        />
      )}

      {openShot && (
        <TestimonialWindow
          testimonial={openShot.testimonial}
          images={openShot.images}
          startIndex={openShot.index}
          onClose={() => setOpenShot(null)}
        />
      )}

      {/* Seasonal, so off unless the coach has switched it on. */}
      {activeData.distant_lights_active === "true" ? (
        <DistantLights landing />
      ) : (
        activeData.christmas_effect_active === "true" && <ChristmasEffect />
      )}

      {/* Shared with the sign-in preview — see @/components/ui/PreviewBar. */}
      {/* Not in the editing frame: the manager around it already says what this
          is, and its close button would try to close the manager's own tab. */}
      {isPreview && !isEditing && <PreviewBar />}
    </div>
  );
}
