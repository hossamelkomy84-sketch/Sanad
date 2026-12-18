import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  buildMerchantOrderId,
  getMonthKeyFromDate,
  MerchantOrderItem,
  OrderItem,
  OrderStatus,
} from '../types';
import { isDirectMenuPriceCategory } from './pricing';

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

/**
 * Seeded Marsa Matrouh directory restaurants (id prefix `matrouh-rest-`) do not have
 * registered portal documents under `/merchants/{id}`, so they must not generate
 * `/merchantOrders` writes (which Firestore rules validate via `exists(/merchants/{id})`).
 */
export function isSeededNonMerchantId(merchantId?: string | null): boolean {
  const clean = merchantId?.trim() || '';
  return clean.startsWith('matrouh-rest-');
}

export interface BuiltMerchantOrderEntry {
  merchantOrderId: string;
  merchantId: string;
  payload: Record<string, unknown>;
}

/**
 * Groups customer order items by participating merchantId and constructs
 * PII-isolated MerchantOrder payloads matching Firestore security rules.
 */
export function buildMerchantOrderEntries(params: {
  orderId: string;
  orderNumber: string;
  customerId: string;
  orderItems: OrderItem[];
  date?: Date;
  registeredMerchantIds?: Set<string>;
}): BuiltMerchantOrderEntry[] {
  const {
    orderId,
    orderNumber,
    customerId,
    orderItems,
    date = new Date(),
    registeredMerchantIds,
  } = params;
  const monthKey = getMonthKeyFromDate(date);

  const grouped = new Map<
    string,
    {
      shopName: string;
      items: MerchantOrderItem[];
      totalUnits: number;
      grossTotal: number;
      commissionTotal: number;
      netTotal: number;
    }
  >();

  for (const item of orderItems) {
    const rawMerchantId = item.merchantId?.trim();
    const isUnlinkedSeeded =
      isSeededNonMerchantId(rawMerchantId) &&
      !(rawMerchantId && registeredMerchantIds?.has(rawMerchantId));
    if (!rawMerchantId || !VALID_ID_REGEX.test(rawMerchantId) || isUnlinkedSeeded) {
      continue;
    }

    const qty = Math.max(1, Math.floor(item.quantity));
    const isDirectMenu = isDirectMenuPriceCategory(item.category);

    // Customer-facing menu/base price per unit (already includes meal size & addon extras)
    const grossUnitPrice =
      Number.isFinite(item.basePrice) && item.basePrice > 0
        ? Math.round(item.basePrice * 100) / 100
        : Number.isFinite(item.unitFinalPrice) && item.unitFinalPrice > 0
          ? Math.round(item.unitFinalPrice * 100) / 100
          : 0;
    const lineGrossTotal = Math.round(grossUnitPrice * qty * 100) / 100;
    if (lineGrossTotal <= 0) continue;

    // Non-restaurant items where supervisor previously added +5% markup on top of wholesale price
    const hasPreAddedMarkup =
      !isDirectMenu &&
      typeof item.appProfitLineTotal === 'number' &&
      item.appProfitLineTotal > 0 &&
      typeof item.merchantOriginalPrice === 'number' &&
      item.merchantOriginalPrice > 0 &&
      grossUnitPrice > item.merchantOriginalPrice + 0.005;

    // Sanad takes strictly 5% commission from every restaurant/cafe/sweets order (partner receives 95% net)
    const lineCommission = hasPreAddedMarkup
      ? Math.round(item.appProfitLineTotal! * 100) / 100
      : Math.round(lineGrossTotal * 0.05 * 100) / 100;
    const lineNetTotal = hasPreAddedMarkup
      ? Math.round(item.merchantOriginalPrice! * qty * 100) / 100
      : Math.max(0.01, Math.round((lineGrossTotal - lineCommission) * 100) / 100);

    const mItem: MerchantOrderItem = {
      productId: item.productId,
      name: item.name.trim().slice(0, 140) || 'منتج',
      quantity: qty,
      unitLabel: (item.unitLabel || 'قطعة').trim().slice(0, 40),
      basePrice: grossUnitPrice,
      lineCostTotal: lineGrossTotal,
    };
    if (item.selectedSizeLabel) {
      mItem.selectedSizeLabel = item.selectedSizeLabel.slice(0, 40);
    }
    if (item.selectedAddons && item.selectedAddons.length > 0) {
      mItem.selectedAddons = item.selectedAddons.slice(0, 15).map((a) => a.slice(0, 40));
    }
    if (typeof item.extrasBasePrice === 'number' && item.extrasBasePrice > 0) {
      mItem.extrasBasePrice = Math.round(item.extrasBasePrice * 100) / 100;
    }

    const existing = grouped.get(rawMerchantId);
    if (existing) {
      existing.items.push(mItem);
      existing.totalUnits += qty;
      existing.grossTotal = Math.round((existing.grossTotal + lineGrossTotal) * 100) / 100;
      existing.commissionTotal =
        Math.round((existing.commissionTotal + lineCommission) * 100) / 100;
      existing.netTotal = Math.round((existing.netTotal + lineNetTotal) * 100) / 100;
    } else {
      const shopName = (item.merchantShopName || 'تاجر سند').trim().slice(0, 140);
      grouped.set(rawMerchantId, {
        shopName: shopName.length >= 2 ? shopName : 'تاجر سند',
        items: [mItem],
        totalUnits: qty,
        grossTotal: lineGrossTotal,
        commissionTotal: lineCommission,
        netTotal: lineNetTotal,
      });
    }
  }

  const entries: BuiltMerchantOrderEntry[] = [];
  for (const [merchantId, group] of grouped.entries()) {
    if (group.items.length === 0 || group.netTotal <= 0) continue;
    const merchantOrderId = buildMerchantOrderId(orderId, merchantId);
    entries.push({
      merchantOrderId,
      merchantId,
      payload: {
        orderId,
        orderNumber: orderNumber.slice(0, 32),
        customerId,
        merchantId,
        merchantShopName: group.shopName,
        monthKey,
        items: group.items.slice(0, 30),
        totalUnits: Math.min(500, group.totalUnits),
        grossOrderTotal: Math.min(5000000, group.grossTotal),
        appCommissionPercent: 5,
        appCommissionAmount: Math.min(2500000, group.commissionTotal),
        merchantCostTotal: Math.min(5000000, group.netTotal),
        orderStatus: 'pending',
        payoutStatus: 'unpaid',
        merchantSeen: false,
        restaurantPrepStatus: 'awaiting_prep',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
  }

  return entries;
}

/**
 * Best-effort mirrors parent order status changes (e.g., supervisor progress or customer cancellation)
 * onto each participating merchant's MerchantOrder record so monthly statements stay accurate.
 */
export async function syncMerchantOrdersStatus(
  orderId: string,
  items: OrderItem[],
  nextStatus: OrderStatus
): Promise<void> {
  const merchantIds = Array.from(
    new Set(
      items
        .map((i) => i.merchantId?.trim())
        .filter((id): id is string => Boolean(id && VALID_ID_REGEX.test(id)))
    )
  );
  if (merchantIds.length === 0) return;

  await Promise.all(
    merchantIds.map(async (merchantId) => {
      const merchantOrderId = buildMerchantOrderId(orderId, merchantId);
      try {
        await updateDoc(doc(db, 'merchantOrders', merchantOrderId), {
          orderStatus: nextStatus,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Legacy orders created prior to merchantOrders tracking may not have a doc; safely ignore.
      }
    })
  );
}
