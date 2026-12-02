"use client";

import { useRef, useState } from "react";
import { Exercise } from "@/types/admin";
import AdminModal from "../components/AdminModal";
import { CATEGORIES, type ExerciseFormValues } from "./useExercises";
import { uploadExerciseVideo } from "./uploadExerciseVideo";
import { Icon } from "@/components/Icon";
import { CustomSelect } from "@/components/CustomSelect";
import VideoPlayer from "@/components/VideoPlayer";
import "./exercises.css";

type ExerciseFormModalProps = {
  isOpen: boolean;
  onClose: () => void;
  editingEx: Exercise | null;
  uniqueMuscles: string[];
  onSave: (formData: ExerciseFormValues, editingEx: Exercise | null) => Promise<boolean>;
};

const EMPTY: ExerciseFormValues = {
  name_ar: "",
  target_muscles: [],
  category: "مقاومة",
  video_url: "",
  drive_url: "",
  notes: "",
};

export default function ExerciseFormModal({
  isOpen,
  onClose,
  editingEx,
  uniqueMuscles,
  onSave,
}: ExerciseFormModalProps) {
  /* Seeded straight from the prop. The parent remounts this via `key` on every
     open, so there is no need to copy props into state inside an effect —
     which is the pattern React warns about and which also re-ran on unrelated
     re-renders. */
  const [formData, setFormData] = useState<ExerciseFormValues>(() =>
    editingEx
      ? {
          name_ar: editingEx.name_ar || "",
          target_muscles: editingEx.target_muscle
            ? editingEx.target_muscle.split(",").map((s) => s.trim()).filter(Boolean)
            : [],
          category: editingEx.category || "مقاومة",
          video_url: editingEx.video_url || "",
          drive_url: editingEx.drive_url || "",
          notes: editingEx.notes || "",
        }
      : EMPTY
  );
  const [customMuscle, setCustomMuscle] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  /* The video goes to R2 the moment it is chosen, filed under the first muscle
     picked; the form keeps only the address it comes back with. */
  const handleVideoFile = async (file: File | undefined) => {
    if (!file) return;
    setIsUploading(true);
    const url = await uploadExerciseVideo(file, formData.target_muscles[0] ?? "", formData.name_ar);
    setIsUploading(false);
    if (fileInput.current) fileInput.current.value = "";
    if (url) setFormData((prev) => ({ ...prev, video_url: url }));
  };

  const toggleMuscle = (muscle: string) =>
    setFormData((prev) => ({
      ...prev,
      target_muscles: prev.target_muscles.includes(muscle)
        ? prev.target_muscles.filter((m) => m !== muscle)
        : [...prev.target_muscles, muscle],
    }));

  const addCustomMuscle = () => {
    const value = customMuscle.trim();
    if (!value) return;
    setFormData((prev) =>
      prev.target_muscles.includes(value)
        ? prev
        : { ...prev, target_muscles: [...prev.target_muscles, value] }
    );
    setCustomMuscle("");
  };

  const handleSave = async () => {
    setIsSaving(true);
    const ok = await onSave(formData, editingEx);
    setIsSaving(false);
    if (ok) onClose();
  };

  /* Options = every known muscle plus any newly typed one, so a custom entry
     shows up as a selected chip instead of vanishing into the joined string. */
  const knownMuscles = uniqueMuscles.filter((m) => m !== "الكل");
  const options = [
    ...knownMuscles,
    ...formData.target_muscles.filter((m) => !knownMuscles.includes(m)),
  ];

  const driveLooksWrong =
    formData.drive_url.trim() !== "" && !/^https?:\/\//i.test(formData.drive_url.trim());

  /* 760px matches the source picker, so the dialogs read as one system. The
     muscle chips are a wrapping grid and 620 broke them across more rows than
     the form needed. Height is untouched by the change: `AdminModal` caps at
     the space between the browser and the nav bar, and this form already fills
     it. */
  return (
    <AdminModal
      isOpen={isOpen}
      onClose={onClose}
      title={editingEx ? "تعديل التمرين" : "إضافة تمرين جديد"}
      icon={editingEx ? "edit" : "add_circle"}
      maxWidth={760}
      footer={
        <>
          <button onClick={onClose} className="ex-modal-btn ex-modal-btn--ghost">
            إلغاء
          </button>
          <button
            onClick={handleSave}
            disabled={isSaving || isUploading}
            className="ex-modal-btn ex-modal-btn--primary"
          >
            {isSaving ? (
              <span className="ex-spinner" aria-hidden="true" />
            ) : (
              <Icon name="save" style={{ fontSize: 18 }} />
            )}
            {isSaving ? "جاري الحفظ..." : editingEx ? "تحديث" : "حفظ"}
          </button>
        </>
      }
    >
      <div className="ex-form">
        <div className="ex-form-row">
          <div className="ex-field">
            <label htmlFor="ex-name-ar">
              اسم التمرين <span className="req">*</span>
            </label>
            <input
              id="ex-name-ar"
              type="text"
              value={formData.name_ar}
              onChange={(e) => setFormData({ ...formData, name_ar: e.target.value })}
              placeholder="مثال: بنش برس مستوي"
            />
          </div>
        </div>

        <div className="ex-field">
          <label>
            العضلات المستهدفة <span className="req">*</span>
          </label>
          <div className="ex-muscle-picker">
            {options.map((m) => {
              const selected = formData.target_muscles.includes(m);
              return (
                <button
                  key={m}
                  type="button"
                  className="ex-muscle-opt"
                  aria-pressed={selected}
                  onClick={() => toggleMuscle(m)}
                >
                  {selected && <Icon name="check" />}
                  {m}
                </button>
              );
            })}
          </div>

          <div className="ex-custom-row">
            <input
              type="text"
              value={customMuscle}
              onChange={(e) => setCustomMuscle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addCustomMuscle();
                }
              }}
              placeholder="إضافة عضلة غير موجودة في القائمة..."
            />
            <button
              type="button"
              className="ex-custom-btn"
              onClick={addCustomMuscle}
              disabled={!customMuscle.trim()}
            >
              إضافة
            </button>
          </div>
          <span className="ex-field-hint">
            {formData.target_muscles.length > 0
              ? `تم اختيار ${formData.target_muscles.length}`
              : "اختر عضلة واحدة على الأقل"}
          </span>
        </div>

        <div className="ex-form-row">
          <div className="ex-field">
            <label htmlFor="ex-category">النوع / التصنيف</label>
            <CustomSelect
              id="ex-category"
              value={formData.category}
              onChange={(category) => setFormData({ ...formData, category })}
              options={CATEGORIES.map((c) => ({ value: c, label: c }))}
            />
          </div>

          <div className="ex-field">
            <label htmlFor="ex-drive">رابط Drive (يظهر في ملف PDF فقط)</label>
            <input
              id="ex-drive"
              type="url"
              dir="ltr"
              value={formData.drive_url}
              onChange={(e) => setFormData({ ...formData, drive_url: e.target.value })}
              placeholder="https://drive.google.com/..."
            />
            {driveLooksWrong && (
              <span className="ex-field-hint error">
                يجب أن يبدأ الرابط بـ https://
              </span>
            )}
          </div>
        </div>

        <div className="ex-field">
          <label htmlFor="ex-video-file">فيديو التمرين (يُعرض داخل النظام)</label>
          {formData.video_url && (
            <VideoPlayer key={formData.video_url} url={formData.video_url} title={formData.name_ar} preload="metadata" maxHeight="40vh" />
          )}
          <input
            id="ex-video-file"
            ref={fileInput}
            type="file"
            accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"
            hidden
            onChange={(e) => handleVideoFile(e.target.files?.[0])}
          />
          <div className="ex-custom-row">
            <button
              type="button"
              className="ex-custom-btn"
              onClick={() => fileInput.current?.click()}
              disabled={isUploading}
            >
              {isUploading ? (
                <span className="ex-spinner" aria-hidden="true" />
              ) : (
                <Icon name="upload" style={{ fontSize: 18 }} />
              )}
              {isUploading ? "جاري رفع الفيديو..." : formData.video_url ? "استبدال الفيديو" : "رفع فيديو"}
            </button>
          </div>
          <span className="ex-field-hint">
            {formData.target_muscles.length > 0
              ? `يُحفظ في مجلد «${formData.target_muscles[0]}» — mp4 أو mov أو webm، حتى 150 ميغابايت`
              : "اختر العضلة أولاً ليُحفظ الفيديو في مجلدها — mp4 أو mov أو webm، حتى 150 ميغابايت"}
          </span>
        </div>

        <div className="ex-field">
          <label htmlFor="ex-notes">ملاحظات أداء التمرين</label>
          <textarea
            id="ex-notes"
            rows={3}
            value={formData.notes}
            onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
            placeholder="تعليمات الأداء الصحيح، تحذيرات، بدائل..."
          />
        </div>
      </div>
    </AdminModal>
  );
}
