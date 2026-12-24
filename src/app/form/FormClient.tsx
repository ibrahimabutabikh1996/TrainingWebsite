"use client";

import { useCallback, useEffect, useRef, useState, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import toast from "react-hot-toast";
import AppToaster from "@/components/ui/AppToaster";

import { StepOneBasicInfo } from "@/components/form/StepOneBasicInfo";
import { StepTwoWorkoutDetails } from "@/components/form/StepTwoWorkoutDetails";
import { StepThreeNutritionGoals } from "@/components/form/StepThreeNutritionGoals";
import { StepFourHealthAttachments } from "@/components/form/StepFourHealthAttachments";
import { PaymentGate } from "@/components/form/PaymentGate";
import { IconCheck } from "@/components/form/Fields";
import { planNameFrom, type PlanNames } from "@/lib/planNames";
import type { SubscriptionFormData } from "@/components/form/types";
import { useUploads } from "@/hooks/useUploads";
import { INTAKE_UPLOAD_FIELDS, isIntakeUploadField } from "@/lib/uploadFields";
import { t, type TranslationKey } from "@/lib/translations";
import { INTAKE_FIELDS } from "@/lib/subscriptionMonths";
import "../landing.css"; // fixed navbar + shared premium chrome
import "./form.css";
import { optimizedSrc, optimizedSrcSet } from "@/lib/imageOptim";
import SeasonalLoader from "@/components/seasonal/SeasonalLoader";

const TOTAL_STEPS = 4;

const STEP_NAMES: TranslationKey[] = [
  "form_step1_name",
  "form_step2_name",
  "form_step3_name",
  "form_step4_name",
];

const STEP_TITLES: TranslationKey[] = ["step1_title", "step2_title", "step3_title", "step4_title"];

/* The server names what it refused by key ("missing required field: buy_supp"),
   and the visitor was shown only "بيانات الاستمارة غير صالحة" — with nothing to
   say which of forty questions to go back to. These turn the keys into the
   questions as they read on screen. The three below are not in INTAKE_FIELDS. */
const EXTRA_FIELD_LABELS: Record<string, string> = {
  plan_type: "نوع الاشتراك المطلوب",
  body_photos: t("lbl_photos_male"),
  payment_receipt: t("form_gate_receipt"),
};

const fieldLabel = (key: string) =>
  INTAKE_FIELDS.find((f) => f.key === key)?.label ?? EXTRA_FIELD_LABELS[key] ?? key;

/** The visitor's version of the server's refusal, or null when nothing in it names a field. */
function refusalMessage(details: string[]): string | null {
  const missing = new Set<string>();
  const invalid = new Set<string>();
  for (const detail of details) {
    const empty = /^missing required field: (\w+)/.exec(detail);
    if (empty) {
      missing.add(`«${fieldLabel(empty[1])}»`);
      continue;
    }
    const wrong = /^(\w+)(?:\[\d+\])? (?:must be numeric|out of range|is too long|has too many)/.exec(detail);
    if (wrong) invalid.add(`«${fieldLabel(wrong[1])}»`);
  }
  const parts: string[] = [];
  if (missing.size) parts.push(`يرجى تعبئة: ${[...missing].join("، ")}`);
  if (invalid.size) parts.push(`قيمة غير صحيحة في: ${[...invalid].join("، ")}`);
  return parts.length ? `لم يتم إرسال الاستمارة. ${parts.join(" — ")}` : null;
}

function FormNavbar() {


  return (
    <nav id="navbar" className="scrolled">
      <Link href="/" className="nav-logo" title="Ibrahim Abutabikh Logo">
        <span className="nav-logo-mark" style={{ width: "auto", maxWidth: "min(280px, 100%)" }}>
          <img
            src={optimizedSrc("/images/logo/hLogo.png", 384)}
            srcSet={optimizedSrcSet("/images/logo/hLogo.png", [384, 640, 828])}
            sizes="280px"
            alt="Ibrahim Abutabikh Logo"
            style={{ maxHeight: "48px", height: "100%", width: "auto", objectFit: "contain", display: "block" }}
          />
        </span>
      </Link>
      <div className="nav-actions">
        <Link href="/" className="nav-cta">
          {t("nav_home")}
        </Link>
      </div>
    </nav>
  );
}

function Stepper({
  currentStep,
  onJump,
}: {
  currentStep: number;
  onJump: (step: number) => void;
}) {
  /* Fill spans the gaps already crossed, not the steps themselves. */
  const fill = ((currentStep - 1) / (TOTAL_STEPS - 1)) * 100;

  return (
    <div className="stepper">
      <p className="stepper-count">
        {t("form_step_word")} <b>{currentStep}</b> {t("form_step_of")} {TOTAL_STEPS}
        <span className="stepper-current-name">
          {" — "}
          {t(STEP_NAMES[currentStep - 1])}
        </span>
      </p>
      <ol
        className="stepper-list"
        aria-label={t("form_eyebrow")}
        style={{ "--step-count": TOTAL_STEPS } as React.CSSProperties}
      >
        <span className="stepper-track" aria-hidden="true">
          <span className="stepper-fill" style={{ width: `${fill}%` }} />
        </span>
        {STEP_NAMES.map((nameKey, i) => {
          const step = i + 1;
          const state = step < currentStep ? "done" : step === currentStep ? "current" : "todo";
          /* Jumping forward would skip that step's native validation, so only
             already-completed steps are reachable by click. */
          const clickable = state === "done";
          return (
            <li key={nameKey} style={{ display: "contents" }}>
              <button
                type="button"
                className="stepper-item"
                data-state={state}
                data-clickable={clickable}
                aria-current={state === "current" ? "step" : undefined}
                disabled={!clickable}
                onClick={() => clickable && onJump(step)}
              >
                <span className="stepper-dot">
                  {state === "done" ? <IconCheck /> : step}
                </span>
                <span className="stepper-label">{t(nameKey)}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

interface AttemptsLeft {
  remaining: number;
  max: number;
  retryAfterSeconds: number;
}

/* The server's count of submissions left for this address. Null when it cannot
   be read — a courtesy: without it the button still works and the server still
   decides. */
async function readAttempts(): Promise<AttemptsLeft | null> {
  try {
    const res = await fetch("/api/submit-form/attempts", { cache: "no-store" });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

const initialData: SubscriptionFormData = {
  payment_receipt: [],

  fullname: "",
  phone: "",
  plan: "",
  plan_type: "",
  gender: "male",
  age: "",
  weight: "",
  height: "",
  activity: "",
  residence: "",
  employment: "",

  workday_breakfast: "",
  workday_lunch: "",
  workday_dinner: "",
  holiday_breakfast: "",
  holiday_lunch: "",
  holiday_dinner: "",
  workout_exp: "",
  workout_type_exp: [],
  workout_type_other_desc: "",
  workout_commit: "",
  workout_days: "",
  gym_time: "",
  home_equipment_photo: [],

  sub_goal: "",
  target_weight: "",
  allergies: "",
  fav_foods: "",
  coffee_rate: "",
  coffee_type: "",
  meat: "",
  buy_supp: "",

  injuries: "",
  analysis_file: [],
  body_photos: [],
  meas_arm: "",
  meas_waist: "",
  meas_hips: "",
  meas_leg: "",
  supplements_list: "",
  supplements_photo: [],
  diet_history: "",
  diet_history_file: [],
  last_diet_fail: "",
  eating_reason: "",
};

function FormContent({ planNames }: { planNames: PlanNames }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isRenew = searchParams.get("renew") === "true";
  const profileId = searchParams.get("profileId");

  const [currentStep, setCurrentStep] = useState(1);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  /* The payment gate stands in front of step 1 for everyone: the fee is settled
     over WhatsApp and the transfer slip attached before any question is asked.
     A renewal used to skip it, on the reasoning that a renewing trainee is
     "already a paying member" — but a renewal is a new month and so a new
     transfer, and the slip is the only thing the coach has to check it against.
     The server requires it on both paths now, so skipping the gate here would
     only produce a form that cannot be submitted. */
  const [paymentDone, setPaymentDone] = useState(false);
  const [formData, setFormData] = useState<SubscriptionFormData>({
    ...initialData,
    plan: searchParams.get("plan") || "",
  });

  /* Files leave for storage as they are chosen, not with the submission — see
     `useUploads`. Vercel refuses a request body much over 4.5 MB, which one
     phone photo can already exceed. */
  const uploads = useUploads({
    scope: isRenew && profileId ? "renewal" : "registration",
    profileId: profileId ?? undefined,
  });

  const update = useCallback(
    (patch: Partial<SubscriptionFormData>) => {
      setFormData((prev) => ({ ...prev, ...patch }));

      /* Any attachment field in this patch starts uploading now. Doing it here
         rather than in an effect keeps it tied to the person's action, so the
         upload begins on the click that chose the file. */
      for (const [key, value] of Object.entries(patch)) {
        /* Except the receipt, which waits for "بدء الاستمارة".
         *
         * Every other attachment is chosen inside the questionnaire by someone
         * who has already committed to filling it in, so sending it as it is
         * picked is the right trade. The receipt is chosen on the screen before
         * that, where the person has committed to nothing — and picking a file
         * there was enough to open a session row, a slot row and an object in
         * storage. Removing it with the × then left all three behind for the
         * sweep, which is not what "cancel" should mean.
         *
         * So it is held in `formData` and nowhere else until the button that
         * opens the questionnaire is pressed — see `onStart` below, which is
         * where it is sent and where the outcome is waited on. The × before
         * that point now has nothing to undo. */
        if (key === "payment_receipt") continue;

        if (isIntakeUploadField(key) && Array.isArray(value)) {
          uploads.sync(key, value as File[]);
        }
      }
    },
    [uploads]
  );

  const goTo = (step: number) => {
    window.scrollTo({ top: 0, behavior: "smooth" });
    setCurrentStep(Math.min(TOTAL_STEPS, Math.max(1, step)));
  };

  /* Submissions left before the server's limit closes, shown above the submit
     button. A visitor once spent every try on a refused form, reloaded, and was
     turned away twice more without knowing why or for how long. The count is the
     server's (`/api/submit-form/attempts`), so a reload cannot reset it, and the
     wait after a 429 is taken from that response's Retry-After. */
  const [attempts, setAttempts] = useState<{ remaining: number; max: number } | null>(null);
  const [lockedUntil, setLockedUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  const applyAttempts = useCallback((left: AttemptsLeft | null) => {
    if (!left) return;
    setAttempts({ remaining: left.remaining, max: left.max });
    if (left.retryAfterSeconds > 0) {
      setNow(Date.now());
      setLockedUntil(Date.now() + left.retryAfterSeconds * 1000);
    }
  }, []);

  const refreshAttempts = useCallback(
    () => readAttempts().then(applyAttempts),
    [applyAttempts]
  );

  useEffect(() => {
    if (paymentDone && currentStep === TOTAL_STEPS) readAttempts().then(applyAttempts);
  }, [paymentDone, currentStep, applyAttempts]);

  /* The countdown. When it runs out the button comes back and the count is read
     again — a fresh window, so normally the full allowance. */
  useEffect(() => {
    if (lockedUntil === 0) return;
    const timer = window.setInterval(() => {
      if (Date.now() >= lockedUntil) {
        window.clearInterval(timer);
        setLockedUntil(0);
        void refreshAttempts();
      } else {
        setNow(Date.now());
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockedUntil, refreshAttempts]);

  const secondsLocked = Math.max(0, Math.ceil((lockedUntil - now) / 1000));
  const isLocked = lockedUntil > 0 && secondsLocked > 0;

  /* The browser's own bubble is small, gone in seconds, and on a custom
     select, chip group or dropzone it points at an input nobody can see. One
     toast naming the question, and the page brought to it, instead. Every
     invalid control fires during the same check, so only the first speaks. */
  const invalidShown = useRef(false);
  const handleInvalid = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (invalidShown.current) return;
    invalidShown.current = true;
    requestAnimationFrame(() => {
      invalidShown.current = false;
    });
    const control = e.target as HTMLInputElement;
    const field = control.closest<HTMLElement>(".field");
    const label = (
      field?.querySelector(".field-label > span")?.textContent ??
      control.closest("fieldset")?.querySelector("legend")?.textContent ??
      ""
    ).trim();
    const question = label ? ` «${label}»` : "";
    toast.error(control.validity?.valueMissing ? `يرجى تعبئة${question}` : `قيمة غير صحيحة في${question}`);
    const visible =
      field?.querySelector<HTMLElement>('input:not([tabindex="-1"]):not([type="file"]), textarea, select, button') ?? control;
    visible.focus({ preventScroll: true });
    (field ?? control).scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    /* Explicit validation for required file upload dropzones that browser validation may bypass */
    if (currentStep === 4 || currentStep === TOTAL_STEPS) {
      if (formData.gender === "male" && (!formData.body_photos || formData.body_photos.length === 0)) {
        toast.error("إرفاق صور الجسم (مطلوبة للذكور) حقل إجباري للمتابعة وإكمال الاستبيان.");
        if (currentStep === TOTAL_STEPS) {
          goTo(4);
        }
        return;
      }
    }

    /* Each step is its own submit, so the browser has already validated the
       fields currently on screen before we get here. */
    if (currentStep < TOTAL_STEPS) {
      goTo(currentStep + 1);
      return;
    }

    /* A file still in flight has no confirmed record yet, so submitting now
       would quietly drop it. A failed one has been refused by the server and
       needs replacing, not ignoring. */
    if (uploads.isUploading) {
      toast.error("جاري رفع الملفات، يرجى الانتظار لحظة قبل الإرسال.");
      return;
    }
    if (uploads.failed.length > 0) {
      toast.error(`تعذّر رفع بعض الملفات: ${uploads.failed[0].error ?? ""} — يرجى إزالتها وإعادة اختيارها.`);
      return;
    }

    setIsSubmitting(true);
    /* The server's list of what it refused, e.g. "missing required field:
       meas_hips". Not shown to the visitor; it goes to the owner's alert. */
    let refusedDetails = "";
    try {
      /* The attachments are already in storage; the submission carries the
         answers, the upload session, and which of its files are still wanted.
         The File objects themselves are stripped out — they would serialise to
         empty objects, and the server would ignore them anyway. */
      const answers: Record<string, unknown> = { ...formData };
      for (const field of INTAKE_UPLOAD_FIELDS) delete answers[field];

      const res = await fetch("/api/submit-form", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          data: JSON.stringify(answers),
          profileId: isRenew && profileId ? profileId : undefined,
          uploadSessionId: uploads.getUploadSessionId() ?? undefined,
          keepItemIds: uploads.keepItemIds,
        }),
      });
      if (!res.ok) {
        const errorText = await res.text().catch(() => "");
        let errorData: { error?: string; message?: string; details?: unknown } = {};
        try {
          errorData = JSON.parse(errorText);
        } catch {
          console.error(`Server rejected submission [${res.status} ${res.statusText}] HTML/Text:`, errorText);
        }
        console.error(`Server rejected submission [${res.status} ${res.statusText}] JSON:`, errorData);
        if (Array.isArray(errorData.details)) refusedDetails = errorData.details.join(", ");
        /* The limit closed: lock the button for exactly as long as the server says. */
        const retryAfter = Number(res.headers.get("Retry-After"));
        if (res.status === 429 && retryAfter > 0) {
          setNow(Date.now());
          setLockedUntil(Date.now() + retryAfter * 1000);
        }
        const named = Array.isArray(errorData.details) ? refusalMessage(errorData.details.map(String)) : null;
        throw new Error(named || errorData.error || t("form_error_send"));
      }

      setIsSubmitting(false);

      window.scrollTo({ top: 0, behavior: "smooth" });
      setShowSuccess(true);
    } catch (err) {
      console.error("Submission error:", err);
      /* Emailed to the owner — the reason only, never the answers. A refused
         submission is an expected response, so nothing else reports it. */
      fetch("/api/report-error", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "SubmitFailed",
          message:
            (err instanceof Error ? err.message : String(err)) +
            (refusedDetails ? ` — ${refusedDetails}` : ""),
          path: window.location.pathname,
        }),
        keepalive: true,
      }).catch(() => {});
      toast.error(err instanceof Error ? err.message : t("form_error_generic"));
      setIsSubmitting(false);
      void refreshAttempts();
    }
  };

  /* Read from the URL, not from `formData.plan` — the latter becomes non-empty
     the moment the visitor picks one, which would lock the field behind their
     first choice and leave them unable to change it. */
  const stepProps = {
    formData,
    update,
    planLocked: Boolean(searchParams.get("plan")),
    planNames,
  };

  /* Step 0. Nothing of the questionnaire is rendered until the fee is settled
     and the transfer slip is attached — the trainee messages the coach from
     here, and comes back to this same screen to upload the receipt. */
  if (!paymentDone) {
    return (
      <PaymentGate
        planNames={planNames}
        plan={formData.plan}
        planLocked={Boolean(searchParams.get("plan"))}
        onPlan={(plan) => update({ plan })}
        receipt={formData.payment_receipt}
        onReceipt={(payment_receipt) => update({ payment_receipt })}
        isUploading={uploads.isUploading}
        hasFailed={uploads.failed.length > 0}
        /* Where the receipt is actually sent. Held back until here by `update`
           above, so a slip that was picked and then removed never reached the
           database at all.

           The gate needs nothing new to show this: `uploads.sync` marks the file
           `uploading` straight away, so `isUploading` turns the button into its
           spinner and disables it for the length of the transfer, exactly as it
           did when the upload had already happened by this point.

           The questionnaire opens only if the transfer succeeded. On a failure
           this returns and the gate stays put with the file still chosen — the
           upload window has already said what went wrong, and the gate's own
           `hasFailed` guard answers the next press. */
        onStart={async () => {
          const stored = await uploads.sync("payment_receipt", formData.payment_receipt);
          if (!stored) return;

          window.scrollTo({ top: 0, behavior: "smooth" });
          setPaymentDone(true);
        }}
      />
    );
  }

  if (showSuccess) {
    return (
      <div className="form-shell form-shell--centered">
        <article className="form-sheet done-sheet">
          <h2 className="done-title">{t("form_done_title")}</h2>
          <p className="done-summary">
            {t("form_done_name")}: <strong>{formData.fullname}</strong>
            <br />
            {t("form_done_plan")}: <strong>{planNameFrom(planNames, formData.plan)}</strong>
          </p>
          <p className="done-text">{isRenew ? t("form_done_renew_text") : t("form_done_text")}</p>
          {/* One way out, and it is the sign-in page: the account is how the
              trainee reaches the programme once the coach has built it. */}
          <button onClick={() => router.push("/login")} className="form-btn form-btn--primary">
            {t("form_done_login")}
          </button>
        </article>
      </div>
    );
  }

  return (
    <div className="form-shell">
      <article className="form-sheet">
        <header className="form-sheet-head">
          <span className="form-eyebrow">{t("form_eyebrow")}</span>
          <h1 className="form-title">{isRenew ? t("form_renew_title") : t("form_main_title")}</h1>
          <p className="form-subtitle">
            {isRenew ? t("form_renew_subtitle") : t("form_main_subtitle")}
          </p>
        </header>

        <Stepper currentStep={currentStep} onJump={goTo} />

        <div className="form-sheet-body">
          <form id="multi-step-form" onSubmit={handleSubmit} onInvalidCapture={handleInvalid} noValidate={false}>
            <div className="form-step" key={currentStep}>
              <h2 className="form-step-title">{t(STEP_TITLES[currentStep - 1])}</h2>
              <p className="form-step-hint">{t("form_required_hint")}</p>

              {currentStep === 1 && <StepOneBasicInfo {...stepProps} />}
              {currentStep === 2 && <StepTwoWorkoutDetails {...stepProps} />}
              {currentStep === 3 && <StepThreeNutritionGoals {...stepProps} />}
              {currentStep === 4 && <StepFourHealthAttachments {...stepProps} />}
            </div>

            {currentStep === TOTAL_STEPS && attempts && (
              <p
                className="form-attempts"
                data-level={isLocked ? "locked" : attempts.remaining <= 1 ? "low" : undefined}
                aria-live="polite"
              >
                {isLocked
                  ? `تم بلوغ الحد الأقصى للمحاولات — يمكنك الإرسال مجدداً بعد ${Math.floor(secondsLocked / 60)}:${String(secondsLocked % 60).padStart(2, "0")}`
                  : `المحاولات المتبقية: ${attempts.remaining} من ${attempts.max}`}
              </p>
            )}

            <div className="form-actions">
              {currentStep > 1 && (
                <button
                  type="button"
                  className="form-btn form-btn--ghost"
                  onClick={() => goTo(currentStep - 1)}
                  disabled={isSubmitting}
                >
                  {t("btn_prev")}
                </button>
              )}
              <button
                type="submit"
                className="form-btn form-btn--primary"
                disabled={isSubmitting || (currentStep === TOTAL_STEPS && isLocked)}
              >
                {isSubmitting && <span className="btn-spinner" aria-hidden="true" />}
                {isSubmitting
                  ? t("form_submitting")
                  : currentStep === TOTAL_STEPS
                    ? t("btn_submit")
                    : t("btn_next")}
              </button>
            </div>
          </form>
        </div>
      </article>
    </div>
  );
}

function FormFallback() {
  return (
    <div className="form-loading">
      <SeasonalLoader>
      <img
        src={optimizedSrc("/images/logo/vLogo.png", 384)}
        srcSet={optimizedSrcSet("/images/logo/vLogo.png", [256, 384])}
        sizes="180px"
        alt="Loading..."
        className="loading-vlogo"
      />
      </SeasonalLoader>
      <span>{t("form_loading")}</span>
    </div>
  );
}

export default function FormClient({ planNames }: { planNames: PlanNames }) {
  return (
    <div className="landing-wrapper form-page">
      <FormNavbar />
      <main id="main" className="form-main">
        <Suspense fallback={<FormFallback />}>
          <FormContent planNames={planNames} />
        </Suspense>
      </main>
      <AppToaster />
    </div>
  );
}

