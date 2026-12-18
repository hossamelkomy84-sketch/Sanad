import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Clock,
  Loader2,
  MapPin,
  Phone,
  Pill,
  Send,
  ShieldCheck,
  Trash2,
  Upload,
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
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { compressBannerImageToDataUrl } from '../utils/imageUpload';
import { formatEGP } from '../utils/pricing';
import { sendSanadNotification } from '../utils/sanadNotifications';
import {
  PHARMACY_PRESCRIPTION_STATUS_META,
  PharmacyPrescriptionPaymentMethod,
  PharmacyPrescriptionRequest,
  UserProfile,
} from '../types';

interface PharmacyPrescriptionPanelProps {
  userUid: string | null;
  userDisplayName: string | null;
  userProfile: UserProfile | null;
  onRequestAuth: () => void;
  initialOpenForm?: boolean;
}

const PAYMENT_OPTIONS: Array<{
  id: PharmacyPrescriptionPaymentMethod;
  label: string;
  hint: string;
}> = [
  { id: 'cod', label: 'الدفع عند الاستلام', hint: 'كاش للمندوب عند التوصيل' },
  { id: 'instapay_wallet', label: 'إنستا باي / محفظة', hint: 'بعد تأكيد السعر مع الصيدلي' },
  { id: 'visa', label: 'بطاقة بنكية (فيزا)', hint: 'دفع إلكتروني بعد التسعير' },
];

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

function formatShortTime(ts: unknown): string {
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

function generatePrescriptionNumber(): string {
  const now = new Date();
  const tail = String(now.getTime()).slice(-5);
  const rand = Math.floor(10 + Math.random() * 89);
  return `RX-${tail}${rand}`;
}

export const PharmacyPrescriptionPanel: React.FC<PharmacyPrescriptionPanelProps> = ({
  userUid,
  userDisplayName,
  userProfile,
  onRequestAuth,
  initialOpenForm = false,
}) => {
  const [formOpen, setFormOpen] = useState(initialOpenForm);
  const [historyOpen, setHistoryOpen] = useState(false);

  useEffect(() => {
    if (initialOpenForm) {
      setFormOpen(true);
    }
  }, [initialOpenForm]);

  const [primaryImageUrl, setPrimaryImageUrl] = useState('');
  const [secondImageUrl, setSecondImageUrl] = useState('');
  const [uploadingSlot, setUploadingSlot] = useState<1 | 2 | null>(null);

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [paymentMethod, setPaymentMethod] =
    useState<PharmacyPrescriptionPaymentMethod>('cod');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);

  const [requests, setRequests] = useState<PharmacyPrescriptionRequest[]>([]);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [cancelConfirmId, setCancelConfirmId] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const secondInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (userProfile) {
      setCustomerName((prev) => prev || userProfile.fullName || userDisplayName || '');
      setCustomerPhone((prev) => prev || userProfile.phone || '');
      setDeliveryAddress((prev) => prev || userProfile.detailedAddress || '');
    } else if (userDisplayName) {
      setCustomerName((prev) => prev || userDisplayName);
    }
  }, [userProfile, userDisplayName]);

  useEffect(() => {
    if (!userUid) {
      setRequests([]);
      return;
    }

    const q = query(
      collection(db, 'pharmacyPrescriptions'),
      where('customerId', '==', userUid),
      limit(25)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: PharmacyPrescriptionRequest[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<PharmacyPrescriptionRequest, 'id'>),
        }));
        list.sort((a, b) => getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt));
        setRequests(list);
      },
      (err) => {
        console.warn('pharmacyPrescriptions customer listener error:', err);
      }
    );

    return () => unsub();
  }, [userUid]);

  const activeRequestsCount = requests.filter(
    (r) => r.status !== 'delivered' && r.status !== 'cancelled'
  ).length;
  const quotedAwaitingConfirm = requests.filter((r) => r.status === 'quoted');

  const handleFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>,
    slot: 1 | 2
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setUploadingSlot(slot);
    try {
      // High-detail compression so doctor's handwriting stays crisp and readable when zoomed
      const { dataUrl } = await compressBannerImageToDataUrl(file, 190000);
      if (slot === 1) {
        setPrimaryImageUrl(dataUrl);
      } else {
        setSecondImageUrl(dataUrl);
      }
      setFormOpen(true);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'تعذر تجهيز الصورة، يرجى اختيار صورة أخرى أوضح.'
      );
    } finally {
      setUploadingSlot(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessBanner(null);

    if (!userUid) {
      onRequestAuth();
      return;
    }
    if (!primaryImageUrl) {
      setErrorMsg('يرجى تصوير الروشتة أو إرفاق صورة علبة الدواء أولاً.');
      return;
    }
    const cleanName = customerName.trim();
    const cleanPhone = customerPhone.trim();
    const cleanAddress = deliveryAddress.trim();
    const cleanNotes = notes.trim();

    if (cleanName.length < 2) {
      setErrorMsg('يرجى إدخال اسم المستلم بشكل صحيح.');
      return;
    }
    if (cleanPhone.length < 7) {
      setErrorMsg('يرجى إدخال رقم هاتف صحيح للتواصل وتأكيد الأدوية.');
      return;
    }
    if (cleanAddress.length < 4) {
      setErrorMsg('يرجى كتابة عنوان التوصيل بالتفصيل داخل مطروح.');
      return;
    }

    setSubmitting(true);
    try {
      const requestRef = doc(collection(db, 'pharmacyPrescriptions'));
      const requestNumber = generatePrescriptionNumber();
      await setDoc(requestRef, {
        requestNumber,
        customerId: userUid,
        customerName: cleanName.slice(0, 120),
        customerPhone: cleanPhone.slice(0, 25),
        deliveryAddress: cleanAddress.slice(0, 300),
        prescriptionImageUrl: primaryImageUrl,
        secondImageUrl: secondImageUrl || '',
        notes: cleanNotes.slice(0, 600),
        paymentMethod,
        status: 'pending_review',
        quotedTotalEgp: 0,
        deliveryFeeEgp: 0,
        pharmacistNote: '',
        quotedByUid: '',
        quotedByName: '',
        supervisorSeen: false,
        customerNotified: true,
        cancellationReason: '',
        cancelledByRole: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      void sendSanadNotification({
        recipientScope: 'store_ops',
        senderUid: userUid,
        category: 'pharmacy',
        title: `روشتة جديدة بصيدلية سند (${requestNumber})`,
        body: `أرسل ${cleanName} صورة روشتة جديدة بانتظار المراجعة والتسعير — ${cleanAddress.slice(0, 80)}`,
        targetPage: 'supervisor',
        targetTab: 'pharmacy_prescriptions',
        refId: requestRef.id,
      });

      setPrimaryImageUrl('');
      setSecondImageUrl('');
      setNotes('');
      setFormOpen(false);
      setHistoryOpen(true);
      setSuccessBanner(
        `تم إرسال الروشتة بنجاح برقم ${requestNumber} — سيراجعها الصيدلي ويرسل لك السعر هنا خلال دقائق.`
      );
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, 'pharmacyPrescriptions');
      } catch (wrapped) {
        setErrorMsg(
          wrapped instanceof Error
            ? wrapped.message
            : 'حدث خطأ أثناء إرسال الروشتة. يرجى المحاولة مرة أخرى.'
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmQuote = async (req: PharmacyPrescriptionRequest) => {
    setActionBusyId(req.id);
    setErrorMsg(null);
    try {
      await updateDoc(doc(db, 'pharmacyPrescriptions', req.id), {
        status: 'confirmed',
        supervisorSeen: false,
        customerNotified: true,
        confirmedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (userUid) {
        const grandTotal = (req.quotedTotalEgp || 0) + (req.deliveryFeeEgp || 0);
        void sendSanadNotification({
          recipientScope: 'store_ops',
          senderUid: userUid,
          category: 'pharmacy',
          title: `تأكيد طلب روشتة (${req.requestNumber})`,
          body: `وافق ${req.customerName} على تسعيرة الروشتة (${formatEGP(grandTotal)}) وجاهز للتجهيز والتوصيل.`,
          targetPage: 'supervisor',
          targetTab: 'pharmacy_prescriptions',
          refId: req.id,
        });
      }
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `pharmacyPrescriptions/${req.id}`);
      } catch (wrapped) {
        setErrorMsg(
          wrapped instanceof Error ? wrapped.message : 'تعذر تأكيد الطلب حالياً، حاول مرة أخرى.'
        );
      }
    } finally {
      setActionBusyId(null);
    }
  };

  const handleCancelRequest = async (req: PharmacyPrescriptionRequest) => {
    setActionBusyId(req.id);
    setErrorMsg(null);
    try {
      await updateDoc(doc(db, 'pharmacyPrescriptions', req.id), {
        status: 'cancelled',
        cancellationReason: 'ألغاه العميل من صفحة الصيدلية',
        cancelledByRole: 'customer',
        supervisorSeen: false,
        cancelledAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setCancelConfirmId(null);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `pharmacyPrescriptions/${req.id}`);
      } catch (wrapped) {
        setErrorMsg(
          wrapped instanceof Error ? wrapped.message : 'تعذر إلغاء الطلب حالياً، حاول مرة أخرى.'
        );
      }
    } finally {
      setActionBusyId(null);
    }
  };

  return (
    <div className="space-y-3">
      {/* Hidden native inputs for instant Camera capture & Gallery selection */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e) => handleFileSelected(e, 1)}
        className="hidden"
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        onChange={(e) => handleFileSelected(e, 1)}
        className="hidden"
      />
      <input
        ref={secondInputRef}
        type="file"
        accept="image/*"
        onChange={(e) => handleFileSelected(e, 2)}
        className="hidden"
      />

      {/* Urgent Alert if Pharmacist sent a Quote awaiting Customer Confirmation */}
      {quotedAwaitingConfirm.length > 0 && (
        <div className="rounded-2xl bg-sky-50 border-2 border-sky-300 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-sky-600 text-white flex items-center justify-center shrink-0">
              <Pill className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-extrabold text-sky-950">
                تم تسعير روشتتك ({quotedAwaitingConfirm[0].requestNumber}) — الإجمالي{' '}
                <span className="font-mono-nums text-teal-800">
                  {formatEGP(
                    quotedAwaitingConfirm[0].quotedTotalEgp +
                      (quotedAwaitingConfirm[0].deliveryFeeEgp || 0)
                  )}
                </span>
              </p>
              {quotedAwaitingConfirm[0].pharmacistNote && (
                <p className="text-xs text-sky-900 mt-0.5 leading-relaxed">
                  ملاحظة الصيدلي: {quotedAwaitingConfirm[0].pharmacistNote}
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={actionBusyId === quotedAwaitingConfirm[0].id}
              onClick={() => handleConfirmQuote(quotedAwaitingConfirm[0])}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm cursor-pointer disabled:opacity-60"
            >
              {actionBusyId === quotedAwaitingConfirm[0].id ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              <span>تأكيد الطلب بالسعر</span>
            </button>
            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className="px-3 py-2 rounded-xl bg-white border border-sky-300 text-sky-900 text-xs font-bold hover:bg-sky-100 cursor-pointer"
            >
              التفاصيل
            </button>
          </div>
        </div>
      )}

      {/* Main Prescription Order Banner Card */}
      <div className="rounded-2xl bg-white border-2 border-teal-200/90 shadow-sm overflow-hidden">
        <div className="p-4 sm:p-5 bg-gradient-to-l from-teal-50/90 via-white to-sky-50/70 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#0D5B6B] to-[#0F2744] text-white flex items-center justify-center shrink-0 shadow-sm">
              <Camera className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-base sm:text-lg font-extrabold text-[#0F2744]">
                  اطلب دواءك بصورة الروشتة أو العلبة
                </h2>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-teal-100 text-teal-900 border border-teal-200">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>مراجعة صيدلي وتسعير فوري</span>
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                صوّر الروشتة أو علبة الدواء وأرسلها في ثوانٍ — يراجعها الصيدلي ويرسل لك السعر والتوفر قبل التجهيز والتوصيل.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (!userUid) {
                  onRequestAuth();
                  return;
                }
                cameraInputRef.current?.click();
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0D5B6B] hover:bg-[#0A4A57] text-white text-xs sm:text-sm font-extrabold shadow-sm transition-colors cursor-pointer"
            >
              <Camera className="w-4 h-4" />
              <span>صوّر الروشتة الآن</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (!userUid) {
                  onRequestAuth();
                  return;
                }
                setFormOpen((prev) => !prev);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white hover:bg-slate-50 text-[#0F2744] border border-slate-300 text-xs sm:text-sm font-bold transition-colors cursor-pointer"
            >
              <Upload className="w-4 h-4 text-[#0D5B6B]" />
              <span>{formOpen ? 'إخفاء النموذج' : 'رفع من الاستوديو'}</span>
            </button>

            {requests.length > 0 && (
              <button
                type="button"
                onClick={() => setHistoryOpen((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold transition-colors cursor-pointer"
              >
                <ClipboardList className="w-4 h-4 text-[#0F2744]" />
                <span>طلباتي ({requests.length})</span>
                {activeRequestsCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-md bg-teal-600 text-white text-[10px] font-mono-nums">
                    {activeRequestsCount} نشط
                  </span>
                )}
                {historyOpen ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            )}
          </div>
        </div>

        {/* Success Message */}
        {successBanner && (
          <div className="mx-4 sm:mx-5 mt-3 rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-bold text-emerald-900">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{successBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setSuccessBanner(null)}
              className="p-1 text-emerald-700 hover:text-emerald-950 cursor-pointer"
              aria-label="إغلاق"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Error Message */}
        {errorMsg && (
          <div className="mx-4 sm:mx-5 mt-3 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-bold text-rose-800">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="p-1 text-rose-700 hover:text-rose-950 cursor-pointer"
              aria-label="إغلاق"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Expandable Prescription Submission Form */}
        {formOpen && (
          <form
            onSubmit={handleSubmit}
            className="p-4 sm:p-5 border-t border-slate-200 bg-slate-50/60 space-y-4"
          >
            {/* Image upload slots */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Slot 1: Main Prescription Photo (Required) */}
              <div className="rounded-xl bg-white border border-slate-200 p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-[#0F2744]">
                    صورة الروشتة أو الدواء <span className="text-rose-600">*</span>
                  </span>
                  {primaryImageUrl && (
                    <button
                      type="button"
                      onClick={() => setPrimaryImageUrl('')}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>إزالة</span>
                    </button>
                  )}
                </div>

                {primaryImageUrl ? (
                  <div className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-100 h-44 flex items-center justify-center group">
                    <img
                      src={primaryImageUrl}
                      alt="معاينة الروشتة"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain"
                    />
                    <button
                      type="button"
                      onClick={() => setLightboxImage(primaryImageUrl)}
                      className="absolute bottom-2 left-2 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900/80 text-white text-[11px] font-bold cursor-pointer"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                      <span>تكبير</span>
                    </button>
                  </div>
                ) : (
                  <div className="h-36 rounded-xl border-2 border-dashed border-teal-300 bg-teal-50/40 flex flex-col items-center justify-center gap-2 p-3 text-center">
                    {uploadingSlot === 1 ? (
                      <div className="flex items-center gap-2 text-xs font-bold text-teal-800">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>جارٍ تحسين وضوح الصورة...</span>
                      </div>
                    ) : (
                      <>
                        <p className="text-xs font-semibold text-slate-600">
                          التقط صورة واضحة للروشتة أو اخترها من جهازك
                        </p>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => cameraInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D5B6B] text-white text-xs font-bold cursor-pointer"
                          >
                            <Camera className="w-3.5 h-3.5" />
                            <span>الكاميرا</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => galleryInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-800 text-xs font-bold cursor-pointer"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            <span>المعرض</span>
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Slot 2: Optional second photo */}
              <div className="rounded-xl bg-white border border-slate-200 p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-slate-700">
                    صورة إضافية (اختياري)
                  </span>
                  {secondImageUrl && (
                    <button
                      type="button"
                      onClick={() => setSecondImageUrl('')}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>إزالة</span>
                    </button>
                  )}
                </div>

                {secondImageUrl ? (
                  <div className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-100 h-44 flex items-center justify-center">
                    <img
                      src={secondImageUrl}
                      alt="صورة إضافية للروشتة"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain"
                    />
                    <button
                      type="button"
                      onClick={() => setLightboxImage(secondImageUrl)}
                      className="absolute bottom-2 left-2 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900/80 text-white text-[11px] font-bold cursor-pointer"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                      <span>تكبير</span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => secondInputRef.current?.click()}
                    disabled={uploadingSlot === 2}
                    className="w-full h-36 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100/80 flex flex-col items-center justify-center gap-1.5 p-3 text-center transition-colors cursor-pointer"
                  >
                    {uploadingSlot === 2 ? (
                      <div className="flex items-center gap-2 text-xs font-bold text-teal-800">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>جارٍ تجهيز الصورة...</span>
                      </div>
                    ) : (
                      <>
                        <Upload className="w-5 h-5 text-slate-400" />
                        <span className="text-xs font-bold text-slate-600">
                          إضافة ظهر الروشتة أو علبة دواء ثانية
                        </span>
                        <span className="text-[11px] text-slate-400">اختياري تماماً</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            {/* Recipient & Delivery Inputs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  اسم المستلم <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  maxLength={120}
                  placeholder="الاسم الكامل"
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  رقم الهاتف / واتساب <span className="text-rose-600">*</span>
                </label>
                <input
                  type="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  maxLength={25}
                  placeholder="01xxxxxxxxx"
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-900 font-mono-nums focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                عنوان التوصيل بالتفصيل <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                value={deliveryAddress}
                onChange={(e) => setDeliveryAddress(e.target.value)}
                maxLength={300}
                placeholder="المنطقة، الشارع، رقم العمارة والدور..."
                className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                ملاحظات للصيدلي (اختياري)
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={600}
                placeholder="مثال: أريد البديل المصري لو المستورد غير متوفر، أو شريط واحد فقط من الدواء الثاني..."
                className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500 resize-none"
              />
            </div>

            {/* Payment Preference */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">
                طريقة الدفع المفضلة بعد التسعير
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {PAYMENT_OPTIONS.map((opt) => {
                  const selected = paymentMethod === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPaymentMethod(opt.id)}
                      className={`text-right rounded-xl border p-2.5 transition-all cursor-pointer ${
                        selected
                          ? 'bg-teal-50 border-teal-500 ring-1 ring-teal-500'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="text-xs font-extrabold text-[#0F2744]">{opt.label}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{opt.hint}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-[11px] text-slate-500">
                لن يتم شحن أي دواء إلا بعد إرسال السعر النهائي وموافقتك عليه.
              </p>
              <button
                type="submit"
                disabled={submitting || uploadingSlot !== null}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F2744] hover:bg-[#143961] text-white text-sm font-extrabold shadow-sm transition-colors cursor-pointer disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>جارٍ إرسال الروشتة...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4" />
                    <span>إرسال الروشتة للتسعير</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}

        {/* Customer Live Prescription Requests List */}
        {historyOpen && requests.length > 0 && (
          <div className="p-4 sm:p-5 border-t border-slate-200 bg-white space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-[#0F2744] flex items-center gap-2">
                <ClipboardList className="w-4 h-4 text-[#0D5B6B]" />
                <span>طلبات الروشتات السابقة والحالية ({requests.length})</span>
              </h3>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                className="text-xs font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                إغلاق
              </button>
            </div>

            <div className="space-y-3">
              {requests.map((req) => {
                const meta = PHARMACY_PRESCRIPTION_STATUS_META[req.status];
                const grandTotal = (req.quotedTotalEgp || 0) + (req.deliveryFeeEgp || 0);
                const canCancel =
                  req.status === 'pending_review' || req.status === 'quoted';

                return (
                  <div
                    key={req.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setLightboxImage(req.prescriptionImageUrl)}
                          className="relative w-14 h-14 rounded-xl overflow-hidden border border-slate-200 bg-white shrink-0 group cursor-pointer"
                          title="اضغط لتكبير صورة الروشتة"
                        >
                          <img
                            src={req.prescriptionImageUrl}
                            alt={`روشتة ${req.requestNumber}`}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute inset-0 bg-slate-900/35 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                            <ZoomIn className="w-4 h-4" />
                          </span>
                        </button>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono-nums text-xs font-extrabold text-[#0F2744]">
                              {req.requestNumber}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${meta.bgClass} ${meta.textClass}`}
                            >
                              {meta.labelAr}
                            </span>
                          </div>
                          <div className="flex items-center gap-3 text-[11px] text-slate-500 mt-1">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              {formatShortTime(req.createdAt)}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="w-3 h-3" />
                              <span className="truncate max-w-[180px]">{req.deliveryAddress}</span>
                            </span>
                          </div>
                        </div>
                      </div>

                      {req.quotedTotalEgp > 0 && (
                        <div className="text-left bg-white border border-teal-200 rounded-xl px-3 py-1.5">
                          <div className="text-[10px] font-bold text-slate-500">الإجمالي المعتمد</div>
                          <div className="font-mono-nums text-sm font-extrabold text-teal-800">
                            {formatEGP(grandTotal)}
                          </div>
                          {req.deliveryFeeEgp > 0 && (
                            <div className="text-[10px] text-slate-500">
                              أدوية {formatEGP(req.quotedTotalEgp)} + توصيل{' '}
                              {formatEGP(req.deliveryFeeEgp)}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <p className="text-xs text-slate-600">{meta.shortDescAr}</p>

                    {req.pharmacistNote && (
                      <div className="rounded-lg bg-sky-50 border border-sky-200 px-3 py-2 text-xs text-sky-950">
                        <span className="font-extrabold">رد الصيدلي: </span>
                        <span>{req.pharmacistNote}</span>
                      </div>
                    )}

                    {req.notes && (
                      <div className="text-[11px] text-slate-500">
                        <span className="font-bold text-slate-700">ملاحظاتك: </span>
                        {req.notes}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-2 text-[11px] text-slate-500">
                        <Phone className="w-3.5 h-3.5" />
                        <span className="font-mono-nums">{req.customerPhone}</span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {req.status === 'quoted' && req.quotedTotalEgp > 0 && (
                          <button
                            type="button"
                            disabled={actionBusyId === req.id}
                            onClick={() => handleConfirmQuote(req)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer disabled:opacity-60"
                          >
                            {actionBusyId === req.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            )}
                            <span>تأكيد الطلب ({formatEGP(grandTotal)})</span>
                          </button>
                        )}

                        {canCancel &&
                          (cancelConfirmId === req.id ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={actionBusyId === req.id}
                                onClick={() => handleCancelRequest(req)}
                                className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white text-[11px] font-bold cursor-pointer"
                              >
                                تأكيد الإلغاء
                              </button>
                              <button
                                type="button"
                                onClick={() => setCancelConfirmId(null)}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-200 text-slate-700 text-[11px] font-bold cursor-pointer"
                              >
                                تراجع
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setCancelConfirmId(req.id)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>إلغاء</span>
                            </button>
                          ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Fullscreen Lightbox for Prescription Photo Zoom */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-[120] bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <div
            className="relative max-w-3xl w-full max-h-[88vh] flex flex-col items-center"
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
              className="max-h-[80vh] w-auto max-w-full rounded-2xl border border-white/20 shadow-2xl object-contain bg-white"
            />
          </div>
        </div>
      )}
    </div>
  );
};
