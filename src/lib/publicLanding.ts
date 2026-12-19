import type { JsonRecord } from "@/types";
import { PLAN_KEYS } from "@/lib/formLabels";
import { planNumberOf, planOrderFrom } from "@/lib/planCards";
import { STORE_PROMO_PRODUCT_KEYS, STORE_PROMO_TEXTS } from "@/lib/storePromo";

/* What a visitor's browser is given of the landing content.
 *
 * The stored row is the content manager's whole document: plans that were
 * deleted, sections that are switched off, and keys left over from screens that
 * no longer read them. Anything handed to the browser can be read in the page
 * source or the network tab, shown or not, so only what the public pages draw
 * goes out.
 *
 * An allow-list: a new field on the landing page or the sign-in page has to be
 * added here, or the visitor sees its default. */

/** Texts outside any section that can be switched off. */
const GENERAL_TEXTS = [
  "skip_link",
  "nav_home", "nav_coach", "nav_membership", "nav_testimonials", "nav_offers", "nav_contact", "nav_cta",
  "hero_eyebrow", "hero_title", "hero_quote", "hero_sub", "hero_btn", "hero_btn2",
  "footer_tagline", "footer_links_title", "footer_copy",
  "login_title", "login_subtitle",
];

/** Pictures outside any section, the order of the plans, and the switches. */
const GENERAL_VALUES = [
  "hero_bg_url", "login_bg_url",
  "plan_order",
  "section_coach_active", "section_testimonials_active", "section_membership_active",
  "section_offers_active", "section_store_active", "section_contact_active",
  "coach_stats_active", "promo_popup_active", "store_button_active", "christmas_effect_active",
  "distant_lights_active",
];

const COACH_TEXTS = ["coach_eyebrow", "coach_title", "coach_name", "coach_cert", "coach_bio1", "coach_bio2"];
const COACH_STATS = [
  "coach_stat1_num", "coach_stat1_text",
  "coach_stat2_num", "coach_stat2_text",
  "coach_stat3_num", "coach_stat3_text",
];
const CONTACT_TEXTS = [
  "contact_eyebrow", "contact_title",
  "contact_phone_label", "contact_phone",
  "contact_email_label", "contact_email",
  "contact_ig_label", "contact_ig",
];

/** The part of the stored landing content a visitor may receive. */
export function publicLandingContent(content: JsonRecord): JsonRecord {
  const out: JsonRecord = {};

  const values = (keys: readonly string[]) => {
    for (const key of keys) if (content[key] !== undefined) out[key] = content[key];
  };
  /* A text's own switch goes with it; a text that is switched off does not. */
  const texts = (keys: readonly string[]) => {
    for (const key of keys) {
      values([`${key}_active`]);
      if (content[`${key}_active`] !== "false") values([key]);
    }
  };
  const sectionOn = (name: string) => content[`section_${name}_active`] !== "false";

  const card = (id: string) => {
    values([`${id}_active`, `${id}_img_url`, `${id}_alt`]);
    texts([`${id}_badge`, `${id}_desc`, `${id}_services`, `${id}_features`, `${id}_note`]);
    /* The numbered rows are read only where no list is stored — see planCardFrom. */
    for (const i of [1, 2, 3]) {
      if (!Array.isArray(content[`${id}_services`])) {
        values([`${id}_p${i}_label`, `${id}_p${i}_val`, `${id}_p${i}_was`]);
      }
      if (!Array.isArray(content[`${id}_features`])) texts([`${id}_f${i}`]);
    }
  };

  const plans = planOrderFrom(content).filter((id) => planNumberOf(id) !== null);

  texts(GENERAL_TEXTS);
  values(GENERAL_VALUES);

  if (sectionOn("coach")) {
    values(["coach_img_url", "coach_img_alt"]);
    texts(COACH_TEXTS);
    if (content.coach_stats_active !== "false") texts(COACH_STATS);
  }

  if (sectionOn("testimonials")) {
    values(["testimonials"]);
    texts(["testi_eyebrow", "testi_title"]);
  }

  if (sectionOn("membership")) {
    texts(["mem_eyebrow", "mem_title", "card_btn"]);
    plans.forEach(card);
  }

  if (sectionOn("offers")) {
    texts(["off_eyebrow", "off_title", "off_card_btn"]);
    ["off_card1", "off_card2", "off_card3"].forEach(card);
    if (content.promo_popup_active !== "false") {
      values(["promo_title", "promo_desc", "promo_img_url", "promo_cta"]);
    }
  }

  if (sectionOn("store")) {
    texts(Object.keys(STORE_PROMO_TEXTS));
    values(STORE_PROMO_PRODUCT_KEYS);
  }

  if (sectionOn("contact")) {
    values(["contact_img_url", "contact_img_alt"]);
    texts(CONTACT_TEXTS);
  }

  /* The names alone, whatever is switched off: the trainee's dashboard calls a
     subscription by its name through `usePlanNames`. */
  values([...Object.values(PLAN_KEYS), ...plans.map((id) => `${id}_badge`)]);

  return out;
}
