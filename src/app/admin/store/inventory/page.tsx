import { requireAdminPage } from "@/lib/authGuard";
import { getAllProducts } from "@/lib/store/catalog";
import { getStockMovements } from "../data";
import InventoryClient from "./InventoryClient";

export const dynamic = "force-dynamic";

export default async function StoreInventoryPage() {
  /* Checked here too: the layout's check does not stop this page reading its data. */
  await requireAdminPage();
  const [{ products, isSample }, movements] = await Promise.all([getAllProducts(), getStockMovements()]);
  return <InventoryClient initialProducts={products} initialMovements={movements ?? []} isSample={isSample || movements === null} />;
}
