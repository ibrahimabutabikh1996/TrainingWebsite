import { requireAdminPage } from "@/lib/authGuard";
import { getCoupons } from "../data";
import CouponsClient from "./CouponsClient";

export const dynamic = "force-dynamic";

export default async function StoreCouponsPage() {
  /* Checked here too: the layout's check does not stop this page reading its data. */
  await requireAdminPage();
  const coupons = await getCoupons();
  return <CouponsClient initialCoupons={coupons ?? []} tablesMissing={coupons === null} />;
}
