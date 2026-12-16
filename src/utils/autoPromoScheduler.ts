import { CategoryId, Product, PromotionNotification } from '../types';
import { formatEGP } from './pricing';

export const AUTO_PROMO_INTERVAL_MS = 6 * 60 * 60 * 1000; // Every 6 hours
export const AUTO_PROMO_FIRST_DELAY_MS = 35 * 1000; // 35s after entering store on very first visit
const AUTO_PROMO_STORAGE_KEY = 'sanad_auto_promo_6h_v1';
const MAX_HISTORY_ITEMS = 6;

export interface AutoPromoState {
  enabled: boolean;
  lastSentAtMs: number;
  rotationIndex: number;
  history: PromotionNotification[];
}

export interface ServiceMarketingTemplate {
  id: string;
  targetServicePage: string;
  serviceNameAr: string;
  ctaLabel: string;
  discountLabel: string;
  title: string;
  message: string;
}

/**
 * Curated high-converting Arabic marketing notifications showcasing every active Sanad service.
 * Used across the 6-hour auto-notifier, top ticker, mobile push alerts, and admin quick templates.
 */
export const SERVICE_MARKETING_TEMPLATES: ServiceMarketingTemplate[] = [
  {
    id: 'srv_promo_delivery',
    targetServicePage: 'sanad_delivery',
    serviceNameAr: 'سند وصّلي (المشاوير والطلبات)',
    ctaLabel: 'اطلب مندوبك الآن',
    discountLabel: 'سند وصّلي 🛵',
    title: 'مشوارك أو طلبك في أي مكان؟ خلّي مندوب سند يوصّلهولك في دقايق!',
    message:
      'أوراق، مفاتيح، مشتريات خاصة أو أمانات — اطلب مندوب «سند وصّلي» المعتمد بأقل تسعيرة وبمتابعة مباشرة لحد باب بيتك أو شغلك.',
  },
  {
    id: 'srv_promo_apartments',
    targetServicePage: 'sanad_apartments',
    serviceNameAr: 'سند شقق (إيجار وتمليك)',
    ctaLabel: 'تصفح الشقق المتاحة',
    discountLabel: 'سند شقق 🏠',
    title: 'بتدور على شقة مفروشة أو سكنية بدون سماسرة ووجع دماغ؟',
    message:
      'اكتشف شقق «سند» الموثّقة بالصور والأسعار الشفافة، أو سجّل مواصفاتك في «مطلوب للإيجار» والملاك هيتواصلوا معاك مباشرة.',
  },
  {
    id: 'srv_promo_home_care',
    targetServicePage: 'sanad_home_care',
    serviceNameAr: 'سند علاج منزلي وتمريض',
    ctaLabel: 'احجز جلسة منزلية',
    discountLabel: 'علاج منزلي 🩺',
    title: 'رعاية طبية وتمريض منزلي محترف لحد باب بيتك بكل أمان وخصوصية!',
    message:
      'حقن، محاليل، غيار جروح، قياس ضغط وسكر ومتابعة كبار السن على يد ممرضين وممرضات معتمدين — احجز الآن بأسرع استجابة.',
  },
  {
    id: 'srv_promo_laundry',
    targetServicePage: 'sanad_laundry',
    serviceNameAr: 'سند دراي كلين وغسيل سجاد',
    ctaLabel: 'احجز استلام الآن',
    discountLabel: 'دراي كلين وسجاد ✨',
    title: 'سجادك وهدومك يرجعوا جداد من غير ما تتحرك من مكانك!',
    message:
      'مندوب سند يستلم السجاد والملابس والستائر من باب بيتك لأفضل المغاسل المعتمدة، ويعودوا لك مغسولين ومعطّرين بأعلى جودة.',
  },
  {
    id: 'srv_promo_cleaning',
    targetServicePage: 'sanad_cleaning',
    serviceNameAr: 'سند تنظيف الشقق والمكاتب',
    ctaLabel: 'احجز فريق التنظيف',
    discountLabel: 'سند تنظيف 🧽',
    title: 'خلّي شقتك أو مكتبك يلمع مع فرق تنظيف سند المحترفة!',
    message:
      'تنظيف شامل، تنظيف ما بعد التشطيب، وتعقيم احترافي بفرق مدربة ومواد آمنة وأسعار واضحة قبل البدء — احجز موعدك بضغطة زر.',
  },
  {
    id: 'srv_promo_craftsman',
    targetServicePage: 'sanad_craftsman',
    serviceNameAr: 'سند صنايعي (صيانة منزلية)',
    ctaLabel: 'اطلب صنايعي معتمد',
    discountLabel: 'سند صنايعي 🔧',
    title: 'عطل مفاجئ في السباكة أو الكهرباء أو التكييف؟ صنايعي سند في الطريق!',
    message:
      'سباك، كهربائي، نجار، فني تكييف وأجهزة منزلية — فنيين معتمدين بتسعيرة عادلة وضمان جودة من منصة سند بدون أي استغلال.',
  },
  {
    id: 'srv_promo_car',
    targetServicePage: 'sanad_car',
    serviceNameAr: 'سند كار (سفريات ومشاوير)',
    ctaLabel: 'احجز رحلتك الآن',
    discountLabel: 'سند كار 🚘',
    title: 'سفريات ومشاوير بين المحافظات بسيارات حديثة وأسعار ثابتة!',
    message:
      'سافر براحتك مع كباتن سند المعتمدين لمشوارك أو المطار أو بين المحافظات — حجز فوري، أمان كامل، وبدون أي مفاجآت في السعر.',
  },
  {
    id: 'srv_promo_clinic',
    targetServicePage: 'sanad_clinic',
    serviceNameAr: 'سند كلينك (عيادات وتحاليل)',
    ctaLabel: 'احجز كشفك بخصم',
    discountLabel: 'سند كلينك 🏥',
    title: 'احجز كشفك الطبي والتحاليل والأشعة بخصومات حصرية لعملاء سند!',
    message:
      'نخبة من أفضل الأطباء والعيادات ومعامل التحاليل بانتظارك — احجز موعدك فوراً بدون انتظار طويل واستفد بمزايا التعاقد.',
  },
  {
    id: 'srv_promo_roadside',
    targetServicePage: 'sanad_roadside',
    serviceNameAr: 'سند إنقاذ طرق وونش',
    ctaLabel: 'اطلب إنقاذ سريع',
    discountLabel: 'إنقاذ طرق 24/7 🚨',
    title: 'عربيتك وقفت فجأة على الطريق؟ ونش وإنقاذ سند معاك في أي وقت!',
    message:
      'سحب سيارات، شحن بطارية، تغيير إطارات وإسعاف فوري على الطريق على مدار الساعة — احتفظ بخدمة سند لإنقاذ الطرق دايماً معاك.',
  },
  {
    id: 'srv_promo_qr_pay',
    targetServicePage: 'qr_credit_pay',
    serviceNameAr: 'الدفع بالـ QR من رصيد سند',
    ctaLabel: 'ادفع بالـ QR الآن',
    discountLabel: 'اشترِ بالـ QR 💳',
    title: 'اشترِ من المحلات المتعاقدة بالمسح السريع وادفع عند المرتب أو بالتقسيط!',
    message:
      'مع خدمة الدفع بالـ QR من رصيد سند، امسح الكود عند الكاشير وخلّص مشترياتك في ثوانٍ بدون كاش وبأريح نظام سداد للموظفين.',
  },
  {
    id: 'srv_promo_moving',
    targetServicePage: 'sanad_moving',
    serviceNameAr: 'سند نقل عفش وأثاث',
    ctaLabel: 'احجز نقل عفش',
    discountLabel: 'نقل عفش آمن 🚚',
    title: 'بتنقل شقتك الجديدة؟ انقل عفشك بالتغليف والفك والتركيب بدون خدش واحد!',
    message:
      'سيارات مجهزة، عمالة مدربة، وونش رفع أثاث محترف مع متابعة كاملة من سند عشان تنقل بيتك بأمان وراحة بال.',
  },
  {
    id: 'srv_promo_occasions',
    targetServicePage: 'sanad_occasions',
    serviceNameAr: 'سند مناسبات وأفراح',
    ctaLabel: 'جهّز مناسبتك الآن',
    discountLabel: 'سند مناسبات 🎉',
    title: 'عندك فرح، خطوبة أو مناسبة قريبة؟ خلّي سند يجهّزلك يومك بأعلى شياكة!',
    message:
      'ديكورات، تصوير، تجهيز قاعات، بوفيه وهدايا — كل تفاصيل مناسبتك في مكان واحد بأسعار تنافسية وتسهيلات مريحة في السداد.',
  },
  {
    id: 'srv_promo_water',
    targetServicePage: 'sanad_water',
    serviceNameAr: 'سند فنطاس ومياه نقية',
    ctaLabel: 'اطلب فنطاس مياه',
    discountLabel: 'توريد مياه 💧',
    title: 'محتاج فنطاس مياه نقية سريع لموقعك أو خزان بيتك؟',
    message:
      'اطلب الآن سيارة وفنطاس مياه عبر «سند مياه» بأقرب سائق لموقعك وبأسرع توصيل وتسعيرة واضحة ومضمونة.',
  },
  {
    id: 'srv_promo_car_sales',
    targetServicePage: 'sanad_car_sales',
    serviceNameAr: 'سند بيع وشراء السيارات',
    ctaLabel: 'تصفح معرض السيارات',
    discountLabel: 'معرض سيارات 🚗',
    title: 'عايز تشتري أو تبيع عربيتك بأمان ومعاينة موثّقة؟',
    message:
      'استعرض سيارات «سند» المفحوصة أو اعرض سيارتك للبيع بوساطة احترافية وشفافية كاملة بدون تعقيد.',
  },
  {
    id: 'srv_promo_hub',
    targetServicePage: 'services_hub',
    serviceNameAr: 'مركز خدمات سند الشامل',
    ctaLabel: 'اكتشف كل الخدمات',
    discountLabel: 'كل خدماتك في تطبيق واحد 🌟',
    title: 'سند مش بس متجر.. سند فيه أكتر من 15 خدمة يومية بتسهل حياتك!',
    message:
      'من توصيل المشاوير والشقق والعلاج المنزلي لحد الدراي كلين والتنظيف والصنايعية والسفريات — افتح مركز خدمات سند واكتشف كل اللي محتاجه.',
  },
];

export const SERVICE_MARKETING_BY_PAGE: Record<string, ServiceMarketingTemplate> =
  SERVICE_MARKETING_TEMPLATES.reduce<Record<string, ServiceMarketingTemplate>>((acc, item) => {
    acc[item.targetServicePage] = item;
    return acc;
  }, {});

export function getServiceMarketingMeta(
  servicePage?: string | null
): ServiceMarketingTemplate | null {
  if (!servicePage) return null;
  return SERVICE_MARKETING_BY_PAGE[servicePage] ?? null;
}

/**
 * Flagship service marketing notifications shown in the top ticker and notification center
 * alongside store product offers.
 */
export const DEFAULT_SERVICE_PROMOTIONS: PromotionNotification[] = [
  SERVICE_MARKETING_TEMPLATES[0], // سند وصّلي
  SERVICE_MARKETING_TEMPLATES[1], // سند شقق
  SERVICE_MARKETING_TEMPLATES[2], // سند علاج منزلي
  SERVICE_MARKETING_TEMPLATES[3], // سند دراي كلين
  SERVICE_MARKETING_TEMPLATES[5], // سند صنايعي
  SERVICE_MARKETING_TEMPLATES[9], // الدفع بالـ QR
].map((tpl) => ({
  id: tpl.id,
  title: tpl.title,
  message: tpl.message,
  discountLabel: tpl.discountLabel,
  category: 'all' as const,
  productId: '',
  targetServicePage: tpl.targetServicePage,
  active: true,
  createdBy: 'system_service',
}));

/**
 * Compact pool of service marketing alerts for the PWA Service Worker background 6-hour rotation.
 */
export function buildBackgroundServicePromoPool() {
  return SERVICE_MARKETING_TEMPLATES.slice(0, 8).map((tpl) => ({
    id: `bg-${tpl.id}`,
    discountLabel: tpl.discountLabel,
    title: tpl.title,
    message: tpl.message,
    category: 'all',
    productId: '',
    targetServicePage: tpl.targetServicePage,
  }));
}

interface EncouragingOfferTemplate {
  discountLabel: string;
  title: string;
  message: string;
  category: CategoryId | 'all';
}

const ENCOURAGING_TEMPLATES: EncouragingOfferTemplate[] = [
  {
    discountLabel: 'عرض كل 6 ساعات 🔥',
    title: 'وفّر في مصروف الشهر مع عروض الطهي وأساسيات المطبخ!',
    message:
      'جهّز احتياجات بيتك دلوقتي بأفضل الأسعار في متجر سند، واختار الدفع عند الاستلام أو عند المرتب أو بالتقسيط على 3 شهور بدون أي رسوم خفية.',
    category: 'cooking',
  },
  {
    discountLabel: 'دلع نفسك 🍽️',
    title: 'وجبتك ومشروبك المفضل يوصلك لحد باب الشغل أو البيت!',
    message:
      'اطلب الآن من المطاعم والكافيهات المشاركة على سند واستمتع بتوصيل سريع وخيارات سداد مريحة تناسب ميزانيتك.',
    category: 'restaurants_cafes',
  },
  {
    discountLabel: 'فرصة توفير ✨',
    title: 'عروض مميزة على التوابل والصلصات والأجبان الطازجة!',
    message:
      'أكمل احتياجات مطبخك من أجود أنواع الصلصات والتوابل والمنتجات الغذائية — جودة مضمونة وسعر أوفر لموظفي الشركات.',
    category: 'sauces',
  },
  {
    discountLabel: 'عناية متكاملة 💛',
    title: 'اهتم بنفسك وبأسرتك بأعلى جودة وأقل تكلفة!',
    message:
      'تشكيلة منتجات العناية الشخصية والصيدلية ومستلزمات الأطفال متوفرة الآن بتوصيل مباشر وسداد ميسّر طبقاً لأحكام الشريعة.',
    category: 'personal_care',
  },
  {
    discountLabel: 'عروض التنظيف 🧼',
    title: 'مستلزمات البيت والمنظفات بأسعار الجملة للموظفين!',
    message:
      'جدّد مخزون بيتك من المساحيق والمنظفات والمناديل بضغطة زر — وخلّي الباقي على مناديب سند.',
    category: 'cleaners',
  },
  {
    discountLabel: 'هدايا وعطور 🎁',
    title: 'فرّح اللي بتحبهم بعطور أصلية وهدايا راقية!',
    message:
      'اكتشف قسم التجميل والعطور والهدايا والمناسبات الآن، واطلب بكل راحة مع إمكانية السداد عند المرتب أو على 3 شهور.',
    category: 'cosmetics',
  },
  {
    discountLabel: 'توفير ذكي 💡',
    title: 'تصفح أقوى عروض وخصومات سند المتجددة اليوم!',
    message:
      'منتجات جديدة وعروض حصرية بتنزل يومياً لموظفي الشركات المتعاقدة — افتح المتجر الآن واغتنم أفضل الأسعار قبل نفاد الكمية.',
    category: 'all',
  },
  {
    discountLabel: 'للأطفال والأسرة 🧸',
    title: 'مستلزمات البيبي كير ولعب الأطفال بأفضل سعر!',
    message:
      'كل ما يحتاجه طفلك من حفاضات ومستلزمات آمنة وألعاب تعليمية متاح الآن بتوصيل سريع حتى باب منزلك.',
    category: 'baby_care',
  },
];

export function loadAutoPromoState(): AutoPromoState {
  if (typeof window === 'undefined') {
    return { enabled: true, lastSentAtMs: 0, rotationIndex: 0, history: [] };
  }
  try {
    const raw = window.localStorage.getItem(AUTO_PROMO_STORAGE_KEY);
    if (!raw) {
      return { enabled: true, lastSentAtMs: 0, rotationIndex: 0, history: [] };
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') {
      return { enabled: true, lastSentAtMs: 0, rotationIndex: 0, history: [] };
    }
    const obj = parsed as Record<string, unknown>;
    const enabled = typeof obj.enabled === 'boolean' ? obj.enabled : true;
    const lastSentAtMs = typeof obj.lastSentAtMs === 'number' ? obj.lastSentAtMs : 0;
    const rotationIndex = typeof obj.rotationIndex === 'number' ? obj.rotationIndex : 0;
    const history = Array.isArray(obj.history)
      ? (obj.history as PromotionNotification[])
          .filter(
            (item) =>
              item &&
              typeof item.id === 'string' &&
              typeof item.title === 'string' &&
              typeof item.message === 'string'
          )
          .slice(0, MAX_HISTORY_ITEMS)
      : [];
    return { enabled, lastSentAtMs, rotationIndex, history };
  } catch {
    return { enabled: true, lastSentAtMs: 0, rotationIndex: 0, history: [] };
  }
}

export function saveAutoPromoState(state: AutoPromoState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      AUTO_PROMO_STORAGE_KEY,
      JSON.stringify({
        ...state,
        history: state.history.slice(0, MAX_HISTORY_ITEMS),
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function isAutoPromoDue(state: AutoPromoState, nowMs: number = Date.now()): boolean {
  if (!state.enabled) return false;
  if (state.lastSentAtMs <= 0) return false;
  return nowMs - state.lastSentAtMs >= AUTO_PROMO_INTERVAL_MS;
}

export function formatNextAutoPromoCountdown(
  state: AutoPromoState,
  nowMs: number = Date.now()
): string {
  if (!state.enabled) {
    return 'العروض وإشعارات الخدمات التلقائية متوقفة مؤقتاً — يمكنك إعادة تفعيلها في أي وقت';
  }
  if (state.lastSentAtMs <= 0) {
    return 'سيصلك أول إشعار تسويقي للعروض والخدمات خلال لحظات ثم كل 6 ساعات';
  }
  const elapsed = Math.max(0, nowMs - state.lastSentAtMs);
  if (elapsed >= AUTO_PROMO_INTERVAL_MS) {
    return 'جاري تجهيز الإشعار الترويجي القادم الآن...';
  }
  const remainingMs = AUTO_PROMO_INTERVAL_MS - elapsed;
  const totalMinutes = Math.max(1, Math.ceil(remainingMs / (60 * 1000)));
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;

  if (hours === 0) {
    return `الإشعار الترويجي القادم تلقائياً خلال ${mins} ${mins <= 10 ? 'دقائق' : 'دقيقة'}`;
  }
  if (mins === 0) {
    return `الإشعار الترويجي القادم تلقائياً خلال ${hours} ${hours === 1 ? 'ساعة' : hours <= 10 ? 'ساعات' : 'ساعة'}`;
  }
  return `الإشعار الترويجي القادم تلقائياً خلال ${hours} س و ${mins} د`;
}

/**
 * Generates an engaging, motivating promotional notification by alternating seamlessly
 * between Sanad's services (in a professional marketing voice), live discounted/best-seller
 * products in the catalog, active owner offers, and curated store-wide offers.
 */
export function buildNextEncouragingPromo(
  products: Product[],
  ownerPromotions: PromotionNotification[],
  rotationIndex: number,
  nowMs: number = Date.now()
): PromotionNotification {
  const id = `auto-6h-${nowMs}-${rotationIndex}`;

  const offerProducts = products.filter(
    (p) => p.active && (p.isOnOffer || (p.compareAtBasePrice && p.compareAtBasePrice > p.basePrice))
  );
  const bestSellers = products.filter((p) => p.active && p.isBestSeller);
  const spotlightPool = offerProducts.length > 0 ? offerProducts : bestSellers;

  // Odd cycles (1, 3, 5, 7, ...): Showcase one of Sanad's active services in a professional marketing style!
  if (rotationIndex % 2 === 1) {
    const serviceTpl =
      SERVICE_MARKETING_TEMPLATES[
        Math.floor(rotationIndex / 2) % SERVICE_MARKETING_TEMPLATES.length
      ];
    return {
      id,
      discountLabel: serviceTpl.discountLabel,
      title: serviceTpl.title,
      message: serviceTpl.message,
      category: 'all',
      productId: '',
      targetServicePage: serviceTpl.targetServicePage,
      active: true,
      createdBy: 'sanad_auto_6h',
    };
  }

  // Every 6th cycle (index % 6 === 4): Highlight an active owner-authored promotion if present
  const activeOwnerPromos = ownerPromotions.filter(
    (p) => p.active && !p.id.startsWith('auto-6h-') && p.createdBy !== 'system_service'
  );
  if (rotationIndex % 6 === 4 && activeOwnerPromos.length > 0) {
    const picked = activeOwnerPromos[Math.floor(rotationIndex / 6) % activeOwnerPromos.length];
    return {
      id,
      discountLabel: picked.discountLabel || 'عرض سند الحصري ✨',
      title: `تذكير بعرض مميز: ${picked.title}`,
      message: `${picked.message} — لا تفوّت الفرصة وتصفح العرض الآن!`,
      category: picked.category || 'all',
      productId: picked.productId || '',
      targetServicePage: picked.targetServicePage || '',
      active: true,
      createdBy: 'sanad_auto_6h',
    };
  }

  // Even cycles (0, 2, 6, 8, ...): Spotlight a real live discounted/best-selling product if available
  if (spotlightPool.length > 0 && rotationIndex % 4 === 0) {
    const product = spotlightPool[Math.floor(rotationIndex / 4) % spotlightPool.length];
    const hasDiscount =
      typeof product.compareAtBasePrice === 'number' &&
      product.compareAtBasePrice > product.basePrice;
    const discountPct = hasDiscount
      ? Math.round(
          ((product.compareAtBasePrice! - product.basePrice) / product.compareAtBasePrice!) * 100
        )
      : 0;

    return {
      id,
      discountLabel:
        discountPct >= 5
          ? `خصم ${discountPct}% الآن 🔥`
          : product.isOnOffer
            ? 'عرض ساخن الآن 🔥'
            : 'الأكثر طلباً ⭐',
      title: `لا تفوّت عرض «${product.name}»!`,
      message: hasDiscount
        ? `الآن بسعر ${formatEGP(product.basePrice)} بدلاً من ${formatEGP(product.compareAtBasePrice!)} — اطلبه فوراً قبل نفاد الكمية واستفد من السداد عند المرتب أو على 3 شهور!`
        : `متوفر الآن بسعر ${formatEGP(product.basePrice)} — من أكثر منتجات سند طلباً بين موظفي الشركات! اطلبه الآن مع توصيل سريع حتى باب منزلك.`,
      category: product.category || 'all',
      productId: product.id,
      active: true,
      createdBy: 'sanad_auto_6h',
    };
  }

  // Alternate remaining even cycles with curated store-wide product category offers
  const template =
    ENCOURAGING_TEMPLATES[Math.floor(rotationIndex / 2) % ENCOURAGING_TEMPLATES.length];
  return {
    id,
    discountLabel: template.discountLabel,
    title: template.title,
    message: template.message,
    category: template.category,
    productId: '',
    active: true,
    createdBy: 'sanad_auto_6h',
  };
}
