import React, { useEffect, useMemo, useState } from 'react';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  Award,
  Car,
  CheckCircle2,
  Gift,
  Send,
  Sparkles,
  Star,
  Store,
  Truck,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { CarRide, MerchantType, Order, RestaurantProfile } from '../types';
import { invalidatePublicCache } from '../utils/firestorePublicCache';
import { LOYALTY_CONFIG, pointsToEgp } from '../utils/loyaltyPoints';
import { triggerHaptic } from '../utils/appExperience';

const DISMISSED_STORAGE_KEY = 'sanad_post_order_rating_dismissed_v1';
const PROMPT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

const STAR_LABELS: Record<number, string> = {
  1: 'سيئ',
  2: 'مقبول',
  3: 'جيد',
  4: 'جيد جداً',
  5: 'ممتاز',
};

const MERCHANT_TAGS = [
  'جودة ممتازة',
  'تغليف نظيف ومحكم',
  'سخن وطازج',
  'تجهيز سريع',
  'كمية مشبعة',
];

const COURIER_TAGS = [
  'سرعة في التوصيل',
  'تعامل راقٍ ومحترم',
  'التزام بالمواعيد',
  'حفاظ على سلامة الطلب',
];

const CAPTAIN_TAGS = [
  'سيارة نظيفة ومريحة',
  'قيادة آمنة وهادئة',
  'التزام بالمواعيد',
  'تعامل راقٍ ومحترم',
];

type PendingTarget =
  | {
      kind: 'order';
      key: string;
      order: Order;
      timestampMs: number;
      merchantInfo: {
        merchantId: string;
        merchantName: string;
        merchantType: MerchantType;
      } | null;
      hasCourier: boolean;
    }
  | {
      kind: 'ride';
      key: string;
      ride: CarRide;
      timestampMs: number;
    };

function toMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof ts === 'object' && ts !== null) {
    const obj = ts as { toMillis?: () => number; seconds?: number };
    if (typeof obj.toMillis === 'function') {
      try {
        const ms = obj.toMillis();
        return Number.isFinite(ms) ? ms : 0;
      } catch {
        return 0;
      }
    }
    if (typeof obj.seconds === 'number' && Number.isFinite(obj.seconds)) {
      return obj.seconds * 1000;
    }
  }
  return 0;
}

function loadDismissedKeys(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(DISMISSED_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return new Set();
    return new Set(arr.filter((v): v is string => typeof v === 'string'));
  } catch {
    return new Set();
  }
}

function persistDismissedKey(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    const set = loadDismissedKeys();
    set.add(key);
    const trimmed = Array.from(set).slice(-60);
    window.localStorage.setItem(DISMISSED_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
}

interface PostOrderRatingModalProps {
  userUid: string | null;
  userDisplayName: string | null;
  isVerifiedUser: boolean;
  customerOrders: Order[];
  completedCarRides: CarRide[];
  restaurants: RestaurantProfile[];
  /** Suppress auto-popup when another modal/drawer/auth screen is active */
  suppressed?: boolean;
  onOpenLoyalty?: () => void;
}

export function PostOrderRatingModal({
  userUid,
  userDisplayName,
  isVerifiedUser,
  customerOrders,
  completedCarRides,
  restaurants,
  suppressed = false,
  onOpenLoyalty,
}: PostOrderRatingModalProps) {
  const [dismissedKeys, setDismissedKeys] = useState<Set<string>>(() => loadDismissedKeys());
  const [merchantStars, setMerchantStars] = useState(5);
  const [courierStars, setCourierStars] = useState(5);
  const [captainStars, setCaptainStars] = useState(5);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [completedReward, setCompletedReward] = useState<{
    bonusAwarded: number;
    headline: string;
    subtitle: string;
  } | null>(null);

  const restaurantByMerchantId = useMemo(() => {
    const map = new Map<string, RestaurantProfile>();
    for (const r of restaurants) {
      if (r.merchantId) map.set(r.merchantId, r);
    }
    return map;
  }, [restaurants]);

  // Identify the single most recent unrated delivered order or completed ride within 7 days
  const pendingTarget: PendingTarget | null = useMemo(() => {
    if (!userUid || !isVerifiedUser || suppressed) return null;
    const now = Date.now();
    const candidates: PendingTarget[] = [];

    for (const order of customerOrders) {
      if (order.status !== 'delivered') continue;
      const key = `order:${order.id}`;
      if (dismissedKeys.has(key)) continue;

      const hasCourier = Boolean(order.assignedCourierId && order.assignedCourierId.trim());
      const alreadyRatedCourier = typeof order.courierRating === 'number' && order.courierRating >= 1;
      if (alreadyRatedCourier) continue;

      const primaryMerchantItem = order.items?.find((it) => Boolean(it.merchantId));
      let merchantInfo: {
        merchantId: string;
        merchantName: string;
        merchantType: MerchantType;
      } | null = null;

      if (primaryMerchantItem?.merchantId) {
        const restProfile = restaurantByMerchantId.get(primaryMerchantItem.merchantId);
        const merchantType: MerchantType =
          restProfile?.businessType === 'cafe'
            ? 'cafe'
            : restProfile?.businessType === 'restaurant' ||
                primaryMerchantItem.category === 'restaurants'
              ? 'restaurant'
              : 'shop';
        const rawName = (
          restProfile?.name ||
          primaryMerchantItem.merchantShopName ||
          order.pickupMerchants?.[0] ||
          'المتجر'
        ).trim();
        merchantInfo = {
          merchantId: primaryMerchantItem.merchantId,
          merchantName: rawName.length >= 2 ? rawName.slice(0, 140) : 'تاجر سند',
          merchantType,
        };
      }

      // Need at least courier or merchant to rate
      if (!hasCourier && !merchantInfo) continue;

      const ts = toMillis(order.deliveredAt || order.updatedAt || order.createdAt);
      if (ts > 0 && now - ts > PROMPT_WINDOW_MS) continue;

      candidates.push({
        kind: 'order',
        key,
        order,
        timestampMs: ts || now,
        merchantInfo,
        hasCourier,
      });
    }

    for (const ride of completedCarRides) {
      if (ride.status !== 'completed') continue;
      const key = `ride:${ride.id}`;
      if (dismissedKeys.has(key)) continue;
      if (typeof ride.customerRating === 'number' && ride.customerRating >= 1) continue;

      const ts = toMillis(ride.completedAt || ride.updatedAt || ride.createdAt);
      if (ts > 0 && now - ts > PROMPT_WINDOW_MS) continue;

      candidates.push({
        kind: 'ride',
        key,
        ride,
        timestampMs: ts || now,
      });
    }

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => b.timestampMs - a.timestampMs);
    return candidates[0];
  }, [
    userUid,
    isVerifiedUser,
    suppressed,
    customerOrders,
    completedCarRides,
    dismissedKeys,
    restaurantByMerchantId,
  ]);

  // Reset form fields whenever the active target changes
  const activeKey = pendingTarget?.key ?? null;
  useEffect(() => {
    setMerchantStars(5);
    setCourierStars(5);
    setCaptainStars(5);
    setSelectedTags([]);
    setNote('');
    setErrorMsg(null);
  }, [activeKey]);

  if (!completedReward && !pendingTarget) {
    return null;
  }

  function handleDismissCurrent() {
    if (pendingTarget) {
      persistDismissedKey(pendingTarget.key);
      setDismissedKeys((prev) => {
        const next = new Set(prev);
        next.add(pendingTarget.key);
        return next;
      });
    }
    setCompletedReward(null);
  }

  function toggleTag(tag: string) {
    triggerHaptic('light');
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag].slice(0, 5)
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!pendingTarget || !userUid || saving) return;

    setSaving(true);
    setErrorMsg(null);

    const safeAuthorNameRaw = (userDisplayName?.trim() || 'عميل سند').slice(0, 120);
    const safeAuthorName = safeAuthorNameRaw.length >= 2 ? safeAuthorNameRaw : 'عميل سند';
    const combinedNote = [selectedTags.join('، '), note.trim()].filter(Boolean).join(' — ');

    try {
      if (pendingTarget.kind === 'ride') {
        const safeStars = Math.max(1, Math.min(5, Math.trunc(captainStars)));
        const path = `carRides/${pendingTarget.ride.id}`;
        await updateDoc(doc(db, 'carRides', pendingTarget.ride.id), {
          customerRating: safeStars,
          customerRatingNote: combinedNote.slice(0, 300),
          updatedAt: serverTimestamp(),
        });

        persistDismissedKey(pendingTarget.key);
        setDismissedKeys((prev) => new Set(prev).add(pendingTarget.key));
        triggerHaptic('success');
        setCompletedReward({
          bonusAwarded: LOYALTY_CONFIG.ratingBonusPoints,
          headline: 'شكراً لتقييم رحلتك مع سند كار!',
          subtitle: `تم حفظ تقييمك للكابتن ${pendingTarget.ride.driverName || ''} بنجاح، وأُضيفت نقاط المكافأة لرصيدك.`,
        });
        return;
      }

      // Order rating flow: rate merchant (if present) and/or courier (if assigned)
      let awardedPoints = 0;

      if (pendingTarget.merchantInfo) {
        const { merchantId, merchantName, merchantType } = pendingTarget.merchantInfo;
        const safeMerchantStars = Math.max(1, Math.min(5, Math.trunc(merchantStars)));
        const reviewId = `${merchantId}__${userUid}`;
        const reviewRef = doc(db, 'merchantReviews', reviewId);
        const cleanTags = selectedTags
          .filter((t) => MERCHANT_TAGS.includes(t))
          .map((t) => t.trim().slice(0, 40))
          .filter((t) => t.length >= 2)
          .slice(0, 5);
        const cleanComment = note.trim().slice(0, 600);

        try {
          const existingSnap = await getDoc(reviewRef);
          if (existingSnap.exists()) {
            await updateDoc(reviewRef, {
              merchantName,
              merchantType,
              authorName: safeAuthorName,
              rating: safeMerchantStars,
              serviceRating: safeMerchantStars,
              packagingRating: safeMerchantStars,
              speedRating: safeMerchantStars,
              comment: cleanComment,
              tags: cleanTags,
              verifiedOrder: true,
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(reviewRef, {
              merchantId,
              merchantName,
              merchantType,
              authorId: userUid,
              authorName: safeAuthorName,
              rating: safeMerchantStars,
              serviceRating: safeMerchantStars,
              packagingRating: safeMerchantStars,
              speedRating: safeMerchantStars,
              comment: cleanComment,
              tags: cleanTags,
              verifiedOrder: true,
              active: true,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          invalidatePublicCache(['merchantReviews']);
        } catch (merchantErr) {
          // If merchant review fails but courier rating can proceed, log and continue
          if (!pendingTarget.hasCourier) {
            throw merchantErr;
          }
          console.warn('Merchant quick review skipped:', merchantErr);
        }
      }

      if (pendingTarget.hasCourier) {
        const safeCourierStars = Math.max(1, Math.min(5, Math.trunc(courierStars)));
        await updateDoc(doc(db, 'orders', pendingTarget.order.id), {
          courierRating: safeCourierStars,
          courierRatingComment: combinedNote.slice(0, 300),
          courierRatedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        awardedPoints = LOYALTY_CONFIG.ratingBonusPoints;
      }

      persistDismissedKey(pendingTarget.key);
      setDismissedKeys((prev) => new Set(prev).add(pendingTarget.key));
      triggerHaptic('success');
      setCompletedReward({
        bonusAwarded: awardedPoints,
        headline: 'شكراً لتقييمك السريع!',
        subtitle:
          awardedPoints > 0
            ? 'تقييمك يرفع جودة الخدمة ويساعد أفضل المطاعم والمناديب في الحصول على شارة «مميّز».'
            : 'تم تسجيل تقييمك بنجاح — رأيك يساعدنا على تقديم أفضل جودة دائماً.',
      });
    } catch (err) {
      setErrorMsg('تعذر حفظ التقييم حالياً، يرجى المحاولة مرة أخرى.');
      handleFirestoreError(
        err,
        OperationType.UPDATE,
        pendingTarget.kind === 'ride'
          ? `carRides/${pendingTarget.ride.id}`
          : `orders/${pendingTarget.order.id}`
      );
    } finally {
      setSaving(false);
    }
  }

  // Celebratory Thank-You & Loyalty Points Reward Screen
  if (completedReward) {
    return (
      <div
        dir="rtl"
        role="dialog"
        aria-modal="true"
        aria-label="شكراً لتقييمك"
        className="fixed inset-0 z-[70] bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      >
        <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-amber-200 overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-200">
          <div className="bg-gradient-to-l from-[#13202C] via-[#1C2F41] to-[#13202C] px-6 py-7 text-center text-white relative">
            <button
              type="button"
              onClick={() => setCompletedReward(null)}
              aria-label="إغلاق"
              className="absolute top-3.5 left-3.5 p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-amber-400 to-[#C86D24] text-[#13202C] flex items-center justify-center mx-auto shadow-lg shadow-amber-500/30 mb-3">
              <CheckCircle2 className="w-9 h-9 text-white" />
            </div>

            <h3 className="font-display text-xl font-extrabold">{completedReward.headline}</h3>
            <p className="text-xs text-slate-200 mt-1.5 leading-relaxed max-w-xs mx-auto">
              {completedReward.subtitle}
            </p>
          </div>

          <div className="p-5 sm:p-6 space-y-4">
            {completedReward.bonusAwarded > 0 && (
              <div className="rounded-2xl bg-gradient-to-l from-amber-50 via-orange-50/70 to-emerald-50/60 border border-amber-200 p-4 flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-xl bg-amber-100 border border-amber-300 text-[#C86D24] flex items-center justify-center shrink-0">
                  <Gift className="w-6 h-6" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-sm font-extrabold text-[#13202C]">
                    <Sparkles className="w-4 h-4 text-amber-500 shrink-0" />
                    <span>
                      +{completedReward.bonusAwarded} نقطة ولاء أُضيفت لرصيدك!
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                    يمكنك استبدال نقاطك كخصم فوري في السلة ({pointsToEgp(LOYALTY_CONFIG.minRedeemPoints)} ج.م لكل {LOYALTY_CONFIG.minRedeemPoints} نقطة).
                  </p>
                </div>
              </div>
            )}

            <div className="flex items-center gap-2.5">
              {onOpenLoyalty && completedReward.bonusAwarded > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setCompletedReward(null);
                    onOpenLoyalty();
                  }}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-[#9A4E12] text-xs font-extrabold transition-colors cursor-pointer"
                >
                  <Award className="w-4 h-4" />
                  <span>عرض رصيد نقاطي</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setCompletedReward(null)}
                className="flex-1 px-4 py-2.5 rounded-xl bg-[#13202C] hover:bg-[#1D3143] text-white text-xs font-extrabold transition-colors cursor-pointer"
              >
                تم
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!pendingTarget) return null;

  const isRide = pendingTarget.kind === 'ride';
  const showBonusBanner = isRide || pendingTarget.hasCourier;
  const availableTags = isRide
    ? CAPTAIN_TAGS
    : pendingTarget.merchantInfo && pendingTarget.hasCourier
      ? [...MERCHANT_TAGS.slice(0, 3), ...COURIER_TAGS.slice(0, 2)]
      : pendingTarget.merchantInfo
        ? MERCHANT_TAGS
        : COURIER_TAGS;

  return (
    <div
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label="تقييم سريع للطلب"
      className="fixed inset-0 z-[70] bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full sm:max-w-lg max-h-[92dvh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 animate-in fade-in slide-in-from-bottom-4 duration-200"
      >
        {/* Header */}
        <div className="bg-gradient-to-l from-[#13202C] via-[#1B2D3E] to-[#13202C] px-5 py-4 text-white flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-amber-400 to-[#C86D24] text-white flex items-center justify-center shrink-0 shadow-md">
              {isRide ? <Car className="w-5 h-5" /> : <Star className="w-5 h-5 fill-white" />}
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-amber-300">
                {isRide
                  ? `اكتملت رحلتك #${pendingTarget.ride.rideNumber || ''}`
                  : `تم استلام طلبك #${pendingTarget.order.orderNumber} بالهنا والشفا`}
              </div>
              <h2 className="font-display text-base sm:text-lg font-extrabold leading-snug mt-0.5">
                كيف كانت تجربتك اليوم؟
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDismissCurrent}
            aria-label="إغلاق نافذة التقييم"
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Incentive Strip */}
        {showBonusBanner && (
          <div className="bg-gradient-to-l from-amber-50 via-orange-50/70 to-emerald-50/60 border-b border-amber-200/90 px-5 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-extrabold text-[#13202C]">
              <Gift className="w-4 h-4 text-[#C86D24] shrink-0" />
              <span>
                قيّم الآن واحصل فوراً على{' '}
                <span className="text-emerald-700 font-mono-nums">
                  +{LOYALTY_CONFIG.ratingBonusPoints} نقطة ولاء
                </span>{' '}
                هدية!
              </span>
            </div>
            <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-bold text-[#9A4E12] bg-amber-100 px-2 py-0.5 rounded-md border border-amber-200 shrink-0">
              <Award className="w-3 h-3" />
              <span>دعم شارة «مميّز»</span>
            </span>
          </div>
        )}

        {/* Rating Controls */}
        <div className="p-5 space-y-4">
          {isRide ? (
            <div className="rounded-2xl bg-[#F8F9FA] border border-slate-200 p-4 space-y-2.5 text-center">
              <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#13202C]">
                <Car className="w-4 h-4 text-[#C86D24]" />
                <span>تقييم الكابتن: {pendingTarget.ride.driverName || 'كابتن سند كار'}</span>
              </div>
              {pendingTarget.ride.dropoffLabel && (
                <div className="text-[11px] text-slate-500 truncate">
                  إلى: {pendingTarget.ride.dropoffLabel}
                </div>
              )}
              <div className="flex items-center justify-center gap-1.5 pt-1">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setCaptainStars(star);
                    }}
                    aria-label={`${star} نجوم`}
                    className="p-1.5 rounded-xl hover:bg-amber-100/70 transition-transform active:scale-90 cursor-pointer"
                  >
                    <Star
                      className={`w-8 h-8 transition-colors ${
                        star <= captainStars
                          ? 'text-amber-500 fill-amber-400 drop-shadow-xs'
                          : 'text-slate-300'
                      }`}
                    />
                  </button>
                ))}
              </div>
              <div className="text-xs font-extrabold text-[#9A4E12]">
                {captainStars}/5 · {STAR_LABELS[captainStars]}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Restaurant / Merchant Rating Block */}
              {pendingTarget.merchantInfo && (
                <div className="rounded-2xl bg-[#F8F9FA] border border-slate-200 p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-2 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-amber-100 text-[#C86D24] flex items-center justify-center shrink-0">
                        {pendingTarget.merchantInfo.merchantType === 'shop' ? (
                          <Store className="w-4 h-4" />
                        ) : (
                          <UtensilsCrossed className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-[11px] text-slate-500 font-semibold">
                          {pendingTarget.merchantInfo.merchantType === 'restaurant'
                            ? 'تقييم المطعم وجودة الطعام'
                            : pendingTarget.merchantInfo.merchantType === 'cafe'
                              ? 'تقييم الكافيه والمشروبات'
                              : 'تقييم المتجر وجودة المنتجات'}
                        </div>
                        <div className="text-xs sm:text-sm font-extrabold text-[#13202C] truncate">
                          {pendingTarget.merchantInfo.merchantName}
                        </div>
                      </div>
                    </div>
                    <span className="text-[11px] font-extrabold text-[#9A4E12] bg-amber-100/80 px-2 py-0.5 rounded-md shrink-0">
                      {STAR_LABELS[merchantStars]}
                    </span>
                  </div>

                  <div className="flex items-center justify-center gap-1.5 pt-0.5">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => {
                          triggerHaptic('light');
                          setMerchantStars(star);
                        }}
                        aria-label={`تقييم المتجر ${star} نجوم`}
                        className="p-1 rounded-lg hover:bg-amber-100/70 transition-transform active:scale-90 cursor-pointer"
                      >
                        <Star
                          className={`w-7 h-7 transition-colors ${
                            star <= merchantStars
                              ? 'text-amber-500 fill-amber-400'
                              : 'text-slate-300'
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Delivery Courier Rating Block */}
              {pendingTarget.hasCourier && (
                <div className="rounded-2xl bg-[#F8F9FA] border border-slate-200 p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-2 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-sky-100 text-sky-700 flex items-center justify-center shrink-0">
                        <Truck className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[11px] text-slate-500 font-semibold">
                          تقييم مندوب التوصيل
                        </div>
                        <div className="text-xs sm:text-sm font-extrabold text-[#13202C] truncate">
                          {pendingTarget.order.assignedCourierName || 'مندوب سند'}
                        </div>
                      </div>
                    </div>
                    <span className="text-[11px] font-extrabold text-[#9A4E12] bg-amber-100/80 px-2 py-0.5 rounded-md shrink-0">
                      {STAR_LABELS[courierStars]}
                    </span>
                  </div>

                  <div className="flex items-center justify-center gap-1.5 pt-0.5">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => {
                          triggerHaptic('light');
                          setCourierStars(star);
                        }}
                        aria-label={`تقييم المندوب ${star} نجوم`}
                        className="p-1 rounded-lg hover:bg-amber-100/70 transition-transform active:scale-90 cursor-pointer"
                      >
                        <Star
                          className={`w-7 h-7 transition-colors ${
                            star <= courierStars
                              ? 'text-amber-500 fill-amber-400'
                              : 'text-slate-300'
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Quick Feedback Tags */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold text-slate-500">أكثر ما أعجبك (اختياري):</div>
            <div className="flex flex-wrap gap-1.5">
              {availableTags.map((tag) => {
                const active = selectedTags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleTag(tag)}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#13202C] text-white border-[#13202C]'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-[#C86D24] hover:text-[#9A4E12]'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Optional Note */}
          <div>
            <textarea
              rows={2}
              maxLength={250}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="اكتب ملاحظة سريعة تساعدنا على تطوير الخدمة (اختياري)..."
              className="w-full text-xs px-3 py-2.5 bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#C86D24] resize-none"
            />
          </div>

          {errorMsg && (
            <div className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
              {errorMsg}
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="submit"
              disabled={saving}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-gradient-to-l from-[#C86D24] to-[#D97724] hover:from-[#AE5D1D] hover:to-[#C86D24] text-white text-xs sm:text-sm font-extrabold shadow-md shadow-amber-900/15 disabled:opacity-50 transition-all cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>
                {saving
                  ? 'جاري إرسال التقييم...'
                  : showBonusBanner
                    ? `إرسال التقييم وكسب +${LOYALTY_CONFIG.ratingBonusPoints} نقطة`
                    : 'إرسال التقييم الآن'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleDismissCurrent}
              disabled={saving}
              className="px-4 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors cursor-pointer"
            >
              لاحقاً
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
