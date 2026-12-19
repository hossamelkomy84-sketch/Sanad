import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Droplets,
  Edit3,
  ExternalLink,
  Loader2,
  LocateFixed,
  MapPin,
  MessageCircle,
  Navigation,
  PauseCircle,
  Phone,
  PlayCircle,
  Plus,
  Power,
  Radio,
  ShieldCheck,
  Trash2,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import {
  deleteDoc,
  doc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { triggerHaptic } from '../utils/appExperience';
import { haversineDistanceKm } from '../utils/matrouhGeo';
import { useLanguage } from '../i18n/LanguageContext';
import {
  DEFAULT_WATER_TANKER_PROXIMITY_METERS,
  formatProximityDistanceAr,
  UserProfile,
  WATER_TANKER_APP_COMMISSION_PERCENT,
  WATER_TANKER_CAPACITIES,
  WATER_TANKER_SOURCE_LABELS,
  WATER_TANKER_STATUS_META,
  WATER_TANKER_TYPE_LABELS,
  WaterTankerCapacity,
  WaterTankerDriver,
  WaterTankerRequest,
  WaterTankerSourceType,
} from '../types';
import { buildGoogleMapsLink } from '../data/waterTankerData';
import { ProviderCollectionBadge } from './ProviderCollectionBadge';
import { sendSanadNotification } from '../utils/sanadNotifications';
import {
  extractTimestampMs,
  POST_ACCEPT_CANCEL_PREFIX,
  WATER_ACCEPT_DELAY_MINUTES,
  WATER_ACCEPT_DELAY_MS,
} from '../utils/courierReliability';

interface WaterTankerDriverPortalPanelProps {
  userUid: string | null;
  isVerifiedUser: boolean;
  isSupervisor: boolean;
  userDisplayName: string | null;
  userProfile: UserProfile | null;
  myDriverProfile: WaterTankerDriver | null;
  allDrivers: WaterTankerDriver[];
  dispatchedRequests: WaterTankerRequest[];
  myAssignedRequests: WaterTankerRequest[];
  onRequestAuth: () => void;
}

const SOURCE_OPTIONS: WaterTankerSourceType[] = [
  'desalination',
  'municipality_approved',
  'sweet_well',
];

function normalizeWhatsAppPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.startsWith('20')) return digits;
  if (digits.startsWith('0')) return `2${digits}`;
  return `20${digits}`;
}

export function WaterTankerDriverPortalPanel({
  userUid,
  isVerifiedUser,
  isSupervisor,
  userDisplayName,
  userProfile,
  myDriverProfile,
  allDrivers,
  dispatchedRequests,
  myAssignedRequests,
  onRequestAuth,
}: WaterTankerDriverPortalPanelProps) {
  const { isEn } = useLanguage();

  const [showForm, setShowForm] = useState(false);
  const [editingDriverId, setEditingDriverId] = useState<string | null>(null);
  const [driverName, setDriverName] = useState(userProfile?.fullName || userDisplayName || '');
  const [phone, setPhone] = useState(userProfile?.phone || '');
  const [truckPlate, setTruckPlate] = useState('');
  const [capacities, setCapacities] = useState<WaterTankerCapacity[]>([10]);
  const [waterSource, setWaterSource] = useState<WaterTankerSourceType>('desalination');
  const [coverageArea, setCoverageArea] = useState('مرسى مطروح والمناطق المجاورة');
  const [hoseLengthMeters, setHoseLengthMeters] = useState(30);
  const [hasPump, setHasPump] = useState(true);
  const [notes, setNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [syncingGpsId, setSyncingGpsId] = useState<string | null>(null);
  const [gpsActive, setGpsActive] = useState(false);
  const lastGpsSyncRef = useRef<number>(0);
  const watchIdRef = useRef<number | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const isApprovedActiveDriver =
    Boolean(myDriverProfile) &&
    myDriverProfile?.status === 'approved' &&
    myDriverProfile?.active === true;

  // STRICT RULE: Live GPS sharing MUST NOT activate until the driver finishes filling water
  // from «الغراب» and confirms departure to the customer (`on_the_way`).
  const activeGpsOrders = useMemo(
    () => myAssignedRequests.filter((r) => r.status === 'on_the_way'),
    [myAssignedRequests]
  );

  const broadcastGpsToOrders = useCallback(
    async (lat: number, lng: number, targetOrders: WaterTankerRequest[], force = false) => {
      if (!isApprovedActiveDriver || targetOrders.length === 0) return;
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return;
      const now = Date.now();
      if (!force && now - lastGpsSyncRef.current < 10000) return;
      lastGpsSyncRef.current = now;
      setGpsActive(true);
      await Promise.all(
        targetOrders.map((req) => {
          const payload: Record<string, unknown> = {
            driverLat: lat,
            driverLng: lng,
            driverLastLocationAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          const hasCustomerCoords =
            Number.isFinite(req.locationLat) &&
            Number.isFinite(req.locationLng) &&
            (Math.abs(req.locationLat) > 0.001 || Math.abs(req.locationLng) > 0.001);
          const thresholdMeters =
            typeof req.proximityAlertMeters === 'number'
              ? req.proximityAlertMeters
              : DEFAULT_WATER_TANKER_PROXIMITY_METERS;
          if (hasCustomerCoords && thresholdMeters > 0 && !req.proximityAlertTriggeredAt) {
            const distMeters = Math.round(
              haversineDistanceKm({ lat, lng }, { lat: req.locationLat, lng: req.locationLng }) *
                1000
            );
            if (distMeters <= thresholdMeters) {
              payload.proximityAlertTriggeredAt = serverTimestamp();
              payload.proximityAlertDistanceMeters = Math.max(0, Math.min(10000, distMeters));
            }
          }
          return updateDoc(doc(db, 'waterTankerRequests', req.id), payload).catch(() => {});
        })
      );
    },
    [isApprovedActiveDriver]
  );

  const handleSendManualProximityAlert = async (req: WaterTankerRequest) => {
    if (!isApprovedActiveDriver) return;
    setBusyId(`prox-${req.id}`);
    setFeedback(null);
    triggerHaptic('medium');
    try {
      const hasCustomerCoords =
        Number.isFinite(req.locationLat) &&
        Number.isFinite(req.locationLng) &&
        (Math.abs(req.locationLat) > 0.001 || Math.abs(req.locationLng) > 0.001);
      const hasDriverCoords =
        typeof req.driverLat === 'number' &&
        typeof req.driverLng === 'number' &&
        (Math.abs(req.driverLat) > 0.001 || Math.abs(req.driverLng) > 0.001);
      const fallbackThreshold =
        typeof req.proximityAlertMeters === 'number' && req.proximityAlertMeters > 0
          ? req.proximityAlertMeters
          : DEFAULT_WATER_TANKER_PROXIMITY_METERS;
      const distMeters =
        hasCustomerCoords && hasDriverCoords
          ? Math.max(
              0,
              Math.min(
                10000,
                Math.round(
                  haversineDistanceKm(
                    { lat: req.driverLat!, lng: req.driverLng! },
                    { lat: req.locationLat, lng: req.locationLng }
                  ) * 1000
                )
              )
            )
          : Math.min(10000, fallbackThreshold);

      await updateDoc(doc(db, 'waterTankerRequests', req.id), {
        proximityAlertTriggeredAt: serverTimestamp(),
        proximityAlertDistanceMeters: distMeters,
        updatedAt: serverTimestamp(),
      });
      setFeedback({
        type: 'success',
        text: `تم إرسال إشعار اقتراب لحظي للعميل ${req.customerName} (#${req.requestNumber}) للاستعداد لاستقبال عربية المياه.`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `waterTankerRequests/${req.id}`);
      setFeedback({ type: 'error', text: 'تعذر إرسال تنبيه الاقتراب حالياً.' });
    } finally {
      setBusyId(null);
    }
  };

  useEffect(() => {
    if (!isApprovedActiveDriver || activeGpsOrders.length === 0) {
      setGpsActive(false);
      if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        void broadcastGpsToOrders(pos.coords.latitude, pos.coords.longitude, activeGpsOrders);
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 8000, timeout: 15000 }
    );

    return () => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [isApprovedActiveDriver, activeGpsOrders, broadcastGpsToOrders]);

  const handleManualSyncGps = (req: WaterTankerRequest) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setFeedback({ type: 'error', text: 'المتصفح لا يدعم تحديد الموقع المباشر GPS.' });
      return;
    }
    setSyncingGpsId(req.id);
    setFeedback(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        void broadcastGpsToOrders(pos.coords.latitude, pos.coords.longitude, [req], true)
          .then(() => {
            setFeedback({
              type: 'success',
              text: `تم تحديث موقع عربية المياه للطلب #${req.requestNumber} مباشرة على خريطة العميل.`,
            });
          })
          .finally(() => setSyncingGpsId(null));
      },
      () => {
        setSyncingGpsId(null);
        setFeedback({
          type: 'error',
          text: 'تعذر قراءة موقعك عبر GPS — يرجى السماح بصلاحية الموقع للمتصفح.',
        });
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 5000 }
    );
  };

  const eligibleDispatched = useMemo(() => {
    if (!myDriverProfile || !isApprovedActiveDriver) return [];
    return dispatchedRequests.filter((req) => {
      if (req.status !== 'dispatched_to_drivers' || req.assignedDriverUid !== '') return false;
      if (req.targetDriverUid && req.targetDriverUid !== userUid) return false;
      return myDriverProfile.capacities.includes(req.capacityTons);
    });
  }, [dispatchedRequests, isApprovedActiveDriver, myDriverProfile, userUid]);

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [snoozedDelayMap, setSnoozedDelayMap] = useState<Record<string, number>>({});
  const [confirmCancelReqId, setConfirmCancelReqId] = useState<string | null>(null);
  const [cancelReasonDraft, setCancelReasonDraft] = useState('');
  const notifiedWaterDelayRef = useRef<Set<string>>(new Set());

  const hasAcceptedPendingMove = useMemo(
    () => myAssignedRequests.some((r) => r.status === 'driver_accepted'),
    [myAssignedRequests]
  );

  useEffect(() => {
    if (!hasAcceptedPendingMove) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 20000);
    return () => window.clearInterval(id);
  }, [hasAcceptedPendingMove]);

  const overdueAcceptedRequests = useMemo(() => {
    return myAssignedRequests
      .filter((r) => {
        if (r.status !== 'driver_accepted') return false;
        const snoozeUntil = snoozedDelayMap[r.id] ?? 0;
        if (snoozeUntil > nowMs) return false;
        const refMs = extractTimestampMs(r.updatedAt) ?? extractTimestampMs(r.createdAt);
        return refMs !== null && nowMs - refMs >= WATER_ACCEPT_DELAY_MS;
      })
      .map((r) => {
        const refMs = extractTimestampMs(r.updatedAt) ?? extractTimestampMs(r.createdAt) ?? nowMs;
        return {
          req: r,
          elapsedMinutes: Math.max(WATER_ACCEPT_DELAY_MINUTES, Math.floor((nowMs - refMs) / 60000)),
        };
      });
  }, [myAssignedRequests, nowMs, snoozedDelayMap]);

  useEffect(() => {
    for (const { req, elapsedMinutes } of overdueAcceptedRequests) {
      if (notifiedWaterDelayRef.current.has(req.id)) continue;
      notifiedWaterDelayRef.current.add(req.id);
      triggerHaptic('medium');
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        try {
          new Notification(`تنبيه تأخير طلب مياه #${req.requestNumber}`, {
            body: `مرّ ${elapsedMinutes} دقيقة منذ موافقتك على الطلب دون بدء التحرك للعميل. يمكنك تأكيد الاستمرار أو إلغاء الموافقة لتحويله لسائق آخر.`,
            dir: 'rtl',
            lang: 'ar',
          });
        } catch {
          // Non-blocking notification fallback
        }
      }
    }
  }, [overdueAcceptedRequests]);

  const handleContinueDelayedWaterOrder = (req: WaterTankerRequest) => {
    setSnoozedDelayMap((prev) => ({
      ...prev,
      [req.id]: Date.now() + WATER_ACCEPT_DELAY_MS,
    }));
    notifiedWaterDelayRef.current.delete(req.id);
    setFeedback({
      type: 'success',
      text: `تم تأكيد استمرارك في الطلب #${req.requestNumber} — يرجى سرعة الانتهاء من الملء وتفعيل التحرك للعميل.`,
    });
  };

  const driverStats = useMemo(() => {
    const completed = myAssignedRequests.filter((r) => r.status === 'completed');
    const activeCount = myAssignedRequests.filter(
      (r) => r.status === 'driver_accepted' || r.status === 'on_the_way'
    ).length;
    const totalGross = completed.reduce((acc, r) => acc + (r.finalPriceEgp || 0), 0);
    const totalAppFee = completed.reduce((acc, r) => acc + (r.appFeeEgp || 0), 0);
    const totalDriverNet = completed.reduce((acc, r) => acc + (r.driverNetEgp || 0), 0);
    return { completedCount: completed.length, activeCount, totalGross, totalAppFee, totalDriverNet };
  }, [myAssignedRequests]);

  const toggleCapacity = (cap: WaterTankerCapacity) => {
    setCapacities((prev) => {
      if (prev.includes(cap)) {
        if (prev.length === 1) return prev;
        return prev.filter((c) => c !== cap);
      }
      return [...prev, cap].sort((a, b) => a - b);
    });
  };

  const openNewForm = () => {
    setEditingDriverId(null);
    setDriverName(userProfile?.fullName || userDisplayName || '');
    setPhone(userProfile?.phone || '');
    setTruckPlate('');
    setCapacities([10]);
    setWaterSource('desalination');
    setCoverageArea('مرسى مطروح والمناطق المجاورة');
    setHoseLengthMeters(30);
    setHasPump(true);
    setNotes('');
    setShowForm(true);
    setFeedback(null);
  };

  const openEditForm = (drv: WaterTankerDriver) => {
    setEditingDriverId(drv.id);
    setDriverName(drv.driverName);
    setPhone(drv.phone);
    setTruckPlate(drv.truckPlate);
    setCapacities(drv.capacities.length > 0 ? drv.capacities : [10]);
    setWaterSource(drv.waterSource);
    setCoverageArea(drv.coverageArea);
    setHoseLengthMeters(drv.hoseLengthMeters);
    setHasPump(drv.hasPump);
    setNotes(drv.notes);
    setShowForm(true);
    setFeedback(null);
  };

  const handleSaveDriver = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userUid || !isVerifiedUser) {
      onRequestAuth();
      return;
    }

    const cleanName = driverName.trim().slice(0, 120);
    const cleanPhone = phone.trim().slice(0, 25);
    const cleanPlate = truckPlate.trim().slice(0, 40);
    const cleanArea = coverageArea.trim().slice(0, 200);
    const cleanNotes = notes.trim().slice(0, 400);
    const cleanHose = Math.max(0, Math.min(200, Math.round(hoseLengthMeters || 0)));

    if (cleanName.length < 2) {
      setFeedback({ type: 'error', text: 'يرجى كتابة اسم صاحب العربية / السائق بشكل صحيح.' });
      return;
    }
    if (cleanPhone.length < 8) {
      setFeedback({ type: 'error', text: 'يرجى إدخال رقم موبايل صحيح للتواصل الفوري.' });
      return;
    }
    if (cleanPlate.length < 2) {
      setFeedback({ type: 'error', text: 'يرجى كتابة رقم لوحة العربية أو وصفها.' });
      return;
    }
    if (capacities.length === 0) {
      setFeedback({ type: 'error', text: 'يرجى اختيار سعة واحدة على الأقل (5 / 10 / 20 / 25 طن).' });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    triggerHaptic('medium');

    try {
      if (editingDriverId) {
        const ref = doc(db, 'waterTankerDrivers', editingDriverId);
        await updateDoc(ref, {
          driverName: cleanName,
          phone: cleanPhone,
          truckPlate: cleanPlate,
          capacities,
          waterSource,
          coverageArea: cleanArea,
          hoseLengthMeters: cleanHose,
          hasPump,
          notes: cleanNotes,
          updatedAt: serverTimestamp(),
        });
        setFeedback({ type: 'success', text: 'تم تحديث بيانات عربية المياه بنجاح.' });
      } else {
        const docId = isSupervisor && myDriverProfile ? `wdrv_${Date.now()}` : userUid;
        const payload = {
          ownerUid: userUid,
          driverName: cleanName,
          phone: cleanPhone,
          truckPlate: cleanPlate,
          capacities,
          waterSource,
          coverageArea: cleanArea,
          hoseLengthMeters: cleanHose,
          hasPump,
          available: isSupervisor ? true : false,
          status: isSupervisor ? 'approved' : 'pending',
          active: isSupervisor ? true : false,
          rejectionReason: '',
          approvedByName: isSupervisor ? (userDisplayName || 'المشرف').slice(0, 120) : '',
          notes: cleanNotes,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        await setDoc(doc(db, 'waterTankerDrivers', docId), payload);
        setFeedback({
          type: 'success',
          text: isSupervisor
            ? 'تمت إضافة وتفعيل صاحب عربية المياه بنجاح.'
            : 'تم إرسال طلب انضمامك بنجاح! سيراجعه المشرف ويفعّل حسابك لاستلام طلبات توصيل المياه فوراً.',
        });
      }
      setShowForm(false);
      setEditingDriverId(null);
    } catch (err) {
      handleFirestoreError(
        err,
        editingDriverId ? OperationType.UPDATE : OperationType.CREATE,
        'waterTankerDrivers'
      );
      setFeedback({
        type: 'error',
        text: 'تعذر حفظ بيانات عربية المياه حالياً. تأكد من الاتصال بالإنترنت وحاول مرة أخرى.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleAvailability = async () => {
    if (!myDriverProfile || !isApprovedActiveDriver) return;
    setBusyId('toggle-avail');
    triggerHaptic('light');
    try {
      await updateDoc(doc(db, 'waterTankerDrivers', myDriverProfile.id), {
        available: !myDriverProfile.available,
        updatedAt: serverTimestamp(),
      });
      setFeedback({
        type: 'success',
        text: !myDriverProfile.available
          ? 'تم تفعيل حالة «متاح الآن» — ستظهر عربيتك للمشرف لاستلام طلبات المياه فوراً.'
          : 'تم تحويل حالتك إلى «غير متاح مؤقتاً».',
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `waterTankerDrivers/${myDriverProfile.id}`);
      setFeedback({ type: 'error', text: 'تعذر تحديث حالة الجاهزية الآن.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleAcceptOrder = async (req: WaterTankerRequest) => {
    if (!userUid || !myDriverProfile || !isApprovedActiveDriver) return;
    setBusyId(req.id);
    setFeedback(null);
    triggerHaptic('medium');
    try {
      const reqRef = doc(db, 'waterTankerRequests', req.id);
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(reqRef);
        if (!snap.exists()) {
          throw new Error('NOT_FOUND');
        }
        const current = snap.data() as WaterTankerRequest;
        if (current.status !== 'dispatched_to_drivers' || current.assignedDriverUid !== '') {
          throw new Error('ALREADY_CLAIMED');
        }
        tx.update(reqRef, {
          status: 'driver_accepted',
          assignedDriverUid: userUid,
          assignedDriverName: myDriverProfile.driverName.slice(0, 120),
          assignedDriverPhone: myDriverProfile.phone.slice(0, 25),
          assignedTruckPlate: myDriverProfile.truckPlate.slice(0, 40),
          updatedAt: serverTimestamp(),
        });
      });
      setFeedback({
        type: 'success',
        text: `تم قبول الطلب #${req.requestNumber} بنجاح! املأ المياه من الغراب أولاً، ثم اضغط «تم ملء المياه من الغراب — تفعيل اللوكيشن والتحرك للعميل» ليظهر موقعك المباشر والوقت المتبقي للعميل.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'ALREADY_CLAIMED') {
        setFeedback({
          type: 'error',
          text: 'سبقك سائق آخر وقَبِل هذا الطلب للتو. تابع الطلبات التالية المتاحة.',
        });
      } else {
        handleFirestoreError(err, OperationType.UPDATE, `waterTankerRequests/${req.id}`);
        setFeedback({ type: 'error', text: 'تعذر قبول الطلب حالياً، حاول مرة أخرى.' });
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleAdvanceStatus = async (
    req: WaterTankerRequest,
    nextStatus: 'on_the_way' | 'completed'
  ) => {
    setBusyId(req.id);
    setFeedback(null);
    triggerHaptic('light');
    try {
      const updates: Record<string, unknown> = {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      };
      if (nextStatus === 'on_the_way' && typeof navigator !== 'undefined' && navigator.geolocation) {
        try {
          const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(resolve, reject, {
              enableHighAccuracy: true,
              timeout: 3500,
              maximumAge: 10000,
            });
          });
          updates.driverLat = pos.coords.latitude;
          updates.driverLng = pos.coords.longitude;
          updates.driverLastLocationAt = serverTimestamp();
          const hasCustomerCoords =
            Number.isFinite(req.locationLat) &&
            Number.isFinite(req.locationLng) &&
            (Math.abs(req.locationLat) > 0.001 || Math.abs(req.locationLng) > 0.001);
          const thresholdMeters =
            typeof req.proximityAlertMeters === 'number'
              ? req.proximityAlertMeters
              : DEFAULT_WATER_TANKER_PROXIMITY_METERS;
          if (hasCustomerCoords && thresholdMeters > 0 && !req.proximityAlertTriggeredAt) {
            const distMeters = Math.round(
              haversineDistanceKm(
                { lat: pos.coords.latitude, lng: pos.coords.longitude },
                { lat: req.locationLat, lng: req.locationLng }
              ) * 1000
            );
            if (distMeters <= thresholdMeters) {
              updates.proximityAlertTriggeredAt = serverTimestamp();
              updates.proximityAlertDistanceMeters = Math.max(0, Math.min(10000, distMeters));
            }
          }
          setGpsActive(true);
        } catch {
          // Proceed even if initial GPS fetch times out
        }
      }
      await updateDoc(doc(db, 'waterTankerRequests', req.id), updates);
      setFeedback({
        type: 'success',
        text:
          nextStatus === 'on_the_way'
            ? `تم تأكيد ملء المياه من الغراب للطلب #${req.requestNumber} — اللوكيشن المباشر مفعّل الآن ويظهر للعميل موقعك والوقت المتبقي للوصول.`
            : `تم إتمام تفريغ وتوصيل الطلب #${req.requestNumber} وإيقاف بث اللوكيشن بنجاح!`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `waterTankerRequests/${req.id}`);
      setFeedback({ type: 'error', text: 'تعذر تحديث حالة الطلب حالياً.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelAcceptedWaterRequest = async (req: WaterTankerRequest, customReason?: string) => {
    if (!userUid || req.status !== 'driver_accepted') return;
    setBusyId(req.id);
    setFeedback(null);
    triggerHaptic('medium');
    const cleanReason = (customReason ?? '').trim().slice(0, 140);
    const driverLabel = myDriverProfile?.driverName || userDisplayName || 'سائق عربية المياه';
    try {
      const note = `${POST_ACCEPT_CANCEL_PREFIX}سائق عربية المياه ${driverLabel}${
        cleanReason ? ` (السبب: ${cleanReason})` : ''
      } — يرجى تحويل الطلب وإظهاره لباقي سائقي عربيات المياه فوراً`.slice(0, 400);

      await updateDoc(doc(db, 'waterTankerRequests', req.id), {
        status: 'pending_supervisor',
        targetDriverUid: '',
        assignedDriverUid: '',
        assignedDriverName: '',
        assignedDriverPhone: '',
        assignedTruckPlate: '',
        supervisorNote: note,
        updatedAt: serverTimestamp(),
      });

      void sendSanadNotification({
        recipientScope: 'all_supervisors',
        senderUid: userUid,
        category: 'system',
        title: `تنبيه عاجل: سائق المياه ${driverLabel} ألغى الموافقة على الطلب #${req.requestNumber}`,
        body: `ألغى السائق الطلب (${req.capacityTons} طن — ${req.areaName})${
          cleanReason ? ` (${cleanReason})` : ''
        } — افتح لوحة مشرف عربيات المياه لتحويله لباقي السائقين فوراً حتى لا يتأخر العميل.`,
        targetPage: 'sanad_water',
        targetTab: 'supervisor',
        refId: req.id,
      });

      setConfirmCancelReqId(null);
      setCancelReasonDraft('');
      setFeedback({
        type: 'success',
        text: `تم إلغاء موافقتك على الطلب #${req.requestNumber} وإرسال إشعار فوري للمشرف لتحويله لباقي سائقي عربيات المياه.`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `waterTankerRequests/${req.id}`);
      setFeedback({
        type: 'error',
        text: 'تعذر إلغاء الموافقة حالياً. يرجى المحاولة مرة أخرى.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSupervisorDriverAction = async (
    drv: WaterTankerDriver,
    action: 'approve' | 'pause' | 'reject' | 'delete'
  ) => {
    if (!isSupervisor) return;
    setBusyId(drv.id);
    setFeedback(null);
    try {
      const ref = doc(db, 'waterTankerDrivers', drv.id);
      if (action === 'delete') {
        await deleteDoc(ref);
        setFeedback({ type: 'success', text: `تم حذف ${drv.driverName} من السجل.` });
      } else if (action === 'approve') {
        await updateDoc(ref, {
          status: 'approved',
          active: true,
          available: true,
          rejectionReason: '',
          approvedByName: (userDisplayName || 'المشرف').slice(0, 120),
          updatedAt: serverTimestamp(),
        });
        setFeedback({
          type: 'success',
          text: `تم اعتماد وتفعيل ${drv.driverName} — أصبح جاهزاً لاستلام طلبات توصيل المياه.`,
        });
      } else if (action === 'pause') {
        await updateDoc(ref, {
          active: !drv.active,
          available: !drv.active ? drv.available : false,
          updatedAt: serverTimestamp(),
        });
        setFeedback({
          type: 'success',
          text: drv.active ? 'تم إيقاف الحساب مؤقتاً.' : 'تم إعادة تفعيل الحساب.',
        });
      } else if (action === 'reject') {
        await updateDoc(ref, {
          status: 'rejected',
          active: false,
          available: false,
          rejectionReason: 'لم يستوفِ البيانات المطلوبة — يرجى مراجعة المشرف.',
          updatedAt: serverTimestamp(),
        });
        setFeedback({ type: 'success', text: 'تم رفض الطلب.' });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `waterTankerDrivers/${drv.id}`);
      setFeedback({ type: 'error', text: 'تعذر تنفيذ الإجراء الإداري الآن.' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Urgent 30-Minute Water Tanker Delay Alert Banner */}
      {overdueAcceptedRequests.length > 0 && (
        <div
          role="alert"
          className="rounded-2xl border-2 border-rose-400 bg-gradient-to-l from-rose-50 via-amber-50 to-white p-4 sm:p-5 space-y-3 shadow-sm"
        >
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0 animate-pulse">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="space-y-0.5">
              <h3 className="text-sm sm:text-base font-extrabold text-rose-900">
                تنبيه تأخير بعد الموافقة (+{WATER_ACCEPT_DELAY_MINUTES} دقيقة)
              </h3>
              <p className="text-xs text-rose-800 leading-relaxed">
                مرّ أكثر من نصف ساعة على موافقتك على طلب المياه ولم تبدأ التحرك للعميل بعد. يرجى التأكيد فوراً هل ستستمر في توصيل الطلب أم تلغي الموافقة ليقوم المشرف بتحويله لباقي سائقي عربيات المياه حتى لا يتأخر الطلب.
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            {overdueAcceptedRequests.map(({ req, elapsedMinutes }) => (
              <div
                key={`water-delay-${req.id}`}
                className="bg-white border border-rose-200 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono-nums font-extrabold text-[#13202C]">
                      طلب مياه #{req.requestNumber}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 font-bold text-[11px]">
                      متأخر {elapsedMinutes} دقيقة
                    </span>
                  </div>
                  <div className="text-slate-600">
                    {req.customerName} — عربية {req.capacityTons} طن ({req.areaName})
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busyId === req.id}
                    onClick={() => handleContinueDelayedWaterOrder(req)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer transition-colors disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>موافق — مستمر في التوصيل</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyId === req.id}
                    onClick={() =>
                      void handleCancelAcceptedWaterRequest(
                        req,
                        `تأخير أكثر من ${WATER_ACCEPT_DELAY_MINUTES} دقيقة بعد الموافقة`
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer transition-colors disabled:opacity-50"
                  >
                    <XCircle className="w-4 h-4" />
                    <span>إلغاء الموافقة (تحويل للمشرف)</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Top Banner — Join as Water Tanker Owner */}
      <div className="rounded-2xl border border-sky-200 bg-gradient-to-l from-[#0C4A6E] via-[#0369A1] to-[#13202C] text-white p-5 sm:p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-2 max-w-2xl">
            <div className="flex items-center gap-2 text-xs font-semibold text-sky-200">
              <Droplets className="w-4 h-4 text-cyan-300" />
              <span>{isEn ? 'Sanad Water Fleet Partners' : 'شركاء أسطول سند عربيات مياه'}</span>
              <span aria-hidden="true">·</span>
              <span>{isEn ? '92% Net to Truck Owner' : '92% صافي لصاحب العربية · 8% عمولة التطبيق'}</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-extrabold leading-snug">
              {isEn
                ? 'Own a Water Tanker Truck? Join Sanad Store Now'
                : 'صاحب عربية مياه؟ انضم الآن لمتجر سند'}
            </h2>
            <p className="text-sm text-sky-100/90 leading-relaxed">
              {isEn
                ? 'Receive direct home water delivery orders (5, 10, 20, 25 tons) with exact GPS customer pins, confirmed supervisor pricing, and instant 92% payout.'
                : 'استقبل طلبات توصيل مياه للمنازل (5، 10، 20، 25 طن) مع لوكيشن العميل الدقيق على خرائط جوجل وتسعير واضح من المشرف — نسبة التطبيق 8% فقط و92% صافي لك.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {!userUid || !isVerifiedUser ? (
              <button
                type="button"
                onClick={onRequestAuth}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#F59E0B] hover:bg-[#D97706] text-[#13202C] font-extrabold text-sm transition-colors cursor-pointer whitespace-nowrap"
              >
                <Truck className="w-4 h-4" />
                <span>سجّل دخولك للانضمام الآن</span>
              </button>
            ) : !myDriverProfile ? (
              <button
                type="button"
                onClick={openNewForm}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#F59E0B] hover:bg-[#D97706] text-[#13202C] font-extrabold text-sm transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>سجّل عربيتك وانضم الآن</span>
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                {isApprovedActiveDriver && (
                  <button
                    type="button"
                    disabled={busyId === 'toggle-avail'}
                    onClick={handleToggleAvailability}
                    className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl font-extrabold text-xs sm:text-sm transition-colors cursor-pointer whitespace-nowrap ${
                      myDriverProfile.available
                        ? 'bg-emerald-500 hover:bg-emerald-600 text-white'
                        : 'bg-white/15 hover:bg-white/25 text-white border border-white/30'
                    }`}
                  >
                    <Power className="w-4 h-4" />
                    <span>
                      {myDriverProfile.available ? 'متاح الآن لاستلام الطلبات' : 'غير متاح (اضغط للتفعيل)'}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openEditForm(myDriverProfile)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/25 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>تعديل بيانات العربية</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Feedback Message */}
      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm font-semibold flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 rounded-lg hover:bg-black/5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Driver Registration / Edit Form */}
      {showForm && (
        <form
          onSubmit={handleSaveDriver}
          className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5"
        >
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-base font-extrabold text-[#13202C]">
                {editingDriverId ? 'تعديل بيانات عربية المياه' : 'تسجيل صاحب عربية مياه جديد في متجر سند'}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                نسبة التطبيق {WATER_TANKER_APP_COMMISSION_PERCENT}% فقط من إجمالي كل توصيلة و92% صافي لصاحب العربية.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-extrabold text-[#13202C]">
                اسم صاحب العربية / السائق *
              </label>
              <input
                type="text"
                required
                value={driverName}
                onChange={(e) => setDriverName(e.target.value)}
                placeholder="مثال: محمود عبد الله"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-[#13202C] focus:outline-none focus:border-[#0369A1]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-extrabold text-[#13202C]">
                رقم الموبايل (اتصال + واتساب) *
              </label>
              <input
                type="tel"
                required
                dir="ltr"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="01xxxxxxxxx"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono-nums text-[#13202C] focus:outline-none focus:border-[#0369A1]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-extrabold text-[#13202C]">
                رقم لوحة العربية / موديل الفنطاس *
              </label>
              <input
                type="text"
                required
                value={truckPlate}
                onChange={(e) => setTruckPlate(e.target.value)}
                placeholder="مثال: ج هـ م 4821 — فنطاس استانلس"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-[#13202C] focus:outline-none focus:border-[#0369A1]"
              />
            </div>
          </div>

          {/* Capacities Selection */}
          <div className="space-y-2">
            <label className="block text-xs font-extrabold text-[#13202C]">
              السعات المتاحة لديك (يمكنك اختيار أكثر من سعة إذا لديك أكثر من عربية) *
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {WATER_TANKER_CAPACITIES.map((cap) => {
                const selected = capacities.includes(cap);
                return (
                  <button
                    key={cap}
                    type="button"
                    onClick={() => toggleCapacity(cap)}
                    className={`px-3.5 py-3 rounded-xl border text-center transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#0369A1] text-white border-[#0369A1] font-extrabold'
                        : 'bg-slate-50 text-[#13202C] border-slate-200 hover:border-[#0369A1] font-bold'
                    }`}
                  >
                    <div className="text-sm font-mono-nums">{cap} طن</div>
                    <div
                      className={`text-[11px] font-mono-nums mt-0.5 ${
                        selected ? 'text-sky-100' : 'text-slate-500'
                      }`}
                    >
                      {(cap * 1000).toLocaleString('ar-EG')} لتر
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-extrabold text-[#13202C]">مصدر المياه</label>
              <select
                value={waterSource}
                onChange={(e) => setWaterSource(e.target.value as WaterTankerSourceType)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-[#13202C] focus:outline-none focus:border-[#0369A1]"
              >
                {SOURCE_OPTIONS.map((src) => (
                  <option key={src} value={src}>
                    {WATER_TANKER_SOURCE_LABELS[src].ar}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-extrabold text-[#13202C]">
                مناطق التغطية داخل مطروح *
              </label>
              <input
                type="text"
                required
                value={coverageArea}
                onChange={(e) => setCoverageArea(e.target.value)}
                placeholder="مثال: مرسى مطروح، علم الروم، الكيلو 7"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-[#13202C] focus:outline-none focus:border-[#0369A1]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-extrabold text-[#13202C]">
                طول الخرطوم المتوفر (بالمتر)
              </label>
              <input
                type="number"
                min={0}
                max={200}
                value={hoseLengthMeters}
                onChange={(e) => setHoseLengthMeters(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono-nums text-[#13202C] focus:outline-none focus:border-[#0369A1]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 text-xs font-bold text-[#13202C] cursor-pointer">
              <input
                type="checkbox"
                checked={hasPump}
                onChange={(e) => setHasPump(e.target.checked)}
                className="w-4 h-4 accent-[#0369A1]"
              />
              <span>متوفر موتور رفع للخزانات العلوية</span>
            </label>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-extrabold text-[#13202C]">
              ملاحظات إضافية (اختياري)
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="مواعيد العمل اليومية، شهادة تعقيم الفنطاس، أو مناطق القرى السياحية..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-[#13202C] focus:outline-none focus:border-[#0369A1]"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[#0369A1] hover:bg-[#075985] text-white text-xs sm:text-sm font-extrabold transition-colors disabled:opacity-60 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{submitting ? 'جاري الحفظ...' : 'حفظ وإرسال الطلب'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Driver Account Status Summary */}
      {myDriverProfile && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span className="font-extrabold text-[#13202C] text-base">
                  {myDriverProfile.driverName}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-nums">{myDriverProfile.truckPlate}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-nums">{myDriverProfile.phone}</span>
              </div>
              <div className="text-xs text-slate-600 flex flex-wrap items-center gap-2">
                <span>السعات: {myDriverProfile.capacities.map((c) => `${c} طن`).join(' · ')}</span>
                <span aria-hidden="true">·</span>
                <span>{WATER_TANKER_SOURCE_LABELS[myDriverProfile.waterSource].ar}</span>
                <span aria-hidden="true">·</span>
                <span>خرطوم {myDriverProfile.hoseLengthMeters} متر</span>
                {myDriverProfile.hasPump && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>بموتور رفع</span>
                  </>
                )}
              </div>
            </div>

            <div className="text-xs font-extrabold">
              {myDriverProfile.status === 'pending' && (
                <span className="text-amber-700">بانتظار موافقة المشرف وتفعيل الحساب</span>
              )}
              {myDriverProfile.status === 'rejected' && (
                <span className="text-rose-700">
                  مرفوض {myDriverProfile.rejectionReason ? `— ${myDriverProfile.rejectionReason}` : ''}
                </span>
              )}
              {myDriverProfile.status === 'approved' && !myDriverProfile.active && (
                <span className="text-slate-600">موقوف مؤقتاً من قِبل الإدارة</span>
              )}
              {isApprovedActiveDriver && (
                <span className={myDriverProfile.available ? 'text-emerald-700' : 'text-slate-600'}>
                  {myDriverProfile.available
                    ? 'حساب معتمد · متاح الآن لاستلام الطلبات'
                    : 'حساب معتمد · غير متاح مؤقتاً'}
                </span>
              )}
            </div>
          </div>

          {isApprovedActiveDriver && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-100">
              <div className="rounded-xl bg-slate-50 p-3">
                <div className="text-[11px] text-slate-500">طلبات نشطة حالياً</div>
                <div className="text-lg font-extrabold font-mono-nums text-[#0369A1] mt-0.5">
                  {driverStats.activeCount}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <div className="text-[11px] text-slate-500">توصيلات مكتملة</div>
                <div className="text-lg font-extrabold font-mono-nums text-[#13202C] mt-0.5">
                  {driverStats.completedCount}
                </div>
              </div>
              <div className="rounded-xl bg-emerald-50/70 p-3">
                <div className="text-[11px] text-emerald-800">صافي أرباحك (92%)</div>
                <div className="text-lg font-extrabold font-mono-nums text-emerald-700 mt-0.5">
                  {driverStats.totalDriverNet.toLocaleString('ar-EG')} ج.م
                </div>
              </div>
              <div className="rounded-xl bg-amber-50/70 p-3">
                <div className="text-[11px] text-amber-900">عمولة تطبيق سند (8%)</div>
                <div className="text-lg font-extrabold font-mono-nums text-[#C86D24] mt-0.5">
                  {driverStats.totalAppFee.toLocaleString('ar-EG')} ج.م
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Incoming Dispatched Orders Awaiting Driver Acceptance */}
      {isApprovedActiveDriver && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-extrabold text-[#13202C]">
              طلبات توصيل مرسلة من المشرف بانتظار القبول ({eligibleDispatched.length})
            </h3>
          </div>

          {eligibleDispatched.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
              لا توجد طلبات جديدة بانتظار القبول حالياً. تأكد من تفعيل زر «متاح الآن» لتصلك إشعارات الطلبات فور إرسالها من المشرف.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {eligibleDispatched.map((req) => {
                const mapsUrl =
                  req.locationLink || buildGoogleMapsLink(req.locationLat, req.locationLng);
                return (
                  <div
                    key={req.id}
                    className="rounded-2xl border border-sky-200 bg-white p-5 space-y-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-xs font-mono-nums text-slate-500">
                          #{req.requestNumber} · {WATER_TANKER_TYPE_LABELS[req.waterType].ar}
                        </div>
                        <h4 className="text-lg font-extrabold text-[#13202C] mt-0.5">
                          عربية مياه {req.capacityTons} طن — {req.areaName}
                        </h4>
                      </div>
                      <div className="text-end shrink-0">
                        <div className="text-xs text-slate-500">صافيك (92%)</div>
                        <div className="text-lg font-extrabold font-mono-nums text-emerald-700">
                          {req.driverNetEgp.toLocaleString('ar-EG')} ج.م
                        </div>
                      </div>
                    </div>

                    <div>
                      <ProviderCollectionBadge
                        paymentMethod={req.paymentMethod}
                        amountEgp={req.finalPriceEgp}
                        serviceType="water_tanker"
                        requestId={req.id}
                      />
                    </div>

                    <div className="text-xs text-slate-600 space-y-1.5 bg-slate-50 rounded-xl p-3.5">
                      <div className="flex items-start gap-2">
                        <MapPin className="w-4 h-4 text-[#0369A1] shrink-0 mt-0.5" />
                        <span>{req.address}</span>
                      </div>
                      {req.tankNotes && (
                        <div className="text-slate-500">ملاحظات الخزان: {req.tankNotes}</div>
                      )}
                      {req.supervisorNote && (
                        <div className="text-sky-900 font-semibold">
                          ملاحظة المشرف: {req.supervisorNote}
                        </div>
                      )}
                      <div className="pt-1.5 border-t border-slate-200/70 flex flex-wrap items-center gap-3 font-mono-nums">
                        <span>إجمالي العميل: {req.finalPriceEgp.toLocaleString('ar-EG')} ج.م</span>
                        <span aria-hidden="true">·</span>
                        <span>نسبة التطبيق 8%: {req.appFeeEgp.toLocaleString('ar-EG')} ج.م</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      {mapsUrl && (
                        <a
                          href={mapsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-sky-200 bg-sky-50 text-sky-900 text-xs font-bold hover:bg-sky-100 transition-colors"
                        >
                          <Navigation className="w-3.5 h-3.5" />
                          <span>معاينة اللوكيشن على الخريطة</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => handleAcceptOrder(req)}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-extrabold transition-colors disabled:opacity-60 cursor-pointer ms-auto"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>{busyId === req.id ? 'جاري التأكيد...' : 'قبول الطلب الآن'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Driver's Active & Completed Assigned Orders */}
      {isApprovedActiveDriver && myAssignedRequests.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-base font-extrabold text-[#13202C]">
            طلباتي المقبولة وسجل التوصيلات ({myAssignedRequests.length})
          </h3>
          <div className="space-y-3">
            {myAssignedRequests.map((req) => {
              const meta = WATER_TANKER_STATUS_META[req.status];
              const mapsUrl =
                req.locationLink || buildGoogleMapsLink(req.locationLat, req.locationLng);
              const waUrl = `https://wa.me/${normalizeWhatsAppPhone(req.customerPhone)}?text=${encodeURIComponent(
                `أهلاً بك يا ${req.customerName}، معك سائق عربية المياه (${req.capacityTons} طن) من متجر سند بخصوص الطلب #${req.requestNumber} وجاري التحرك إلى موقعك.`
              )}`;
              return (
                <div
                  key={req.id}
                  className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
                        <span className="font-mono-nums font-bold text-[#13202C]">
                          #{req.requestNumber}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className={`font-bold ${meta.textClass}`}>{meta.labelAr}</span>
                      </div>
                      <h4 className="text-base font-extrabold text-[#13202C] mt-1">
                        {req.customerName} — عربية {req.capacityTons} طن ({req.areaName})
                      </h4>
                      <p className="text-xs text-slate-600 mt-0.5">{req.address}</p>
                    </div>

                    <div className="text-end text-xs font-mono-nums space-y-0.5">
                      <div className="font-extrabold text-[#13202C] text-sm">
                        الإجمالي: {req.finalPriceEgp.toLocaleString('ar-EG')} ج.م
                      </div>
                      <div className="text-emerald-700 font-bold">
                        صافيك (92%): {req.driverNetEgp.toLocaleString('ar-EG')} ج.م
                      </div>
                      <div className="text-slate-500">
                        نسبة سند (8%): {req.appFeeEgp.toLocaleString('ar-EG')} ج.م
                      </div>
                    </div>
                  </div>

                  <div>
                    <ProviderCollectionBadge
                      paymentMethod={req.paymentMethod}
                      amountEgp={req.finalPriceEgp}
                      serviceType="water_tanker"
                      requestId={req.id}
                    />
                  </div>

                  {/* Staged Post-Fill (الغراب) GPS Workflow Banner */}
                  {req.status === 'driver_accepted' && (
                    <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 space-y-2.5">
                      <div className="flex items-start gap-2.5">
                        <Droplets className="w-4.5 h-4.5 text-amber-700 shrink-0 mt-0.5" />
                        <div className="space-y-0.5 text-xs">
                          <div className="font-extrabold text-amber-950">
                            الخطوة الحالية: ملء المياه من الغراب (اللوكيشن متوقف تلقائياً)
                          </div>
                          <p className="text-amber-900 leading-relaxed">
                            لا يتم تفعيل موقعك للعميل أثناء ملء المياه من الغراب. فور انتهاء الملء
                            والتحرك للعميل، اضغط الزر التالي لتفعيل اللوكيشن المباشر وإظهار الوقت
                            المتبقي للعميل.
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          disabled={busyId === req.id}
                          onClick={() => handleAdvanceStatus(req, 'on_the_way')}
                          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#0369A1] hover:bg-[#075985] text-white text-xs sm:text-sm font-extrabold cursor-pointer transition-colors disabled:opacity-60"
                        >
                          <LocateFixed className="w-4 h-4" />
                          <span>
                            {busyId === req.id
                              ? 'جاري تفعيل اللوكيشن...'
                              : 'تم ملء المياه من الغراب — تفعيل اللوكيشن والتحرك للعميل'}
                          </span>
                        </button>

                        {confirmCancelReqId !== req.id && (
                          <button
                            type="button"
                            disabled={busyId === req.id}
                            onClick={() => {
                              setConfirmCancelReqId(req.id);
                              setCancelReasonDraft('');
                            }}
                            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 text-xs font-bold cursor-pointer transition-colors disabled:opacity-60"
                          >
                            <XCircle className="w-4 h-4" />
                            <span>إلغاء الموافقة (ظروف طارئة)</span>
                          </button>
                        )}
                      </div>

                      {confirmCancelReqId === req.id && (
                        <div className="rounded-xl bg-rose-50 border border-rose-300 p-3 space-y-2">
                          <div className="text-xs font-extrabold text-rose-900 flex items-center gap-1.5">
                            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                            <span>
                              تأكيد إلغاء الموافقة على الطلب #{req.requestNumber} وإرساله للمشرف لتحويله لباقي السائقين فوراً
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              value={cancelReasonDraft}
                              onChange={(e) => setCancelReasonDraft(e.target.value)}
                              placeholder="سبب الإلغاء / الظرف الطارئ (اختياري)"
                              className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-rose-200 bg-white text-xs text-[#13202C]"
                            />
                            <button
                              type="button"
                              disabled={busyId === req.id}
                              onClick={() => void handleCancelAcceptedWaterRequest(req, cancelReasonDraft)}
                              className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
                            >
                              {busyId === req.id ? 'جاري الإلغاء...' : 'تأكيد إلغاء الطلب'}
                            </button>
                            <button
                              type="button"
                              disabled={busyId === req.id}
                              onClick={() => {
                                setConfirmCancelReqId(null);
                                setCancelReasonDraft('');
                              }}
                              className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 text-xs font-bold cursor-pointer"
                            >
                              تراجع
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {req.status === 'on_the_way' && (() => {
                    const hasCustomerCoords =
                      Number.isFinite(req.locationLat) &&
                      Number.isFinite(req.locationLng) &&
                      (Math.abs(req.locationLat) > 0.001 || Math.abs(req.locationLng) > 0.001);
                    const hasDriverCoords =
                      typeof req.driverLat === 'number' &&
                      typeof req.driverLng === 'number' &&
                      (Math.abs(req.driverLat) > 0.001 || Math.abs(req.driverLng) > 0.001);
                    const liveDistMeters =
                      hasCustomerCoords && hasDriverCoords
                        ? Math.round(
                            haversineDistanceKm(
                              { lat: req.driverLat!, lng: req.driverLng! },
                              { lat: req.locationLat, lng: req.locationLng }
                            ) * 1000
                          )
                        : null;
                    const estMinutes =
                      liveDistMeters !== null
                        ? Math.max(2, Math.round((liveDistMeters / 1000 / 35) * 60))
                        : null;
                    const thresholdMeters =
                      typeof req.proximityAlertMeters === 'number'
                        ? req.proximityAlertMeters
                        : DEFAULT_WATER_TANKER_PROXIMITY_METERS;
                    const alreadyNotified = Boolean(req.proximityAlertTriggeredAt);
                    return (
                      <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="inline-flex items-center gap-2 font-extrabold text-emerald-950">
                            <Radio className="w-4 h-4 text-emerald-600 animate-pulse shrink-0" />
                            <span>اللوكيشن المباشر مفعّل الآن ويظهر للعميل</span>
                          </div>
                          {liveDistMeters !== null && (
                            <span className="px-2.5 py-1 rounded-lg bg-white border border-emerald-200 text-emerald-900 font-mono-nums font-extrabold text-[11px]">
                              متبقي {formatProximityDistanceAr(liveDistMeters)}
                              {estMinutes !== null ? ` · ~${estMinutes} دقيقة` : ''}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={syncingGpsId === req.id}
                            onClick={() => handleManualSyncGps(req)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-300 bg-white text-emerald-900 text-xs font-extrabold hover:bg-emerald-100 cursor-pointer disabled:opacity-60 whitespace-nowrap"
                          >
                            {syncingGpsId === req.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : gpsActive ? (
                              <Radio className="w-3.5 h-3.5 text-emerald-600 animate-pulse" />
                            ) : (
                              <LocateFixed className="w-3.5 h-3.5 text-emerald-700" />
                            )}
                            <span>
                              {syncingGpsId === req.id
                                ? 'جاري التحديث...'
                                : 'تحديث موقع العربية الآن'}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={busyId === `prox-${req.id}`}
                            onClick={() => handleSendManualProximityAlert(req)}
                            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-extrabold cursor-pointer disabled:opacity-60 whitespace-nowrap transition-colors ${
                              alreadyNotified
                                ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                                : 'border-sky-300 bg-sky-50 text-[#0369A1] hover:bg-sky-100'
                            }`}
                          >
                            <BellRing className="w-3.5 h-3.5" />
                            <span>
                              {busyId === `prox-${req.id}`
                                ? 'جاري التنبيه...'
                                : alreadyNotified
                                  ? 'إعادة تنبيه العميل بالاقتراب'
                                  : 'تنبيه العميل بالاقتراب الآن'}
                            </span>
                          </button>
                          <span className="text-[11px] font-semibold text-emerald-800 font-mono-nums">
                            {alreadyNotified
                              ? 'تم إرسال تنبيه الاقتراب للعميل'
                              : thresholdMeters > 0
                                ? `تنبيه تلقائي عند ${formatProximityDistanceAr(thresholdMeters)}`
                                : 'التنبيه التلقائي متوقف'}
                          </span>
                        </div>
                      </div>
                    );
                  })()}

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                    <a
                      href={`tel:${req.customerPhone}`}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-[#13202C] hover:bg-slate-50"
                    >
                      <Phone className="w-3.5 h-3.5 text-[#0369A1]" />
                      <span className="font-mono-nums">{req.customerPhone}</span>
                    </a>
                    <a
                      href={waUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-bold hover:bg-emerald-100"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>واتساب العميل</span>
                    </a>
                    {mapsUrl && (
                      <a
                        href={mapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-sky-200 bg-sky-50 text-sky-900 text-xs font-bold hover:bg-sky-100"
                      >
                        <Navigation className="w-3.5 h-3.5" />
                        <span>افتح لوكيشن العميل</span>
                      </a>
                    )}

                    {req.status === 'on_the_way' && (
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => handleAdvanceStatus(req, 'completed')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer ms-auto"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>تم التفريغ وإتمام التوصيل</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Supervisor Driver Approval & Fleet Roster */}
      {isSupervisor && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#0369A1]" />
              <div>
                <h3 className="text-base font-extrabold text-[#13202C]">
                  إدارة أصحاب عربيات المياه المسجلين ({allDrivers.length})
                </h3>
                <p className="text-xs text-slate-500">
                  اعتماد السائقين الجدد ومتابعة العربيات المتاحة حالياً لكل سعة.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={openNewForm}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#13202C] hover:bg-[#0369A1] text-white text-xs font-bold transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>إضافة صاحب عربية مباشرة</span>
            </button>
          </div>

          {allDrivers.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-6">
              لا يوجد أصحاب عربيات مياه مسجلون حتى الآن.
            </p>
          ) : (
            <div className="space-y-3">
              {allDrivers.map((drv) => (
                <div
                  key={drv.id}
                  className="rounded-xl border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-extrabold text-[#13202C]">
                      <span>{drv.driverName}</span>
                      <span className="text-xs font-mono-nums font-normal text-slate-500">
                        · {drv.phone}
                      </span>
                      <span className="text-xs font-mono-nums font-normal text-slate-500">
                        · {drv.truckPlate}
                      </span>
                    </div>
                    <div className="text-xs text-slate-600 flex flex-wrap items-center gap-2">
                      <span className="font-bold text-[#0369A1]">
                        السعات: {drv.capacities.map((c) => `${c} طن`).join(' / ')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{drv.coverageArea}</span>
                      <span aria-hidden="true">·</span>
                      <span>خرطوم {drv.hoseLengthMeters}م</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          drv.status === 'approved' && drv.active
                            ? drv.available
                              ? 'text-emerald-700 font-bold'
                              : 'text-slate-500 font-semibold'
                            : drv.status === 'pending'
                              ? 'text-amber-700 font-bold'
                              : 'text-rose-700 font-bold'
                        }
                      >
                        {drv.status === 'pending'
                          ? 'بانتظار الاعتماد'
                          : drv.status === 'rejected'
                            ? 'مرفوض'
                            : !drv.active
                              ? 'موقوف'
                              : drv.available
                                ? 'متاح الآن'
                                : 'غير متاح حالياً'}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {drv.status !== 'approved' && (
                      <button
                        type="button"
                        disabled={busyId === drv.id}
                        onClick={() => handleSupervisorDriverAction(drv, 'approve')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>اعتماد وتفعيل</span>
                      </button>
                    )}
                    {drv.status === 'approved' && (
                      <button
                        type="button"
                        disabled={busyId === drv.id}
                        onClick={() => handleSupervisorDriverAction(drv, 'pause')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-[#13202C] hover:bg-slate-50 cursor-pointer"
                      >
                        {drv.active ? (
                          <>
                            <PauseCircle className="w-3.5 h-3.5 text-amber-600" />
                            <span>إيقاف مؤقت</span>
                          </>
                        ) : (
                          <>
                            <PlayCircle className="w-3.5 h-3.5 text-emerald-600" />
                            <span>إعادة تفعيل</span>
                          </>
                        )}
                      </button>
                    )}
                    {drv.status === 'pending' && (
                      <button
                        type="button"
                        disabled={busyId === drv.id}
                        onClick={() => handleSupervisorDriverAction(drv, 'reject')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-200 text-rose-700 text-xs font-bold hover:bg-rose-50 cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>رفض</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busyId === drv.id}
                      onClick={() => handleSupervisorDriverAction(drv, 'delete')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-rose-600 hover:bg-rose-50 text-xs font-bold cursor-pointer"
                      title="حذف"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
