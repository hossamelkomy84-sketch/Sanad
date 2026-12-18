import type {
  ApartmentBooking,
  CarIntercityRequest,
  CleaningRequest,
  CraftsmanRequest,
  ErrandDelivery,
  HomeCareRequest,
  LaundryRequest,
  Order,
  RoadsideRequest,
  WaterTankerRequest,
} from '../types';
import { isRestaurantOrder } from './deliverySla';

export type ServiceStepIconKey =
  | 'receipt'
  | 'chef'
  | 'store'
  | 'bike'
  | 'truck'
  | 'droplets'
  | 'car'
  | 'wrench'
  | 'heart'
  | 'sparkles'
  | 'shirt'
  | 'home'
  | 'map_pin'
  | 'check';

export type ServiceProgressAccent = 'amber' | 'sky' | 'emerald' | 'indigo' | 'teal';

export interface ServiceProgressStep {
  id: string;
  shortLabel: string;
  activeTitle: string;
  icon: ServiceStepIconKey;
  emoji: string;
}

export interface ResolvedServiceJourney {
  serviceNameAr: string;
  referenceCode: string;
  accent: ServiceProgressAccent;
  steps: ServiceProgressStep[];
  currentIndex: number;
  isCompleted: boolean;
  isCancelled: boolean;
  currentTitle: string;
  currentSubtitle?: string;
  progressLineAr: string;
}

/**
 * Formats a crisp, scannable RTL step-map string for native mobile OS / PWA notifications.
 * Example: "✓ تم الطلب ◀ ✓ ملء من الغراب ◀ 🚛 في الطريق إليك ◀ ○ تم التوصيل"
 */
export function buildMobileNotificationProgressLine(
  steps: ServiceProgressStep[],
  currentIndex: number,
  isCompleted: boolean,
  isCancelled: boolean
): string {
  if (isCancelled) {
    return '✕ تم إلغاء الطلب';
  }
  const safeIndex = Math.max(0, Math.min(currentIndex, steps.length - 1));
  return steps
    .map((step, idx) => {
      if (isCompleted || idx < safeIndex) {
        return `✓ ${step.shortLabel}`;
      }
      if (idx === safeIndex) {
        return `${step.emoji} ${step.shortLabel}`;
      }
      return `○ ${step.shortLabel}`;
    })
    .join(' ◀ ');
}

function finalizeJourney(
  base: Omit<ResolvedServiceJourney, 'progressLineAr' | 'currentTitle'> & {
    currentTitleOverride?: string;
  }
): ResolvedServiceJourney {
  const safeIndex = Math.max(0, Math.min(base.currentIndex, base.steps.length - 1));
  const currentStep = base.steps[safeIndex];
  const currentTitle = base.isCancelled
    ? 'تم إلغاء الطلب'
    : base.currentTitleOverride || currentStep?.activeTitle || '';

  return {
    serviceNameAr: base.serviceNameAr,
    referenceCode: base.referenceCode,
    accent: base.accent,
    steps: base.steps,
    currentIndex: safeIndex,
    isCompleted: base.isCompleted,
    isCancelled: base.isCancelled,
    currentTitle,
    currentSubtitle: base.currentSubtitle,
    progressLineAr: buildMobileNotificationProgressLine(
      base.steps,
      safeIndex,
      base.isCompleted,
      base.isCancelled
    ),
  };
}

// ---------------------------------------------------------------------------
// 1. Orders (Restaurants & Store)
// ---------------------------------------------------------------------------
const RESTAURANT_ORDER_STEPS: ServiceProgressStep[] = [
  {
    id: 'received',
    shortLabel: 'استلام',
    activeTitle: 'تم استلام طلبك وإرساله للمطعم',
    icon: 'receipt',
    emoji: '🧾',
  },
  {
    id: 'preparing',
    shortLabel: 'تحضير الطعام',
    activeTitle: 'جاري تحضير الطعام في المطعم الآن',
    icon: 'chef',
    emoji: '🔥',
  },
  {
    id: 'ready',
    shortLabel: 'جاهز بالمطعم',
    activeTitle: 'انتهى تحضير الأوردر وجاري إرسال المندوب',
    icon: 'store',
    emoji: '🍽️',
  },
  {
    id: 'picked_up',
    shortLabel: 'مع المندوب',
    activeTitle: 'استلم المندوب طلبك من المطعم',
    icon: 'bike',
    emoji: '🛵',
  },
  {
    id: 'on_the_way',
    shortLabel: 'في الطريق',
    activeTitle: 'المندوب في الطريق إليك الآن',
    icon: 'truck',
    emoji: '📍',
  },
  {
    id: 'delivered',
    shortLabel: 'تم التسليم',
    activeTitle: 'تم تسليم طلبك بنجاح — بالهنا والشفا!',
    icon: 'check',
    emoji: '✅',
  },
];

const STORE_ORDER_STEPS: ServiceProgressStep[] = [
  {
    id: 'received',
    shortLabel: 'استلام',
    activeTitle: 'تم استلام طلبك بنجاح',
    icon: 'receipt',
    emoji: '🧾',
  },
  {
    id: 'confirmed',
    shortLabel: 'تأكيد وتجهيز',
    activeTitle: 'تم تأكيد طلبك وجاري تجهيزه',
    icon: 'store',
    emoji: '📦',
  },
  {
    id: 'courier',
    shortLabel: 'تعيين الدليفري',
    activeTitle: 'تم تسليم الطلب لمندوب التوصيل',
    icon: 'bike',
    emoji: '🛵',
  },
  {
    id: 'on_the_way',
    shortLabel: 'في الطريق',
    activeTitle: 'طلبك في الطريق إليك الآن',
    icon: 'truck',
    emoji: '📍',
  },
  {
    id: 'delivered',
    shortLabel: 'تم التسليم',
    activeTitle: 'تم توصيل طلبك بنجاح!',
    icon: 'check',
    emoji: '✅',
  },
];

export function resolveOrderJourney(
  order: Pick<Order, 'orderNumber' | 'status'> &
    Partial<
      Pick<
        Order,
        | 'deliveryStage'
        | 'restaurantPrepStatus'
        | 'restaurantPrepMinutes'
        | 'restaurantPrepReadyAtMs'
        | 'assignedCourierId'
        | 'assignedCourierName'
        | 'items'
      >
    >
): ResolvedServiceJourney {
  const isCancelled = order.status === 'cancelled';
  const isCompleted = order.status === 'delivered' || order.deliveryStage === 'delivered';
  const restaurant = Array.isArray(order.items) ? isRestaurantOrder(order as Order) : false;

  if (restaurant) {
    let idx = 0;
    const nowMs = Date.now();
    const prepExpired =
      order.restaurantPrepStatus === 'preparing' &&
      typeof order.restaurantPrepReadyAtMs === 'number' &&
      order.restaurantPrepReadyAtMs > 0 &&
      nowMs >= order.restaurantPrepReadyAtMs;

    if (isCompleted) {
      idx = 5;
    } else if (
      order.status === 'out_for_delivery' ||
      order.deliveryStage === 'on_the_way_to_customer'
    ) {
      idx = 4;
    } else if (order.deliveryStage === 'courier_picked_up') {
      idx = 3;
    } else if (
      order.deliveryStage === 'courier_dispatched_to_restaurant' ||
      order.deliveryStage === 'ready_at_restaurant' ||
      order.restaurantPrepStatus === 'ready_for_pickup' ||
      prepExpired ||
      Boolean(order.assignedCourierId) ||
      order.status === 'confirmed'
    ) {
      idx = 2;
    } else if (
      order.deliveryStage === 'preparing_food' ||
      order.restaurantPrepStatus === 'preparing' ||
      order.status === 'preparing'
    ) {
      idx = 1;
    }

    const prepHint =
      idx === 1 && order.restaurantPrepMinutes
        ? `مدة التحضير المتوقعة: ${order.restaurantPrepMinutes} دقيقة`
        : order.assignedCourierName && idx >= 2 && idx < 5
          ? `المندوب: ${order.assignedCourierName}`
          : undefined;

    return finalizeJourney({
      serviceNameAr: 'سند مطاعم وتوصيل',
      referenceCode: order.orderNumber,
      accent: 'amber',
      steps: RESTAURANT_ORDER_STEPS,
      currentIndex: idx,
      isCompleted,
      isCancelled,
      currentSubtitle: prepHint,
    });
  }

  let idx = 0;
  if (isCompleted) {
    idx = 4;
  } else if (
    order.status === 'out_for_delivery' ||
    order.deliveryStage === 'on_the_way_to_customer'
  ) {
    idx = 3;
  } else if (
    order.status === 'preparing' ||
    order.deliveryStage === 'courier_picked_up' ||
    order.deliveryStage === 'courier_dispatched_to_restaurant' ||
    Boolean(order.assignedCourierId)
  ) {
    idx = 2;
  } else if (order.status === 'confirmed') {
    idx = 1;
  }

  return finalizeJourney({
    serviceNameAr: 'متجر سند',
    referenceCode: order.orderNumber,
    accent: 'amber',
    steps: STORE_ORDER_STEPS,
    currentIndex: idx,
    isCompleted,
    isCancelled,
    currentSubtitle:
      order.assignedCourierName && idx >= 2 && idx < 4
        ? `المندوب: ${order.assignedCourierName}`
        : undefined,
  });
}

// ---------------------------------------------------------------------------
// 2. Water Tanker (سند عربيات مياه)
// ---------------------------------------------------------------------------
const WATER_TANKER_STEPS: ServiceProgressStep[] = [
  {
    id: 'pending_supervisor',
    shortLabel: 'تم الطلب',
    activeTitle: 'تم استلام طلب عربية المياه ومراجعته الآن',
    icon: 'receipt',
    emoji: '🧾',
  },
  {
    id: 'dispatched_to_drivers',
    shortLabel: 'توجيه عربية',
    activeTitle: 'تم تسعير الطلب وجاري إرسال أقرب عربية مياه',
    icon: 'truck',
    emoji: '📡',
  },
  {
    id: 'driver_accepted',
    shortLabel: 'ملء الغراب',
    activeTitle: 'السائق يملأ المياه من الغراب الآن وسيبدأ التحرك',
    icon: 'droplets',
    emoji: '💧',
  },
  {
    id: 'on_the_way',
    shortLabel: 'في الطريق',
    activeTitle: 'عربية المياه في الطريق إليك الآن (تتبع GPS مباشر)',
    icon: 'map_pin',
    emoji: '🚛',
  },
  {
    id: 'completed',
    shortLabel: 'تم التوصيل',
    activeTitle: 'تم توصيل وتفريغ المياه بنجاح!',
    icon: 'check',
    emoji: '✅',
  },
];

export function resolveWaterTankerJourney(
  req: Pick<
    WaterTankerRequest,
    'requestNumber' | 'status' | 'capacityTons' | 'assignedDriverName' | 'finalPriceEgp'
  >
): ResolvedServiceJourney {
  const isCancelled = req.status === 'cancelled';
  const isCompleted = req.status === 'completed';
  const mapIdx: Record<string, number> = {
    pending_supervisor: 0,
    dispatched_to_drivers: 1,
    driver_accepted: 2,
    on_the_way: 3,
    completed: 4,
  };
  const idx = mapIdx[req.status] ?? 0;

  const parts: string[] = [`عربية ${req.capacityTons} طن`];
  if (req.assignedDriverName) parts.push(`السائق: ${req.assignedDriverName}`);
  if (req.finalPriceEgp > 0) parts.push(`${req.finalPriceEgp.toLocaleString('ar-EG')} ج.م`);

  return finalizeJourney({
    serviceNameAr: 'سند عربيات مياه',
    referenceCode: req.requestNumber,
    accent: 'sky',
    steps: WATER_TANKER_STEPS,
    currentIndex: idx,
    isCompleted,
    isCancelled,
    currentSubtitle: parts.join(' · '),
  });
}

// ---------------------------------------------------------------------------
// 3. Errand Delivery (سند وصلي طلب)
// ---------------------------------------------------------------------------
const ERRAND_STEPS: ServiceProgressStep[] = [
  {
    id: 'pending_review',
    shortLabel: 'تم الطلب',
    activeTitle: 'تم استلام طلب «وصلي طلب» ومراجعته',
    icon: 'receipt',
    emoji: '🧾',
  },
  {
    id: 'assigned_to_courier',
    shortLabel: 'تعيين مندوب',
    activeTitle: 'جاري تعيين مندوب توصيل لطلبك',
    icon: 'bike',
    emoji: '📡',
  },
  {
    id: 'courier_accepted',
    shortLabel: 'قبول المندوب',
    activeTitle: 'وافق المندوب وفي طريقه لاستلام طلبك',
    icon: 'bike',
    emoji: '🛵',
  },
  {
    id: 'in_transit',
    shortLabel: 'في الطريق',
    activeTitle: 'المندوب استلم الطلب وفي طريقه إليك الآن',
    icon: 'map_pin',
    emoji: '📍',
  },
  {
    id: 'delivered',
    shortLabel: 'تم التسليم',
    activeTitle: 'تم تسليم طلب «وصلي طلب» بنجاح!',
    icon: 'check',
    emoji: '✅',
  },
];

export function resolveErrandJourney(
  errand: Pick<
    ErrandDelivery,
    'errandNumber' | 'status' | 'assignedCourierName' | 'finalCustomerFee'
  >
): ResolvedServiceJourney {
  const isCancelled = errand.status === 'cancelled';
  const isCompleted = errand.status === 'delivered';
  const mapIdx: Record<string, number> = {
    pending_review: 0,
    assigned_to_courier: 1,
    courier_accepted: 2,
    in_transit: 3,
    delivered: 4,
  };
  const idx = mapIdx[errand.status] ?? 0;

  const parts: string[] = [];
  if (errand.assignedCourierName) parts.push(`المندوب: ${errand.assignedCourierName}`);
  if (errand.finalCustomerFee > 0) {
    parts.push(`التوصيل: ${errand.finalCustomerFee.toLocaleString('ar-EG')} ج.م`);
  }

  return finalizeJourney({
    serviceNameAr: 'سند وصلي طلب',
    referenceCode: errand.errandNumber,
    accent: 'emerald',
    steps: ERRAND_STEPS,
    currentIndex: idx,
    isCompleted,
    isCancelled,
    currentSubtitle: parts.join(' · ') || undefined,
  });
}

// ---------------------------------------------------------------------------
// 4. Sanad Car Inter-Governorate (سند كار محافظات)
// ---------------------------------------------------------------------------
const CAR_INTERCITY_STEPS: ServiceProgressStep[] = [
  {
    id: 'pending_quote',
    shortLabel: 'تم الطلب',
    activeTitle: 'تم استلام طلب رحلة المحافظات وجاري التسعير',
    icon: 'receipt',
    emoji: '🧾',
  },
  {
    id: 'quoted',
    shortLabel: 'التسعيرة',
    activeTitle: 'وصلت التسعيرة الفورية — بانتظار تأكيدك',
    icon: 'car',
    emoji: '🏷️',
  },
  {
    id: 'confirmed',
    shortLabel: 'تأكيد السائق',
    activeTitle: 'تم تأكيد الرحلة وتجهيز السيارة لك',
    icon: 'car',
    emoji: '🚗',
  },
  {
    id: 'in_progress',
    shortLabel: 'الرحلة جارية',
    activeTitle: 'السائق في الطريق / الرحلة جارية الآن',
    icon: 'map_pin',
    emoji: '🛣️',
  },
  {
    id: 'completed',
    shortLabel: 'تم الوصول',
    activeTitle: 'تمت رحلة المحافظات بنجاح — حمداً لله على السلامة!',
    icon: 'check',
    emoji: '✅',
  },
];

export function resolveCarIntercityJourney(
  req: Pick<
    CarIntercityRequest,
    'requestNumber' | 'status' | 'liveTripStage' | 'destinationGovernorate' | 'assignedDriverName'
  >
): ResolvedServiceJourney {
  const isCancelled = req.status === 'cancelled';
  const isCompleted = req.status === 'completed' || req.liveTripStage === 'arrived';

  let idx = 0;
  if (isCompleted) {
    idx = 4;
  } else if (
    req.status === 'confirmed' &&
    (req.liveTripStage === 'on_the_way' ||
      req.liveTripStage === 'driver_arrived' ||
      req.liveTripStage === 'in_progress')
  ) {
    idx = 3;
  } else if (req.status === 'confirmed') {
    idx = 2;
  } else if (req.status === 'quoted') {
    idx = 1;
  }

  let titleOverride: string | undefined;
  if (req.status === 'confirmed' && req.liveTripStage === 'on_the_way') {
    titleOverride = 'السائق في طريقه إليك الآن لبدء الرحلة';
  } else if (req.status === 'confirmed' && req.liveTripStage === 'driver_arrived') {
    titleOverride = 'وصل السائق إلى نقطة الالتقاء الآن';
  } else if (req.status === 'confirmed' && req.liveTripStage === 'in_progress') {
    titleOverride = `الرحلة جارية الآن إلى ${req.destinationGovernorate}`;
  }

  return finalizeJourney({
    serviceNameAr: 'سند كار محافظات',
    referenceCode: req.requestNumber || req.destinationGovernorate,
    accent: 'sky',
    steps: CAR_INTERCITY_STEPS,
    currentIndex: idx,
    isCompleted,
    isCancelled,
    currentTitleOverride: titleOverride,
    currentSubtitle: req.assignedDriverName
      ? `السائق: ${req.assignedDriverName} · إلى ${req.destinationGovernorate}`
      : `إلى ${req.destinationGovernorate}`,
  });
}

// ---------------------------------------------------------------------------
// 5. Roadside Assistance (سند إنقاذ طريق)
// ---------------------------------------------------------------------------
const ROADSIDE_STEPS: ServiceProgressStep[] = [
  {
    id: 'pending_dispatch',
    shortLabel: 'بلاغ العطل',
    activeTitle: 'تم استلام بلاغ الإنقاذ وجاري توجيه أقرب ونش',
    icon: 'receipt',
    emoji: '🆘',
  },
  {
    id: 'quoted',
    shortLabel: 'التسعيرة',
    activeTitle: 'وصلت التسعيرة الفورية لوحدة الإنقاذ',
    icon: 'truck',
    emoji: '🏷️',
  },
  {
    id: 'dispatched',
    shortLabel: 'في الطريق',
    activeTitle: 'وحدة الإنقاذ في الطريق إلى موقعك الآن',
    icon: 'map_pin',
    emoji: '🚨',
  },
  {
    id: 'working',
    shortLabel: 'جاري الإنقاذ',
    activeTitle: 'وصلت الوحدة وجاري تنفيذ الإنقاذ الآن',
    icon: 'wrench',
    emoji: '🔧',
  },
  {
    id: 'completed',
    shortLabel: 'تم الإنقاذ',
    activeTitle: 'تم إنقاذ سيارتك بنجاح!',
    icon: 'check',
    emoji: '✅',
  },
];

export function resolveRoadsideJourney(
  req: Pick<RoadsideRequest, 'requestNumber' | 'status' | 'corridorLabel' | 'assignedProviderName'>
): ResolvedServiceJourney {
  const isCancelled = req.status === 'cancelled';
  const isCompleted = req.status === 'completed';
  const mapIdx: Record<string, number> = {
    pending_dispatch: 0,
    quoted: 1,
    dispatched: 2,
    arrived: 3,
    working: 3,
    completed: 4,
  };
  const idx = mapIdx[req.status] ?? 0;

  return finalizeJourney({
    serviceNameAr: 'سند إنقاذ طريق',
    referenceCode: req.requestNumber,
    accent: 'amber',
    steps: ROADSIDE_STEPS,
    currentIndex: idx,
    isCompleted,
    isCancelled,
    currentTitleOverride:
      req.status === 'arrived' ? 'وصلت وحدة الإنقاذ إلى موقع سيارتك الآن!' : undefined,
    currentSubtitle: req.assignedProviderName
      ? `الوحدة: ${req.assignedProviderName}`
      : req.corridorLabel,
  });
}

// ---------------------------------------------------------------------------
// 6. Craftsman (سند صنايعي)
// ---------------------------------------------------------------------------
const CRAFTSMAN_STEPS: ServiceProgressStep[] = [
  {
    id: 'pending_review',
    shortLabel: 'تم الطلب',
    activeTitle: 'تم استلام طلب الصيانة وجاري المراجعة',
    icon: 'receipt',
    emoji: '🧾',
  },
  {
    id: 'quoted',
    shortLabel: 'التسعيرة',
    activeTitle: 'وصلت التسعيرة لطلب الصيانة',
    icon: 'wrench',
    emoji: '🏷️',
  },
  {
    id: 'assigned',
    shortLabel: 'تعيين فني',
    activeTitle: 'تم تعيين صنايعي معتمد لطلبك',
    icon: 'wrench',
    emoji: '👷',
  },
  {
    id: 'on_the_way',
    shortLabel: 'بالطريق / التنفيذ',
    activeTitle: 'الصنايعي في الطريق إليك أو بدأ العمل',
    icon: 'map_pin',
    emoji: '🔧',
  },
  {
    id: 'completed',
    shortLabel: 'تم الإنجاز',
    activeTitle: 'تم إنجاز أعمال الصيانة بنجاح!',
    icon: 'check',
    emoji: '✅',
  },
];

export function resolveCraftsmanJourney(
  req: Pick<CraftsmanRequest, 'requestNumber' | 'status' | 'assignedCraftsmanName'>
): ResolvedServiceJourney {
  const isCancelled = req.status === 'cancelled';
  const isCompleted = req.status === 'completed';
  const mapIdx: Record<string, number> = {
    pending_review: 0,
    quoted: 1,
    assigned: 2,
    on_the_way: 3,
    working: 3,
    completed: 4,
  };
  const idx = mapIdx[req.status] ?? 0;

  return finalizeJourney({
    serviceNameAr: 'سند صنايعي',
    referenceCode: req.requestNumber,
    accent: 'emerald',
    steps: CRAFTSMAN_STEPS,
    currentIndex: idx,
    isCompleted,
    isCancelled,
    currentTitleOverride:
      req.status === 'working'
        ? 'بدأ الصنايعي تنفيذ أعمال الصيانة الآن'
        : req.status === 'on_the_way'
          ? 'الصنايعي في الطريق إليك الآن!'
          : undefined,
    currentSubtitle: req.assignedCraftsmanName ? `الفني: ${req.assignedCraftsmanName}` : undefined,
  });
}

// ---------------------------------------------------------------------------
// 7. Home Care (سند العلاج المنزلي)
// ---------------------------------------------------------------------------
const HOME_CARE_STEPS: ServiceProgressStep[] = [
  {
    id: 'pending_review',
    shortLabel: 'تم الطلب',
    activeTitle: 'تم استلام طلب التمريض المنزلي',
    icon: 'receipt',
    emoji: '🧾',
  },
  {
    id: 'assigned',
    shortLabel: 'تعيين ممرض',
    activeTitle: 'تم تعيين ممرض معتمد لزيارتك',
    icon: 'heart',
    emoji: '🩺',
  },
  {
    id: 'on_the_way',
    shortLabel: 'في الطريق',
    activeTitle: 'الممرض في الطريق إلى منزلك الآن',
    icon: 'map_pin',
    emoji: '📍',
  },
  {
    id: 'arrived',
    shortLabel: 'بدء الزيارة',
    activeTitle: 'وصل الممرض وبدأت الرعاية المنزلية',
    icon: 'heart',
    emoji: '💙',
  },
  {
    id: 'completed',
    shortLabel: 'تمت الزيارة',
    activeTitle: 'تمت الزيارة التمريضية بنجاح — ألف سلامة!',
    icon: 'check',
    emoji: '✅',
  },
];

export function resolveHomeCareJourney(
  req: Pick<HomeCareRequest, 'requestNumber' | 'status' | 'assignedNurseName'>
): ResolvedServiceJourney {
  const isCancelled = req.status === 'cancelled';
  const isCompleted = req.status === 'completed';
  const mapIdx: Record<string, number> = {
    pending_review: 0,
    assigned: 1,
    on_the_way: 2,
    arrived: 3,
    completed: 4,
  };
  const idx = mapIdx[req.status] ?? 0;

  return finalizeJourney({
    serviceNameAr: 'سند العلاج المنزلي',
    referenceCode: req.requestNumber,
    accent: 'teal',
    steps: HOME_CARE_STEPS,
    currentIndex: idx,
    isCompleted,
    isCancelled,
    currentSubtitle: req.assignedNurseName ? `الممرض/ة: ${req.assignedNurseName}` : undefined,
  });
}

// ---------------------------------------------------------------------------
// 8. Cleaning (سند تنظيف منازل وشقق)
// ---------------------------------------------------------------------------
const CLEANING_STEPS: ServiceProgressStep[] = [
  {
    id: 'pending_review',
    shortLabel: 'تم الحجز',
    activeTitle: 'تم استلام حجز التنظيف وجاري التأكيد',
    icon: 'receipt',
    emoji: '🧾',
  },
  {
    id: 'confirmed',
    shortLabel: 'تأكيد الفريق',
    activeTitle: 'تم تأكيد الموعد وتجهيز فريق التنظيف',
    icon: 'sparkles',
    emoji: '✨',
  },
  {
    id: 'on_the_way',
    shortLabel: 'في الطريق',
    activeTitle: 'فريق التنظيف في الطريق إليك الآن',
    icon: 'map_pin',
    emoji: '📍',
  },
  {
    id: 'in_progress',
    shortLabel: 'جاري التنظيف',
    activeTitle: 'وصل الفريق وجاري تنفيذ التنظيف الآن',
    icon: 'sparkles',
    emoji: '🧼',
  },
  {
    id: 'completed',
    shortLabel: 'تم التوثيق',
    activeTitle: 'اكتمل التنظيف وتوثيق الجاهزية بالصور!',
    icon: 'check',
    emoji: '✅',
  },
];

export function resolveCleaningJourney(
  req: Pick<CleaningRequest, 'requestNumber' | 'status' | 'completionPhotoUrls'>
): ResolvedServiceJourney {
  const isCancelled = req.status === 'cancelled';
  const isCompleted = req.status === 'completed';
  const mapIdx: Record<string, number> = {
    pending_review: 0,
    confirmed: 1,
    on_the_way: 2,
    arrived: 3,
    in_progress: 3,
    completed: 4,
  };
  const idx = mapIdx[req.status] ?? 0;

  return finalizeJourney({
    serviceNameAr: 'سند تنظيف منازل',
    referenceCode: req.requestNumber,
    accent: 'sky',
    steps: CLEANING_STEPS,
    currentIndex: idx,
    isCompleted,
    isCancelled,
    currentSubtitle:
      (req.completionPhotoUrls?.length || 0) > 0 ? 'تم إرفاق صور توثيق الجاهزية' : undefined,
  });
}

// ---------------------------------------------------------------------------
// 9. Laundry & Carpets (سند دراي كلين وسجاد)
// ---------------------------------------------------------------------------
const LAUNDRY_STEPS: ServiceProgressStep[] = [
  {
    id: 'pending_review',
    shortLabel: 'تم الطلب',
    activeTitle: 'تم استلام طلب الدراي كلين والسجاد',
    icon: 'receipt',
    emoji: '🧾',
  },
  {
    id: 'pickup_dispatched',
    shortLabel: 'استلام المندوب',
    activeTitle: 'المندوب في طريقه لاستلام القطع منك',
    icon: 'bike',
    emoji: '🛵',
  },
  {
    id: 'washing',
    shortLabel: 'جاري الغسيل',
    activeTitle: 'جاري الغسيل والكي والتغليف الآن',
    icon: 'shirt',
    emoji: '🫧',
  },
  {
    id: 'ready_for_return',
    shortLabel: 'جاهز للإرجاع',
    activeTitle: 'انتهى الغسيل والتغليف وجاهز للتوصيل',
    icon: 'sparkles',
    emoji: '✨',
  },
  {
    id: 'return_dispatched',
    shortLabel: 'في الطريق',
    activeTitle: 'المندوب في طريقه لإرجاع طلبك إليك الآن',
    icon: 'map_pin',
    emoji: '📍',
  },
  {
    id: 'completed',
    shortLabel: 'تم التسليم',
    activeTitle: 'تم تسليم طلبك نظيفاً ومغلفاً بنجاح!',
    icon: 'check',
    emoji: '✅',
  },
];

export function resolveLaundryJourney(
  req: Pick<
    LaundryRequest,
    'requestNumber' | 'status' | 'pickupCourierName' | 'returnCourierName'
  >
): ResolvedServiceJourney {
  const isCancelled = req.status === 'cancelled';
  const isCompleted = req.status === 'completed';
  const mapIdx: Record<string, number> = {
    pending_review: 0,
    pickup_dispatched: 1,
    washing: 2,
    ready_for_return: 3,
    return_dispatched: 4,
    completed: 5,
  };
  const idx = mapIdx[req.status] ?? 0;

  const courierName =
    req.status === 'return_dispatched' ? req.returnCourierName : req.pickupCourierName;

  return finalizeJourney({
    serviceNameAr: 'سند دراي كلين وسجاد',
    referenceCode: req.requestNumber,
    accent: 'indigo',
    steps: LAUNDRY_STEPS,
    currentIndex: idx,
    isCompleted,
    isCancelled,
    currentSubtitle: courierName ? `المندوب: ${courierName}` : undefined,
  });
}

// ---------------------------------------------------------------------------
// 10. Apartments (سند شقق مطروح)
// ---------------------------------------------------------------------------
const APARTMENT_STEPS: ServiceProgressStep[] = [
  {
    id: 'pending',
    shortLabel: 'طلب الحجز',
    activeTitle: 'تم استلام طلب حجز الشقة',
    icon: 'receipt',
    emoji: '🧾',
  },
  {
    id: 'contacting_owner',
    shortLabel: 'تواصل المالك',
    activeTitle: 'جاري التواصل مع مالك الشقة لتأكيد الموعد',
    icon: 'home',
    emoji: '📞',
  },
  {
    id: 'confirmed',
    shortLabel: 'تأكيد الحجز',
    activeTitle: 'تم تأكيد حجز الشقة لك بنجاح!',
    icon: 'home',
    emoji: '🔑',
  },
  {
    id: 'completed',
    shortLabel: 'تم الاستلام',
    activeTitle: 'تم تسليم الشقة — إقامة سعيدة في مطروح!',
    icon: 'check',
    emoji: '✅',
  },
];

export function resolveApartmentJourney(
  booking: Pick<ApartmentBooking, 'bookingNumber' | 'apartmentTitle' | 'status' | 'supervisorNote'>
): ResolvedServiceJourney {
  const isCancelled = booking.status === 'cancelled';
  const isCompleted = booking.status === 'completed';
  const mapIdx: Record<string, number> = {
    pending: 0,
    contacting_owner: 1,
    confirmed: 2,
    completed: 3,
  };
  const idx = mapIdx[booking.status] ?? 0;

  return finalizeJourney({
    serviceNameAr: 'سند شقق مطروح',
    referenceCode: booking.bookingNumber,
    accent: 'emerald',
    steps: APARTMENT_STEPS,
    currentIndex: idx,
    isCompleted,
    isCancelled,
    currentSubtitle: booking.supervisorNote || booking.apartmentTitle,
  });
}
