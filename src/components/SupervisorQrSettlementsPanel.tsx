import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  AlertCircle,
  Banknote,
  CheckCircle2,
  Copy,
  Download,
  FileCheck2,
  Loader2,
  QrCode,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Store,
  Upload,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  Merchant,
  QR_CREDIT_STATUS_META,
  QR_PAYOUT_CHANNEL_LABELS,
  QrCreditPayment,
  QrCreditPaymentStatus,
  QrPayoutChannel,
} from '../types';
import { formatEGP } from '../utils/pricing';
import { compressImageFileToDataUrl } from '../utils/imageUpload';
import { downloadArabicCsv } from '../utils/exportUtils';
import {
  computeQrCommissionBreakdown,
  formatQrTimestampAr,
  getQrMonthKey,
} from '../utils/qrCreditHelpers';
import { sendSanadNotification } from '../utils/sanadNotifications';

interface SupervisorQrSettlementsPanelProps {
  userUid: string;
  userDisplayName: string;
  canManagePayouts: boolean;
}

const PAYOUT_CHANNELS: QrPayoutChannel[] = [
  'vodafone_cash',
  'instapay',
  'orange_cash',
  'etisalat_cash',
  'we_pay',
  'bank_transfer',
];

type FilterTab = 'all' | 'invoice_submitted' | 'approved' | 'paid_out' | 'redeemed' | 'issues';

export function SupervisorQrSettlementsPanel({
  userUid,
  userDisplayName,
  canManagePayouts,
}: SupervisorQrSettlementsPanelProps) {
  const [items, setItems] = useState<QrCreditPayment[]>([]);
  const [merchantsMap, setMerchantsMap] = useState<Record<string, Merchant>>({});
  const [loading, setLoading] = useState(true);
  const [filterTab, setFilterTab] = useState<FilterTab>('invoice_submitted');
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [selectedShop, setSelectedShop] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [previewImg, setPreviewImg] = useState<string | null>(null);

  // Action modals
  const [rejectTarget, setRejectTarget] = useState<QrCreditPayment | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [refundTarget, setRefundTarget] = useState<QrCreditPayment | null>(null);
  const [refundReason, setRefundReason] = useState('');
  const [payoutTarget, setPayoutTarget] = useState<QrCreditPayment | null>(null);
  const [payoutChannel, setPayoutChannel] = useState<QrPayoutChannel>('vodafone_cash');
  const [payoutCommissionPct, setPayoutCommissionPct] = useState<string>('0');
  const [saveAsMerchantDefaultPct, setSaveAsMerchantDefaultPct] = useState<boolean>(false);
  const [payoutReference, setPayoutReference] = useState('');
  const [payoutReceiptUrl, setPayoutReceiptUrl] = useState('');
  const [payoutNote, setPayoutNote] = useState('');
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    const q = query(collection(db, 'qrCreditPayments'), limit(100));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<QrCreditPayment, 'id'>) }))
          .sort((a, b) => {
            const aSec = (a.updatedAt as { seconds?: number } | undefined)?.seconds || 0;
            const bSec = (b.updatedAt as { seconds?: number } | undefined)?.seconds || 0;
            return bSec - aSec;
          });
        setItems(list);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        handleFirestoreError(err, OperationType.LIST, 'qrCreditPayments');
      }
    );
    const unsubMerchants = onSnapshot(
      query(collection(db, 'merchants'), limit(200)),
      (snap) => {
        const next: Record<string, Merchant> = {};
        snap.docs.forEach((d) => {
          next[d.id] = { id: d.id, ...(d.data() as Omit<Merchant, 'id'>) };
        });
        setMerchantsMap(next);
      },
      () => {
        // Non-blocking: commission defaults to item.commissionPercent or 0
      }
    );
    return () => {
      unsub();
      unsubMerchants();
    };
  }, []);

  const getEffectiveBreakdown = (item: QrCreditPayment) => {
    const fallbackPct = merchantsMap[item.merchantId]?.qrCommissionPercent ?? 0;
    const pct =
      typeof item.commissionPercent === 'number' && Number.isFinite(item.commissionPercent)
        ? item.commissionPercent
        : fallbackPct;
    return computeQrCommissionBreakdown(item.amount, pct);
  };

  const summary = useMemo(() => {
    let pendingReviewCount = 0;
    let pendingReviewAmount = 0;
    let approvedAwaitingPayoutAmount = 0;
    let approvedCount = 0;
    let paidOutNetAmount = 0;
    let totalCommissionProfit = 0;
    let totalRedeemedAmount = 0;

    for (const item of items) {
      if (item.status === 'cancelled' || item.status === 'pending') continue;
      const fallbackPct = merchantsMap[item.merchantId]?.qrCommissionPercent ?? 0;
      const pct =
        typeof item.commissionPercent === 'number' && Number.isFinite(item.commissionPercent)
          ? item.commissionPercent
          : fallbackPct;
      const bd = computeQrCommissionBreakdown(item.amount, pct);
      totalRedeemedAmount += item.amount;
      totalCommissionProfit += bd.commissionAmountEgp;
      if (item.status === 'invoice_submitted') {
        pendingReviewCount += 1;
        pendingReviewAmount += bd.merchantNetPayoutEgp;
      } else if (item.status === 'approved') {
        approvedCount += 1;
        approvedAwaitingPayoutAmount += bd.merchantNetPayoutEgp;
      } else if (item.status === 'paid_out') {
        paidOutNetAmount += bd.merchantNetPayoutEgp;
      }
    }
    return {
      pendingReviewCount,
      pendingReviewAmount,
      approvedCount,
      approvedAwaitingPayoutAmount,
      paidOutNetAmount,
      totalCommissionProfit,
      totalRedeemedAmount,
    };
  }, [items, merchantsMap]);

  const monthOptions = useMemo(() => {
    const set = new Set<string>();
    items.forEach((it) => {
      const mk = getQrMonthKey(it.redeemedAt || it.createdAt);
      if (mk) set.add(mk);
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [items]);

  const shopOptions = useMemo(() => {
    const set = new Set<string>();
    items.forEach((it) => {
      if (it.merchantShopName) set.add(it.merchantShopName);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (filterTab === 'invoice_submitted' && item.status !== 'invoice_submitted') return false;
      if (filterTab === 'approved' && item.status !== 'approved') return false;
      if (filterTab === 'paid_out' && item.status !== 'paid_out') return false;
      if (filterTab === 'redeemed' && item.status !== 'redeemed') return false;
      if (filterTab === 'issues' && item.status !== 'invoice_rejected' && item.status !== 'cancelled') {
        return false;
      }
      if (selectedMonth !== 'all') {
        const mk = getQrMonthKey(item.redeemedAt || item.createdAt);
        if (mk !== selectedMonth) return false;
      }
      if (selectedShop !== 'all' && item.merchantShopName !== selectedShop) {
        return false;
      }
      if (!q) return true;
      return (
        item.voucherCode.toLowerCase().includes(q) ||
        item.customerName.toLowerCase().includes(q) ||
        item.companyName.toLowerCase().includes(q) ||
        item.merchantShopName.toLowerCase().includes(q) ||
        item.invoiceNumber.toLowerCase().includes(q) ||
        item.merchantPayoutAccount.toLowerCase().includes(q)
      );
    });
  }, [items, filterTab, selectedMonth, selectedShop, searchQuery]);

  const handleApproveInvoice = async (item: QrCreditPayment) => {
    if (!canManagePayouts) return;
    setBusyId(item.id);
    setActionError(null);
    const bd = getEffectiveBreakdown(item);
    try {
      await updateDoc(doc(db, 'qrCreditPayments', item.id), {
        status: 'approved' as QrCreditPaymentStatus,
        commissionPercent: bd.commissionPercent,
        commissionAmountEgp: bd.commissionAmountEgp,
        merchantNetPayoutEgp: bd.merchantNetPayoutEgp,
        reviewedByUid: userUid,
        reviewedByName: (userDisplayName || 'مشرف المتجر').slice(0, 120),
        supervisorReviewNote: 'تمت مراجعة الفاتورة ومطابقة المبلغ — جاهز للصرف للتاجر.',
        reviewedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (item.redeemedByUid) {
        void sendSanadNotification({
          recipientUid: item.redeemedByUid,
          senderUid: userUid,
          category: 'system',
          title: `تم اعتماد فاتورة QR #${item.invoiceNumber || item.voucherCode}`,
          body: `تمت مطابقة الفاتورة واعتماد صافي مبلغ ${formatEGP(bd.merchantNetPayoutEgp)} للتحويل إلى حسابك قريباً.`,
          targetPage: 'merchant',
          targetTab: 'qr_pos',
          refId: item.id,
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `qrCreditPayments/${item.id}`);
      setActionError('تعذر اعتماد الفاتورة. يرجى المحاولة مجدداً.');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget || !canManagePayouts) return;
    const reason = rejectReason.trim();
    if (reason.length < 3) {
      setActionError('يرجى كتابة سبب الرفض ليتمكن التاجر من التصحيح.');
      return;
    }
    setBusyId(rejectTarget.id);
    setActionError(null);
    try {
      await updateDoc(doc(db, 'qrCreditPayments', rejectTarget.id), {
        status: 'invoice_rejected' as QrCreditPaymentStatus,
        reviewedByUid: userUid,
        reviewedByName: (userDisplayName || 'مشرف المتجر').slice(0, 120),
        supervisorReviewNote: reason.slice(0, 400),
        reviewedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (rejectTarget.redeemedByUid) {
        void sendSanadNotification({
          recipientUid: rejectTarget.redeemedByUid,
          senderUid: userUid,
          category: 'system',
          title: `ملاحظة على فاتورة QR #${rejectTarget.invoiceNumber || rejectTarget.voucherCode}`,
          body: `يرجى مراجعة الفاتورة وإعادة رفعها: ${reason.slice(0, 260)}`,
          targetPage: 'merchant',
          targetTab: 'qr_pos',
          refId: rejectTarget.id,
        });
      }
      setRejectTarget(null);
      setRejectReason('');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `qrCreditPayments/${rejectTarget.id}`);
      setActionError('تعذر حفظ الرفض حالياً.');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmRefundCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundTarget || !canManagePayouts) return;
    const reason = refundReason.trim();
    if (reason.length < 3) {
      setActionError('يرجى توضيح سبب الإلغاء / المرتجع قبل إعادة الحد الائتماني للعميل.');
      return;
    }
    setBusyId(refundTarget.id);
    setActionError(null);
    try {
      await updateDoc(doc(db, 'qrCreditPayments', refundTarget.id), {
        status: 'cancelled' as QrCreditPaymentStatus,
        reviewedByUid: userUid,
        reviewedByName: (userDisplayName || 'مشرف المتجر').slice(0, 120),
        supervisorReviewNote: `إلغاء ومرتجع: ${reason}`.slice(0, 400),
        reviewedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (refundTarget.customerId) {
        void sendSanadNotification({
          recipientUid: refundTarget.customerId,
          senderUid: userUid,
          category: 'system',
          title: `تم إلغاء عملية QR واسترداد ${formatEGP(refundTarget.amount)} لحدك الائتماني`,
          body: `تم إلغاء عملية الشراء بالكود ${refundTarget.voucherCode} لدى «${refundTarget.merchantShopName || 'المحل'}» (${reason.slice(0, 180)}) وعاد المبلغ لحدك الائتماني المتاح فوراً.`,
          targetPage: 'qr_credit_pay',
          refId: refundTarget.id,
        });
      }
      if (refundTarget.redeemedByUid) {
        void sendSanadNotification({
          recipientUid: refundTarget.redeemedByUid,
          senderUid: userUid,
          category: 'system',
          title: `تم إلغاء عملية QR #${refundTarget.invoiceNumber || refundTarget.voucherCode}`,
          body: `تم إلغاء المعاملة بمبلغ ${formatEGP(refundTarget.amount)} وإرجاع الحد الائتماني للعميل. السبب: ${reason.slice(0, 200)}`,
          targetPage: 'merchant',
          targetTab: 'qr_pos',
          refId: refundTarget.id,
        });
      }
      setRefundTarget(null);
      setRefundReason('');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `qrCreditPayments/${refundTarget.id}`);
      setActionError('تعذر إلغاء العملية واسترداد الرصيد حالياً.');
    } finally {
      setBusyId(null);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'كود العملية',
      'التاريخ',
      'الحالة',
      'العميل',
      'جهة العمل',
      'المحل المتعاقد',
      'رقم الفاتورة',
      'طريقة السداد',
      'إجمالي الفاتورة (ج.م)',
      'نسبة العمولة %',
      'عمولة سند (ج.م)',
      'صافي مستحقات التاجر (ج.م)',
      'وسيلة التحويل',
      'حساب التاجر',
      'المرجع البنكي / المحفظة',
      'تم الصرف بواسطة',
      'ملاحظات المشرف',
    ];
    const rows = filteredItems.map((it) => {
      const bd = getEffectiveBreakdown(it);
      const statusLabel = QR_CREDIT_STATUS_META[it.status]?.labelAr || it.status;
      const channelKey = it.payoutChannel || it.merchantPayoutChannel;
      const channelLabel = channelKey ? QR_PAYOUT_CHANNEL_LABELS[channelKey] : '';
      return [
        it.voucherCode,
        formatQrTimestampAr(it.redeemedAt || it.createdAt),
        statusLabel,
        it.customerName,
        it.companyName,
        it.merchantShopName || '',
        it.invoiceNumber || '',
        it.paymentMethod === 'installment3' ? 'تقسيط 3 شهور' : 'دفعة عند المرتب',
        bd.grossAmount,
        bd.commissionPercent,
        bd.commissionAmountEgp,
        bd.merchantNetPayoutEgp,
        channelLabel,
        it.merchantPayoutAccount || '',
        it.payoutReference || '',
        it.paidOutByName || '',
        it.supervisorReviewNote || '',
      ];
    });
    const suffix = selectedMonth === 'all' ? 'all' : selectedMonth;
    downloadArabicCsv(`sanad-qr-settlements-${suffix}.csv`, headers, rows);
  };

  const openPayoutModal = (item: QrCreditPayment) => {
    const bd = getEffectiveBreakdown(item);
    setPayoutTarget(item);
    setPayoutChannel(item.merchantPayoutChannel || 'vodafone_cash');
    setPayoutCommissionPct(String(bd.commissionPercent));
    setSaveAsMerchantDefaultPct(false);
    setPayoutReference('');
    setPayoutReceiptUrl('');
    setPayoutNote('');
    setActionError(null);
  };

  const handleReceiptPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingReceipt(true);
    setActionError(null);
    try {
      const { dataUrl } = await compressImageFileToDataUrl(file, 190000, 'qr_payout_receipts');
      setPayoutReceiptUrl(dataUrl);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'تعذر رفع صورة إيصال التحويل.');
    } finally {
      setUploadingReceipt(false);
    }
  };

  const handleConfirmPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payoutTarget || !canManagePayouts) return;
    const cleanRef = payoutReference.trim();
    if (cleanRef.length < 2) {
      setActionError('يرجى إدخال رقم العملية المرجعي للتحويل.');
      return;
    }
    const parsedPct = Number(payoutCommissionPct);
    const bd = computeQrCommissionBreakdown(
      payoutTarget.amount,
      Number.isFinite(parsedPct) ? parsedPct : 0
    );
    setBusyId(payoutTarget.id);
    setActionError(null);
    try {
      await updateDoc(doc(db, 'qrCreditPayments', payoutTarget.id), {
        status: 'paid_out' as QrCreditPaymentStatus,
        payoutChannel,
        payoutReference: cleanRef.slice(0, 100),
        payoutReceiptUrl,
        payoutNote: payoutNote.trim().slice(0, 400),
        commissionPercent: bd.commissionPercent,
        commissionAmountEgp: bd.commissionAmountEgp,
        merchantNetPayoutEgp: bd.merchantNetPayoutEgp,
        paidOutByUid: userUid,
        paidOutByName: (userDisplayName || 'مشرف المتجر').slice(0, 120),
        paidOutAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (saveAsMerchantDefaultPct && payoutTarget.merchantId) {
        void updateDoc(doc(db, 'merchants', payoutTarget.merchantId), {
          qrCommissionPercent: bd.commissionPercent,
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);
      }
      if (payoutTarget.redeemedByUid) {
        void sendSanadNotification({
          recipientUid: payoutTarget.redeemedByUid,
          senderUid: userUid,
          category: 'system',
          title: `تم تحويل ${formatEGP(bd.merchantNetPayoutEgp)} لحسابك ✓`,
          body: `تم صرف مستحقات فاتورة QR #${payoutTarget.invoiceNumber || payoutTarget.voucherCode} عبر ${QR_PAYOUT_CHANNEL_LABELS[payoutChannel]} برقم مرجعي ${cleanRef}.`,
          targetPage: 'merchant',
          targetTab: 'qr_pos',
          refId: payoutTarget.id,
        });
      }
      setPayoutTarget(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `qrCreditPayments/${payoutTarget.id}`);
      setActionError('تعذر تسجيل صرف المستحقات حالياً.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyAccount = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="space-y-5" dir="rtl">
      {/* Header */}
      <div className="rounded-2xl bg-gradient-to-l from-[#13202C] to-[#1E3A5F] text-white p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-amber-400/20 text-amber-300 flex items-center justify-center">
            <QrCode className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-black">مراجعة فواتير QR وتسويات المحلات المتعاقدة</h2>
            <p className="text-xs text-slate-300">
              مطابقة الفواتير المرفوعة من المحلات مع المبالغ المخصومة من أرصدة العملاء واعتماد التحويل (فودافون كاش / إنستاباي / بنكي)
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={filteredItems.length === 0}
          onClick={handleExportCsv}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 disabled:opacity-40 text-white text-xs font-bold border border-white/20 transition"
        >
          <Download className="w-4 h-4" />
          <span>تصدير كشف التسويات (Excel / CSV)</span>
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="rounded-2xl bg-indigo-50 border border-indigo-200 p-4">
          <div className="text-xs font-bold text-indigo-700">بانتظار مراجعة الفاتورة</div>
          <div className="text-xl font-black text-indigo-950 mt-1">
            {summary.pendingReviewCount} فاتورة
          </div>
          <div className="text-xs text-indigo-700 mt-0.5">صافي: {formatEGP(summary.pendingReviewAmount)}</div>
        </div>
        <div className="rounded-2xl bg-teal-50 border border-teal-200 p-4">
          <div className="text-xs font-bold text-teal-700">معتمدة وجاهزة للتحويل</div>
          <div className="text-xl font-black text-teal-950 mt-1">
            {formatEGP(summary.approvedAwaitingPayoutAmount)}
          </div>
          <div className="text-xs text-teal-700 mt-0.5">{summary.approvedCount} عملية</div>
        </div>
        <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4">
          <div className="text-xs font-bold text-emerald-700">صافي ما تم تحويله للتجار</div>
          <div className="text-xl font-black text-emerald-950 mt-1">
            {formatEGP(summary.paidOutNetAmount)}
          </div>
        </div>
        <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4">
          <div className="text-xs font-bold text-amber-800">صافي عمولة سند (QR)</div>
          <div className="text-xl font-black text-amber-950 mt-1">
            {formatEGP(summary.totalCommissionProfit)}
          </div>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200 p-4 col-span-2 lg:col-span-1">
          <div className="text-xs font-bold text-slate-500">إجمالي حجم عمليات QR</div>
          <div className="text-xl font-black text-slate-900 mt-1">
            {formatEGP(summary.totalRedeemedAmount)}
          </div>
        </div>
      </div>

      {/* Filter Tabs + Search */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'invoice_submitted', label: `بانتظار المراجعة (${summary.pendingReviewCount})` },
              { id: 'approved', label: `معتمدة للصرف (${summary.approvedCount})` },
              { id: 'paid_out', label: 'تم التحويل' },
              { id: 'redeemed', label: 'بانتظار رفع الفاتورة' },
              { id: 'issues', label: 'مرفوضة / ملغاة' },
              { id: 'all', label: `الكل (${items.length})` },
            ] as { id: FilterTab; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterTab(tab.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition ${
                filterTab === tab.id
                  ? 'bg-[#13202C] text-white border-[#13202C]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            aria-label="تصفية حسب الشهر"
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
          >
            <option value="all">كل الشهور</option>
            {monthOptions.map((mk) => (
              <option key={mk} value={mk}>
                {mk}
              </option>
            ))}
          </select>
          <select
            value={selectedShop}
            onChange={(e) => setSelectedShop(e.target.value)}
            aria-label="تصفية حسب المحل"
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 max-w-[180px]"
          >
            <option value="all">كل المحلات</option>
            {shopOptions.map((shop) => (
              <option key={shop} value={shop}>
                {shop}
              </option>
            ))}
          </select>
          <div className="relative min-w-[220px] flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث بالعميل، المحل، رقم الفاتورة، الكود..."
              className="w-full rounded-xl border border-slate-200 bg-white pr-9 pl-3 py-2 text-xs focus:outline-none focus:border-[#D81B60]"
            />
          </div>
        </div>
      </div>

      {actionError && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs text-rose-800 font-bold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {/* List */}
      {loading ? (
        <div className="py-12 flex justify-center">
          <Loader2 className="w-7 h-7 animate-spin text-slate-400" />
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center text-sm text-slate-500">
          لا توجد عمليات مطابقة في هذا التصنيف حالياً.
        </div>
      ) : (
        <div className="space-y-4">
          {filteredItems.map((item) => {
            const meta = QR_CREDIT_STATUS_META[item.status] || QR_CREDIT_STATUS_META.pending;
            const isBusy = busyId === item.id;
            const bd = getEffectiveBreakdown(item);

            return (
              <div
                key={item.id}
                className="rounded-2xl bg-white border border-slate-200 p-5 shadow-sm space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xl font-black text-slate-900">{formatEGP(item.amount)}</span>
                      {bd.commissionPercent > 0 && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">
                          عمولة سند {bd.commissionPercent}% ({formatEGP(bd.commissionAmountEgp)}) · صافي للتاجر{' '}
                          <strong className="text-emerald-800">{formatEGP(bd.merchantNetPayoutEgp)}</strong>
                        </span>
                      )}
                      <span
                        className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${meta.bgClass} ${meta.textClass}`}
                      >
                        {meta.labelAr}
                      </span>
                      <span className="font-mono text-xs text-slate-500 bg-slate-100 px-2 py-0.5 rounded-lg" dir="ltr">
                        {item.voucherCode}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">
                      تاريخ العملية: {formatQrTimestampAr(item.redeemedAt || item.createdAt)}
                      {item.invoiceNumber ? ` · فاتورة رقم #${item.invoiceNumber}` : ''}
                    </div>
                  </div>

                  <div className="text-xs font-bold text-slate-700 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl">
                    {item.paymentMethod === 'installment3'
                      ? `تقسيط 3 شهور (${formatEGP(item.monthlyInstallment)}/شهر)`
                      : 'خصم دفعة عند المرتب'}
                  </div>
                </div>

                {/* Parties & Payout Info */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1">
                    <div className="text-slate-500 font-semibold">بيانات العميل المخصوم منه</div>
                    <div className="font-bold text-slate-900">{item.customerName}</div>
                    <div className="text-slate-600">{item.companyName}</div>
                    <div className="text-slate-500 font-mono" dir="ltr">{item.customerPhone}</div>
                  </div>

                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1">
                    <div className="text-slate-500 font-semibold flex items-center gap-1">
                      <Store className="w-3.5 h-3.5" />
                      <span>المحل المتعاقد</span>
                    </div>
                    <div className="font-bold text-slate-900">{item.merchantShopName || '—'}</div>
                    <div className="text-slate-600">{item.merchantOwnerName || '—'}</div>
                    <div className="text-slate-500 font-mono" dir="ltr">{item.merchantPhone || '—'}</div>
                  </div>

                  <div className="rounded-xl bg-amber-50/70 border border-amber-200 p-3 space-y-1">
                    <div className="text-amber-800 font-semibold flex items-center gap-1">
                      <Wallet className="w-3.5 h-3.5" />
                      <span>حساب التحويل المطلوب للتاجر</span>
                    </div>
                    {item.merchantPayoutAccount ? (
                      <>
                        <div className="font-bold text-slate-900">
                          {item.merchantPayoutChannel
                            ? QR_PAYOUT_CHANNEL_LABELS[item.merchantPayoutChannel]
                            : '—'}
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-black text-slate-900 text-sm" dir="ltr">
                            {item.merchantPayoutAccount}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyAccount(item.id, item.merchantPayoutAccount)}
                            className="p-1 rounded-lg bg-white border border-amber-300 text-amber-800 hover:bg-amber-100"
                            title="نسخ الرقم"
                          >
                            {copiedId === item.id ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                        {item.merchantPayoutAccountName && (
                          <div className="text-slate-600">{item.merchantPayoutAccountName}</div>
                        )}
                      </>
                    ) : (
                      <div className="text-slate-500">لم يرفع التاجر بيانات التحويل والفاتورة بعد</div>
                    )}
                  </div>
                </div>

                {/* Documents & Action Buttons */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {item.invoiceImageUrl && (
                      <button
                        type="button"
                        onClick={() => setPreviewImg(item.invoiceImageUrl)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-800 hover:bg-indigo-100 text-xs font-bold transition"
                      >
                        <FileCheck2 className="w-4 h-4" />
                        <span>فحص صورة الفاتورة</span>
                      </button>
                    )}
                    {item.payoutReceiptUrl && (
                      <button
                        type="button"
                        onClick={() => setPreviewImg(item.payoutReceiptUrl)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 hover:bg-emerald-100 text-xs font-bold transition"
                      >
                        <Banknote className="w-4 h-4" />
                        <span>إيصال التحويل للتاجر</span>
                      </button>
                    )}
                  </div>

                  {canManagePayouts && (
                    <div className="flex flex-wrap items-center gap-2">
                      {(item.status === 'invoice_submitted' || item.status === 'invoice_rejected') && (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleApproveInvoice(item)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white text-xs font-black transition"
                          >
                            {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                            <span>اعتماد الفاتورة</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setRejectTarget(item);
                              setRejectReason('');
                            }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100 text-xs font-bold transition"
                          >
                            <XCircle className="w-4 h-4" />
                            <span>رفض الفاتورة</span>
                          </button>
                        </>
                      )}

                      {(item.status === 'approved' || item.status === 'invoice_submitted') && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => openPayoutModal(item)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-black transition"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>تسجيل التحويل وصرف {formatEGP(bd.merchantNetPayoutEgp)}</span>
                        </button>
                      )}

                      {item.status !== 'paid_out' && item.status !== 'cancelled' && item.status !== 'pending' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setRefundTarget(item);
                            setRefundReason('');
                            setActionError(null);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-slate-700 hover:text-rose-700 text-xs font-bold transition"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>إلغاء ومرتجع</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {item.status === 'paid_out' && (
                  <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-xs text-emerald-900 flex flex-wrap justify-between gap-2">
                    <span>
                      ✓ تم التحويل عبر{' '}
                      <strong>
                        {item.payoutChannel ? QR_PAYOUT_CHANNEL_LABELS[item.payoutChannel] : '—'}
                      </strong>{' '}
                      • مرجع: <strong dir="ltr">{item.payoutReference}</strong> • بواسطة:{' '}
                      <strong>{item.paidOutByName}</strong>
                    </span>
                    <span>{formatQrTimestampAr(item.paidOutAt)}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Reject Invoice Modal */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmReject}
            className="w-full max-w-md rounded-3xl bg-white p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-rose-900">رفض الفاتورة وطلب إعادة الرفع</h3>
              <button type="button" onClick={() => setRejectTarget(null)} className="p-1.5 rounded-lg bg-slate-100">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              المحل: <strong>{rejectTarget.merchantShopName}</strong> • المبلغ:{' '}
              <strong>{formatEGP(rejectTarget.amount)}</strong>
            </p>
            <textarea
              required
              rows={3}
              maxLength={400}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="اكتب سبب الرفض بوضوح (مثال: صورة الفاتورة غير واضحة أو الإجمالي لا يطابق المبلغ المخصوم)..."
              className="w-full rounded-xl border border-slate-200 p-3 text-sm focus:outline-none focus:border-rose-500"
            />
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={busyId === rejectTarget.id}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 text-white font-bold text-sm"
              >
                تأكيد الرفض وإبلاغ التاجر
              </button>
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-bold text-sm"
              >
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Refund / Cancel & Restore Customer Credit Modal */}
      {refundTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmRefundCancel}
            className="w-full max-w-md rounded-3xl bg-white p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-rose-900">إلغاء العملية واسترداد الحد الائتماني</h3>
              <button type="button" onClick={() => setRefundTarget(null)} className="p-1.5 rounded-lg bg-slate-100">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 space-y-1">
              <div>
                العميل: <strong>{refundTarget.customerName}</strong> • المحل:{' '}
                <strong>{refundTarget.merchantShopName || '—'}</strong>
              </div>
              <div>
                سيتم إعادة مبلغ <strong>{formatEGP(refundTarget.amount)}</strong> فوراً للحد الائتماني المتاح للعميل، وإلغاء مطالبة الصرف للتاجر مع إشعار الطرفين.
              </div>
            </div>
            <textarea
              required
              rows={3}
              maxLength={350}
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              placeholder="اكتب سبب الإلغاء أو المرتجع بوضوح (مثال: استرجاع المشتريات بالمحل باتفاق العميل والتاجر / خصم مكرر بالخطأ)..."
              className="w-full rounded-xl border border-slate-200 p-3 text-sm focus:outline-none focus:border-rose-500"
            />
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={busyId === refundTarget.id}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-bold text-sm"
              >
                تأكيد الإلغاء واسترداد الرصيد
              </button>
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-bold text-sm"
              >
                تراجع
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Record Payout Transfer Modal */}
      {payoutTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleConfirmPayout}
            className="w-full max-w-md rounded-3xl bg-white p-6 space-y-4 shadow-2xl my-6"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-black text-emerald-900">تأكيد تحويل مستحقات التاجر</h3>
                <p className="text-xs text-slate-500">
                  {payoutTarget.merchantShopName} • المبلغ:{' '}
                  <strong className="text-emerald-700">{formatEGP(payoutTarget.amount)}</strong>
                </p>
              </div>
              <button type="button" onClick={() => setPayoutTarget(null)} className="p-1.5 rounded-lg bg-slate-100">
                <X className="w-4 h-4" />
              </button>
            </div>

            {(() => {
              const modalBd = computeQrCommissionBreakdown(
                payoutTarget.amount,
                Number(payoutCommissionPct)
              );
              return (
                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-slate-700">
                      نسبة عمولة سند للمحل (%)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      step={0.5}
                      value={payoutCommissionPct}
                      onChange={(e) => setPayoutCommissionPct(e.target.value)}
                      className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-mono font-bold text-center"
                      dir="ltr"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center text-[11px] pt-1 border-t border-slate-200">
                    <div>
                      <div className="text-slate-500">إجمالي الفاتورة</div>
                      <div className="font-bold text-slate-900 mt-0.5">{formatEGP(modalBd.grossAmount)}</div>
                    </div>
                    <div>
                      <div className="text-amber-700">عمولة سند</div>
                      <div className="font-bold text-amber-800 mt-0.5">
                        - {formatEGP(modalBd.commissionAmountEgp)}
                      </div>
                    </div>
                    <div className="rounded-lg bg-emerald-100/80 py-1">
                      <div className="text-emerald-800 font-bold">صافي التحويل</div>
                      <div className="font-black text-emerald-900 mt-0.5">
                        {formatEGP(modalBd.merchantNetPayoutEgp)}
                      </div>
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={saveAsMerchantDefaultPct}
                      onChange={(e) => setSaveAsMerchantDefaultPct(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    <span>حفظ هذه النسبة كعمولة افتراضية دائمة لهذا المحل</span>
                  </label>
                </div>
              );
            })()}

            {payoutTarget.merchantPayoutAccount && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs">
                <div className="text-amber-800 font-bold">حساب التاجر المطلوب التحويل إليه:</div>
                <div className="font-mono font-black text-slate-900 text-sm mt-1" dir="ltr">
                  {payoutTarget.merchantPayoutAccount}
                </div>
                <div className="text-slate-600">
                  {payoutTarget.merchantPayoutChannel
                    ? QR_PAYOUT_CHANNEL_LABELS[payoutTarget.merchantPayoutChannel]
                    : ''}{' '}
                  {payoutTarget.merchantPayoutAccountName ? `— ${payoutTarget.merchantPayoutAccountName}` : ''}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">وسيلة التحويل المنفذة *</label>
              <select
                value={payoutChannel}
                onChange={(e) => setPayoutChannel(e.target.value as QrPayoutChannel)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm"
              >
                {PAYOUT_CHANNELS.map((ch) => (
                  <option key={ch} value={ch}>
                    {QR_PAYOUT_CHANNEL_LABELS[ch]}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">رقم العملية المرجعي للتحويل *</label>
              <input
                type="text"
                required
                maxLength={100}
                value={payoutReference}
                onChange={(e) => setPayoutReference(e.target.value)}
                placeholder="مثال: رقم مرجع فودافون كاش أو إنستاباي"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-mono"
                dir="ltr"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">
                صورة إيصال التحويل (اختياري ومُوصى به)
              </label>
              <label className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 hover:border-emerald-500 bg-slate-50 p-3 cursor-pointer">
                {uploadingReceipt ? (
                  <Loader2 className="w-5 h-5 animate-spin text-emerald-600" />
                ) : payoutReceiptUrl ? (
                  <img src={payoutReceiptUrl} alt="إيصال التحويل" className="max-h-36 rounded-xl object-contain" />
                ) : (
                  <>
                    <Upload className="w-5 h-5 text-slate-400" />
                    <span className="text-xs font-bold text-slate-600">ارفع لقطة شاشة إيصال التحويل</span>
                  </>
                )}
                <input type="file" accept="image/*" onChange={handleReceiptPhotoUpload} className="hidden" />
              </label>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">ملاحظة للتاجر (اختياري)</label>
              <input
                type="text"
                maxLength={400}
                value={payoutNote}
                onChange={(e) => setPayoutNote(e.target.value)}
                placeholder="تم التحويل بنجاح"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="submit"
                disabled={busyId === payoutTarget.id || uploadingReceipt}
                className="flex-1 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-black text-sm flex items-center justify-center gap-2"
              >
                {busyId === payoutTarget.id ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                <span>تأكيد صرف المستحقات</span>
              </button>
              <button
                type="button"
                onClick={() => setPayoutTarget(null)}
                className="px-4 py-3 rounded-xl bg-slate-100 text-slate-700 font-bold text-sm"
              >
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Full-Screen Invoice / Receipt Viewer */}
      {previewImg && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setPreviewImg(null)}
        >
          <div className="relative max-w-2xl w-full" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setPreviewImg(null)}
              className="absolute -top-10 left-0 px-3 py-1.5 rounded-xl bg-white text-slate-900 font-bold text-xs"
            >
              إغلاق ✕
            </button>
            <img
              src={previewImg}
              alt="معاينة الفاتورة"
              className="w-full max-h-[82vh] object-contain rounded-2xl bg-white"
            />
          </div>
        </div>
      )}
    </div>
  );
}
