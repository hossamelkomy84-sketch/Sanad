import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  MessageSquare,
  Package,
  Phone,
  Pill,
  Search,
  Send,
  Truck,
  X,
  XCircle,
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
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { formatEGP, PHARMACY_COMMISSION_PERCENT } from '../utils/pricing';
import { buildWhatsAppUrl } from '../utils/whatsappMessages';
import { sendSanadNotification } from '../utils/sanadNotifications';
import {
  PHARMACY_PRESCRIPTION_STATUS_META,
  PharmacyPrescriptionRequest,
  PharmacyPrescriptionStatus,
} from '../types';

interface SupervisorPharmacyPrescriptionsManagerProps {
  supervisorUid: string;
  supervisorName: string;
}

const FILTER_TABS: Array<{ id: 'all' | PharmacyPrescriptionStatus; label: string }> = [
  { id: 'all', label: 'الكل' },
  { id: 'pending_review', label: 'بانتظار التسعير' },
  { id: 'quoted', label: 'تم التسعير' },
  { id: 'confirmed', label: 'مؤكد من العميل' },
  { id: 'preparing', label: 'جارٍ التجهيز' },
  { id: 'out_for_delivery', label: 'في الطريق' },
  { id: 'delivered', label: 'تم التوصيل' },
  { id: 'cancelled', label: 'ملغي' },
];

const PAYMENT_LABELS: Record<string, string> = {
  cod: 'الدفع عند الاستلام',
  instapay_wallet: 'إنستا باي / محفظة',
  visa: 'بطاقة بنكية (فيزا)',
};

function getTimestampMillis(ts: unknown): number {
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

function formatDateTime(ts: unknown): string {
  const ms = getTimestampMillis(ts);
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

export const SupervisorPharmacyPrescriptionsManager: React.FC<
  SupervisorPharmacyPrescriptionsManagerProps
> = ({ supervisorUid, supervisorName }) => {
  const [requests, setRequests] = useState<PharmacyPrescriptionRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | PharmacyPrescriptionStatus>('all');
  const [searchTerm, setSearchTerm] = useState('');

  const [quoteDrafts, setQuoteDrafts] = useState<
    Record<string, { medicinesTotal: string; deliveryFee: string; note: string }>
  >({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [cancelTargetId, setCancelTargetId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  useEffect(() => {
    const q = query(collection(db, 'pharmacyPrescriptions'), limit(60));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: PharmacyPrescriptionRequest[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<PharmacyPrescriptionRequest, 'id'>),
        }));
        list.sort((a, b) => getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt));
        setRequests(list);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        console.warn('pharmacyPrescriptions supervisor listener error:', err);
      }
    );
    return () => unsub();
  }, []);

  const counts = useMemo(() => {
    const map: Record<string, number> = { all: requests.length };
    for (const r of requests) {
      map[r.status] = (map[r.status] || 0) + 1;
    }
    return map;
  }, [requests]);

  const filtered = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return requests.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (!term) return true;
      return (
        r.requestNumber.toLowerCase().includes(term) ||
        r.customerName.toLowerCase().includes(term) ||
        r.customerPhone.toLowerCase().includes(term) ||
        r.deliveryAddress.toLowerCase().includes(term) ||
        (r.notes || '').toLowerCase().includes(term)
      );
    });
  }, [requests, statusFilter, searchTerm]);

  const getDraft = (req: PharmacyPrescriptionRequest) => {
    const reverseBase =
      req.quotedTotalEgp > 0
        ? Math.round((req.quotedTotalEgp / (1 + PHARMACY_COMMISSION_PERCENT / 100)) * 100) / 100
        : 0;
    return (
      quoteDrafts[req.id] || {
        medicinesTotal: reverseBase > 0 ? String(reverseBase) : '',
        deliveryFee: req.deliveryFeeEgp > 0 ? String(req.deliveryFeeEgp) : '25',
        note: req.pharmacistNote || '',
      }
    );
  };

  const updateDraft = (
    id: string,
    patch: Partial<{ medicinesTotal: string; deliveryFee: string; note: string }>,
    req: PharmacyPrescriptionRequest
  ) => {
    setQuoteDrafts((prev) => ({
      ...prev,
      [id]: {
        ...getDraft(req),
        ...(prev[id] || {}),
        ...patch,
      },
    }));
  };

  const handleSendQuote = async (req: PharmacyPrescriptionRequest) => {
    const draft = getDraft(req);
    const origMedsPrice = Number(draft.medicinesTotal);
    const deliveryFee = Number(draft.deliveryFee || 0);

    if (!Number.isFinite(origMedsPrice) || origMedsPrice <= 0 || origMedsPrice > 47500) {
      setErrorMsg('يرجى إدخال ثمن العلاج الأصلي بشكل صحيح أكبر من 0 ج.م.');
      return;
    }
    if (!Number.isFinite(deliveryFee) || deliveryFee < 0 || deliveryFee > 1000) {
      setErrorMsg('يرجى إدخال رسوم توصيل صحيحة (بين 0 و 1000 ج.م).');
      return;
    }

    setBusyId(req.id);
    setErrorMsg(null);
    try {
      // Pharmacy store commission is 5% (e.g. 100 EGP original medicine -> 105 EGP shown to customer)
      const customerMedsTotal =
        Math.round(origMedsPrice * (1 + PHARMACY_COMMISSION_PERCENT / 100) * 100) / 100;
      const roundedDelivery = Math.round(deliveryFee * 100) / 100;
      await updateDoc(doc(db, 'pharmacyPrescriptions', req.id), {
        status: 'quoted',
        quotedTotalEgp: customerMedsTotal,
        deliveryFeeEgp: roundedDelivery,
        pharmacistNote: draft.note.trim().slice(0, 600),
        quotedByUid: supervisorUid,
        quotedByName: (supervisorName || 'صيدلية سند').slice(0, 120),
        supervisorSeen: true,
        customerNotified: false,
        quotedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (req.customerId && supervisorUid) {
        void sendSanadNotification({
          recipientUid: req.customerId,
          senderUid: supervisorUid,
          category: 'pharmacy',
          title: `وصلت تسعيرة روشتتك (${req.requestNumber})`,
          body: `إجمالي الأدوية والتوصيل: ${formatEGP(customerMedsTotal + roundedDelivery)}. افتح طلباتي لتأكيد التوصيل الآن.`,
          targetPage: 'track',
          targetTab: 'pharmacy_prescriptions',
          refId: req.id,
        });
      }
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `pharmacyPrescriptions/${req.id}`);
      } catch (wrapped) {
        setErrorMsg(
          wrapped instanceof Error ? wrapped.message : 'تعذر إرسال التسعيرة للعميل حالياً.'
        );
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleAdvanceStatus = async (
    req: PharmacyPrescriptionRequest,
    nextStatus: PharmacyPrescriptionStatus
  ) => {
    setBusyId(req.id);
    setErrorMsg(null);
    try {
      const payload: Record<string, unknown> = {
        status: nextStatus,
        supervisorSeen: true,
        customerNotified: false,
        updatedAt: serverTimestamp(),
      };
      if (nextStatus === 'delivered') {
        payload.deliveredAt = serverTimestamp();
      }
      await updateDoc(doc(db, 'pharmacyPrescriptions', req.id), payload);
      if (req.customerId && supervisorUid) {
        const statusTitleMap: Partial<Record<PharmacyPrescriptionStatus, string>> = {
          preparing: `جارٍ تجهيز أدوية الروشتة (${req.requestNumber})`,
          out_for_delivery: `أدوية روشتتك في الطريق إليك (${req.requestNumber})`,
          delivered: `تم توصيل روشتتك بنجاح (${req.requestNumber})`,
        };
        const statusBodyMap: Partial<Record<PharmacyPrescriptionStatus, string>> = {
          preparing: 'يقوم فريق صيدلية سند الآن بتجهيز وتغليف أدوية الروشتة.',
          out_for_delivery: 'خرج مندوب التوصيل بأدوية روشتتك وفي طريقه إلى عنوانك.',
          delivered: 'تم تسليم طلب الروشتة بنجاح — نتمنى لكم دوام الصحة والعافية.',
        };
        if (statusTitleMap[nextStatus]) {
          void sendSanadNotification({
            recipientUid: req.customerId,
            senderUid: supervisorUid,
            category: 'pharmacy',
            title: statusTitleMap[nextStatus]!,
            body: statusBodyMap[nextStatus] || 'تم تحديث حالة طلب الروشتة الخاص بك.',
            targetPage: 'track',
            targetTab: 'pharmacy_prescriptions',
            refId: req.id,
          });
        }
      }
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `pharmacyPrescriptions/${req.id}`);
      } catch (wrapped) {
        setErrorMsg(
          wrapped instanceof Error ? wrapped.message : 'تعذر تحديث حالة طلب الروشتة.'
        );
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelOrder = async (req: PharmacyPrescriptionRequest) => {
    setBusyId(req.id);
    setErrorMsg(null);
    try {
      const reasonText = (cancelReason.trim() || 'الصنف غير متوفر حالياً بالصيدلية').slice(0, 300);
      await updateDoc(doc(db, 'pharmacyPrescriptions', req.id), {
        status: 'cancelled',
        cancellationReason: reasonText,
        cancelledByRole: 'supervisor',
        supervisorSeen: true,
        customerNotified: false,
        cancelledAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (req.customerId && supervisorUid) {
        void sendSanadNotification({
          recipientUid: req.customerId,
          senderUid: supervisorUid,
          category: 'pharmacy',
          title: `تحديث بخصوص طلب الروشتة (${req.requestNumber})`,
          body: `تم إلغاء طلب الروشتة: ${reasonText}`,
          targetPage: 'track',
          targetTab: 'pharmacy_prescriptions',
          refId: req.id,
        });
      }
      setCancelTargetId(null);
      setCancelReason('');
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `pharmacyPrescriptions/${req.id}`);
      } catch (wrapped) {
        setErrorMsg(
          wrapped instanceof Error ? wrapped.message : 'تعذر إلغاء طلب الروشتة.'
        );
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div dir="rtl" className="space-y-4">
      {/* Header & Summary */}
      <div className="rounded-2xl bg-gradient-to-l from-[#0F2744] via-[#143961] to-[#0D5B6B] text-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
            <Pill className="w-6 h-6 text-teal-200" />
          </div>
          <div>
            <h2 className="font-display text-lg sm:text-xl font-extrabold">
              إدارة طلبات الروشتات (صيدلية سند)
            </h2>
            <p className="text-xs text-sky-100/90 mt-0.5">
              استعرض صور الروشتات بحجم كامل، أرسل السعر وملاحظات الصيدلي للعميل، وتابع مراحل التجهيز والتوصيل.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="rounded-xl bg-white/12 border border-white/20 px-3 py-2 text-center">
            <div className="text-[10px] text-sky-200">بانتظار التسعير</div>
            <div className="font-mono-nums text-lg font-extrabold text-amber-300">
              {counts.pending_review || 0}
            </div>
          </div>
          <div className="rounded-xl bg-white/12 border border-white/20 px-3 py-2 text-center">
            <div className="text-[10px] text-sky-200">مؤكد للتجهيز</div>
            <div className="font-mono-nums text-lg font-extrabold text-emerald-300">
              {(counts.confirmed || 0) + (counts.preparing || 0)}
            </div>
          </div>
        </div>
      </div>

      {/* Filter Tabs & Search */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
            {FILTER_TABS.map((tab) => {
              const active = statusFilter === tab.id;
              const count = counts[tab.id] || 0;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0F2744] text-white border-[#0F2744]'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono-nums ${
                      active ? 'bg-white/20 text-white' : 'bg-white text-slate-600'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-64 shrink-0">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="بحث برقم الطلب أو اسم العميل..."
              className="w-full bg-slate-50 border border-slate-200 rounded-xl pr-9 pl-3 py-2 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-bold text-rose-800">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="p-1 text-rose-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Prescriptions List */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-500 text-sm flex flex-col items-center gap-2">
          <Loader2 className="w-6 h-6 animate-spin text-teal-600" />
          <span>جارٍ تحميل طلبات الروشتات...</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-500 text-sm">
          لا توجد طلبات روشتات مطابقة لهذا التصنيف حالياً.
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((req) => {
            const meta = PHARMACY_PRESCRIPTION_STATUS_META[req.status];
            const draft = getDraft(req);
            const grandTotal = (req.quotedTotalEgp || 0) + (req.deliveryFeeEgp || 0);
            const isBusy = busyId === req.id;

            const waMessage = `مرحباً ${req.customerName}، بخصوص طلب الروشتة رقم ${req.requestNumber} من صيدلية سند${
              grandTotal > 0 ? ` (الإجمالي ${formatEGP(grandTotal)})` : ''
            }.`;

            return (
              <div
                key={req.id}
                className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden"
              >
                {/* Card Header */}
                <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono-nums text-xs font-extrabold text-[#0F2744] bg-white px-2.5 py-1 rounded-lg border border-slate-200">
                      {req.requestNumber}
                    </span>
                    <span
                      className={`px-2.5 py-1 rounded-lg text-xs font-extrabold border ${meta.bgClass} ${meta.textClass}`}
                    >
                      {meta.labelAr}
                    </span>
                    {!req.supervisorSeen && req.status !== 'cancelled' && (
                      <span className="px-2 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-extrabold">
                        جديد
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-3 text-xs text-slate-500">
                    <span className="font-semibold text-slate-700">
                      {PAYMENT_LABELS[req.paymentMethod] || req.paymentMethod}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      {formatDateTime(req.createdAt)}
                    </span>
                  </div>
                </div>

                {/* Card Body */}
                <div className="p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
                  {/* Left: Prescription Photos */}
                  <div className="lg:col-span-4 space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setLightboxImage(req.prescriptionImageUrl)}
                        className={`relative rounded-xl overflow-hidden border border-slate-200 bg-slate-100 h-44 group cursor-pointer ${
                          req.secondImageUrl ? 'col-span-1' : 'col-span-2'
                        }`}
                      >
                        <img
                          src={req.prescriptionImageUrl}
                          alt={`روشتة ${req.requestNumber}`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-contain"
                        />
                        <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900/80 text-white text-[11px] font-bold">
                          <ZoomIn className="w-3.5 h-3.5" />
                          <span>تكبير الروشتة</span>
                        </span>
                      </button>

                      {req.secondImageUrl && (
                        <button
                          type="button"
                          onClick={() => setLightboxImage(req.secondImageUrl)}
                          className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-100 h-44 col-span-1 group cursor-pointer"
                        >
                          <img
                            src={req.secondImageUrl}
                            alt={`صورة إضافية ${req.requestNumber}`}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-contain"
                          />
                          <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-900/80 text-white text-[10px] font-bold">
                            <ZoomIn className="w-3 h-3" />
                            <span>صورة 2</span>
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Right: Customer Details + Quote & Stage Actions */}
                  <div className="lg:col-span-8 space-y-3">
                    {/* Customer Contact Info */}
                    <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="text-sm font-extrabold text-[#0F2744]">
                          {req.customerName}
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                          <span className="inline-flex items-center gap-1 font-mono-nums font-bold text-slate-800">
                            <Phone className="w-3.5 h-3.5 text-teal-700" />
                            {req.customerPhone}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-teal-700" />
                            {req.deliveryAddress}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <a
                          href={`tel:${req.customerPhone}`}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-800 text-xs font-bold hover:bg-slate-100"
                        >
                          <Phone className="w-3.5 h-3.5 text-teal-700" />
                          <span>اتصال</span>
                        </a>
                        <a
                          href={buildWhatsAppUrl(req.customerPhone, waMessage)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>واتساب</span>
                        </a>
                      </div>
                    </div>

                    {req.notes && (
                      <div className="rounded-xl bg-amber-50/70 border border-amber-200 px-3 py-2 text-xs text-amber-950">
                        <span className="font-extrabold">ملاحظات العميل: </span>
                        <span>{req.notes}</span>
                      </div>
                    )}

                    {/* Pharmacist Quoting Box (active in pending_review or quoted) */}
                    {(req.status === 'pending_review' || req.status === 'quoted') && (
                      <div className="rounded-xl border border-teal-200 bg-teal-50/40 p-3.5 space-y-3">
                        <div className="text-xs font-extrabold text-[#0F2744]">
                          {req.status === 'quoted'
                            ? 'تعديل التسعيرة المرسلة للعميل'
                            : 'تسعير الروشتة وإرسالها للعميل للموافقة'}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              ثمن العلاج الأصلي (ج.م) *{' '}
                              <span className="text-teal-700">
                                (تُضاف +{PHARMACY_COMMISSION_PERCENT}% تلقائياً للعميل)
                              </span>
                            </label>
                            <input
                              type="number"
                              min="1"
                              max="47500"
                              step="0.5"
                              value={draft.medicinesTotal}
                              onChange={(e) =>
                                updateDraft(req.id, { medicinesTotal: e.target.value }, req)
                              }
                              placeholder="مثال: 100"
                              className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm font-mono-nums font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              رسوم التوصيل (ج.م)
                            </label>
                            <input
                              type="number"
                              min="0"
                              max="1000"
                              step="1"
                              value={draft.deliveryFee}
                              onChange={(e) =>
                                updateDraft(req.id, { deliveryFee: e.target.value }, req)
                              }
                              placeholder="25"
                              className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm font-mono-nums font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">
                            ملاحظة الصيدلي (تفاصيل الأصناف / البدائل المتاحة)
                          </label>
                          <textarea
                            rows={2}
                            maxLength={600}
                            value={draft.note}
                            onChange={(e) =>
                              updateDraft(req.id, { note: e.target.value }, req)
                            }
                            placeholder="مثال: جميع الأصناف متوفرة ما عدا الصنف الثالث وتم توفير البديل بنفس المادة الفعالة..."
                            className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500 resize-none"
                          />
                        </div>

                        {(() => {
                          const origVal = Number(draft.medicinesTotal) || 0;
                          const feeVal = Number(draft.deliveryFee) || 0;
                          const customerMeds =
                            origVal > 0
                              ? Math.round(
                                  origVal * (1 + PHARMACY_COMMISSION_PERCENT / 100) * 100
                                ) / 100
                              : 0;
                          const commissionAmt =
                            origVal > 0 ? Math.round((customerMeds - origVal) * 100) / 100 : 0;
                          return (
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="space-y-0.5 text-xs font-bold text-teal-900">
                                <div>
                                  سعر العلاج للعميل (+{PHARMACY_COMMISSION_PERCENT}%):{' '}
                                  <span className="font-mono-nums font-extrabold text-teal-800">
                                    {formatEGP(customerMeds)}
                                  </span>
                                  {origVal > 0 && (
                                    <span className="text-[11px] text-slate-500 font-normal mr-1.5">
                                      (أصلي {formatEGP(origVal)} + عمولة {formatEGP(commissionAmt)})
                                    </span>
                                  )}
                                </div>
                                <div>
                                  الإجمالي الكلي للعميل (شامل التوصيل):{' '}
                                  <span className="font-mono-nums text-sm font-extrabold">
                                    {formatEGP(customerMeds + feeVal)}
                                  </span>
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleSendQuote(req)}
                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0D5B6B] hover:bg-[#0A4A57] text-white text-xs font-extrabold shadow-sm cursor-pointer disabled:opacity-60"
                              >
                                {isBusy ? (
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                ) : (
                                  <Send className="w-4 h-4" />
                                )}
                                <span>
                                  {req.status === 'quoted'
                                    ? 'تحديث التسعيرة للعميل'
                                    : 'إرسال السعر للعميل'}
                                </span>
                              </button>
                            </div>
                          );
                        })()}
                      </div>
                    )}

                    {/* Confirmed / Active Order Summary & Next Stage Buttons */}
                    {req.status !== 'pending_review' && req.status !== 'quoted' && (
                      <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-0.5 text-xs">
                          <div className="font-extrabold text-[#0F2744]">
                            الإجمالي المعتمد:{' '}
                            <span className="font-mono-nums text-teal-800">
                              {formatEGP(grandTotal)}
                            </span>
                            <span className="text-slate-500 font-normal mr-1.5">
                              (أدوية {formatEGP(req.quotedTotalEgp)} + توصيل{' '}
                              {formatEGP(req.deliveryFeeEgp)})
                            </span>
                          </div>
                          {req.pharmacistNote && (
                            <div className="text-slate-600">
                              ملاحظة الصيدلي: {req.pharmacistNote}
                            </div>
                          )}
                          {req.cancellationReason && (
                            <div className="text-rose-700 font-bold">
                              سبب الإلغاء: {req.cancellationReason}
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {req.status === 'confirmed' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleAdvanceStatus(req, 'preparing')}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold cursor-pointer disabled:opacity-60"
                            >
                              {isBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Package className="w-3.5 h-3.5" />
                              )}
                              <span>بدء التجهيز</span>
                            </button>
                          )}

                          {req.status === 'preparing' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleAdvanceStatus(req, 'out_for_delivery')}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-extrabold cursor-pointer disabled:opacity-60"
                            >
                              {isBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Truck className="w-3.5 h-3.5" />
                              )}
                              <span>خرج للتوصيل</span>
                            </button>
                          )}

                          {req.status === 'out_for_delivery' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleAdvanceStatus(req, 'delivered')}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer disabled:opacity-60"
                            >
                              {isBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              )}
                              <span>تأكيد التوصيل</span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Cancel Action */}
                    {req.status !== 'delivered' && req.status !== 'cancelled' && (
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {cancelTargetId === req.id ? (
                          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                            <input
                              type="text"
                              value={cancelReason}
                              onChange={(e) => setCancelReason(e.target.value)}
                              maxLength={200}
                              placeholder="سبب الإلغاء (مثال: الصنف ناقص بالسوق)"
                              className="flex-1 sm:w-64 bg-white border border-rose-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900"
                            />
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleCancelOrder(req)}
                              className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold cursor-pointer"
                            >
                              تأكيد الإلغاء
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setCancelTargetId(null);
                                setCancelReason('');
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                            >
                              تراجع
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setCancelTargetId(req.id);
                              setCancelReason('');
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>إلغاء الطلب</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Fullscreen Lightbox */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-[120] bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <div
            className="relative max-w-4xl w-full max-h-[90vh] flex flex-col items-center"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              className="self-end mb-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold cursor-pointer"
            >
              <X className="w-4 h-4" />
              <span>إغلاق المعاينة</span>
            </button>
            <img
              src={lightboxImage}
              alt="معاينة الروشتة بحجم كامل"
              referrerPolicy="no-referrer"
              className="max-h-[82vh] w-auto max-w-full rounded-2xl border border-white/20 shadow-2xl object-contain bg-white"
            />
          </div>
        </div>
      )}
    </div>
  );
};
