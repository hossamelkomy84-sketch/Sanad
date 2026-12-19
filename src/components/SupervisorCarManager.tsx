import React, { useMemo, useState } from 'react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  Award,
  Ban,
  Calendar,
  Car,
  CheckCircle2,
  Clock,
  Compass,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  Radio,
  Receipt,
  Send,
  ShieldCheck,
  Star,
  Users,
  Wallet,
  Waves,
  XCircle,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  calculateIntercityCarFees,
  CAR_DRIVER_STATUS_META,
  CAR_INTERCITY_STATUS_META,
  CAR_RIDE_STATUS_META,
  CarDriver,
  CarIntercityRequest,
  CarRide,
  getSanadCarRidePreferenceLabel,
  INTERCITY_APP_FEE_PERCENT,
  resolveSanadCarVehicleType,
  SANAD_BEACH_VEHICLE_META,
  SANAD_CAR_VEHICLE_TYPE_META,
  SanadCarVehicleType,
} from '../types';
import { formatEGP } from '../utils/pricing';
import {
  MATROUH_CAR_PRICING,
  MATROUH_DEFAULT_CENTER,
  resolveCarRideCommission,
} from '../utils/matrouhGeo';
import { buildWhatsAppUrl } from '../utils/whatsappMessages';
import { isTopRatedCarDriver } from '../utils/excellenceBadge';
import { SanadCarTripStatusIndicator } from './SanadCarTripStatusIndicator';
import { NationalIdPhotoPreview } from './NationalIdPhotoUploader';

interface SupervisorCarManagerProps {
  userUid: string;
  userDisplayName: string;
  drivers: CarDriver[];
  rides: CarRide[];
  intercityRequests?: CarIntercityRequest[];
}

export function SupervisorCarManager({
  userUid,
  userDisplayName,
  drivers,
  rides,
  intercityRequests = [],
}: SupervisorCarManagerProps) {
  const [section, setSection] = useState<'drivers' | 'rides' | 'intercity'>('drivers');
  const [driverFilter, setDriverFilter] = useState<'all' | 'pending' | 'approved' | 'online'>('all');
  const [driverVehicleFilter, setDriverVehicleFilter] = useState<'all' | 'taxi' | 'private' | 'beaches_fleet'>('all');
  const [intercityFilter, setIntercityFilter] = useState<'all' | 'beaches' | 'pending_quote' | 'quoted' | 'confirmed'>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  // Per-request quoting form drafts
  const [quotePriceMap, setQuotePriceMap] = useState<Record<string, string>>({});
  const [quoteNoteMap, setQuoteNoteMap] = useState<Record<string, string>>({});
  const [quoteDriverIdMap, setQuoteDriverIdMap] = useState<Record<string, string>>({});

  const approvedDriversList = useMemo(
    () => drivers.filter((d) => d.status === 'approved' && d.active),
    [drivers]
  );

  const stats = useMemo(() => {
    const pendingDrivers = drivers.filter((d) => d.status === 'pending').length;
    const approvedDrivers = drivers.filter((d) => d.status === 'approved' && d.active).length;
    const onlineDrivers = drivers.filter((d) => d.status === 'approved' && d.active && d.isOnline).length;
    const activeRides = rides.filter((r) =>
      ['searching', 'accepted', 'driver_arrived', 'in_progress'].includes(r.status)
    ).length;
    const completedRides = rides.filter((r) => r.status === 'completed');
    let totalFareCompleted = 0;
    let totalLocalCommissionEgp = 0;
    let totalLocalDriverNetEgp = 0;
    let unsettledLocalCommissionEgp = 0;
    let settledLocalCommissionEgp = 0;
    let unsettledLocalRidesCount = 0;

    for (const r of completedRides) {
      const comm = resolveCarRideCommission(r);
      totalFareCompleted += comm.totalFareEgp;
      totalLocalCommissionEgp += comm.commissionAmountEgp;
      totalLocalDriverNetEgp += comm.driverNetEgp;
      const isCash = !r.paymentMethod || r.paymentMethod === 'cod';
      if (isCash) {
        if (r.commissionSettled) {
          settledLocalCommissionEgp += comm.commissionAmountEgp;
        } else {
          unsettledLocalCommissionEgp += comm.commissionAmountEgp;
          unsettledLocalRidesCount += 1;
        }
      } else {
        settledLocalCommissionEgp += comm.commissionAmountEgp;
      }
    }

    const pendingIntercity = intercityRequests.filter((r) => r.status === 'pending_quote').length;
    const confirmedIntercity = intercityRequests.filter((r) => r.status === 'confirmed').length;
    const beachesCount = intercityRequests.filter((r) => r.serviceKind === 'beaches').length;
    const intercityAppFeeTotal = intercityRequests
      .filter((r) => r.status !== 'cancelled')
      .reduce((acc, r) => acc + (r.appFeeAmountEgp || 0), 0);
    return {
      pendingDrivers,
      approvedDrivers,
      onlineDrivers,
      activeRides,
      completedCount: completedRides.length,
      totalFareCompleted: Math.round(totalFareCompleted * 100) / 100,
      totalLocalCommissionEgp: Math.round(totalLocalCommissionEgp * 100) / 100,
      totalLocalDriverNetEgp: Math.round(totalLocalDriverNetEgp * 100) / 100,
      unsettledLocalCommissionEgp: Math.round(unsettledLocalCommissionEgp * 100) / 100,
      settledLocalCommissionEgp: Math.round(settledLocalCommissionEgp * 100) / 100,
      unsettledLocalRidesCount,
      pendingIntercity,
      confirmedIntercity,
      beachesCount,
      intercityAppFeeTotal,
    };
  }, [drivers, rides, intercityRequests]);

  const driverCommissionMap = useMemo(() => {
    const map = new Map<
      string,
      {
        completedCount: number;
        totalFare: number;
        totalCommission: number;
        totalNet: number;
        unsettledCashCommission: number;
        unsettledRideIds: string[];
      }
    >();

    for (const ride of rides) {
      if (ride.status !== 'completed' || !ride.driverId) continue;
      const comm = resolveCarRideCommission(ride);
      const isCash = !ride.paymentMethod || ride.paymentMethod === 'cod';
      const entry = map.get(ride.driverId) ?? {
        completedCount: 0,
        totalFare: 0,
        totalCommission: 0,
        totalNet: 0,
        unsettledCashCommission: 0,
        unsettledRideIds: [],
      };
      entry.completedCount += 1;
      entry.totalFare = Math.round((entry.totalFare + comm.totalFareEgp) * 100) / 100;
      entry.totalCommission = Math.round((entry.totalCommission + comm.commissionAmountEgp) * 100) / 100;
      entry.totalNet = Math.round((entry.totalNet + comm.driverNetEgp) * 100) / 100;
      if (isCash && !ride.commissionSettled) {
        entry.unsettledCashCommission =
          Math.round((entry.unsettledCashCommission + comm.commissionAmountEgp) * 100) / 100;
        entry.unsettledRideIds.push(ride.id);
      }
      map.set(ride.driverId, entry);
    }

    return map;
  }, [rides]);

  const filteredIntercity = useMemo(() => {
    return intercityRequests.filter((r) => {
      if (intercityFilter === 'beaches') return r.serviceKind === 'beaches';
      if (intercityFilter === 'pending_quote') return r.status === 'pending_quote';
      if (intercityFilter === 'quoted') return r.status === 'quoted';
      if (intercityFilter === 'confirmed') return r.status === 'confirmed';
      return true;
    });
  }, [intercityRequests, intercityFilter]);

  function detectBeachFleetKind(d: CarDriver): 'microbus' | 'suzuki' | null {
    const hay = `${d.carBrandModel || ''} ${d.notes || ''}`.toLowerCase();
    if (/ميكروباص|microbus|هاي ?اس|hiace/.test(hay)) return 'microbus';
    if (/سوزوكي|سيزوكي|سوزوكى|سيزوكى|suzuki/.test(hay)) return 'suzuki';
    return null;
  }

  const driverVehicleCounts = useMemo(() => {
    let taxi = 0;
    let privateCar = 0;
    let beachesFleet = 0;
    for (const d of drivers) {
      if (resolveSanadCarVehicleType(d.vehicleType) === 'taxi') taxi += 1;
      else privateCar += 1;
      if (detectBeachFleetKind(d) !== null) beachesFleet += 1;
    }
    return { taxi, private: privateCar, beachesFleet };
  }, [drivers]);

  const filteredDrivers = useMemo(() => {
    return drivers.filter((d) => {
      if (driverVehicleFilter === 'beaches_fleet') {
        if (detectBeachFleetKind(d) === null) return false;
      } else if (
        driverVehicleFilter !== 'all' &&
        resolveSanadCarVehicleType(d.vehicleType) !== driverVehicleFilter
      ) {
        return false;
      }
      if (driverFilter === 'pending') return d.status === 'pending';
      if (driverFilter === 'approved') return d.status === 'approved' && d.active;
      if (driverFilter === 'online') return d.status === 'approved' && d.active && d.isOnline;
      return true;
    });
  }, [drivers, driverFilter, driverVehicleFilter]);

  async function handleApproveDriver(driver: CarDriver) {
    setBusyId(driver.id);
    setFeedback(null);
    try {
      await updateDoc(doc(db, 'carDrivers', driver.id), {
        status: 'approved',
        active: true,
        rejectionReason: '',
        approvedByUid: userUid,
        approvedByName: userDisplayName || 'مشرف سند',
        updatedAt: serverTimestamp(),
      });
      // Initialize PII-free map pin doc (offline until driver toggles shift ON)
      const ratingAvg = driver.ratingCount > 0 ? driver.ratingSum / driver.ratingCount : 0;
      const vType = resolveSanadCarVehicleType(driver.vehicleType);
      await setDoc(
        doc(db, 'carMapPins', driver.id),
        {
          driverUid: driver.ownerUid,
          driverName: driver.driverName,
          vehicleType: vType,
          carBrandModel: driver.carBrandModel,
          carYear: driver.carYear,
          carColor: driver.carColor,
          plateNumber: driver.plateNumber,
          areaLabel: driver.areaLabel || 'مرسى مطروح',
          isOnline: false,
          lat: driver.lat || MATROUH_DEFAULT_CENTER.lat,
          lng: driver.lng || MATROUH_DEFAULT_CENTER.lng,
          ratingAvg: Math.round(ratingAvg * 10) / 10,
          ratingCount: driver.ratingCount || 0,
          tripsCount: driver.tripsCount || 0,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setFeedback(
        `تم اعتماد الكابتن ${driver.driverName} (${SANAD_CAR_VEHICLE_TYPE_META[vType].label} — ${driver.carBrandModel}) بنجاح — يمكنه الآن تفعيل الوردية والظهور على الخريطة.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `carDrivers/${driver.id}`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleRejectDriver(driver: CarDriver) {
    setBusyId(driver.id);
    setFeedback(null);
    try {
      await updateDoc(doc(db, 'carDrivers', driver.id), {
        status: 'rejected',
        active: false,
        isOnline: false,
        rejectionReason: rejectReason.trim() || 'لم تستوفِ البيانات الشروط المطلوبة حالياً',
        approvedByUid: userUid,
        approvedByName: userDisplayName || 'مشرف سند',
        updatedAt: serverTimestamp(),
      });
      await setDoc(
        doc(db, 'carMapPins', driver.id),
        {
          driverUid: driver.ownerUid,
          driverName: driver.driverName,
          vehicleType: resolveSanadCarVehicleType(driver.vehicleType),
          carBrandModel: driver.carBrandModel,
          carYear: driver.carYear,
          carColor: driver.carColor,
          plateNumber: driver.plateNumber,
          areaLabel: driver.areaLabel || 'مرسى مطروح',
          isOnline: false,
          lat: driver.lat || MATROUH_DEFAULT_CENTER.lat,
          lng: driver.lng || MATROUH_DEFAULT_CENTER.lng,
          ratingAvg: 0,
          ratingCount: driver.ratingCount || 0,
          tripsCount: driver.tripsCount || 0,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setRejectingId(null);
      setRejectReason('');
      setFeedback(`تم رفض طلب الكابتن ${driver.driverName}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `carDrivers/${driver.id}`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleSuspendDriver(driver: CarDriver) {
    setBusyId(driver.id);
    setFeedback(null);
    const shouldSuspend = driver.status === 'approved' && driver.active;
    try {
      await updateDoc(doc(db, 'carDrivers', driver.id), {
        status: shouldSuspend ? 'suspended' : 'approved',
        active: !shouldSuspend,
        isOnline: false,
        approvedByUid: userUid,
        approvedByName: userDisplayName || 'مشرف سند',
        updatedAt: serverTimestamp(),
      });
      await setDoc(
        doc(db, 'carMapPins', driver.id),
        {
          driverUid: driver.ownerUid,
          driverName: driver.driverName,
          vehicleType: resolveSanadCarVehicleType(driver.vehicleType),
          carBrandModel: driver.carBrandModel,
          carYear: driver.carYear,
          carColor: driver.carColor,
          plateNumber: driver.plateNumber,
          areaLabel: driver.areaLabel || 'مرسى مطروح',
          isOnline: false,
          lat: driver.lat || MATROUH_DEFAULT_CENTER.lat,
          lng: driver.lng || MATROUH_DEFAULT_CENTER.lng,
          ratingAvg: driver.ratingCount > 0 ? Math.round((driver.ratingSum / driver.ratingCount) * 10) / 10 : 0,
          ratingCount: driver.ratingCount || 0,
          tripsCount: driver.tripsCount || 0,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setFeedback(
        shouldSuspend
          ? `تم إيقاف الكابتن ${driver.driverName} مؤقتاً وإخفاء سيارته من الخريطة.`
          : `تم إعادة تفعيل الكابتن ${driver.driverName} بنجاح.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `carDrivers/${driver.id}`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleChangeDriverVehicleType(driver: CarDriver, nextType: SanadCarVehicleType) {
    setBusyId(driver.id);
    setFeedback(null);
    try {
      await updateDoc(doc(db, 'carDrivers', driver.id), {
        vehicleType: nextType,
        updatedAt: serverTimestamp(),
      });
      if (driver.status === 'approved') {
        await setDoc(
          doc(db, 'carMapPins', driver.id),
          {
            driverUid: driver.ownerUid,
            driverName: driver.driverName,
            vehicleType: nextType,
            carBrandModel: driver.carBrandModel,
            carYear: driver.carYear,
            carColor: driver.carColor,
            plateNumber: driver.plateNumber,
            areaLabel: driver.areaLabel || 'مرسى مطروح',
            isOnline: Boolean(driver.isOnline),
            lat: driver.lat || MATROUH_DEFAULT_CENTER.lat,
            lng: driver.lng || MATROUH_DEFAULT_CENTER.lng,
            ratingAvg: driver.ratingCount > 0 ? Math.round((driver.ratingSum / driver.ratingCount) * 10) / 10 : 0,
            ratingCount: driver.ratingCount || 0,
            tripsCount: driver.tripsCount || 0,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }
      setFeedback(
        `تم تحديث تصنيف سيارة الكابتن ${driver.driverName} إلى «${SANAD_CAR_VEHICLE_TYPE_META[nextType].label}».`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `carDrivers/${driver.id}`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleSupervisorCancelRide(ride: CarRide) {
    setBusyId(ride.id);
    setFeedback(null);
    try {
      await updateDoc(doc(db, 'carRides', ride.id), {
        status: 'cancelled',
        cancelledByRole: 'supervisor',
        cancellationReason: `تم الإلغاء بواسطة الإشراف (${userDisplayName || 'مشرف سند'})`,
        updatedAt: serverTimestamp(),
      });
      setFeedback(`تم إلغاء المشوار رقم ${ride.rideNumber}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `carRides/${ride.id}`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleRideCommissionSettled(ride: CarRide, nextSettled: boolean) {
    setBusyId(ride.id);
    setFeedback(null);
    const comm = resolveCarRideCommission(ride);
    try {
      await updateDoc(doc(db, 'carRides', ride.id), {
        commissionSettled: nextSettled,
        commissionSettledAt: serverTimestamp(),
        commissionSettledByName: nextSettled ? (userDisplayName || 'مشرف سند').slice(0, 120) : '',
        updatedAt: serverTimestamp(),
      });
      setFeedback(
        nextSettled
          ? `تم تأكيد تحصيل عمولة شركة سند (${formatEGP(comm.commissionAmountEgp)}) للمشوار #${ride.rideNumber} بنجاح ✓`
          : `تم التراجع وإعادة عمولة المشوار #${ride.rideNumber} (${formatEGP(comm.commissionAmountEgp)}) كعمولة مستحقة للتحصيل.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `carRides/${ride.id}`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleSettleAllDriverCommissions(
    driver: CarDriver,
    rideIds: string[],
    amountEgp: number
  ) {
    if (rideIds.length === 0) return;
    setBusyId(driver.id);
    setFeedback(null);
    try {
      const settlerName = (userDisplayName || 'مشرف سند').slice(0, 120);
      await Promise.all(
        rideIds.map((rideId) =>
          updateDoc(doc(db, 'carRides', rideId), {
            commissionSettled: true,
            commissionSettledAt: serverTimestamp(),
            commissionSettledByName: settlerName,
            updatedAt: serverTimestamp(),
          })
        )
      );
      setFeedback(
        `تم تأكيد تحصيل كامل عمولة شركة سند المستحقة من الكابتن ${driver.driverName} بإجمالي ${formatEGP(amountEgp)} (عن ${rideIds.length} مشوار) ✓`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `carRides/${rideIds[0]}`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleSendIntercityQuote(
    req: CarIntercityRequest,
    directStatus: 'quoted' | 'confirmed' = 'quoted'
  ) {
    const rawPrice = quotePriceMap[req.id] ?? (req.driverNetPriceEgp > 0 ? String(req.driverNetPriceEgp) : '');
    const numericPrice = Number(rawPrice);
    if (!Number.isFinite(numericPrice) || numericPrice <= 0 || numericPrice > 200000) {
      setFeedback('يرجى إدخال سعر صحيح (صافي صاحب السيارة) أكبر من صفر قبل إرسال التسعيرة.');
      return;
    }

    const fees = calculateIntercityCarFees(numericPrice);
    const selectedDriverId = quoteDriverIdMap[req.id] ?? req.assignedDriverId ?? '';
    const matchedDriver = approvedDriversList.find((d) => d.id === selectedDriverId);
    const noteText = (quoteNoteMap[req.id] ?? req.supervisorNote ?? '').trim().slice(0, 400);

    setBusyId(req.id);
    setFeedback(null);
    try {
      const payload: Record<string, unknown> = {
        status: directStatus,
        driverNetPriceEgp: fees.driverNetPriceEgp,
        appFeePercent: fees.appFeePercent,
        appFeeAmountEgp: fees.appFeeAmountEgp,
        customerTotalEgp: fees.customerTotalEgp,
        assignedDriverId: matchedDriver ? matchedDriver.id : selectedDriverId,
        assignedDriverName: matchedDriver
          ? matchedDriver.driverName
          : selectedDriverId
            ? req.assignedDriverName
            : '',
        assignedDriverPhone: matchedDriver
          ? matchedDriver.driverPhone
          : selectedDriverId
            ? req.assignedDriverPhone
            : '',
        assignedCarInfo: matchedDriver
          ? `${matchedDriver.carBrandModel} (${matchedDriver.carYear}) - ${matchedDriver.carColor} - لوحة: ${matchedDriver.plateNumber}`.slice(0, 180)
          : selectedDriverId
            ? req.assignedCarInfo
            : '',
        quotedByUid: userUid,
        quotedByName: (userDisplayName || 'مشرف سند').slice(0, 120),
        supervisorNote: noteText,
        supervisorSeen: true,
        customerNotified: false,
        quotedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (directStatus === 'confirmed') {
        payload.confirmedAt = serverTimestamp();
      }
      await updateDoc(doc(db, 'carIntercityRequests', req.id), payload);
      setFeedback(
        directStatus === 'confirmed'
          ? `تم تسعير وتأكيد حجز المحافظات #${req.requestNumber} بإجمالي للعميل ${formatEGP(fees.customerTotalEgp)} (صافي الكابتن ${formatEGP(fees.driverNetPriceEgp)} + رسوم مخفية ${formatEGP(fees.appFeeAmountEgp)}).`
          : `تم إرسال التسعيرة الفورية للعميل لطلب #${req.requestNumber} — سيظهر للعميل فقط: ${formatEGP(fees.customerTotalEgp)} (أجر صاحب السيارة الصافي ${formatEGP(fees.driverNetPriceEgp)} بدون خصم).`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `carIntercityRequests/${req.id}`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleCompleteIntercity(req: CarIntercityRequest) {
    setBusyId(req.id);
    setFeedback(null);
    try {
      await updateDoc(doc(db, 'carIntercityRequests', req.id), {
        status: 'completed',
        supervisorSeen: true,
        customerNotified: false,
        completedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setFeedback(`تم تحديث رحلة المحافظات #${req.requestNumber} إلى «مكتملة بنجاح».`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `carIntercityRequests/${req.id}`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleCancelIntercity(req: CarIntercityRequest) {
    setBusyId(req.id);
    setFeedback(null);
    try {
      await updateDoc(doc(db, 'carIntercityRequests', req.id), {
        status: 'cancelled',
        cancellationReason: `تم الإلغاء بواسطة الإشراف (${userDisplayName || 'مشرف سند'})`,
        cancelledByRole: 'supervisor',
        cancelledFreeWithin24hPolicy: true,
        supervisorSeen: true,
        customerNotified: false,
        cancelledAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setFeedback(`تم إلغاء طلب المحافظات #${req.requestNumber}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `carIntercityRequests/${req.id}`);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="rounded-2xl bg-[#13202C] text-white p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-amber-300 text-xs font-extrabold">
            <Car className="w-4 h-4" />
            <span>إدارة خدمة سند كار — محافظة مطروح</span>
          </div>
          <h2 className="text-lg font-extrabold">اعتماد أصحاب السيارات ومتابعة المشاوير المباشرة</h2>
          <p className="text-xs text-slate-300">
            التسعيرة المعتمدة: 60 ج.م داخل كردون الـ 2 كم + 15 ج.م لكل كيلومتر إضافي داخل محافظة مطروح • عمولة شركة سند: {MATROUH_CAR_PRICING.companyCommissionPercent}% تُخصم من كل مشوار وتُحصّل من الكابتن.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
          <div className="px-3 py-2 rounded-xl bg-white/10">
            <div className="font-mono-nums text-lg font-extrabold text-amber-300">
              {stats.pendingDrivers}
            </div>
            <div className="text-[11px] text-slate-300">بانتظار الاعتماد</div>
          </div>
          <div className="px-3 py-2 rounded-xl bg-white/10">
            <div className="font-mono-nums text-lg font-extrabold text-emerald-300">
              {stats.onlineDrivers}
            </div>
            <div className="text-[11px] text-slate-300">متاح على الخريطة</div>
          </div>
          <div className="px-3 py-2 rounded-xl bg-white/10">
            <div className="font-mono-nums text-lg font-extrabold text-sky-300">
              {stats.activeRides}
            </div>
            <div className="text-[11px] text-slate-300">مشاوير نشطة</div>
          </div>
          <div className="px-3 py-2 rounded-xl bg-white/10">
            <div className="font-mono-nums text-lg font-extrabold text-white">
              {formatEGP(stats.totalFareCompleted)}
            </div>
            <div className="text-[11px] text-slate-300">
              مكتمل ({stats.completedCount})
            </div>
          </div>
          <div className="px-3 py-2 rounded-xl bg-rose-500/20 border border-rose-400/30 col-span-2 sm:col-span-1">
            <div className="font-mono-nums text-lg font-extrabold text-amber-300">
              {formatEGP(stats.unsettledLocalCommissionEgp)}
            </div>
            <div className="text-[11px] text-rose-100 font-bold">
              عمولة مستحقة للتحصيل
            </div>
          </div>
        </div>
      </div>

      {feedback && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Section Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200">
          <button
            type="button"
            onClick={() => setSection('drivers')}
            className={`px-4 py-2 rounded-lg text-xs font-extrabold transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
              section === 'drivers'
                ? 'bg-[#13202C] text-white shadow-xs'
                : 'text-slate-600 hover:text-[#13202C]'
            }`}
          >
            <Car className="w-4 h-4" />
            <span>أصحاب السيارات ({drivers.length})</span>
            {stats.pendingDrivers > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-mono-nums">
                {stats.pendingDrivers}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSection('intercity')}
            className={`px-4 py-2 rounded-lg text-xs font-extrabold transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
              section === 'intercity'
                ? 'bg-sky-700 text-white shadow-xs'
                : stats.pendingIntercity > 0
                  ? 'bg-sky-50 text-sky-900 hover:bg-sky-100'
                  : 'text-slate-600 hover:text-[#13202C]'
            }`}
          >
            <Compass className="w-4 h-4" />
            <span>الشواطئ والمحافظات ({intercityRequests.length})</span>
            {stats.pendingIntercity > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-mono-nums">
                {stats.pendingIntercity}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSection('rides')}
            className={`px-4 py-2 rounded-lg text-xs font-extrabold transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
              section === 'rides'
                ? 'bg-[#13202C] text-white shadow-xs'
                : 'text-slate-600 hover:text-[#13202C]'
            }`}
          >
            <Navigation className="w-4 h-4" />
            <span>مشاوير مطروح ({rides.length})</span>
            {stats.activeRides > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-mono-nums">
                {stats.activeRides}
              </span>
            )}
          </button>
        </div>

        {section === 'intercity' && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {(
              [
                { id: 'all', label: `الكل (${intercityRequests.length})` },
                { id: 'beaches', label: `سند شواطئ (${stats.beachesCount})` },
                { id: 'pending_quote', label: `بانتظار التسعيرة (${stats.pendingIntercity})` },
                { id: 'quoted', label: 'بانتظار تأكيد العميل' },
                { id: 'confirmed', label: `حجوزات مؤكدة (${stats.confirmedIntercity})` },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setIntercityFilter(f.id)}
                className={`px-3 py-1.5 rounded-lg font-bold border transition-colors cursor-pointer ${
                  intercityFilter === f.id
                    ? 'bg-sky-700 text-white border-sky-700'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}

        {section === 'drivers' && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {(
              [
                { id: 'all', label: `الكل (${drivers.length})` },
                { id: 'pending', label: `قيد المراجعة (${stats.pendingDrivers})` },
                { id: 'approved', label: `المعتمدون (${stats.approvedDrivers})` },
                { id: 'online', label: `متاح الآن (${stats.onlineDrivers})` },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setDriverFilter(f.id)}
                className={`px-3 py-1.5 rounded-lg font-bold border transition-colors cursor-pointer ${
                  driverFilter === f.id
                    ? 'bg-[#C86D24] text-white border-[#C86D24]'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                }`}
              >
                {f.label}
              </button>
            ))}
            <span className="text-slate-300 mx-0.5">|</span>
            {(
              [
                { id: 'all', label: 'كل الأنواع' },
                { id: 'taxi', label: `تاكسي (${driverVehicleCounts.taxi})` },
                { id: 'private', label: `ملاكي (${driverVehicleCounts.private})` },
                { id: 'beaches_fleet', label: `سند شواطئ (${driverVehicleCounts.beachesFleet})` },
              ] as const
            ).map((vf) => (
              <button
                key={vf.id}
                type="button"
                onClick={() => setDriverVehicleFilter(vf.id)}
                className={`px-2.5 py-1.5 rounded-lg font-bold border transition-colors cursor-pointer ${
                  driverVehicleFilter === vf.id
                    ? vf.id === 'taxi'
                      ? 'bg-amber-400 text-[#13202C] border-amber-500'
                      : vf.id === 'beaches_fleet'
                        ? 'bg-cyan-700 text-white border-cyan-700'
                        : 'bg-[#13202C] text-white border-[#13202C]'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                }`}
              >
                {vf.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* DRIVERS LIST */}
      {section === 'drivers' && (
        <div className="space-y-3">
          {filteredDrivers.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
              لا توجد طلبات أو سيارات في هذا القسم حالياً.
            </div>
          ) : (
            filteredDrivers.map((driver) => {
              const statusMeta = CAR_DRIVER_STATUS_META[driver.status];
              const vType = resolveSanadCarVehicleType(driver.vehicleType);
              const vMeta = SANAD_CAR_VEHICLE_TYPE_META[vType];
              const beachFleetKind = detectBeachFleetKind(driver);
              const nextToggleType: SanadCarVehicleType = vType === 'taxi' ? 'private' : 'taxi';
              const isBusy = busyId === driver.id;
              const driverComm =
                driverCommissionMap.get(driver.id) ?? driverCommissionMap.get(driver.ownerUid);
              return (
                <div
                  key={driver.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm sm:text-base font-extrabold text-[#13202C]">
                          {driver.driverName}
                        </h3>
                        {isTopRatedCarDriver(driver.ratingSum, driver.ratingCount, true) && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-gradient-to-l from-amber-400 to-yellow-300 text-[#13202C] shadow-2xs">
                            <Award className="w-3 h-3 text-[#9A4E12]" />
                            <span>كابتن مميّز ★</span>
                          </span>
                        )}
                        {beachFleetKind ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-extrabold px-2 py-0.5 rounded-md border bg-cyan-50 text-cyan-900 border-cyan-200">
                            <Waves className="w-3 h-3" />
                            <span>
                              {beachFleetKind === 'microbus'
                                ? 'سند شواطئ · ميكروباص'
                                : 'سند شواطئ · سوزوكي'}
                            </span>
                          </span>
                        ) : (
                          <span
                            className={`text-[11px] font-extrabold px-2 py-0.5 rounded-md border ${vMeta.badgeClass}`}
                          >
                            {vMeta.label}
                          </span>
                        )}
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${statusMeta.bgClass} ${statusMeta.textClass}`}
                        >
                          {statusMeta.label}
                        </span>
                        {driver.status === 'approved' && driver.active && (
                          <span
                            className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md border ${
                              driver.isOnline
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                            }`}
                          >
                            <Radio className="w-3 h-3" />
                            {driver.isOnline ? 'الوردية مفعّلة (ظاهر على الخريطة)' : 'الوردية مغلقة'}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1 font-bold text-[#13202C]">
                          <Car className="w-3.5 h-3.5 text-[#C86D24]" />
                          {driver.carBrandModel} ({driver.carYear}) — {driver.carColor}
                        </span>
                        <span className="font-mono-nums font-bold px-2 py-0.5 rounded bg-slate-100 text-[#13202C]">
                          لوحة: {driver.plateNumber}
                        </span>
                        <a
                          href={`tel:${driver.driverPhone}`}
                          className="inline-flex items-center gap-1 text-emerald-700 font-bold hover:underline"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          <span dir="ltr">{driver.driverPhone}</span>
                        </a>
                        {driver.areaLabel && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-slate-400" />
                            {driver.areaLabel}
                          </span>
                        )}
                      </div>

                      {(driver.licenseNumber || driver.notes) && (
                        <div className="text-xs text-slate-500 pt-1">
                          {driver.licenseNumber && (
                            <span className="me-3">رقم الرخصة: {driver.licenseNumber}</span>
                          )}
                          {driver.notes && <span>ملاحظات: {driver.notes}</span>}
                        </div>
                      )}

                      <NationalIdPhotoPreview
                        frontImageUrl={driver.idCardFrontImageUrl}
                        backImageUrl={driver.idCardBackImageUrl}
                        holderName={driver.driverName}
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {driver.status === 'pending' && (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleApproveDriver(driver)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer disabled:opacity-60"
                          >
                            <ShieldCheck className="w-4 h-4" />
                            <span>اعتماد وتفعيل</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setRejectingId(rejectingId === driver.id ? null : driver.id);
                              setRejectReason('');
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold cursor-pointer"
                          >
                            <XCircle className="w-4 h-4" />
                            <span>رفض</span>
                          </button>
                        </>
                      )}

                      {(driver.status === 'approved' || driver.status === 'suspended') && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleToggleSuspendDriver(driver)}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold border cursor-pointer disabled:opacity-60 ${
                            driver.status === 'approved' && driver.active
                              ? 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                              : 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700'
                          }`}
                        >
                          {driver.status === 'approved' && driver.active ? (
                            <>
                              <Ban className="w-4 h-4" />
                              <span>إيقاف مؤقت</span>
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="w-4 h-4" />
                              <span>إعادة التفعيل</span>
                            </>
                          )}
                        </button>
                      )}

                      {driver.status === 'rejected' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleApproveDriver(driver)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer disabled:opacity-60"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>اعتماد الآن</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {rejectingId === driver.id && (
                    <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="اكتب سبب الرفض (يظهر لصاحب السيارة لتعديل طلبه)..."
                        className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs"
                      />
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleRejectDriver(driver)}
                        className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer"
                      >
                        تأكيد الرفض
                      </button>
                    </div>
                  )}

                  {driverComm && driverComm.completedCount > 0 && (
                    <div
                      className={`rounded-xl border p-3 flex flex-col md:flex-row md:items-center md:justify-between gap-2.5 text-xs ${
                        driverComm.unsettledCashCommission > 0
                          ? 'bg-amber-50/90 border-amber-300'
                          : 'bg-emerald-50/60 border-emerald-200'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        <span className="inline-flex items-center gap-1 font-extrabold text-[#13202C]">
                          <Wallet className="w-3.5 h-3.5 text-[#C86D24]" />
                          <span>حساب مشاوير مطروح ({driverComm.completedCount}):</span>
                        </span>
                        <span className="text-slate-700 font-bold">
                          إجمالي الأجرة:{' '}
                          <strong className="font-mono-nums text-[#13202C]">
                            {formatEGP(driverComm.totalFare)}
                          </strong>
                        </span>
                        <span className="text-emerald-800 font-bold">
                          صافي الكابتن:{' '}
                          <strong className="font-mono-nums">{formatEGP(driverComm.totalNet)}</strong>
                        </span>
                        <span className="text-rose-700 font-extrabold">
                          عمولة سند ({MATROUH_CAR_PRICING.companyCommissionPercent}%):{' '}
                          <strong className="font-mono-nums">
                            {formatEGP(driverComm.totalCommission)}
                          </strong>
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {driverComm.unsettledCashCommission > 0 ? (
                          <>
                            <span className="px-2.5 py-1 rounded-lg bg-rose-100 text-rose-800 border border-rose-200 font-extrabold font-mono-nums text-[11px]">
                              مستحق التحصيل: {formatEGP(driverComm.unsettledCashCommission)}
                            </span>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void handleSettleAllDriverCommissions(
                                  driver,
                                  driverComm.unsettledRideIds,
                                  driverComm.unsettledCashCommission
                                )
                              }
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold cursor-pointer disabled:opacity-60"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>تأكيد تحصيل العمولة ✓</span>
                            </button>
                            <a
                              href={buildWhatsAppUrl(
                                driver.driverPhone,
                                `مرحباً كابتن ${driver.driverName} من إدارة سند كار — إجمالي مشاويرك المكتملة: ${formatEGP(driverComm.totalFare)}، صافي حسابك: ${formatEGP(driverComm.totalNet)}، وعمولة شركة سند (${MATROUH_CAR_PRICING.companyCommissionPercent}%) المستحقة للتوريد حالياً: ${formatEGP(driverComm.unsettledCashCommission)} عن عدد ${driverComm.unsettledRideIds.length} مشوار كاش.`
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#13202C] hover:bg-[#1E3346] text-white text-[11px] font-extrabold"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              <span>مطالبة واتساب</span>
                            </a>
                          </>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-extrabold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>لا توجد عمولات مستحقة — تمت التسوية ✓</span>
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                    <div className="flex flex-wrap items-center gap-4">
                      <span>عدد المشاوير المكتملة: <strong className="text-[#13202C] font-mono-nums">{driver.tripsCount || 0}</strong></span>
                      {driver.approvedByName && (
                        <span>المراجعة بواسطة: <strong className="text-[#13202C]">{driver.approvedByName}</strong></span>
                      )}
                      {driver.rejectionReason && (
                        <span className="text-rose-700">سبب الرفض: {driver.rejectionReason}</span>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleChangeDriverVehicleType(driver, nextToggleType)}
                      className="text-[11px] font-bold text-[#13202C] hover:text-[#C86D24] underline cursor-pointer disabled:opacity-50"
                    >
                      تغيير التصنيف إلى {SANAD_CAR_VEHICLE_TYPE_META[nextToggleType].label}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* RIDES LOG */}
      {section === 'rides' && (
        <div className="space-y-3">
          {/* Commission Accounting Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl bg-white border border-slate-200 p-3.5">
              <div className="text-[11px] text-slate-500 font-bold">إجمالي أجرة المشاوير المكتملة</div>
              <div className="font-mono-nums text-lg font-extrabold text-[#13202C]">
                {formatEGP(stats.totalFareCompleted)}
              </div>
              <div className="text-[10px] text-slate-500 font-semibold">
                {stats.completedCount} مشوار مكتمل
              </div>
            </div>
            <div className="rounded-xl bg-white border border-slate-200 p-3.5">
              <div className="text-[11px] text-slate-500 font-bold">
                إجمالي عمولة شركة سند ({MATROUH_CAR_PRICING.companyCommissionPercent}%)
              </div>
              <div className="font-mono-nums text-lg font-extrabold text-[#C86D24]">
                {formatEGP(stats.totalLocalCommissionEgp)}
              </div>
              <div className="text-[10px] text-slate-500 font-semibold">
                صافي الكباتن: {formatEGP(stats.totalLocalDriverNetEgp)}
              </div>
            </div>
            <div className="rounded-xl bg-amber-50 border border-amber-300 p-3.5">
              <div className="text-[11px] text-amber-900 font-bold">عمولة مستحقة التحصيل (كاش)</div>
              <div className="font-mono-nums text-lg font-extrabold text-rose-700">
                {formatEGP(stats.unsettledLocalCommissionEgp)}
              </div>
              <div className="text-[10px] text-amber-900 font-bold">
                عن {stats.unsettledLocalRidesCount} مشوار غير مسوّى
              </div>
            </div>
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5">
              <div className="text-[11px] text-emerald-900 font-bold">عمولة تم تحصيلها / تسويتها</div>
              <div className="font-mono-nums text-lg font-extrabold text-emerald-700">
                {formatEGP(stats.settledLocalCommissionEgp)}
              </div>
              <div className="text-[10px] text-emerald-800 font-semibold">
                محصّلة كاش أو مخصومة إلكترونياً
              </div>
            </div>
          </div>

          {rides.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
              لا توجد مشاوير مسجلة في سند كار بعد.
            </div>
          ) : (
            rides.map((ride) => {
              const meta = CAR_RIDE_STATUS_META[ride.status];
              const canCancel = ['searching', 'accepted', 'driver_arrived'].includes(ride.status);
              const comm = resolveCarRideCommission(ride);
              const isCash = !ride.paymentMethod || ride.paymentMethod === 'cod';
              const isCompleted = ride.status === 'completed';
              return (
                <div
                  key={ride.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-nums text-xs font-extrabold text-[#13202C]">
                        #{ride.rideNumber}
                      </span>
                      <span
                        className={`text-[11px] font-extrabold px-2 py-0.5 rounded-md border ${
                          ride.requestedVehicleType === 'taxi'
                            ? 'bg-amber-100 text-amber-950 border-amber-300'
                            : ride.requestedVehicleType === 'private'
                              ? 'bg-sky-100 text-sky-950 border-sky-300'
                              : 'bg-slate-100 text-slate-700 border-slate-200'
                        }`}
                      >
                        مطلوب: {getSanadCarRidePreferenceLabel(ride.requestedVehicleType)}
                      </span>
                      <span
                        className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${meta.bgClass} ${meta.textClass}`}
                      >
                        {meta.label}
                      </span>
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                        {isCash ? 'كاش مع الكابتن' : 'دفع إلكتروني'}
                      </span>
                      <span className="text-xs font-extrabold text-[#C86D24] font-mono-nums">
                        {formatEGP(comm.totalFareEgp)}
                      </span>
                      <span className="text-[11px] text-slate-500 font-mono-nums">
                        ({ride.distanceKm.toFixed(1)} كم • ~{ride.durationMin} د)
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {isCompleted && isCash && (
                        ride.commissionSettled ? (
                          <div className="inline-flex items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-extrabold">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>
                                تم تحصيل العمولة ({formatEGP(comm.commissionAmountEgp)}) ✓
                                {ride.commissionSettledByName ? ` — ${ride.commissionSettledByName}` : ''}
                              </span>
                            </span>
                            <button
                              type="button"
                              disabled={busyId === ride.id}
                              onClick={() => void handleToggleRideCommissionSettled(ride, false)}
                              className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-[11px] font-bold cursor-pointer"
                            >
                              تراجع
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={busyId === ride.id}
                            onClick={() => void handleToggleRideCommissionSettled(ride, true)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer disabled:opacity-60"
                          >
                            <Receipt className="w-3.5 h-3.5" />
                            <span>تأكيد تحصيل العمولة ({formatEGP(comm.commissionAmountEgp)}) ✓</span>
                          </button>
                        )
                      )}

                      {canCancel && (
                        <button
                          type="button"
                          disabled={busyId === ride.id}
                          onClick={() => void handleSupervisorCancelRide(ride)}
                          className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold cursor-pointer"
                        >
                          إلغاء المشوار
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 3-Part Fare, Sanad Commission & Captain Net Breakdown */}
                  <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 border border-slate-200 p-2.5 text-center text-xs">
                    <div>
                      <div className="text-[10px] text-slate-500 font-bold">إجمالي المشوار</div>
                      <div className="font-mono-nums font-extrabold text-[#13202C]">
                        {formatEGP(comm.totalFareEgp)}
                      </div>
                    </div>
                    <div className="border-x border-slate-200 px-1">
                      <div className="text-[10px] text-rose-700 font-bold">
                        عمولة شركة سند ({comm.commissionPercent}%)
                      </div>
                      <div className="font-mono-nums font-extrabold text-rose-700">
                        - {formatEGP(comm.commissionAmountEgp)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-emerald-700 font-bold">صافي حساب الكابتن</div>
                      <div className="font-mono-nums font-extrabold text-emerald-700">
                        {formatEGP(comm.driverNetEgp)}
                      </div>
                    </div>
                  </div>

                  {/* Live Trip Status Bar */}
                  <SanadCarTripStatusIndicator
                    mode="local"
                    viewerRole="supervisor"
                    ride={ride}
                    compact
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                      <div className="text-[11px] font-bold text-slate-500">العميل</div>
                      <div className="font-bold text-[#13202C]">{ride.customerName}</div>
                      <a
                        href={`tel:${ride.customerPhone}`}
                        className="inline-flex items-center gap-1 text-emerald-700 font-bold"
                        dir="ltr"
                      >
                        <Phone className="w-3 h-3" />
                        {ride.customerPhone}
                      </a>
                    </div>

                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                      <div className="text-[11px] font-bold text-slate-500">الكابتن والسيارة</div>
                      {ride.driverId ? (
                        <>
                          <div className="font-bold text-[#13202C]">
                            {ride.driverName} —{' '}
                            {SANAD_CAR_VEHICLE_TYPE_META[resolveSanadCarVehicleType(ride.vehicleType)].label} •{' '}
                            {ride.carBrandModel} ({ride.plateNumber})
                          </div>
                          <a
                            href={`tel:${ride.driverPhone}`}
                            className="inline-flex items-center gap-1 text-emerald-700 font-bold"
                            dir="ltr"
                          >
                            <Phone className="w-3 h-3" />
                            {ride.driverPhone}
                          </a>
                        </>
                      ) : (
                        <div className="text-amber-700 font-semibold inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" />
                          بانتظار قبول كابتن متاح
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="text-xs text-slate-600 space-y-1">
                    <div>
                      <strong className="text-emerald-700">من:</strong> {ride.pickupLabel}
                    </div>
                    <div>
                      <strong className="text-[#C86D24]">إلى:</strong> {ride.dropoffLabel}
                    </div>
                  </div>

                  {ride.customerRating > 0 && (
                    <div className="inline-flex items-center gap-1.5 text-xs text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg">
                      <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                      <span>تقييم العميل: {ride.customerRating}/5</span>
                      {ride.customerRatingNote && <span>— {ride.customerRatingNote}</span>}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* INTER-GOVERNORATE PRIVATE SEDAN REQUESTS (HIDDEN 10% CUSTOMER FEE) */}
      {section === 'intercity' && (
        <div className="space-y-4">
          <div className="rounded-xl bg-sky-50 border border-sky-200 p-3.5 text-xs text-sky-950 flex flex-wrap items-center justify-between gap-2">
            <div>
              <strong>آلية تسعير توصيل المحافظات:</strong> أدخل{' '}
              <strong className="text-emerald-800">صافي أجر صاحب السيارة بالكامل</strong> (لا يُخصم
              منه شيء)، ويضيف النظام تلقائياً{' '}
              <strong className="text-sky-900">
                {INTERCITY_APP_FEE_PERCENT}% رسوم تطبيق مخفية
              </strong>{' '}
              تُدمج في إجمالي العميل دون ذكر النسبة للعميل وتُرحّل مباشرة لتقارير المالك.
            </div>
            <span className="px-3 py-1 rounded-lg bg-emerald-100 text-emerald-900 font-mono-nums font-extrabold shrink-0">
              أرباح 10% المخفية: {formatEGP(stats.intercityAppFeeTotal)}
            </span>
          </div>

          {filteredIntercity.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
              لا توجد طلبات توصيل إلى المحافظات في هذا التصنيف حالياً.
            </div>
          ) : (
            filteredIntercity.map((req) => {
              const stMeta = CAR_INTERCITY_STATUS_META[req.status];
              const isBusy = busyId === req.id;
              const draftPriceStr =
                quotePriceMap[req.id] ?? (req.driverNetPriceEgp > 0 ? String(req.driverNetPriceEgp) : '');
              const draftPriceNum = Number(draftPriceStr) || 0;
              const previewFees = calculateIntercityCarFees(draftPriceNum);
              const draftDriverId = quoteDriverIdMap[req.id] ?? req.assignedDriverId ?? '';
              const draftNote = quoteNoteMap[req.id] ?? req.supervisorNote ?? '';
              const canEditQuote = req.status === 'pending_quote' || req.status === 'quoted' || req.status === 'confirmed';

              return (
                <div
                  key={req.id}
                  className={`rounded-2xl border bg-white p-4 sm:p-5 shadow-xs space-y-4 ${
                    req.status === 'pending_quote'
                      ? 'border-amber-300 ring-1 ring-amber-100'
                      : 'border-slate-200'
                  }`}
                >
                  {/* Top Summary */}
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono-nums text-xs font-extrabold px-2 py-0.5 rounded bg-slate-100 text-[#13202C]">
                          #{req.requestNumber}
                        </span>
                        {req.serviceKind === 'beaches' && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-extrabold px-2 py-0.5 rounded bg-cyan-50 text-cyan-900 border border-cyan-200">
                            <Waves className="w-3 h-3" />
                            <span>سند شواطئ</span>
                          </span>
                        )}
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${stMeta.bgClass} ${stMeta.textClass}`}
                        >
                          {stMeta.label}
                        </span>
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-amber-50 text-[#9A4E12] border border-amber-200">
                          {req.tripType === 'round_trip' ? 'ذهاب وعودة' : 'ذهاب فقط'}
                        </span>
                      </div>

                      <div className="text-sm sm:text-base font-extrabold text-[#13202C] flex flex-wrap items-center gap-2">
                        <span className="text-emerald-700">{req.pickupLocation}</span>
                        <span className="text-slate-400">←</span>
                        <span className="text-[#C86D24]">{req.destinationGovernorate}</span>
                        {req.destinationDetails && (
                          <span className="text-xs font-medium text-slate-600">
                            ({req.destinationDetails})
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1 font-mono-nums font-bold text-[#13202C]">
                          <Calendar className="w-3.5 h-3.5 text-[#C86D24]" />
                          {req.travelDate} — الساعة {req.travelTime}
                          {req.returnTime ? ` (عودة ${req.returnTime})` : ''}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Users className="w-3.5 h-3.5 text-slate-500" />
                          {req.passengersCount} راكب (
                          {SANAD_BEACH_VEHICLE_META[req.vehicleCategory || 'sedan']?.shortLabelAr ||
                            'ملاكي'}
                          )
                        </span>
                        <span>
                          العميل: <strong className="text-[#13202C]">{req.customerName}</strong>
                        </span>
                        <a
                          href={`tel:${req.customerPhone}`}
                          dir="ltr"
                          className="inline-flex items-center gap-1 text-emerald-700 font-bold hover:underline"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          {req.customerPhone}
                        </a>
                        <a
                          href={buildWhatsAppUrl(
                            req.customerPhone,
                            `مرحباً أ/ ${req.customerName}، بخصوص طلب توصيل سند كار للمحافظات (#${req.requestNumber}) إلى ${req.destinationGovernorate} بتاريخ ${req.travelDate} الساعة ${req.travelTime}.`
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#16A34A] font-bold hover:underline"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          واتساب العميل
                        </a>
                      </div>

                      {req.notes && (
                        <div className="text-xs text-slate-600 bg-slate-50 border border-slate-100 rounded-lg px-3 py-1.5">
                          <strong>ملاحظات العميل:</strong> {req.notes}
                        </div>
                      )}
                    </div>

                    {/* Current Recorded Pricing Summary */}
                    {req.customerTotalEgp > 0 && (
                      <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs space-y-1 min-w-[210px]">
                        <div className="flex justify-between gap-3">
                          <span className="text-slate-600">صافي صاحب السيارة:</span>
                          <strong className="font-mono-nums text-[#13202C]">
                            {formatEGP(req.driverNetPriceEgp)}
                          </strong>
                        </div>
                        <div className="flex justify-between gap-3 text-emerald-800">
                          <span>رسوم التطبيق 10% (مخفية):</span>
                          <strong className="font-mono-nums">
                            + {formatEGP(req.appFeeAmountEgp)}
                          </strong>
                        </div>
                        <div className="flex justify-between gap-3 pt-1 border-t border-slate-200 text-[#C86D24]">
                          <span className="font-bold">الإجمالي للعميل:</span>
                          <strong className="font-mono-nums">
                            {formatEGP(req.customerTotalEgp)}
                          </strong>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Live Intercity Trip Status Bar */}
                  {(req.status === 'confirmed' || req.status === 'completed') && (
                    <SanadCarTripStatusIndicator
                      mode="intercity"
                      viewerRole="supervisor"
                      intercityTrip={req}
                      compact
                    />
                  )}

                  {/* Supervisor Instant Pricing & Driver Assignment Form */}
                  {canEditQuote && (
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <div className="space-y-1">
                          <label className="block text-[11px] font-extrabold text-[#13202C]">
                            صافي سعر صاحب السيارة (ج.م) — بدون أي خصم منه *
                          </label>
                          <input
                            type="number"
                            min={100}
                            max={200000}
                            step={10}
                            value={draftPriceStr}
                            onChange={(e) =>
                              setQuotePriceMap((prev) => ({ ...prev, [req.id]: e.target.value }))
                            }
                            placeholder="مثال: 1500"
                            className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-mono-nums font-bold focus:outline-none focus:border-[#C86D24]"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="block text-[11px] font-extrabold text-[#13202C]">
                            تعيين صاحب سيارة معتمد (اختياري)
                          </label>
                          <select
                            value={draftDriverId}
                            onChange={(e) =>
                              setQuoteDriverIdMap((prev) => ({ ...prev, [req.id]: e.target.value }))
                            }
                            className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold focus:outline-none focus:border-[#C86D24]"
                          >
                            <option value="">— سيتم التعيين لاحقاً —</option>
                            {[...approvedDriversList]
                              .sort((a, b) => {
                                if (req.serviceKind !== 'beaches') return 0;
                                const aKind = detectBeachFleetKind(a);
                                const bKind = detectBeachFleetKind(b);
                                const aMatch = req.vehicleCategory && aKind === req.vehicleCategory ? 2 : aKind ? 1 : 0;
                                const bMatch = req.vehicleCategory && bKind === req.vehicleCategory ? 2 : bKind ? 1 : 0;
                                return bMatch - aMatch;
                              })
                              .map((d) => {
                                const bKind = detectBeachFleetKind(d);
                                const bTag =
                                  bKind === 'microbus'
                                    ? '[سند شواطئ · ميكروباص] '
                                    : bKind === 'suzuki'
                                      ? '[سند شواطئ · سوزوكي] '
                                      : '';
                                return (
                                  <option key={d.id} value={d.id}>
                                    {bTag}
                                    {d.driverName} — {d.carBrandModel} ({d.plateNumber})
                                  </option>
                                );
                              })}
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label className="block text-[11px] font-extrabold text-[#13202C]">
                            ملاحظة للعميل مع التسعيرة (لا تذكر الـ 10%)
                          </label>
                          <input
                            type="text"
                            maxLength={400}
                            value={draftNote}
                            onChange={(e) =>
                              setQuoteNoteMap((prev) => ({ ...prev, [req.id]: e.target.value }))
                            }
                            placeholder="مثال: سيارة حديثة ومكيّفة جاهزة في الموعد..."
                            className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs focus:outline-none focus:border-[#C86D24]"
                          />
                        </div>
                      </div>

                      {/* Automatic 10% Hidden Fee Live Preview */}
                      {draftPriceNum > 0 && (
                        <div className="p-3 rounded-xl bg-white border border-emerald-200 grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                          <div>
                            <div className="text-[10px] text-slate-500">أجر صاحب السيارة (100% له)</div>
                            <div className="font-mono-nums font-extrabold text-[#13202C]">
                              {formatEGP(previewFees.driverNetPriceEgp)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-emerald-800 font-bold">
                              + رسوم التطبيق 10% (مخفية عن العميل)
                            </div>
                            <div className="font-mono-nums font-extrabold text-emerald-700">
                              + {formatEGP(previewFees.appFeeAmountEgp)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-[#9A4E12] font-bold">
                              = الإجمالي الظاهر للعميل فقط
                            </div>
                            <div className="font-mono-nums font-extrabold text-[#C86D24]">
                              {formatEGP(previewFees.customerTotalEgp)}
                            </div>
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSendIntercityQuote(req, 'quoted')}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-extrabold cursor-pointer disabled:opacity-60"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>
                            {req.status === 'pending_quote'
                              ? 'إرسال التسعيرة للعميل فوراً'
                              : 'تحديث التسعيرة / الكابتن'}
                          </span>
                        </button>

                        {req.status !== 'confirmed' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSendIntercityQuote(req, 'confirmed')}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer disabled:opacity-60"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>تسعير وتأكيد الحجز مباشرة</span>
                          </button>
                        )}

                        {req.status === 'confirmed' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleCompleteIntercity(req)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-extrabold cursor-pointer disabled:opacity-60"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>تمت الرحلة بنجاح ✓</span>
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleCancelIntercity(req)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold cursor-pointer disabled:opacity-60"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>إلغاء</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
