import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertTriangle,
  Award,
  Banknote,
  BellRing,
  Bike,
  Calendar,
  CalendarDays,
  CheckCircle2,
  Clock,
  LocateFixed,
  MapPin,
  MessageCircle,
  MessageSquare,
  Navigation,
  Package,
  Phone,
  Printer,
  Radio,
  Send,
  ShieldAlert,
  Star,
  Store,
  Trash2,
  Truck,
  UserCheck,
  Wallet,
  XCircle,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { isTopRatedCourier } from '../utils/excellenceBadge';
import { StaffTrainingGuideButton } from './StaffTrainingGuideModal';
import {
  calculateCourierTripSplit,
  COURIER_LEAVE_TYPE_LABELS,
  COURIER_OWNERSHIP_META,
  COURIER_PAYMENT_BUCKET_LABELS,
  COURIER_VEHICLE_LABELS,
  Courier,
  CourierHrAdjustment,
  CourierLeaveRequest,
  CourierLeaveType,
  CourierPaymentBucket,
  CourierVehicleOwnership,
  CourierVehicleType,
  emailToId,
  ERRAND_STATUS_META,
  ErrandDelivery,
  Order,
  ORDER_STATUS_META,
  PAYMENT_METHOD_LABELS,
  resolveCourierOwnership,
  resolveCourierPaymentBucket,
  UserProfile,
} from '../types';
import { formatEGP } from '../utils/pricing';
import { syncMerchantOrdersStatus } from '../utils/merchantOrdersSync';
import { getOrderPickupGroups } from '../utils/orderPickupSources';
import {
  formatCountdownMmSs,
  getCourierAcceptanceStatus,
} from '../utils/deliverySla';
import {
  buildCourierCustodyWhatsAppMessage,
  buildCourierToCustomerWhatsAppMessage,
  buildGoogleMapsSearchUrl,
  buildWhatsAppUrl,
} from '../utils/whatsappMessages';
import { ProviderCollectionBadge } from './ProviderCollectionBadge';
import { OrderCourierChatPanel } from './OrderCourierChatPanel';
import { haversineDistanceKm } from '../utils/matrouhGeo';
import { NationalIdPhotoUploader } from './NationalIdPhotoUploader';
import { sendSanadNotification } from '../utils/sanadNotifications';
import {
  applyCourierCancellationPenalty,
  buildCourierCancelIncrementPayload,
  COURIER_PICKUP_DELAY_MINUTES,
  COURIER_PICKUP_DELAY_MS,
  extractTimestampMs,
  POST_ACCEPT_CANCEL_PREFIX,
} from '../utils/courierReliability';

interface CourierPortalViewProps {
  userUid: string | null;
  userEmail?: string | null;
  userDisplayName?: string | null;
  userProfile?: UserProfile | null;
  isSupervisor: boolean;
  myCourier: Courier | null;
  myCourierLoaded: boolean;
  initialTab?: 'deliveries' | 'errands' | 'custody';
  onRequestAuth?: () => void;
  onBack: () => void;
}

const VEHICLE_OPTIONS: CourierVehicleType[] = [
  'motorcycle',
  'tricycle',
  'car',
  'bicycle',
  'van',
  'other',
];

interface CompletedTripSummary {
  kind: 'order' | 'errand';
  referenceNumber: string;
  customerName: string;
  paymentBucket: CourierPaymentBucket;
  paymentLabelAr: string;
  cashCollectedInHandEgp: number;
  orderTotalEgp: number;
  tripFeeEgp: number;
  courierPercent: 75 | 25;
  companyPercent: 25 | 75;
  courierNetEgp: number;
  companyCommissionEgp: number;
  ownershipLabelAr: string;
}

function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getTimestampDate(ts: unknown): Date | null {
  try {
    if (ts && typeof (ts as { toDate?: () => Date }).toDate === 'function') {
      return (ts as { toDate: () => Date }).toDate();
    }
    if (ts && typeof (ts as { toMillis?: () => number }).toMillis === 'function') {
      return new Date((ts as { toMillis: () => number }).toMillis());
    }
    return null;
  } catch {
    return null;
  }
}

function formatTimeAr(ts: unknown): string {
  const d = getTimestampDate(ts);
  if (!d) return 'الآن';
  return d.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
}

function formatDateHeadingAr(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  return new Date(y, m - 1, d).toLocaleDateString('ar-EG', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function CourierPortalView({
  userUid,
  userEmail,
  userDisplayName,
  userProfile,
  isSupervisor,
  myCourier,
  myCourierLoaded,
  initialTab,
  onRequestAuth,
  onBack,
}: CourierPortalViewProps) {
  const [activeTab, setActiveTab] = useState<'deliveries' | 'errands' | 'custody' | 'hr_leave'>(
    initialTab ?? 'deliveries'
  );
  const [deliveryFilter, setDeliveryFilter] = useState<'active' | 'delivered' | 'all'>('active');
  const [selectedDateKey, setSelectedDateKey] = useState<string>(() => toLocalDateKey(new Date()));
  const [earningsPeriod, setEarningsPeriod] = useState<'day' | 'month' | 'all'>('day');
  const [allCouriers, setAllCouriers] = useState<Courier[]>([]);
  const [previewCourierId, setPreviewCourierId] = useState<string>('');
  const [orders, setOrders] = useState<Order[]>([]);
  const [ordersLoaded, setOrdersLoaded] = useState(false);
  const [errandDeliveries, setErrandDeliveries] = useState<ErrandDelivery[]>([]);
  const [errandsLoaded, setErrandsLoaded] = useState(false);
  const [busyErrandId, setBusyErrandId] = useState<string | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [busyCourierReviewId, setBusyCourierReviewId] = useState<string | null>(null);
  const [confirmDeliverOrderId, setConfirmDeliverOrderId] = useState<string | null>(null);
  const [completedTripSummary, setCompletedTripSummary] = useState<CompletedTripSummary | null>(
    null
  );
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Live GPS tracking & Courier Leaves + Approved HR Adjustments
  const [updatingTracking, setUpdatingTracking] = useState(false);
  const [myLeaves, setMyLeaves] = useState<CourierLeaveRequest[]>([]);
  const [myHrAdjustments, setMyHrAdjustments] = useState<CourierHrAdjustment[]>([]);
  const [leaveType, setLeaveType] = useState<CourierLeaveType>('annual');
  const [leaveStartDate, setLeaveStartDate] = useState(() => toLocalDateKey(new Date()));
  const [leaveDays, setLeaveDays] = useState('1');
  const [leaveReason, setLeaveReason] = useState('');
  const [submittingLeave, setSubmittingLeave] = useState(false);

  const busyErrandRef = useRef(false);
  const busyOrderRef = useRef(false);
  const busyReviewRef = useRef(false);
  const submittingAppRef = useRef(false);

  function formatCourierActionError(err: unknown, fallback: string): string {
    const code = (err as { code?: string })?.code;
    if (code === 'permission-denied') {
      return 'تعذر تنفيذ العملية لأن الطلب تم تحديثه أو تغيّرت صلاحية إسناده. يرجى تحديث الصفحة.';
    }
    if (code === 'unavailable' || code === 'deadline-exceeded') {
      return 'الاتصال ضعيف حالياً. يرجى المحاولة مرة أخرى خلال لحظات.';
    }
    return fallback;
  }

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  // Join-as-courier application form state
  const [applyName, setApplyName] = useState(
    () => myCourier?.name || userProfile?.fullName || userDisplayName || ''
  );
  const [applyPhone, setApplyPhone] = useState(
    () => myCourier?.phone || userProfile?.phone || ''
  );
  const [applyZone, setApplyZone] = useState(() => myCourier?.zone || '');
  const [applyVehicle, setApplyVehicle] = useState<CourierVehicleType>(
    () => myCourier?.vehicleType || 'motorcycle'
  );
  const [applyVehicleOwnership, setApplyVehicleOwnership] = useState<CourierVehicleOwnership>(
    () => resolveCourierOwnership(myCourier?.vehicleOwnership)
  );
  const [applyNotes, setApplyNotes] = useState(() => myCourier?.notes || '');
  const [applyIdFront, setApplyIdFront] = useState(() => myCourier?.idCardFrontImageUrl || '');
  const [applyIdBack, setApplyIdBack] = useState(() => myCourier?.idCardBackImageUrl || '');
  const [submittingApp, setSubmittingApp] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [applySuccess, setApplySuccess] = useState<string | null>(null);
  const [resubmitMode, setResubmitMode] = useState(false);

  // Sync defaults when userProfile or myCourier finishes loading
  useEffect(() => {
    if (!applyName && (myCourier?.name || userProfile?.fullName || userDisplayName)) {
      setApplyName(myCourier?.name || userProfile?.fullName || userDisplayName || '');
    }
    if (!applyPhone && (myCourier?.phone || userProfile?.phone)) {
      setApplyPhone(myCourier?.phone || userProfile?.phone || '');
    }
  }, [myCourier?.name, myCourier?.phone, userProfile?.fullName, userProfile?.phone, userDisplayName, applyName, applyPhone]);

  // If Supervisor/Owner opens Courier Portal, allow previewing any registered courier's queue & reviewing pending requests
  useEffect(() => {
    if (!isSupervisor) {
      setAllCouriers([]);
      return;
    }
    const unsub = onSnapshot(
      collection(db, 'couriers'),
      (snap) => {
        const list: Courier[] = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Courier, 'id'>) }))
          .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
        setAllCouriers(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'couriers')
    );
    return () => unsub();
  }, [isSupervisor]);

  const pendingCourierRequests = useMemo(
    () => allCouriers.filter((c) => c.status === 'pending'),
    [allCouriers]
  );

  const approvedCouriers = useMemo(
    () => allCouriers.filter((c) => c.status !== 'pending' && c.status !== 'rejected'),
    [allCouriers]
  );

  useEffect(() => {
    if (!isSupervisor) return;
    if (previewCourierId && approvedCouriers.some((c) => c.id === previewCourierId)) return;
    if (myCourier?.active) {
      setPreviewCourierId(myCourier.id);
    } else if (approvedCouriers.length > 0) {
      setPreviewCourierId(approvedCouriers[0].id);
    } else {
      setPreviewCourierId('');
    }
  }, [isSupervisor, approvedCouriers, previewCourierId, myCourier]);

  const activeCourier: Courier | null = useMemo(() => {
    if (myCourier?.active && !isSupervisor) return myCourier;
    if (isSupervisor) {
      const found = approvedCouriers.find((c) => c.id === previewCourierId);
      return found ?? (myCourier?.active ? myCourier : null);
    }
    return null;
  }, [myCourier, isSupervisor, approvedCouriers, previewCourierId]);

  // Subscribe to courier's own leave requests and HR-approved adjustments
  useEffect(() => {
    if (!activeCourier?.id) {
      setMyLeaves([]);
      setMyHrAdjustments([]);
      return;
    }
    const unsubLeaves = onSnapshot(
      query(collection(db, 'courierLeaveRequests'), where('courierId', '==', activeCourier.id)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<CourierLeaveRequest, 'id'>) }))
          .sort((a, b) => {
            const ta = (a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
            const tb = (b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
            return tb - ta;
          });
        setMyLeaves(list);
      },
      () => {}
    );
    const unsubAdj = onSnapshot(
      query(
        collection(db, 'courierHrAdjustments'),
        where('courierId', '==', activeCourier.id),
        where('status', '==', 'approved')
      ),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<CourierHrAdjustment, 'id'>) }))
          .sort((a, b) => {
            const ta = (a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
            const tb = (b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
            return tb - ta;
          });
        setMyHrAdjustments(list);
      },
      () => {}
    );
    return () => {
      unsubLeaves();
      unsubAdj();
    };
  }, [activeCourier?.id]);

  // Subscribe to orders assigned to the active courier
  useEffect(() => {
    if (!activeCourier?.id) {
      setOrders([]);
      setOrdersLoaded(true);
      return;
    }
    setOrdersLoaded(false);
    const q = query(
      collection(db, 'orders'),
      where('assignedCourierId', '==', activeCourier.id)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: Order[] = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Order, 'id'>) }))
          .sort((a, b) => {
            const ta = getTimestampDate(a.createdAt)?.getTime() ?? 0;
            const tb = getTimestampDate(b.createdAt)?.getTime() ?? 0;
            return tb - ta;
          });
        setOrders(list);
        setOrdersLoaded(true);
      },
      (err) => {
        setOrdersLoaded(true);
        handleFirestoreError(err, OperationType.LIST, 'orders');
      }
    );
    return () => unsub();
  }, [activeCourier?.id]);

  // Subscribe to Sanad Wassali Talab errands assigned to this active courier
  useEffect(() => {
    if (!activeCourier?.id) {
      setErrandDeliveries([]);
      setErrandsLoaded(true);
      return;
    }
    setErrandsLoaded(false);
    const q = query(
      collection(db, 'errandDeliveries'),
      where('assignedCourierId', '==', activeCourier.id)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: ErrandDelivery[] = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<ErrandDelivery, 'id'>) }))
          .sort((a, b) => {
            if (a.status === 'assigned_to_courier' && b.status !== 'assigned_to_courier') return -1;
            if (b.status === 'assigned_to_courier' && a.status !== 'assigned_to_courier') return 1;
            const ta = getTimestampDate(a.createdAt)?.getTime() ?? 0;
            const tb = getTimestampDate(b.createdAt)?.getTime() ?? 0;
            return tb - ta;
          });
        setErrandDeliveries(list);
        setErrandsLoaded(true);
      },
      (err) => {
        setErrandsLoaded(true);
        handleFirestoreError(err, OperationType.LIST, 'errandDeliveries');
      }
    );
    return () => unsub();
  }, [activeCourier?.id]);

  const pendingApprovalErrands = useMemo(
    () => errandDeliveries.filter((e) => e.status === 'assigned_to_courier'),
    [errandDeliveries]
  );

  const activeErrands = useMemo(
    () =>
      errandDeliveries.filter(
        (e) =>
          e.status === 'assigned_to_courier' ||
          e.status === 'courier_accepted' ||
          e.status === 'in_transit'
      ),
    [errandDeliveries]
  );

  async function handleApproveErrand(errand: ErrandDelivery) {
    if (busyErrandRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setErrorMsg('لا يوجد اتصال بالإنترنت حالياً. يرجى التحقق من الشبكة والمحاولة مرة أخرى.');
      return;
    }
    busyErrandRef.current = true;
    setBusyErrandId(errand.id);
    setFeedback(null);
    setErrorMsg(null);
    try {
      await updateDoc(doc(db, 'errandDeliveries', errand.id), {
        status: 'courier_accepted',
        courierSeen: true,
        customerNotified: false,
        courierAcceptedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setFeedback(`تمت موافقتك على طلب «وصلي طلب» رقم ${errand.errandNumber} بنجاح — تم إشعار العميل.`);
    } catch (err) {
      console.error('Failed to approve errand:', err);
      setErrorMsg(formatCourierActionError(err, 'تعذر قبول الطلب حالياً. يرجى المحاولة مرة أخرى.'));
    } finally {
      busyErrandRef.current = false;
      setBusyErrandId(null);
    }
  }

  const [confirmCancelErrandId, setConfirmCancelErrandId] = useState<string | null>(null);
  const [cancelErrandReason, setCancelErrandReason] = useState('');

  async function handleDeclineErrand(errand: ErrandDelivery, customReason?: string) {
    if (busyErrandRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setErrorMsg('لا يوجد اتصال بالإنترنت حالياً. يرجى التحقق من الشبكة والمحاولة مرة أخرى.');
      return;
    }
    busyErrandRef.current = true;
    setBusyErrandId(errand.id);
    setFeedback(null);
    setErrorMsg(null);
    const wasAccepted = errand.status === 'courier_accepted';
    const cleanReason = (customReason ?? '').trim().slice(0, 140);
    try {
      const noteText = wasAccepted
        ? `${POST_ACCEPT_CANCEL_PREFIX}المندوب ${activeCourier?.name || 'مندوب'}${
            cleanReason ? ` (السبب: ${cleanReason})` : ''
          } — يرجى إسناد المشوار لدليفري آخر فوراً`
        : `اعتذر المندوب (${activeCourier?.name || 'مندوب'})${
            cleanReason ? ` (${cleanReason})` : ''
          } — يرجى تعيين مندوب آخر`;

      await updateDoc(doc(db, 'errandDeliveries', errand.id), {
        status: 'pending_review',
        assignedCourierId: '',
        assignedCourierName: '',
        assignedCourierPhone: '',
        supervisorSeen: false,
        courierSeen: false,
        supervisorNote: noteText.slice(0, 400),
        updatedAt: serverTimestamp(),
      });

      if (wasAccepted && myCourier?.active && myCourier.id === activeCourier?.id) {
        try {
          await updateDoc(
            doc(db, 'couriers', myCourier.id),
            buildCourierCancelIncrementPayload(myCourier)
          );
        } catch (penaltyErr) {
          console.warn('Could not increment courier cancellation counter:', penaltyErr);
        }
      }

      if (userUid) {
        void sendSanadNotification({
          recipientScope: 'all_supervisors',
          senderUid: userUid,
          category: 'system',
          title: wasAccepted
            ? `تنبيه عاجل: المندوب ${activeCourier?.name || ''} ألغى مشوار وصلي #${errand.errandNumber}`
            : `اعتذار مندوب عن مشوار وصلي #${errand.errandNumber}`,
          body: wasAccepted
            ? `ألغى المندوب الموافقة بعد القبول${
                cleanReason ? ` (${cleanReason})` : ''
              } — تم خصم التقييم تدريجياً وإعادة المشوار للمشرف لإسناده لدليفري آخر فوراً.`
            : `اعتذر المندوب عن المشوار وأعاده للإشراف لتعيين مندوب آخر.`,
          targetPage: 'supervisor',
          targetTab: 'errands',
          refId: errand.id,
        });
      }

      setConfirmCancelErrandId(null);
      setCancelErrandReason('');
      setFeedback(
        wasAccepted
          ? `تم إلغاء موافقتك على المشوار ${errand.errandNumber} وإشعار المشرف فوراً لإسناده لدليفري آخر (تم تسجيل الإلغاء في تقييم الشهر).`
          : `تم إرجاع الطلب ${errand.errandNumber} للإشراف لاختيار مندوب آخر.`
      );
    } catch (err) {
      console.error('Failed to decline errand:', err);
      setErrorMsg(formatCourierActionError(err, 'تعذر إرجاع الطلب حالياً. يرجى المحاولة مرة أخرى.'));
    } finally {
      busyErrandRef.current = false;
      setBusyErrandId(null);
    }
  }

  async function handleStartErrand(errand: ErrandDelivery) {
    if (busyErrandRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setErrorMsg('لا يوجد اتصال بالإنترنت حالياً. يرجى التحقق من الشبكة والمحاولة مرة أخرى.');
      return;
    }
    busyErrandRef.current = true;
    setBusyErrandId(errand.id);
    setFeedback(null);
    setErrorMsg(null);
    try {
      await updateDoc(doc(db, 'errandDeliveries', errand.id), {
        status: 'in_transit',
        courierSeen: true,
        customerNotified: false,
        updatedAt: serverTimestamp(),
      });
      setFeedback(`الطلب ${errand.errandNumber} الآن في حالة «جاري التوصيل».`);
    } catch (err) {
      console.error('Failed to start errand:', err);
      setErrorMsg(formatCourierActionError(err, 'تعذر تحديث حالة الطلب حالياً. يرجى المحاولة مرة أخرى.'));
    } finally {
      busyErrandRef.current = false;
      setBusyErrandId(null);
    }
  }

  async function handleDeliverErrand(errand: ErrandDelivery) {
    if (busyErrandRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setErrorMsg('لا يوجد اتصال بالإنترنت حالياً. يرجى التحقق من الشبكة والمحاولة مرة أخرى.');
      return;
    }
    busyErrandRef.current = true;
    setBusyErrandId(errand.id);
    setFeedback(null);
    setErrorMsg(null);
    try {
      await updateDoc(doc(db, 'errandDeliveries', errand.id), {
        status: 'delivered',
        courierSeen: true,
        customerNotified: false,
        deliveredAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const tripFee = errand.finalCustomerFee > 0 ? errand.finalCustomerFee : errand.deliveryFeeBase;
      const ownership = resolveCourierOwnership(activeCourier?.vehicleOwnership);
      const split = calculateCourierTripSplit(tripFee, ownership);
      const bucket = resolveCourierPaymentBucket(errand.paymentMethod);
      const isCash = bucket === 'cash';
      setSelectedDateKey(toLocalDateKey(new Date()));
      setCompletedTripSummary({
        kind: 'errand',
        referenceNumber: errand.errandNumber,
        customerName: errand.customerName,
        paymentBucket: bucket,
        paymentLabelAr: COURIER_PAYMENT_BUCKET_LABELS[bucket].labelAr,
        cashCollectedInHandEgp: isCash ? errand.finalCustomerFee : 0,
        orderTotalEgp: errand.finalCustomerFee,
        tripFeeEgp: split.tripFeeEgp,
        courierPercent: split.courierPercent,
        companyPercent: split.companyPercent,
        courierNetEgp: split.courierNetEgp,
        companyCommissionEgp: split.companyCommissionEgp,
        ownershipLabelAr: COURIER_OWNERSHIP_META[ownership].shortLabelAr,
      });
      setFeedback(
        `تم تسليم طلب «وصلي طلب» رقم ${errand.errandNumber} — صافيك (${split.courierPercent}%): ${formatEGP(split.courierNetEgp)} | عمولة سند (${split.companyPercent}%): ${formatEGP(split.companyCommissionEgp)}.`
      );
    } catch (err) {
      console.error('Failed to deliver errand:', err);
      setErrorMsg(formatCourierActionError(err, 'تعذر تأكيد تسليم الطلب حالياً. يرجى المحاولة مرة أخرى.'));
    } finally {
      busyErrandRef.current = false;
      setBusyErrandId(null);
    }
  }

  const activeDeliveries = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.status === 'confirmed' ||
          o.status === 'preparing' ||
          o.status === 'out_for_delivery' ||
          o.status === 'pending'
      ),
    [orders]
  );

  const deliveredOrders = useMemo(
    () => orders.filter((o) => o.status === 'delivered'),
    [orders]
  );

  const ratingStats = useMemo(() => {
    const rated = orders.filter(
      (o) => typeof o.courierRating === 'number' && o.courierRating >= 1 && o.courierRating <= 5
    );
    const rawCount = rated.length;
    const rawAvg =
      rawCount > 0 ? rated.reduce((sum, o) => sum + (o.courierRating ?? 0), 0) / rawCount : 0;
    return applyCourierCancellationPenalty(rawAvg, rawCount, activeCourier);
  }, [orders, activeCourier]);

  const visibleOrders = useMemo(() => {
    if (deliveryFilter === 'active') return activeDeliveries;
    if (deliveryFilter === 'delivered') return deliveredOrders;
    return orders;
  }, [deliveryFilter, activeDeliveries, deliveredOrders, orders]);

  const activeCourierOwnership = resolveCourierOwnership(activeCourier?.vehicleOwnership);
  const activeCourierOwnershipMeta = COURIER_OWNERSHIP_META[activeCourierOwnership];

  // Daily / Monthly / All-Time COD Cash Custody + InstaPay / Vodafone Cash / Visa + 75%/25% or 25%/75% Split calculations
  const dailyCustody = useMemo(() => {
    const selectedMonthPrefix = selectedDateKey.slice(0, 7);
    const matchesPeriod = (refDate: Date | null): boolean => {
      if (earningsPeriod === 'all') return true;
      if (!refDate) return false;
      const key = toLocalDateKey(refDate);
      if (earningsPeriod === 'month') return key.startsWith(selectedMonthPrefix);
      return key === selectedDateKey;
    };

    const dayDelivered = deliveredOrders.filter((order) => {
      const refDate =
        getTimestampDate(order.deliveredAt) ??
        getTimestampDate(order.updatedAt) ??
        getTimestampDate(order.createdAt);
      return matchesPeriod(refDate);
    });

    const dayDeliveredErrands = errandDeliveries.filter((errand) => {
      if (errand.status !== 'delivered') return false;
      const refDate =
        getTimestampDate(errand.deliveredAt) ??
        getTimestampDate(errand.updatedAt) ??
        getTimestampDate(errand.createdAt);
      return matchesPeriod(refDate);
    });

    const codOrders = dayDelivered.filter((o) => o.paymentMethod === 'cod');
    const deferredOrders = dayDelivered.filter((o) => o.paymentMethod !== 'cod');

    let cashInHandTotal = 0;
    let instapayTotal = 0;
    let vodafoneCashTotal = 0;
    let otherWalletTotal = 0;
    let visaTotal = 0;
    let deferredTotal = 0;
    let totalTripFees = 0;
    let courierNetTotal = 0;
    let companyCommissionTotal = 0;

    const addBucketAmount = (bucket: CourierPaymentBucket, amount: number) => {
      if (bucket === 'cash') cashInHandTotal += amount;
      else if (bucket === 'instapay') instapayTotal += amount;
      else if (bucket === 'vodafone_cash') vodafoneCashTotal += amount;
      else if (bucket === 'other_wallet') otherWalletTotal += amount;
      else if (bucket === 'visa') visaTotal += amount;
      else deferredTotal += amount;
    };

    for (const o of dayDelivered) {
      const bucket = resolveCourierPaymentBucket(o.paymentMethod, o.transferChannel);
      addBucketAmount(bucket, o.finalTotal || 0);
      const fee = o.codShippingFee ?? 0;
      const split = calculateCourierTripSplit(fee, activeCourierOwnership);
      totalTripFees += split.tripFeeEgp;
      courierNetTotal += split.courierNetEgp;
      companyCommissionTotal += split.companyCommissionEgp;
    }

    for (const e of dayDeliveredErrands) {
      const bucket = resolveCourierPaymentBucket(e.paymentMethod);
      const errandAmount = e.finalCustomerFee > 0 ? e.finalCustomerFee : e.deliveryFeeBase || 0;
      addBucketAmount(bucket, errandAmount);
      const split = calculateCourierTripSplit(errandAmount, activeCourierOwnership);
      totalTripFees += split.tripFeeEgp;
      courierNetTotal += split.courierNetEgp;
      companyCommissionTotal += split.companyCommissionEgp;
    }

    const round2 = (n: number) => Math.round(n * 100) / 100;
    const cashRounded = round2(cashInHandTotal);
    const courierNetRounded = round2(courierNetTotal);
    const companyCommRounded = round2(companyCommissionTotal);
    // Net cash courier must hand over to Sanad after keeping their trip net share
    const netCashDueToCompany = round2(cashRounded - courierNetRounded);

    return {
      dayDelivered,
      dayDeliveredErrands,
      totalTripsCount: dayDelivered.length + dayDeliveredErrands.length,
      codOrders,
      deferredOrders,
      codTotalCollected: cashRounded,
      cashInHandTotal: cashRounded,
      instapayTotal: round2(instapayTotal),
      vodafoneCashTotal: round2(vodafoneCashTotal),
      otherWalletTotal: round2(otherWalletTotal),
      visaTotal: round2(visaTotal),
      deferredTotal: round2(deferredTotal),
      totalTripFees: round2(totalTripFees),
      courierNetTotal: courierNetRounded,
      companyCommissionTotal: companyCommRounded,
      netCashDueToCompany,
    };
  }, [deliveredOrders, errandDeliveries, selectedDateKey, earningsPeriod, activeCourierOwnership]);

  async function handleSubmitCourierApplication(e: React.FormEvent) {
    e.preventDefault();
    if (submittingAppRef.current) return;
    if (!userUid || !userEmail) {
      onRequestAuth?.();
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setApplyError('لا يوجد اتصال بالإنترنت حالياً. يرجى التحقق من الشبكة والمحاولة مرة أخرى.');
      return;
    }

    const cleanName = applyName.trim().slice(0, 120);
    const cleanPhone = applyPhone.trim().slice(0, 25);
    const cleanZone = applyZone.trim().slice(0, 120);
    const cleanNotes = applyNotes.trim().slice(0, 400);
    const cleanEmail = userEmail.trim().toLowerCase().slice(0, 160);

    if (cleanName.length < 2) {
      setApplyError('يرجى إدخال اسمك الكامل بشكل صحيح.');
      return;
    }
    if (cleanPhone.length < 8) {
      setApplyError('يرجى إدخال رقم هاتف / واتساب صحيح للتواصل.');
      return;
    }
    if (cleanZone.length < 2) {
      setApplyError('يرجى تحديد المنطقة أو النطاق الجغرافي الذي تعمل به.');
      return;
    }
    if (!applyIdFront || !applyIdBack) {
      setApplyError('لا يمكن إكمال الطلب بدون تصوير بطاقة الرقم القومي (وش وظهر).');
      return;
    }

    submittingAppRef.current = true;
    setSubmittingApp(true);
    setApplyError(null);
    setApplySuccess(null);

    const courierId = emailToId(cleanEmail);

    try {
      if (myCourier && myCourier.status === 'rejected') {
        await updateDoc(doc(db, 'couriers', courierId), {
          name: cleanName,
          phone: cleanPhone,
          zone: cleanZone,
          vehicleType: applyVehicle,
          vehicleOwnership: applyVehicleOwnership,
          notes: cleanNotes,
          idCardFrontImageUrl: applyIdFront,
          idCardBackImageUrl: applyIdBack,
          status: 'pending',
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(doc(db, 'couriers', courierId), {
          email: cleanEmail,
          name: cleanName,
          phone: cleanPhone,
          zone: cleanZone,
          vehicleType: applyVehicle,
          vehicleOwnership: applyVehicleOwnership,
          notes: cleanNotes,
          idCardFrontImageUrl: applyIdFront,
          idCardBackImageUrl: applyIdBack,
          status: 'pending',
          active: false,
          addedBy: userUid,
          submittedByUid: userUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setResubmitMode(false);
      setApplySuccess('تم إرسال طلبك للانضمام كمندوب توصيل بنجاح! سيتم مراجعته والتواصل معك قريباً.');
    } catch (err) {
      console.error('Failed to submit courier application:', err);
      setApplyError('تعذر إرسال الطلب حالياً. تأكد من توثيق بريدك الإلكتروني والاتصال بالإنترنت وحاول مرة أخرى.');
    } finally {
      submittingAppRef.current = false;
      setSubmittingApp(false);
    }
  }

  async function handleReviewCourierRequest(courier: Courier, approve: boolean) {
    if (busyReviewRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setErrorMsg('لا يوجد اتصال بالإنترنت حالياً. يرجى التحقق من الشبكة والمحاولة مرة أخرى.');
      return;
    }
    busyReviewRef.current = true;
    setBusyCourierReviewId(courier.id);
    setErrorMsg(null);
    try {
      await updateDoc(doc(db, 'couriers', courier.id), {
        status: approve ? 'approved' : 'rejected',
        active: approve,
        updatedAt: serverTimestamp(),
      });
      setFeedback(
        approve
          ? `تم قبول وتفعيل المندوب «${courier.name}» بنجاح ✓`
          : `تم رفض طلب انضمام «${courier.name}».`
      );
      window.setTimeout(() => setFeedback(null), 4000);
    } catch (err) {
      console.error('Failed to review courier request:', err);
      setErrorMsg(formatCourierActionError(err, 'تعذر حفظ قرار المراجعة حالياً.'));
    } finally {
      busyReviewRef.current = false;
      setBusyCourierReviewId(null);
    }
  }

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [confirmReleaseOrderId, setConfirmReleaseOrderId] = useState<string | null>(null);
  const [releaseOrderReason, setReleaseOrderReason] = useState('');
  const [snoozedPickupAlerts, setSnoozedPickupAlerts] = useState<Record<string, number>>({});
  const notifiedDelayKeysRef = useRef<Set<string>>(new Set());

  const hasUnreadAssignedOrders = useMemo(
    () =>
      orders.some(
        (o) => o.courierSeen === false && o.status !== 'delivered' && o.status !== 'cancelled'
      ),
    [orders]
  );

  const hasPendingPickupWork = useMemo(
    () =>
      orders.some(
        (o) =>
          (o.status === 'pending' || o.status === 'confirmed' || o.status === 'preparing') &&
          !o.pickedUpFromRestaurantAt
      ) || errandDeliveries.some((e) => e.status === 'courier_accepted'),
    [orders, errandDeliveries]
  );

  useEffect(() => {
    if (!hasUnreadAssignedOrders && !hasPendingPickupWork) return;
    const intervalMs = hasUnreadAssignedOrders ? 1000 : 15000;
    const id = window.setInterval(() => setNowMs(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [hasUnreadAssignedOrders, hasPendingPickupWork]);

  // 15-minute pickup delay alerts (orders not yet picked up from restaurant/shop + accepted errands not yet in transit)
  const overduePickupOrders = useMemo(() => {
    if (!activeCourier) return [];
    return orders
      .filter((o) => {
        if (o.assignedCourierId !== activeCourier.id) return false;
        if (o.status !== 'pending' && o.status !== 'confirmed' && o.status !== 'preparing') {
          return false;
        }
        if (o.pickedUpFromRestaurantAt) return false;
        const snoozeUntil = snoozedPickupAlerts[`order:${o.id}`] ?? 0;
        if (snoozeUntil > nowMs) return false;
        const refMs =
          extractTimestampMs(o.courierNotifiedAt) ??
          extractTimestampMs(o.updatedAt) ??
          extractTimestampMs(o.createdAt);
        return refMs !== null && nowMs - refMs >= COURIER_PICKUP_DELAY_MS;
      })
      .map((o) => {
        const refMs =
          extractTimestampMs(o.courierNotifiedAt) ??
          extractTimestampMs(o.updatedAt) ??
          extractTimestampMs(o.createdAt) ??
          nowMs;
        return {
          order: o,
          elapsedMinutes: Math.max(COURIER_PICKUP_DELAY_MINUTES, Math.floor((nowMs - refMs) / 60000)),
        };
      });
  }, [orders, activeCourier, nowMs, snoozedPickupAlerts]);

  const overduePickupErrands = useMemo(() => {
    if (!activeCourier) return [];
    return errandDeliveries
      .filter((e) => {
        if (e.assignedCourierId !== activeCourier.id) return false;
        if (e.status !== 'courier_accepted') return false;
        const snoozeUntil = snoozedPickupAlerts[`errand:${e.id}`] ?? 0;
        if (snoozeUntil > nowMs) return false;
        const refMs =
          extractTimestampMs(e.courierAcceptedAt) ??
          extractTimestampMs(e.updatedAt) ??
          extractTimestampMs(e.createdAt);
        return refMs !== null && nowMs - refMs >= COURIER_PICKUP_DELAY_MS;
      })
      .map((e) => {
        const refMs =
          extractTimestampMs(e.courierAcceptedAt) ??
          extractTimestampMs(e.updatedAt) ??
          extractTimestampMs(e.createdAt) ??
          nowMs;
        return {
          errand: e,
          elapsedMinutes: Math.max(COURIER_PICKUP_DELAY_MINUTES, Math.floor((nowMs - refMs) / 60000)),
        };
      });
  }, [errandDeliveries, activeCourier, nowMs, snoozedPickupAlerts]);

  // Browser notification when any pickup delay crosses 15 minutes
  useEffect(() => {
    if (!myCourier?.active || myCourier.id !== activeCourier?.id) return;
    const items: { key: string; title: string; body: string }[] = [
      ...overduePickupOrders.map(({ order, elapsedMinutes }) => ({
        key: `order:${order.id}`,
        title: `تنبيه تأخير استلام الأوردر #${order.orderNumber}`,
        body: `مرّ ${elapsedMinutes} دقيقة ولم تستلم الأوردر من المطعم/المحل بعد. افتح التطبيق لتأكيد الاستمرار أو إلغاء المشوار لإسناده لدليفري آخر.`,
      })),
      ...overduePickupErrands.map(({ errand, elapsedMinutes }) => ({
        key: `errand:${errand.id}`,
        title: `تنبيه تأخير مشوار سند وصلي #${errand.errandNumber}`,
        body: `مرّ ${elapsedMinutes} دقيقة منذ موافقتك دون بدء التوصيل. أكد استمرارك أو ألغِ المشوار لإسناده لمندوب آخر.`,
      })),
    ];
    for (const it of items) {
      if (notifiedDelayKeysRef.current.has(it.key)) continue;
      notifiedDelayKeysRef.current.add(it.key);
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        try {
          new Notification(it.title, { body: it.body, dir: 'rtl', lang: 'ar' });
        } catch {
          // Non-blocking notification fallback
        }
      }
    }
  }, [overduePickupOrders, overduePickupErrands, myCourier?.active, myCourier?.id, activeCourier?.id]);

  function handleContinueDelayedTrip(key: string, label: string) {
    setSnoozedPickupAlerts((prev) => ({
      ...prev,
      [key]: Date.now() + COURIER_PICKUP_DELAY_MS,
    }));
    notifiedDelayKeysRef.current.delete(key);
    setFeedback(`تم تأكيد استمرارك في ${label} — يرجى سرعة استلام الأوردر وتحديث الحالة فور التحرك.`);
    window.setTimeout(() => setFeedback(null), 4500);
  }

  async function handleReleaseStoreOrder(order: Order, customReason?: string) {
    if (!userUid || busyOrderRef.current || !activeCourier) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setErrorMsg('لا يوجد اتصال بالإنترنت حالياً. يرجى التحقق من الشبكة والمحاولة مرة أخرى.');
      return;
    }
    busyOrderRef.current = true;
    setBusyOrderId(order.id);
    setErrorMsg(null);
    setFeedback(null);
    const cleanReason = (customReason ?? '').trim().slice(0, 120);
    try {
      const releaseNote = `${POST_ACCEPT_CANCEL_PREFIX}المندوب ${activeCourier.name}${
        cleanReason ? ` (السبب: ${cleanReason})` : ''
      } — يرجى إسناد الطلب لدليفري آخر فوراً`.slice(0, 300);

      await updateDoc(doc(db, 'orders', order.id), {
        assignedCourierId: '',
        assignedCourierName: '',
        assignedCourierPhone: '',
        courierSeen: false,
        deliveryStage: order.status === 'preparing' ? 'preparing_at_restaurant' : 'confirmed',
        courierReleaseNote: releaseNote,
        updatedAt: serverTimestamp(),
      });

      if (myCourier?.active && myCourier.id === activeCourier.id) {
        try {
          await updateDoc(
            doc(db, 'couriers', myCourier.id),
            buildCourierCancelIncrementPayload(myCourier)
          );
        } catch (penaltyErr) {
          console.warn('Could not increment courier cancellation counter:', penaltyErr);
        }
      }

      void sendSanadNotification({
        recipientScope: 'store_ops',
        senderUid: userUid,
        category: 'system',
        title: `تنبيه عاجل: الدليفري ${activeCourier.name} ألغى توصيل الطلب #${order.orderNumber}`,
        body: `ألغى المندوب موافقته على المشوار${
          cleanReason ? ` (${cleanReason})` : ''
        } — يرجى فتح لوحة الطلبات وإسناد الطلب لدليفري آخر فوراً.`,
        targetPage: 'supervisor',
        targetTab: 'orders',
        refId: order.id,
      });

      setConfirmReleaseOrderId(null);
      setReleaseOrderReason('');
      setFeedback(
        `تم إلغاء موافقتك على الطلب ${order.orderNumber} وإبلاغ المشرف فوراً لإسناده لدليفري آخر (تم تسجيل الإلغاء في تقييم الشهر).`
      );
      window.setTimeout(() => setFeedback(null), 6000);
    } catch (err) {
      console.error('Failed to release store order:', err);
      setErrorMsg(formatCourierActionError(err, 'تعذر إلغاء المشوار وإعادته للمشرف حالياً.'));
    } finally {
      busyOrderRef.current = false;
      setBusyOrderId(null);
    }
  }

  async function handleAcknowledgeOrder(order: Order) {
    if (!userUid || busyOrderRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setErrorMsg('لا يوجد اتصال بالإنترنت حالياً. يرجى التحقق من الشبكة والمحاولة مرة أخرى.');
      return;
    }
    busyOrderRef.current = true;
    setBusyOrderId(order.id);
    setErrorMsg(null);
    try {
      await updateDoc(doc(db, 'orders', order.id), {
        courierSeen: true,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      console.error('Failed to acknowledge courier order:', err);
      setErrorMsg(formatCourierActionError(err, 'تعذر تأكيد استلام المهمة حالياً.'));
    } finally {
      busyOrderRef.current = false;
      setBusyOrderId(null);
    }
  }

  const [openChatOrderId, setOpenChatOrderId] = useState<string | null>(null);
  const [liveGpsActive, setLiveGpsActive] = useState(false);
  const lastBroadcastRef = useRef<{ lat: number; lng: number; timeMs: number } | null>(null);

  const activeOutForDeliveryIds = useMemo(
    () =>
      myCourier?.active
        ? orders
            .filter(
              (o) =>
                o.assignedCourierId === myCourier.id &&
                (o.status === 'out_for_delivery' ||
                  (o.status === 'preparing' && o.courierSeen === true))
            )
            .map((o) => o.id)
        : [],
    [orders, myCourier?.active, myCourier?.id]
  );
  const activeOutForDeliveryKey = activeOutForDeliveryIds.join(',');

  // Automatic throttled live GPS broadcasting while courier has active out_for_delivery orders
  useEffect(() => {
    if (!userUid || !myCourier?.active || !activeOutForDeliveryKey) {
      setLiveGpsActive(false);
      lastBroadcastRef.current = null;
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLiveGpsActive(false);
      return;
    }
    const orderIds = activeOutForDeliveryKey.split(',').filter(Boolean);
    if (orderIds.length === 0) return;

    let cancelled = false;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        if (cancelled) return;
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

        const now = Date.now();
        const prev = lastBroadcastRef.current;
        const movedKm = prev ? haversineDistanceKm({ lat: prev.lat, lng: prev.lng }, { lat, lng }) : Infinity;
        const elapsedMs = prev ? now - prev.timeMs : Infinity;

        // Throttle writes to save Firestore quota: update on first fix, >=10s with >=20m move, or >=25s keepalive
        if (prev && !(elapsedMs >= 25000 || (elapsedMs >= 10000 && movedKm >= 0.02))) {
          return;
        }
        lastBroadcastRef.current = { lat, lng, timeMs: now };
        setLiveGpsActive(true);

        orderIds.forEach((oid) => {
          void updateDoc(doc(db, 'orders', oid), {
            courierLat: lat,
            courierLng: lng,
            courierLocationUpdatedAtMs: now,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        });
      },
      () => {
        if (!cancelled) setLiveGpsActive(false);
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );

    return () => {
      cancelled = true;
      navigator.geolocation.clearWatch(watchId);
      setLiveGpsActive(false);
    };
  }, [userUid, myCourier?.active, activeOutForDeliveryKey]);

  async function handleStartDelivery(order: Order) {
    if (!userUid || busyOrderRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setErrorMsg('لا يوجد اتصال بالإنترنت حالياً. يرجى التحقق من الشبكة والمحاولة مرة أخرى.');
      return;
    }
    busyOrderRef.current = true;
    setBusyOrderId(order.id);
    setErrorMsg(null);
    try {
      const quickFix = await new Promise<{ lat: number; lng: number } | null>((resolve) => {
        if (typeof navigator === 'undefined' || !navigator.geolocation) {
          resolve(null);
          return;
        }
        const timer = window.setTimeout(() => resolve(null), 3500);
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            window.clearTimeout(timer);
            resolve({
              lat: Number(pos.coords.latitude.toFixed(6)),
              lng: Number(pos.coords.longitude.toFixed(6)),
            });
          },
          () => {
            window.clearTimeout(timer);
            resolve(null);
          },
          { enableHighAccuracy: true, timeout: 3200, maximumAge: 10000 }
        );
      });

      const payload: Record<string, unknown> = {
        status: 'out_for_delivery',
        deliveryStage: 'on_the_way_to_customer',
        pickedUpFromRestaurantAt: serverTimestamp(),
        courierSeen: true,
        updatedAt: serverTimestamp(),
      };
      if (quickFix) {
        const now = Date.now();
        payload.courierLat = quickFix.lat;
        payload.courierLng = quickFix.lng;
        payload.courierLocationUpdatedAtMs = now;
        lastBroadcastRef.current = { lat: quickFix.lat, lng: quickFix.lng, timeMs: now };
      }

      await updateDoc(doc(db, 'orders', order.id), payload);
      void syncMerchantOrdersStatus(order.id, order.items, 'out_for_delivery');
      if (order.customerId) {
        void sendSanadNotification({
          recipientUid: order.customerId,
          senderUid: userUid,
          category: 'system',
          title: `استلم المندوب أوردرك #${order.orderNumber} وجاري التوصيل إليك الآن`,
          body: `المندوب ${activeCourier?.name || 'دليفري سند'} استلم الأوردر من المطعم وهو في طريقه إليك الآن — تابعه مباشرة على الخريطة.`,
          targetPage: 'track',
          refId: order.id,
        });
      }
      setFeedback(
        `تم تحديث الطلب ${order.orderNumber} إلى «تم استلام الأوردر وجاري التوصيل للعميل» وبدأ التتبع المباشر على الخريطة ✓`
      );
      window.setTimeout(() => setFeedback(null), 4000);
    } catch (err) {
      console.error('Failed to start delivery:', err);
      setErrorMsg(formatCourierActionError(err, 'تعذر بدء التوصيل حالياً. يرجى المحاولة مرة أخرى.'));
    } finally {
      busyOrderRef.current = false;
      setBusyOrderId(null);
    }
  }

  async function handleConfirmDelivered(order: Order) {
    if (!userUid || busyOrderRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setErrorMsg('لا يوجد اتصال بالإنترنت حالياً. يرجى التحقق من الشبكة والمحاولة مرة أخرى.');
      return;
    }
    busyOrderRef.current = true;
    setBusyOrderId(order.id);
    setErrorMsg(null);
    try {
      const isCod = order.paymentMethod === 'cod';
      await updateDoc(doc(db, 'orders', order.id), {
        status: 'delivered',
        deliveryStage: 'delivered',
        deliveredAt: serverTimestamp(),
        codCollected: isCod,
        courierSeen: true,
        updatedAt: serverTimestamp(),
      });
      void syncMerchantOrdersStatus(order.id, order.items, 'delivered');
      if (order.customerId) {
        void sendSanadNotification({
          recipientUid: order.customerId,
          senderUid: userUid,
          category: 'system',
          title: `تم تسليم أوردرك #${order.orderNumber} بنجاح ✓`,
          body: `تم تسليم طلبك بواسطة المندوب ${activeCourier?.name || 'دليفري سند'}. يسعدنا تقييمك لخدمة التوصيل!`,
          targetPage: 'track',
          refId: order.id,
        });
      }
      setConfirmDeliverOrderId(null);
      const ownership = resolveCourierOwnership(activeCourier?.vehicleOwnership);
      const split = calculateCourierTripSplit(order.codShippingFee ?? 0, ownership);
      const bucket = resolveCourierPaymentBucket(order.paymentMethod, order.transferChannel);
      setSelectedDateKey(toLocalDateKey(new Date()));
      setCompletedTripSummary({
        kind: 'order',
        referenceNumber: order.orderNumber,
        customerName: order.customerName,
        paymentBucket: bucket,
        paymentLabelAr: COURIER_PAYMENT_BUCKET_LABELS[bucket].labelAr,
        cashCollectedInHandEgp: isCod ? order.finalTotal : 0,
        orderTotalEgp: order.finalTotal,
        tripFeeEgp: split.tripFeeEgp,
        courierPercent: split.courierPercent,
        companyPercent: split.companyPercent,
        courierNetEgp: split.courierNetEgp,
        companyCommissionEgp: split.companyCommissionEgp,
        ownershipLabelAr: COURIER_OWNERSHIP_META[ownership].shortLabelAr,
      });
      setFeedback(
        `تم تأكيد تسليم الطلب ${order.orderNumber} — صافيك من المشوار (${split.courierPercent}%): ${formatEGP(split.courierNetEgp)} | عمولة سند (${split.companyPercent}%): ${formatEGP(split.companyCommissionEgp)} ✓`
      );
      window.setTimeout(() => setFeedback(null), 5000);
    } catch (err) {
      console.error('Failed to confirm delivered:', err);
      setErrorMsg(formatCourierActionError(err, 'تعذر تأكيد التسليم حالياً. يرجى المحاولة مرة أخرى.'));
    } finally {
      busyOrderRef.current = false;
      setBusyOrderId(null);
    }
  }

  async function handleToggleOnlineStatus() {
    if (!myCourier?.active) return;
    setUpdatingTracking(true);
    setErrorMsg(null);
    try {
      const nextOnline = !myCourier.isOnline;
      await updateDoc(doc(db, 'couriers', myCourier.id), {
        isOnline: nextOnline,
        updatedAt: serverTimestamp(),
      });
      setFeedback(
        nextOnline
          ? 'تم تفعيل وضع «متصل ومتاح للتوصيل» — يظهر الآن لمشرف الدليفري ✓'
          : 'تم تحويل حالتك إلى «غير متصل».'
      );
      window.setTimeout(() => setFeedback(null), 3500);
    } catch (err) {
      setErrorMsg('تعذر تحديث حالة الاتصال حالياً.');
      handleFirestoreError(err, OperationType.UPDATE, `couriers/${myCourier.id}`);
    } finally {
      setUpdatingTracking(false);
    }
  }

  async function handleShareLiveGps() {
    if (!myCourier?.active) return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setErrorMsg('المتصفح لا يدعم تحديد الموقع الجغرافي GPS.');
      return;
    }
    setUpdatingTracking(true);
    setErrorMsg(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const lat = Number(pos.coords.latitude.toFixed(6));
          const lng = Number(pos.coords.longitude.toFixed(6));
          const now = Date.now();
          await updateDoc(doc(db, 'couriers', myCourier.id), {
            lastLat: lat,
            lastLng: lng,
            lastLocationAt: serverTimestamp(),
            isOnline: true,
            updatedAt: serverTimestamp(),
          });
          // Also push immediate GPS ping onto any active out_for_delivery orders so customers see live movement right away
          activeOutForDeliveryIds.forEach((oid) => {
            void updateDoc(doc(db, 'orders', oid), {
              courierLat: lat,
              courierLng: lng,
              courierLocationUpdatedAtMs: now,
              updatedAt: serverTimestamp(),
            }).catch(() => {});
          });
          lastBroadcastRef.current = { lat, lng, timeMs: now };
          setFeedback('تم إرسال موقعك المباشر (GPS) للمشرف والعملاء بنجاح ✓');
          window.setTimeout(() => setFeedback(null), 4000);
        } catch (err) {
          setErrorMsg('تعذر حفظ موقعك المباشر.');
          handleFirestoreError(err, OperationType.UPDATE, `couriers/${myCourier.id}`);
        } finally {
          setUpdatingTracking(false);
        }
      },
      () => {
        setErrorMsg('يرجى السماح بالوصول إلى الموقع الجغرافي من إعدادات الجهاز.');
        setUpdatingTracking(false);
      },
      { enableHighAccuracy: true, timeout: 12000 }
    );
  }

  async function handleSubmitLeaveRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!userUid || !myCourier?.active) return;
    const daysNum = Math.floor(Number(leaveDays));
    if (!leaveStartDate || !Number.isFinite(daysNum) || daysNum < 1 || daysNum > 60) {
      setErrorMsg('يرجى تحديد تاريخ البدء وعدد أيام الإجازة بشكل صحيح (1 إلى 60 يوم).');
      return;
    }
    const id = `clv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setSubmittingLeave(true);
    setErrorMsg(null);
    try {
      await setDoc(doc(db, 'courierLeaveRequests', id), {
        courierId: myCourier.id,
        courierUid: userUid,
        courierName: myCourier.name.slice(0, 120),
        courierEmail: myCourier.email.slice(0, 160),
        courierPhone: myCourier.phone.slice(0, 25),
        leaveType,
        startDate: leaveStartDate,
        durationDays: daysNum,
        reason: leaveReason.trim().slice(0, 600),
        status: 'pending',
        decisionNote: '',
        reviewedByUid: '',
        reviewedByName: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setLeaveReason('');
      setLeaveDays('1');
      setFeedback('تم رفع طلب الإجازة لمشرف قسم الدليفري بنجاح — سيصلك الرد هنا فور مراجعته ✓');
      window.setTimeout(() => setFeedback(null), 4500);
    } catch (err) {
      setErrorMsg('تعذر رفع طلب الإجازة حالياً.');
      handleFirestoreError(err, OperationType.CREATE, `courierLeaveRequests/${id}`);
    } finally {
      setSubmittingLeave(false);
    }
  }

  if (!myCourierLoaded && !isSupervisor) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
        جاري تحميل بيانات حساب المندوب...
      </div>
    );
  }

  // Reusable Pending Courier Requests Card for Supervisors / Site Owner
  const supervisorPendingRequestsCard = isSupervisor && pendingCourierRequests.length > 0 && (
    <div className="bg-amber-50/80 border border-amber-300 rounded-2xl p-5 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-[#C86D24] text-white flex items-center justify-center shrink-0">
            <Bike className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display text-base font-bold text-[#13202C]">
              طلبات الانضمام الجديدة لمناديب التوصيل ({pendingCourierRequests.length})
            </h2>
            <p className="text-xs text-slate-600">
              راجع بيانات المتقدمين واضغط «قبول وتفعيل» لفتح حساب المندوب لهم فوراً
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {pendingCourierRequests.map((req) => (
          <div
            key={req.id}
            className="bg-white border border-amber-200 rounded-xl p-4 flex flex-col justify-between gap-3"
          >
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-display text-sm font-extrabold text-[#13202C]">
                  {req.name}
                </span>
                {req.vehicleType && (
                  <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-50 text-[#9A4E12] border border-amber-200">
                    {COURIER_VEHICLE_LABELS[req.vehicleType] || req.vehicleType}
                  </span>
                )}
              </div>
              <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-1">
                <a
                  href={`tel:${req.phone}`}
                  dir="ltr"
                  className="font-mono-nums font-bold text-[#13202C] hover:text-[#C86D24]"
                >
                  {req.phone}
                </a>
                <span dir="ltr" className="text-[11px] text-slate-500">
                  {req.email}
                </span>
              </div>
              {req.zone && (
                <div className="text-xs text-slate-700">
                  <strong>نطاق العمل:</strong> {req.zone}
                </div>
              )}
              {req.notes && (
                <p className="text-[11px] text-slate-500 bg-slate-50 rounded-lg p-2">
                  {req.notes}
                </p>
              )}
            </div>

            <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={busyCourierReviewId === req.id}
                onClick={() => handleReviewCourierRequest(req, true)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50 transition-colors cursor-pointer"
              >
                <UserCheck className="w-3.5 h-3.5" />
                <span>قبول وتفعيل</span>
              </button>
              <button
                type="button"
                disabled={busyCourierReviewId === req.id}
                onClick={() => handleReviewCourierRequest(req, false)}
                className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold disabled:opacity-50 transition-colors cursor-pointer"
              >
                <XCircle className="w-3.5 h-3.5" />
                <span>رفض</span>
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  // NON-ACTIVE COURIER VIEWS: Join-As-Courier Form, Pending Status, Rejected Status, Paused Status, or Supervisor Empty State
  if (!activeCourier) {
    // Supervisor with no approved couriers yet
    if (isSupervisor) {
      return (
        <div className="space-y-6">
          {errorMsg && (
            <div
              role="alert"
              className="bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold rounded-xl px-4 py-3 flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{errorMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                className="text-rose-600 hover:text-rose-800 text-xs font-bold cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          )}
          {feedback && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold rounded-xl px-4 py-3">
              {feedback}
            </div>
          )}
          {supervisorPendingRequestsCard}
          <div className="max-w-xl mx-auto bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-50 border border-amber-200 text-[#C86D24] flex items-center justify-center">
              <Bike className="w-7 h-7" />
            </div>
            <h1 className="font-display text-xl font-bold text-[#13202C]">
              حساب مندوب التوصيل
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              لا يوجد مناديب توصيل مفعّلون حالياً. يمكنك قبول طلبات الانضمام أعلاه أو إضافة مناديب التوصيل مباشرة من لوحة صاحب الموقع.
            </p>
            <button
              type="button"
              onClick={onBack}
              className="px-5 py-2.5 bg-[#13202C] text-white text-xs font-bold rounded-lg hover:bg-[#C86D24] transition-colors cursor-pointer"
            >
              العودة للمتجر
            </button>
          </div>
        </div>
      );
    }

    // Regular user: Pending Application Status
    if (myCourier?.status === 'pending') {
      return (
        <div className="max-w-2xl mx-auto bg-white border border-amber-200 rounded-2xl p-6 sm:p-8 space-y-5">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-xl bg-amber-50 border border-amber-200 text-[#C86D24] flex items-center justify-center shrink-0">
              <Clock className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h1 className="font-display text-xl font-extrabold text-[#13202C]">
                طلب انضمامك كمندوب توصيل قيد المراجعة ✓
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                استلمت إدارة شركة سند طلبك بنجاح. بمجرد الموافقة وتفعيل الحساب سيظهر لك «حساب المندوب» تلقائياً هنا لاستلام الطلبات اليومية.
              </p>
            </div>
          </div>

          <div className="bg-[#F8F9FA] border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <span className="text-slate-500">الاسم:</span>{' '}
              <strong className="text-[#13202C]">{myCourier.name}</strong>
            </div>
            <div>
              <span className="text-slate-500">رقم الهاتف:</span>{' '}
              <strong className="font-mono-nums text-[#13202C]" dir="ltr">
                {myCourier.phone}
              </strong>
            </div>
            <div>
              <span className="text-slate-500">نطاق التوصيل:</span>{' '}
              <strong className="text-[#13202C]">{myCourier.zone || 'غير محدد'}</strong>
            </div>
            <div>
              <span className="text-slate-500">وسيلة التوصيل:</span>{' '}
              <strong className="text-[#13202C]">
                {myCourier.vehicleType ? COURIER_VEHICLE_LABELS[myCourier.vehicleType] : 'غير محدد'}
              </strong>
            </div>
          </div>

          <div className="flex items-center justify-end">
            <button
              type="button"
              onClick={onBack}
              className="px-5 py-2.5 bg-[#13202C] text-white text-xs font-bold rounded-lg hover:bg-[#C86D24] transition-colors cursor-pointer"
            >
              العودة للمتجر
            </button>
          </div>
        </div>
      );
    }

    // Regular user: Temporarily Paused Courier Account
    if (myCourier && !myCourier.active && (!myCourier.status || myCourier.status === 'approved')) {
      return (
        <div className="max-w-xl mx-auto bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-50 border border-amber-200 text-[#C86D24] flex items-center justify-center">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <h1 className="font-display text-xl font-bold text-[#13202C]">
            حساب المندوب موقوف مؤقتاً
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            تم إيقاف حساب المندوب الخاص بك مؤقتاً من قِبل الإدارة. يرجى التواصل مع مشرفي شركة سند لإعادة التفعيل.
          </p>
          <button
            type="button"
            onClick={onBack}
            className="px-5 py-2.5 bg-[#13202C] text-white text-xs font-bold rounded-lg hover:bg-[#C86D24] transition-colors cursor-pointer"
          >
            العودة للمتجر
          </button>
        </div>
      );
    }

    // Regular user: Rejected Application Notice (with option to edit & resubmit)
    if (myCourier?.status === 'rejected' && !resubmitMode) {
      return (
        <div className="max-w-xl mx-auto bg-white border border-rose-200 rounded-2xl p-8 text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center">
            <XCircle className="w-7 h-7" />
          </div>
          <h1 className="font-display text-xl font-bold text-[#13202C]">
            لم يتم قبول طلب الانضمام السابق
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            يمكنك تحديث بياناتك (رقم الهاتف أو نطاق العمل أو وسيلة التوصيل) وإعادة إرسال الطلب للمراجعة مرة أخرى.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setApplyName(myCourier.name || '');
                setApplyPhone(myCourier.phone || '');
                setApplyZone(myCourier.zone || '');
                setApplyVehicle(myCourier.vehicleType || 'motorcycle');
                setApplyNotes(myCourier.notes || '');
                setResubmitMode(true);
              }}
              className="px-5 py-2.5 bg-[#C86D24] hover:bg-[#AE5D1D] text-white text-xs font-bold rounded-lg transition-colors cursor-pointer"
            >
              تعديل البيانات وإعادة التقديم
            </button>
            <button
              type="button"
              onClick={onBack}
              className="px-5 py-2.5 bg-slate-100 hover:bg-slate-200 text-[#13202C] text-xs font-bold rounded-lg transition-colors cursor-pointer"
            >
              العودة للمتجر
            </button>
          </div>
        </div>
      );
    }

    // Join as Delivery Courier Onboarding & Application Form
    return (
      <div className="max-w-3xl mx-auto space-y-6">
        {/* Hero Banner */}
        <div className="bg-gradient-to-l from-[#13202C] to-[#1D3244] text-white rounded-2xl p-6 sm:p-7 space-y-4">
          <div className="flex items-start gap-4">
            <div className="w-13 h-13 rounded-2xl bg-[#C86D24] text-white flex items-center justify-center shrink-0 shadow-sm">
              <Bike className="w-7 h-7" />
            </div>
            <div className="space-y-1.5">
              <h1 className="font-display text-xl sm:text-2xl font-extrabold">
                انضم كمندوب توصيل في منصة سند
              </h1>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                انضم لفريق توصيل شركة سند وابدأ بتوصيل طلبات موظفي الشركات المتعاقدة مع متابعة فورية للعناوين على خرائط جوجل وكشف عهدة يومي واضح ومنظم.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <div className="bg-white/10 border border-white/10 rounded-xl p-3 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#FCD34D]">
                <Truck className="w-4 h-4" />
                <span>طلبات مستمرة يومياً</span>
              </div>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                استلم الطلبات المسندة إليك مباشرة بتفاصيل العميل والمنتجات.
              </p>
            </div>
            <div className="bg-white/10 border border-white/10 rounded-xl p-3 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#FCD34D]">
                <Navigation className="w-4 h-4" />
                <span>خرائط وواتساب بضغطة زر</span>
              </div>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                افتح عنوان التوصيل على خرائط جوجل وتواصل مع العميل فوراً.
              </p>
            </div>
            <div className="bg-white/10 border border-white/10 rounded-xl p-3 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#FCD34D]">
                <Wallet className="w-4 h-4" />
                <span>كشف عهدة يومي دقيق</span>
              </div>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                حساب تلقائي للنقدية المحصّلة عند الاستلام وتفريق واضح للطلبات الآجلة.
              </p>
            </div>
          </div>
        </div>

        {/* Application Card */}
        {!userUid || !userEmail ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 text-center space-y-4">
            <h2 className="font-display text-lg font-bold text-[#13202C]">
              سجّل دخولك أولاً لتقديم طلب الانضمام كمندوب توصيل
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
              نستخدم حساب جوجل الموثّق الخاص بك لربط حساب المندوب ومتابعة حالة طلبك وتفعيله فور موافقة الإدارة.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => onRequestAuth?.()}
                className="px-6 py-2.5 bg-[#C86D24] hover:bg-[#AE5D1D] text-white text-xs sm:text-sm font-bold rounded-xl transition-colors cursor-pointer"
              >
                تسجيل الدخول والتقديم الآن
              </button>
              <button
                type="button"
                onClick={onBack}
                className="px-5 py-2.5 bg-slate-100 hover:bg-slate-200 text-[#13202C] text-xs sm:text-sm font-bold rounded-xl transition-colors cursor-pointer"
              >
                العودة للمتجر
              </button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleSubmitCourierApplication}
            className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4"
          >
            <div>
              <h2 className="font-display text-base sm:text-lg font-bold text-[#13202C]">
                بيانات طلب الانضمام كمندوب توصيل
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                أكمل البيانات التالية وسيتواصل معك فريق تشغيل سند لتفعيل حسابك.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  الاسم الكامل *
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={applyName}
                  onChange={(e) => setApplyName(e.target.value)}
                  placeholder="مثال: كريم سامي محمد"
                  className="w-full text-sm px-3.5 py-2.5 bg-[#F8F9FA] border border-slate-200 rounded-xl focus:outline-none focus:border-[#C86D24]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  رقم الهاتف / الواتساب *
                </label>
                <input
                  type="tel"
                  required
                  minLength={8}
                  maxLength={25}
                  value={applyPhone}
                  onChange={(e) => setApplyPhone(e.target.value)}
                  placeholder="01012345678"
                  dir="ltr"
                  className="w-full text-sm text-right px-3.5 py-2.5 bg-[#F8F9FA] border border-slate-200 rounded-xl focus:outline-none focus:border-[#C86D24]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  البريد الإلكتروني (مربوط بحسابك)
                </label>
                <input
                  type="email"
                  readOnly
                  value={userEmail}
                  dir="ltr"
                  className="w-full text-sm text-right px-3.5 py-2.5 bg-slate-100 border border-slate-200 rounded-xl text-slate-500 cursor-not-allowed"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  وسيلة التوصيل *
                </label>
                <select
                  value={applyVehicle}
                  onChange={(e) => setApplyVehicle(e.target.value as CourierVehicleType)}
                  className="w-full text-sm px-3.5 py-2.5 bg-[#F8F9FA] border border-slate-200 rounded-xl focus:outline-none focus:border-[#C86D24] cursor-pointer"
                >
                  {VEHICLE_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {COURIER_VEHICLE_LABELS[opt]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  نظام العمل وملكية المركبة (يحدد نسبة المشوار تلقائياً) *
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {(
                    [
                      {
                        id: 'own_vehicle' as CourierVehicleOwnership,
                        title: 'صاحب الموتوسيكل / مركبة خاصة',
                        sub: 'نسبتك 75% من المشوار · عمولة شركة سند 25%',
                      },
                      {
                        id: 'company_vehicle' as CourierVehicleOwnership,
                        title: 'معيّن على تروسيكل / مركبة الشركة',
                        sub: 'نسبتك 25% من المشوار · نصيب شركة سند 75%',
                      },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setApplyVehicleOwnership(opt.id)}
                      className={`p-3 rounded-xl border text-right transition-all cursor-pointer ${
                        applyVehicleOwnership === opt.id
                          ? 'bg-amber-50 border-[#C86D24] ring-1 ring-[#C86D24]'
                          : 'bg-[#F8F9FA] border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="text-xs font-extrabold text-[#13202C]">{opt.title}</div>
                      <div className="text-[11px] font-bold text-[#9A4E12] mt-0.5">{opt.sub}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  نطاق / مناطق التوصيل المفضلة *
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={applyZone}
                  onChange={(e) => setApplyZone(e.target.value)}
                  placeholder="مثال: مدينة نصر، مصر الجديدة، التجمع الخامس، المعادي..."
                  className="w-full text-sm px-3.5 py-2.5 bg-[#F8F9FA] border border-slate-200 rounded-xl focus:outline-none focus:border-[#C86D24]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  ملاحظات إضافية أو خبرة سابقة (اختياري)
                </label>
                <textarea
                  rows={3}
                  maxLength={400}
                  value={applyNotes}
                  onChange={(e) => setApplyNotes(e.target.value)}
                  placeholder="اكتب أوقات التفرغ المتاحة أو أي ملاحظات تود مشاركتها مع الإدارة..."
                  className="w-full text-sm px-3.5 py-2.5 bg-[#F8F9FA] border border-slate-200 rounded-xl focus:outline-none focus:border-[#C86D24] resize-none"
                />
              </div>

              <div className="sm:col-span-2">
                <NationalIdPhotoUploader
                  frontImageUrl={applyIdFront}
                  backImageUrl={applyIdBack}
                  onChangeFront={setApplyIdFront}
                  onChangeBack={setApplyIdBack}
                  storageFolder="courier_ids"
                  disabled={submittingApp}
                />
              </div>
            </div>

            {applyError && (
              <div className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-4 py-3">
                {applyError}
              </div>
            )}
            {applySuccess && (
              <div className="text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3">
                {applySuccess}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={onBack}
                className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-[#13202C] text-xs font-bold rounded-xl transition-colors cursor-pointer"
              >
                العودة للمتجر
              </button>
              <button
                type="submit"
                disabled={submittingApp}
                className="inline-flex items-center gap-2 px-6 py-2.5 bg-[#C86D24] hover:bg-[#AE5D1D] text-white text-xs sm:text-sm font-bold rounded-xl disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>{submittingApp ? 'جاري إرسال الطلب...' : 'إرسال طلب الانضمام كمندوب توصيل'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    );
  }

  const todayKey = toLocalDateKey(new Date());
  const custodyWaUrl = buildWhatsAppUrl(
    '',
    buildCourierCustodyWhatsAppMessage({
      courierName: activeCourier.name,
      dateLabel: formatDateHeadingAr(selectedDateKey),
      deliveredCount: dailyCustody.dayDelivered.length,
      codOrdersCount: dailyCustody.codOrders.length,
      codTotalCollected: dailyCustody.codTotalCollected,
      deferredOrdersCount: dailyCustody.deferredOrders.length,
      activeCount: activeDeliveries.length,
    })
  );

  return (
    <div className="space-y-6">
      {/* Supervisor Pending Applications Banner (if any) */}
      {supervisorPendingRequestsCard}

      {/* Header Banner */}
      <div className="bg-gradient-to-l from-[#13202C] to-[#1D3244] text-white rounded-2xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-xl bg-[#C86D24] text-white flex items-center justify-center shrink-0 shadow-sm">
            <Truck className="w-6 h-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-xl sm:text-2xl font-extrabold">
                حساب مندوب التوصيل — {activeCourier.name}
              </h1>
              {activeCourier.zone && (
                <span className="px-2.5 py-0.5 rounded-md bg-white/15 text-[#FCD34D] text-[11px] font-bold">
                  نطاق: {activeCourier.zone}
                </span>
              )}
              <span className="px-2.5 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-300/40 text-emerald-200 text-[11px] font-extrabold">
                {activeCourierOwnershipMeta.shortLabelAr}
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-amber-400/20 border border-amber-300/40 text-[#FCD34D] text-[11px] font-bold">
                <Star className="w-3.5 h-3.5 fill-[#FCD34D] text-[#FCD34D]" />
                {ratingStats.count > 0 || ratingStats.monthlyCancels > 0 ? (
                  <span className="font-mono-nums">
                    {ratingStats.avg.toFixed(1)}
                    {ratingStats.count > 0 ? ` (${ratingStats.count} تقييم)` : ''}
                  </span>
                ) : (
                  <span>لا توجد تقييمات بعد</span>
                )}
              </span>
              {ratingStats.monthlyCancels > 0 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-rose-500/25 border border-rose-300/50 text-rose-100 text-[11px] font-bold">
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-200" />
                  <span>إلغاءات هذا الشهر: {ratingStats.monthlyCancels}</span>
                </span>
              )}
              {isTopRatedCourier(ratingStats) && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-gradient-to-l from-amber-400 to-yellow-300 text-[#13202C] text-[11px] font-extrabold shadow-xs">
                  <Award className="w-3.5 h-3.5 text-[#9A4E12]" />
                  <span>مندوب مميّز ★</span>
                </span>
              )}
            </div>
            <p className="text-xs text-slate-300 mt-1">
              نظام حسابك الحالي: {activeCourierOwnershipMeta.labelAr} — مع تفصيل تلقائي للنقدي اللي في إيدك والمدفوع إنستا باي وفودافون كاش.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <StaffTrainingGuideButton
            initialGuideId="courier"
            allowedGuideIds={['courier']}
            canBrowseAllGuides={isSupervisor}
            variant="dark"
            label="دليل المندوب (صوت وفيديو)"
          />

          {/* Supervisor/Owner Courier Preview Switcher */}
          {isSupervisor && approvedCouriers.length > 0 && (
            <div className="flex items-center gap-2 bg-white/10 border border-white/15 rounded-xl px-3 py-2 shrink-0">
              <span className="text-[11px] text-slate-200 whitespace-nowrap">معاينة مندوب:</span>
              <select
                value={previewCourierId}
                onChange={(e) => setPreviewCourierId(e.target.value)}
                className="bg-transparent text-xs font-bold text-white focus:outline-none cursor-pointer"
              >
                {approvedCouriers.map((c) => (
                  <option key={c.id} value={c.id} className="text-[#13202C] bg-white">
                    {c.name} {c.zone ? `(${c.zone})` : ''} {!c.active ? '[موقوف]' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {/* Courier Live Tracking & Availability Bar */}
      {myCourier?.active && activeCourier.id === myCourier.id && (
        <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs">
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                myCourier.isOnline ? 'bg-emerald-500' : 'bg-slate-400'
              }`}
            />
            <div>
              <div className="font-bold text-[#13202C]">
                {myCourier.isOnline ? 'أنت متصل الآن ومتاح لاستقبال الطلبات' : 'حالتك غير متصل حالياً'}
              </div>
              <div className="text-[11px] text-slate-500">
                {typeof myCourier.lastLat === 'number'
                  ? `آخر تحديث موقع GPS: ${formatTimeAr(myCourier.lastLocationAt)}`
                  : 'شارك موقعك المباشر ليتمكن مشرف قسم الدليفري من توجيه أقرب المشاوير إليك'}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={updatingTracking}
              onClick={() => void handleToggleOnlineStatus()}
              className={`px-3 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer disabled:opacity-50 ${
                myCourier.isOnline
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                  : 'bg-[#13202C] text-white border-[#13202C] hover:bg-[#C86D24]'
              }`}
            >
              {myCourier.isOnline ? 'تحويل لغير متصل' : 'تفعيل وضع متصل'}
            </button>
            <button
              type="button"
              disabled={updatingTracking}
              onClick={() => void handleShareLiveGps()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#C86D24] hover:bg-[#AE5D1D] text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
            >
              <LocateFixed className={`w-3.5 h-3.5 ${updatingTracking ? 'animate-spin' : ''}`} />
              <span>تحديث موقعي للمشرف (GPS)</span>
            </button>
          </div>
        </div>
      )}

      {/* Quick KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>قيد التوصيل / مُسلّم اليوم</span>
            <Truck className="w-4 h-4 text-[#C86D24]" />
          </div>
          <div className="font-mono-nums text-2xl font-extrabold text-[#13202C] mt-1">
            {activeDeliveries.length + activeErrands.length}{' '}
            <span className="text-sm font-bold text-emerald-700">
              / {dailyCustody.totalTripsCount}
            </span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            نشط الآن / مُسلّم {selectedDateKey === todayKey ? 'اليوم' : selectedDateKey}
          </div>
        </div>

        <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-emerald-900 font-bold">
            <span>مبلغك الصافي ({activeCourierOwnershipMeta.courierPercent}%)</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="font-mono-nums text-2xl font-extrabold text-emerald-700 mt-1">
            {formatEGP(dailyCustody.courierNetTotal)}
          </div>
          <div className="text-[11px] text-emerald-800 mt-0.5">
            من إجمالي مشاوير: {formatEGP(dailyCustody.totalTripFees)}
          </div>
        </div>

        <div className="bg-rose-50/70 border border-rose-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-rose-900 font-bold">
            <span>عمولة شركة سند ({activeCourierOwnershipMeta.companyPercent}%)</span>
            <Banknote className="w-4 h-4 text-rose-600" />
          </div>
          <div className="font-mono-nums text-2xl font-extrabold text-rose-700 mt-1">
            {formatEGP(dailyCustody.companyCommissionTotal)}
          </div>
          <div className="text-[11px] text-rose-800 mt-0.5">
            نصيب الشركة من مشاوير اليوم
          </div>
        </div>

        <div className="bg-gradient-to-br from-[#13202C] to-[#1D3143] text-white rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-300">
            <span>النقدي (الكاش) اللي في إيدك</span>
            <Wallet className="w-4 h-4 text-[#F59E0B]" />
          </div>
          <div className="font-mono-nums text-2xl font-extrabold text-[#F59E0B] mt-1">
            {formatEGP(dailyCustody.cashInHandTotal)}
          </div>
          <div className="text-[11px] text-slate-300 mt-0.5">
            إنستا باي: {formatEGP(dailyCustody.instapayTotal)} · فودافون كاش:{' '}
            {formatEGP(dailyCustody.vodafoneCashTotal)}
          </div>
        </div>

        <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-4 col-span-2 lg:col-span-1">
          <div className="flex items-center justify-between text-xs text-[#9A4E12] font-semibold">
            <span>التقييم والالتزام</span>
            <Star className="w-4 h-4 text-amber-500 fill-amber-400" />
          </div>
          <div className="font-mono-nums text-2xl font-extrabold text-[#13202C] mt-1">
            {ratingStats.count > 0 || ratingStats.monthlyCancels > 0
              ? `${ratingStats.avg.toFixed(1)} / 5`
              : '—'}
          </div>
          <div className="text-[11px] text-slate-600 mt-0.5 space-y-0.5">
            <div>
              {ratingStats.count > 0
                ? `من إجمالي ${ratingStats.count} تقييم عميل`
                : 'سيظهر فور تقييم العملاء'}
            </div>
            {ratingStats.monthlyCancels > 0 && (
              <div className="text-rose-700 font-bold">
                إلغاءات الشهر: {ratingStats.monthlyCancels} (خصم −{ratingStats.penalty.toFixed(2)}★)
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Urgent 15-Minute Pickup Delay Alert Banner */}
      {(overduePickupOrders.length > 0 || overduePickupErrands.length > 0) && (
        <div
          role="alert"
          className="rounded-2xl border-2 border-rose-400 bg-gradient-to-l from-rose-50 via-amber-50 to-white p-4 sm:p-5 space-y-3 shadow-sm print:hidden"
        >
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0 animate-pulse">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="space-y-0.5">
              <h2 className="font-display text-sm sm:text-base font-extrabold text-rose-900">
                تنبيه تأخير استلام الأوردر (+{COURIER_PICKUP_DELAY_MINUTES} دقيقة)
              </h2>
              <p className="text-xs text-rose-800 leading-relaxed">
                تأخرت أكثر من ربع ساعة عن استلام الأوردر من المطعم أو المحل. يرجى التأكيد فوراً هل ستكمل المشوار أم تلغيه لإسناده لدليفري آخر حتى لا يتأخر العميل (إلغاء المشوار بعد الموافقة يخفض التقييم تدريجياً ويظهر للمشرف في تقييم آخر الشهر).
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            {overduePickupOrders.map(({ order, elapsedMinutes }) => {
              const pickupGroups = getOrderPickupGroups(order);
              const shopNames = pickupGroups.map((g) => g.shopName).join('، ') || 'المطعم / المحل';
              return (
                <div
                  key={`overdue-ord-${order.id}`}
                  className="bg-white border border-rose-200 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-nums font-extrabold text-[#13202C]">
                        طلب #{order.orderNumber}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 font-bold text-[11px]">
                        متأخر {elapsedMinutes} دقيقة عن الاستلام
                      </span>
                    </div>
                    <div className="text-slate-600">
                      الاستلام من: <strong className="text-[#13202C]">{shopNames}</strong> · العميل:{' '}
                      <strong>{order.customerName}</strong>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busyOrderId === order.id}
                      onClick={() =>
                        handleContinueDelayedTrip(`order:${order.id}`, `الطلب #${order.orderNumber}`)
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer transition-colors disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>موافق — مستمر في المشوار</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyOrderId === order.id}
                      onClick={() =>
                        void handleReleaseStoreOrder(
                          order,
                          `تأخير أكثر من ${COURIER_PICKUP_DELAY_MINUTES} دقيقة عن الاستلام`
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer transition-colors disabled:opacity-50"
                    >
                      <XCircle className="w-4 h-4" />
                      <span>إلغاء المشوار لإسناده لدليفري آخر</span>
                    </button>
                  </div>
                </div>
              );
            })}

            {overduePickupErrands.map(({ errand, elapsedMinutes }) => (
              <div
                key={`overdue-err-${errand.id}`}
                className="bg-white border border-rose-200 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono-nums font-extrabold text-[#13202C]">
                      سند وصلي #{errand.errandNumber}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 font-bold text-[11px]">
                      متأخر {elapsedMinutes} دقيقة عن التحرك
                    </span>
                  </div>
                  <div className="text-slate-600">
                    المستلم: <strong className="text-[#13202C]">{errand.recipientName}</strong> ·{' '}
                    {errand.recipientAddress}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busyErrandId === errand.id}
                    onClick={() =>
                      handleContinueDelayedTrip(`errand:${errand.id}`, `مشوار وصلي #${errand.errandNumber}`)
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer transition-colors disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>موافق — مستمر في المشوار</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyErrandId === errand.id}
                    onClick={() =>
                      void handleDeclineErrand(
                        errand,
                        `تأخير أكثر من ${COURIER_PICKUP_DELAY_MINUTES} دقيقة بعد الموافقة`
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer transition-colors disabled:opacity-50"
                  >
                    <XCircle className="w-4 h-4" />
                    <span>إلغاء المشوار لإسناده لدليفري آخر</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Mode Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3 print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('deliveries')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
              activeTab === 'deliveries'
                ? 'bg-[#13202C] text-white shadow-xs'
                : 'bg-white border border-slate-200 text-slate-700 hover:border-[#C86D24]'
            }`}
          >
            <Package className="w-4 h-4 text-[#F59E0B]" />
            <span>الطلبات المسندة للتوصيل ({activeDeliveries.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('errands')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
              activeTab === 'errands'
                ? 'bg-[#C86D24] text-white shadow-xs'
                : pendingApprovalErrands.length > 0
                  ? 'bg-rose-50 border border-rose-300 text-rose-800 hover:bg-rose-100'
                  : 'bg-white border border-slate-200 text-slate-700 hover:border-[#C86D24]'
            }`}
          >
            <Bike className="w-4 h-4" />
            <span>سند وصلي طلب ({activeErrands.length})</span>
            {pendingApprovalErrands.length > 0 && (
              <span className="font-mono-nums px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-extrabold leading-none">
                {pendingApprovalErrands.length} جديد
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('custody')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
              activeTab === 'custody'
                ? 'bg-[#13202C] text-white shadow-xs'
                : 'bg-white border border-slate-200 text-slate-700 hover:border-[#C86D24]'
            }`}
          >
            <Wallet className="w-4 h-4 text-[#F59E0B]" />
            <span>حساباتي ومشاويري والعمولات</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('hr_leave')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
              activeTab === 'hr_leave'
                ? 'bg-[#13202C] text-white shadow-xs'
                : 'bg-white border border-slate-200 text-slate-700 hover:border-[#C86D24]'
            }`}
          >
            <CalendarDays className="w-4 h-4" />
            <span>إجازاتي والحوافز</span>
            {myLeaves.filter((l) => l.status === 'pending').length > 0 && (
              <span className="font-mono-nums px-1.5 py-0.5 rounded-full bg-amber-600 text-white text-[10px] leading-none">
                {myLeaves.filter((l) => l.status === 'pending').length}
              </span>
            )}
          </button>
        </div>

        {activeTab === 'deliveries' && (
          <div className="flex items-center gap-1.5">
            {(
              [
                ['active', `نشطة (${activeDeliveries.length})`],
                ['delivered', `مُسلّمة (${deliveredOrders.length})`],
                ['all', `الكل (${orders.length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setDeliveryFilter(key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                  deliveryFilter === key
                    ? 'bg-amber-50 border-[#C86D24] text-[#9A4E12]'
                    : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold rounded-xl px-4 py-3 flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-rose-600 hover:text-rose-800 text-xs font-bold cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      )}

      {feedback && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold rounded-xl px-4 py-3">
          {feedback}
        </div>
      )}

      {/* TAB 1: ASSIGNED DELIVERIES */}
      {activeTab === 'deliveries' && (
        <>
          {!ordersLoaded ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
              جاري تحميل قائمة الطلبات المسندة إليك...
            </div>
          ) : visibleOrders.length === 0 ? (
            <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-10 text-center space-y-2">
              <Truck className="w-8 h-8 text-slate-300 mx-auto" />
              <h3 className="font-display text-sm font-bold text-[#13202C]">
                لا توجد طلبات في هذا القسم حالياً
              </h3>
              <p className="text-xs text-slate-500">
                فور إسناد أي طلب جديد إليك من المشرف أو صاحب الموقع سيظهر هنا مباشرة بكامل تفاصيل العنوان والعميل.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {visibleOrders.map((order) => {
                const statusMeta = ORDER_STATUS_META[order.status] || ORDER_STATUS_META.pending;
                const isCod = order.paymentMethod === 'cod';
                const isUnreadDispatch =
                  order.courierSeen === false &&
                  order.status !== 'delivered' &&
                  order.status !== 'cancelled';
                const pickupGroups = getOrderPickupGroups(order);
                const canStart =
                  order.status === 'pending' ||
                  order.status === 'confirmed' ||
                  order.status === 'preparing';
                const canDeliver =
                  order.status === 'pending' ||
                  order.status === 'confirmed' ||
                  order.status === 'preparing' ||
                  order.status === 'out_for_delivery';

                const waOnWayUrl = buildWhatsAppUrl(
                  order.phone,
                  buildCourierToCustomerWhatsAppMessage(order, activeCourier.name, 'on_the_way')
                );
                const waArrivedUrl = buildWhatsAppUrl(
                  order.phone,
                  buildCourierToCustomerWhatsAppMessage(order, activeCourier.name, 'arrived')
                );
                const mapsUrl = buildGoogleMapsSearchUrl(order.detailedAddress);

                return (
                  <div
                    key={order.id}
                    className={`bg-white rounded-2xl border p-4 sm:p-5 space-y-4 ${
                      isUnreadDispatch
                        ? 'border-rose-400 ring-2 ring-rose-500/20'
                        : order.status === 'out_for_delivery'
                          ? 'border-[#C86D24] ring-1 ring-[#C86D24]/20'
                          : 'border-slate-200'
                    }`}
                  >
                    {/* Top row */}
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono-nums text-base font-extrabold text-[#13202C]">
                            {order.orderNumber}
                          </span>
                          <span
                            className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold border ${statusMeta.bgClass} ${statusMeta.textClass}`}
                          >
                            {statusMeta.label}
                          </span>
                          {order.status !== 'delivered' &&
                            order.status !== 'out_for_delivery' &&
                            order.restaurantPrepStatus === 'ready_for_pickup' && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-emerald-600 text-white text-[11px] font-extrabold">
                                <CheckCircle2 className="w-3 h-3" />
                                <span>الأوردر جاهز للاستلام في المطعم الآن ✓</span>
                              </span>
                            )}
                          {order.status !== 'delivered' &&
                            order.status !== 'out_for_delivery' &&
                            order.restaurantPrepStatus === 'preparing' && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-amber-100 text-[#9A4E12] border border-amber-300 text-[11px] font-bold">
                                <Clock className="w-3 h-3" />
                                <span>جاري تحضير الطعام بالمطعم ({order.restaurantPrepMinutes || 15} د)</span>
                              </span>
                            )}
                          {isUnreadDispatch && (() => {
                            const ackStatus = getCourierAcceptanceStatus(order, nowMs);
                            return (
                              <>
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-600 text-white text-[11px] font-bold">
                                  <BellRing className="w-3 h-3" />
                                  <span>
                                    {ackStatus.isTimedOut
                                      ? 'انتهت مهلة الـ 90 ث — اقبل فوراً'
                                      : `قبول سريع خلال ${formatCountdownMmSs(ackStatus.remainingSeconds)}`}
                                  </span>
                                </span>
                                <button
                                  type="button"
                                  disabled={busyOrderId === order.id}
                                  onClick={() => void handleAcknowledgeOrder(order)}
                                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  <CheckCircle2 className="w-3 h-3" />
                                  <span>قبول واستلام المهمة ✓</span>
                                </button>
                              </>
                            );
                          })()}
                        </div>
                        <div className="text-xs text-slate-600">
                          العميل: <strong className="text-[#13202C]">{order.customerName}</strong> ·{' '}
                          الشركة: <strong>{order.companyName}</strong>
                        </div>
                      </div>

                      {/* COD vs Deferred / Online Payment Highlight Box */}
                      <div className="flex flex-col items-end gap-1.5 shrink-0">
                        <ProviderCollectionBadge
                          paymentMethod={order.paymentMethod}
                          amountEgp={order.finalTotal}
                          onlinePaymentStatus={order.onlinePaymentStatus}
                          transferVerificationStatus={order.transferVerificationStatus}
                        />
                        {!isCod && (
                          <span className="text-[11px] font-bold text-emerald-700 font-mono-nums">
                            0 ج.م نقداً من العميل (قيمة الطلب: {formatEGP(order.finalTotal)})
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-[#9A4E12] text-[11px] font-bold font-mono-nums">
                          <Truck className="w-3 h-3 shrink-0" />
                          <span>
                            {(order.codShippingFee ?? 0) > 0
                              ? `مصاريف الشحن: ${formatEGP(order.codShippingFee ?? 0)}`
                              : 'مصاريف الشحن: مجاناً (0 ج.م)'}
                          </span>
                        </span>
                        {order.shippingFeeNote && (
                          <span className="text-[11px] font-semibold text-[#9A4E12] bg-amber-50/80 border border-amber-200 rounded-md px-2 py-0.5 max-w-xs text-right">
                            تعديل شحن من المشرف: {order.shippingFeeNote}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Customer Address & Contact Actions */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      <div className="space-y-2.5 text-xs">
                        <div className="flex items-start gap-2 bg-[#F8F9FA] border border-slate-200/80 rounded-xl p-3">
                          <MapPin className="w-4 h-4 text-[#C86D24] shrink-0 mt-0.5" />
                          <div className="space-y-1">
                            <div className="font-bold text-[#13202C]">عنوان التوصيل</div>
                            <p className="text-slate-700 leading-relaxed">{order.detailedAddress}</p>
                            {order.notes && (
                              <p className="text-[11px] text-[#9A4E12] font-semibold">
                                ملاحظة العميل: {order.notes}
                              </p>
                            )}
                          </div>
                        </div>

                        {/* One-Tap Contact & Maps Links */}
                        <div className="flex flex-wrap items-center gap-2">
                          <a
                            href={`tel:${order.phone}`}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#13202C] hover:bg-[#1E3142] text-white text-xs font-bold transition-colors"
                          >
                            <Phone className="w-3.5 h-3.5 text-[#F59E0B]" />
                            <span dir="ltr" className="font-mono-nums">
                              {order.phone}
                            </span>
                          </a>

                          <a
                            href={mapsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-sky-50 hover:bg-sky-600 text-sky-800 hover:text-white border border-sky-200 text-xs font-bold transition-colors"
                          >
                            <Navigation className="w-3.5 h-3.5" />
                            <span>فتح الموقع (Maps)</span>
                          </a>

                          <a
                            href={waOnWayUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>واتساب: أنا في الطريق</span>
                          </a>

                          <a
                            href={waArrivedUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-50 hover:bg-emerald-600 text-emerald-800 hover:text-white border border-emerald-200 text-xs font-bold transition-colors"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>واتساب: وصلت الآن</span>
                          </a>

                          {userUid && order.status === 'out_for_delivery' && (
                            <button
                              type="button"
                              onClick={() =>
                                setOpenChatOrderId((prev) => (prev === order.id ? null : order.id))
                              }
                              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                                openChatOrderId === order.id
                                  ? 'bg-[#C86D24] text-white border-[#C86D24]'
                                  : 'bg-amber-50 hover:bg-amber-100 text-[#9A4E12] border-amber-300'
                              }`}
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                              <span>
                                {openChatOrderId === order.id
                                  ? 'إغلاق محادثة العميل'
                                  : 'رسائل العميل (مباشر)'}
                              </span>
                            </button>
                          )}
                        </div>

                        {order.status === 'out_for_delivery' && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-[11px] font-bold text-emerald-900">
                            <span className="inline-flex items-center gap-1.5">
                              <Radio
                                className={`w-3.5 h-3.5 ${
                                  liveGpsActive ? 'text-emerald-600 animate-pulse' : 'text-amber-600'
                                }`}
                              />
                              <span>
                                {liveGpsActive
                                  ? 'موقعك المباشر (GPS) يظهر الآن للعميل على الخريطة تلقائياً'
                                  : 'اضغط «تحديث الموقع الآن» ليظهر مكانك مباشرة على خريطة العميل'}
                              </span>
                            </span>
                            {myCourier?.active && (
                              <button
                                type="button"
                                disabled={updatingTracking}
                                onClick={() => void handleShareLiveGps()}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                              >
                                <LocateFixed className="w-3 h-3" />
                                <span>تحديث الموقع الآن</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Pickup Merchants & Order Items Summary */}
                      <div className="bg-amber-50/50 border border-amber-200 rounded-xl p-3 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#13202C]">
                            <Store className="w-4 h-4 text-[#C86D24]" />
                            <span>التجار وأماكن استلام البضاعة</span>
                          </div>
                          <span className="text-[11px] font-mono-nums font-bold text-[#9A4E12]">
                            {order.totalUnits} قطعة
                          </span>
                        </div>

                        <div className="space-y-2">
                          {pickupGroups.map((group, gIdx) => (
                            <div
                              key={`${order.id}-grp-${gIdx}`}
                              className="bg-white border border-amber-200/80 rounded-lg p-2.5 space-y-1"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-1 border-b border-slate-100 pb-1">
                                <span className="text-xs font-extrabold text-[#13202C]">
                                  {group.shopName}
                                </span>
                                {group.address && (
                                  <span className="text-[11px] text-slate-500">
                                    📍 {group.address}
                                  </span>
                                )}
                              </div>
                              {group.items.map((item, idx) => (
                                <div
                                  key={`${order.id}-${gIdx}-${idx}`}
                                  className="flex items-center justify-between gap-2 text-xs py-0.5"
                                >
                                  <span className="text-slate-700 font-medium">
                                    {item.name}
                                    {item.unitLabel ? ` (${item.unitLabel})` : ''} ×{' '}
                                    <strong className="font-mono-nums text-[#13202C]">
                                      {item.quantity}
                                    </strong>
                                  </span>
                                  <span className="font-mono-nums text-slate-500 shrink-0">
                                    {formatEGP(item.lineFinalTotal)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Customer Rating & Review Feedback on Delivered Order */}
                    {typeof order.courierRating === 'number' && order.courierRating >= 1 && (
                      <div className="rounded-xl bg-amber-50/75 border border-amber-200 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-[#13202C]">تقييم العميل لك:</span>
                          <div className="flex items-center gap-0.5">
                            {[1, 2, 3, 4, 5].map((star) => (
                              <Star
                                key={star}
                                className={`w-3.5 h-3.5 ${
                                  star <= (order.courierRating ?? 0)
                                    ? 'text-amber-500 fill-amber-400'
                                    : 'text-slate-300'
                                }`}
                              />
                            ))}
                          </div>
                          <span className="font-mono-nums font-extrabold text-[#9A4E12]">
                            {order.courierRating}/5
                          </span>
                        </div>
                        {order.courierRatingComment && (
                          <p className="text-slate-700 font-medium">
                            «{order.courierRatingComment}»
                          </p>
                        )}
                      </div>
                    )}

                    {/* Inline Real-Time Chat with Customer */}
                    {openChatOrderId === order.id && userUid && order.status === 'out_for_delivery' && (
                      <OrderCourierChatPanel
                        orderId={order.id}
                        orderNumber={order.orderNumber}
                        currentUid={userUid}
                        currentName={activeCourier.name}
                        currentRole={isSupervisor && !myCourier?.active ? 'supervisor' : 'courier'}
                        peerLabel={order.customerName}
                        peerPhone={order.phone}
                        onClose={() => setOpenChatOrderId(null)}
                      />
                    )}

                    {/* Courier Status Action Buttons */}
                    {(isUnreadDispatch || canStart || canDeliver) && (
                      <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                        {canStart &&
                          (confirmReleaseOrderId === order.id ? (
                            <div className="w-full rounded-xl bg-rose-50 border border-rose-300 p-3 space-y-2">
                              <div className="text-xs font-extrabold text-rose-900 flex items-center gap-1.5">
                                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                                <span>
                                  تأكيد إلغاء الموافقة على الطلب #{order.orderNumber} (سيُبلغ المشرف فوراً لإسناده لدليفري آخر ويُنقص تقييمك تدريجياً)
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <input
                                  type="text"
                                  value={releaseOrderReason}
                                  onChange={(e) => setReleaseOrderReason(e.target.value)}
                                  placeholder="سبب الإلغاء / الظرف الطارئ (اختياري)"
                                  className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-rose-200 bg-white text-xs text-[#13202C]"
                                />
                                <button
                                  type="button"
                                  disabled={busyOrderId === order.id}
                                  onClick={() => void handleReleaseStoreOrder(order, releaseOrderReason)}
                                  className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold disabled:opacity-50 cursor-pointer"
                                >
                                  {busyOrderId === order.id ? 'جاري الإلغاء...' : 'تأكيد إلغاء المشوار'}
                                </button>
                                <button
                                  type="button"
                                  disabled={busyOrderId === order.id}
                                  onClick={() => {
                                    setConfirmReleaseOrderId(null);
                                    setReleaseOrderReason('');
                                  }}
                                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 text-xs font-bold cursor-pointer"
                                >
                                  تراجع
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={busyOrderId === order.id}
                              onClick={() => {
                                setConfirmReleaseOrderId(order.id);
                                setReleaseOrderReason('');
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer me-auto"
                            >
                              <XCircle className="w-4 h-4" />
                              <span>إلغاء الموافقة (ظروف طارئة)</span>
                            </button>
                          ))}
                        {isUnreadDispatch && (
                          <button
                            type="button"
                            disabled={busyOrderId === order.id}
                            onClick={() => void handleAcknowledgeOrder(order)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-[#9A4E12] border border-amber-300 text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer"
                          >
                            <BellRing className="w-4 h-4" />
                            <span>تأكيد الاطلاع على التكليف</span>
                          </button>
                        )}
                        {canStart && (
                          <button
                            type="button"
                            disabled={busyOrderId === order.id}
                            onClick={() => handleStartDelivery(order)}
                            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#C86D24] hover:bg-[#AE5D1D] text-white text-xs font-extrabold transition-colors disabled:opacity-50 cursor-pointer shadow-xs"
                          >
                            <Truck className="w-4 h-4" />
                            <span>تم استلام الأوردر من المطعم وجاري التوصيل للعميل</span>
                          </button>
                        )}
                        {canDeliver &&
                          (confirmDeliverOrderId === order.id ? (
                            <div className="inline-flex flex-wrap items-center gap-1.5 bg-emerald-50 border border-emerald-300 rounded-xl px-3 py-1.5">
                              <span className="text-[11px] font-bold text-emerald-900">
                                {isCod
                                  ? `هل استلمت ${formatEGP(order.finalTotal)} نقداً وسلّمت الطلب؟`
                                  : 'تأكيد تسليم الطلب للعميل نهائياً؟'}
                              </span>
                              <button
                                type="button"
                                disabled={busyOrderId === order.id}
                                onClick={() => void handleConfirmDelivered(order)}
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold disabled:opacity-50 cursor-pointer"
                              >
                                {busyOrderId === order.id ? 'جاري التأكيد...' : 'نعم، تأكيد التسليم'}
                              </button>
                              <button
                                type="button"
                                disabled={busyOrderId === order.id}
                                onClick={() => setConfirmDeliverOrderId(null)}
                                className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 text-[11px] font-semibold cursor-pointer"
                              >
                                تراجع
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={busyOrderId === order.id}
                              onClick={() => setConfirmDeliverOrderId(order.id)}
                              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer"
                            >
                              <CheckCircle2 className="w-4 h-4" />
                              <span>
                                {isCod
                                  ? `تأكيد التسليم وتحصيل ${formatEGP(order.finalTotal)}`
                                  : 'تأكيد التسليم للعميل'}
                              </span>
                            </button>
                          ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* TAB 1B: SANAD WASSALI TALAB ERRANDS (سند وصلي طلب) */}
      {activeTab === 'errands' && (
        <div className="space-y-4">
          {!errandsLoaded ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
              جاري تحميل طلبات «سند وصلي طلب» المسندة إليك...
            </div>
          ) : errandDeliveries.length === 0 ? (
            <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-10 text-center space-y-2">
              <Bike className="w-8 h-8 text-slate-300 mx-auto" />
              <h3 className="font-display text-sm font-bold text-[#13202C]">
                لا توجد طلبات «سند وصلي طلب» مسندة إليك حالياً
              </h3>
              <p className="text-xs text-slate-500">
                عندما يختارك الإشراف لتوصيل طلب خاص عبر «سند وصلي طلب» سيصلك تنبيه فوري هنا للموافقة عليه.
              </p>
            </div>
          ) : (
            errandDeliveries.map((errand) => {
              const meta = ERRAND_STATUS_META[errand.status] || ERRAND_STATUS_META.assigned_to_courier;
              const isAwaitingApproval = errand.status === 'assigned_to_courier';
              const mapsUrl = buildGoogleMapsSearchUrl(errand.recipientAddress);
              const waCustomerUrl = buildWhatsAppUrl(
                errand.customerPhone,
                `السلام عليكم ${errand.customerName}، أنا ${activeCourier.name} مندوب سند المكلف بطلب «وصلي طلب» رقم ${errand.errandNumber}`
              );
              const waRecipientUrl = buildWhatsAppUrl(
                errand.recipientPhone,
                `السلام عليكم ${errand.recipientName}، أنا ${activeCourier.name} مندوب سند لتسليم طلب من ${errand.customerName} (رقم ${errand.errandNumber})`
              );

              return (
                <div
                  key={errand.id}
                  className={`bg-white rounded-2xl border p-4 sm:p-5 space-y-4 ${
                    isAwaitingApproval
                      ? 'border-rose-400 ring-2 ring-rose-500/20'
                      : errand.status === 'in_transit'
                        ? 'border-[#C86D24] ring-1 ring-[#C86D24]/20'
                        : 'border-slate-200'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono-nums text-base font-extrabold text-[#13202C]">
                          {errand.errandNumber}
                        </span>
                        <span
                          className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold border ${meta.bgClass} ${meta.textClass}`}
                        >
                          {meta.label}
                        </span>
                        {isAwaitingApproval && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-600 text-white text-[11px] font-extrabold">
                            <BellRing className="w-3 h-3" />
                            <span>بانتظار موافقتك الآن</span>
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-600">
                        العميل المرسل: <strong className="text-[#13202C]">{errand.customerName}</strong>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <ProviderCollectionBadge
                        paymentMethod={errand.paymentMethod}
                        amountEgp={errand.finalCustomerFee}
                        serviceType="errand"
                        requestId={errand.id}
                      />
                      {errand.deliveryFeeBase > 0 && (
                        <div className="rounded-xl px-3 py-2 bg-slate-50 border border-slate-200 text-left">
                          <div className="text-[10px] font-bold text-slate-500">أجر التوصيل</div>
                          <div className="font-mono-nums text-sm font-extrabold text-[#13202C]">
                            {formatEGP(errand.deliveryFeeBase)}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Errand Notes + Pickup + Recipient */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 text-xs">
                    <div className="rounded-xl bg-[#F8F9FA] border border-slate-200/80 p-3.5 space-y-2">
                      <div className="font-extrabold text-[#13202C]">المراد توصيله (الملاحظات)</div>
                      <p className="text-slate-800 leading-relaxed bg-white border border-slate-200 rounded-lg p-2.5">
                        {errand.itemNotes}
                      </p>
                      {errand.pickupAddress && (
                        <div className="text-slate-600">
                          <strong className="text-[#13202C]">عنوان الاستلام: </strong>
                          {errand.pickupAddress}
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <a
                          href={`tel:${errand.customerPhone}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#13202C] text-white text-[11px] font-bold"
                        >
                          <Phone className="w-3 h-3 text-[#F59E0B]" />
                          <span>اتصال بالعميل</span>
                        </a>
                        <a
                          href={waCustomerUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold"
                        >
                          <MessageCircle className="w-3 h-3" />
                          <span>واتساب العميل</span>
                        </a>
                      </div>
                    </div>

                    <div className="rounded-xl bg-amber-50/50 border border-amber-200 p-3.5 space-y-2">
                      <div className="font-extrabold text-[#13202C] flex items-center gap-1.5">
                        <MapPin className="w-4 h-4 text-[#C86D24]" />
                        <span>المستلم ومكان التسليم</span>
                      </div>
                      <div className="text-slate-800">
                        <strong>{errand.recipientName}</strong> ·{' '}
                        <span dir="ltr" className="font-mono-nums font-bold">
                          {errand.recipientPhone}
                        </span>
                      </div>
                      <p className="text-slate-700 leading-relaxed">{errand.recipientAddress}</p>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <a
                          href={`tel:${errand.recipientPhone}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#13202C] text-white text-[11px] font-bold"
                        >
                          <Phone className="w-3 h-3 text-[#F59E0B]" />
                          <span>اتصال بالمستلم</span>
                        </a>
                        <a
                          href={waRecipientUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold"
                        >
                          <MessageCircle className="w-3 h-3" />
                          <span>واتساب المستلم</span>
                        </a>
                        <a
                          href={mapsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-600 text-sky-800 hover:text-white border border-sky-200 text-[11px] font-bold transition-colors"
                        >
                          <Navigation className="w-3 h-3" />
                          <span>Maps</span>
                        </a>
                      </div>
                    </div>
                  </div>

                  {errand.supervisorNote && (
                    <div className="text-xs bg-sky-50 border border-sky-200 text-sky-900 rounded-lg px-3 py-2">
                      <strong>ملاحظة الإشراف: </strong>
                      {errand.supervisorNote}
                    </div>
                  )}

                  {/* Courier Action Buttons */}
                  {(errand.status === 'assigned_to_courier' ||
                    errand.status === 'courier_accepted' ||
                    errand.status === 'in_transit') && (
                    <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
                      {errand.status === 'assigned_to_courier' && (
                        <>
                          <button
                            type="button"
                            disabled={busyErrandId === errand.id}
                            onClick={() => void handleDeclineErrand(errand)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer"
                          >
                            <XCircle className="w-4 h-4" />
                            <span>اعتذار / إرجاع للإشراف</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyErrandId === errand.id}
                            onClick={() => void handleApproveErrand(errand)}
                            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold transition-colors disabled:opacity-50 cursor-pointer"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            <span>الموافقة على الطلب ✓</span>
                          </button>
                        </>
                      )}

                      {errand.status === 'courier_accepted' && (
                        <>
                          {confirmCancelErrandId === errand.id ? (
                            <div className="w-full rounded-xl bg-rose-50 border border-rose-300 p-3 space-y-2">
                              <div className="text-xs font-extrabold text-rose-900 flex items-center gap-1.5">
                                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                                <span>
                                  تأكيد إلغاء الموافقة على مشوار #{errand.errandNumber} (سيُبلغ المشرف فوراً لإسناده لدليفري آخر ويُنقص تقييمك تدريجياً)
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <input
                                  type="text"
                                  value={cancelErrandReason}
                                  onChange={(e) => setCancelErrandReason(e.target.value)}
                                  placeholder="سبب الإلغاء / الظرف الطارئ (اختياري)"
                                  className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-rose-200 bg-white text-xs text-[#13202C]"
                                />
                                <button
                                  type="button"
                                  disabled={busyErrandId === errand.id}
                                  onClick={() => void handleDeclineErrand(errand, cancelErrandReason)}
                                  className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold disabled:opacity-50 cursor-pointer"
                                >
                                  {busyErrandId === errand.id ? 'جاري الإلغاء...' : 'تأكيد إلغاء المشوار'}
                                </button>
                                <button
                                  type="button"
                                  disabled={busyErrandId === errand.id}
                                  onClick={() => {
                                    setConfirmCancelErrandId(null);
                                    setCancelErrandReason('');
                                  }}
                                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 text-xs font-bold cursor-pointer"
                                >
                                  تراجع
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={busyErrandId === errand.id}
                              onClick={() => {
                                setConfirmCancelErrandId(errand.id);
                                setCancelErrandReason('');
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer me-auto"
                            >
                              <XCircle className="w-4 h-4" />
                              <span>إلغاء الموافقة (ظروف طارئة)</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyErrandId === errand.id}
                            onClick={() => void handleStartErrand(errand)}
                            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#C86D24] hover:bg-[#AE5D1D] text-white text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer"
                          >
                            <Truck className="w-4 h-4" />
                            <span>بدء التوصيل الآن</span>
                          </button>
                        </>
                      )}

                      {(errand.status === 'courier_accepted' || errand.status === 'in_transit') && (
                        <button
                          type="button"
                          disabled={busyErrandId === errand.id}
                          onClick={() => void handleDeliverErrand(errand)}
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>تم التسليم بنجاح ✓ ({formatEGP(errand.finalCustomerFee)})</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 2: DAILY CASH CUSTODY & EARNINGS REPORT (كشف العهدة والأرباح اليومي) */}
      {activeTab === 'custody' && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden space-y-0">
          <div className="p-5 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-base sm:text-lg font-bold text-[#13202C]">
                  كشف الحساب والعهدة اليومي — {activeCourier.name}
                </h2>
                <span
                  className={`px-2.5 py-0.5 rounded-md text-[11px] font-extrabold border ${activeCourierOwnershipMeta.badgeClass}`}
                >
                  {activeCourierOwnershipMeta.shortLabelAr}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {earningsPeriod === 'all'
                  ? 'ملخص جميع مشاويرك الكلية منذ البداية'
                  : earningsPeriod === 'month'
                    ? `ملخص شهر ${selectedDateKey.slice(0, 7)}`
                    : formatDateHeadingAr(selectedDateKey)}{' '}
                · تفصيل كل مشوار: حصّلت كام، صافيك كام ({activeCourierOwnershipMeta.courierPercent}%)، وعمولة الأبلكيشن ({activeCourierOwnershipMeta.companyPercent}%)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 print:hidden">
              <div className="inline-flex items-center bg-[#F8F9FA] border border-slate-200 rounded-lg p-0.5 text-xs">
                {(
                  [
                    ['day', 'اليوم'],
                    ['month', 'هذا الشهر'],
                    ['all', 'كل المشاوير'],
                  ] as const
                ).map(([pKey, pLabel]) => (
                  <button
                    key={pKey}
                    type="button"
                    onClick={() => setEarningsPeriod(pKey)}
                    className={`px-2.5 py-1.5 rounded-md font-bold transition-colors cursor-pointer ${
                      earningsPeriod === pKey
                        ? 'bg-[#13202C] text-white'
                        : 'text-slate-600 hover:text-[#13202C]'
                    }`}
                  >
                    {pLabel}
                  </button>
                ))}
              </div>

              {earningsPeriod !== 'all' && (
                <label className="inline-flex items-center gap-1.5 bg-[#F8F9FA] border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs">
                  <Calendar className="w-4 h-4 text-[#C86D24]" />
                  <input
                    type="date"
                    value={selectedDateKey}
                    onChange={(e) => setSelectedDateKey(e.target.value)}
                    className="bg-transparent font-mono-nums font-bold text-[#13202C] focus:outline-none cursor-pointer"
                  />
                </label>
              )}

              {earningsPeriod === 'day' && selectedDateKey !== todayKey && (
                <button
                  type="button"
                  onClick={() => setSelectedDateKey(todayKey)}
                  className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-[#9A4E12] text-xs font-bold cursor-pointer"
                >
                  اليوم
                </button>
              )}

              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-[#13202C] text-xs font-bold cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 text-[#C86D24]" />
                <span>طباعة الكشف</span>
              </button>

              <a
                href={custodyWaUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>إرسال العهدة عبر واتساب</span>
              </a>
            </div>
          </div>

          {/* Payment Channels & Commission Split Summary Grid */}
          <div className="p-4 sm:p-5 bg-[#F8F9FA] border-b border-slate-200 space-y-3">
            {/* Row 1: Payment Channels Breakdown (Cash in hand, InstaPay, Vodafone Cash, Visa/Other/Deferred) */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-xl bg-[#13202C] text-white p-3.5">
                <div className="text-[11px] text-slate-300 font-bold">النقدي (الكاش) اللي في إيدك</div>
                <div className="font-mono-nums text-xl font-extrabold text-[#F59E0B] mt-0.5">
                  {formatEGP(dailyCustody.cashInHandTotal)}
                </div>
                <div className="text-[10px] text-slate-300 mt-0.5">إجمالي الكاش المحصّل من العملاء</div>
              </div>
              <div className="rounded-xl bg-indigo-50 border border-indigo-200 p-3.5">
                <div className="text-[11px] text-indigo-900 font-bold">المدفوع إنستا باي (InstaPay)</div>
                <div className="font-mono-nums text-xl font-extrabold text-indigo-700 mt-0.5">
                  {formatEGP(dailyCustody.instapayTotal)}
                </div>
                <div className="text-[10px] text-indigo-700 mt-0.5">مُحوّل مباشرة لحساب الشركة</div>
              </div>
              <div className="rounded-xl bg-rose-50 border border-rose-200 p-3.5">
                <div className="text-[11px] text-rose-900 font-bold">المدفوع فودافون كاش</div>
                <div className="font-mono-nums text-xl font-extrabold text-rose-700 mt-0.5">
                  {formatEGP(dailyCustody.vodafoneCashTotal)}
                </div>
                <div className="text-[10px] text-rose-700 mt-0.5">
                  محافظ أخرى/فيزا:{' '}
                  <span className="font-mono-nums font-bold">
                    {formatEGP(dailyCustody.otherWalletTotal + dailyCustody.visaTotal)}
                  </span>
                </div>
              </div>
              <div className="rounded-xl bg-white border border-slate-200 p-3.5">
                <div className="text-[11px] text-slate-600 font-bold">آجل / خصم راتب</div>
                <div className="font-mono-nums text-xl font-extrabold text-[#13202C] mt-0.5">
                  {formatEGP(dailyCustody.deferredTotal)}
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5">طلبات بدون تحصيل كاش</div>
              </div>
            </div>

            {/* Row 2: Courier Net Share vs Sanad Company Commission */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-xl bg-emerald-50 border border-emerald-300 p-3.5">
                <div className="text-[11px] text-emerald-900 font-bold">
                  مبلغك الصافي اليوم ({activeCourierOwnershipMeta.courierPercent}% من المشاوير)
                </div>
                <div className="font-mono-nums text-xl font-extrabold text-emerald-700 mt-0.5">
                  {formatEGP(dailyCustody.courierNetTotal)}
                </div>
                <div className="text-[10px] text-emerald-800 mt-0.5">
                  من إجمالي أجور التوصيل والمشاوير: {formatEGP(dailyCustody.totalTripFees)}
                </div>
              </div>
              <div className="rounded-xl bg-amber-50 border border-amber-300 p-3.5">
                <div className="text-[11px] text-amber-900 font-bold">
                  عمولة شركة سند ({activeCourierOwnershipMeta.companyPercent}% من المشاوير)
                </div>
                <div className="font-mono-nums text-xl font-extrabold text-rose-700 mt-0.5">
                  {formatEGP(dailyCustody.companyCommissionTotal)}
                </div>
                <div className="text-[10px] text-amber-900 mt-0.5">
                  {activeCourierOwnership === 'company_vehicle'
                    ? 'معيّن على تروسيكل/مركبة الشركة (75% للشركة)'
                    : 'صاحب الموتوسيكل/المركبة (25% للشركة)'}
                </div>
              </div>
              <div className="rounded-xl bg-white border-2 border-[#13202C] p-3.5">
                <div className="text-[11px] text-slate-600 font-bold">
                  {dailyCustody.netCashDueToCompany >= 0
                    ? 'صافي المطلوب توريده لشركة سند الآن'
                    : 'صافي مستحقاتك عند شركة سند الآن'}
                </div>
                <div
                  className={`font-mono-nums text-xl font-extrabold mt-0.5 ${
                    dailyCustody.netCashDueToCompany >= 0 ? 'text-[#C86D24]' : 'text-emerald-700'
                  }`}
                >
                  {formatEGP(Math.abs(dailyCustody.netCashDueToCompany))}
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5">
                  {dailyCustody.netCashDueToCompany >= 0
                    ? 'النقدي اللي في إيدك مطروحاً منه صافيك من المشاوير'
                    : 'لك هذا المبلغ عند الشركة لأن أغلب المشاوير مدفوعة إلكترونياً'}
                </div>
              </div>
            </div>
          </div>

          {dailyCustody.totalTripsCount === 0 ? (
            <div className="p-10 text-center space-y-2">
              <Clock className="w-8 h-8 text-slate-300 mx-auto" />
              <div className="text-sm font-bold text-[#13202C]">
                لا توجد تسليمات مسجلة في تاريخ {selectedDateKey}
              </div>
              <p className="text-xs text-slate-500">
                بمجرد ضغط «تأكيد التسليم» على أي طلب أو مشوار «وصلي طلب»، ستظهر لك شاشة التسوية الفورية ويُضاف تلقائياً إلى كشف الحساب اليومي هنا.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse min-w-[780px]">
                <thead>
                  <tr className="bg-[#F8F9FA] border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">الرقم / النوع</th>
                    <th className="py-3 px-3">الوقت</th>
                    <th className="py-3 px-3">العميل</th>
                    <th className="py-3 px-3">طريقة الدفع</th>
                    <th className="py-3 px-3">أجر المشوار</th>
                    <th className="py-3 px-3">صافيك ({activeCourierOwnershipMeta.courierPercent}%)</th>
                    <th className="py-3 px-3">عمولة سند ({activeCourierOwnershipMeta.companyPercent}%)</th>
                    <th className="py-3 px-4 text-left">الكاش في يدك</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {dailyCustody.dayDelivered.map((order) => {
                    const bucket = resolveCourierPaymentBucket(order.paymentMethod, order.transferChannel);
                    const bucketMeta = COURIER_PAYMENT_BUCKET_LABELS[bucket];
                    const split = calculateCourierTripSplit(
                      order.codShippingFee ?? 0,
                      activeCourierOwnership
                    );
                    const isCash = bucket === 'cash';
                    return (
                      <tr key={`ord-${order.id}`} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <div className="font-mono-nums font-bold text-[#13202C]">
                            {order.orderNumber}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            طلب متجر · إجمالي {formatEGP(order.finalTotal)}
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono-nums text-slate-600">
                          {formatTimeAr(order.deliveredAt ?? order.updatedAt)}
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-semibold text-[#13202C]">{order.customerName}</div>
                          <div className="text-[11px] text-slate-500">{order.companyName}</div>
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`inline-block px-2 py-0.5 rounded text-[11px] font-bold border ${bucketMeta.badgeClass}`}
                          >
                            {bucketMeta.labelAr}
                          </span>
                        </td>
                        <td className="py-3 px-3 font-mono-nums font-bold text-[#13202C]">
                          {formatEGP(split.tripFeeEgp)}
                        </td>
                        <td className="py-3 px-3 font-mono-nums font-extrabold text-emerald-700">
                          {formatEGP(split.courierNetEgp)}
                        </td>
                        <td className="py-3 px-3 font-mono-nums font-extrabold text-rose-700">
                          {formatEGP(split.companyCommissionEgp)}
                        </td>
                        <td className="py-3 px-4 text-left font-mono-nums font-extrabold">
                          {isCash ? (
                            <span className="text-[#C86D24]">{formatEGP(order.finalTotal)}</span>
                          ) : (
                            <span className="text-slate-400">0 ج.م</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {dailyCustody.dayDeliveredErrands.map((errand) => {
                    const bucket = resolveCourierPaymentBucket(errand.paymentMethod);
                    const bucketMeta = COURIER_PAYMENT_BUCKET_LABELS[bucket];
                    const errandFee =
                      errand.finalCustomerFee > 0 ? errand.finalCustomerFee : errand.deliveryFeeBase || 0;
                    const split = calculateCourierTripSplit(errandFee, activeCourierOwnership);
                    const isCash = bucket === 'cash';
                    return (
                      <tr key={`err-${errand.id}`} className="hover:bg-amber-50/40">
                        <td className="py-3 px-4">
                          <div className="font-mono-nums font-bold text-[#13202C]">
                            {errand.errandNumber}
                          </div>
                          <div className="text-[10px] font-bold text-[#C86D24]">مشوار «وصلي طلب»</div>
                        </td>
                        <td className="py-3 px-3 font-mono-nums text-slate-600">
                          {formatTimeAr(errand.deliveredAt ?? errand.updatedAt)}
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-semibold text-[#13202C]">{errand.customerName}</div>
                          <div className="text-[11px] text-slate-500">إلى: {errand.recipientName}</div>
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`inline-block px-2 py-0.5 rounded text-[11px] font-bold border ${bucketMeta.badgeClass}`}
                          >
                            {bucketMeta.labelAr}
                          </span>
                        </td>
                        <td className="py-3 px-3 font-mono-nums font-bold text-[#13202C]">
                          {formatEGP(split.tripFeeEgp)}
                        </td>
                        <td className="py-3 px-3 font-mono-nums font-extrabold text-emerald-700">
                          {formatEGP(split.courierNetEgp)}
                        </td>
                        <td className="py-3 px-3 font-mono-nums font-extrabold text-rose-700">
                          {formatEGP(split.companyCommissionEgp)}
                        </td>
                        <td className="py-3 px-4 text-left font-mono-nums font-extrabold">
                          {isCash ? (
                            <span className="text-[#C86D24]">{formatEGP(errandFee)}</span>
                          ) : (
                            <span className="text-slate-400">0 ج.م</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-200 bg-[#F8F9FA] text-xs font-extrabold text-[#13202C]">
                    <td colSpan={4} className="py-3.5 px-4">
                      إجمالي اليوم ({dailyCustody.totalTripsCount} عملية توصيل مُسلّمة)
                    </td>
                    <td className="py-3.5 px-3 font-mono-nums">
                      {formatEGP(dailyCustody.totalTripFees)}
                    </td>
                    <td className="py-3.5 px-3 font-mono-nums text-emerald-700">
                      {formatEGP(dailyCustody.courierNetTotal)}
                    </td>
                    <td className="py-3.5 px-3 font-mono-nums text-rose-700">
                      {formatEGP(dailyCustody.companyCommissionTotal)}
                    </td>
                    <td className="py-3.5 px-4 text-left font-mono-nums text-base text-[#C86D24]">
                      {formatEGP(dailyCustody.cashInHandTotal)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: COURIER LEAVE REQUESTS & HR-APPROVED INCENTIVES / DEDUCTIONS */}
      {activeTab === 'hr_leave' && (
        <div className="space-y-5">
          {myCourier?.active && activeCourier.id === myCourier.id && (
            <form
              onSubmit={handleSubmitLeaveRequest}
              className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4"
            >
              <div>
                <h2 className="font-display text-base font-extrabold text-[#13202C]">
                  رفع طلب إجازة لمشرف قسم الدليفري
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  يصل الطلب مباشرة لمشرف الدليفري لمراجعته والموافقة عليه وتنسيق جدول التوصيل.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-700">نوع الإجازة</label>
                  <select
                    value={leaveType}
                    onChange={(e) => setLeaveType(e.target.value as CourierLeaveType)}
                    className="w-full text-xs px-3 py-2.5 bg-[#F8F9FA] border border-slate-200 rounded-lg"
                  >
                    {(Object.keys(COURIER_LEAVE_TYPE_LABELS) as CourierLeaveType[]).map((t) => (
                      <option key={t} value={t}>
                        {COURIER_LEAVE_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-700">تاريخ البدء *</label>
                  <input
                    type="date"
                    required
                    value={leaveStartDate}
                    onChange={(e) => setLeaveStartDate(e.target.value)}
                    className="w-full text-xs px-3 py-2.5 bg-[#F8F9FA] border border-slate-200 rounded-lg font-mono-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-700">عدد الأيام *</label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    required
                    value={leaveDays}
                    onChange={(e) => setLeaveDays(e.target.value)}
                    className="w-full text-xs px-3 py-2.5 bg-[#F8F9FA] border border-slate-200 rounded-lg font-mono-nums"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-700">السبب / ملاحظات</label>
                <textarea
                  rows={2}
                  maxLength={600}
                  value={leaveReason}
                  onChange={(e) => setLeaveReason(e.target.value)}
                  placeholder="اكتب سبب الإجازة باختصار..."
                  className="w-full text-xs px-3 py-2 bg-[#F8F9FA] border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={submittingLeave}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#C86D24] hover:bg-[#AE5D1D] text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{submittingLeave ? 'جاري الإرسال...' : 'إرسال طلب الإجازة للمشرف'}</span>
                </button>
              </div>
            </form>
          )}

          {/* Leave Requests History */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <h3 className="font-display text-sm font-extrabold text-[#13202C]">
              سجل طلبات الإجازة ({myLeaves.length})
            </h3>
            {myLeaves.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                لم تقم برفع أي طلبات إجازة حتى الآن.
              </p>
            ) : (
              <div className="space-y-2.5">
                {myLeaves.map((lv) => (
                  <div
                    key={lv.id}
                    className="p-3.5 rounded-xl border border-slate-200 bg-[#FAFAF8] flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-[#13202C]">
                          {COURIER_LEAVE_TYPE_LABELS[lv.leaveType] || lv.leaveType}
                        </span>
                        <span className="font-mono-nums text-xs text-slate-600">
                          {lv.startDate} ({lv.durationDays} يوم)
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                            lv.status === 'approved'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : lv.status === 'rejected'
                                ? 'bg-rose-50 text-rose-800 border-rose-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}
                        >
                          {lv.status === 'approved'
                            ? 'تمت الموافقة ✓'
                            : lv.status === 'rejected'
                              ? 'مرفوضة'
                              : 'بانتظار مشرف الدليفري'}
                        </span>
                      </div>
                      {lv.reason && <p className="text-[11px] text-slate-600">{lv.reason}</p>}
                      {lv.decisionNote && (
                        <p className="text-[11px] text-indigo-800">
                          <strong>رد المشرف:</strong> {lv.decisionNote}
                        </p>
                      )}
                    </div>
                    {lv.status === 'pending' && lv.courierUid === userUid && (
                      <button
                        type="button"
                        onClick={() => void deleteDoc(doc(db, 'courierLeaveRequests', lv.id))}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>إلغاء</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* HR-Approved Incentives & Deductions */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Award className="w-4 h-4 text-[#C86D24]" />
              <h3 className="font-display text-sm font-extrabold text-[#13202C]">
                الحوافز والخصومات المعتمدة من الموارد البشرية (HR) ({myHrAdjustments.length})
              </h3>
            </div>
            {myHrAdjustments.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                لا توجد حوافز أو خصومات معتمدة مسجلة حالياً.
              </p>
            ) : (
              <div className="space-y-2.5">
                {myHrAdjustments.map((adj) => (
                  <div
                    key={adj.id}
                    className="p-3.5 rounded-xl border border-slate-200 bg-[#FAFAF8] flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                            adj.type === 'incentive'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-rose-50 text-rose-800 border-rose-200'
                          }`}
                        >
                          {adj.type === 'incentive' ? 'حافز / مكافأة' : 'خصم'}
                        </span>
                        <span className="font-mono-nums text-sm font-extrabold text-[#13202C]">
                          {adj.type === 'incentive' ? '+' : '-'} {formatEGP(adj.amountEgp)}
                        </span>
                        {adj.periodLabel && (
                          <span className="text-[11px] text-slate-500">{adj.periodLabel}</span>
                        )}
                      </div>
                      <p className="text-xs text-slate-700">{adj.reason}</p>
                    </div>
                    <span className="text-[10px] font-bold text-emerald-700">معتمد من HR ✓</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      {/* Instant Post-Delivery Trip & Daily Settlement Summary Modal */}
      {completedTripSummary && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="ملخص تسوية المشوار وحساب اليوم"
        >
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full max-h-[92vh] overflow-y-auto">
            <div className="bg-gradient-to-l from-[#13202C] to-[#1D3244] text-white p-5 rounded-t-2xl space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2 text-emerald-300 text-xs font-extrabold">
                  <CheckCircle2 className="w-5 h-5" />
                  <span>تم إنهاء المشوار وتحصيل الفلوس بنجاح ✓</span>
                </div>
                <span className="font-mono-nums text-xs font-bold bg-white/15 px-2.5 py-1 rounded-lg">
                  {completedTripSummary.referenceNumber}
                </span>
              </div>
              <h3 className="font-display text-lg font-extrabold">
                ملخص حسابك الصافي وعمولة شركة سند
              </h3>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
                <span>العميل: {completedTripSummary.customerName}</span>
                <span>•</span>
                <span className="text-amber-300 font-bold">
                  {completedTripSummary.ownershipLabelAr}
                </span>
              </div>
            </div>

            <div className="p-5 space-y-4">
              {/* This Trip Split */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-extrabold text-[#13202C]">تفاصيل هذا المشوار</span>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${COURIER_PAYMENT_BUCKET_LABELS[completedTripSummary.paymentBucket].badgeClass}`}
                  >
                    {completedTripSummary.paymentLabelAr}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center rounded-xl bg-slate-50 border border-slate-200 p-3">
                  <div>
                    <div className="text-[10px] text-slate-500 font-bold">أجر المشوار</div>
                    <div className="font-mono-nums text-sm sm:text-base font-extrabold text-[#13202C]">
                      {formatEGP(completedTripSummary.tripFeeEgp)}
                    </div>
                  </div>
                  <div className="border-x border-slate-200 px-1">
                    <div className="text-[10px] text-emerald-700 font-bold">
                      مبلغك الصافي ({completedTripSummary.courierPercent}%)
                    </div>
                    <div className="font-mono-nums text-sm sm:text-base font-extrabold text-emerald-700">
                      {formatEGP(completedTripSummary.courierNetEgp)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-rose-700 font-bold">
                      عمولة سند ({completedTripSummary.companyPercent}%)
                    </div>
                    <div className="font-mono-nums text-sm sm:text-base font-extrabold text-rose-700">
                      {formatEGP(completedTripSummary.companyCommissionEgp)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Today's Running Payment Methods Breakdown (Cash in Hand vs InstaPay vs Vodafone Cash) */}
              <div className="space-y-2">
                <div className="text-xs font-extrabold text-[#13202C]">
                  إجمالي حسابك اليوم حتى الآن ({dailyCustody.totalTripsCount} مشوار مُسلّم)
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-[#13202C] text-white p-3">
                    <div className="text-[10px] text-slate-300 font-bold">النقدي في إيدك</div>
                    <div className="font-mono-nums text-sm sm:text-base font-extrabold text-[#F59E0B] mt-0.5">
                      {formatEGP(dailyCustody.cashInHandTotal)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-indigo-50 border border-indigo-200 p-3">
                    <div className="text-[10px] text-indigo-900 font-bold">إنستا باي</div>
                    <div className="font-mono-nums text-sm sm:text-base font-extrabold text-indigo-700 mt-0.5">
                      {formatEGP(dailyCustody.instapayTotal)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-rose-50 border border-rose-200 p-3">
                    <div className="text-[10px] text-rose-900 font-bold">فودافون كاش</div>
                    <div className="font-mono-nums text-sm sm:text-base font-extrabold text-rose-700 mt-0.5">
                      {formatEGP(dailyCustody.vodafoneCashTotal)}
                    </div>
                  </div>
                </div>

                {(dailyCustody.otherWalletTotal > 0 ||
                  dailyCustody.visaTotal > 0 ||
                  dailyCustody.deferredTotal > 0) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-600 font-bold">
                    {dailyCustody.otherWalletTotal > 0 && (
                      <span>محافظ أخرى: {formatEGP(dailyCustody.otherWalletTotal)}</span>
                    )}
                    {dailyCustody.visaTotal > 0 && (
                      <span>فيزا: {formatEGP(dailyCustody.visaTotal)}</span>
                    )}
                    {dailyCustody.deferredTotal > 0 && (
                      <span>آجل/راتب: {formatEGP(dailyCustody.deferredTotal)}</span>
                    )}
                  </div>
                )}

                <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-3.5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-emerald-900">
                      إجمالي صافي أرباحك اليوم ({activeCourierOwnershipMeta.courierPercent}%):
                    </span>
                    <span className="font-mono-nums font-extrabold text-emerald-700">
                      {formatEGP(dailyCustody.courierNetTotal)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-rose-900">
                      إجمالي عمولة شركة سند اليوم ({activeCourierOwnershipMeta.companyPercent}%):
                    </span>
                    <span className="font-mono-nums font-extrabold text-rose-700">
                      {formatEGP(dailyCustody.companyCommissionTotal)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-1.5 border-t border-amber-200">
                    <span className="font-extrabold text-[#13202C]">
                      {dailyCustody.netCashDueToCompany >= 0
                        ? 'المطلوب توريده للشركة الآن (بعد خصم صافيك):'
                        : 'المستحق لك عند شركة سند الآن:'}
                    </span>
                    <span
                      className={`font-mono-nums text-base font-extrabold ${
                        dailyCustody.netCashDueToCompany >= 0 ? 'text-[#C86D24]' : 'text-emerald-700'
                      }`}
                    >
                      {formatEGP(Math.abs(dailyCustody.netCashDueToCompany))}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setCompletedTripSummary(null);
                    setActiveTab('custody');
                  }}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-[#13202C] hover:bg-[#1E3346] text-white text-xs font-extrabold cursor-pointer transition-colors"
                >
                  عرض كشف الحساب والعهدة الكامل
                </button>
                <button
                  type="button"
                  onClick={() => setCompletedTripSummary(null)}
                  className="py-2.5 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer transition-colors"
                >
                  تم ✓
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
