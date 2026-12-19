import { requireAdminPage } from "@/lib/authGuard";
import { getStoreSettings } from "@/lib/store/catalog";
import SettingsClient from "./SettingsClient";

export const dynamic = "force-dynamic";

export default async function StoreSettingsPage() {
  /* Checked here too: the layout's check does not stop this page reading its data. */
  await requireAdminPage();
  const settings = await getStoreSettings();
  return <SettingsClient initialSettings={settings} />;
}
