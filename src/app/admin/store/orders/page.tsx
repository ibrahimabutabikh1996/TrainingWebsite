import { requireAdminPage } from "@/lib/authGuard";
import { getOrders } from "../data";
import OrdersClient from "./OrdersClient";

export const dynamic = "force-dynamic";

export default async function StoreOrdersPage() {
  /* Checked here too: the layout's check does not stop this page reading its data. */
  await requireAdminPage();
  const orders = await getOrders();
  return <OrdersClient initialOrders={orders ?? []} tablesMissing={orders === null} />;
}
