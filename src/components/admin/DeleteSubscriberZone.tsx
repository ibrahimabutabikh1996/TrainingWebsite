"use client";

import { useState } from "react";
import { toast } from "react-hot-toast";
import { useRouter } from "next/navigation";
import {
  deleteEntireHistoryAction,
  deleteSubscriberAction,
  restoreHistoryAction,
} from "@/app/admin/profile/actions";
import { confirmDialog } from "@/lib/confirmDialog";
import { Icon } from "@/components/Icon";

/* The profile's one danger zone: deleting the subscription history and deleting
   the subscriber, each on its own line with what it does beside its button.
   The history line used to be a card of its own inside the timeline
   (SubscriptionHistoryTimeline); its buttons and confirmations moved here
   unchanged. The two lines answer to different permissions — editing
   subscribers and deleting them — so each shows only to who holds its own. */
export default function DeleteSubscriberZone({
  profileId,
  canDeleteSubscriber,
  canEditHistory,
  historyDeleted,
}: {
  profileId: string;
  canDeleteSubscriber: boolean;
  canEditHistory: boolean;
  /** A month, or the whole record, has been hidden — which offers it back. */
  historyDeleted: boolean;
}) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [adminPassword, setAdminPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const handleDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminPassword) {
      toast.error("يرجى إدخال كلمة المرور");
      return;
    }

    setIsLoading(true);
    try {
      /* Only the password travels now. Who is deleting is read from the session
         on the server — sending a username from here meant the browser chose
         which account the password would be checked against. */
      const res = await deleteSubscriberAction(profileId, adminPassword);
      if (res.success) {
        toast.success("تم حذف المشترك بنجاح");
        router.push("/admin");
      } else {
        toast.error(res.error || "حدث خطأ أثناء الحذف");
      }
    } catch {
      toast.error("حدث خطأ في الاتصال بالخادم");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <section
      className="crm-modal-section ui-card sub-card sub-card--end"
      style={{
        display: "flex",
        flexDirection: "column",
      }}
    >
      <div className="sub-sec-head is-danger">
        <span className="ui-icon-tile tone-danger"><Icon name="warning" /></span>
        <h3 className="sub-sec-title">إدارة السجل والحساب</h3>
      </div>

      {canEditHistory && (
        <div className="sub-part">
          <h4 className="sub-part-head">
            <Icon name="history" />
            <span className="sub-part-title">حذف السجل التاريخي</span>
          </h4>
          <p className="sub-part-desc">يمسح الأشهر السابقة من السجل، والحساب يبقى.</p>
          <div className="sub-btns">
            <button
              type="button"
              onClick={async () => {
                if (
                  await confirmDialog(
                    "هل أنت متأكد من مسح وحذف السجل التاريخي والأنظمة السابقة بالكامل لهذا المتدرب؟",
                  )
                ) {
                  const res = await deleteEntireHistoryAction(profileId);
                  if (res.success) {
                    toast.success("تم حذف السجل بالكامل بنجاح!");
                  } else {
                    toast.error(res.error || "فشل مسح السجل");
                  }
                }
              }}
              className="ui-btn ui-btn--secondary ui-btn--danger"
              style={{ color: "var(--error-text)" }}
            >
              <Icon name="delete_forever" />
              <span>حذف السجل</span>
            </button>

            {historyDeleted && (
              <button
                type="button"
                onClick={async () => {
                  if (
                    await confirmDialog(
                      "هل تريد استعادة السجل التاريخي المحذوف والإبقاء عليه دون حذف؟",
                    )
                  ) {
                    const res = await restoreHistoryAction(profileId);
                    if (res.success) {
                      toast.success("تم استعادة السجل التاريخي والإبقاء عليه بنجاح!");
                    } else {
                      toast.error(res.error || "فشل استعادة السجل");
                    }
                  }
                }}
                className="ui-btn ui-btn--secondary"
              >
                <Icon name="restore" />
                <span>استعادة السجل</span>
              </button>
            )}
          </div>
        </div>
      )}

      {canDeleteSubscriber && (
        <div className="sub-part">
          <h4 className="sub-part-head">
            <Icon name="person_off" />
            <span className="sub-part-title">حذف المشترك</span>
          </h4>
          <p className="sub-part-desc">يحذف الحساب وكل بياناته نهائياً، وما يمكن استعادته.</p>
          {!isOpen ? (
            <div className="sub-btns">
              <button
                type="button"
                onClick={() => setIsOpen(true)}
                className="ui-btn ui-btn--secondary ui-btn--danger"
                style={{ color: "var(--error-text)" }}
              >
                <Icon name="delete_forever" />
                <span>حذف المشترك نهائياً</span>
              </button>
            </div>
          ) : (
            <form onSubmit={handleDelete} style={{ display: "flex", flexDirection: "column", gap: "var(--space-3)" }}>
              <input
                type="password"
                value={adminPassword}
                onChange={(e) => setAdminPassword(e.target.value)}
                placeholder="للتأكيد، أدخل كلمة مرور حسابك (المدرب)"
                aria-label="كلمة مرور حسابك (المدرب) للتأكيد"
                className="ui-field-control"
                required
              />
              <div className="sub-btns">
                <button
                  type="submit"
                  className="ui-btn ui-btn--primary ui-btn--danger"
                  disabled={isLoading}
                >
                  {isLoading ? "جاري الحذف..." : "تأكيد الحذف نهائياً"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    setAdminPassword("");
                  }}
                  className="ui-btn ui-btn--secondary"
                  disabled={isLoading}
                >
                  إلغاء
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </section>
  );
}
