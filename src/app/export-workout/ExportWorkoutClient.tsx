"use client";
import React, { useState } from "react";
import { isCustomExercise, isSupersetExercise, type Day, type DayExercise } from "@/types/admin";
import { optimizedSrc } from "@/lib/imageOptim";

/* `reps` is stored as an array, a bare string, or a number depending on which
   version of the builder wrote the row — so it is read through this rather than
   assumed to have a `.length`. A string has one too, and it counts characters. */
function asReps(reps: DayExercise["reps"]): string[] {
  if (Array.isArray(reps)) return reps;
  if (reps === undefined || reps === null) return [];
  return [String(reps)];
}

/* One accent per training day: the site's own day colours, darkened enough to
   read as text on white paper. Wraps after eight. */
const DAY_ACCENTS = ["#b7791f", "#c2410c", "#047857", "#7e22ce", "#b91c1c", "#be185d", "#0f766e", "#6d28d9"];
const BRAND_ACCENT = "#2563eb";

const exerciseCountText = (n: number) =>
  n === 1 ? "تمرين واحد" : n === 2 ? "تمرينين" : `${n} ${n <= 10 ? "تمارين" : "تمرين"}`;

/* `size` is any CSS length; the width follows it. */
const PlayIcon = ({ size, color }: { size: string; color: string }) => (
  <svg viewBox="0 0 10 12" style={{ height: size, width: `calc(${size} * 0.84)`, flexShrink: 0 }} aria-hidden="true"><path d="M1 1.2v9.6L9.2 6z" fill={color} stroke={color} strokeWidth="1" strokeLinejoin="round" /></svg>
);

/* The fixed first page of every workout PDF: the same four explainer videos
   for every trainee, so they live here rather than in the database. Changing
   one is an edit to this list. */
const INTRO_VIDEOS = [
  { title: "شرح الاحماء", subtitle: "شلون تجهز جسمك قبل التمرين", url: "https://drive.google.com/file/d/1ZENcylyWlz1rETS_Vys3Bb-ifNMBGeJP/view?usp=drivesdk" },
  { title: "شرح الفشل العضلي", subtitle: "متى توقف السيت ومتى تكمل", url: "https://drive.google.com/file/d/1wiIjuUU470VdrkP_tHvhI9qy4OdujjyA/view?usp=drivesdk" },
  { title: "شرح تسجيل أوزان التمرين", subtitle: "طريقة تسجيل الأوزان داخل الموقع", url: "https://drive.google.com/file/d/1jMq8bk2b4QSpUytwr5nK8kLdln0WQZOe/view?usp=drivesdk" },
  { title: "شلون تقلل تشنج بداية التمرين", subtitle: "نصائح لأول أسبوعين", url: "https://drive.google.com/file/d/1aJYAxudl_3o2NHASI9aqZxxuLXb-bqSz/view?usp=drivesdk" },
];

interface ExportWorkoutClientProps {
  title: string;
  traineeName: string;
  startDate: string;
  weight: string;
  height: string;
  goal: string;
  days: Day[];
  videoMap: Record<string, string>;
  /** Google Drive link per exercise — what the PDF links to. */
  driveMap?: Record<string, string>;
  muscleMap?: Record<string, string>;
  courseId?: string | null;
  cycleId?: string | null;
  profileId?: string | null;
}

export default function ExportWorkoutClient({
  traineeName,
  startDate,
  weight,
  height,
  goal,
  days,
  videoMap,
  driveMap = {},
  muscleMap = {},
  courseId,
  cycleId,
  profileId,
}: ExportWorkoutClientProps) {
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloaded, setDownloaded] = useState(false);

  const getDayMuscles = (d: Day) => {
    // If the coach explicitly selected muscles in the builder, they take absolute precedence.
    if (Array.isArray(d.muscles) && d.muscles.length > 0) {
      const filtered = d.muscles.filter((m) => typeof m === "string" && m.trim() !== "" && m !== "الكل");
      if (filtered.length > 0) return filtered;
    }

    const exMuscles = new Set<string>();
    const exercises = Array.isArray(d.exercises) ? d.exercises : [];
    
    // Auto-calculate from the actual exercises assigned to this day ONLY if no muscles were selected
    exercises.forEach((ex: DayExercise) => {
      // Prioritize live DB muscle mapping over the JSON snapshot if available
      const mStr = muscleMap[ex.refId || ""] || muscleMap[ex.id || ""] || muscleMap[ex.name_ar || ""] || ex.target_muscle || "";
      if (mStr) {
        mStr.split(/[,،]/).forEach((m: string) => {
          const cleaned = m.trim();
          if (cleaned && cleaned !== "عام" && cleaned !== "الكل") {
            exMuscles.add(cleaned);
          }
        });
      }
    });

    const arr = Array.from(exMuscles);
    return arr.length > 0 ? arr : ["تمارين شاملة"];
  };

  const downloadPDF = async () => {
    setIsDownloading(true);
    try {
      // Rendered server-side by Chrome's own print engine (Puppeteer), not
      // html2canvas — the PDF gets real, selectable text instead of a
      // rasterized screenshot.
      const params = new URLSearchParams();
      if (courseId) params.set("courseId", courseId);
      if (cycleId) params.set("cycleId", cycleId);
      if (profileId) params.set("profileId", profileId);

      const res = await fetch(`/api/export-workout/pdf?${params.toString()}`);
      if (!res.ok) throw new Error(`PDF generation failed: ${res.status}`);
      const blob = await res.blob();

      const cleanName = (traineeName || "المشترك").trim().replace(/[\\/*?:"<>|]/g, "_");
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `النظام-التدريبي-${cleanName}.pdf`;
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

  const formatRest = (ex: DayExercise) => {
    if (ex.rest_from && ex.rest_to) {
      const mapUnit = (u?: string) => (u === "دقيقة" || u === "min" || u === "mins" || u === "دقائق" ? "min" : "sec");
      const fU = mapUnit(ex.rest_from_unit);
      const tU = mapUnit(ex.rest_to_unit);
      if (fU === tU && ex.rest_from === ex.rest_to) return `${ex.rest_from} ${fU}`;
      if (fU === tU) return `${ex.rest_from} - ${ex.rest_to} ${fU}`;
      return `${ex.rest_from} ${fU} - ${ex.rest_to} ${tU}`;
    }
    const rt = String(ex.rest_time || "60 - 90 sec");
    return rt
      .replace(/من/g, "")
      .replace(/إلى/g, "-")
      .replace(/ثانية|ثواني|ثوان/g, "sec")
      .replace(/دقيقة|دقائق/g, "min")
      .trim();
  };

  const maxSetsInAll = Math.max(
    1,
    ...days.flatMap((d) => (Array.isArray(d.exercises) ? d.exercises.flatMap((e) => (isSupersetExercise(e) ? e.items ?? [] : [e])).map((e) => e.sets ?? asReps(e.reps).length ?? 3) : [3]))
  );

  /* Long values step down a size so the header cards keep their height. */
  const renderHeader = (accent: string) => (
    <>
      <div className="pdf-head" style={{ "--accent": accent } as React.CSSProperties}>
        <div className="pdf-name-card">
          <div className="pdf-eyebrow"><span className="pdf-dot" />النظام التدريبي</div>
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
        /* Self-hosted rather than Google Fonts CDN so the PDF-rendering browser
           (Puppeteer) never depends on an external network fetch succeeding in time. */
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

        /* globals.css has ":lang(ar) *:not(.app-icon) { font-family: ... !important }",
           which outranks a plain "*" selector on specificity alone even with !important
           on both sides — hence the id selector here to win the cascade. */
        #pdf-export-root, #pdf-export-root * {
          font-family: 'Cairo', sans-serif !important;
        }

        .pdf-export-wrapper {
          font-family: 'Cairo', sans-serif !important;
        }

        /* Exactly one A4 sheet. */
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

        .pdf-muscles {
          margin-inline-start: auto;
          display: flex;
          flex-wrap: wrap;
          justify-content: flex-end;
          gap: 1mm 1.6mm;
          max-width: 60%;
        }

        .pdf-muscle {
          display: flex;
          align-items: center;
          height: 7.9mm;
          padding: 0 3.2mm;
          border: 0.28mm solid rgba(15, 23, 42, 0.18);
          border-radius: 99mm;
          background: rgba(15, 23, 42, 0.06);
          font-size: 3.1mm;
          font-weight: 500;
          color: #334155;
          white-space: nowrap;
        }

        /* table-layout:fixed keeps every set column exactly the same width; the
           rows share whatever height is left in the panel. */
        .table-grid {
          width: 100%;
          flex: 1 0 auto;
          border-collapse: separate;
          border-spacing: 0;
          table-layout: fixed;
          text-align: center;
        }

        .table-grid th {
          height: var(--head-h);
          padding: 0 1.5mm;
          background: rgba(15, 23, 42, 0.04);
          border-bottom: 0.28mm solid rgba(37, 99, 235, 0.45);
          color: #334155;
          font-size: var(--head-font);
          font-weight: 600;
          white-space: nowrap;
        }

        .table-grid td {
          /* As tall as a row with a video button, so title rows match. */
          height: calc(var(--video-h) + var(--cell-pad) * 2 + 0.28mm);
          padding: var(--cell-pad) 1.5mm;
          border-bottom: 0.28mm solid rgba(15, 23, 42, 0.1);
          vertical-align: middle;
          font-size: var(--rest-font);
          font-weight: 600;
          line-height: 1.3;
          overflow-wrap: anywhere;
        }

        .table-grid tr:last-child td,
        .table-grid td.is-last {
          border-bottom: none;
        }

        .table-grid .cell-num {
          font-weight: 500;
          color: #64748b;
          padding-inline: 0.5mm;
          overflow-wrap: normal;
        }

        .table-grid .cell-name {
          text-align: right;
          font-size: var(--name-font);
          font-weight: 700;
        }

        .table-grid .cell-name.is-long {
          font-size: calc(var(--name-font) * 0.85);
        }

        .table-grid .cell-rest {
          direction: ltr;
          padding-inline: 0.5mm;
          color: #2563eb;
        }

        .table-grid .cell-custom {
          text-align: right;
          color: #334155;
          font-weight: 500;
        }

        .table-grid .superset td {
          background: color-mix(in srgb, var(--accent) 7%, #fff);
        }

        .table-grid .superset .cell-num {
          box-shadow: inset -0.8mm 0 0 var(--accent);
          padding-inline-start: 1.2mm;
        }

        .table-grid .superset-title td {
          color: var(--accent);
          font-size: calc(var(--name-font) * 0.8);
          font-weight: 700;
        }

        .pdf-rep {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-width: 9.4mm;
          max-width: 100%;
          min-height: var(--chip-h);
          padding: 0 0.8mm;
          border: 0.28mm solid rgba(15, 23, 42, 0.12);
          border-radius: 2.1mm;
          background: #f1f5f9;
          font-size: var(--rep-font);
          font-weight: 700;
          line-height: 1.15;
          vertical-align: middle;
        }

        .pdf-rep.is-text {
          font-size: calc(var(--rep-font) * 0.8);
          overflow-wrap: normal;
        }

        .pdf-dash {
          color: #94a3b8;
          font-size: var(--rep-font);
          font-weight: 700;
        }

        .pdf-video {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: calc(var(--video-h) * 1.25);
          height: var(--video-h);
          border: 0.28mm solid rgba(37, 99, 235, 0.45);
          border-radius: 2.1mm;
          background: rgba(37, 99, 235, 0.16);
          vertical-align: middle;
        }

        .pdf-intro-card {
          flex: 1 1 0;
          display: flex;
          align-items: center;
          margin-top: 2.9mm;
          padding: 0 6mm;
          border: 0.28mm solid rgba(15, 23, 42, 0.1);
          border-radius: 4.2mm;
          background: #fff;
        }

        .pdf-intro-num {
          width: 7mm;
          margin-inline-end: 10mm;
          text-align: center;
          font-size: 11mm;
          font-weight: 700;
          line-height: 1;
          color: rgba(37, 99, 235, 0.28);
        }

        .pdf-intro-button {
          margin-inline-start: auto;
          flex-shrink: 0;
          width: 35.7mm;
          height: 10.7mm;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 3.6mm;
          border-radius: 3.2mm;
          background: #2563eb;
          color: #fff;
          font-size: 3.4mm;
          font-weight: 700;
          text-decoration: none;
        }

        /* On a phone, fit the whole A4 sheet to the screen instead of letting it
           overflow.

           The sheet is a fixed 210mm — about 794px — with everything inside it
           positioned in millimetres against that width, so it cannot be reflowed
           to a narrow screen without coming apart. On a 375px phone it simply ran
           off the right edge and the reader saw a slice of it. Scaling the whole
           thing down keeps every proportion and shows the full page, small but
           complete, which is what was asked for.

           The zoom property, rather than a transform scale, on purpose: it scales
           the layout box too, so there is no leftover empty band beside or below
           the shrunken sheet and no horizontal scrollbar. Where zoom is not
           supported the sheet just keeps its size — the same view as today, so
           nothing regresses.

           Screen only. The PDF is produced with page.pdf(), which renders with
           print media, so none of this reaches it — it stays true A4. The widths
           step down with the sheet's own fit points, not the site's layout
           breakpoints, because what has to fit here is a fixed 794px object, not
           a fluid column. (No back-tick marks in this comment: it lives inside a
           template-literal style block, where a back-tick would end the string.) */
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
          body, .pdf-export-wrapper {
            background: transparent !important;
            margin: 0 !important;
            padding: 0 !important;
            color: #000 !important;
          }
          .no-print {
            display: none !important;
          }
          .pdf-page-card {
            box-shadow: none !important;
            page-break-inside: avoid !important;
            break-inside: avoid !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .pdf-page-break {
            page-break-after: always !important;
            break-after: page !important;
          }
          .table-grid tr {
            page-break-inside: avoid !important;
          }
          /* No page margin: the template image is full-bleed and already carries
             its own 5mm margins, so Chrome must not add a second set on top. */
          @page {
            size: A4 portrait;
            margin: 0;
          }
        }
      ` }} />

      {/* Action Bar (Not included in PDF download) */}
      <div className="no-print" style={{ maxWidth: "960px", margin: "0 auto 24px auto", display: "flex", justifyContent: "space-between", alignItems: "center", background: "#fff", padding: "16px 24px", borderRadius: "12px", boxShadow: "0 4px 12px rgba(0,0,0,0.05)" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: "1.25rem", fontWeight: 800, color: "#0f172a", fontFamily: "'Cairo', sans-serif" }}>
            النظام التدريبي - {traineeName}
          </h1>
        </div>
        <div style={{ display: "flex", gap: "12px", alignItems: "center" }}>
          <button
            onClick={downloadPDF}
            disabled={isDownloading}
            style={{
              padding: "10px 20px",
              background: isDownloading ? "#64748b" : downloaded ? "#10b981" : "#0F4E79",
              color: "#fff",
              border: "none",
              borderRadius: "8px",
              fontWeight: 700,
              cursor: isDownloading ? "wait" : "pointer",
              fontSize: "1rem",
              display: "inline-flex",
              alignItems: "center",
              gap: "8px",
              transition: "background-color 0.2s",
              fontFamily: "'Cairo', sans-serif"
            }}
          >
            {isDownloading ? "جاري التجهيز..." : downloaded ? "تم التحميل" : "تحميل النظام التدريبي PDF"}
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

      {/* Document PDF Content Area - Multi-Page structure */}
      <div id="pdf-content-area" style={{ maxWidth: "960px", margin: "0 auto" }}>
        {/* Fixed intro page, printed before the days — and on its own when there are none */}
        <div className="pdf-page-card">
          {renderHeader(BRAND_ACCENT)}
          <div className="pdf-strip" style={{ "--accent": BRAND_ACCENT } as React.CSSProperties}>
            <div className="pdf-strip-badge"><PlayIcon size="3mm" color={BRAND_ACCENT} /></div>
            <div>
              <div className="pdf-strip-title">قبل ما تبدأ</div>
              <div className="pdf-strip-sub">أربع فيديوهات قصيرة لازم تشوفها قبل أول تمرين</div>
            </div>
          </div>
          {INTRO_VIDEOS.map((v, vIdx) => (
            <div key={vIdx} className="pdf-intro-card" style={vIdx === 0 ? { marginTop: "3.5mm" } : undefined}>
              <div className="pdf-intro-num">{vIdx + 1}</div>
              <div>
                <div className="pdf-strip-title" style={{ marginBottom: "2.4mm" }}>{v.title}</div>
                <div className="pdf-strip-sub" style={{ fontSize: "3.2mm" }}>{v.subtitle}</div>
              </div>
              <a href={v.url} target="_blank" rel="noreferrer" aria-label={`فيديو ${v.title}`} className="pdf-intro-button">
                <PlayIcon size="2.1mm" color="#fff" />
                شاهد الفيديو
              </a>
            </div>
          ))}
          {renderFooter(1)}
        </div>
        <div className="no-print" style={{ height: "32px" }} />
        <div className="pdf-page-break" style={{ pageBreakAfter: "always", breakAfter: "page" }} />

        {days.length === 0 ? (
          <div className="pdf-page-card">
            {renderHeader(BRAND_ACCENT)}
            <div style={{ textAlign: "center", padding: "60px", color: "#64748b", fontSize: "1.3rem", fontWeight: 700, flex: "1 0 auto" }}>
              لا توجد بيانات تمارين لعرضها في هذا الجدول.
            </div>
            {renderFooter(2)}
          </div>
        ) : (
          days.map((d, dayIdx) => {
            const dayTitle = d.title || `اليوم التدريبي ${dayIdx + 1}`;
            const accent = DAY_ACCENTS[dayIdx % DAY_ACCENTS.length];
            const muscles = getDayMuscles(d);
            const exercises = Array.isArray(d.exercises) ? d.exercises : [];
            const dayMaxSets = Math.max(1, ...exercises.map((e) => e.sets ?? asReps(e.reps).length ?? 3), maxSetsInAll);

            /* Rows on the page, a superset taking one for its title. Each tier
               still fits when every name in it runs onto a second line. */
            const count = exercises.reduce((n, e) => n + (isSupersetExercise(e) ? (e.items ?? []).length + 1 : 1), 0);
            let strip = "19.5mm";
            let head = "10.8mm";
            let headFont = "3mm";
            let cellPad = "1.2mm";
            let nameFont = "4.1mm";
            let repFont = "3.9mm";
            let restFont = "3.5mm";
            let chip = "7.1mm";
            let video = "10.4mm";

            if (count > 22) {
              strip = "14mm"; head = "7mm"; headFont = "2.6mm"; cellPad = "0.25mm"; nameFont = "2.6mm"; repFont = "2.6mm"; restFont = "2.5mm"; chip = "4.2mm"; video = "5.4mm";
            } else if (count > 18) {
              strip = "14mm"; head = "8mm"; headFont = "2.8mm"; cellPad = "0.4mm"; nameFont = "3mm"; repFont = "3mm"; restFont = "2.8mm"; chip = "5.2mm"; video = "7.4mm";
            } else if (count > 14) {
              strip = "17mm"; head = "9mm"; cellPad = "0.7mm"; nameFont = "3.5mm"; repFont = "3.4mm"; restFont = "3.1mm"; chip = "6mm"; video = "8.6mm";
            } else if (count > 10) {
              cellPad = "1mm"; nameFont = "3.9mm"; repFont = "3.7mm"; restFont = "3.3mm"; chip = "6.6mm"; video = "9.6mm";
            }

            const sizes = {
              "--accent": accent,
              "--head-h": head,
              "--head-font": headFont,
              "--cell-pad": cellPad,
              "--name-font": nameFont,
              "--rep-font": repFont,
              "--rest-font": restFont,
              "--chip-h": chip,
              "--video-h": video,
            } as React.CSSProperties;

            const nameClass = (name: string | undefined) => (String(name ?? "").length > 40 ? "cell-name is-long" : "cell-name");

            /* A rep can be a word ("فشل") or a range as well as a number; those
               are set smaller so they stay inside the box. */
            const renderRep = (val: string | null) =>
              val === null || val === "—" ? (
                <span className="pdf-dash">—</span>
              ) : (
                <span className={/[a-zA-Z\u0600-\u06FF]/.test(val) || val.length > 4 ? "pdf-rep is-text" : "pdf-rep"}>{val}</span>
              );

            return (
              <React.Fragment key={dayIdx}>
                {/* Each Day has its own dedicated PDF page block */}
                <div className="pdf-page-card" style={sizes}>
                  {renderHeader(accent)}

                  <div className="pdf-strip" style={{ minHeight: strip }}>
                    <div className="pdf-strip-badge">{dayIdx + 1}</div>
                    <div>
                      <div className="pdf-strip-title">{dayTitle}</div>
                      {exercises.length > 0 && <div className="pdf-strip-sub">{exerciseCountText(exercises.length)}</div>}
                    </div>
                    <div className="pdf-muscles">
                      {muscles.map((m, mIdx) => (
                        <span key={mIdx} className="pdf-muscle">{m}</span>
                      ))}
                    </div>
                  </div>

                  <div className="pdf-panel">
                    <table className="table-grid">
                      <thead>
                        <tr>
                          <th style={{ width: "10.1mm" }}>ت</th>
                          <th style={{ textAlign: "right" }}>اسم التمرين</th>
                          {Array.from({ length: dayMaxSets }).map((_, sIdx) => (
                            <th key={sIdx} style={{ width: dayMaxSets > 5 ? "12.5mm" : "15mm" }}>
                              سيت {sIdx + 1}
                            </th>
                          ))}
                          <th style={{ width: "20mm", padding: 0 }}>وقت الراحة</th>
                          <th style={{ width: "20mm" }}>فيديو</th>
                        </tr>
                      </thead>
                      <tbody>
                        {exercises.length === 0 ? (
                          <tr>
                            <td colSpan={4 + dayMaxSets} style={{ padding: "28px", color: "#64748b" }}>
                              لا توجد تمارين مسجلة في هذا اليوم
                            </td>
                          </tr>
                        ) : (
                          exercises.map((ex, exIdx) => {
                            /* A superset: a title row, then one row per
                               exercise, with one rest cell spanning them. */
                            if (isSupersetExercise(ex)) {
                              const items = ex.items ?? [];
                              return (
                                <React.Fragment key={exIdx}>
                                  <tr className="superset superset-title">
                                    <td className="cell-num">{exIdx + 1}</td>
                                    <td colSpan={dayMaxSets + 3} style={{ textAlign: "right" }}>
                                      سوبر سيت — {items.length > 2 ? "التمارين" : "التمرينين"} ورا بعض بدون راحة
                                    </td>
                                  </tr>
                                  {items.map((item, itemIdx) => {
                                    const itemReps = asReps(item.reps);
                                    const itemSetCount = item.sets ?? itemReps.length ?? 3;
                                    const itemPlayed = item.video_url || videoMap[item.refId || ""] || videoMap[item.name_ar || ""] || "";
                                    const itemVideo = driveMap[itemPlayed] || driveMap[item.refId || ""] || driveMap[item.name_ar || ""] || itemPlayed;
                                    return (
                                      <tr key={`${exIdx}-${itemIdx}`} className="superset">
                                        <td className="cell-num">{exIdx + 1}.{itemIdx + 1}</td>
                                        <td className={nameClass(item.name_ar)}>{item.name_ar || "تمرين غير مسمى"}</td>
                                        {Array.from({ length: dayMaxSets }).map((_, sIdx) => (
                                          <td key={sIdx} style={{ paddingInline: "0.8mm" }}>
                                            {renderRep(sIdx < itemSetCount ? String(itemReps[sIdx] ?? itemReps[itemReps.length - 1] ?? "10") : null)}
                                          </td>
                                        ))}
                                        {itemIdx === 0 && (
                                          <td rowSpan={items.length} className={exIdx === exercises.length - 1 ? "cell-rest is-last" : "cell-rest"}>
                                            {formatRest(ex)}
                                          </td>
                                        )}
                                        <td>
                                          {itemVideo && /^https?:\/\//i.test(itemVideo.trim()) ? (
                                            <a href={itemVideo.trim()} target="_blank" rel="noreferrer" className="pdf-video" aria-label="رابط الفيديو">
                                              <PlayIcon size="calc(var(--video-h) * 0.4)" color="#2563eb" />
                                            </a>
                                          ) : (
                                            <span className="pdf-dash">—</span>
                                          )}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </React.Fragment>
                              );
                            }

                            /* Custom rows are a title plus four free-text
                               columns. They have no sets, reps or rest, so the
                               standard cells below printed a rep of "10", a
                               row of dashes and a "60 - 90 sec" the coach never
                               entered. Print what was written instead, across
                               the columns those numbers would have filled. */
                            if (isCustomExercise(ex)) {
                              const cols = [ex.custom_col_1, ex.custom_col_2, ex.custom_col_3, ex.custom_col_4]
                                .map((c: unknown) => String(c ?? "").trim())
                                .filter(Boolean);
                              return (
                                <tr key={exIdx}>
                                  <td className="cell-num">{exIdx + 1}</td>
                                  <td className={nameClass(ex.name_ar)}>{ex.name_ar || "تمرين غير مسمى"}</td>
                                  <td colSpan={dayMaxSets + 1} className="cell-custom">
                                    {cols.length > 0 ? cols.join(" · ") : <span className="pdf-dash">—</span>}
                                  </td>
                                  <td><span className="pdf-dash">—</span></td>
                                </tr>
                              );
                            }

                            const repsArr = Array.isArray(ex.reps)
                              ? ex.reps
                              : typeof (ex.reps as unknown) === "string"
                                ? String(ex.reps).split(/[-–,،]/).map((x) => x.trim()).filter(Boolean)
                                : ["10"];
                            const setCount = ex.sets ?? repsArr.length ?? 3;
                            const playedUrl = ex.video_url || videoMap[ex.refId || ""] || videoMap[ex.name_ar || ""] || "";
                            const videoUrl = driveMap[playedUrl] || driveMap[ex.refId || ""] || driveMap[ex.name_ar || ""] || playedUrl;

                            return (
                              <tr key={exIdx}>
                                <td className="cell-num">{exIdx + 1}</td>
                                <td className={nameClass(ex.name_ar)}>{ex.name_ar || "تمرين غير مسمى"}</td>
                                {Array.from({ length: dayMaxSets }).map((_, sIdx) => (
                                  <td key={sIdx} style={{ paddingInline: "0.8mm" }}>
                                    {renderRep(sIdx < setCount ? String(repsArr[sIdx] ?? repsArr[repsArr.length - 1] ?? "10") : null)}
                                  </td>
                                ))}
                                <td className="cell-rest">{formatRest(ex)}</td>
                                <td>
                                  {videoUrl && /^https?:\/\//i.test(videoUrl.trim()) ? (
                                    <a href={videoUrl.trim()} target="_blank" rel="noreferrer" className="pdf-video" aria-label="رابط الفيديو">
                                      <PlayIcon size="calc(var(--video-h) * 0.4)" color="#2563eb" />
                                    </a>
                                  ) : (
                                    <span className="pdf-dash">—</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>

                  {renderFooter(dayIdx + 2)}
                </div>

                {/* Explicit Page Break between Days */}
                {dayIdx < days.length - 1 && (
                  <>
                    <div className="no-print" style={{ height: "32px" }} />
                    <div className="pdf-page-break" style={{ pageBreakAfter: "always", breakAfter: "page" }} />
                  </>
                )}
              </React.Fragment>
            );
          })
        )}
      </div>
    </div>
  );
}
