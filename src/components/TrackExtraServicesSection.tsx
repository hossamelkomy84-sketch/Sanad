import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CalendarCheck2,
  Camera,
  Car,
  CheckCircle2,
  ChevronLeft,
  Clock,
  Loader2,
  MapPin,
  Phone,
  Pill,
  Users,
  X,
  ZoomIn,
} from 'lucide-react';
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
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  CAR_INTERCITY_STATUS_META,
  CarIntercityRequest,
  PHARMACY_PRESCRIPTION_STATUS_META,
  PharmacyPrescriptionRequest,
} from '../types';
import { formatEGP } from '../utils/pricing';
import { sendSanadNotification } from '../utils/sanadNotifications';

interface TrackExtraServicesSectionProps {
  userUid: string | null;
  onOpenPharmacyPrescription?: () => void;
  onOpenSanadBeaches?: () => void;
}

const VEHICLE_LABELS: Record<string, string> = {
  sedan: 'سيارة ملاكي (حتى 4 ركاب)',
  suzuki: 'سيارة سوزوكي (حتى 7 ركاب)',
  microbus: 'ميكروباص (حتى 14 راكباً)',
};

function getTsMs(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
  if (typeof ts === 'object' && ts !== null) {
    const obj = ts as { toMillis?: () => number; seconds?: number };
    if (typeof obj.toMillis === 'function') {
      try {
        return obj.toMillis();
      } catch {
        // Fallback to seconds below
      }
    }
    if (typeof obj.seconds === 'number' && Number.isFinite(obj.seconds)) {
      return obj.seconds * 1000;
    }
  }
  return 0;
}

function formatShortAr(ts: unknown): string {
  const ms = getTsMs(ts);
  if (!ms) return 'الآن';
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return 'الآن';
  }
}

export const TrackExtraServicesSection: React.FC<TrackExtraServicesSectionProps> = ({
  userUid,
  onOpenPharmacyPrescription,
  onOpenSanadBeaches,
}) => {
  const [prescriptions, setPrescriptions] = useState<PharmacyPrescriptionRequest[]>([]);
  const [beachTrips, setBeachTrips] = useState<CarIntercityRequest[]>([]);
  const [confirmBusyId, setConfirmBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);

  useEffect(() => {
    if (!userUid) {
      setPrescriptions([]);
      setBeachTrips([]);
      return;
    }

    const qRx = query(
      collection(db, 'pharmacyPrescriptions'),
      where('customerId', '==', userUid),
      limit(20)
    );
    const unsubRx = onSnapshot(
      qRx,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<PharmacyPrescriptionRequest, 'id'>),
        }));
        list.sort((a, b) => getTsMs(b.createdAt) - getTsMs(a.createdAt));
        setPrescriptions(list);
      },
      (err) => {
        console.warn('TrackExtraServicesSection prescriptions listener error:', err);
      }
    );

    const qCar = query(
      collection(db, 'carIntercityRequests'),
      where('customerId', '==', userUid),
      limit(20)
    );
    const unsubCar = onSnapshot(
      qCar,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<CarIntercityRequest, 'id'>),
        }));
        list.sort((a, b) => getTsMs(b.createdAt) - getTsMs(a.createdAt));
        setBeachTrips(list);
      },
      (err) => {
        console.warn('TrackExtraServicesSection carIntercityRequests listener error:', err);
      }
    );

    return () => {
      unsubRx();
      unsubCar();
    };
  }, [userUid]);

  const handleConfirmPrescription = async (req: PharmacyPrescriptionRequest) => {
    if (!userUid) return;
    setConfirmBusyId(req.id);
    setActionError(null);
    try {
      await updateDoc(doc(db, 'pharmacyPrescriptions', req.id), {
        status: 'confirmed',
        supervisorSeen: false,
        customerNotified: true,
        confirmedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const grandTotal = (req.quotedTotalEgp || 0) + (req.deliveryFeeEgp || 0);
      void sendSanadNotification({
        recipientScope: 'store_ops',
        senderUid: userUid,
        category: 'pharmacy',
        title: `تأكيد طلب روشتة (${req.requestNumber})`,
        body: `وافق ${req.customerName} على تسعيرة الروشتة (${formatEGP(grandTotal)}) من صفحة التتبع وجاهز للتجهيز.`,
        targetPage: 'supervisor',
        targetTab: 'pharmacy_prescriptions',
        refId: req.id,
      });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `pharmacyPrescriptions/${req.id}`);
      } catch (wrapped) {
        setActionError(
          wrapped instanceof Error ? wrapped.message : 'تعذر تأكيد طلب الروشتة حالياً.'
        );
      }
    } finally {
      setConfirmBusyId(null);
    }
  };

  if (!userUid) return null;

  const hasAny = prescriptions.length > 0 || beachTrips.length > 0;

  if (!hasAny) {
    return (
      <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {onOpenPharmacyPrescription && (
          <button
            type="button"
            onClick={onOpenPharmacyPrescription}
            className="flex items-center justify-between gap-3 p-4 rounded-2xl bg-gradient-to-l from-teal-50 via-white to-white border border-teal-200/80 hover:border-[#0F766E] text-right transition-all cursor-pointer group"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
                <Camera className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-extrabold text-[#13202C] truncate">
                  اطلب روشتتك من صيدلية سند
                </div>
                <div className="text-[11px] text-slate-600 truncate">
                  صوّر الروشتة وتابع التسعيرة والتوصيل من هنا مباشرة
                </div>
              </div>
            </div>
            <ChevronLeft className="w-4 h-4 text-[#0F766E] shrink-0 transition-transform group-hover:-translate-x-0.5" />
          </button>
        )}
        {onOpenSanadBeaches && (
          <button
            type="button"
            onClick={onOpenSanadBeaches}
            className="flex items-center justify-between gap-3 p-4 rounded-2xl bg-gradient-to-l from-sky-50 via-white to-white border border-sky-200/80 hover:border-sky-600 text-right transition-all cursor-pointer group"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-sky-600/10 text-sky-700 flex items-center justify-center shrink-0">
                <Car className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-extrabold text-[#13202C] truncate">
                  احجز رحلة مع سند شواطئ
                </div>
                <div className="text-[11px] text-slate-600 truncate">
                  ملاكي أو سوزوكي أو ميكروباص ذهاب وعودة لجميع شواطئ مطروح
                </div>
              </div>
            </div>
            <ChevronLeft className="w-4 h-4 text-sky-700 shrink-0 transition-transform group-hover:-translate-x-0.5" />
          </button>
        )}
      </section>
    );
  }

  return (
    <section className="space-y-4">
      {actionError && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-2.5 text-xs font-semibold text-rose-800 flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {actionError}
          </span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-rose-700 font-bold cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      )}

      {/* Pharmacy Prescriptions Live Tracking */}
      {prescriptions.length > 0 && (
        <div className="bg-white border border-teal-200/85 rounded-2xl p-4 sm:p-5 space-y-3.5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-teal-100">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
                <Pill className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-display text-sm sm:text-base font-extrabold text-[#13202C]">
                  روشتات صيدلية سند ({prescriptions.length})
                </h2>
                <p className="text-[11px] text-slate-500">
                  تتبع تسعيرة الصيدلي وتأكيد التوصيل لحظة بلحظة
                </p>
              </div>
            </div>
            {onOpenPharmacyPrescription && (
              <button
                type="button"
                onClick={onOpenPharmacyPrescription}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0B5D57] text-white text-xs font-bold transition-colors cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>إرسال روشتة جديدة</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {prescriptions.map((req) => {
              const meta = PHARMACY_PRESCRIPTION_STATUS_META[req.status];
              const grandTotal = (req.quotedTotalEgp || 0) + (req.deliveryFeeEgp || 0);
              const isBusy = confirmBusyId === req.id;

              return (
                <article
                  key={req.id}
                  className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 flex flex-col gap-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {req.prescriptionImageUrl && (
                        <button
                          type="button"
                          onClick={() => setLightboxImage(req.prescriptionImageUrl)}
                          className="relative w-12 h-12 rounded-lg overflow-hidden border border-teal-200 bg-white shrink-0 group cursor-pointer"
                          title="عرض صورة الروشتة بحجم كامل"
                        >
                          <img
                            src={req.prescriptionImageUrl}
                            alt={`روشتة ${req.requestNumber}`}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                            <ZoomIn className="w-4 h-4 text-white" />
                          </span>
                        </button>
                      )}
                      <div className="min-w-0">
                        <div className="font-mono-nums text-xs font-extrabold text-[#13202C]">
                          {req.requestNumber}
                        </div>
                        <div className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                          <Clock className="w-3 h-3" />
                          <span>{formatShortAr(req.createdAt)}</span>
                        </div>
                      </div>
                    </div>

                    <span
                      className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border shrink-0 ${meta.bgClass} ${meta.textClass}`}
                    >
                      {meta.labelAr}
                    </span>
                  </div>

                  <div className="text-xs text-slate-600 flex items-start gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#0F766E] shrink-0 mt-0.5" />
                    <span className="line-clamp-2">{req.deliveryAddress}</span>
                  </div>

                  {req.quotedTotalEgp > 0 && (
                    <div className="rounded-lg bg-white border border-teal-200/80 p-2.5 space-y-1 text-xs">
                      <div className="flex items-center justify-between text-slate-600">
                        <span>سعر الأدوية</span>
                        <span className="font-mono-nums font-bold text-[#13202C]">
                          {formatEGP(req.quotedTotalEgp)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-slate-600">
                        <span>رسوم التوصيل</span>
                        <span className="font-mono-nums font-bold text-[#13202C]">
                          {req.deliveryFeeEgp > 0 ? formatEGP(req.deliveryFeeEgp) : 'مجاناً'}
                        </span>
                      </div>
                      <div className="pt-1 border-t border-slate-100 flex items-center justify-between font-extrabold text-[#0F766E]">
                        <span>الإجمالي</span>
                        <span className="font-mono-nums text-sm">{formatEGP(grandTotal)}</span>
                      </div>
                      {req.pharmacistNote && (
                        <p className="text-[11px] text-slate-600 pt-1 border-t border-slate-100">
                          ملاحظة الصيدلي: {req.pharmacistNote}
                        </p>
                      )}
                    </div>
                  )}

                  {req.status === 'quoted' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleConfirmPrescription(req)}
                      className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0B5D57] text-white text-xs font-extrabold transition-colors cursor-pointer disabled:opacity-60"
                    >
                      {isBusy ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4" />
                      )}
                      <span>تأكيد الطلب بالسعر ({formatEGP(grandTotal)})</span>
                    </button>
                  )}

                  {req.status === 'cancelled' && req.cancellationReason && (
                    <p className="text-[11px] text-rose-700 font-semibold">
                      سبب الإلغاء: {req.cancellationReason}
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* Sanad Beaches & Intercity Trips Live Tracking */}
      {beachTrips.length > 0 && (
        <div className="bg-white border border-sky-200/85 rounded-2xl p-4 sm:p-5 space-y-3.5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-sky-100">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-sky-600/10 text-sky-700 flex items-center justify-center shrink-0">
                <Car className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-display text-sm sm:text-base font-extrabold text-[#13202C]">
                  حجوزات سند شواطئ ورحلات سند كار ({beachTrips.length})
                </h2>
                <p className="text-[11px] text-slate-500">
                  تتبع رحلات الشواطئ والملاهي المائية والسفر للمحافظات مع تفاصيل السيارة والكابتن
                </p>
              </div>
            </div>
            {onOpenSanadBeaches && (
              <button
                type="button"
                onClick={onOpenSanadBeaches}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold transition-colors cursor-pointer"
              >
                <Car className="w-3.5 h-3.5" />
                <span>إدارة وحجز رحلة</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {beachTrips.map((trip) => {
              const statusMeta = CAR_INTERCITY_STATUS_META[trip.status] || {
                label: trip.status,
                bgClass: 'bg-slate-100 border-slate-200',
                textClass: 'text-slate-700',
              };
              const isBeach = trip.serviceKind === 'beaches';
              const vehicleLabel = trip.vehicleCategory
                ? VEHICLE_LABELS[trip.vehicleCategory] || trip.vehicleCategory
                : 'سيارة ملاكي';

              return (
                <article
                  key={trip.id}
                  className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 flex flex-col gap-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md ${
                            isBeach
                              ? 'bg-sky-100 text-sky-800'
                              : 'bg-amber-100 text-amber-900'
                          }`}
                        >
                          {isBeach ? 'سند شواطئ' : 'رحلة محافظات'}
                        </span>
                        <span className="font-mono-nums text-xs font-extrabold text-[#13202C]">
                          {trip.requestNumber}
                        </span>
                      </div>
                      <h3 className="text-sm font-extrabold text-[#13202C] mt-1 truncate">
                        {trip.destinationGovernorate}
                      </h3>
                    </div>

                    <span
                      className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border shrink-0 ${statusMeta.bgClass} ${statusMeta.textClass}`}
                    >
                      {statusMeta.label}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-600 bg-white border border-slate-200/70 rounded-lg p-2.5">
                    <div className="flex items-center gap-1.5">
                      <CalendarCheck2 className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                      <span className="font-mono-nums font-semibold">
                        {trip.travelDate} · {trip.travelTime}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                      <span>
                        {trip.passengersCount} ركاب ·{' '}
                        {trip.tripType === 'round_trip' ? 'ذهاب وعودة' : 'ذهاب فقط'}
                      </span>
                    </div>
                    <div className="col-span-2 flex items-center gap-1.5 text-slate-700 font-semibold">
                      <Car className="w-3.5 h-3.5 text-[#C86D24] shrink-0" />
                      <span>{vehicleLabel}</span>
                      {trip.returnTime && (
                        <span className="text-sky-700 font-mono-nums mr-auto">
                          · العودة: {trip.returnTime}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="text-xs text-slate-600 flex items-start gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#C86D24] shrink-0 mt-0.5" />
                    <span className="line-clamp-1">التحرك من: {trip.pickupLocation}</span>
                  </div>

                  {trip.customerTotalEgp > 0 && (
                    <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-emerald-50/70 border border-emerald-200/80 text-xs">
                      <span className="font-bold text-emerald-900">التكلفة الإجمالية للرحلة</span>
                      <span className="font-mono-nums text-sm font-extrabold text-emerald-800">
                        {formatEGP(trip.customerTotalEgp)}
                      </span>
                    </div>
                  )}

                  {trip.assignedDriverName && (
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-700 bg-white border border-slate-200/80 rounded-lg px-3 py-2">
                      <span className="font-bold truncate">
                        الكابتن: {trip.assignedDriverName}
                        {trip.assignedCarInfo ? ` (${trip.assignedCarInfo})` : ''}
                      </span>
                      {trip.assignedDriverPhone && (
                        <a
                          href={`tel:${trip.assignedDriverPhone}`}
                          className="inline-flex items-center gap-1 text-sky-700 font-bold shrink-0"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          <span>اتصال</span>
                        </a>
                      )}
                    </div>
                  )}

                  {onOpenSanadBeaches && (
                    <button
                      type="button"
                      onClick={onOpenSanadBeaches}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white hover:bg-sky-50 border border-sky-200 text-sky-800 text-xs font-bold transition-colors cursor-pointer"
                    >
                      <span>عرض التفاصيل الكاملة والتأكيد في سند كار</span>
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* Lightbox for Prescription Photo */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-[95] bg-[#13202C]/85 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
          role="dialog"
          aria-modal="true"
          aria-label="صورة الروشتة"
        >
          <div
            className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <span className="text-sm font-bold text-[#13202C]">معاينة صورة الروشتة</span>
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 overflow-auto bg-slate-50 flex items-center justify-center">
              <img
                src={lightboxImage}
                alt="معاينة الروشتة"
                referrerPolicy="no-referrer"
                className="max-w-full max-h-[75vh] object-contain rounded-xl border border-slate-200 bg-white"
              />
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
