"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import AppToaster from "@/components/ui/AppToaster";
import type { NutritionSource, TraineeOption } from "@/types/admin";
import { CustomSelect } from "@/components/CustomSelect";
import {
  MAX_PLANS_PER_TRAINEE,
  defaultPlanName,
  itemFromSource,
  getCategoryBadge,
  normalizeFoodCategory,
  type DietPlan,
  type MealsData,
  type Meal,
} from "@/types/diet";
import {
  saveDietPlanAction,
  deleteDietPlanAction,
  saveGeneralDietPlanAction,
  deleteGeneralDietPlanAction,
  loadDietTemplateAction,
} from "./actions";
import { Icon } from "@/components/Icon";
import AdminModal from "../../components/AdminModal";
import { arabicCount, CHOICE, MEAL } from "@/lib/arabicCount";
import "../diet.css";
import "./plan.css";
/* For the `bldr-tpl` rules: "start from an existing one" is the same window
   here as in the programme builder. */
import "../../builder/builder.css";
import { normalizeArabic, arabicIncludes } from "@/lib/arabicSearch";
import { confirmDialog } from "@/lib/confirmDialog";
import TraineeIntakeHelp from "@/components/admin/TraineeIntakeHelp";

/* A plan the coach has started but not yet saved has no database id. Everything
   else about it behaves like a saved one, so the id is simply optional rather
   than a separate "draft" type. */
type EditablePlan = { id: string | null; name: string; position: number; meals: MealsData };

/** One existing diet in the "start from an existing one" list. Names and counts
 *  only — the meals of the one picked are fetched on their own. */
export type DietTemplate = {
  key: string;
  /** Its choices' rows, in slot order. */
  planIds: string[];
  name: string;
  /** Empty for a general template. */
  ownerName: string;
  meals: number;
};

const snapshot = (plan: EditablePlan) => JSON.stringify({ name: plan.name, meals: plan.meals });

function buildSnapshots(plans: EditablePlan[]): Record<number, string> {
  return Object.fromEntries(plans.map((p) => [p.position, snapshot(p)]));
}

/** Lowest slot the trainee is not already using, or null when both are taken.
 *  `blocked` are slots held by plans this screen does not show — the coach's,
 *  when a staff member is the one building. */
function nextFreePosition(plans: EditablePlan[], blocked: readonly number[] = []): number | null {
  for (let p = 1; p <= MAX_PLANS_PER_TRAINEE; p++) {
    if (!plans.some((plan) => plan.position === p) && !blocked.includes(p)) return p;
  }
  return null;
}



export default function DietPlanBuilder({
  trainees,
  sources,
  initialPlans,
  initialTraineeId,
  initialGeneralGroupId = "",
  initialGeneralName = "",
  blockedPositions = [],
  initialTemplates = [],
}: {
  trainees: TraineeOption[];
  sources: NutritionSource[];
  initialPlans: DietPlan[];
  initialTraineeId: string;
  /** The general template being edited, if any. Empty while a new one is written. */
  initialGeneralGroupId?: string;
  /** The diet's own name, a template's or a trainee's. Empty for a new one,
      and for one saved without it. */
  initialGeneralName?: string;
  /** Slots of this trainee taken by plans a staff member may not see. The
      server refuses a save into them; skipping them here is what keeps a new
      plan from being sent there at all. */
  blockedPositions?: number[];
  /** Diets a new one may start from. Empty while a saved diet is being edited. */
  initialTemplates?: DietTemplate[];
}) {
  const router = useRouter();

  /* With no trainee named, this screen is writing a general template — a diet
     with no owner, the way the programme builder saves a course with nobody on
     it. It holds the same two alternatives a trainee's diet does, numbered by
     the same `position`, so the tabs, the cap and the dirty tracking below are
     one piece of code serving both. What differs is only what makes two rows
     alternatives of each other: profile_id for a trainee, group_id here. */
  const isGeneral = !initialTraineeId;

  /* `?groupId=` named a template and the server found nothing — it has been
     deleted since the link was rendered. Seeding a blank one in that case would
     look like a new template and quietly create a second one on save; say so
     instead. */
  const generalMissing = isGeneral && initialGeneralGroupId !== "" && initialPlans.length === 0;

  /* A template the coach has just started has no rows behind it yet, so its
     first choice is seeded here rather than by the server, which has nothing to
     send. It carries no id, which is what makes the save below create rather
     than update — the same distinction `initialCourse?.id` draws in the
     programme builder. */
  const seedPlans: EditablePlan[] =
    isGeneral && !generalMissing && initialPlans.length === 0
      ? [{ id: null, name: "", position: 1, meals: [] }]
      : initialPlans;

  const [plans, setPlans] = useState<EditablePlan[]>(seedPlans);
  /* Seeded from what is on screen, not from what the server sent: a blank
     general plan nobody has typed into yet is not unsaved work, so it must not
     arm the save button or the "changes will be lost" question. For a trainee
     the two are the same list. */
  const [saved, setSaved] = useState<Record<number, string>>(() => buildSnapshots(seedPlans));
  const [activePosition, setActivePosition] = useState(seedPlans[0]?.position ?? 1);
  const [pickerMealId, setPickerMealId] = useState<string | null>(null);
  /* Set when the picker was opened to change an item: the pick replaces it. */
  const [pickerReplace, setPickerReplace] = useState<{ id: string; name: string } | null>(null);
  /* The item whose copy button was pressed; the dialog asks which meal. */
  const [itemToCopy, setItemToCopy] = useState<{ mealId: string; itemId: string; name: string } | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  /* Empty until the first save of a brand-new template, which is the one call
     that mints it. Held in state rather than read from the URL because the two
     choices are saved in one press and the second must carry the id the first
     just created — a `router.replace` cannot be awaited into that loop. */
  const [groupId, setGroupId] = useState(initialGeneralGroupId);
  /* The diet's name, held apart from the choices because it is not one of
     them: the two alternatives are documents inside it, and this is what the
     library calls the thing holding them. */
  const [generalName, setGeneralName] = useState(initialGeneralName);
  const [savedGeneralName, setSavedGeneralName] = useState(initialGeneralName);

  const activePlan = plans.find((p) => p.position === activePosition) ?? null;

  const dirtyPositions = useMemo(
    () => plans.filter((p) => snapshot(p) !== saved[p.position]).map((p) => p.position),
    [plans, saved]
  );

  /* Renaming a diet is an edit even when no choice was touched, so it arms the
     save button on its own. Not with no choice on screen: the name is stored on
     the choices, so there would be nothing to write it to. */
  const generalNameDirty = plans.length > 0 && generalName.trim() !== savedGeneralName;

  /* Switching trainee is a navigation, not local state: the plans belong to the
     URL, and the page remounts the builder on the new ?traineeId=. */
  const handleTraineeChange = async (id: string) => {
    if ((dirtyPositions.length > 0 || generalNameDirty) && !(await confirmDialog("هناك تعديلات غير محفوظة ستفقد. المتابعة؟"))) return;
    router.push(id ? `/admin/diet/plan?traineeId=${id}` : "/admin/diet/plan");
  };

  /* "Start from an existing diet": the picker, its search box, and the entry
     being loaded. */
  const [showTemplates, setShowTemplates] = useState(false);
  const [templateQuery, setTemplateQuery] = useState("");
  const [templateLoading, setTemplateLoading] = useState<string | null>(null);

  const openPositions = Array.from({ length: MAX_PLANS_PER_TRAINEE }, (_, i) => i + 1).filter(
    (p) => !blockedPositions.includes(p)
  );

  /* Only while nothing on this screen is saved: a loaded diet replaces what is
     here, and that must never be a row that already exists. */
  const canStartFromTemplate =
    initialTemplates.length > 0 &&
    sources.length > 0 &&
    openPositions.length > 0 &&
    !groupId &&
    plans.every((p) => p.id === null);

  const templateQ = normalizeArabic(templateQuery);
  const filteredTemplates = !templateQ
    ? initialTemplates
    : initialTemplates.filter(
        (t) => arabicIncludes(t.name, templateQ) || arabicIncludes(t.ownerName || "نظام عام", templateQ)
      );

  useEffect(() => {
    if (!showTemplates) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || templateLoading !== null) return;
      setShowTemplates(false);
      setTemplateQuery("");
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [showTemplates, templateLoading]);

  /* Loads an existing diet as the starting point for a new one. No row id is
     kept and every meal and item gets a fresh one, so the save creates and the
     original stays as it is. */
  const handlePickTemplate = async (template: DietTemplate) => {
    setTemplateLoading(template.key);
    try {
      const res = await loadDietTemplateAction(template.planIds);
      if (!res.success) {
        toast.error(res.error);
        return;
      }

      const loaded: EditablePlan[] = res.choices.slice(0, openPositions.length).map((choice, i) => ({
        id: null,
        name: choice.name,
        position: openPositions[i],
        meals: choice.meals.map((m) => ({
          ...m,
          id: crypto.randomUUID(),
          items: m.items.map((item) => ({ ...item, id: crypto.randomUUID() })),
        })),
      }));
      setPlans(loaded);
      setActivePosition(loaded[0].position);
      setGeneralName(isGeneral ? `${res.name} (نسخة)` : res.name);
      setShowTemplates(false);
      setTemplateQuery("");
      toast.success(`تم تحميل نسخة من "${res.name}" — عدّلها ثم احفظها كنظام جديد.`);
      if (loaded.length < res.choices.length) {
        toast("لدى المشترك خانة واحدة فارغة، فحُمّل الخيار الأول فقط.");
      }
    } catch (error) {
      console.error(error);
      toast.error("تعذّر تحميل النظام الغذائي");
    } finally {
      setTemplateLoading(null);
    }
  };

  const updateActivePlan = (fn: (plan: EditablePlan) => EditablePlan) => {
    setPlans((prev) => prev.map((p) => (p.position === activePosition ? fn(p) : p)));
  };

  const updateMeal = (mealId: string, fn: (meal: Meal) => Meal) => {
    updateActivePlan((plan) => ({
      ...plan,
      meals: plan.meals.map((m) => (m.id === mealId ? fn(m) : m)),
    }));
  };

  const handleAddPlan = () => {
    const position = nextFreePosition(plans, blockedPositions);
    if (position === null) {
      toast.error(
        blockedPositions.length > 0
          ? "لا توجد خانة فارغة لهذا المشترك"
          : "لا يمكن إضافة أكثر من نظامين للمشترك"
      );
      return;
    }
    setPlans((prev) =>
      [...prev, { id: null, name: defaultPlanName(position), position, meals: [] }].sort(
        (a, b) => a.position - b.position
      )
    );
    setActivePosition(position);
  };

  const handleAddMeal = () => {
    updateActivePlan((plan) => ({
      ...plan,
      meals: [...plan.meals, { id: crypto.randomUUID(), name: "", time: "", startNote: "", note: "", items: [] }],
    }));
  };

  const handleRemoveMeal = async (mealId: string) => {
    if (!(await confirmDialog("هل أنت متأكد من حذف هذه الوجبة؟", { danger: true }))) return;
    updateActivePlan((plan) => ({
      ...plan,
      meals: plan.meals.filter((m) => m.id !== mealId),
    }));
  };

  const handleAddItem = (mealId: string, source: NutritionSource) => {
    updateMeal(mealId, (meal) => ({ ...meal, items: [...meal.items, itemFromSource(source)] }));
    toast.success(`أُضيف ${source.name}`);
  };

  const handleRemoveItem = (mealId: string, itemId: string) => {
    updateMeal(mealId, (meal) => ({ ...meal, items: meal.items.filter((i) => i.id !== itemId) }));
  };

  /* Copies the open choice whole, every meal and item with a fresh id so the
     two choices never share one. Goes into the free slot as a new choice; with
     none free, it replaces the other choice's meals after asking. */
  const handleDuplicatePlan = async () => {
    if (!activePlan) return;
    const meals = activePlan.meals.map((m) => ({
      ...m,
      id: crypto.randomUUID(),
      items: m.items.map((i) => ({ ...i, id: crypto.randomUUID() })),
    }));
    const position = nextFreePosition(plans, blockedPositions);
    if (position !== null) {
      setPlans((prev) =>
        [...prev, { id: null, name: defaultPlanName(position), position, meals }].sort(
          (a, b) => a.position - b.position
        )
      );
      setActivePosition(position);
      toast.success("تم نسخ الخيار كاملاً كخيار جديد");
      return;
    }
    const other = plans.find((p) => p.position !== activePosition);
    if (!other) {
      toast.error("لا توجد خانة فارغة لهذا المشترك");
      return;
    }
    const otherName = other.name || defaultPlanName(other.position);
    if (!(await confirmDialog(`سيحل هذا الخيار محل وجبات "${otherName}". المتابعة؟`))) return;
    setPlans((prev) => prev.map((p) => (p.position === other.position ? { ...p, meals } : p)));
    setActivePosition(other.position);
    toast.success(`تم نسخ الخيار كاملاً إلى "${otherName}"`);
  };

  /* Meal order is the order the trainee eats them, so it has to be editable
     after the fact. Moving past either end is a no-op. */
  const handleMoveMeal = (mealId: string, direction: -1 | 1) => {
    updateActivePlan((plan) => {
      const from = plan.meals.findIndex((m) => m.id === mealId);
      const to = from + direction;
      if (from === -1 || to < 0 || to >= plan.meals.length) return plan;
      const meals = [...plan.meals];
      [meals[from], meals[to]] = [meals[to], meals[from]];
      return { ...plan, meals };
    });
  };

  const handleMoveItem = (mealId: string, itemId: string, direction: -1 | 1) => {
    updateMeal(mealId, (meal) => {
      const from = meal.items.findIndex((i) => i.id === itemId);
      const to = from + direction;
      if (from === -1 || to < 0 || to >= meal.items.length) return meal;
      const items = [...meal.items];
      [items[from], items[to]] = [items[to], items[from]];
      return { ...meal, items };
    });
  };

  /* Appends a copy of one item, amount included, to the end of a meal in
     either choice — the same meal included. Fresh id, because removing matches
     by id. */
  const handleCopyItem = (toPosition: number, toMealId: string, toMealName: string) => {
    if (!itemToCopy) return;
    const source = activePlan?.meals
      .find((m) => m.id === itemToCopy.mealId)
      ?.items.find((i) => i.id === itemToCopy.itemId);
    if (!source) return;
    setPlans((prev) =>
      prev.map((p) =>
        p.position === toPosition
          ? {
              ...p,
              meals: p.meals.map((m) =>
                m.id === toMealId ? { ...m, items: [...m.items, { ...source, id: crypto.randomUUID() }] } : m
              ),
            }
          : p
      )
    );
    toast.success(`تم نسخ ${itemToCopy.name} إلى ${toMealName}`);
    setItemToCopy(null);
  };

  /* Swaps the item in place: its position is kept, its amount is not — a
     quantity written for one food rarely fits another. */
  const handleReplaceItem = (mealId: string, itemId: string, source: NutritionSource) => {
    updateMeal(mealId, (meal) => ({
      ...meal,
      items: meal.items.map((i) => (i.id === itemId ? itemFromSource(source) : i)),
    }));
    toast.success(`تم التغيير إلى ${source.name}`);
  };

  /* `handleQtyChange` used to live here, editing `item.qty` — a multiplier of a
     100g serving. The builder asks for the weight directly now, so `qty` is
     only read as a fallback when displaying a row saved before `weight`
     existed, and nothing edits it. */

  const handleAmountChange = (mealId: string, itemId: string, amount: string) => {
    updateMeal(mealId, (meal) => ({
      ...meal,
      items: meal.items.map((i) =>
        i.id === itemId ? { ...i, amount } : i
      ),
    }));
  };

  /* The general template's own save. Kept apart from the trainee save below for
     the same reason the two server actions are: that one upserts each slot on
     (trainee, position), and a template's slots are keyed by its group instead.
     The shape of the walk is deliberately identical — dirty choices only, in
     order, stopping at the first refusal. */
  const handleSaveGeneral = async () => {
    const pending = plans.filter((p) => dirtyPositions.includes(p.position));
    if (pending.length === 0 && !generalNameDirty) {
      toast("لا توجد تعديلات للحفظ");
      return;
    }
    if (!generalName.trim()) {
      toast.error("اسم النظام الغذائي العام مطلوب");
      return;
    }

    /* A rename with no edited choice still has to be written, and the name
       lives on the rows — so the first choice carries it, and the action
       spreads it over the rest of the group. Checked below rather than
       `pending`, because that choice is what this press writes. */
    const toSave = pending.length > 0 ? pending : plans.slice(0, 1);

    if (toSave.some((p) => !p.name.trim())) {
      toast.error("اسم الخيار مطلوب");
      return;
    }
    if (toSave.some((p) => p.meals.some((m) => !m.name.trim()))) {
      toast.error("يرجى تسمية جميع الوجبات");
      return;
    }

    setIsSaving(true);
    try {
      /* Sequential, and `group` carried forward by hand: the first choice of a
         brand-new template is the call that mints the group id, and the second
         has to be told what it was. Promise.all would race them and produce two
         templates of one choice each. */
      let group = groupId;
      const savedNow: Record<number, string> = {};
      for (const plan of toSave) {
        const res = await saveGeneralDietPlanAction({
          groupId: group || undefined,
          planId: plan.id ?? undefined,
          position: plan.position,
          name: plan.name.trim(),
          groupName: generalName.trim(),
          meals: plan.meals,
        });
        if (!res.success) {
          setSaved((prev) => ({ ...prev, ...savedNow }));
          toast.error(res.error);
          return;
        }
        if (res.groupId) group = res.groupId;
        savedNow[plan.position] = snapshot(plan);
        setPlans((prev) =>
          prev.map((p) => (p.position === plan.position ? { ...p, id: res.id } : p))
        );
      }
      setSaved((prev) => ({ ...prev, ...savedNow }));
      setSavedGeneralName(generalName.trim());
      setGroupId(group);
      toast.success("تم حفظ النظام الغذائي العام");
      /* The URL now names the template that exists, so a reload — or the back
         button after a visit to the library — reopens it rather than a blank
         one. `replace`, not `push`: writing the id into the address is not a
         place the coach navigated to. */
      if (!groupId && group) router.replace(`/admin/diet/plan?groupId=${group}`);
      router.refresh();
    } finally {
      setIsSaving(false);
    }
  };

  const handleSave = async () => {
    if (isGeneral) return handleSaveGeneral();
    if (!initialTraineeId) {
      toast.error("اختر المشترك أولاً");
      return;
    }
    const pending = plans.filter((p) => dirtyPositions.includes(p.position));
    if (pending.length === 0 && !generalNameDirty) {
      toast("لا توجد تعديلات للحفظ");
      return;
    }
    if (!generalName.trim()) {
      toast.error("اسم النظام الغذائي مطلوب");
      return;
    }
    /* A rename alone is carried by the first choice, as in the general save. */
    const toSave = pending.length > 0 ? pending : plans.slice(0, 1);
    if (toSave.some((p) => !p.name.trim())) {
      toast.error("اسم الخيار مطلوب");
      return;
    }
    if (toSave.some((p) => p.meals.some((m) => !m.name.trim()))) {
      toast.error("يرجى تسمية جميع الوجبات");
      return;
    }

    setIsSaving(true);
    try {
      /* Sequential, not Promise.all: both plans hit the same (profile_id,
         position) unique index, and a failure half-way should leave the
         snapshots of whatever did save already updated. */
      const savedNow: Record<number, string> = {};
      for (const plan of toSave) {
        const res = await saveDietPlanAction({
          traineeId: initialTraineeId,
          position: plan.position,
          name: plan.name.trim(),
          groupName: generalName.trim(),
          meals: plan.meals,
        });
        if (!res.success) {
          setSaved((prev) => ({ ...prev, ...savedNow }));
          toast.error(res.error);
          return;
        }
        savedNow[plan.position] = snapshot(plan);
        setPlans((prev) =>
          prev.map((p) => (p.position === plan.position ? { ...p, id: res.id } : p))
        );
      }
      setSaved((prev) => ({ ...prev, ...savedNow }));
      setSavedGeneralName(generalName.trim());
      toast.success("تم حفظ النظام الغذائي");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeletePlan = async (plan: EditablePlan) => {
    if (!(await confirmDialog(`هل أنت متأكد من حذف "${plan.name}"؟`, { danger: true }))) return;

    /* One choice of a template, not the template — the library's delete button
       is what removes the whole card. An unsaved choice has no row yet, exactly
       as in the trainee branch below. Removing the last one leaves nothing to
       fall back to, so the coach goes to the library rather than being left in
       front of an empty builder. */
    if (isGeneral) {
      if (plan.id) {
        const res = await deleteGeneralDietPlanAction({ planId: plan.id });
        if (!res.success) {
          toast.error(res.error);
          return;
        }
      }

      const remaining = plans.filter((p) => p.position !== plan.position);
      if (remaining.length === 0) {
        toast.success("تم حذف النظام");
        router.push("/admin/diet/library");
        return;
      }

      setPlans(remaining);
      setSaved(buildSnapshots(remaining));
      setActivePosition(remaining[0].position);
      toast.success("تم حذف الخيار");
      router.refresh();
      return;
    }

    /* An unsaved draft exists only here, so it never reaches the server. */
    if (plan.id) {
      const res = await deleteDietPlanAction({
        traineeId: initialTraineeId,
        position: plan.position,
      });
      if (!res.success) {
        toast.error(res.error);
        return;
      }
    }

    const remaining = plans.filter((p) => p.position !== plan.position);
    setPlans(remaining);
    setSaved(buildSnapshots(remaining));
    setActivePosition(remaining[0]?.position ?? 1);
    toast.success("تم حذف النظام");
  };

  const selectedTrainee = trainees.find((t) => t.id === initialTraineeId);

  return (
    <div className="diet-page dplan-page">
      {/* The answers this diet is being built from — weight, height, goal, then
          everything that decides what may go on the plate: allergies, the foods
          they like, the meat, the coffee, past injuries, and whether they can
          buy supplements at all. The trainee here comes from the URL rather
          than from local state, because picking one remounts this builder. */}
      <TraineeIntakeHelp view="diet" traineeId={initialTraineeId} />

      <AppToaster />

      <header className="diet-header">
        <div className="diet-header-text">
          {/* Named for what is being written, because the two are different
              documents: one is prescribed to a person, the other is a plan the
              library will hold until somebody is given a copy. */}
          <h1>{isGeneral ? "تصميم نظام غذائي عام" : "تصميم النظام الغذائي"}</h1>
        </div>

        <div className="dplan-header-actions">
          <label className="dplan-trainee" style={{ minWidth: "min(300px, 100vw - 96px)" }}>
            <span>المشترك</span>
            {/* The empty option is no longer "you have not chosen yet" — it is a
                choice, and the one this screen is on when it writes a general
                plan. Worded the way the programme builder words the same
                option, so the two screens agree about what it means. */}
            <CustomSelect
              value={initialTraineeId}
              onChange={handleTraineeChange}
              placeholder="— نظام عام لجميع المشتركين —"
              options={[
                { value: "", label: "— نظام عام لجميع المشتركين —" },
                ...trainees.map((t) => ({ value: t.id, label: t.name })),
              ]}
            />
          </label>

          {canStartFromTemplate && (
            <button type="button" onClick={() => setShowTemplates(true)} className="diet-btn-secondary">
              <Icon name="content_copy" style={{ fontSize: 20 }} />
              <span>ابدأ من نظام موجود</span>
            </button>
          )}

          <button
            onClick={handleSave}
            className="diet-add-btn"
            disabled={isSaving || (dirtyPositions.length === 0 && !generalNameDirty)}
          >
            <Icon name="save" style={{ fontSize: 20 }} />
            <span>
              {isSaving
                ? "جارٍ الحفظ..."
                : dirtyPositions.length > 0
                  ? `حفظ (${dirtyPositions.length})`
                  : generalNameDirty
                    ? "حفظ"
                    : "محفوظ"}
            </span>
          </button>
        </div>
      </header>

      {sources.length === 0 ? (
        <div className="diet-empty">
          <Icon name="restaurant_menu" />
          <p>مكتبة المصادر الغذائية فارغة — أضف مصادر أولاً حتى تتمكن من بناء الوجبات.</p>
          <a href="/admin/diet" className="diet-add-btn" style={{ marginTop: 8, textDecoration: "none" }}>
            <Icon name="add" style={{ fontSize: 20 }} />
            <span>الذهاب إلى المكتبة</span>
          </a>
        </div>
      ) : (
        <>
          {/* The diet's own name, above the tabs because it names the thing the
              tabs are inside — the card the library shows, which used to have
              to borrow the first choice's name. Hidden while a trainee has no
              choice yet, when there is nothing to name. */}
          {plans.length > 0 && !generalMissing && (
            <div className="dplan-toolbar">
              <label className="dplan-name" style={{ flex: 1 }}>
                <span>اسم النظام الغذائي</span>
                <input
                  value={generalName}
                  onChange={(e) => setGeneralName(e.target.value)}
                  placeholder="مثال: نظام التنشيف"
                  maxLength={80}
                />
              </label>
            </div>
          )}

          {/* The two alternatives, in both modes. They mean the same thing on
              either screen — the choice the trainee is given — and are numbered
              by the same `position`, so this row is one piece of code rather
              than two. The template it belongs to differs (a person, or a
              group), and nothing here has to know which. */}
          {!generalMissing && (
            <div className="dplan-tabs">
              {plans.map((plan) => (
                <button
                  key={plan.position}
                  onClick={() => setActivePosition(plan.position)}
                  aria-pressed={plan.position === activePosition}
                  className="dplan-tab"
                >
                  <span>{plan.name === "النظام الأول" ? "النظام الغذائي الاختيار الأول" :
                         plan.name === "النظام الثاني" ? "النظام الغذائي الاختيار الثاني" :
                         plan.name === "النظام الثالث" ? "النظام الغذائي الاختيار الثالث" :
                         plan.name || defaultPlanName(plan.position)}</span>
                  {dirtyPositions.includes(plan.position) && (
                    <span className="dplan-dot" title="تعديلات غير محفوظة" />
                  )}
                </button>
              ))}

              {nextFreePosition(plans, blockedPositions) !== null && (
                <button onClick={handleAddPlan} className="dplan-tab dplan-tab--add">
                  <Icon name="add" style={{ fontSize: 18 }} />
                  <span>{plans.length === 0 ? "إنشاء نظام غذائي" : "إضافة نظام ثانٍ"}</span>
                </button>
              )}
            </div>
          )}

          {!isGeneral && plans.length === 0 && nextFreePosition(plans, blockedPositions) === null && (
            <p className="dplan-general-note">
              <Icon name="info" />
              لا توجد خانة فارغة لهذا المشترك: خانتا النظام الغذائي مشغولتان بنظامين آخرين.
            </p>
          )}

          {isGeneral && !generalMissing && (
            <p className="dplan-general-note">
              <Icon name="info" />
              نظام غذائي عام لا يخصّ مشتركاً بعينه، ويحمل الخيارين تماماً كنظام المشترك. احفظه
              ليظهر في مكتبة الأنظمة الغذائية، ثم انسخه لمن تشاء من هناك — يصل المشترك بخياريه، ولكل
              مشترك نسخته الخاصة.
            </p>
          )}

          {generalMissing ? (
            <div className="diet-empty">
              <Icon name="folder_off" />
              <p>هذا النظام العام لم يعد موجوداً — ربما حُذف من المكتبة.</p>
              <a
                href="/admin/diet/library"
                className="diet-add-btn"
                style={{ marginTop: 8, textDecoration: "none" }}
              >
                <Icon name="nutrition" style={{ fontSize: 20 }} />
                <span>العودة إلى مكتبة الأنظمة الغذائية</span>
              </a>
            </div>
          ) : !activePlan ? (
            <div className="diet-empty">
              <Icon name="restaurant" />
              <p>
                {selectedTrainee?.name ?? "هذا المشترك"} لا يملك نظاماً غذائياً بعد. أنشئ النظام
                الأول للبدء.
              </p>
            </div>
          ) : (
            <>
              <div className="dplan-toolbar">
                <label className="dplan-name">
                  {/* The alternative's own name, beside the diet's above — two
                      fields reading "اسم النظام" would be two fields nobody can
                      tell apart. */}
                  <span>اسم الخيار</span>
                  <input
                    value={activePlan.name}
                    onChange={(e) => updateActivePlan((p) => ({ ...p, name: e.target.value }))}
                    placeholder="مثال: نظام يوم التمرين"
                    maxLength={80}
                  />
                </label>


                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <button
                    className="diet-icon-btn"
                    onClick={handleDuplicatePlan}
                    disabled={activePlan.meals.length === 0}
                    title="نسخ هذا الخيار بكل وجباته إلى الخيار الآخر"
                    aria-label="نسخ الخيار"
                  >
                    <Icon name="content_copy" />
                  </button>
                  <button
                    onClick={() => handleDeletePlan(activePlan)}
                    className="dplan-delete-plan"
                    title="حذف هذا النظام"
                  >
                    <Icon name="delete" />
                    <span>حذف النظام</span>
                  </button>
                </div>
              </div>

              <div className="dplan-meals">
                {activePlan.meals.map((meal, mealIndex) => {

                  return (
                    <section key={meal.id} className="dplan-meal">
                      <header className="dplan-meal-head">
                        <div className="dplan-meal-title" style={{ flex: 1 }}>
                          <Icon name="restaurant_menu" />
                          <input
                            value={meal.name}
                            onChange={(e) => updateMeal(meal.id, (m) => ({ ...m, name: e.target.value }))}
                            placeholder="اسم الوجبة (مثال: وجبة الفطور، وجبة بعد التمرين...)"
                            style={{ 
                              background: "transparent", 
                              border: "1px solid var(--border)", 
                              color: "var(--text)", 
                              fontSize: "1.1rem", 
                              fontWeight: 800, 
                              padding: "6px 12px", 
                              flex: 1,
                              borderRadius: "var(--radius-md)",
                              outline: "none"
                            }}
                            maxLength={80}
                          />
                          <span className="dplan-meal-count">{meal.items.length} صنف</span>
                        </div>

                        <div className="dplan-meal-tools">
                          <input
                            className="dplan-time"
                            value={meal.time}
                            onChange={(e) =>
                              updateMeal(meal.id, (m) => ({ ...m, time: e.target.value }))
                            }
                            placeholder="الوقت (اختياري)"
                            maxLength={40}
                          />
                          <button
                            className="diet-icon-btn"
                            onClick={() => handleMoveMeal(meal.id, -1)}
                            disabled={mealIndex === 0}
                            title="تحريك الوجبة للأعلى"
                            aria-label="تحريك للأعلى"
                          >
                            <Icon name="expand_less" />
                          </button>
                          <button
                            className="diet-icon-btn"
                            onClick={() => handleMoveMeal(meal.id, 1)}
                            disabled={mealIndex === activePlan.meals.length - 1}
                            title="تحريك الوجبة للأسفل"
                            aria-label="تحريك للأسفل"
                          >
                            <Icon name="expand_more" />
                          </button>
                          <button
                            className="diet-icon-btn danger"
                            onClick={() => handleRemoveMeal(meal.id)}
                            title="حذف الوجبة"
                            style={{ marginLeft: 8 }}
                          >
                            <Icon name="delete" />
                          </button>
                        </div>
                      </header>

                      <div style={{ padding: "0 16px", marginBottom: "12px" }}>
                        <input
                          className="dplan-note"
                          value={meal.startNote || ""}
                          onChange={(e) =>
                            updateMeal(meal.id, (m) => ({ ...m, startNote: e.target.value }))
                          }
                          placeholder="ملاحظة في بداية الوجبة (اختياري)"
                          maxLength={500}
                        />
                      </div>

                      {meal.items.length === 0 ? (
                        <p className="dplan-meal-empty">لم تُضف أصناف لهذه الوجبة بعد.</p>
                      ) : (
                        <ul className="dplan-items">
                          {meal.items.map((item, itemIndex) => {
                            const itemBadge = getCategoryBadge(item.category || "");
                            return (
                              <li
                                key={item.id}
                                className="dplan-item"
                                style={{ "--cat-color": itemBadge.color } as React.CSSProperties}
                              >
                                <div style={{ display: "flex", alignItems: "center", gap: "12px", flex: "1 1 200px", minWidth: 0 }}>
                                  <div className="dplan-item-main">
                                    <strong>{item.name}</strong>
                                    <span className="dplan-item-cat">{item.category}</span>
                                  </div>
                                </div>

                                {(() => {
                                  /* An item saved before `amount` existed keeps its weight + unit
                                     until the coach types over it — shown here as the placeholder. */
                                  const legacyAmount = item.amount === undefined && item.weight != null
                                    ? `${item.weight}${item.unit && item.unit !== "بدون وحدة قياس" ? ` ${item.unit}` : ""}`
                                    : "";
                                  return (
                                    <div className="dplan-amount-wrap" style={{ display: "flex", alignItems: "center", flex: "1 1 320px", minWidth: 0, padding: "6px 12px" }}>
                                      {/* Free-text amount */}
                                      <input
                                        type="text"
                                        maxLength={200}
                                        className="dplan-amount-input"
                                        style={{ width: "100%", fontWeight: 800, padding: "6px 10px" }}
                                        value={item.amount ?? ""}
                                        placeholder={legacyAmount || "الكمية، مثال: 2 بيضة مسلوقة"}
                                        onChange={(e) => handleAmountChange(meal.id, item.id, e.target.value)}
                                        title="الكمية"
                                      />
                                    </div>
                                  );
                                })()}


                                <div style={{ display: "flex", alignItems: "center", gap: 4, flex: "0 0 auto", marginInlineStart: "auto" }}>
                                  <button className="diet-icon-btn" onClick={() => handleMoveItem(meal.id, item.id, -1)} disabled={itemIndex === 0} title="تحريك الصنف للأعلى" aria-label="تحريك للأعلى">
                                    <Icon name="expand_less" />
                                  </button>
                                  <button className="diet-icon-btn" onClick={() => handleMoveItem(meal.id, item.id, 1)} disabled={itemIndex === meal.items.length - 1} title="تحريك الصنف للأسفل" aria-label="تحريك للأسفل">
                                    <Icon name="expand_more" />
                                  </button>
                                  <button className="diet-icon-btn" onClick={() => setItemToCopy({ mealId: meal.id, itemId: item.id, name: item.name })} title="نسخ الصنف إلى وجبة" aria-label="نسخ الصنف">
                                    <Icon name="content_copy" />
                                  </button>
                                  <button className="diet-icon-btn" onClick={() => { setPickerReplace({ id: item.id, name: item.name }); setPickerMealId(meal.id); }} title="تغيير الصنف" aria-label="تغيير الصنف">
                                    <Icon name="edit" />
                                  </button>
                                  <button
                                    className="diet-icon-btn danger"
                                    onClick={() => handleRemoveItem(meal.id, item.id)}
                                    title="إزالة الصنف"
                                  >
                                    <Icon name="close" />
                                  </button>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      )}

                      <div className="dplan-meal-foot">
                        <button className="dplan-add-item" onClick={() => setPickerMealId(meal.id)}>
                          <Icon name="add" style={{ fontSize: 18 }} />
                          <span>إضافة صنف</span>
                        </button>

                        <input
                          className="dplan-note"
                          value={meal.note}
                          onChange={(e) =>
                            updateMeal(meal.id, (m) => ({ ...m, note: e.target.value }))
                          }
                          placeholder="ملاحظة للمشترك (اختياري)"
                          maxLength={500}
                        />
                      </div>
                    </section>
                  );
                })}
                
                <button
                  onClick={handleAddMeal}
                  className="dplan-add-meal"
                  style={{
                    width: "100%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "8px",
                    padding: "16px",
                    fontWeight: 800,
                    fontSize: "1.1rem",
                    cursor: "pointer",
                    transition: "background-color 0.2s",
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = "color-mix(in srgb, var(--primary) 10%, transparent)";
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = "transparent";
                  }}
                >
                  <Icon name="add" style={{ fontSize: "24px" }} />
                  إضافة وجبة جديدة
                </button>
              </div>
            </>
          )}
        </>
      )}

      <AdminModal
        isOpen={showTemplates}
        onClose={() => { setShowTemplates(false); setTemplateQuery(""); }}
        title="ابدأ من نظام موجود"
        icon="content_copy"
        maxWidth={620}
      >
        <div className="bldr-tpl">
          <p className="bldr-tpl-lead">
            اختر نظاماً لتُحمَّل خياراته ووجباته هنا كنسخة جديدة. عدّل ما تشاء ثم احفظ — النظام الأصلي
            وصاحبه لا يتأثران.
          </p>

          {/* Only worth saying when there is something to lose. */}
          {(dirtyPositions.length > 0 || generalNameDirty) && (
            <p className="bldr-tpl-warn">
              <Icon name="warning" />
              سيحل النظام المختار محل ما كتبته في هذه الصفحة حتى الآن.
            </p>
          )}

          <div className="bldr-tpl-search">
            <Icon name="search" />
            <input
              type="text"
              value={templateQuery}
              onChange={(e) => setTemplateQuery(e.target.value)}
              placeholder="ابحث باسم النظام أو المشترك…"
            />
          </div>

          <ul className="bldr-tpl-list">
            {filteredTemplates.length === 0 ? (
              <li className="bldr-tpl-empty">لا توجد أنظمة مطابقة.</li>
            ) : (
              filteredTemplates.map((t) => (
                <li key={t.key}>
                  <button type="button" onClick={() => handlePickTemplate(t)} disabled={templateLoading !== null}>
                    <span className="bldr-tpl-name">
                      <strong>{t.name}</strong>
                      <small>{t.ownerName || "نظام عام"}</small>
                    </span>
                    <span className="bldr-tpl-meta">
                      {arabicCount(t.planIds.length, CHOICE)} · {arabicCount(t.meals, MEAL)}
                    </span>
                    <span className="bldr-tpl-take">
                      {templateLoading === t.key ? "جارٍ التحميل…" : "استخدام"}
                    </span>
                  </button>
                </li>
              ))
            )}
          </ul>
        </div>
      </AdminModal>

      {pickerMealId && (
        <SourcePicker
          sources={sources}
          title={pickerReplace ? "تغيير الصنف" : undefined}
          slotLabel={(pickerReplace ? `بدلاً من ${pickerReplace.name} — ` : "") + (activePlan?.meals.find(m => m.id === pickerMealId)?.name || "الوجبة")}
          onPick={(source) => {
            if (pickerReplace) {
              handleReplaceItem(pickerMealId, pickerReplace.id, source);
              setPickerMealId(null);
              setPickerReplace(null);
            } else {
              handleAddItem(pickerMealId, source);
            }
          }}
          onClose={() => { setPickerMealId(null); setPickerReplace(null); }}
        />
      )}

      {itemToCopy && activePlan && (
        <div className="dplan-picker-backdrop" onClick={() => setItemToCopy(null)}>
          <div
            className="dplan-picker"
            role="dialog"
            aria-label="نسخ إلى وجبة"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="dplan-picker-head">
              <div>
                <h3>نسخ إلى وجبة</h3>
                <p>اختر الوجبة التي تُضاف إليها نسخة من {itemToCopy.name} بكميتها، في آخر أصنافها.</p>
              </div>
              <button className="diet-icon-btn" onClick={() => setItemToCopy(null)} title="إغلاق">
                <Icon name="close" />
              </button>
            </header>

            <ul className="dplan-picker-list">
              {plans.map((plan) => {
                const planName = plan.name || defaultPlanName(plan.position);
                const isCurrent = plan.position === activePosition;
                return (
                  <Fragment key={plan.position}>
                    {plans.length > 1 && (
                      <li style={{ padding: "8px 12px 2px", fontSize: "var(--text-xs)", fontWeight: 700, color: "var(--text-secondary)" }}>
                        {planName}{isCurrent ? " (الخيار الحالي)" : ""}
                      </li>
                    )}
                    {plan.meals.length === 0 && (
                      <li className="dplan-picker-empty">لا توجد وجبات في هذا الخيار.</li>
                    )}
                    {plan.meals.map((meal, mIdx) => {
                      const mealName = meal.name.trim() || `الوجبة ${mIdx + 1}`;
                      return (
                        <li key={meal.id}>
                          <button onClick={() => handleCopyItem(plan.position, meal.id, isCurrent ? mealName : `${mealName} — ${planName}`)}>
                            <strong style={{ flex: 1 }}>
                              {mealName}{meal.id === itemToCopy.mealId ? " (الوجبة الحالية)" : ""}
                            </strong>
                            <small style={{ color: "var(--text-secondary)" }}>{meal.items.length} صنف</small>
                          </button>
                        </li>
                      );
                    })}
                  </Fragment>
                );
              })}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

/* Stays open after a pick: meals are built several items at a time, and closing
   on every choice would mean reopening and re-filtering for each one. */
function SourcePicker({
  sources,
  title = "إضافة صنف",
  slotLabel,
  onPick,
  onClose,
}: {
  sources: NutritionSource[];
  title?: string;
  slotLabel: string;
  onPick: (source: NutritionSource) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");

  const normalizedSources = useMemo(
    () => sources.map((s) => ({ ...s, category: normalizeFoodCategory(s.category) })),
    [sources]
  );

  const categories = useMemo(
    () => [...new Set(normalizedSources.map((s) => s.category))].filter(Boolean),
    [normalizedSources]
  );

  const filtered = useMemo(() => {
    const q = normalizeArabic(query);
    return normalizedSources.filter((s) => {
      if (category && s.category !== category) return false;
      if (q && !arabicIncludes(s.name, q)) return false;
      return true;
    });
  }, [normalizedSources, query, category]);

  return (
    <div className="dplan-picker-backdrop" onClick={onClose}>
      <div
        className="dplan-picker"
        role="dialog"
        aria-label={`إضافة صنف إلى ${slotLabel}`}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="dplan-picker-head">
          <div>
            <h3>{title}</h3>
            <p>{slotLabel}</p>
          </div>
          <button className="diet-icon-btn" onClick={onClose} title="إغلاق">
            <Icon name="close" />
          </button>
        </header>

        <div className="dplan-picker-filters">
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث باسم الصنف..."
          />
          <div style={{ flex: 1 }}>
            <CustomSelect
              value={category}
              onChange={setCategory}
              placeholder="كل التصنيفات"
              options={categories.map((c) => ({ value: c, label: c }))}
            />
          </div>
        </div>

        <ul className="dplan-picker-list">
          {filtered.length === 0 ? (
            <li className="dplan-picker-empty">لا توجد أصناف مطابقة.</li>
          ) : (
            filtered.map((s) => {
              const badge = getCategoryBadge(s.category);
              return (
                <li key={s.id}>
                  <button
                    onClick={() => onPick(s)}
                    className="dplan-picker-food"
                    style={{
                      "--cat-color": badge.color,
                      display: "flex",
                      alignItems: "center",
                      gap: "14px",
                      padding: "12px 14px",
                      width: "100%",
                      textAlign: "right",
                    } as React.CSSProperties}
                  >
                    <span className="dplan-picker-name" style={{ flex: 1, display: "flex", flexDirection: "column", gap: "4px" }}>
                      <strong style={{ fontSize: "1rem", color: "var(--text)", fontWeight: 800 }}>{s.name}</strong>
                      <small style={{ color: badge.color, fontWeight: 700, fontSize: "0.78rem" }}>
                        ● {badge.label}
                      </small>
                    </span>
                    <span className="ui-icon-tile ui-icon-tile--sm">
                      <Icon name="add" style={{ fontSize: 18 }} />
                    </span>
                  </button>
                </li>
              );
            })
          )}
        </ul>
      </div>
    </div>
  );
}
