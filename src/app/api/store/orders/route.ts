import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { clientAddress, consumeAttempt } from "@/lib/rateLimit";
import { getActiveProducts, getStoreSettings, isMissingTable } from "@/lib/store/catalog";
import {
  IRAQ_GOVERNORATES,
  MAX_LINE_QTY,
  deliveryFeeFor,
  discountFor,
  isCouponLive,
  isOrderReference,
  normalizeCouponCode,
  normalizeIraqiPhone,
  parseVariants,
  pointsFor,
  priceFor,
  sumVariants,
  unitDiscountFor,
  variantLabel,
  variantQty,
  type CouponKind,
  type CouponScope,
  type OrderItem,
} from "@/lib/store/types";

/* The store's checkout.
 *
 * Public on purpose — buying needs no account. The cart has already opened
 * WhatsApp with the order by the time this answers (a popup has to be opened
 * inside the click, not after a request), so this is the panel's record of it,
 * not the order itself. That is also why nothing the browser says about money
 * is believed: every price and the delivery fee are worked out again here from
 * the catalogue, and what the coach sees in the panel is this figure.
 *
 * Rate limited per address: an open endpoint that writes rows is one a script
 * could fill. */

const ORDER_LIMIT = { max: 10, windowMinutes: 15 };
const MAX_LINES = 30;

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export async function POST(request: Request) {
  const limit = await consumeAttempt(`store-order:${clientAddress(request)}`, ORDER_LIMIT);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "طلبات كثيرة، حاول بعد قليل" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "صيغة الطلب غير صحيحة" }, { status: 400 });
  }

  const reference = body.reference;
  const name = text(body.customer_name, 80);
  const phone = normalizeIraqiPhone(text(body.customer_phone, 20));
  const city = text(body.city, 40);
  const address = text(body.address, 300);
  const notes = text(body.notes, 500);
  const code = normalizeCouponCode(body.coupon);

  if (!isOrderReference(reference)) return NextResponse.json({ error: "رقم الطلب غير صالح" }, { status: 400 });
  if (name.length < 2) return NextResponse.json({ error: "الاسم مطلوب" }, { status: 400 });
  if (!phone) return NextResponse.json({ error: "رقم الهاتف غير صحيح" }, { status: 400 });
  if (!(IRAQ_GOVERNORATES as readonly string[]).includes(city)) {
    return NextResponse.json({ error: "اختر المحافظة" }, { status: 400 });
  }
  if (address.length < 4) return NextResponse.json({ error: "العنوان مطلوب" }, { status: 400 });

  if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > MAX_LINES) {
    return NextResponse.json({ error: "السلة فارغة" }, { status: 400 });
  }

  const [products, settings] = await Promise.all([getActiveProducts(), getStoreSettings()]);
  if (!settings.store_open) {
    return NextResponse.json({ error: "المتجر مغلق حالياً" }, { status: 409 });
  }

  const items: OrderItem[] = [];
  for (const raw of body.items) {
    if (!raw || typeof raw !== "object") continue;
    const line = raw as Record<string, unknown>;
    const product = products.find((p) => p.id === line.productId);
    if (!product) {
      return NextResponse.json({ error: "أحد المنتجات لم يعد متوفراً" }, { status: 409 });
    }
    const qty = Math.floor(Number(line.qty));
    if (!Number.isFinite(qty) || qty < 1 || qty > MAX_LINE_QTY) {
      return NextResponse.json({ error: "كمية غير صحيحة" }, { status: 400 });
    }
    const size = typeof line.size === "string" && product.sizes.some((s) => s.label === line.size) ? line.size : null;
    const flavor = typeof line.flavor === "string" && product.flavors.includes(line.flavor) ? line.flavor : null;
    if (product.variant_stock.length > 0) {
      const left = variantQty(product, size, flavor) ?? 0;
      const taken = items.filter((i) => i.productId === product.id && i.size === size && i.flavor === flavor).reduce((n, i) => n + i.qty, 0);
      if (taken + qty > left) {
        return NextResponse.json({ error: `${product.name} (${variantLabel({ size, flavor })}): المتوفر ${left} فقط` }, { status: 409 });
      }
    }
    items.push({
      productId: product.id,
      name: product.name,
      size,
      flavor,
      unitPrice: priceFor(product, size),
      qty,
    });
  }
  if (items.length === 0) return NextResponse.json({ error: "السلة فارغة" }, { status: 400 });

  const subtotal = items.reduce((sum, i) => sum + i.unitPrice * i.qty, 0);
  const delivery_fee = deliveryFeeFor(subtotal, settings);
  let discount = 0;
  let total = subtotal + delivery_fee;
  let points_earned = pointsFor(subtotal, settings);

  try {
    /* One customer per phone number. The first order's name and address are
       the ones kept: nobody here proves they own the number, so a stranger
       typing someone's phone must not rewrite that customer. Each order keeps
       its own address. The order and its customer are written together or not
       at all. */
    await prisma.$transaction(async (tx) => {
      /* The coupon is used up with the order or not at all. The row for this
         phone is what claims it: the database refuses a second one, so the
         code works once per number however many orders arrive together. A code
         that does not hold leaves the order at its full price. */
      const coupon = code ? await tx.store_coupons.findUnique({ where: { code } }) : null;
      let coupon_code: string | null = null;
      if (coupon && isCouponLive(coupon)) {
        const claimed = await tx.store_coupon_uses.createMany({
          data: [{ coupon_id: coupon.id, phone, order_reference: reference }],
          skipDuplicates: true,
        });
        if (claimed.count === 1) {
          coupon_code = coupon.code;
          const terms = { kind: coupon.kind as CouponKind, value: coupon.value, applies_to: coupon.applies_to as CouponScope };
          discount = discountFor(items, terms);
          for (const item of items) {
            const off = unitDiscountFor(item.unitPrice, terms);
            if (off > 0) item.unitDiscount = off;
          }
          total = subtotal - discount + delivery_fee;
          points_earned = pointsFor(subtotal - discount, settings);
        }
      }
      const customer = await tx.store_customers.upsert({
        where: { phone },
        update: {},
        create: { phone, name, city, address },
        select: { id: true },
      });
      await tx.store_orders.create({
        data: {
        reference,
        customer_id: customer.id,
        points_earned,
        customer_name: name,
        customer_phone: phone,
        city,
        address,
        notes: notes || null,
        items: items as unknown as object,
        subtotal,
        delivery_fee,
        discount,
        coupon_code,
        total,
        status: "delivered",
        stock_applied: true,
        points_awarded: points_earned > 0,
        },
      });
      /* Its points land on the customer's balance now too, and come off again
         if the order is cancelled. */
      if (points_earned > 0) {
        const balance = await tx.store_customers.update({
          where: { id: customer.id },
          data: { points: { increment: points_earned } },
          select: { points: true },
        });
        await tx.store_points_log.create({
          data: {
            customer_id: customer.id,
            change: points_earned,
            balance_after: balance.points,
            reason: "order",
            order_reference: reference,
          },
        });
      }
      /* The order is a sale the moment it arrives: its stock comes off here,
         in the same transaction, and goes back only if it is cancelled. */
      for (const item of items) {
        const product = await tx.store_products.findUnique({ where: { id: item.productId }, select: { stock: true, variant_stock: true } });
        /* Only tracked stock moves; a null stock stays "not tracked". */
        if (!product || product.stock === null) continue;
        const rows = parseVariants(product.variant_stock);
        const row = rows.find((r) => r.size === (item.size ?? null) && r.flavor === (item.flavor ?? null));
        if (rows.length > 0 && !row) continue;
        if (row) row.qty = Math.max(0, row.qty - item.qty);
        const after = row ? sumVariants(rows) : Math.max(0, product.stock - item.qty);
        await tx.store_products.update({ where: { id: item.productId }, data: { stock: after, ...(row ? { variant_stock: rows as object } : {}) } });
        await tx.store_stock_movements.create({
          data: {
            product_id: item.productId,
            change: after - product.stock,
            stock_after: after,
            reason: "order",
            order_reference: reference,
            note: row ? variantLabel(row) : null,
          },
        });
      }
    });
    return NextResponse.json({ ok: true, recorded: true, reference, subtotal, delivery_fee, discount, total, points_earned });
  } catch (error) {
    /* The same reference twice is a retried request — already recorded. */
    if ((error as { code?: string })?.code === "P2002") {
      return NextResponse.json({ ok: true, recorded: true, reference, subtotal, delivery_fee, discount, total });
    }
    if (!isMissingTable(error)) console.error("[store] Failed to record order:", error);
    /* The order went to WhatsApp regardless; say so rather than fail it. */
    return NextResponse.json({ ok: true, recorded: false, reference, subtotal, delivery_fee, discount, total });
  }
}
