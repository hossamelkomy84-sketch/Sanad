import React, { useEffect, useMemo, useState } from 'react';
import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  CheckCircle2,
  Clock,
  Lock,
  Minus,
  Plus,
  PlusCircle,
  Search,
  ShoppingBag,
  Store,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { getCategoryName, Order, OrderItem, Product } from '../types';
import { triggerHaptic } from '../utils/appExperience';
import { buildMerchantOrderEntries } from '../utils/merchantOrdersSync';
import {
  calculateFinalUnitPrice,
  calculateMonthlyAmount,
  formatEGP,
  getCategoryCommissionPercent,
  isDirectMenuPriceCategory,
} from '../utils/pricing';
import { sendSanadNotification } from '../utils/sanadNotifications';

export const ORDER_ADD_ITEMS_WINDOW_MS = 5 * 60 * 1000;

export function getOrderCreatedAtMs(order: Pick<Order, 'createdAt'>): number {
  const ts = order.createdAt as
    | { toMillis?: () => number; toDate?: () => Date; seconds?: number }
    | null
    | undefined;
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.toDate === 'function') return ts.toDate().getTime();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  return 0;
}

export function getOrderAmendRemainingSec(order: Order, nowMs: number): number {
  if (
    order.status !== 'pending' &&
    order.status !== 'confirmed' &&
    order.status !== 'preparing'
  ) {
    return 0;
  }
  if (order.onlinePaymentStatus === 'paid') return 0;
  const createdMs = getOrderCreatedAtMs(order);
  if (!createdMs) return 0;
  return Math.max(0, Math.ceil((createdMs + ORDER_ADD_ITEMS_WINDOW_MS - nowMs) / 1000));
}

function formatMmSs(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

interface OrderAddItemsModalProps {
  order: Order | null;
  products: Product[];
  nowMs: number;
  onClose: () => void;
  onSuccess?: (summary: string) => void;
}

export const OrderAddItemsModal: React.FC<OrderAddItemsModalProps> = ({
  order,
  products,
  nowMs,
  onClose,
  onSuccess,
}) => {
  // Extra quantities added to EXISTING order lines (key = index in order.items) — strictly >= 0
  const [existingExtraQty, setExistingExtraQty] = useState<Record<number, number>>({});
  // New products added from catalog (key = product.id) — strictly >= 0
  const [newProductQty, setNewProductQty] = useState<Record<string, number>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successDone, setSuccessDone] = useState(false);

  useEffect(() => {
    setExistingExtraQty({});
    setNewProductQty({});
    setSearchQuery('');
    setErrorMsg(null);
    setSuccessDone(false);
  }, [order?.id]);

  // Close on Escape
  useEffect(() => {
    if (!order) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [order, saving, onClose]);

  const primaryMerchant = useMemo(() => {
    if (!order) return null;
    const firstMerchantItem = order.items.find((i) => i.merchantId && i.merchantShopName);
    if (!firstMerchantItem?.merchantId) return null;
    return {
      id: firstMerchantItem.merchantId,
      shopName: firstMerchantItem.merchantShopName || 'المطعم / المتجر',
      isRestaurant: isDirectMenuPriceCategory(firstMerchantItem.category),
    };
  }, [order]);

  const orderCategories = useMemo(() => {
    if (!order) return new Set<string>();
    return new Set(order.items.map((i) => i.category));
  }, [order]);

  const catalogCandidates = useMemo(() => {
    if (!order) return [];
    const q = searchQuery.trim().toLowerCase();
    const activeProds = products.filter(
      (p) => p.active !== false && Number.isFinite(p.basePrice) && p.basePrice > 0 && p.stock > 0
    );

    // If order is from a specific restaurant/merchant, strictly scope additions to that same restaurant/merchant
    let scoped = primaryMerchant
      ? activeProds.filter((p) => p.merchantId === primaryMerchant.id)
      : activeProds.filter((p) => !isDirectMenuPriceCategory(p.category));

    if (q) {
      scoped = scoped.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.menuCategory || '').toLowerCase().includes(q) ||
          getCategoryName(p.category).toLowerCase().includes(q)
      );
    } else if (!primaryMerchant && orderCategories.size > 0) {
      // Prioritize items in the same categories as the customer's store order
      scoped = [...scoped].sort((a, b) => {
        const aSame = orderCategories.has(a.category) ? 1 : 0;
        const bSame = orderCategories.has(b.category) ? 1 : 0;
        return bSame - aSame || (b.soldCount || 0) - (a.soldCount || 0);
      });
    }

    return scoped.slice(0, 40);
  }, [order, products, primaryMerchant, orderCategories, searchQuery]);

  if (!order) return null;

  const remainingSec = getOrderAmendRemainingSec(order, nowMs);
  const expired = remainingSec <= 0;
  const maxNewLinesAllowed = Math.max(0, 30 - order.items.length);

  // Calculate live totals of added items
  const addedSummary = useMemo(() => {
    let addedUnits = 0;
    let addedBase = 0;
    let addedFinal = 0;
    const labelParts: string[] = [];

    order.items.forEach((item, idx) => {
      const extra = Math.max(0, Math.floor(existingExtraQty[idx] || 0));
      if (extra > 0) {
        addedUnits += extra;
        addedBase += item.basePrice * extra;
        addedFinal += item.unitFinalPrice * extra;
        labelParts.push(`${item.name} (+${extra})`);
      }
    });

    const prodMap = new Map(products.map((p) => [p.id, p]));
    let newLineCount = 0;
    Object.entries(newProductQty).forEach(([prodId, rawQty]) => {
      const qty = Math.max(0, Math.floor(rawQty || 0));
      if (qty <= 0) return;
      const prod = prodMap.get(prodId);
      if (!prod) return;
      newLineCount += 1;
      const unitFinal = calculateFinalUnitPrice(prod.basePrice, order.paymentMethod, prod.category);
      addedUnits += qty;
      addedBase += prod.basePrice * qty;
      addedFinal += unitFinal * qty;
      labelParts.push(`${prod.name} (×${qty})`);
    });

    return {
      addedUnits,
      addedBase: Math.round(addedBase * 100) / 100,
      addedFinal: Math.round(addedFinal),
      newLineCount,
      summaryText: labelParts.join('، ').slice(0, 210),
    };
  }, [order, existingExtraQty, newProductQty, products]);

  const adjustExistingExtra = (idx: number, delta: number) => {
    if (expired || saving) return;
    setExistingExtraQty((prev) => {
      const cur = prev[idx] || 0;
      const next = Math.max(0, Math.min(20, cur + delta));
      if (next === 0) {
        const copy = { ...prev };
        delete copy[idx];
        return copy;
      }
      return { ...prev, [idx]: next };
    });
  };

  const adjustNewProductQty = (prodId: string, delta: number) => {
    if (expired || saving) return;
    setNewProductQty((prev) => {
      const cur = prev[prodId] || 0;
      if (cur === 0 && delta > 0 && Object.keys(prev).length >= maxNewLinesAllowed) {
        setErrorMsg('وصلت للحد الأقصى لعدد الأصناف المختلفة في الطلب الواحد (30 صنف).');
        return prev;
      }
      setErrorMsg(null);
      const next = Math.max(0, Math.min(20, cur + delta));
      if (next === 0) {
        const copy = { ...prev };
        delete copy[prodId];
        return copy;
      }
      return { ...prev, [prodId]: next };
    });
  };

  async function handleConfirmAdditions() {
    if (!order || saving) return;
    const liveRem = getOrderAmendRemainingSec(order, Date.now());
    if (liveRem <= 0) {
      setErrorMsg('انتهت مهلة الـ 5 دقائق المسموحة لتعديل وزيادة الطلب.');
      return;
    }
    if (addedSummary.addedUnits <= 0) {
      setErrorMsg('اختر صنفاً واحداً على الأقل لإضافته على الطلب.');
      return;
    }

    setSaving(true);
    setErrorMsg(null);

    try {
      const prodMap = new Map(products.map((p) => [p.id, p]));
      const nextItems: OrderItem[] = order.items.map((item, idx) => {
        const extra = Math.max(0, Math.floor(existingExtraQty[idx] || 0));
        if (extra <= 0) return item;
        const nextQty = item.quantity + extra;
        const nextLineFinal = Math.round(item.unitFinalPrice * nextQty);
        const pct =
          typeof item.appProfitPercent === 'number' && item.appProfitPercent >= 0
            ? item.appProfitPercent
            : getCategoryCommissionPercent(item.category);
        const unitProfit =
          typeof item.appProfitUnitAmount === 'number' && item.appProfitUnitAmount >= 0
            ? item.appProfitUnitAmount
            : Math.round(item.basePrice * (pct / 100) * 100) / 100;
        return {
          ...item,
          quantity: nextQty,
          lineFinalTotal: nextLineFinal,
          appProfitPercent: pct,
          appProfitUnitAmount: unitProfit,
          appProfitLineTotal: Math.round(unitProfit * nextQty * 100) / 100,
          addedAfterSubmit: true,
        };
      });

      Object.entries(newProductQty).forEach(([prodId, rawQty]) => {
        const qty = Math.max(0, Math.floor(rawQty || 0));
        if (qty <= 0) return;
        const prod = prodMap.get(prodId);
        if (!prod) return;
        const unitFinal = calculateFinalUnitPrice(prod.basePrice, order.paymentMethod, prod.category);
        const pct = getCategoryCommissionPercent(prod.category);
        const unitProfit = Math.round(prod.basePrice * (pct / 100) * 100) / 100;
        const newItem: OrderItem = {
          productId: prod.id,
          name: prod.name,
          category: prod.category,
          quantity: qty,
          basePrice: prod.basePrice,
          unitFinalPrice: unitFinal,
          lineFinalTotal: unitFinal * qty,
          unitLabel: prod.unitLabel || 'قطعة',
          appProfitPercent: pct,
          appProfitUnitAmount: unitProfit,
          appProfitLineTotal: Math.round(unitProfit * qty * 100) / 100,
          addedAfterSubmit: true,
        };
        if (prod.merchantId && prod.merchantShopName) {
          newItem.merchantId = prod.merchantId;
          newItem.merchantShopName = prod.merchantShopName;
          newItem.merchantOriginalPrice = prod.basePrice;
        }
        nextItems.push(newItem);
      });

      const nextTotalUnits = Math.min(500, order.totalUnits + addedSummary.addedUnits);
      const nextBaseTotal = Math.round((order.baseTotal + addedSummary.addedBase) * 100) / 100;
      const nextFinalTotal = Math.round(order.finalTotal + addedSummary.addedFinal);
      const nextMonthlyInstallment = calculateMonthlyAmount(nextFinalTotal, order.paymentMethod);
      const nextMerchantAppProfitTotal =
        Math.round(
          nextItems.reduce(
            (sum, it) =>
              sum + (it.merchantId && typeof it.appProfitLineTotal === 'number' ? it.appProfitLineTotal : 0),
            0
          ) * 100
        ) / 100;
      const summaryLabel = `إضافة (+${addedSummary.addedUnits}): ${addedSummary.summaryText}`.slice(
        0,
        245
      );

      // Prepare updated merchantOrders entries so restaurants/shops receive additions automatically
      const merchantEntries = buildMerchantOrderEntries({
        orderId: order.id,
        orderNumber: order.orderNumber,
        customerId: order.customerId,
        orderItems: nextItems,
      });

      const existingMerchantSnapshots = await Promise.all(
        merchantEntries.map(async (entry) => {
          try {
            const snap = await getDoc(doc(db, 'merchantOrders', entry.merchantOrderId));
            return { entry, exists: snap.exists(), existingData: snap.data() };
          } catch {
            return { entry, exists: false, existingData: undefined };
          }
        })
      );

      const batch = writeBatch(db);
      batch.update(doc(db, 'orders', order.id), {
        items: nextItems,
        totalUnits: nextTotalUnits,
        baseTotal: nextBaseTotal,
        merchantAppProfitTotal: nextMerchantAppProfitTotal,
        finalTotal: nextFinalTotal,
        monthlyInstallment: nextMonthlyInstallment,
        lastAddedSummary: summaryLabel,
        updatedAt: serverTimestamp(),
      });

      for (const { entry, exists, existingData } of existingMerchantSnapshots) {
        const ref = doc(db, 'merchantOrders', entry.merchantOrderId);
        const payload = entry.payload;
        if (exists && existingData) {
          const prevUnits = Number(existingData.totalUnits) || 0;
          const prevCost = Number(existingData.merchantCostTotal) || 0;
          const nextUnits = Number(payload.totalUnits) || 0;
          const nextCost = Number(payload.merchantCostTotal) || 0;
          // Only update merchantOrders whose items actually increased
          if (nextUnits > prevUnits && nextCost > prevCost) {
            batch.update(ref, {
              items: payload.items,
              totalUnits: nextUnits,
              grossOrderTotal: payload.grossOrderTotal,
              appCommissionPercent: payload.appCommissionPercent,
              appCommissionAmount: payload.appCommissionAmount,
              merchantCostTotal: nextCost,
              merchantSeen: false,
              lastAddedSummary: summaryLabel,
              updatedAt: serverTimestamp(),
            });
          }
        } else {
          // Newly added registered merchant during the 5-min window
          try {
            const mDoc = await getDoc(doc(db, 'merchants', entry.merchantId));
            if (mDoc.exists()) {
              batch.set(ref, {
                ...payload,
                lastAddedSummary: summaryLabel,
              });
            }
          } catch {
            // Skip if merchant lookup isn't accessible
          }
        }
      }

      await batch.commit();

      // Alert store/restaurant supervisors immediately in real time
      void sendSanadNotification({
        recipientScope: 'store_ops',
        senderUid: order.customerId,
        category: 'system',
        title: `➕ إضافة أصناف جديدة على الطلب #${order.orderNumber}`,
        body: `قام العميل ${order.customerName} بزيادة أصناف خلال مهلة الـ 5 دقائق: ${addedSummary.summaryText} · الإجمالي الجديد: ${formatEGP(nextFinalTotal)}`,
        targetPage: 'supervisor',
        targetTab: 'orders',
        refId: order.id,
      });

      triggerHaptic('success');
      setSuccessDone(true);
      onSuccess?.(
        `تمت إضافة الأصناف على الطلب #${order.orderNumber} وإرسالها تلقائياً للمطعم / المتجر بنجاح ✓`
      );
      window.setTimeout(() => {
        onClose();
      }, 900);
    } catch (err) {
      setErrorMsg(
        'تعذر حفظ الإضافة حالياً — تأكد من أن مهلة الـ 5 دقائق لم تنتهِ وحاول مرة أخرى.'
      );
      handleFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label={`إضافة أصناف على الطلب ${order.orderNumber}`}
      onClick={() => {
        if (!saving) onClose();
      }}
      className="fixed inset-0 z-[78] bg-slate-950/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl max-h-[92dvh] flex flex-col bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-200"
      >
        {/* Header with live 5-min countdown */}
        <div className="bg-gradient-to-l from-[#13202C] via-[#1C2F41] to-[#13202C] px-5 py-4 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 flex items-center justify-center shrink-0">
              <PlusCircle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-extrabold text-amber-300">
                  زيادة وإضافة أصناف للطلب #{order.orderNumber}
                </span>
                {primaryMerchant && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-slate-200">
                    {primaryMerchant.isRestaurant ? (
                      <UtensilsCrossed className="w-3 h-3 text-amber-300" />
                    ) : (
                      <Store className="w-3 h-3 text-amber-300" />
                    )}
                    <span>{primaryMerchant.shopName}</span>
                  </span>
                )}
              </div>
              <div className="mt-1 flex items-center gap-2">
                {expired ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-500/25 border border-rose-400/40 text-rose-200 text-[11px] font-extrabold">
                    <Lock className="w-3 h-3" />
                    <span>انتهت مهلة الـ 5 دقائق</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-[11px] font-extrabold">
                    <Clock className="w-3 h-3 text-amber-300" />
                    <span>الوقت المتبقي للإضافة:</span>
                    <span className="font-mono-nums text-white text-xs" dir="ltr">
                      {formatMmSs(remainingSec)}
                    </span>
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="إغلاق نافذة إضافة الأصناف"
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
          {/* Add-Only Policy Banner */}
          <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-950 leading-relaxed flex items-start gap-2.5">
            <Lock className="w-4 h-4 text-[#C86D24] shrink-0 mt-0.5" />
            <span>
              <strong>الطلب قيد التجهيز بالفعل بدون أي تأخير:</strong> يمكنك{' '}
              <strong>زيادة كمية أصنافك الحالية أو إضافة أصناف جديدة فقط</strong> خلال الـ 5 دقائق
              الأولى، ولا يمكن حذف أو تقليل الأصناف الأصلية منعاً لأي لخبطة في المطبخ أو المتجر.
            </span>
          </div>

          {/* Section 1: Existing Order Items (Increase Only) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-extrabold text-[#13202C] flex items-center gap-1.5">
                <ShoppingBag className="w-3.5 h-3.5 text-[#C86D24]" />
                <span>أصناف طلبك الحالي (يمكنك زيادة الكمية فقط)</span>
              </h3>
              <span className="text-[11px] text-slate-500 font-semibold">
                الأصناف الأصلية محمية ومؤكدة
              </span>
            </div>

            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-[#F8F9FA] px-3">
              {order.items.map((item, idx) => {
                const extra = existingExtraQty[idx] || 0;
                return (
                  <div
                    key={`${item.productId}-${idx}`}
                    className="py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-[#13202C] truncate">{item.name}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                        <span>الأصلي: ×{item.quantity}</span>
                        <span>·</span>
                        <span className="font-mono-nums font-semibold text-[#C86D24]">
                          {formatEGP(item.unitFinalPrice)} / {item.unitLabel || 'وحدة'}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {extra > 0 && (
                        <>
                          <button
                            type="button"
                            disabled={expired || saving}
                            onClick={() => adjustExistingExtra(idx, -1)}
                            aria-label="تقليل الإضافة"
                            className="w-7 h-7 rounded-lg bg-white border border-slate-300 hover:border-rose-400 text-slate-700 flex items-center justify-center cursor-pointer disabled:opacity-40"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="font-mono-nums text-xs font-extrabold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2 py-1">
                            +{extra}
                          </span>
                        </>
                      )}
                      <button
                        type="button"
                        disabled={expired || saving}
                        onClick={() => adjustExistingExtra(idx, 1)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#13202C] hover:bg-[#C86D24] text-white text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-40"
                      >
                        <Plus className="w-3 h-3" />
                        <span>زيادة</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Section 2: Add New Products from Same Restaurant / Store */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-extrabold text-[#13202C]">
                {primaryMerchant
                  ? `إضافة أصناف جديدة من «${primaryMerchant.shopName}»`
                  : 'إضافة منتجات جديدة من المتجر'}
              </h3>
              <span className="text-[11px] text-slate-500">
                بدون أي مصاريف شحن إضافية
              </span>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                disabled={expired || saving}
                placeholder={
                  primaryMerchant
                    ? `ابحث داخل منيو ${primaryMerchant.shopName}...`
                    : 'ابحث باسم المنتج لإضافته للطلب...'
                }
                className="w-full pr-9 pl-3 py-2.5 text-xs font-semibold bg-[#F8F9FA] border border-slate-300 rounded-xl focus:outline-none focus:border-[#C86D24] focus:bg-white"
              />
            </div>

            {catalogCandidates.length === 0 ? (
              <div className="text-center py-6 text-xs text-slate-500 bg-slate-50 rounded-xl border border-slate-200/70">
                لا توجد أصناف إضافية مطابقة للبحث حالياً — يمكنك زيادة كمية أصنافك الحالية بالأعلى.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[260px] overflow-y-auto pl-0.5">
                {catalogCandidates.map((prod) => {
                  const qty = newProductQty[prod.id] || 0;
                  const unitFinal = calculateFinalUnitPrice(
                    prod.basePrice,
                    order.paymentMethod,
                    prod.category
                  );
                  return (
                    <div
                      key={prod.id}
                      className={`rounded-xl border p-2.5 flex items-center gap-2.5 transition-colors ${
                        qty > 0
                          ? 'bg-emerald-50/70 border-emerald-300'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <img
                        src={prod.imageUrl}
                        alt={prod.name}
                        loading="lazy"
                        className="w-12 h-12 rounded-lg object-cover bg-slate-100 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-[#13202C] line-clamp-1">
                          {prod.name}
                        </div>
                        <div className="text-[11px] font-mono-nums font-extrabold text-[#C86D24] mt-0.5">
                          {formatEGP(unitFinal)}
                          <span className="text-slate-400 font-normal mr-1">
                            / {prod.unitLabel || 'قطعة'}
                          </span>
                        </div>
                      </div>

                      {qty > 0 ? (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={expired || saving}
                            onClick={() => adjustNewProductQty(prod.id, -1)}
                            aria-label="تقليل الكمية"
                            className="w-7 h-7 rounded-lg bg-white border border-slate-300 text-slate-700 flex items-center justify-center cursor-pointer"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="font-mono-nums text-xs font-extrabold text-emerald-800 min-w-[20px] text-center">
                            {qty}
                          </span>
                          <button
                            type="button"
                            disabled={expired || saving}
                            onClick={() => adjustNewProductQty(prod.id, 1)}
                            aria-label="زيادة الكمية"
                            className="w-7 h-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={expired || saving}
                          onClick={() => adjustNewProductQty(prod.id, 1)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#F8F9FA] hover:bg-[#13202C] text-[#13202C] hover:text-white border border-slate-200 text-[11px] font-bold transition-colors cursor-pointer shrink-0 disabled:opacity-40"
                        >
                          <Plus className="w-3 h-3" />
                          <span>إضافة</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5">
              {errorMsg}
            </div>
          )}

          {successDone && (
            <div className="inline-flex items-center gap-2 w-full text-xs font-extrabold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>تمت إضافة الأصناف وإرسالها فوراً للمطعم / المتجر ✓</span>
            </div>
          )}
        </div>

        {/* Sticky Footer Summary & Confirm Button */}
        <div className="p-4 sm:px-5 border-t border-slate-200 bg-slate-50/90 space-y-2.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="text-slate-600">
              الإضافة المختارة:{' '}
              <strong className="font-mono-nums text-emerald-700">
                +{addedSummary.addedUnits} وحدة ({formatEGP(addedSummary.addedFinal)})
              </strong>
            </div>
            <div className="text-slate-700">
              الإجمالي الجديد للطلب:{' '}
              <strong className="font-mono-nums text-sm text-[#13202C]">
                {formatEGP(order.finalTotal + addedSummary.addedFinal)}
              </strong>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={expired || saving || successDone || addedSummary.addedUnits <= 0}
              onClick={() => void handleConfirmAdditions()}
              className="flex-1 inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-extrabold shadow-md disabled:opacity-50 transition-colors cursor-pointer"
            >
              <PlusCircle className="w-4 h-4" />
              <span>
                {expired
                  ? 'انتهت مهلة الـ 5 دقائق'
                  : saving
                    ? 'جاري إرسال الإضافة للمطعم / المتجر...'
                    : addedSummary.addedUnits > 0
                      ? `تأكيد الإضافة وإرسالها فوراً (+${formatEGP(addedSummary.addedFinal)})`
                      : 'اختر أصنافاً لزيادتها على الطلب'}
              </span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="px-4 py-3 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-bold transition-colors cursor-pointer"
            >
              إغلاق
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
