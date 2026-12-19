import { requireAdminPage } from "@/lib/authGuard";
import { getAllProducts } from "@/lib/store/catalog";
import ProductsClient from "./ProductsClient";

export const dynamic = "force-dynamic";

export default async function StoreProductsPage() {
  /* Checked here too: the layout's check does not stop this page reading its data. */
  await requireAdminPage();
  const { products, isSample } = await getAllProducts();
  return <ProductsClient initialProducts={products} isSample={isSample} />;
}
