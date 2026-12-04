"use client";

import { useEffect } from "react";
import { RICH_TEXT_KEYS } from "@/lib/richText";

/**
 * Writing on the home page itself, inside the content manager.
 *
 * The manager frames `/cms-preview?edit=1` and this runs in that frame. Every
 * piece of copy on the page already names its field — `data-i18n="hero_title"`
 * is on the heading itself — so a click on one is enough to know what is being
 * edited: the element becomes editable in place, and each keystroke goes up to
 * the manager as `{ key, value }`, which writes it into the same draft the form
 * fields edit. Nothing here saves anything; the manager owns the draft.
 *
 * Everything else is changed in a settings window the manager opens over the
 * page. Each section and each plan or offer card carries a pen that asks for
 * its own settings, and a click on a photo asks for the field that photo is in.
 *
 * Messages go to this origin only, and are read only from the parent window
 * on this origin, for the same reason the existing preview channel checks it.
 */

export type InlineEditorMessage =
  | { type: "CMS_FRAME_READY" }
  | { type: "CMS_INLINE_EDIT"; key: string; value: string }
  /* `open` is false for a click that only says where on the page the coach is. */
  | { type: "CMS_INLINE_SELECT"; key: string | null; section: string | null; card: string | null; open: boolean };

const IMAGE_SUFFIX = "-img-el";

/** `coach-img-el` → `coach_img_url`, `card2-img-el` → `card2_img_url`. */
function imageKeyOf(target: Element): string | null {
  const img = target.closest(`img[id$="${IMAGE_SUFFIX}"]`);
  if (!img) return null;
  return `${img.id.slice(0, -IMAGE_SUFFIX.length).replace(/-/g, "_")}_img_url`;
}

/** The plan or offer card an element is in, by the prefix its fields are stored
 *  under: `card2`, `off_card2`. */
function cardOf(target: Element): string | null {
  const card = target.closest<HTMLElement>("[data-plan-card], [data-offer-card]");
  if (!card) return null;
  return card.dataset.planCard ? `card${card.dataset.planCard}` : `off_card${card.dataset.offerCard}`;
}

const PEN_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/></svg>';

/** Puts a pen on every section and card that does not have one yet. */
function placePens() {
  document.querySelectorAll<HTMLElement>("main section[id], [data-plan-card], [data-offer-card]").forEach((host) => {
    if (host.querySelector(":scope > .cms-pen")) return;
    const isSection = host.tagName === "SECTION";
    const pen = document.createElement("button");
    pen.type = "button";
    pen.className = `cms-pen${isSection ? " is-section" : ""}`;
    pen.setAttribute("aria-label", isSection ? "تعديل القسم" : "تعديل البطاقة");
    pen.innerHTML = isSection ? `${PEN_ICON}<span>تعديل القسم</span>` : PEN_ICON;
    host.appendChild(pen);
  });
}

/** The copy element under the pointer, if it is one the coach can write on. */
function copyOf(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const el = target.closest<HTMLElement>("[data-i18n]");
  if (!el || el.hidden) return null;
  return el;
}

function valueOf(el: HTMLElement): string {
  const key = el.dataset.i18n ?? "";
  return RICH_TEXT_KEYS.has(key) ? el.innerHTML : el.textContent ?? "";
}

/** The element being written in right now, if any. */
function editingElement(): HTMLElement | null {
  const active = document.activeElement;
  return active instanceof HTMLElement && active.isContentEditable && active.dataset.i18n
    ? active
    : null;
}

export function useInlineEditor(enabled: boolean) {
  useEffect(() => {
    if (!enabled || window.parent === window) return;

    const origin = window.location.origin;
    const send = (message: InlineEditorMessage) => window.parent.postMessage(message, origin);
    const root = document.documentElement;
    root.classList.add("cms-inline-editing");

    /* Made editable on the way down rather than on click, so the browser's own
       handling of the press puts the caret exactly where the coach pointed. */
    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const el = copyOf(e.target);
      if (!el || el.isContentEditable) return;
      const rich = RICH_TEXT_KEYS.has(el.dataset.i18n ?? "");
      /* Plain-text editing keeps pasted formatting and stray markup out of every
         field but the one that is allowed it. Older engines refuse the value
         outright, and those fall back to ordinary editing with paste handled
         below. */
      try {
        el.contentEditable = rich ? "true" : "plaintext-only";
      } catch {
        el.contentEditable = "true";
      }
      el.spellcheck = false;
    };

    const select = (target: Element, key: string | null, open: boolean) =>
      send({
        type: "CMS_INLINE_SELECT",
        key,
        section: target.closest("section[id]")?.id ?? null,
        card: cardOf(target),
        open,
      });

    const onClick = (e: MouseEvent) => {
      if (!(e.target instanceof Element)) return;
      const copy = copyOf(e.target);
      const imageKey = copy ? null : imageKeyOf(e.target);
      select(e.target, copy?.dataset.i18n ?? imageKey, imageKey !== null || e.target.closest(".cms-pen") !== null);
    };

    const onInput = (e: Event) => {
      const el = copyOf(e.target);
      if (!el || !el.isContentEditable) return;
      send({ type: "CMS_INLINE_EDIT", key: el.dataset.i18n ?? "", value: valueOf(el) });
    };

    /* Enter finishes the edit — every field is a line or a sentence. The one
       field allowed markup takes Shift+Enter as its line break, which is the
       `<br />` its headline is written with. */
    const onKeyDown = (e: KeyboardEvent) => {
      /* The preview guard swallows Enter and Space on every control, so a pen
         reached with the keyboard is answered here. */
      if ((e.key === "Enter" || e.key === " ") && e.target instanceof Element && e.target.closest(".cms-pen")) {
        e.preventDefault();
        select(e.target, null, true);
        return;
      }
      const el = editingElement();
      if (!el) return;
      if (e.key === "Escape") {
        el.blur();
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        if (e.shiftKey && RICH_TEXT_KEYS.has(el.dataset.i18n ?? "")) {
          document.execCommand("insertLineBreak");
        } else {
          el.blur();
        }
      }
    };

    /* Text only, whatever was copied — a paste from a web page or a document
       would otherwise bring its styling into the headline. */
    const onPaste = (e: ClipboardEvent) => {
      if (!editingElement()) return;
      e.preventDefault();
      const text = (e.clipboardData?.getData("text/plain") ?? "").replace(/\s+/g, " ");
      document.execCommand("insertText", false, text);
    };

    const onFocusOut = (e: FocusEvent) => {
      const el = copyOf(e.target);
      if (el?.isContentEditable) el.removeAttribute("contenteditable");
    };

    /* The manager asks for a section when the coach picks its tab. */
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== origin || e.source !== window.parent) return;
      if (e.data?.type !== "CMS_SCROLL_TO" || typeof e.data.id !== "string") return;
      const behavior: ScrollBehavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth";
      if (e.data.id === "home") window.scrollTo({ top: 0, behavior });
      else document.getElementById(e.data.id)?.scrollIntoView({ behavior, block: "start" });
    };

    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("input", onInput, true);
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("paste", onPaste, true);
    document.addEventListener("focusout", onFocusOut, true);
    window.addEventListener("message", onMessage);

    /* Cards and sections come and go with the draft — a plan added, the first
       result written — so the pens are topped up whenever the page changes. */
    placePens();
    let penFrame = 0;
    const pens = new MutationObserver(() => {
      cancelAnimationFrame(penFrame);
      penFrame = requestAnimationFrame(placePens);
    });
    pens.observe(document.querySelector("main") ?? document.body, { childList: true, subtree: true });

    send({ type: "CMS_FRAME_READY" });

    return () => {
      root.classList.remove("cms-inline-editing");
      pens.disconnect();
      cancelAnimationFrame(penFrame);
      document.querySelectorAll(".cms-pen").forEach((pen) => pen.remove());
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("input", onInput, true);
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("paste", onPaste, true);
      document.removeEventListener("focusout", onFocusOut, true);
      window.removeEventListener("message", onMessage);
    };
  }, [enabled]);
}
