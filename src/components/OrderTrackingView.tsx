import { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertCircle,
  BellRing,
  Bike,
  CheckCircle2,
  ChefHat,
  ClipboardCheck,
  Clock,
  CreditCard,
  ExternalLink,
  Eye,
  FileText,
  Image as ImageIcon,
  LocateFixed,
  Lock,
  MapPin,
  MessageSquare,
  Navigation,
  Package,
  PackageCheck,
  Phone,
  PlusCircle,
  RotateCcw,
  Search,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Store,
  Truck,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  Order,
  ORDER_STATUS_META,
  OrderStatus,
  PAYMENT_METHOD_LABELS,
  Product,
  TRANSFER_CHANNEL_LABELS,
  TransferChannel,
} from '../types';
import { syncMerchantOrdersStatus } from '../utils/merchantOrdersSync';
import { formatEGP } from '../utils/pricing';
import { compressImageFileToDataUrl } from '../utils/imageUpload';
import {
  getNotificationPermissionState,
  requestOrderTrackingNotificationPermission,
  showOrderStatusNotification,
} from '../utils/mobileNotifications';
import { InvoiceModal } from './InvoiceModal';
import { CourierRatingWidget } from './CourierRatingWidget';
import {
  checkPaymobWebhookOrderStatus,
  createPaymobCheckoutIntention,
} from '../utils/paymob';
import { sendSanadNotification } from '../utils/sanadNotifications';
import { TrackExtraServicesSection } from './TrackExtraServicesSection';
import { LiveVehicleEta, LiveVehicleTrackerMap } from './LiveVehicleTrackerMap';
import { OrderCourierChatPanel } from './OrderCourierChatPanel';
import {
  getOrderAmendRemainingSec,
  ORDER_ADD_ITEMS_WINDOW_MS,
  OrderAddItemsModal,
} from './OrderAddItemsModal';

interface OrderTrackingViewProps {
  userUid: string | null;
  isSupervisor: boolean;
  products: Product[];
  onReorderOrder: (order: Order) => void;
  onGoToAuth: () => void;
  onGoToStore: () => void;
  onGoToOrdersStatement: () => void;
  onOpenPharmacyPrescription?: () => void;
  onOpenSanadBeaches?: () => void;
  onNotificationPermissionChange?: (granted: boolean) => void;
}

interface TrackingMilestone {
  key: string;
  label: string;
  shortLabel: string;
  description: string;
  icon: typeof ClipboardCheck;
}

const SIX_STEP_MILESTONES: TrackingMilestone[] = [
  {
    key: 'preparing_food',
    label: 'تحضير الطعام بالمطعم',
    shortLabel: 'تحضير الطعام',
    description: 'وصل طلبك للمطعم أو المتجر بنجاح وجاري تحضيره وتجهيزه الآن.',
    icon: ChefHat,
  },
  {
    key: 'ready_at_restaurant',
    label: 'تم الانتهاء من الأوردر في المطعم',
    shortLabel: 'خلص في المطعم',
    description: 'انتهى تحضير وتغليف طلبك بالكامل في المطعم وجاهز لاستلام المندوب.',
    icon: Package,
  },
  {
    key: 'courier_dispatched_to_restaurant',
    label: 'جاري إرسال المندوب للمطعم',
    shortLabel: 'المندوب للمطعم',
    description: 'تم إسناد طلبك لمندوب الدليفري وهو متجه الآن للمطعم لاستلام الأوردر.',
    icon: Bike,
  },
  {
    key: 'courier_picked_up',
    label: 'المندوب استلم الأوردر',
    shortLabel: 'المندوب استلم',
    description: 'استلم مندوب الدليفري طلبك من المطعم بنجاح وراجع كافة الأصناف.',
    icon: Store,
  },
  {
    key: 'on_the_way_to_customer',
    label: 'جاري إرسال الأوردر إليك',
    shortLabel: 'في الطريق إليك',
    description:
      'المندوب في الطريق إليك الآن — تابع مكانه لحظياً على الخريطة والوقت المتبقي لوصوله.',
    icon: Truck,
  },
  {
    key: 'delivered',
    label: 'تم تسليم الأوردر',
    shortLabel: 'تم التسليم',
    description: 'تم تسليم الطلب بنجاح — بالهنا والشفا ونتمنى لك تجربة رائعة مع سند.',
    icon: PackageCheck,
  },
];

function resolveOrderSixStepIndex(order: Order, nowMs: number): number {
  if (order.status === 'delivered' || order.deliveryStage === 'delivered') return 5;
  if (order.status === 'out_for_delivery' || order.deliveryStage === 'on_the_way_to_customer') {
    return 4;
  }
  if (order.deliveryStage === 'courier_picked_up') return 3;
  if (order.deliveryStage === 'courier_dispatched_to_restaurant' || Boolean(order.assignedCourierId)) {
    return 2;
  }
  const prepExpired =
    order.restaurantPrepStatus === 'preparing' &&
    typeof order.restaurantPrepReadyAtMs === 'number' &&
    order.restaurantPrepReadyAtMs > 0 &&
    nowMs >= order.restaurantPrepReadyAtMs;
  if (
    order.deliveryStage === 'ready_at_restaurant' ||
    order.restaurantPrepStatus === 'ready_for_pickup' ||
    prepExpired ||
    order.status === 'confirmed'
  ) {
    return 1;
  }
  return 0;
}

function formatCountdownMmSs(remainingSec: number): string {
  const safe = Math.max(0, Math.floor(remainingSec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const ALL_STATUS_FILTERS: Array<{ id: OrderStatus | 'all'; label: string }> = [
  { id: 'all', label: 'جميع الطلبات' },
  { id: 'pending', label: 'تم استلام الأوردر للمطعم أو المحل' },
  { id: 'confirmed', label: 'تم تجهيز الأوردر والانتهاء' },
  { id: 'preparing', label: 'جاري إرسال الدليفري' },
  { id: 'out_for_delivery', label: 'تم استلام الدليفري للأوردر' },
  { id: 'delivered', label: 'تم توصيل الأوردر' },
  { id: 'cancelled', label: 'ملغي' },
];

const SUPERVISOR_STAGE_ORDER: OrderStatus[] = [
  'pending',
  'confirmed',
  'preparing',
  'out_for_delivery',
  'delivered',
  'cancelled',
];

function formatTimestampAr(ts: unknown): string {
  const date = (ts as { toDate?: () => Date } | null | undefined)?.toDate?.();
  if (!date) return 'الآن';
  return date.toLocaleString('ar-EG', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function OrderTrackingView({
  userUid,
  isSupervisor,
  products,
  onReorderOrder,
  onGoToAuth,
  onGoToStore,
  onGoToOrdersStatement,
  onOpenPharmacyPrescription,
  onOpenSanadBeaches,
  onNotificationPermissionChange,
}: OrderTrackingViewProps) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<OrderStatus | 'all'>('all');
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const updatingOrderRef = useRef<string | null>(null);
  const checkedPaymobOrdersRef = useRef<Set<string>>(new Set());
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [retryingPaymobOrderId, setRetryingPaymobOrderId] = useState<string | null>(null);
  const [paymobRetryNotice, setPaymobRetryNotice] = useState<{
    orderId: string;
    text: string;
    checkoutUrl?: string;
  } | null>(null);
  const [receiptPreviewOrder, setReceiptPreviewOrder] = useState<Order | null>(null);
  const [reuploadOrderId, setReuploadOrderId] = useState<string | null>(null);
  const [reuploadChannel, setReuploadChannel] = useState<TransferChannel>('instapay');
  const [reuploadSender, setReuploadSender] = useState('');
  const [reuploadImg, setReuploadImg] = useState('');
  const [reuploadBusy, setReuploadBusy] = useState(false);
  const [reuploadError, setReuploadError] = useState<string | null>(null);
  const [invoiceOrder, setInvoiceOrder] = useState<Order | null>(null);
  const [amendOrderId, setAmendOrderId] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [alertsGranted, setAlertsGranted] = useState<boolean>(
    () => getNotificationPermissionState() === 'granted'
  );
  const [alertsBusy, setAlertsBusy] = useState(false);
  const [alertsFeedback, setAlertsFeedback] = useState<string | null>(null);
  const [openChatOrderId, setOpenChatOrderId] = useState<string | null>(null);
  const [sharingCustomerLocOrderId, setSharingCustomerLocOrderId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [etaByOrderId, setEtaByOrderId] = useState<Record<string, LiveVehicleEta | null>>({});
  const [liveStepAlert, setLiveStepAlert] = useState<{
    orderNumber: string;
    stepIndex: number;
    label: string;
    description: string;
  } | null>(null);
  const prevStageByOrderRef = useRef<Record<string, number>>({});
  const initializedStagesRef = useRef(false);

  const amendOrder = useMemo(
    () => (amendOrderId ? orders.find((o) => o.id === amendOrderId) ?? null : null),
    [orders, amendOrderId]
  );

  const hasActivePrepCountdown = useMemo(
    () =>
      orders.some(
        (o) =>
          o.status !== 'cancelled' &&
          o.status !== 'delivered' &&
          o.restaurantPrepStatus === 'preparing' &&
          typeof o.restaurantPrepReadyAtMs === 'number' &&
          o.restaurantPrepReadyAtMs > 0
      ),
    [orders]
  );

  const hasActiveAmendCountdown = useMemo(
    () =>
      orders.some(
        (o) =>
          Boolean(userUid && o.customerId === userUid) &&
          (o.status === 'pending' || o.status === 'confirmed' || o.status === 'preparing') &&
          o.onlinePaymentStatus !== 'paid' &&
          getOrderAmendRemainingSec(o, nowMs) > 0
      ),
    [orders, userUid, nowMs]
  );

  useEffect(() => {
    if (!hasActivePrepCountdown && !hasActiveAmendCountdown) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasActivePrepCountdown, hasActiveAmendCountdown]);

  // Dynamic live stage-transition alert banner whenever an active order advances through the 6 stages
  useEffect(() => {
    if (loading || orders.length === 0) return;
    const prevMap = prevStageByOrderRef.current;
    if (!initializedStagesRef.current) {
      const init: Record<string, number> = {};
      for (const o of orders) {
        init[o.id] = resolveOrderSixStepIndex(o, nowMs);
      }
      prevStageByOrderRef.current = init;
      initializedStagesRef.current = true;
      return;
    }

    for (const o of orders) {
      if (o.status === 'cancelled') continue;
      const nextIdx = resolveOrderSixStepIndex(o, nowMs);
      const prevIdx = prevMap[o.id];
      if (typeof prevIdx === 'number' && nextIdx > prevIdx) {
        const milestone = SIX_STEP_MILESTONES[nextIdx];
        if (milestone) {
          setLiveStepAlert({
            orderNumber: o.orderNumber,
            stepIndex: nextIdx,
            label: milestone.label,
            description: milestone.description,
          });
          if (alertsGranted) {
            void showOrderStatusNotification({
              id: `${o.id}-stage-${nextIdx}`,
              orderNumber: o.orderNumber,
              status: o.status,
            });
          }
        }
      }
      prevMap[o.id] = nextIdx;
    }
  }, [orders, nowMs, loading, alertsGranted]);

  function handleShareCustomerLocation(order: Order) {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setErrorMsg('المتصفح لا يدعم تحديد الموقع الجغرافي (GPS).');
      return;
    }
    setSharingCustomerLocOrderId(order.id);
    setErrorMsg(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          await updateDoc(doc(db, 'orders', order.id), {
            customerLat: Number(pos.coords.latitude.toFixed(6)),
            customerLng: Number(pos.coords.longitude.toFixed(6)),
            updatedAt: serverTimestamp(),
          });
          setFeedbackMsg(
            `تم تحديد موقعك على خريطة التتبع للطلب ${order.orderNumber} ليظهر المسار والوقت المتبقي بدقة ✓`
          );
          window.setTimeout(() => setFeedbackMsg(null), 4000);
        } catch (err) {
          setErrorMsg('تعذر حفظ موقعك على الخريطة حالياً. حاول مرة أخرى.');
          handleFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
        } finally {
          setSharingCustomerLocOrderId(null);
        }
      },
      () => {
        setErrorMsg('يرجى السماح بصلاحية الموقع الجغرافي (GPS) لتحديد مكانك على الخريطة.');
        setSharingCustomerLocOrderId(null);
      },
      { enableHighAccuracy: true, timeout: 12000 }
    );
  }

  useEffect(() => {
    if (!userUid) {
      setOrders([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const q = isSupervisor
      ? query(collection(db, 'orders'), limit(120))
      : query(collection(db, 'orders'), where('customerId', '==', userUid), limit(60));

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: Order[] = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Order, 'id'>) }))
          .sort((a, b) => {
            const ta = (a.updatedAt as { toMillis?: () => number })?.toMillis?.() ??
              (a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
            const tb = (b.updatedAt as { toMillis?: () => number })?.toMillis?.() ??
              (b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
            return tb - ta;
          });
        setOrders(list);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        handleFirestoreError(err, OperationType.LIST, 'orders');
      }
    );

    return () => unsub();
  }, [userUid, isSupervisor]);

  // Auto-reconcile pending Visa orders against durable server-side Paymob webhook receipts
  useEffect(() => {
    if (!userUid || orders.length === 0) return;
    const candidates = orders.filter(
      (o) =>
        o.paymentMethod === 'visa' &&
        o.status !== 'cancelled' &&
        o.onlinePaymentStatus !== 'paid' &&
        !checkedPaymobOrdersRef.current.has(o.id)
    );
    if (candidates.length === 0) return;

    let cancelled = false;
    (async () => {
      for (const order of candidates.slice(0, 5)) {
        checkedPaymobOrdersRef.current.add(order.id);
        const res = await checkPaymobWebhookOrderStatus(order.id, 'orders', order.finalTotal);
        if (cancelled || !res.ok || !res.found || !res.paid || res.amountMismatch) continue;
        try {
          const patch: Record<string, unknown> = {
            onlinePaymentStatus: 'paid',
            paidAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (res.transactionId) patch.paymobTransactionId = res.transactionId.slice(0, 64);
          if (res.cardBrand) patch.cardBrand = res.cardBrand.slice(0, 32);
          if (res.cardLast4) patch.cardLast4 = res.cardLast4.slice(0, 8);
          await updateDoc(doc(db, 'orders', order.id), patch);
          if (!cancelled) {
            setFeedbackMsg(`تم تأكيد السداد الإلكتروني للطلب ${order.orderNumber} تلقائياً من Paymob ✓`);
          }
        } catch {
          // Non-fatal; supervisor can still reconcile via inquiry
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [userUid, orders]);

  const statusCounts = useMemo(() => {
    const counts: Record<OrderStatus, number> = {
      pending: 0,
      confirmed: 0,
      preparing: 0,
      out_for_delivery: 0,
      delivered: 0,
      cancelled: 0,
    };
    for (const order of orders) {
      if (order.status in counts) {
        counts[order.status] += 1;
      }
    }
    return counts;
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return orders.filter((order) => {
      if (statusFilter !== 'all' && order.status !== statusFilter) return false;
      if (!q) return true;
      return (
        order.orderNumber.toLowerCase().includes(q) ||
        order.customerName.toLowerCase().includes(q) ||
        order.companyName.toLowerCase().includes(q) ||
        order.phone.toLowerCase().includes(q) ||
        order.items.some((item) => item.name.toLowerCase().includes(q))
      );
    });
  }, [orders, searchTerm, statusFilter]);

  async function handleUpdateStatus(orderId: string, nextStatus: OrderStatus) {
    if (updatingOrderRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setErrorMsg('لا يوجد اتصال بالإنترنت حالياً — يرجى التحقق من الشبكة والمحاولة مرة أخرى.');
      return;
    }
    updatingOrderRef.current = orderId;
    setUpdatingOrderId(orderId);
    setFeedbackMsg(null);
    setErrorMsg(null);
    const path = `orders/${orderId}`;
    try {
      await updateDoc(doc(db, 'orders', orderId), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      const targetOrder = orders.find((o) => o.id === orderId);
      if (targetOrder) {
        void syncMerchantOrdersStatus(orderId, targetOrder.items, nextStatus);
      }
      setConfirmCancelId(null);
      setFeedbackMsg(
        `تم تحديث حالة الطلب إلى «${ORDER_STATUS_META[nextStatus]?.label ?? nextStatus}» بنجاح.`
      );
      window.setTimeout(() => setFeedbackMsg(null), 3500);
    } catch (err) {
      console.error(`Firestore UPDATE failed at ${path}:`, err);
      const code = (err as { code?: string } | null)?.code;
      if (!isSupervisor && nextStatus === 'cancelled' && code === 'permission-denied') {
        setErrorMsg('تعذر إلغاء الطلب — ربما تم تأكيده وبدأ تجهيزه بالفعل من قِبل فريق سند.');
      } else {
        setErrorMsg('تعذر تحديث حالة الطلب حالياً. يرجى المحاولة مرة أخرى.');
      }
    } finally {
      updatingOrderRef.current = null;
      setUpdatingOrderId(null);
    }
  }

  function handleClickReorder(order: Order) {
    const availableCount = order.items.filter((item) =>
      products.some((p) => p.id === item.productId && p.stock > 0)
    ).length;

    if (availableCount === 0) {
      setFeedbackMsg('أصناف هذا الطلب غير متوفرة حالياً في المخزون.');
      window.setTimeout(() => setFeedbackMsg(null), 4000);
      return;
    }

    onReorderOrder(order);
  }

  async function handleEnableOrderMobileAlerts() {
    setAlertsBusy(true);
    setAlertsFeedback(null);
    try {
      const res = await requestOrderTrackingNotificationPermission();
      setAlertsGranted(res.granted);
      setAlertsFeedback(res.statusText);
      onNotificationPermissionChange?.(res.granted);
      if (res.granted) {
        const sample = orders[0] ?? {
          id: `sample-${Date.now()}`,
          orderNumber: 'SND-2027',
          status: 'out_for_delivery' as OrderStatus,
        };
        await showOrderStatusNotification(sample);
      }
    } finally {
      setAlertsBusy(false);
    }
  }

  async function handleTestOrderMobileAlert() {
    setAlertsBusy(true);
    setAlertsFeedback(null);
    try {
      let granted = getNotificationPermissionState() === 'granted';
      if (!granted) {
        const res = await requestOrderTrackingNotificationPermission();
        granted = res.granted;
        setAlertsGranted(res.granted);
        onNotificationPermissionChange?.(res.granted);
        if (!granted) {
          setAlertsFeedback(res.statusText);
          return;
        }
      }
      const sample = orders[0] ?? {
        id: `test-${Date.now()}`,
        orderNumber: 'SND-2027',
        status: 'out_for_delivery' as OrderStatus,
      };
      const sent = await showOrderStatusNotification({
        id: `${sample.id}-test-${Date.now()}`,
        orderNumber: sample.orderNumber,
        status: sample.status,
      });
      setAlertsFeedback(
        sent
          ? `تم إرسال إشعار تجريبي لحالة الطلب #${sample.orderNumber} (${ORDER_STATUS_META[sample.status].label}) إلى موبايلك بنجاح.`
          : 'تعذر إظهار إشعار الجهاز الآن — تأكد من السماح بالإشعارات في المتصفح.'
      );
    } finally {
      setAlertsBusy(false);
    }
  }

  if (!userUid) {
    return (
      <div className="max-w-lg mx-auto my-8 bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
        <div className="w-12 h-12 mx-auto rounded-full bg-slate-100 flex items-center justify-center text-[#13202C]">
          <Truck className="w-6 h-6" />
        </div>
        <h1 className="font-display text-xl font-bold text-[#13202C]">تتبع طلباتك في متجر سند</h1>
        <p className="text-sm text-slate-600 leading-relaxed">
          يرجى تسجيل الدخول لمتابعة حالة طلباتك لحظة بلحظة من قيد المراجعة حتى التوصيل.
        </p>
        <button
          type="button"
          onClick={onGoToAuth}
          className="px-6 py-2.5 bg-[#13202C] text-white text-sm font-semibold rounded-xl hover:bg-[#1E3142] transition-colors cursor-pointer"
        >
          تسجيل دخول العميل
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#C86D24] mb-1">
            <Truck className="w-4 h-4" />
            <span>متابعة حية ومباشرة لحالة الطلبات</span>
          </div>
          <h1 className="font-display text-2xl font-bold text-[#13202C]">
            {isSupervisor ? 'تتبع وإدارة حالات الطلبات' : 'تتبع الطلبات'}
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            تتبع ديناميكي حي لكل خطوة: تحضير الطعام ← تم الانتهاء في المطعم ← جاري إرسال المندوب للمطعم ←
            المندوب استلم الأوردر ← جاري إرساله إليك على الخريطة ← تم التسليم
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-end">
          <button
            type="button"
            onClick={onGoToOrdersStatement}
            className="px-3.5 py-2 text-xs font-semibold text-[#13202C] bg-white border border-slate-200 rounded-lg hover:border-[#C86D24] transition-colors cursor-pointer"
          >
            كشف الحساب والأقساط
          </button>
          <button
            type="button"
            onClick={onGoToStore}
            className="px-3.5 py-2 text-xs font-semibold text-white bg-[#13202C] rounded-lg hover:bg-[#C86D24] transition-colors cursor-pointer"
          >
            العودة للتسوق
          </button>
        </div>
      </div>

      {/* Light-Toned Mobile Order Status Notifications Activation Bar */}
      <section
        aria-label="تفعيل تنبيهات تغيّر حالة الطلب على الموبايل"
        className="bg-gradient-to-l from-amber-50/80 via-white to-sky-50/60 border border-amber-200/80 rounded-2xl p-4 sm:px-5 flex flex-col md:flex-row md:items-center justify-between gap-3.5"
      >
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
              alertsGranted
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-amber-100/80 text-[#C86D24] border-amber-200'
            }`}
          >
            <BellRing className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-sm font-bold text-[#13202C]">
                تنبيهات تغيّر حالة الطلب على الموبايل
              </h2>
              {alertsGranted && (
                <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                  مفعّلة الآن
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
              {alertsGranted
                ? 'سيصلك إشعار فوري على موبايلك وداخل أيقونة التنبيهات بمجرد انتقال طلبك لأي مرحلة جديدة (تم الاستلام، جاري التجهيز، جاري التوصيل، تم التوصيل).'
                : 'فعّل إشعارات الموبايل ليصلك تنبيه فوري فور تغيّر حالة تتبع طلبك لتعرف موعد تجهيزه ووصول المندوب لحظة بلحظة.'}
            </p>
            {alertsFeedback && (
              <p className="mt-1.5 text-[11px] font-semibold text-[#C86D24]">{alertsFeedback}</p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 self-start md:self-center">
          {!alertsGranted ? (
            <button
              type="button"
              disabled={alertsBusy}
              onClick={handleEnableOrderMobileAlerts}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#C86D24] hover:bg-[#AE5D1D] text-white text-xs font-bold rounded-xl transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>{alertsBusy ? 'جاري التفعيل...' : 'تفعيل تنبيهات حالة الطلب'}</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={alertsBusy}
              onClick={handleTestOrderMobileAlert}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-amber-50 border border-amber-200 text-[#13202C] text-xs font-bold rounded-xl transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <BellRing className="w-3.5 h-3.5 text-[#C86D24]" />
              <span>{alertsBusy ? 'جاري الإرسال...' : 'تجربة تنبيه حالة الطلب'}</span>
            </button>
          )}
        </div>
      </section>

      {/* Unified Live Tracking for Pharmacy Prescriptions & Sanad Beaches / Car Trips */}
      <TrackExtraServicesSection
        userUid={userUid}
        onOpenPharmacyPrescription={onOpenPharmacyPrescription}
        onOpenSanadBeaches={onOpenSanadBeaches}
      />

      {/* Live Status Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2.5">
        {SUPERVISOR_STAGE_ORDER.map((status) => {
          const meta = ORDER_STATUS_META[status];
          const active = statusFilter === status;
          return (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(active ? 'all' : status)}
              className={`p-3 rounded-xl border text-right transition-all cursor-pointer ${
                active
                  ? 'bg-[#13202C] text-white border-[#13202C] shadow-xs'
                  : 'bg-white border-slate-200 hover:border-[#C86D24]'
              }`}
            >
              <div
                className={`text-[11px] font-semibold truncate ${
                  active ? 'text-amber-300' : 'text-slate-500'
                }`}
              >
                {meta.label}
              </div>
              <div
                className={`mt-1 font-mono-nums text-xl font-extrabold ${
                  active ? 'text-white' : 'text-[#13202C]'
                }`}
              >
                {statusCounts[status]}
              </div>
            </button>
          );
        })}
      </div>

      {/* Search & Status Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={
              isSupervisor
                ? 'ابحث برقم الطلب، اسم العميل، الشركة، رقم الهاتف، أو اسم المنتج...'
                : 'ابحث برقم الطلب (مثال: SND-...) أو اسم المنتج...'
            }
            className="w-full text-sm pr-10 pl-3.5 py-2.5 bg-[#F8F9FA] border border-slate-200 rounded-lg focus:outline-none focus:border-[#C86D24] focus:bg-white"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {ALL_STATUS_FILTERS.map((f) => {
            const active = statusFilter === f.id;
            const count = f.id === 'all' ? orders.length : statusCounts[f.id];
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#C86D24] text-white border-[#C86D24]'
                    : 'bg-[#F8F9FA] text-slate-700 border-slate-200 hover:border-[#C86D24]'
                }`}
              >
                {f.label} <span className="font-mono-nums opacity-85">({count})</span>
              </button>
            );
          })}
        </div>
      </div>

      {errorMsg && (
        <div className="bg-rose-50 border border-rose-200 text-rose-900 rounded-xl px-4 py-3 text-xs font-semibold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-rose-700 hover:text-rose-950 font-bold text-[11px] shrink-0 cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      )}

      {liveStepAlert && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-2xl border-2 border-emerald-400 bg-gradient-to-l from-emerald-50 via-white to-amber-50/70 px-4 py-3.5 shadow-sm flex items-start justify-between gap-3"
        >
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
              <BellRing className="w-5 h-5 animate-bounce" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-extrabold text-emerald-800 bg-emerald-100 border border-emerald-200 px-2 py-0.5 rounded-md">
                  إشعار حي · خطوة {liveStepAlert.stepIndex + 1} من 6
                </span>
                <span className="font-mono-nums text-xs font-extrabold text-[#13202C]">
                  طلب #{liveStepAlert.orderNumber}
                </span>
              </div>
              <div className="text-sm font-extrabold text-[#13202C] mt-1">
                {liveStepAlert.label}
              </div>
              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                {liveStepAlert.description}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setLiveStepAlert(null)}
            aria-label="إغلاق الإشعار"
            className="p-1.5 rounded-lg text-slate-400 hover:text-[#13202C] hover:bg-slate-100 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {feedbackMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl px-4 py-3 text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{feedbackMsg}</span>
        </div>
      )}

      {/* Orders Tracking Cards */}
      {loading ? (
        <div className="space-y-4">
          {[1, 2].map((n) => (
            <div
              key={n}
              className="h-56 rounded-2xl bg-white border border-slate-200 animate-pulse"
            />
          ))}
        </div>
      ) : filteredOrders.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-4">
          <ShoppingBag className="w-8 h-8 mx-auto text-slate-400" />
          <h2 className="font-display text-lg font-bold text-[#13202C]">
            {orders.length === 0
              ? 'لا توجد طلبات لتتبعها حالياً'
              : 'لا توجد طلبات مطابقة لنتيجة البحث'}
          </h2>
          <p className="text-sm text-slate-500">
            {orders.length === 0
              ? 'بمجرد إتمام طلبك الأول من متجر سند سيظهر هنا فوراً مع تتبع مباشر لكل مرحلة.'
              : 'جرّب مسح البحث أو اختيار «جميع الطلبات».'}
          </p>
          {orders.length === 0 ? (
            <button
              type="button"
              onClick={onGoToStore}
              className="px-5 py-2.5 bg-[#C86D24] text-white text-sm font-semibold rounded-lg hover:bg-[#AE5D1D] transition-colors cursor-pointer"
            >
              ابدأ التسوق الآن
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setStatusFilter('all');
              }}
              className="px-5 py-2.5 bg-[#13202C] text-white text-xs font-semibold rounded-lg hover:bg-[#C86D24] transition-colors cursor-pointer"
            >
              عرض جميع الطلبات
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {filteredOrders.map((order) => {
            const meta = ORDER_STATUS_META[order.status] ?? {
              label: order.status || 'قيد المراجعة',
              bgClass: 'bg-slate-100 border-slate-200',
              textClass: 'text-slate-700',
              stepIndex: 0,
            };
            const paymentLabel =
              PAYMENT_METHOD_LABELS[order.paymentMethod]?.label ?? order.paymentMethod;
            const isCancelled = order.status === 'cancelled';
            const sixStepIndex = resolveOrderSixStepIndex(order, nowMs);
            const currentMilestone = SIX_STEP_MILESTONES[sixStepIndex] ?? SIX_STEP_MILESTONES[0];
            const prepRemSec =
              order.restaurantPrepStatus === 'preparing' &&
              typeof order.restaurantPrepReadyAtMs === 'number' &&
              order.restaurantPrepReadyAtMs > 0
                ? Math.max(0, Math.ceil((order.restaurantPrepReadyAtMs - nowMs) / 1000))
                : 0;
            const prepTotalSec = Math.max(60, (order.restaurantPrepMinutes || 15) * 60);
            const prepProgressPct =
              prepRemSec > 0
                ? Math.min(100, Math.max(4, Math.round(((prepTotalSec - prepRemSec) / prepTotalSec) * 100)))
                : 100;
            const showLiveCourierMap =
              !isCancelled &&
              order.status !== 'delivered' &&
              (order.status === 'out_for_delivery' || Boolean(order.assignedCourierId));
            const liveEta = etaByOrderId[order.id] ?? null;
            const isUpdating = updatingOrderId === order.id;
            const isCustomerOrderOwner = Boolean(userUid && order.customerId === userUid);
            const isAmendableStage =
              (order.status === 'pending' ||
                order.status === 'confirmed' ||
                order.status === 'preparing') &&
              order.onlinePaymentStatus !== 'paid';
            const amendRemSec =
              isCustomerOrderOwner && isAmendableStage
                ? getOrderAmendRemainingSec(order, nowMs)
                : 0;
            const amendTotalSec = Math.round(ORDER_ADD_ITEMS_WINDOW_MS / 1000);
            const amendProgressPct =
              amendRemSec > 0 ? Math.min(100, Math.round((amendRemSec / amendTotalSec) * 100)) : 0;

            return (
              <article
                key={order.id}
                className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs"
              >
                {/* Card Top Header */}
                <div className="px-5 py-4 bg-[#F8F9FA] border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-mono-nums text-sm font-extrabold text-[#13202C]">
                        طلب رقم {order.orderNumber}
                      </span>
                      <span
                        className={`text-xs font-bold px-2.5 py-0.5 rounded-md border ${meta.bgClass} ${meta.textClass}`}
                      >
                        {meta.label}
                      </span>
                      {order.paymentMethod === 'instapay_wallet' && (
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md border ${
                            order.transferVerificationStatus === 'verified'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : order.transferVerificationStatus === 'rejected'
                                ? 'bg-rose-50 text-rose-800 border-rose-200'
                                : 'bg-indigo-50 text-indigo-800 border-indigo-200'
                          }`}
                        >
                          {order.transferVerificationStatus === 'verified' ? (
                            <ShieldCheck className="w-3 h-3" />
                          ) : (
                            <Smartphone className="w-3 h-3" />
                          )}
                          <span>
                            {order.transferVerificationStatus === 'verified'
                              ? 'تم تأكيد التحويل ✓'
                              : order.transferVerificationStatus === 'rejected'
                                ? 'إيصال مرفوض — يرجى إعادة الرفع'
                                : 'بانتظار مراجعة إيصال التحويل'}
                          </span>
                        </span>
                      )}
                      {order.paymentMethod === 'visa' && (
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md border ${
                            order.onlinePaymentStatus === 'paid'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : order.onlinePaymentStatus === 'failed'
                                ? 'bg-rose-50 text-rose-800 border-rose-200'
                                : 'bg-sky-50 text-sky-800 border-sky-200'
                          }`}
                        >
                          {order.onlinePaymentStatus === 'paid' ? (
                            <ShieldCheck className="w-3 h-3" />
                          ) : (
                            <CreditCard className="w-3 h-3" />
                          )}
                          <span>
                            {order.onlinePaymentStatus === 'paid'
                              ? `مدفوع بالفيزا ✓${order.cardLast4 ? ` (•••• ${order.cardLast4})` : ''}`
                              : order.onlinePaymentStatus === 'failed'
                                ? 'فشل الدفع — أعد المحاولة'
                                : 'بانتظار الدفع الإلكتروني (Paymob)'}
                          </span>
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        <span>تاريخ الطلب: {formatTimestampAr(order.createdAt)}</span>
                      </span>
                      <span>·</span>
                      <span>آخر تحديث: {formatTimestampAr(order.updatedAt)}</span>
                      <span>·</span>
                      <span className="font-semibold text-slate-700">{paymentLabel}</span>
                      {order.paymobTransactionId && (
                        <>
                          <span>·</span>
                          <span className="font-mono-nums text-emerald-700 font-semibold">
                            مرجع Paymob: #{order.paymobTransactionId}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!isSupervisor &&
                      order.paymentMethod === 'visa' &&
                      !isCancelled &&
                      order.onlinePaymentStatus !== 'paid' && (
                        <button
                          type="button"
                          disabled={retryingPaymobOrderId === order.id}
                          onClick={async () => {
                            setRetryingPaymobOrderId(order.id);
                            setPaymobRetryNotice(null);
                            const res = await createPaymobCheckoutIntention({
                              orderId: order.id,
                              orderNumber: order.orderNumber,
                              amountEgp: order.finalTotal,
                              customerName: order.customerName,
                              email: order.email,
                              phone: order.phone,
                              address: order.detailedAddress,
                            });
                            setRetryingPaymobOrderId(null);
                            if (res.ok && res.checkoutUrl) {
                              if (res.intentionId) {
                                void updateDoc(doc(db, 'orders', order.id), {
                                  paymobIntentionId: res.intentionId.slice(0, 120),
                                  updatedAt: serverTimestamp(),
                                }).catch(() => {});
                              }
                              setPaymobRetryNotice({
                                orderId: order.id,
                                text: 'جاري تحويلك لبوابة Paymob الآمنة لإتمام الدفع...',
                                checkoutUrl: res.checkoutUrl,
                              });
                              window.location.assign(res.checkoutUrl);
                            } else {
                              setPaymobRetryNotice({
                                orderId: order.id,
                                text:
                                  res.messageAr ||
                                  'تعذر فتح بوابة الدفع الإلكتروني حالياً. يرجى المحاولة مرة أخرى.',
                              });
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
                        >
                          <CreditCard className="w-3.5 h-3.5" />
                          <span>
                            {retryingPaymobOrderId === order.id
                              ? 'جاري تجهيز Paymob...'
                              : 'إتمام الدفع عبر Paymob'}
                          </span>
                        </button>
                      )}
                    <button
                      type="button"
                      onClick={() => handleClickReorder(order)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#13202C] rounded-lg hover:bg-[#C86D24] transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>إعادة الطلب</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setInvoiceOrder(order)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#13202C] bg-white border border-slate-200 rounded-lg hover:border-[#C86D24] transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5 text-[#C86D24]" />
                      <span>الفاتورة</span>
                    </button>
                    {!isSupervisor && order.status === 'pending' && (
                      confirmCancelId === order.id ? (
                        <div className="inline-flex items-center gap-1.5 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1">
                          <span className="text-[11px] font-bold text-rose-900">تأكيد الإلغاء؟</span>
                          <button
                            type="button"
                            disabled={isUpdating}
                            onClick={() => void handleUpdateStatus(order.id, 'cancelled')}
                            className="px-2.5 py-1 text-[11px] font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-md disabled:opacity-50 cursor-pointer"
                          >
                            {isUpdating ? 'جاري...' : 'نعم'}
                          </button>
                          <button
                            type="button"
                            disabled={isUpdating}
                            onClick={() => setConfirmCancelId(null)}
                            className="px-1.5 py-1 text-[11px] font-semibold text-slate-600 hover:text-[#13202C] cursor-pointer"
                          >
                            تراجع
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isUpdating}
                          onClick={() => setConfirmCancelId(order.id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg hover:bg-rose-100 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>إلغاء الطلب</span>
                        </button>
                      )
                    )}
                  </div>
                </div>
                {paymobRetryNotice && paymobRetryNotice.orderId === order.id && (
                  <div className="px-5 py-2.5 bg-amber-50 border-b border-amber-200 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">{paymobRetryNotice.text}</span>
                    {paymobRetryNotice.checkoutUrl && (
                      <a
                        href={paymobRetryNotice.checkoutUrl}
                        target="_top"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#13202C] text-white text-[11px] font-bold rounded-md"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>فتح Paymob</span>
                      </a>
                    )}
                  </div>
                )}

                {order.paymentMethod === 'instapay_wallet' && (
                  <div className="px-5 py-3 bg-indigo-50/60 border-b border-indigo-200/80 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2.5 text-xs">
                      <div className="flex flex-wrap items-center gap-2 text-indigo-950">
                        <Smartphone className="w-4 h-4 text-indigo-700 shrink-0" />
                        <span className="font-bold">
                          {order.transferChannel
                            ? TRANSFER_CHANNEL_LABELS[order.transferChannel]
                            : 'إنستا باي / محفظة إلكترونية'}
                        </span>
                        {order.transferReference && (
                          <span className="font-mono-nums bg-white border border-indigo-200 px-2 py-0.5 rounded-md text-[11px]">
                            مرجع التحويل: <strong dir="ltr">{order.transferReference}</strong>
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {order.transferReceiptDataUrl && (
                          <button
                            type="button"
                            onClick={() => setReceiptPreviewOrder(order)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold bg-white border border-indigo-200 text-indigo-900 hover:bg-indigo-100 rounded-lg cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>عرض صورة الإيصال</span>
                          </button>
                        )}
                        {!isSupervisor &&
                          !isCancelled &&
                          order.transferVerificationStatus === 'rejected' && (
                            <button
                              type="button"
                              onClick={() => {
                                setReuploadOrderId(reuploadOrderId === order.id ? null : order.id);
                                setReuploadChannel(order.transferChannel || 'instapay');
                                setReuploadSender(order.transferSenderInfo || '');
                                setReuploadImg('');
                                setReuploadError(null);
                              }}
                              className="inline-flex items-center gap-1 px-3 py-1 text-[11px] font-bold bg-rose-600 hover:bg-rose-700 text-white rounded-lg cursor-pointer"
                            >
                              <Upload className="w-3.5 h-3.5" />
                              <span>إعادة رفع إيصال التحويل</span>
                            </button>
                          )}
                      </div>
                    </div>

                    {order.transferReviewNote && (
                      <div
                        className={`text-[11px] rounded-lg px-3 py-1.5 border font-semibold ${
                          order.transferVerificationStatus === 'rejected'
                            ? 'bg-rose-50 border-rose-200 text-rose-900'
                            : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        }`}
                      >
                        ملاحظة المشرف: {order.transferReviewNote}
                      </div>
                    )}

                    {reuploadOrderId === order.id && (
                      <div className="bg-white border border-indigo-200 rounded-xl p-3.5 space-y-2.5">
                        <div className="text-xs font-bold text-[#13202C]">
                          إرسال إيصال تحويل جديد للمراجعة
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {(
                            [
                              'instapay',
                              'vodafone_cash',
                              'orange_cash',
                              'etisalat_cash',
                              'we_pay',
                            ] as TransferChannel[]
                          ).map((ch) => (
                            <button
                              key={ch}
                              type="button"
                              onClick={() => setReuploadChannel(ch)}
                              className={`px-2 py-1 text-[11px] font-bold rounded-md border cursor-pointer ${
                                reuploadChannel === ch
                                  ? 'bg-[#13202C] text-white border-[#13202C]'
                                  : 'bg-slate-50 text-slate-700 border-slate-200'
                              }`}
                            >
                              {TRANSFER_CHANNEL_LABELS[ch]}
                            </button>
                          ))}
                        </div>
                        <div>
                          <input
                            type="text"
                            dir="ltr"
                            value={reuploadSender}
                            onChange={(e) => setReuploadSender(e.target.value)}
                            maxLength={80}
                            placeholder="الرقم / الحساب المحوّل منه (اختياري)"
                            className="w-full px-3 py-2 text-xs bg-[#F8F9FA] border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-600"
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 rounded-lg cursor-pointer">
                            <ImageIcon className="w-3.5 h-3.5" />
                            <span>{reuploadImg ? 'تغيير صورة الإيصال' : 'اختر صورة الإيصال الجديدة *'}</span>
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                if (!file) return;
                                setReuploadError(null);
                                try {
                                  const { dataUrl } = await compressImageFileToDataUrl(file, 95000);
                                  setReuploadImg(dataUrl);
                                } catch (err) {
                                  setReuploadError(
                                    err instanceof Error ? err.message : 'تعذر ضغط الصورة.'
                                  );
                                }
                              }}
                            />
                          </label>
                          {reuploadImg && (
                            <img
                              src={reuploadImg}
                              alt="معاينة الإيصال الجديد"
                              className="w-12 h-12 rounded-lg object-cover border border-emerald-300"
                            />
                          )}
                        </div>
                        {reuploadError && (
                          <p className="text-[11px] font-semibold text-rose-700">{reuploadError}</p>
                        )}
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setReuploadOrderId(null)}
                            className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-[#13202C] cursor-pointer"
                          >
                            إلغاء
                          </button>
                          <button
                            type="button"
                            disabled={reuploadBusy}
                            onClick={async () => {
                              if (!reuploadImg) {
                                setReuploadError('يرجى إرفاق صورة واضحة لإيصال التحويل.');
                                return;
                              }
                              setReuploadBusy(true);
                              setReuploadError(null);
                              try {
                                await updateDoc(doc(db, 'orders', order.id), {
                                  transferChannel: reuploadChannel,
                                  transferReference: '',
                                  transferSenderInfo: reuploadSender.trim().slice(0, 80),
                                  transferReceiptDataUrl: reuploadImg,
                                  transferVerificationStatus: 'pending_review',
                                  updatedAt: serverTimestamp(),
                                });
                                if (userUid) {
                                  void sendSanadNotification({
                                    recipientScope: 'all_supervisors',
                                    senderUid: userUid,
                                    category: 'system',
                                    title: `إعادة رفع إيصال تحويل للطلب #${order.orderNumber}`,
                                    body: `قام العميل ${order.customerName} بإعادة رفع صورة إيصال التحويل (${TRANSFER_CHANNEL_LABELS[reuploadChannel]}) بقيمة ${formatEGP(order.finalTotal)} بانتظار المراجعة.`,
                                    targetPage: 'supervisor',
                                    refId: order.id,
                                  });
                                }
                                setReuploadOrderId(null);
                                setFeedbackMsg(
                                  `تم إرسال إيصال التحويل الجديد للطلب ${order.orderNumber} للمشرف بنجاح ✓`
                                );
                              } catch (err) {
                                console.error('Receipt re-upload failed:', err);
                                setReuploadError('تعذر إرسال الإيصال الجديد حالياً. حاول مرة أخرى.');
                              } finally {
                                setReuploadBusy(false);
                              }
                            }}
                            className="px-4 py-1.5 text-xs font-bold text-white bg-indigo-700 hover:bg-indigo-800 rounded-lg cursor-pointer disabled:opacity-60"
                          >
                            {reuploadBusy ? 'جاري الإرسال...' : 'إرسال للمراجعة'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Live Visual Tracking Stepper */}
                <div className="p-5 sm:p-6 space-y-5">
                  {isCancelled ? (
                    <div className="rounded-xl bg-rose-50 border border-rose-200 p-4 flex items-start gap-3">
                      <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                        <XCircle className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="font-display text-sm font-bold text-rose-900">
                          تم إلغاء هذا الطلب
                        </div>
                        <p className="text-xs text-rose-800/90 mt-0.5 leading-relaxed">
                          لم يتم احتساب أي مبالغ على هذا الطلب. يمكنك إعادة طلبه في أي وقت بضغطة
                          واحدة.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {/* Dynamic Current Stage Notification Highlight Box */}
                      {currentMilestone && (
                        <div
                          className={`rounded-2xl border px-4 py-3.5 space-y-2.5 transition-colors ${
                            sixStepIndex === 5
                              ? 'bg-emerald-50/80 border-emerald-200'
                              : sixStepIndex >= 2
                                ? 'bg-gradient-to-l from-amber-50/90 via-white to-emerald-50/50 border-[#C86D24]/45'
                                : 'bg-gradient-to-l from-amber-50/70 to-white border-amber-200/90'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2.5">
                            <div className="flex items-center gap-3 min-w-0">
                              <div
                                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 shadow-xs ${
                                  sixStepIndex === 5
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-[#C86D24] text-white'
                                }`}
                              >
                                <currentMilestone.icon className="w-5 h-5" />
                              </div>
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[#13202C]">
                                    خطوة {sixStepIndex + 1} من 6
                                  </span>
                                  <span className="text-xs sm:text-sm font-extrabold text-[#13202C]">
                                    {currentMilestone.label}
                                  </span>
                                </div>
                                <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                                  {currentMilestone.description}
                                </p>
                              </div>
                            </div>

                            {sixStepIndex === 0 && prepRemSec > 0 && (
                              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#13202C] text-amber-300 text-xs font-extrabold shrink-0">
                                <Clock className="w-3.5 h-3.5" />
                                <span>متبقي للجاهزية:</span>
                                <span className="font-mono-nums text-sm text-white" dir="ltr">
                                  {formatCountdownMmSs(prepRemSec)}
                                </span>
                              </div>
                            )}
                          </div>

                          {sixStepIndex === 0 && prepRemSec > 0 && (
                            <div className="space-y-1">
                              <div className="h-2 w-full rounded-full bg-amber-100 overflow-hidden">
                                <div
                                  className="h-full bg-gradient-to-l from-[#C86D24] to-emerald-500 transition-all duration-1000"
                                  style={{ width: `${prepProgressPct}%` }}
                                />
                              </div>
                              <div className="flex items-center justify-between text-[11px] text-slate-500 font-semibold">
                                <span>المطعم حدد وقت التحضير ({order.restaurantPrepMinutes || 15} دقيقة)</span>
                                <span>سيتم إخطارك تلقائياً فور انتهاء التحضير وإرسال المندوب</span>
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* 5-Minute Post-Order Add-Only Window (Does NOT Delay Prep or Tracking) */}
                      {isCustomerOrderOwner && isAmendableStage && amendRemSec > 0 && (
                        <div className="rounded-2xl border-2 border-emerald-200 bg-gradient-to-l from-emerald-50/90 via-white to-amber-50/60 px-4 py-3.5 space-y-2.5 shadow-2xs">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-start gap-2.5 min-w-0">
                              <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                                <Clock className="w-4.5 h-4.5" />
                              </div>
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-xs sm:text-sm font-extrabold text-emerald-950">
                                    متاح زيادة أو إضافة أصناف للأوردر خلال 5 دقائق
                                  </span>
                                  <span
                                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-[#13202C] text-amber-300 font-mono-nums text-xs font-extrabold"
                                    dir="ltr"
                                  >
                                    {formatCountdownMmSs(amendRemSec)}
                                  </span>
                                </div>
                                <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                                  طلبك وصل للمطعم/المحل وبيتم تجهيزه في ميعاده بدون أي تأخير — يمكنك{' '}
                                  <strong className="text-emerald-900">زيادة الكميات أو إضافة أصناف جديدة فقط</strong>{' '}
                                  (دون إلغاء الأصناف الأصلية) وتظهر الإضافة تلقائياً للمطعم فوراً.
                                </p>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => setAmendOrderId(order.id)}
                              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-xs transition-colors shrink-0 cursor-pointer"
                            >
                              <PlusCircle className="w-4 h-4" />
                              <span>زيادة / إضافة أصناف للأوردر</span>
                            </button>
                          </div>

                          <div className="h-1.5 w-full rounded-full bg-emerald-100 overflow-hidden">
                            <div
                              className={`h-full transition-all duration-1000 ${
                                amendRemSec <= 60 ? 'bg-amber-500' : 'bg-emerald-500'
                              }`}
                              style={{ width: `${amendProgressPct}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {isCustomerOrderOwner && isAmendableStage && amendRemSec === 0 && (
                        <div className="rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2 flex items-center gap-2 text-[11px] text-slate-600">
                          <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>
                            انتهت مهلة الـ 5 دقائق لإضافة أصناف جديدة — الطلب مقفول على الأصناف
                            الحالية ويتم تجهيزه وتوصيله في ميعاده.
                          </span>
                        </div>
                      )}

                      {/* 6-Stage Dynamic Visual Stepper */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
                        {SIX_STEP_MILESTONES.map((step, idx) => {
                          const Icon = step.icon;
                          const isCompleted = idx < sixStepIndex;
                          const isCurrent = idx === sixStepIndex;
                          const isReached = idx <= sixStepIndex;

                          return (
                            <div
                              key={step.key}
                              className={`relative rounded-xl border p-3 flex sm:flex-col items-center sm:items-start gap-3 sm:gap-2 transition-all ${
                                isCurrent
                                  ? 'bg-amber-50/85 border-[#C86D24] shadow-xs ring-1 ring-[#C86D24]/25'
                                  : isCompleted
                                    ? 'bg-emerald-50/60 border-emerald-200'
                                    : 'bg-slate-50/60 border-slate-200/70'
                              }`}
                            >
                              <div className="flex items-center justify-between w-auto sm:w-full gap-2">
                                <div
                                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                                    isCurrent
                                      ? 'bg-[#C86D24] text-white'
                                      : isCompleted
                                        ? 'bg-emerald-600 text-white'
                                        : 'bg-white border border-slate-200 text-slate-400'
                                  }`}
                                >
                                  <Icon className="w-4 h-4" />
                                </div>
                                <span
                                  className={`hidden sm:inline-block font-mono-nums text-[10px] font-bold ${
                                    isCurrent
                                      ? 'text-[#C86D24]'
                                      : isCompleted
                                        ? 'text-emerald-700'
                                        : 'text-slate-400'
                                  }`}
                                >
                                  0{idx + 1}
                                </span>
                              </div>

                              <div className="min-w-0 flex-1 sm:w-full">
                                <div
                                  className={`text-xs font-bold leading-snug ${
                                    isReached ? 'text-[#13202C]' : 'text-slate-400'
                                  }`}
                                >
                                  {step.label}
                                </div>
                                <div
                                  className={`text-[11px] mt-0.5 ${
                                    isCurrent
                                      ? 'text-[#C86D24] font-semibold'
                                      : isCompleted
                                        ? 'text-emerald-700 font-semibold'
                                        : 'text-slate-400'
                                  }`}
                                >
                                  {isCurrent
                                    ? idx === 0 && prepRemSec > 0
                                      ? `متبقي ${formatCountdownMmSs(prepRemSec)}`
                                      : 'المرحلة الحالية الآن'
                                    : isCompleted
                                      ? 'تمت بنجاح ✓'
                                      : 'المرحلة التالية'}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Live Courier Map + Dynamic ETA Banner + Direct Phone Call & In-App Chat */}
                      {showLiveCourierMap && (
                        <div className="rounded-2xl border-2 border-[#C86D24]/35 bg-gradient-to-b from-orange-50/70 to-white p-4 space-y-3.5">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-10 h-10 rounded-xl bg-[#C86D24] text-white flex items-center justify-center shrink-0 shadow-xs">
                                <Bike className="w-5 h-5" />
                              </div>
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-xs sm:text-sm font-extrabold text-[#13202C]">
                                    {order.status === 'out_for_delivery'
                                      ? 'المندوب استلم الأوردر وجاري إرساله إليك — تتبع مباشر'
                                      : 'جاري إرسال المندوب للمطعم لاستلام أوردرك — تتبع مباشر'}
                                  </span>
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">
                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse" />
                                    مباشر
                                  </span>
                                </div>
                                <div className="text-xs text-slate-600 mt-0.5 truncate">
                                  المندوب:{' '}
                                  <strong className="text-[#13202C]">
                                    {order.assignedCourierName || 'مندوب دليفري سند'}
                                  </strong>
                                  {order.assignedCourierPhone && (
                                    <span className="mr-2 font-mono-nums text-slate-500" dir="ltr">
                                      ({order.assignedCourierPhone})
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            {/* Direct Contact & Location Controls */}
                            <div className="flex flex-wrap items-center gap-2">
                              {order.assignedCourierPhone && (
                                <a
                                  href={`tel:${order.assignedCourierPhone}`}
                                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition-colors"
                                >
                                  <Phone className="w-3.5 h-3.5" />
                                  <span>اتصال بالدليفري</span>
                                </a>
                              )}

                              {userUid && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setOpenChatOrderId((prev) =>
                                      prev === order.id ? null : order.id
                                    )
                                  }
                                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                                    openChatOrderId === order.id
                                      ? 'bg-[#13202C] text-white border-[#13202C]'
                                      : 'bg-white hover:bg-amber-50 text-[#13202C] border-[#C86D24]/40'
                                  }`}
                                >
                                  <MessageSquare className="w-3.5 h-3.5 text-[#C86D24]" />
                                  <span>
                                    {openChatOrderId === order.id
                                      ? 'إخفاء المحادثة'
                                      : 'إرسال رسالة للدليفري'}
                                  </span>
                                </button>
                              )}

                              {!isSupervisor && (
                                <button
                                  type="button"
                                  disabled={sharingCustomerLocOrderId === order.id}
                                  onClick={() => handleShareCustomerLocation(order)}
                                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-200 text-xs font-bold transition-colors cursor-pointer disabled:opacity-60"
                                >
                                  <LocateFixed className="w-3.5 h-3.5 text-sky-700" />
                                  <span>
                                    {sharingCustomerLocOrderId === order.id
                                      ? 'جاري تحديد موقعك...'
                                      : typeof order.customerLat === 'number'
                                        ? 'تحديث موقعي على الخريطة'
                                        : 'تحديد موقعي على الخريطة'}
                                  </span>
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Prominent Dynamic ETA & Distance Banner */}
                          <div className="rounded-xl bg-[#13202C] text-white px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-8 h-8 rounded-lg bg-emerald-500/20 text-emerald-300 flex items-center justify-center shrink-0">
                                <Navigation className="w-4 h-4" />
                              </div>
                              <div className="text-xs leading-relaxed">
                                {liveEta ? (
                                  <span>
                                    الدليفري على بُعد{' '}
                                    <strong className="font-mono-nums text-amber-300 text-sm">
                                      {liveEta.distanceKm.toFixed(1)} كم
                                    </strong>{' '}
                                    · قدامه تقريباً{' '}
                                    <strong className="font-mono-nums text-emerald-300 text-sm">
                                      {liveEta.durationMin <= 1
                                        ? 'أقل من دقيقة'
                                        : `${liveEta.durationMin} دقيقة`}
                                    </strong>{' '}
                                    ليوصل لك
                                  </span>
                                ) : typeof order.courierLat === 'number' &&
                                  typeof order.customerLat !== 'number' ? (
                                  <span>
                                    مكان المندوب ظاهر على الخريطة الآن — اضغط{' '}
                                    <strong className="text-amber-300">«تحديد موقعي على الخريطة»</strong>{' '}
                                    لحساب قدامه كام دقيقة بالضبط ليوصل لك.
                                  </span>
                                ) : (
                                  <span>
                                    {order.status === 'out_for_delivery'
                                      ? 'جاري تحديث موقع المندوب المباشر وحساب الوقت المتبقي لوصوله إليك...'
                                      : 'المندوب في طريقه للمطعم الآن — سيظهر مكانه والوقت المتبقي لوصوله لحظياً بمجرد تحركه.'}
                                  </span>
                                )}
                              </div>
                            </div>
                            {liveEta && (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-400/30 text-emerald-200 text-[11px] font-bold shrink-0">
                                <Clock className="w-3.5 h-3.5" />
                                <span className="font-mono-nums">
                                  {liveEta.durationMin <= 1 ? 'وصول وشيك' : `${liveEta.durationMin} د للوصول`}
                                </span>
                              </span>
                            )}
                          </div>

                          {/* Live Google Map showing Courier GPS + Customer Destination */}
                          <LiveVehicleTrackerMap
                            variant="delivery_courier"
                            driverLocation={
                              typeof order.courierLat === 'number' &&
                              typeof order.courierLng === 'number'
                                ? { lat: order.courierLat, lng: order.courierLng }
                                : null
                            }
                            destinationLocation={
                              typeof order.customerLat === 'number' &&
                              typeof order.customerLng === 'number'
                                ? { lat: order.customerLat, lng: order.customerLng }
                                : null
                            }
                            destinationLabel="موقع التسليم"
                            driverName={order.assignedCourierName || 'مندوب الدليفري'}
                            vehicleLabel={order.assignedCourierPhone || 'دليفري سند'}
                            statusLabel={
                              order.status === 'out_for_delivery'
                                ? 'المندوب استلم الأوردر · جاري الإرسال إليك'
                                : 'جاري إرسال المندوب للمطعم لاستلام الأوردر'
                            }
                            updatedAtMs={order.courierLocationUpdatedAtMs ?? null}
                            heightClassName="h-[290px] sm:h-[340px]"
                            proximityAlertMeters={300}
                            onEtaComputed={(eta) => {
                              setEtaByOrderId((prev) => {
                                const cur = prev[order.id];
                                if (
                                  cur?.distanceKm === eta?.distanceKm &&
                                  cur?.durationMin === eta?.durationMin
                                ) {
                                  return prev;
                                }
                                return { ...prev, [order.id]: eta };
                              });
                            }}
                          />

                          {/* Real-Time Customer <-> Courier Chat Box */}
                          {openChatOrderId === order.id && userUid && (
                            <OrderCourierChatPanel
                              orderId={order.id}
                              orderNumber={order.orderNumber}
                              currentUid={userUid}
                              currentName={isSupervisor ? 'مشرف التوصيل' : order.customerName}
                              currentRole={isSupervisor ? 'supervisor' : 'customer'}
                              peerLabel={order.assignedCourierName || 'مندوب الدليفري'}
                              peerPhone={order.assignedCourierPhone}
                              onClose={() => setOpenChatOrderId(null)}
                            />
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Supervisor Live Status Changer */}
                  {isSupervisor && (
                    <div className="pt-4 border-t border-slate-100 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#13202C]">
                          تحديث حالة الطلب مباشرة (صلاحية المشرف):
                        </span>
                        <span className="text-[11px] text-slate-500">
                          العميل: <strong className="text-[#13202C]">{order.customerName}</strong> —{' '}
                          {order.companyName?.trim() || 'عميل فردي (بدون شركة)'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {SUPERVISOR_STAGE_ORDER.map((st) => {
                          const active = order.status === st;
                          const isCancelBtn = st === 'cancelled';
                          return (
                            <button
                              key={st}
                              type="button"
                              disabled={isUpdating || active}
                              onClick={() => handleUpdateStatus(order.id, st)}
                              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer disabled:cursor-default ${
                                active
                                  ? isCancelBtn
                                    ? 'bg-rose-600 text-white border-rose-600'
                                    : 'bg-[#13202C] text-white border-[#13202C]'
                                  : isCancelBtn
                                  ? 'bg-white text-rose-700 border-rose-200 hover:bg-rose-50'
                                  : 'bg-white text-[#13202C] border-slate-200 hover:border-[#C86D24] hover:text-[#C86D24]'
                              }`}
                            >
                              {ORDER_STATUS_META[st].label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Items & Delivery Footer */}
                  <div className="pt-4 border-t border-slate-100 grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
                    <div className="lg:col-span-2 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                        <div className="text-xs font-bold text-slate-500">
                          المنتجات داخل الطلب ({order.totalUnits} وحدة):
                        </div>
                        {order.lastAddedSummary && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200">
                            <PlusCircle className="w-3 h-3 shrink-0" />
                            <span>تعديل إضافي أُرسل للمطعم/المحل: {order.lastAddedSummary}</span>
                          </span>
                        )}
                      </div>
                      <div className="divide-y divide-slate-100 text-xs bg-[#F8F9FA] rounded-xl px-3.5 py-1.5 border border-slate-200/60">
                        {order.items.map((item, idx) => (
                          <div
                            key={`${item.productId}-${idx}`}
                            className="py-2 flex items-center justify-between gap-3"
                          >
                            <div className="text-slate-700 min-w-0 flex flex-wrap items-center gap-1">
                              <span className="font-semibold text-[#13202C]">{item.name}</span>
                              {item.unitLabel && (
                                <span className="text-slate-500">({item.unitLabel})</span>
                              )}
                              <span className="text-slate-400 mx-0.5">×</span>
                              <span className="font-mono-nums">{item.quantity}</span>
                              {item.addedAfterSubmit && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] font-extrabold">
                                  + إضافة جديدة
                                </span>
                              )}
                            </div>
                            <span className="font-mono-nums font-bold text-[#13202C] shrink-0">
                              {formatEGP(item.lineFinalTotal)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="bg-[#F8F9FA] border border-slate-200/70 rounded-xl p-4 space-y-2.5 text-xs">
                      <div className="flex items-start gap-2 text-slate-600">
                        <MapPin className="w-4 h-4 text-[#C86D24] shrink-0 mt-0.5" />
                        <span>
                          {order.companyName?.trim() ? (
                            <>
                              <strong className="text-[#13202C]">{order.companyName}</strong> —{' '}
                            </>
                          ) : null}
                          {order.detailedAddress}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-slate-600">
                        <Phone className="w-4 h-4 text-[#C86D24] shrink-0" />
                        <span className="font-mono-nums" dir="ltr">
                          {order.phone}
                        </span>
                      </div>
                      {order.assignedCourierName && (
                        <div className="flex items-center gap-2 text-slate-700">
                          <Truck className="w-4 h-4 text-[#C86D24] shrink-0" />
                          <span>
                            مندوب التوصيل:{' '}
                            <strong className="text-[#13202C]">{order.assignedCourierName}</strong>
                          </span>
                        </div>
                      )}
                      {(order.codShippingFee ?? 0) > 0 && (
                        <div className="pt-2 border-t border-slate-200/70 space-y-0.5 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-[#9A4E12]">
                              مصاريف الشحن والتوصيل
                            </span>
                            <span className="font-mono-nums font-bold text-[#9A4E12]">
                              + {formatEGP(order.codShippingFee ?? 0)}
                            </span>
                          </div>
                          {order.shippingFeeNote && (
                            <div className="text-[11px] text-slate-500">
                              ملاحظة الشحن: {order.shippingFeeNote}
                            </div>
                          )}
                        </div>
                      )}
                      <div className="pt-2.5 border-t border-slate-200 flex items-center justify-between">
                        <span className="font-semibold text-slate-600">الإجمالي النهائي</span>
                        <span className="font-mono-nums text-base font-extrabold text-[#13202C]">
                          {formatEGP(order.finalTotal)}
                        </span>
                      </div>
                      {order.paymentMethod === 'installment3' && (
                        <div className="text-[11px] font-semibold text-[#C86D24] text-left tabular-nums">
                          {formatEGP(order.monthlyInstallment)} شهرياً لمدة 3 شهور
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Delivery Courier Rating Widget (Shown for Delivered Orders) */}
                  <CourierRatingWidget
                    order={order}
                    canRate={Boolean(userUid && order.customerId === userUid)}
                  />
                </div>
              </article>
            );
          })}
        </div>
      )}

      <InvoiceModal order={invoiceOrder} onClose={() => setInvoiceOrder(null)} />
      <OrderAddItemsModal
        order={amendOrder}
        products={products}
        nowMs={nowMs}
        onClose={() => setAmendOrderId(null)}
        onSuccess={(msg) => setFeedbackMsg(msg)}
      />

      {receiptPreviewOrder && receiptPreviewOrder.transferReceiptDataUrl && (
        <div
          className="fixed inset-0 z-[90] bg-[#13202C]/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setReceiptPreviewOrder(null)}
          role="dialog"
          aria-modal="true"
          aria-label="صورة إيصال التحويل"
        >
          <div
            className="bg-white rounded-2xl max-w-xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-bold text-[#13202C]">
                  إيصال تحويل طلب {receiptPreviewOrder.orderNumber}
                </div>
                {receiptPreviewOrder.transferReference && (
                  <div className="text-[11px] text-slate-600">
                    رقم التحويل المرجعي:{' '}
                    <strong className="font-mono-nums" dir="ltr">
                      {receiptPreviewOrder.transferReference}
                    </strong>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setReceiptPreviewOrder(null)}
                aria-label="إغلاق صورة الإيصال"
                className="p-1.5 rounded-lg text-slate-500 hover:text-[#13202C] hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 overflow-auto bg-slate-50 flex items-center justify-center">
              <img
                src={receiptPreviewOrder.transferReceiptDataUrl}
                alt={`صورة إيصال التحويل للطلب ${receiptPreviewOrder.orderNumber}`}
                className="max-w-full max-h-[70vh] object-contain rounded-xl border border-slate-200 bg-white"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
