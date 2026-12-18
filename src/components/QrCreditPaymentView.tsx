import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Loader2,
  Printer,
  QrCode,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Store,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  CompanyLimit,
  companyNameToId,
  DEFAULT_MONTHLY_CREDIT_LIMIT_EGP,
  EmployeeVerification,
  Order,
  QR_CREDIT_STATUS_META,
  QrCreditPayment,
  UserProfile,
} from '../types';
import {
  calculateRevolvingCreditSummary,
  computeInstallment3Split,
  resolveEffectiveCreditLimit,
} from '../utils/creditLimit';
import { formatEGP } from '../utils/pricing';
import {
  formatCountdownMmSs,
  formatQrTimestampAr,
  generateQrCreditVoucherIdentity,
  QR_VOUCHER_TTL_MS,
} from '../utils/qrCreditHelpers';

interface PartnerStoreOption {
  id: string;
  shopName: string;
  merchantType?: string;
}

interface QrCreditPaymentViewProps {
  userUid: string | null;
  userEmail: string | null;
  userProfile: UserProfile | null;
  employeeVerification: EmployeeVerification | null;
  isVerifiedEmployee: boolean;
  isSupervisor: boolean;
  orders: Order[];
  qrPayments: QrCreditPayment[];
  onBack: () => void;
  onGoToAuth: () => void;
}

const AMOUNT_PRESETS = [250, 500, 1000, 1500, 2000, 3000];

export function QrCreditPaymentView({
  userUid,
  userEmail,
  userProfile,
  employeeVerification,
  isVerifiedEmployee,
  isSupervisor,
  orders,
  qrPayments,
  onBack,
  onGoToAuth,
}: QrCreditPaymentViewProps) {
  const [companyLimitEgp, setCompanyLimitEgp] = useState<number>(DEFAULT_MONTHLY_CREDIT_LIMIT_EGP);
  const [partnerStores, setPartnerStores] = useState<PartnerStoreOption[]>([]);

  const [amountInput, setAmountInput] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<'salary' | 'installment3'>('salary');
  const [selectedMerchantId, setSelectedMerchantId] = useState<string>('');
  const [customerNote, setCustomerNote] = useState<string>('');
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [activeVoucherId, setActiveVoucherId] = useState<string | null>(null);
  const [activeVoucher, setActiveVoucher] = useState<QrCreditPayment | null>(null);
  const [qrImageDataUrl, setQrImageDataUrl] = useState<string>('');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [copiedCode, setCopiedCode] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [receiptItem, setReceiptItem] = useState<QrCreditPayment | null>(null);

  const companyName = (
    userProfile?.companyName ||
    employeeVerification?.companyName ||
    ''
  ).trim();

  // Fetch company credit limit
  useEffect(() => {
    if (!userUid || !companyName) {
      setCompanyLimitEgp(DEFAULT_MONTHLY_CREDIT_LIMIT_EGP);
      return;
    }
    let cancelled = false;
    getDoc(doc(db, 'companyLimits', companyNameToId(companyName)))
      .then((snap) => {
        if (cancelled) return;
        if (snap.exists()) {
          const data = snap.data() as Omit<CompanyLimit, 'id'>;
          if (typeof data.monthlyLimitEgp === 'number' && data.monthlyLimitEgp >= 500) {
            setCompanyLimitEgp(data.monthlyLimitEgp);
            return;
          }
        }
        setCompanyLimitEgp(DEFAULT_MONTHLY_CREDIT_LIMIT_EGP);
      })
      .catch(() => {
        if (!cancelled) setCompanyLimitEgp(DEFAULT_MONTHLY_CREDIT_LIMIT_EGP);
      });
    return () => {
      cancelled = true;
    };
  }, [userUid, companyName]);

  // Fetch ALL approved contracted partner stores (shops, restaurants & cafes) from publicPartners + restaurants
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      getDocs(query(collection(db, 'publicPartners'), where('active', '==', true), limit(150))).catch(
        () => null
      ),
      getDocs(query(collection(db, 'restaurants'), where('active', '==', true), limit(80))).catch(
        () => null
      ),
    ]).then(([partnersSnap, restaurantsSnap]) => {
      if (cancelled) return;
      const map = new Map<string, PartnerStoreOption>();
      const ingest = (
        docs: Array<{ id: string; data: () => Record<string, unknown> }> | undefined
      ) => {
        if (!docs) return;
        docs.forEach((d) => {
          const data = d.data() as { merchantId?: string; name?: string; businessType?: string };
          const id = data.merchantId || d.id;
          if (id && data.name && !map.has(id)) {
            map.set(id, {
              id,
              shopName: data.name,
              merchantType: data.businessType,
            });
          }
        });
      };
      ingest(partnersSnap?.docs);
      ingest(restaurantsSnap?.docs);
      setPartnerStores(
        Array.from(map.values()).sort((a, b) => a.shopName.localeCompare(b.shopName, 'ar'))
      );
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Countdown tick while a QR voucher is displayed
  useEffect(() => {
    if (!activeVoucherId) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [activeVoucherId]);

  // Subscribe to the active QR voucher in real time so customer sees instant redemption feedback
  useEffect(() => {
    if (!activeVoucherId) {
      setActiveVoucher(null);
      setQrImageDataUrl('');
      return;
    }
    const unsub = onSnapshot(
      doc(db, 'qrCreditPayments', activeVoucherId),
      (snap) => {
        if (!snap.exists()) {
          setActiveVoucher(null);
          return;
        }
        const data = { id: snap.id, ...(snap.data() as Omit<QrCreditPayment, 'id'>) };
        setActiveVoucher(data);
        const payload = `SANADQR:${data.id}:${data.voucherCode}`;
        QRCode.toDataURL(payload, {
          width: 300,
          margin: 2,
          errorCorrectionLevel: 'M',
          color: { dark: '#13202C', light: '#FFFFFF' },
        })
          .then((url) => setQrImageDataUrl(url))
          .catch(() => {});
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, `qrCreditPayments/${activeVoucherId}`);
      }
    );
    return () => unsub();
  }, [activeVoucherId]);

  const resolvedLimit = useMemo(
    () => resolveEffectiveCreditLimit(employeeVerification, companyLimitEgp, userProfile),
    [employeeVerification, companyLimitEgp, userProfile]
  );

  const creditSummary = useMemo(
    () => calculateRevolvingCreditSummary(orders, resolvedLimit.totalLimit, qrPayments),
    [orders, resolvedLimit.totalLimit, qrPayments]
  );

  const hasCreditRole = isSupervisor || (isVerifiedEmployee && companyName.length >= 2);
  const canUseCreditQr = Boolean(userUid) && hasCreditRole && resolvedLimit.totalLimit > 0;

  const parsedAmount = useMemo(() => {
    const cleaned = amountInput
      .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
      .replace(/[^\d]/g, '');
    const n = Number(cleaned);
    return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
  }, [amountInput]);

  const installmentPreview = useMemo(() => {
    if (parsedAmount <= 0) return [0, 0, 0] as [number, number, number];
    return computeInstallment3Split(parsedAmount);
  }, [parsedAmount]);

  const remainingAfterPayment = Math.max(0, creditSummary.availableCredit - parsedAmount);

  const handleGenerateQr = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!userUid || !userProfile) {
      setFormError('يرجى تسجيل الدخول وإكمال بيانات حسابك أولاً.');
      return;
    }
    if (!canUseCreditQr) {
      setFormError(
        hasCreditRole && resolvedLimit.totalLimit <= 0
          ? 'لا يوجد حد ائتماني مفعّل لحسابك حالياً — يتم منح الحد الائتماني من قِبل مالك الموقع فقط.'
          : 'هذه الخدمة متاحة للموظفين الموثّقين أصحاب الحد الائتماني المعتمد من مالك الموقع.'
      );
      return;
    }
    if (parsedAmount < 10) {
      setFormError('أقل مبلغ مسموح به للدفع عبر QR هو 10 جنيهات.');
      return;
    }
    if (parsedAmount > 100000) {
      setFormError('الحد الأقصى للعملية الواحدة هو 100,000 جنيه.');
      return;
    }
    if (parsedAmount > creditSummary.availableCredit) {
      setFormError(
        `المبلغ المطلوب (${formatEGP(parsedAmount)}) أكبر من رصيدك الائتماني المتاح حالياً (${formatEGP(creditSummary.availableCredit)}).`
      );
      return;
    }
    const cleanPhone = (userProfile.phone || '').trim();
    if (cleanPhone.length < 7) {
      setFormError('يرجى إضافة رقم هاتفك في بيانات حسابك أولاً قبل إنشاء كود الدفع.');
      return;
    }

    const effectiveCompany = companyName || 'موظف سند';
    const selectedStore = partnerStores.find((s) => s.id === selectedMerchantId) || null;
    const { voucherId, voucherCode } = generateQrCreditVoucherIdentity();
    const monthlyInstallment =
      paymentMethod === 'installment3' ? Math.ceil(parsedAmount / 3) : parsedAmount;
    const expiresAtMs = Date.now() + QR_VOUCHER_TTL_MS;

    setCreating(true);
    try {
      await setDoc(doc(db, 'qrCreditPayments', voucherId), {
        voucherCode,
        customerId: userUid,
        customerName: (userProfile.fullName || userEmail || 'عميل سند').trim().slice(0, 120),
        customerEmail: (userProfile.email || userEmail || '').trim().slice(0, 160),
        customerPhone: cleanPhone.slice(0, 25),
        companyName: effectiveCompany.slice(0, 120),
        amount: parsedAmount,
        paymentMethod,
        monthlyInstallment,
        targetMerchantId: selectedStore ? selectedStore.id : '',
        targetShopName: selectedStore ? selectedStore.shopName.slice(0, 140) : '',
        customerNote: customerNote.trim().slice(0, 200),
        expiresAtMs,
        status: 'pending',
        merchantId: '',
        merchantShopName: '',
        merchantOwnerName: '',
        merchantPhone: '',
        merchantEmail: '',
        redeemedByUid: '',
        invoiceNumber: '',
        invoiceImageUrl: '',
        merchantPayoutChannel: '',
        merchantPayoutAccount: '',
        merchantPayoutAccountName: '',
        merchantNote: '',
        reviewedByUid: '',
        reviewedByName: '',
        supervisorReviewNote: '',
        payoutChannel: '',
        payoutReference: '',
        payoutReceiptUrl: '',
        payoutNote: '',
        paidOutByUid: '',
        paidOutByName: '',
        paidInstallments: [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setActiveVoucherId(voucherId);
      setNowMs(Date.now());
      setAmountInput('');
      setCustomerNote('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `qrCreditPayments/${voucherId}`);
      setFormError('تعذر إنشاء كود QR حالياً. تأكد من توثيق حسابك الوظيفي والمحاولة مجدداً.');
    } finally {
      setCreating(false);
    }
  };

  const handleCancelActiveVoucher = async () => {
    if (!activeVoucher || activeVoucher.status !== 'pending') return;
    setCancelling(true);
    try {
      await updateDoc(doc(db, 'qrCreditPayments', activeVoucher.id), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      });
      setActiveVoucherId(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `qrCreditPayments/${activeVoucher.id}`);
    } finally {
      setCancelling(false);
    }
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const sortedHistory = useMemo(() => {
    return [...qrPayments].sort((a, b) => {
      const aSec = (a.createdAt as { seconds?: number } | undefined)?.seconds || 0;
      const bSec = (b.createdAt as { seconds?: number } | undefined)?.seconds || 0;
      return bSec - aSec;
    });
  }, [qrPayments]);

  const activeRemainingMs = activeVoucher ? Math.max(0, activeVoucher.expiresAtMs - nowMs) : 0;
  const isActiveExpired = Boolean(
    activeVoucher && activeVoucher.status === 'pending' && activeRemainingMs <= 0
  );

  return (
    <div className="max-w-4xl mx-auto px-4 py-6 pb-20 space-y-6" dir="rtl">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold text-sm transition"
        >
          <ArrowRight className="w-4 h-4" />
          <span>العودة</span>
        </button>
        <div className="flex items-center gap-2 text-xs font-bold text-teal-800 bg-teal-50 border border-teal-200 px-3 py-1.5 rounded-xl">
          <QrCode className="w-4 h-4" />
          <span>الدفع بالحد الائتماني عبر QR</span>
        </div>
      </div>

      {/* Hero Revolving Credit Summary Card */}
      <div className="rounded-3xl bg-gradient-to-br from-[#13202C] via-[#1B3144] to-[#0F4C5C] text-white p-6 shadow-xl border border-white/10">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-200 bg-white/10 px-3 py-1 rounded-full mb-2">
              <Sparkles className="w-3.5 h-3.5" />
              <span>اشترِ من المحلات المتعاقدة وادفع بالحد الائتماني</span>
            </div>
            <h1 className="text-2xl font-black tracking-tight">الدفع الفوري عبر كود QR</h1>
            <p className="text-sm text-slate-300 mt-1 max-w-xl">
              أدخل مبلغ الفاتورة داخل المحل المتعاقد ليصدر لك كود QR آمن لمرة واحدة؛ يمسحه صاحب المحل ليُخصم من رصيدك الائتماني فوراً.
            </p>
          </div>
          {companyName && (
            <div className="flex items-center gap-2 bg-white/10 border border-white/15 px-3.5 py-2 rounded-2xl text-xs">
              <Building2 className="w-4 h-4 text-amber-300" />
              <div>
                <div className="text-slate-300 text-[11px]">جهة العمل</div>
                <div className="font-bold text-white">{companyName}</div>
              </div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-3 gap-3 mt-6">
          <div className="rounded-2xl bg-white/10 border border-white/10 p-3.5">
            <div className="text-xs text-slate-300">الحد الائتماني الكلي</div>
            <div className="text-lg sm:text-xl font-black mt-1">
              {formatEGP(creditSummary.totalLimit)}
            </div>
          </div>
          <div className="rounded-2xl bg-emerald-500/20 border border-emerald-400/30 p-3.5">
            <div className="text-xs text-emerald-200">المتاح للدفع الآن</div>
            <div className="text-lg sm:text-xl font-black text-emerald-300 mt-1">
              {formatEGP(creditSummary.availableCredit)}
            </div>
          </div>
          <div className="rounded-2xl bg-white/10 border border-white/10 p-3.5">
            <div className="text-xs text-slate-300">المستخدم حالياً</div>
            <div className="text-lg sm:text-xl font-black text-amber-300 mt-1">
              {formatEGP(creditSummary.usedCredit)}
            </div>
          </div>
        </div>

        <div className="mt-4">
          <div className="h-2 rounded-full bg-white/15 overflow-hidden">
            <div
              className="h-full bg-gradient-to-l from-emerald-400 to-teal-300 transition-all duration-500"
              style={{ width: `${Math.min(100, creditSummary.usagePercent)}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-300 mt-1.5">
            <span>نسبة الاستخدام: {creditSummary.usagePercent}%</span>
            <span>يتجدد حدك تلقائياً مع سداد كل قسط</span>
          </div>
        </div>
      </div>

      {/* Auth / Verification Gate */}
      {!userUid ? (
        <div className="rounded-2xl bg-white border border-slate-200 p-6 text-center space-y-3 shadow-sm">
          <Wallet className="w-10 h-10 text-[#D81B60] mx-auto" />
          <h2 className="text-lg font-bold text-slate-900">سجّل الدخول لاستخدام الحد الائتماني</h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            تحتاج لتسجيل الدخول بحسابك الموثّق لإصدار أكواد الدفع QR في المحلات المتعاقدة.
          </p>
          <button
            type="button"
            onClick={onGoToAuth}
            className="px-6 py-2.5 rounded-xl bg-[#D81B60] text-white font-bold text-sm hover:bg-[#B8144E] transition"
          >
            تسجيل الدخول الآن
          </button>
        </div>
      ) : !canUseCreditQr ? (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 p-6 space-y-3">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-bold text-amber-900">
                {hasCreditRole && resolvedLimit.totalLimit <= 0
                  ? 'بانتظار منح الحد الائتماني من مالك الموقع'
                  : 'مطلوب تفعيل وتوثيق حسابك الوظيفي أولاً'}
              </h2>
              <p className="text-sm text-amber-800 mt-1">
                {hasCreditRole && resolvedLimit.totalLimit <= 0
                  ? 'الحد الائتماني متوقف حالياً لجميع المشرفين والموظفين المعتمدين لحين اعتماده وتحديد قيمته من قِبل مالك الموقع مباشرة.'
                  : 'لإصدار أكواد الدفع عبر الحد الائتماني في المحلات المتعاقدة، يجب أن يكون حسابك مرتبطاً بجهة عمل ومعتمداً من إدارة التوثيق ويتم منحك حداً ائتمانياً من مالك الموقع.'}
              </p>
              {!(hasCreditRole && resolvedLimit.totalLimit <= 0) && (
                <button
                  type="button"
                  onClick={onGoToAuth}
                  className="mt-3 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold hover:bg-amber-700 transition"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>الذهاب لحسابي وتوثيق البيانات</span>
                </button>
              )}
            </div>
          </div>
        </div>
      ) : activeVoucher ? (
        /* LIVE ACTIVE QR VOUCHER SCREEN */
        <div className="rounded-3xl bg-white border-2 border-slate-200 p-6 shadow-lg space-y-5">
          {activeVoucher.status === 'pending' ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-800 bg-amber-50 border border-amber-200 px-3 py-1 rounded-full">
                    <Clock className="w-3.5 h-3.5" />
                    <span>
                      {isActiveExpired
                        ? 'انتهت صلاحية الكود'
                        : `صالح لمدة ${formatCountdownMmSs(activeRemainingMs)}`}
                    </span>
                  </span>
                  <h2 className="text-xl font-black text-slate-900 mt-2">
                    أظهر هذا الكود لصاحب المحل للمسح
                  </h2>
                </div>
                <div className="text-left">
                  <div className="text-xs text-slate-500">المبلغ المراد خصمه</div>
                  <div className="text-2xl font-black text-[#D81B60]">
                    {formatEGP(activeVoucher.amount)}
                  </div>
                </div>
              </div>

              {isActiveExpired ? (
                <div className="rounded-2xl bg-rose-50 border border-rose-200 p-6 text-center space-y-3">
                  <XCircle className="w-10 h-10 text-rose-600 mx-auto" />
                  <h3 className="font-bold text-rose-900">انتهت صلاحية كود QR تلقائياً لحمايتك</h3>
                  <p className="text-sm text-rose-700">
                    لم يتم خصم أي مبلغ من رصيدك. يمكنك إنشاء كود جديد خلال ثوانٍ.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveVoucherId(null)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#13202C] text-white font-bold text-sm"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>إنشاء كود QR جديد</span>
                  </button>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-4 py-2">
                  <div className="p-4 rounded-3xl bg-white border-2 border-[#13202C] shadow-md">
                    {qrImageDataUrl ? (
                      <img
                        src={qrImageDataUrl}
                        alt="كود الدفع QR"
                        className="w-60 h-60 sm:w-64 sm:h-64 object-contain"
                      />
                    ) : (
                      <div className="w-60 h-60 flex items-center justify-center">
                        <Loader2 className="w-8 h-8 animate-spin text-slate-400" />
                      </div>
                    )}
                  </div>

                  {/* Human-readable backup code */}
                  <div className="flex items-center gap-2 bg-slate-100 border border-slate-200 px-4 py-2.5 rounded-2xl">
                    <span className="text-xs text-slate-500 font-semibold">الكود اليدوي البديل:</span>
                    <span className="font-mono font-black text-base tracking-widest text-slate-900" dir="ltr">
                      {activeVoucher.voucherCode}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyCode(activeVoucher.voucherCode)}
                      className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
                      title="نسخ الكود"
                    >
                      {copiedCode ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full max-w-lg text-xs">
                    <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                      <div className="text-slate-500">نظام السداد</div>
                      <div className="font-bold text-slate-900 mt-0.5">
                        {activeVoucher.paymentMethod === 'installment3'
                          ? `تقسيط 3 شهور (${formatEGP(activeVoucher.monthlyInstallment)} / شهرياً)`
                          : 'خصم دفعة واحدة عند المرتب'}
                      </div>
                    </div>
                    <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                      <div className="text-slate-500">المحل المستهدف</div>
                      <div className="font-bold text-slate-900 mt-0.5">
                        {activeVoucher.targetShopName || 'أي محل متعاقد مع سند'}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 text-xs text-teal-700 font-semibold bg-teal-50 border border-teal-200 px-4 py-2 rounded-xl">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>في انتظار مسح التاجر للكود... ستتحدث الشاشة تلقائياً فور الخصم</span>
                  </div>

                  <button
                    type="button"
                    disabled={cancelling}
                    onClick={handleCancelActiveVoucher}
                    className="px-5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100 font-bold text-sm transition disabled:opacity-50"
                  >
                    {cancelling ? 'جارٍ الإلغاء...' : 'إلغاء الكود والعودة'}
                  </button>
                </div>
              )}
            </>
          ) : activeVoucher.status === 'cancelled' ? (
            <div className="text-center py-6 space-y-3">
              <XCircle className="w-12 h-12 text-slate-400 mx-auto" />
              <h3 className="text-lg font-bold text-slate-800">تم إلغاء الكود</h3>
              <button
                type="button"
                onClick={() => setActiveVoucherId(null)}
                className="px-5 py-2.5 rounded-xl bg-[#13202C] text-white font-bold text-sm"
              >
                إنشاء كود دفع جديد
              </button>
            </div>
          ) : (
            /* INSTANT SUCCESS SCREEN WHEN MERCHANT SCANS & REDEEMS */
            <div className="text-center py-4 space-y-4">
              <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-10 h-10" />
              </div>
              <div>
                <h2 className="text-2xl font-black text-emerald-800">تم الخصم والدفع بنجاح!</h2>
                <p className="text-sm text-slate-600 mt-1">
                  تم خصم <strong className="text-slate-900">{formatEGP(activeVoucher.amount)}</strong> من رصيدك الائتماني لصالح{' '}
                  <strong className="text-slate-900">{activeVoucher.merchantShopName || 'المحل المتعاقد'}</strong>.
                </p>
              </div>
              <div className="max-w-md mx-auto rounded-2xl bg-slate-50 border border-slate-200 p-4 text-right space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-500">رقم العملية:</span>
                  <span className="font-mono font-bold text-slate-900" dir="ltr">
                    {activeVoucher.voucherCode}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">المحل:</span>
                  <span className="font-bold text-slate-900">{activeVoucher.merchantShopName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">نظام السداد:</span>
                  <span className="font-bold text-slate-900">
                    {activeVoucher.paymentMethod === 'installment3'
                      ? `تقسيط 3 شهور (${formatEGP(activeVoucher.monthlyInstallment)}/شهر)`
                      : 'خصم دفعة عند المرتب'}
                  </span>
                </div>
                <div className="flex justify-between border-t border-slate-200 pt-2">
                  <span className="text-slate-500">رصيدك الائتماني المتاح الآن:</span>
                  <span className="font-black text-emerald-700">
                    {formatEGP(creditSummary.availableCredit)}
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setReceiptItem(activeVoucher)}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm transition"
                >
                  <Printer className="w-4 h-4" />
                  <span>عرض وطباعة الإيصال الرقمي</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveVoucherId(null)}
                  className="px-6 py-2.5 rounded-xl bg-[#13202C] text-white font-bold text-sm hover:bg-slate-800 transition"
                >
                  عملية دفع جديدة
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* AMOUNT & PAYMENT PLAN FORM */
        <form
          onSubmit={handleGenerateQr}
          className="rounded-3xl bg-white border border-slate-200 p-6 shadow-sm space-y-5"
        >
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-[#D81B60]/10 text-[#D81B60] flex items-center justify-center">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-black text-slate-900">أدخل مبلغ الفاتورة لإصدار كود QR</h2>
              <p className="text-xs text-slate-500">
                يُخصم المبلغ من حدك الائتماني فقط بعد قيام صاحب المحل بمسح الكود وتأكيد العملية
              </p>
            </div>
          </div>

          {formError && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-800 font-semibold flex items-start gap-2">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-rose-600" />
              <span>{formError}</span>
            </div>
          )}

          {/* Amount Input */}
          <div className="space-y-2.5">
            <label className="block text-sm font-bold text-slate-800">
              المبلغ المراد دفعه لصاحب المحل (بالجنيه المصري)
            </label>
            <div className="relative">
              <input
                type="text"
                inputMode="numeric"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="مثال: 2000"
                className="w-full rounded-2xl border-2 border-slate-200 focus:border-[#D81B60] focus:outline-none px-4 py-4 text-2xl font-black text-slate-900 text-center"
                dir="ltr"
              />
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400">
                ج.م
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {AMOUNT_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={preset > creditSummary.availableCredit}
                  onClick={() => setAmountInput(String(preset))}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                    parsedAmount === preset
                      ? 'bg-[#13202C] text-white border-[#13202C]'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100 disabled:opacity-40'
                  }`}
                >
                  {formatEGP(preset)}
                </button>
              ))}
            </div>
            {parsedAmount > 0 && (
              <div className="flex items-center justify-between text-xs px-3 py-2 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-600">الرصيد المتاح بعد خصم {formatEGP(parsedAmount)}:</span>
                <span
                  className={`font-black ${
                    parsedAmount > creditSummary.availableCredit ? 'text-rose-600' : 'text-emerald-700'
                  }`}
                >
                  {parsedAmount > creditSummary.availableCredit
                    ? 'يتجاوز الحد المتاح!'
                    : formatEGP(remainingAfterPayment)}
                </span>
              </div>
            )}
          </div>

          {/* Payment Plan Selector */}
          <div className="space-y-2">
            <label className="block text-sm font-bold text-slate-800">اختر نظام السداد</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setPaymentMethod('salary')}
                className={`text-right rounded-2xl p-4 border-2 transition ${
                  paymentMethod === 'salary'
                    ? 'border-[#D81B60] bg-[#D81B60]/5'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm text-slate-900">دفعة واحدة عند المرتب</span>
                  <CreditCard className="w-4 h-4 text-[#D81B60]" />
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  يُخصم كامل المبلغ ({parsedAmount > 0 ? formatEGP(parsedAmount) : '—'}) في راتب الشهر القادم بدون أي فوائد
                </p>
              </button>

              <button
                type="button"
                onClick={() => setPaymentMethod('installment3')}
                className={`text-right rounded-2xl p-4 border-2 transition ${
                  paymentMethod === 'installment3'
                    ? 'border-teal-600 bg-teal-50/70'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm text-slate-900">تقسيط على 3 شهور (0% فوائد)</span>
                  <Wallet className="w-4 h-4 text-teal-700" />
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  {parsedAmount > 0
                    ? `القسط الشهري: ${formatEGP(installmentPreview[0])} × 3 شهور`
                    : 'قسم فاتورتك على 3 أقساط متساوية بدون فوائد'}
                </p>
              </button>
            </div>
          </div>

          {/* Optional Partner Store Picker */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">
                المحل المتعاقد (اختياري)
              </label>
              <div className="relative">
                <Store className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <select
                  value={selectedMerchantId}
                  onChange={(e) => setSelectedMerchantId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 pr-9 pl-3 py-2.5 text-sm text-slate-800 focus:outline-none focus:border-[#D81B60]"
                >
                  <option value="">أي محل متعاقد مع سند (حسب مسح التاجر)</option>
                  {partnerStores.map((store) => (
                    <option key={store.id} value={store.id}>
                      {store.shopName}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">
                بيان المشتريات (اختياري)
              </label>
              <input
                type="text"
                maxLength={200}
                value={customerNote}
                onChange={(e) => setCustomerNote(e.target.value)}
                placeholder="مثال: ملابس / بقالة / أجهزة منزلية..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-800 focus:outline-none focus:border-[#D81B60]"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={creating || parsedAmount < 10 || parsedAmount > creditSummary.availableCredit}
            className="w-full py-3.5 rounded-2xl bg-[#D81B60] hover:bg-[#B8144E] disabled:opacity-50 text-white font-black text-base shadow-md transition flex items-center justify-center gap-2"
          >
            {creating ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>جارٍ إصدار كود QR الآمن...</span>
              </>
            ) : (
              <>
                <QrCode className="w-5 h-5" />
                <span>
                  إصدار كود QR للدفع {parsedAmount >= 10 ? `(${formatEGP(parsedAmount)})` : ''}
                </span>
              </>
            )}
          </button>
        </form>
      )}

      {/* Customer's QR Credit Payments History */}
      {userUid && (
        <div className="rounded-3xl bg-white border border-slate-200 p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Receipt className="w-5 h-5 text-[#13202C]" />
              <h2 className="text-base font-black text-slate-900">
                سجل مشترياتك عبر كود QR ({sortedHistory.length})
              </h2>
            </div>
          </div>

          {sortedHistory.length === 0 ? (
            <div className="text-center py-8 text-sm text-slate-500">
              لا توجد عمليات دفع عبر QR مسجلة حتى الآن.
            </div>
          ) : (
            <div className="space-y-3">
              {sortedHistory.map((item) => {
                const meta = QR_CREDIT_STATUS_META[item.status] || QR_CREDIT_STATUS_META.pending;
                const isPendingNow = item.status === 'pending' && item.expiresAtMs > Date.now();
                const paidCount = Array.isArray(item.paidInstallments)
                  ? item.paidInstallments.length
                  : 0;
                const totalInst = item.paymentMethod === 'installment3' ? 3 : 1;

                return (
                  <div
                    key={item.id}
                    className="rounded-2xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-slate-300 transition"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-black text-slate-900 text-base">
                          {formatEGP(item.amount)}
                        </span>
                        <span
                          className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${meta.bgClass} ${meta.textClass}`}
                        >
                          {meta.labelAr}
                        </span>
                        <span className="text-[11px] font-mono text-slate-500" dir="ltr">
                          {item.voucherCode}
                        </span>
                      </div>
                      <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span>
                          المحل: <strong>{item.merchantShopName || item.targetShopName || 'لم يُمسح بعد'}</strong>
                        </span>
                        <span>
                          • {item.paymentMethod === 'installment3' ? 'تقسيط 3 شهور' : 'دفعة عند المرتب'}
                        </span>
                        {item.status !== 'pending' && item.status !== 'cancelled' && (
                          <span className="text-emerald-700 font-bold">
                            • المسدد: {paidCount} / {totalInst}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {formatQrTimestampAr(item.redeemedAt || item.createdAt)}
                        {item.invoiceNumber ? ` · فاتورة رقم #${item.invoiceNumber}` : ''}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {isPendingNow && (
                        <button
                          type="button"
                          onClick={() => setActiveVoucherId(item.id)}
                          className="px-3.5 py-2 rounded-xl bg-amber-500 text-white text-xs font-bold hover:bg-amber-600 transition"
                        >
                          عرض كود QR
                        </button>
                      )}
                      {item.status !== 'pending' && (
                        <button
                          type="button"
                          onClick={() => setReceiptItem(item)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>إيصال رقمي</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Printable Digital Receipt Modal */}
      {receiptItem && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto print:static print:bg-white print:p-0"
          onClick={() => setReceiptItem(null)}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-white shadow-2xl overflow-hidden border border-slate-200 my-6 print:shadow-none print:border-slate-300"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#13202C] text-white px-6 py-5 flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] text-amber-300 font-bold">إيصال شراء رقمي موثّق · سند</div>
                <h3 className="text-lg font-black mt-0.5">عملية دفع بالحد الائتماني (QR)</h3>
                <div className="font-mono text-xs text-slate-300 mt-1" dir="ltr">
                  {receiptItem.voucherCode}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReceiptItem(null)}
                className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white print:hidden"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-sm">
              <div className="text-center pb-4 border-b border-dashed border-slate-200">
                <div className="text-xs text-slate-500">إجمالي مبلغ العملية</div>
                <div className="text-3xl font-black text-slate-900 mt-1">
                  {formatEGP(receiptItem.amount)}
                </div>
                <span
                  className={`inline-block mt-2 text-xs font-bold px-3 py-1 rounded-full border ${
                    (QR_CREDIT_STATUS_META[receiptItem.status] || QR_CREDIT_STATUS_META.redeemed).bgClass
                  } ${
                    (QR_CREDIT_STATUS_META[receiptItem.status] || QR_CREDIT_STATUS_META.redeemed).textClass
                  }`}
                >
                  {(QR_CREDIT_STATUS_META[receiptItem.status] || QR_CREDIT_STATUS_META.redeemed).labelAr}
                </span>
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">المحل المتعاقد:</span>
                  <span className="font-bold text-slate-900">
                    {receiptItem.merchantShopName || receiptItem.targetShopName || '—'}
                  </span>
                </div>
                {receiptItem.invoiceNumber && (
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">رقم فاتورة المحل:</span>
                    <span className="font-mono font-bold text-slate-900" dir="ltr">
                      #{receiptItem.invoiceNumber}
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">اسم العميل:</span>
                  <span className="font-bold text-slate-900">{receiptItem.customerName}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">جهة العمل:</span>
                  <span className="font-bold text-slate-900">{receiptItem.companyName}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">تاريخ ووقت العملية:</span>
                  <span className="font-semibold text-slate-800">
                    {formatQrTimestampAr(receiptItem.redeemedAt || receiptItem.createdAt)}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">نظام السداد:</span>
                  <span className="font-bold text-slate-900">
                    {receiptItem.paymentMethod === 'installment3'
                      ? `تقسيط 3 شهور (${formatEGP(receiptItem.monthlyInstallment)} / شهر)`
                      : 'دفعة واحدة عند المرتب'}
                  </span>
                </div>
                {receiptItem.status !== 'cancelled' && (
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">حالة الأقساط المسددة:</span>
                    <span className="font-bold text-emerald-700">
                      {Array.isArray(receiptItem.paidInstallments) ? receiptItem.paidInstallments.length : 0} /{' '}
                      {receiptItem.paymentMethod === 'installment3' ? 3 : 1}
                    </span>
                  </div>
                )}
                {receiptItem.customerNote && (
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">بيان المشتريات:</span>
                    <span className="font-semibold text-slate-800">{receiptItem.customerNote}</span>
                  </div>
                )}
                {receiptItem.status === 'cancelled' && receiptItem.supervisorReviewNote && (
                  <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-rose-800 font-semibold">
                    {receiptItem.supervisorReviewNote}
                  </div>
                )}
              </div>

              <div className="flex gap-2 pt-3 border-t border-slate-100 print:hidden">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-[#13202C] hover:bg-slate-800 text-white font-bold text-xs transition"
                >
                  <Printer className="w-4 h-4" />
                  <span>طباعة / حفظ PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setReceiptItem(null)}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs"
                >
                  إغلاق
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
