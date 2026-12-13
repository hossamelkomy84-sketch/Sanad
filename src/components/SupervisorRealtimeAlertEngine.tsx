import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BellRing,
  Bike,
  Building2,
  Car,
  ChevronLeft,
  Coins,
  Droplets,
  HeartPulse,
  MessageSquare,
  Package,
  Pill,
  RotateCcw,
  ShieldCheck,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Stethoscope,
  Truck,
  Users,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import {
  collection,
  limit,
  onSnapshot,
  query,
  QueryConstraint,
  where,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  hasSupervisorScope,
  StandaloneSupervisorPage,
  Supervisor,
  SupervisorScope,
} from '../types';
import type { SupervisorTab } from './SupervisorDashboard';
import {
  bindSupervisorAudioUnlock,
  isSupervisorAlertSoundEnabled,
  playScopedSupervisorChime,
  setSupervisorAlertSoundEnabled,
  SUPERVISOR_SOUND_CHANGE_EVENT,
} from '../utils/supervisorAlertAudio';

export interface SupervisorAlertTarget {
  supervisorTab?: SupervisorTab;
  standalonePage?: StandaloneSupervisorPage;
}

interface SupervisorRealtimeAlertEngineProps {
  isSupervisor: boolean;
  isSiteOwner: boolean;
  supervisorProfile: Supervisor | null;
  onNavigateToService: (target: SupervisorAlertTarget) => void;
}

interface LiveSupervisorToast {
  toastId: string;
  serviceLabel: string;
  title: string;
  body: string;
  accentClass: string;
  iconKey: WatcherIconKey;
  target: SupervisorAlertTarget;
  priority: 'normal' | 'urgent';
  createdAtMs: number;
}

type WatcherIconKey =
  | 'orders'
  | 'pharmacy'
  | 'returns'
  | 'car'
  | 'delivery'
  | 'clinic'
  | 'roadside'
  | 'craftsman'
  | 'occasions'
  | 'moving'
  | 'water'
  | 'car_sales'
  | 'lost_found'
  | 'apartments'
  | 'home_care'
  | 'cleaning'
  | 'laundry'
  | 'users_hr'
  | 'support'
  | 'gameya'
  | 'mobile_accessories'
  | 'payments';

interface ScopedWatcherConfig {
  key: string;
  scope: SupervisorScope | 'any_service_payment';
  collectionName: string;
  constraints: QueryConstraint[];
  serviceLabel: string;
  accentClass: string;
  iconKey: WatcherIconKey;
  priority: 'normal' | 'urgent';
  target: SupervisorAlertTarget;
  /** Optional extra client-side filter for documents */
  filterDoc?: (data: Record<string, unknown>) => boolean;
  /** Formats title & body cleanly in Arabic from the newly added document */
  formatAlert: (data: Record<string, unknown>) => { title: string; body: string; serviceLabel?: string };
}

function asStr(val: unknown, fallback = ''): string {
  return typeof val === 'string' && val.trim() ? val.trim() : fallback;
}

const VEHICLE_AR: Record<string, string> = {
  sedan: 'ملاكي',
  suzuki: 'سوزوكي',
  microbus: 'ميكروباص',
};

const SERVICE_PAYMENT_TO_SCOPE: Record<string, SupervisorScope> = {
  sanad_car: 'sanad_car',
  sanad_delivery: 'sanad_delivery',
  sanad_roadside: 'sanad_roadside',
  sanad_craftsman: 'sanad_craftsman',
  sanad_occasions: 'sanad_occasions',
  sanad_moving: 'sanad_moving',
  sanad_water: 'sanad_water',
  sanad_apartments: 'sanad_apartments',
  sanad_home_care: 'sanad_home_care',
  sanad_cleaning: 'sanad_cleaning',
  sanad_laundry: 'sanad_laundry',
};

function renderWatcherIcon(iconKey: WatcherIconKey) {
  const cls = 'w-4.5 h-4.5 shrink-0';
  switch (iconKey) {
    case 'orders':
      return <ShoppingCart className={cls} />;
    case 'pharmacy':
      return <Pill className={cls} />;
    case 'returns':
      return <RotateCcw className={cls} />;
    case 'car':
    case 'car_sales':
      return <Car className={cls} />;
    case 'delivery':
      return <Bike className={cls} />;
    case 'clinic':
      return <Stethoscope className={cls} />;
    case 'roadside':
    case 'moving':
      return <Truck className={cls} />;
    case 'craftsman':
      return <Wrench className={cls} />;
    case 'occasions':
    case 'cleaning':
      return <Sparkles className={cls} />;
    case 'water':
      return <Droplets className={cls} />;
    case 'apartments':
      return <Building2 className={cls} />;
    case 'home_care':
      return <HeartPulse className={cls} />;
    case 'laundry':
    case 'lost_found':
      return <Package className={cls} />;
    case 'users_hr':
      return <Users className={cls} />;
    case 'support':
      return <MessageSquare className={cls} />;
    case 'gameya':
      return <Coins className={cls} />;
    case 'mobile_accessories':
      return <Smartphone className={cls} />;
    case 'payments':
      return <ShieldCheck className={cls} />;
    default:
      return <BellRing className={cls} />;
  }
}

export const SupervisorRealtimeAlertEngine: React.FC<SupervisorRealtimeAlertEngineProps> = ({
  isSupervisor,
  isSiteOwner,
  supervisorProfile,
  onNavigateToService,
}) => {
  const [toasts, setToasts] = useState<LiveSupervisorToast[]>([]);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => isSupervisorAlertSoundEnabled());
  const knownIdsByKeyRef = useRef<Map<string, Set<string>>>(new Map());
  const lastChimeMsRef = useRef<number>(0);

  useEffect(() => {
    bindSupervisorAudioUnlock();
    const sync = () => setSoundEnabled(isSupervisorAlertSoundEnabled());
    window.addEventListener(SUPERVISOR_SOUND_CHANGE_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(SUPERVISOR_SOUND_CHANGE_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  // Build ONLY the watchers authorized for this exact supervisor's scopes
  const activeWatchers = useMemo<ScopedWatcherConfig[]>(() => {
    if (!isSupervisor) return [];

    const has = (scope: SupervisorScope) =>
      hasSupervisorScope(isSiteOwner, supervisorProfile, scope);

    const list: ScopedWatcherConfig[] = [];

    if (has('store_ops')) {
      list.push(
        {
          key: 'store_orders',
          scope: 'store_ops',
          collectionName: 'orders',
          constraints: [where('status', '==', 'pending'), limit(15)],
          serviceLabel: 'طلبات المتجر',
          accentClass: 'bg-[#C86D24] text-white',
          iconKey: 'orders',
          priority: 'urgent',
          target: { supervisorTab: 'orders' },
          formatAlert: (d) => ({
            title: `طلب متجر جديد ${asStr(d.orderNumber) ? `(${asStr(d.orderNumber)})` : ''}`,
            body: `${asStr(d.customerName, 'عميل سند')} — ${asStr(d.detailedAddress, 'بانتظار المراجعة وتوجيه المندوب')}`,
          }),
        },
        {
          key: 'pharmacy_rx_new',
          scope: 'store_ops',
          collectionName: 'pharmacyPrescriptions',
          constraints: [where('status', '==', 'pending_review'), limit(15)],
          serviceLabel: 'روشتات صيدلية سند',
          accentClass: 'bg-[#0F766E] text-white',
          iconKey: 'pharmacy',
          priority: 'urgent',
          target: { supervisorTab: 'pharmacy_prescriptions' },
          formatAlert: (d) => ({
            title: `روشتة جديدة بانتظار التسعير (${asStr(d.requestNumber, 'RX')})`,
            body: `العميل: ${asStr(d.customerName, 'عميل')} — ${asStr(d.deliveryAddress, 'صيدلية سند')}`,
          }),
        },
        {
          key: 'pharmacy_rx_confirmed',
          scope: 'store_ops',
          collectionName: 'pharmacyPrescriptions',
          constraints: [where('status', '==', 'confirmed'), limit(15)],
          serviceLabel: 'روشتات صيدلية سند',
          accentClass: 'bg-emerald-600 text-white',
          iconKey: 'pharmacy',
          priority: 'normal',
          target: { supervisorTab: 'pharmacy_prescriptions' },
          formatAlert: (d) => ({
            title: `عميل أكّد سعر الروشتة (${asStr(d.requestNumber, 'RX')})`,
            body: `${asStr(d.customerName, 'عميل')} جاهز للتجهيز والتوصيل الآن`,
          }),
        },
        {
          key: 'store_returns',
          scope: 'store_ops',
          collectionName: 'returnRequests',
          constraints: [where('status', '==', 'pending'), limit(15)],
          serviceLabel: 'الاستبدال والاسترجاع',
          accentClass: 'bg-amber-600 text-white',
          iconKey: 'returns',
          priority: 'normal',
          target: { supervisorTab: 'returns' },
          formatAlert: (d) => ({
            title: `طلب استبدال / استرجاع جديد`,
            body: `${asStr(d.customerName, 'عميل')} — ${asStr(d.orderNumber, 'بانتظار الفحص')}`,
          }),
        }
      );
    }

    if (has('sanad_car')) {
      list.push(
        {
          key: 'sanad_car_intercity_beaches',
          scope: 'sanad_car',
          collectionName: 'carIntercityRequests',
          constraints: [where('status', '==', 'pending_quote'), limit(15)],
          serviceLabel: 'سند كار / شواطئ',
          accentClass: 'bg-sky-600 text-white',
          iconKey: 'car',
          priority: 'urgent',
          target: { supervisorTab: 'sanad_car' },
          formatAlert: (d) => {
            const isBeach = d.serviceKind === 'beaches';
            const veh = VEHICLE_AR[asStr(d.vehicleCategory)] || 'ملاكي';
            const dest = asStr(d.destinationGovernorate, 'وجهة جديدة');
            return {
              serviceLabel: isBeach ? 'سند شواطئ' : 'سند كار (محافظات)',
              title: isBeach
                ? `حجز جديد في سند شواطئ — ${dest}`
                : `طلب رحلة محافظات جديد — ${dest}`,
              body: `${asStr(d.customerName, 'عميل')} · ${veh} · ${asStr(d.travelDate)} ${asStr(d.travelTime)}`,
            };
          },
        },
        {
          key: 'sanad_car_rides',
          scope: 'sanad_car',
          collectionName: 'carRides',
          constraints: [where('status', '==', 'searching'), limit(15)],
          serviceLabel: 'سند كار (مشوار داخلي)',
          accentClass: 'bg-sky-700 text-white',
          iconKey: 'car',
          priority: 'urgent',
          target: { supervisorTab: 'sanad_car' },
          formatAlert: (d) => ({
            title: `طلب سيارة داخلي جديد في مطروح`,
            body: `${asStr(d.customerName, 'عميل')}: من ${asStr(d.pickupLocation, 'نقطة الانطلاق')} إلى ${asStr(d.dropoffLocation, 'الوجهة')}`,
          }),
        }
      );
    }

    if (has('sanad_delivery')) {
      list.push({
        key: 'sanad_errands',
        scope: 'sanad_delivery',
        collectionName: 'errandDeliveries',
        constraints: [where('status', '==', 'pending_review'), limit(15)],
        serviceLabel: 'سند وصلي طلب',
        accentClass: 'bg-orange-600 text-white',
        iconKey: 'delivery',
        priority: 'urgent',
        target: { supervisorTab: 'errands' },
        formatAlert: (d) => ({
          title: `مشوار دليفري جديد (${asStr(d.errandNumber, 'وصلي طلب')})`,
          body: `${asStr(d.customerName, 'عميل')} — ${asStr(d.pickupAddress, 'بانتظار التسعير وتوجيه المندوب')}`,
        }),
      });
    }

    if (has('sanad_clinic')) {
      list.push({
        key: 'sanad_clinic_bookings',
        scope: 'sanad_clinic',
        collectionName: 'clinicBookings',
        constraints: [where('status', '==', 'pending'), limit(15)],
        serviceLabel: 'سند عيادة',
        accentClass: 'bg-teal-600 text-white',
        iconKey: 'clinic',
        priority: 'normal',
        target: { supervisorTab: 'clinic' },
        formatAlert: (d) => ({
          title: `حجز كشف جديد في سند عيادة`,
          body: `المريض: ${asStr(d.patientName || d.customerName, 'عميل')} — د. ${asStr(d.doctorName, 'طبيب')}`,
        }),
      });
    }

    if (has('sanad_roadside')) {
      list.push({
        key: 'sanad_roadside_reqs',
        scope: 'sanad_roadside',
        collectionName: 'roadsideRequests',
        constraints: [where('status', '==', 'pending_dispatch'), limit(15)],
        serviceLabel: 'سند إنقاذ طريق',
        accentClass: 'bg-rose-600 text-white',
        iconKey: 'roadside',
        priority: 'urgent',
        target: { supervisorTab: 'sanad_roadside' },
        formatAlert: (d) => ({
          title: `بلاغ طوارئ إنقاذ طريق جديد!`,
          body: `${asStr(d.customerName, 'عميل')} — ${asStr(d.locationDescription || d.pickupLocation, 'موقع البلاغ')}`,
        }),
      });
    }

    if (has('sanad_craftsman')) {
      list.push({
        key: 'sanad_craftsman_reqs',
        scope: 'sanad_craftsman',
        collectionName: 'craftsmanRequests',
        constraints: [where('status', '==', 'pending_review'), limit(15)],
        serviceLabel: 'سند صنايعي',
        accentClass: 'bg-amber-700 text-white',
        iconKey: 'craftsman',
        priority: 'normal',
        target: { supervisorTab: 'sanad_craftsman' },
        formatAlert: (d) => ({
          title: `طلب صيانة جديد (سند صنايعي)`,
          body: `${asStr(d.customerName, 'عميل')} — ${asStr(d.tradeLabel || d.address, 'بانتظار الإسناد')}`,
        }),
      });
    }

    if (has('sanad_occasions')) {
      list.push({
        key: 'sanad_occasions_reqs',
        scope: 'sanad_occasions',
        collectionName: 'occasionRequests',
        constraints: [where('status', '==', 'pending_review'), limit(15)],
        serviceLabel: 'سند مناسبات',
        accentClass: 'bg-pink-600 text-white',
        iconKey: 'occasions',
        priority: 'normal',
        target: { standalonePage: 'sanad_occasions' },
        formatAlert: (d) => ({
          title: `طلب مناسبات وهدايا جديد (${asStr(d.requestNumber, 'مناسبات')})`,
          body: `${asStr(d.customerName, 'عميل')} — ${asStr(d.packageTitle || d.shopName, 'بانتظار المراجعة')}`,
        }),
      });
    }

    if (has('sanad_moving')) {
      list.push({
        key: 'sanad_moving_reqs',
        scope: 'sanad_moving',
        collectionName: 'movingRequests',
        constraints: [where('status', '==', 'pending_review'), limit(15)],
        serviceLabel: 'سند نقل أثاث',
        accentClass: 'bg-indigo-600 text-white',
        iconKey: 'moving',
        priority: 'normal',
        target: { standalonePage: 'sanad_moving' },
        formatAlert: (d) => ({
          title: `طلب نقل أثاث جديد (${asStr(d.requestNumber, 'نقل عفش')})`,
          body: `${asStr(d.customerName, 'عميل')} — ${asStr(d.fromAddress, 'بانتظار التسعير')}`,
        }),
      });
    }

    if (has('sanad_water')) {
      list.push({
        key: 'sanad_water_reqs',
        scope: 'sanad_water',
        collectionName: 'waterTankerRequests',
        constraints: [where('status', '==', 'pending_supervisor'), limit(15)],
        serviceLabel: 'سند مياه مطروح',
        accentClass: 'bg-cyan-600 text-white',
        iconKey: 'water',
        priority: 'urgent',
        target: { standalonePage: 'sanad_water' },
        formatAlert: (d) => ({
          title: `طلب فنطاس مياه جديد (${asStr(d.requestNumber, 'مياه')})`,
          body: `${asStr(d.customerName, 'عميل')} — ${asStr(d.deliveryAddress, 'بانتظار توجيه السائق')}`,
        }),
      });
    }

    if (has('sanad_car_sales')) {
      list.push({
        key: 'sanad_car_sales_inq',
        scope: 'sanad_car_sales',
        collectionName: 'carSaleInquiries',
        constraints: [where('status', '==', 'pending_supervisor'), limit(15)],
        serviceLabel: 'سند بيع سيارتك',
        accentClass: 'bg-slate-800 text-white',
        iconKey: 'car_sales',
        priority: 'normal',
        target: { standalonePage: 'sanad_car_sales' },
        formatAlert: (d) => ({
          title: `استفسار شراء سيارة جديد`,
          body: `${asStr(d.buyerName || d.customerName, 'عميل')} — ${asStr(d.listingTitle, 'طلب وساطة ومعاينة')}`,
        }),
      });
    }

    if (has('sanad_lost_found')) {
      list.push({
        key: 'sanad_lost_found_claims',
        scope: 'sanad_lost_found',
        collectionName: 'lostFoundClaims',
        constraints: [where('status', '==', 'pending'), limit(15)],
        serviceLabel: 'مفقودات مطروح',
        accentClass: 'bg-violet-600 text-white',
        iconKey: 'lost_found',
        priority: 'normal',
        target: { standalonePage: 'sanad_lost_found' },
        formatAlert: (d) => ({
          title: `بلاغ تطابق مفقودات جديد`,
          body: `${asStr(d.claimantName, 'عميل')} قدّم طلب استلام لبلاغ مفقودات`,
        }),
      });
    }

    if (has('sanad_apartments')) {
      list.push({
        key: 'sanad_apartments_bookings',
        scope: 'sanad_apartments',
        collectionName: 'apartmentBookings',
        constraints: [where('status', '==', 'pending'), limit(15)],
        serviceLabel: 'سند شقق مطروح',
        accentClass: 'bg-emerald-700 text-white',
        iconKey: 'apartments',
        priority: 'normal',
        target: { standalonePage: 'sanad_apartments' },
        formatAlert: (d) => ({
          title: `طلب حجز شقة جديد`,
          body: `${asStr(d.renterName, 'عميل')} — ${asStr(d.listingTitle, 'بانتظار التواصل مع المالك')}`,
        }),
      });
    }

    if (has('sanad_home_care')) {
      list.push({
        key: 'sanad_home_care_reqs',
        scope: 'sanad_home_care',
        collectionName: 'homeCareRequests',
        constraints: [where('status', '==', 'pending_review'), limit(15)],
        serviceLabel: 'سند العلاج المنزلي',
        accentClass: 'bg-teal-700 text-white',
        iconKey: 'home_care',
        priority: 'urgent',
        target: { standalonePage: 'sanad_home_care' },
        formatAlert: (d) => ({
          title: `طلب رعاية وتمريض منزلي جديد`,
          body: `${asStr(d.patientName || d.customerName, 'مريض')} — ${asStr(d.serviceTitle || d.address, 'بانتظار توجيه ممرض')}`,
        }),
      });
    }

    if (has('sanad_cleaning')) {
      list.push({
        key: 'sanad_cleaning_reqs',
        scope: 'sanad_cleaning',
        collectionName: 'cleaningRequests',
        constraints: [where('status', '==', 'pending_review'), limit(15)],
        serviceLabel: 'سند تنظيف منازل',
        accentClass: 'bg-sky-600 text-white',
        iconKey: 'cleaning',
        priority: 'normal',
        target: { standalonePage: 'sanad_cleaning' },
        formatAlert: (d) => ({
          title: `طلب تنظيف شقة / منزل جديد`,
          body: `${asStr(d.customerName, 'عميل')} — ${asStr(d.address, 'بانتظار جدولة الفريق')}`,
        }),
      });
    }

    if (has('sanad_laundry')) {
      list.push({
        key: 'sanad_laundry_reqs',
        scope: 'sanad_laundry',
        collectionName: 'laundryRequests',
        constraints: [where('status', '==', 'pending_review'), limit(15)],
        serviceLabel: 'سند دراي كلين وسجاد',
        accentClass: 'bg-blue-600 text-white',
        iconKey: 'laundry',
        priority: 'normal',
        target: { standalonePage: 'sanad_laundry' },
        formatAlert: (d) => ({
          title: `طلب دراي كلين / غسيل سجاد جديد`,
          body: `${asStr(d.customerName, 'عميل')} — ${asStr(d.address, 'بانتظار الاستلام')}`,
        }),
      });
    }

    if (has('users_hr')) {
      list.push(
        {
          key: 'users_verifications',
          scope: 'users_hr',
          collectionName: 'employeeVerifications',
          constraints: [where('status', '==', 'pending'), limit(15)],
          serviceLabel: 'توثيق الموظفين',
          accentClass: 'bg-[#13202C] text-white',
          iconKey: 'users_hr',
          priority: 'normal',
          target: { supervisorTab: 'verifications' },
          formatAlert: (d) => ({
            title: `طلب توثيق موظف جديد`,
            body: `${asStr(d.fullName, 'موظف')} — ${asStr(d.companyName, 'بانتظار المراجعة')}`,
          }),
        },
        {
          key: 'users_support_threads',
          scope: 'users_hr',
          collectionName: 'supportThreads',
          constraints: [where('unreadBySupervisor', '==', true), limit(15)],
          serviceLabel: 'رسائل العملاء',
          accentClass: 'bg-blue-700 text-white',
          iconKey: 'support',
          priority: 'normal',
          target: { supervisorTab: 'support' },
          formatAlert: (d) => ({
            title: `رسالة دعم جديدة من عميل`,
            body: `${asStr(d.customerName, 'عميل')}: ${asStr(d.lastMessageText, 'بانتظار الرد')}`,
          }),
        }
      );
    }

    if (has('gameya')) {
      list.push({
        key: 'sanad_gameya_subs',
        scope: 'gameya',
        collectionName: 'gameyaSubscriptions',
        constraints: [where('status', '==', 'pending'), limit(15)],
        serviceLabel: 'سند جمعية',
        accentClass: 'bg-amber-600 text-white',
        iconKey: 'gameya',
        priority: 'normal',
        target: { supervisorTab: 'gameya' },
        formatAlert: (d) => ({
          title: `طلب اشتراك جمعية جديد`,
          body: `${asStr(d.customerName, 'مشترك')} — ${asStr(d.planTitle, 'بانتظار الاعتماد')}`,
        }),
      });
    }

    if (has('mobile_accessories')) {
      list.push({
        key: 'mobile_acc_notifs',
        scope: 'mobile_accessories',
        collectionName: 'sanadNotifications',
        constraints: [
          where('recipientScope', '==', 'mobile_accessories'),
          where('read', '==', false),
          limit(15),
        ],
        serviceLabel: 'إكسسوارات المحمول',
        accentClass: 'bg-purple-700 text-white',
        iconKey: 'mobile_accessories',
        priority: 'urgent',
        target: { supervisorTab: 'mobile_accessories' },
        formatAlert: (d) => ({
          title: asStr(d.title, 'طلب جديد في إكسسوارات المحمول'),
          body: asStr(d.body, 'افتح قسم إكسسوارات المحمول للمتابعة'),
        }),
      });
    }

    // Scoped Service Payments watcher (only alerts for transfers in the supervisor's authorized services!)
    const hasAnyPaymentService = Object.values(SERVICE_PAYMENT_TO_SCOPE).some((sc) => has(sc));
    if (hasAnyPaymentService) {
      list.push({
        key: 'service_payments_pending',
        scope: 'any_service_payment',
        collectionName: 'servicePayments',
        constraints: [where('paymentStatus', '==', 'pending_review'), limit(15)],
        serviceLabel: 'تحويلات الخدمات',
        accentClass: 'bg-emerald-700 text-white',
        iconKey: 'payments',
        priority: 'normal',
        target: { supervisorTab: 'service_payments' },
        filterDoc: (d) => {
          const svcType = asStr(d.serviceType);
          const mappedScope = SERVICE_PAYMENT_TO_SCOPE[svcType];
          if (!mappedScope) return isSiteOwner;
          return has(mappedScope);
        },
        formatAlert: (d) => ({
          title: `إيصال تحويل جديد بانتظار المراجعة`,
          body: `${asStr(d.customerName, 'عميل')} — ${asStr(d.requestNumber, 'تحويل إنستا باي / محفظة')}`,
        }),
      });
    }

    return list;
  }, [isSupervisor, isSiteOwner, supervisorProfile]);

  useEffect(() => {
    if (!isSupervisor || activeWatchers.length === 0) {
      knownIdsByKeyRef.current.clear();
      setToasts([]);
      return;
    }

    const unsubs: Array<() => void> = [];

    for (const watcher of activeWatchers) {
      const q = query(collection(db, watcher.collectionName), ...watcher.constraints);
      const unsub = onSnapshot(
        q,
        (snap) => {
          const existingSet = knownIdsByKeyRef.current.get(watcher.key);
          const currentIds = new Set<string>();

          if (!existingSet) {
            // Silent baseline on initial mount — ZERO chime spam on reload
            for (const docSnap of snap.docs) {
              currentIds.add(docSnap.id);
            }
            knownIdsByKeyRef.current.set(watcher.key, currentIds);
            return;
          }

          const newlyAdded: Array<{ id: string; data: Record<string, unknown> }> = [];
          for (const docSnap of snap.docs) {
            currentIds.add(docSnap.id);
            if (!existingSet.has(docSnap.id)) {
              const rawData = docSnap.data() as Record<string, unknown>;
              if (!watcher.filterDoc || watcher.filterDoc(rawData)) {
                newlyAdded.push({ id: docSnap.id, data: rawData });
              }
            }
          }

          // Merge so previously seen IDs aren't re-alerted even if query window shifts
          for (const id of currentIds) {
            existingSet.add(id);
          }

          if (newlyAdded.length === 0) return;

          // Throttle chime to max once per 1.2s if several requests arrive simultaneously
          const nowMs = Date.now();
          if (nowMs - lastChimeMsRef.current > 1200) {
            lastChimeMsRef.current = nowMs;
            playScopedSupervisorChime(watcher.priority);
          }

          const newToasts: LiveSupervisorToast[] = newlyAdded.slice(0, 2).map((item) => {
            const formatted = watcher.formatAlert(item.data);
            return {
              toastId: `${watcher.key}_${item.id}_${nowMs}`,
              serviceLabel: formatted.serviceLabel || watcher.serviceLabel,
              title: formatted.title,
              body: formatted.body,
              accentClass: watcher.accentClass,
              iconKey: watcher.iconKey,
              target: watcher.target,
              priority: watcher.priority,
              createdAtMs: nowMs,
            };
          });

          setToasts((prev) => [...newToasts, ...prev].slice(0, 3));
        },
        (err) => {
          // Non-fatal: avoid disrupting supervisor UI if an optional collection rule differs
          console.warn(`SupervisorRealtimeAlertEngine[${watcher.key}] error:`, err);
        }
      );

      unsubs.push(unsub);
    }

    return () => {
      for (const unsub of unsubs) {
        try {
          unsub();
        } catch {
          // ignore
        }
      }
    };
  }, [isSupervisor, activeWatchers]);

  // Auto-dismiss alerts after 16 seconds so they never clutter the screen
  useEffect(() => {
    if (toasts.length === 0) return;
    const timer = window.setInterval(() => {
      const cutoff = Date.now() - 16000;
      setToasts((prev) => prev.filter((t) => t.createdAtMs > cutoff));
    }, 2000);
    return () => window.clearInterval(timer);
  }, [toasts.length]);

  if (!isSupervisor || toasts.length === 0) return null;

  return (
    <div
      dir="rtl"
      aria-live="polite"
      className="fixed top-16 left-3 right-3 sm:right-auto sm:left-4 sm:top-20 sm:w-[375px] z-[88] flex flex-col gap-2.5 pointer-events-none"
    >
      {toasts.map((toast) => (
        <div
          key={toast.toastId}
          className="pointer-events-auto rounded-2xl bg-white border border-slate-200/95 shadow-[0_16px_40px_-10px_rgba(19,32,44,0.28)] overflow-hidden"
        >
          <div className={`px-3.5 py-2 flex items-center justify-between gap-2 ${toast.accentClass}`}>
            <div className="flex items-center gap-2 min-w-0">
              {renderWatcherIcon(toast.iconKey)}
              <span className="text-xs font-extrabold truncate">
                تنبيه مشرف: {toast.serviceLabel}
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const next = !soundEnabled;
                  setSoundEnabled(next);
                  setSupervisorAlertSoundEnabled(next);
                }}
                title={soundEnabled ? 'كتم جرس التنبيهات' : 'تفعيل جرس التنبيهات'}
                className="p-1 rounded-lg bg-white/15 hover:bg-white/25 transition-colors cursor-pointer"
              >
                {soundEnabled ? (
                  <Volume2 className="w-3.5 h-3.5" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() =>
                  setToasts((prev) => prev.filter((t) => t.toastId !== toast.toastId))
                }
                aria-label="إغلاق التنبيه"
                className="p-1 rounded-lg bg-white/15 hover:bg-white/25 transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="p-3.5 space-y-2.5">
            <div>
              <h3 className="text-sm font-extrabold text-[#13202C] leading-snug">
                {toast.title}
              </h3>
              <p className="text-xs text-slate-600 mt-0.5 line-clamp-2 leading-relaxed">
                {toast.body}
              </p>
            </div>

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => {
                  setToasts((prev) => prev.filter((t) => t.toastId !== toast.toastId));
                  onNavigateToService(toast.target);
                }}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#13202C] hover:bg-[#1E3144] text-white text-xs font-extrabold transition-colors cursor-pointer"
              >
                <span>فتح القسم الآن</span>
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() =>
                  setToasts((prev) => prev.filter((t) => t.toastId !== toast.toastId))
                }
                className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors cursor-pointer"
              >
                لاحقاً
              </button>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
};
