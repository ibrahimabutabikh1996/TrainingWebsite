import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { clientAddress, consumeAttempt } from "@/lib/rateLimit";
import { isMissingTable } from "@/lib/store/catalog";
import { isCouponLive, normalizeCouponCode, normalizeIraqiPhone, type CouponKind, type CouponScope } from "@/lib/store/types";

/* Asks whether a code works for a phone number, so the cart can show the
 * discount. It takes nothing: the code is used up in the order's own
 * transaction, where it is checked again.
 *
 * Rate limited, or a script could guess codes. */

const CHECK_LIMIT = { max: 20, windowMinutes: 15 };

export async function POST(request: Request) {
  const limit = await consumeAttempt(`store-coupon:${clientAddress(request)}`, CHECK_LIMIT);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "محاولات كثيرة، حاول بعد قليل" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const code = normalizeCouponCode(body?.code);
  const phone = normalizeIraqiPhone(typeof body?.phone === "string" ? body.phone : "");
  if (!phone) return NextResponse.json({ error: "اكتب رقم هاتفك أولاً" }, { status: 400 });
  if (!code) return NextResponse.json({ error: "الكوبون غير صحيح" }, { status: 404 });

  try {
    const coupon = await prisma.store_coupons.findUnique({
      where: { code },
      include: { uses: { where: { phone }, select: { id: true } } },
    });
    if (!coupon || !isCouponLive(coupon)) {
      return NextResponse.json({ error: "الكوبون غير صحيح أو منتهي" }, { status: 404 });
    }
    if (coupon.uses.length > 0) {
      return NextResponse.json({ error: "استخدمت هذا الكوبون من قبل" }, { status: 409 });
    }
    return NextResponse.json({ code: coupon.code, kind: coupon.kind as CouponKind, value: coupon.value, applies_to: coupon.applies_to as CouponScope });
  } catch (error) {
    if (!isMissingTable(error)) console.error("[store] Failed to check coupon:", error);
    return NextResponse.json({ error: "تعذّر التحقق من الكوبون" }, { status: 503 });
  }
}
