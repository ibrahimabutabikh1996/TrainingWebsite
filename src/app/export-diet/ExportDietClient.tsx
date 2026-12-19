"use client";
import React, { useEffect, useRef, useState } from "react";
import type { DietPlan, Meal, MealItem } from "@/types/diet";
import { optimizedSrc } from "@/lib/imageOptim";

/* The fixed last page of every diet PDF: the same notes for every trainee, so
   they live here rather than in the database. Changing one is an edit to this
   list. */
const CLOSING_NOTES = [
  {
    title: "ملاحظات مهمة",
    accent: "#c2700a",
    icon: "!",
    items: [
      "التمن يجب أن يكون بزل وقليل الزيت (والزيت هو زيت الزيتون) وأن يكون أبيض او اصفر وإذا تم استخدام نوع تمن اخر (احمر، اخضر) أو كان يحتوي على زيت كثير، يجب تقليل الوزن المكتوب بواقع 25 غرامًا.",
      "يمكن طهي الدجاج، اللحم أو السمك بالبهارات المناسبة لكم دون استخدام زيت الطبخ وإذا تم قلي الطعام، يجب استخدام بخاخ الزيت أو القلاية الهوائية.",
      "المشروبات المسموح بها هي الماء، ببسي دايت، كولا زيرو أو أي مشروب دايت.",
      "اي قهوة خارج النظام يجب أن تكون سادة حصرا",
      "الشاي يجب تناوله مع محلي ستيفيا.",
      "ضروري وزن كل الطعام باستخدام ميزان الطعام، إذ لا يمكن ضمان النتائج دون ذلك.",
      "يُفضل أداء التمارين بعد ساعة إلى ساعة ونصف من تناول وجبة رئيسية أو مباشرة بعد وجبة خفيفة.",
      "وزن الاكل يكون بعد الطبخ عدا الشوفان",
      "الشاي مسموح بين الوجبات فقط وليس بعد الوجبة مباشرة ويمكن شرب ٢-٤ اكواب باليوم كحد اقصى بين الشاي الاسود او الاخضر ويجب تناوله مع محلي بدون سعرات وممنوع استخدام السكر",
      "يجب التوقف عن تناول الشاي والقهوة قبل النوم على الاقل بـ٣ ساعات",
    ],
  },
  {
    title: "تعليمات الوجبة المفتوحة",
    accent: "#15803d",
    icon: <svg viewBox="0 0 24 24" width="5mm" height="5mm" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4.5 12.5l5 5 10-10.5" /></svg>,
    items: [
      "الوجبة المفتوحة تكون كل جمعة.",
      "تتكون من وجبة واحدة فقط، إما من أكلة مفضلة أو نوع من الحلويات.",
      "تُعتبر الوجبة المفتوحة بديلة لوجبة رئيسية والسناكات في النظام.",
      "لمن لديهم نشاط اجتماعي متكرر، يجب تحضير الوجبات مسبقًا أو الطلب من مطعم دايت قريب من اوزان الوجبات الموجودة بالنظام",
    ],
  },
];

/* Sizes a plan page steps down through until its table fits the sheet. Level 0
   is full size; each later one is tighter. The page measures itself once the
   fonts load and moves an overflowing plan down one level at a time. */
const FIT_LEVELS = [
  { strip: "19.5mm", gap: "2.3mm", head: "10.8mm", row: "9mm",   note: "8.4mm", titleFont: "4.2mm", font: "3.7mm", smallFont: "3.2mm", badgeH: "6.5mm" },
  { strip: "18mm",   gap: "1.9mm", head: "8.8mm",  row: "7.6mm", note: "7mm",   titleFont: "3.9mm", font: "3.5mm", smallFont: "3mm",   badgeH: "5.8mm" },
  { strip: "16mm",   gap: "1.6mm", head: "7.4mm",  row: "6.3mm", note: "5.9mm", titleFont: "3.6mm", font: "3.2mm", smallFont: "2.8mm", badgeH: "5mm" },
  { strip: "14mm",   gap: "1.2mm", head: "6.3mm",  row: "5.3mm", note: "5mm",   titleFont: "3.3mm", font: "3mm",   smallFont: "2.6mm", badgeH: "4.4mm" },
  { strip: "12mm",   gap: "0.8mm", head: "5mm",    row: "4.2mm", note: "4mm",   titleFont: "3mm",   font: "2.7mm", smallFont: "2.4mm", badgeH: "3.9mm" },
];

const BRAND_ACCENT = "#2563eb";
const DIET_ACCENT = "#15803d";

const mealCountText = (n: number) =>
  n === 1 ? "وجبة واحدة باليوم" : n === 2 ? "وجبتين باليوم" : `${n} ${n <= 10 ? "وجبات" : "وجبة"} باليوم`;

interface ExportDietClientProps {
  traineeName: string;
  startDate: string;
  weight: string;
  height: string;
  goal: string;
  dietPlans: DietPlan[];
  profileId?: string | null;
  /** Set instead of profileId when printing a general template. */
  groupId?: string | null;
}

export default function ExportDietClient({
  traineeName,
  startDate,
  weight,
  height,
  goal,
  dietPlans,
  profileId,
  groupId,
}: ExportDietClientProps) {
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [fitLevels, setFitLevels] = useState<number[]>(() => dietPlans.map(() => 0));
  const [fitDone, setFitDone] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  /* A plan page whose content runs past the sheet steps down one size level and
     is measured again, until everything fits or the smallest level is reached.
     The headless PDF render waits for data-fit-done before it prints. */
  useEffect(() => {
    let cancelled = false;
    document.fonts.ready.then(() => {
      if (cancelled || !contentRef.current) return;
      const next = [...fitLevels];
      let changed = false;
      contentRef.current.querySelectorAll<HTMLElement>("[data-plan-idx]").forEach((card) => {
        const idx = Number(card.dataset.planIdx);
        if (card.scrollHeight > card.clientHeight + 1 && next[idx] < FIT_LEVELS.length - 1) {
          next[idx]++;
          changed = true;
        }
      });
      if (changed) setFitLevels(next);
      else setFitDone(true);
    });
    return () => { cancelled = true; };
  }, [fitLevels]);

  const downloadPDF = async () => {
    setIsDownloading(true);
    try {
      /* Whichever key this sheet was opened by is the one the PDF route is
         asked for, so the headless render lands on the same page the coach is
         looking at. Exactly one is ever set. */
      const params = new URLSearchParams();
      if (profileId) params.set("profileId", profileId);
      else if (groupId) params.set("groupId", groupId);

      const res = await fetch(`/api/export-diet/pdf?${params.toString()}`);
      if (!res.ok) throw new Error(`PDF generation failed: ${res.status}`);
      const blob = await res.blob();

      const cleanName = (traineeName || "المشترك").trim().replace(/[\\/*?:"<>|]/g, "_");
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `النظام-الغذائي-${cleanName}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setDownloaded(true);
    } catch (err) {
      console.error("PDF generation failed:", err);
    } finally {
      setIsDownloading(false);
    }
  };

  /* Long values step down a size so the header cards keep their height. */
  const renderHeader = (accent: string) => (
    <>
      <div className="pdf-head" style={{ "--accent": accent } as React.CSSProperties}>
        <div className="pdf-name-card">
          <div className="pdf-eyebrow"><span className="pdf-dot" />النظام الغذائي</div>
          <div className="pdf-name" style={traineeName.length > 60 ? { fontSize: "3.6mm" } : traineeName.length > 30 ? { fontSize: "4.6mm" } : undefined}>{traineeName}</div>
        </div>
        <div className="pdf-logo-card">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={optimizedSrc("/images/logo/hLogo.png", 640)} alt="Ibrahim Abutabikh" />
        </div>
      </div>
      <div className="pdf-stats">
        {[
          ["تاريخ الاشتراك", startDate],
          ["الوزن", weight],
          ["الطول", height],
          ["الهدف", goal],
        ].map(([label, value]) => (
          <div key={label} className="pdf-stat">
            <div className="pdf-stat-label">{label}</div>
            <div className="pdf-stat-value" style={value.length > 34 ? { fontSize: "2.6mm" } : value.length > 18 ? { fontSize: "3.1mm" } : undefined}>{value}</div>
          </div>
        ))}
      </div>
    </>
  );

  const renderFooter = (pageNumber: number) => (
    <div className="pdf-footer">
      <div className="pdf-footer-item" dir="ltr">
        <svg viewBox="0 0 24 24" width="4mm" height="4mm" fill="none" stroke="#2563eb" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><path d="M17.3 6.7h.01" /></svg>
        ibrahim abutabikh
      </div>
      <div className="pdf-footer-page">صفحة {pageNumber}</div>
      <div className="pdf-footer-item" dir="ltr">
        <svg viewBox="0 0 24 24" width="4mm" height="4mm" fill="none" stroke="#2563eb" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 15.5v2.6a1.9 1.9 0 0 1-2.1 1.9A16.5 16.5 0 0 1 4 6.1 1.9 1.9 0 0 1 5.9 4h2.6a1.5 1.5 0 0 1 1.5 1.3c.1.9.3 1.7.6 2.5a1.5 1.5 0 0 1-.3 1.6l-1.1 1.1a12 12 0 0 0 4.5 4.5l1.1-1.1a1.5 1.5 0 0 1 1.6-.3c.8.3 1.6.5 2.5.6a1.5 1.5 0 0 1 1.1 1.3z" /></svg>
        07877511605
      </div>
    </div>
  );

  return (
    <div id="pdf-export-root" className="pdf-export-wrapper" style={{ direction: "rtl", fontFamily: "'Cairo', sans-serif", background: "#f1f4f8", minHeight: "100vh", padding: "24px 16px", color: "#000" }}>
      <style dangerouslySetInnerHTML={{ __html: `
        /* One file per weight, not the variable font: Chrome writes a variable
           font into the PDF as drawings, which made the file three times the size. */
        @font-face { font-family: 'Cairo'; font-style: normal; font-weight: 400; font-display: swap; src: url('/fonts/Cairo-400.woff2') format('woff2'); }
        @font-face { font-family: 'Cairo'; font-style: normal; font-weight: 500; font-display: swap; src: url('/fonts/Cairo-500.woff2') format('woff2'); }
        @font-face { font-family: 'Cairo'; font-style: normal; font-weight: 600; font-display: swap; src: url('/fonts/Cairo-600.woff2') format('woff2'); }
        @font-face { font-family: 'Cairo'; font-style: normal; font-weight: 700; font-display: swap; src: url('/fonts/Cairo-700.woff2') format('woff2'); }
        @font-face { font-family: 'Cairo'; font-style: normal; font-weight: 800; font-display: swap; src: url('/fonts/Cairo-800.woff2') format('woff2'); }

        * {
          box-sizing: border-box;
        }

        #pdf-export-root, #pdf-export-root * {
          font-family: 'Cairo', sans-serif !important;
        }

        .pdf-export-wrapper {
          font-family: 'Cairo', sans-serif !important;
        }

        .pdf-page-card {
          position: relative;
          width: 210mm;
          height: 297mm;
          margin: 0 auto;
          overflow: hidden;
          background-color: #f3f6fb;
          /* The three corner glows as a 16 KB picture. As CSS gradients with
             transparency, a PDF viewer redraws them on every scroll and zoom. */
          background-image: url('/images/pdf-background.jpg');
          background-size: 100% 100%;
          /* The content ends 1.6mm above the footer rule. */
          padding: 9mm 10mm 17mm 10mm;
          display: flex;
          flex-direction: column;
          color: #0f172a;
          line-height: 1.3;
          box-shadow: 0 8px 30px rgba(0,0,0,0.08);
        }

        /* Coloured edges are a second background under a transparent border, not
           a mask: Chrome turns a masked layer into an image on every page. Their
           colours are solid, since each transparent one slows the viewer. */
        .pdf-head {
          display: flex;
          gap: 4.2mm;
          height: 21.4mm;
          flex-shrink: 0;
        }

        .pdf-name-card {
          flex: 1 1 0;
          min-width: 0;
          display: flex;
          flex-direction: column;
          justify-content: center;
          gap: 1.4mm;
          padding: 1mm 5mm 0;
          border: 0.28mm solid transparent;
          border-radius: 4.2mm;
          background:
            linear-gradient(#fff, #fff) padding-box,
            linear-gradient(215deg, var(--accent), #b5c9f6 30%, #e1e4ea 60%) border-box;
        }

        .pdf-eyebrow {
          display: flex;
          align-items: center;
          gap: 1.5mm;
          font-size: 2.9mm;
          font-weight: 600;
          color: #2563eb;
        }

        .pdf-dot {
          width: 1.6mm;
          height: 1.6mm;
          border-radius: 50%;
          background: #2563eb;
          flex-shrink: 0;
        }

        .pdf-name {
          font-size: 6.4mm;
          font-weight: 700;
          line-height: 1.35;
        }

        .pdf-logo-card {
          width: 62mm;
          flex-shrink: 0;
          display: flex;
          align-items: center;
          justify-content: center;
          border: 0.28mm solid rgba(15, 23, 42, 0.1);
          border-radius: 4.2mm;
          background: #fff;
        }

        .pdf-logo-card img {
          display: block;
          width: 53.5mm;
          height: auto;
        }

        .pdf-stats {
          display: flex;
          gap: 2.6mm;
          height: 15.7mm;
          margin-top: 2.9mm;
          flex-shrink: 0;
        }

        .pdf-stat {
          flex: 1 1 0;
          min-width: 0;
          display: flex;
          flex-direction: column;
          justify-content: center;
          gap: 0.5mm;
          padding: 0 3.5mm;
          border: 0.28mm solid rgba(15, 23, 42, 0.1);
          border-radius: 3.2mm;
          background: #fff;
        }

        .pdf-stat-label {
          font-size: 2.9mm;
          font-weight: 500;
          color: #64748b;
        }

        .pdf-stat-value {
          font-size: 3.9mm;
          font-weight: 700;
          line-height: 1.3;
        }

        .pdf-strip {
          display: flex;
          align-items: center;
          gap: 3.4mm;
          min-height: 19.5mm;
          margin-top: 5.1mm;
          padding: 0.8mm 4.5mm;
          flex-shrink: 0;
          border: 0.28mm solid transparent;
          border-radius: 4.2mm;
          background:
            linear-gradient(#fff, #fff) padding-box,
            linear-gradient(215deg, var(--accent), color-mix(in srgb, var(--accent) 30%, #f3f6fb) 40%, #e1e4ea 75%) border-box;
          position: relative;
          isolation: isolate;
        }

        /* The tint is its own layer: stacked on the edge's gradient, Chrome
           stores the two as one large image on every page. */
        .pdf-strip::before {
          content: "";
          position: absolute;
          inset: 0;
          z-index: -1;
          border-radius: 3.9mm;
          background: linear-gradient(to left, color-mix(in srgb, var(--accent) 20%, #fff), color-mix(in srgb, var(--accent) 4%, #fff));
        }

        .pdf-strip-badge {
          width: 10.1mm;
          height: 10.1mm;
          flex-shrink: 0;
          display: flex;
          align-items: center;
          justify-content: center;
          border-radius: 3.2mm;
          background: color-mix(in srgb, var(--accent) 22%, transparent);
          color: var(--accent);
          font-size: 5mm;
          font-weight: 700;
          line-height: 1;
        }

        .pdf-strip-title {
          font-size: 5.2mm;
          font-weight: 700;
          line-height: 1.3;
        }

        .pdf-strip-sub {
          margin-top: 0.8mm;
          font-size: 3mm;
          font-weight: 500;
          color: #64748b;
        }

        .pdf-panel {
          margin-top: 3.5mm;
          /* Never shrinks: a clipped panel would hide its own overflow. */
          flex: 1 0 auto;
          display: flex;
          flex-direction: column;
          overflow: hidden;
          border: 0.28mm solid rgba(15, 23, 42, 0.1);
          border-radius: 4.2mm;
          background: #fff;
        }

        .pdf-footer {
          position: absolute;
          top: 281.6mm;
          left: 10mm;
          right: 10mm;
          display: flex;
          flex-wrap: wrap;
          justify-content: space-between;
          align-items: center;
          font-size: 3.2mm;
          font-weight: 500;
          color: #334155;
        }

        .pdf-footer::before {
          content: "";
          flex: 0 0 100%;
          height: 0.7mm;
          margin-bottom: 3.3mm;
          background: linear-gradient(to left, #2563eb, #d4e0f9 45%, #f3f6fb);
        }

        .pdf-footer-item {
          display: flex;
          align-items: center;
          gap: 2mm;
        }

        .pdf-footer-page {
          font-size: 2.9mm;
          color: #64748b;
        }

        .pdf-meals {
          flex: 1 0 auto;
          display: flex;
          flex-direction: column;
          gap: var(--meal-gap);
          margin-top: 3.5mm;
        }

        .pdf-meals .pdf-panel {
          margin-top: 0;
        }

        .pdf-meal-head,
        .pdf-meal-row,
        .pdf-meal-note {
          display: flex;
          align-items: center;
          padding: 0 4.5mm;
          flex-shrink: 0;
        }

        .pdf-meal-head {
          min-height: var(--head-h);
          gap: 2.6mm;
          background: rgba(15, 23, 42, 0.04);
          border-bottom: 0.28mm solid rgba(37, 99, 235, 0.35);
          font-size: var(--title-font);
          font-weight: 700;
        }

        .pdf-meal-head .pdf-dot {
          width: 2mm;
          height: 2mm;
        }

        .pdf-meal-time {
          margin-inline-start: auto;
          flex-shrink: 0;
          display: flex;
          align-items: center;
          height: var(--badge-h);
          padding: 0 3.2mm;
          border-radius: 99mm;
          background: rgba(37, 99, 235, 0.14);
          color: #2563eb;
          font-size: calc(var(--small-font) * 0.94);
          font-weight: 600;
        }

        .pdf-meal-row {
          flex-grow: 1;
          min-height: var(--row-h);
          font-size: var(--font);
          font-weight: 600;
          border-bottom: 0.28mm solid rgba(15, 23, 42, 0.1);
        }

        .pdf-meal-num {
          width: 5.1mm;
          margin-inline-end: 2.9mm;
          flex-shrink: 0;
          text-align: center;
          font-size: var(--small-font);
          font-weight: 500;
          color: #64748b;
        }

        .pdf-meal-amount {
          margin-inline-start: auto;
          padding-inline-start: 5mm;
          max-width: 60%;
          text-align: left;
          font-weight: 700;
          color: #1d4ed8;
        }

        .pdf-meal-note {
          min-height: var(--note-h);
          gap: 2mm;
          background: rgba(217, 119, 6, 0.09);
          border-bottom: 0.28mm solid rgba(15, 23, 42, 0.1);
          font-size: var(--small-font);
          font-weight: 500;
          color: #334155;
        }

        .pdf-meal-note::before {
          content: "";
          width: 0.8mm;
          height: 1.15em;
          flex-shrink: 0;
          border-radius: 0.4mm;
          background: #d97706;
        }

        .pdf-panel > :last-child {
          border-bottom: none;
        }

        .pdf-rule-row {
          flex: 1 0 auto;
          display: flex;
          align-items: center;
          gap: 3.5mm;
          padding: 1mm 4.5mm;
          border-bottom: 0.28mm solid rgba(15, 23, 42, 0.1);
          font-size: 3.7mm;
          font-weight: 500;
          line-height: 1.6;
          color: #334155;
        }

        .pdf-rule-num {
          width: 6.9mm;
          height: 6.9mm;
          flex-shrink: 0;
          display: flex;
          align-items: center;
          justify-content: center;
          border-radius: 2.1mm;
          background: color-mix(in srgb, var(--accent) 16%, transparent);
          color: var(--accent);
          font-size: 3.5mm;
          font-weight: 700;
          line-height: 1;
        }

        /* Fit the fixed 210mm sheet to a phone screen — see the fuller note in
           ExportWorkoutClient. The zoom property scales the layout box, so the
           several diet sheets stack tightly with no gaps between them rather than
           each reserving a full A4 height. Screen only; the PDF renders with
           print media and keeps its true A4 size. (No back-ticks here: this
           comment sits inside a template-literal style block.) */
        @media screen and (max-width: 820px) {
          .pdf-export-wrapper { padding: 12px 5px !important; }
          .pdf-page-card { zoom: 0.84; }
        }
        @media screen and (max-width: 680px) { .pdf-page-card { zoom: 0.69; } }
        @media screen and (max-width: 560px) { .pdf-page-card { zoom: 0.59; } }
        @media screen and (max-width: 480px) { .pdf-page-card { zoom: 0.53; } }
        @media screen and (max-width: 430px) { .pdf-page-card { zoom: 0.51; } }
        @media screen and (max-width: 414px) { .pdf-page-card { zoom: 0.48; } }
        @media screen and (max-width: 390px) { .pdf-page-card { zoom: 0.46; } }
        @media screen and (max-width: 375px) { .pdf-page-card { zoom: 0.44; } }
        @media screen and (max-width: 360px) { .pdf-page-card { zoom: 0.42; } }
        @media screen and (max-width: 345px) { .pdf-page-card { zoom: 0.40; } }
        @media screen and (max-width: 330px) { .pdf-page-card { zoom: 0.37; } }

        @media print {
          @page {
            size: A4;
            margin: 0 !important;
          }
          body, html {
            background: none !important;
            margin: 0 !important;
            padding: 0 !important;
          }
          .pdf-export-wrapper {
            background: none !important;
            padding: 0 !important;
          }
          .pdf-page-card {
            box-shadow: none !important;
            page-break-after: always;
          }
          .pdf-page-card:last-child {
            page-break-after: auto;
          }
          .no-print {
            display: none !important;
          }
        }
      `}} />

      <div className="no-print" style={{ maxWidth: "960px", margin: "0 auto 24px auto", display: "flex", justifyContent: "space-between", alignItems: "center", background: "#fff", padding: "16px 24px", borderRadius: "12px", boxShadow: "0 4px 12px rgba(0,0,0,0.05)" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: "1.25rem", fontWeight: 800, color: "#0f172a" }}>
            النظام الغذائي - {traineeName}
          </h1>
        </div>
        <div style={{ display: "flex", gap: "12px", alignItems: "center" }}>
          <button
            onClick={downloadPDF}
            disabled={isDownloading}
            style={{ display: "inline-flex", alignItems: "center", gap: "8px", background: downloaded ? "#10b981" : "#0F4E79", color: "#fff", border: "none", padding: "10px 20px", borderRadius: "8px", fontSize: "1rem", fontWeight: 700, cursor: isDownloading ? "wait" : "pointer", transition: "background-color 0.2s" }}
          >
            {isDownloading ? "جاري التجهيز..." : downloaded ? "تم التحميل" : "تحميل النظام الغذائي PDF"}
          </button>
          <button
            onClick={() => {
              try { window.close(); } catch {}
              window.history.back();
            }}
            style={{
              padding: "10px 18px",
              background: "transparent",
              color: "#0F4E79",
              border: "1px solid rgba(15, 78, 121, 0.4)",
              borderRadius: "8px",
              fontWeight: 700,
              cursor: "pointer",
              fontSize: "0.95rem",
              fontFamily: "'Cairo', sans-serif"
            }}
          >
            إغلاق
          </button>
        </div>
      </div>

      <div id="pdf-content-area" ref={contentRef} data-fit-done={fitDone ? "" : undefined} style={{ maxWidth: "960px", margin: "0 auto" }}>
        {dietPlans.length === 0 ? (
          <div className="pdf-page-card">
            {renderHeader(BRAND_ACCENT)}
            <div style={{ textAlign: "center", padding: "60px", color: "#64748b", fontSize: "1.3rem", fontWeight: 700, flex: "1 0 auto" }}>
              لا توجد بيانات نظام غذائي لعرضها في هذا الجدول.
            </div>
            {renderFooter(1)}
          </div>
        ) : (
          dietPlans.map((plan: DietPlan, planIdx: number) => {
            const planTitle = plan.name || `النظام الغذائي ${planIdx + 1}`;
            const meals = Array.isArray(plan.meals) ? plan.meals : [];

            const fit = FIT_LEVELS[fitLevels[planIdx] ?? 0];
            const sizes = {
              "--accent": DIET_ACCENT,
              "--meal-gap": fit.gap,
              "--head-h": fit.head,
              "--row-h": fit.row,
              "--note-h": fit.note,
              "--title-font": fit.titleFont,
              "--font": fit.font,
              "--small-font": fit.smallFont,
              "--badge-h": fit.badgeH,
            } as React.CSSProperties;

            return (
              <div key={planIdx} className="pdf-page-card" data-plan-idx={planIdx} style={sizes}>
                {renderHeader(DIET_ACCENT)}

                <div className="pdf-strip" style={{ minHeight: fit.strip }}>
                  <div className="pdf-strip-badge">{planIdx + 1}</div>
                  <div>
                    <div className="pdf-strip-title">{planTitle}</div>
                    {meals.length > 0 && <div className="pdf-strip-sub">{mealCountText(meals.length)}</div>}
                  </div>
                </div>

                <div className="pdf-meals">
                  {meals.length === 0 ? (
                    <div className="pdf-panel" style={{ flexGrow: 0, padding: "28px", textAlign: "center", color: "#64748b", fontSize: "4mm", fontWeight: 600 }}>
                      لا توجد وجبات مسجلة في هذا النظام
                    </div>
                  ) : (
                    meals.map((meal: Meal) => (
                      <div key={meal.id} className="pdf-panel">
                        <div className="pdf-meal-head">
                          <span className="pdf-dot" />
                          {meal.name}
                          {meal.time && <span className="pdf-meal-time">{meal.time}</span>}
                        </div>
                        {meal.startNote && <div className="pdf-meal-note">{meal.startNote}</div>}
                        {meal.items.map((item: MealItem, itemIdx: number) => {
                          const baseGrams = 100;
                          const displayWeight = item.weight != null ? Math.round(item.weight * 10) / 10 : Math.round(item.qty * baseGrams * 10) / 10;
                          const unit = item.unit || "غرام";
                          const amountText = item.amount !== undefined
                            ? item.amount
                            : unit === "غرام" || unit === "مل" || unit === "لتر" || unit === "كغم"
                            ? `${displayWeight} ${unit}`
                            : `${item.qty} ${unit} ${item.serving_size ? `(${item.serving_size})` : ""}`;

                          return (
                            <div key={item.id} className="pdf-meal-row">
                              <span className="pdf-meal-num">{itemIdx + 1}</span>
                              <span>{item.name}</span>
                              <span className="pdf-meal-amount">{amountText}</span>
                            </div>
                          );
                        })}
                        {meal.note && <div className="pdf-meal-note">{meal.note}</div>}
                      </div>
                    ))
                  )}
                </div>
                {renderFooter(planIdx + 1)}
              </div>
            );
          })
        )}

        {/* Fixed closing page, printed after the plans — and on its own when there are none */}
        <div className="pdf-page-card">
          {renderHeader(BRAND_ACCENT)}
          {CLOSING_NOTES.map((section, sIdx) => (
            <div key={sIdx} style={{ flex: `${section.items.length} 0 auto`, display: "flex", flexDirection: "column", "--accent": section.accent } as React.CSSProperties}>
              <div className="pdf-strip" style={{ minHeight: "17mm", marginTop: sIdx === 0 ? undefined : "4.2mm" }}>
                <div className="pdf-strip-badge">{section.icon}</div>
                <div className="pdf-strip-title">{section.title}</div>
              </div>
              <div className="pdf-panel">
                {section.items.map((text, iIdx) => (
                  <div key={iIdx} className="pdf-rule-row">
                    <span className="pdf-rule-num">{iIdx + 1}</span>
                    <span>{text}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
          {renderFooter(Math.max(1, dietPlans.length) + 1)}
        </div>
      </div>
    </div>
  );
}
