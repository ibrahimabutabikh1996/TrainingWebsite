import { requireAdminPage } from "@/lib/authGuard";
import { getCustomers } from "../data";
import CustomersClient from "./CustomersClient";

export const dynamic = "force-dynamic";

export default async function StoreCustomersPage() {
  /* Checked here too: the layout's check does not stop this page reading its data. */
  await requireAdminPage();
  const customers = await getCustomers();
  return <CustomersClient initialCustomers={customers ?? []} tablesMissing={customers === null} />;
}
