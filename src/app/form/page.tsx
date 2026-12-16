import { getLandingContent } from "../admin/cms/actions";
import { isOfferValue, resolvePlanNames, type PlanNames } from "@/lib/planNames";
import FormClient from "./FormClient";
import type { JsonRecord } from "@/types";

/**
 * The intake form, with the packages named as the coach named them.
 *
 * The questionnaire itself is a client component and always was — it holds four
 * steps of local state and reads `?plan=` off the URL. What this wrapper adds is
 * the one thing it could not fetch for itself: the contents of `site_settings`,
 * where the panel stores what each plan and offer is called.
 *
 * Without it the form had its own fixed copy of those six names, so renaming a
 * package in the panel changed the card on the landing page and left the form,
 * and the WhatsApp message it composes, saying the old one.
 *
 * The same split the home page uses — a server page that reads the row, a
 * client component that renders it.
 */
export const dynamic = "force-dynamic";

export default async function FormPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const settings = await getLandingContent();
  const content = settings ? (settings.content_ar as JsonRecord) : null;
  let planNames = resolvePlanNames(content);

  /* The picker offers only what the home page offers: a section switched off
     takes its plans out of the list. Not for a renewal, where the subscriber may
     be on one of those plans, nor for a link that already names its plan. */
  const { plan, renew } = await searchParams;
  if (!plan && renew !== "true") {
    const offered: PlanNames = Object.fromEntries(
      Object.entries(planNames).filter(
        ([value]) => content?.[`section_${isOfferValue(value) ? "offers" : "membership"}_active`] !== "false",
      ),
    );
    /* With both sections off the list stays whole: an empty one would leave a
       required field nobody could fill. */
    if (Object.keys(offered).length > 0) planNames = offered;
  }

  return <FormClient planNames={planNames} />;
}
