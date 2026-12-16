import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertCircle,
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  Download,
  FileCheck2,
  Image as ImageIcon,
  Loader2,
  QrCode,
  Receipt,
  RefreshCw,
  Send,
  ShieldCheck,
  Upload,
  Volume2,
  VolumeX,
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
  QrPayoutChannel,
} from '../types';
import { formatEGP } from '../utils/pricing';
import { compressImageFileToDataUrl } from '../utils/imageUpload';
import { downloadArabicCsv } from '../utils/exportUtils';
import {
  computeQrCommissionBreakdown,
  formatCountdownMmSs,
  formatQrTimestampAr,
  getQrMonthKey,
  getQrTimestampMs,
  parseQrVoucherInput,
  playPosBeep,
} from '../utils/qrCreditHelpers';
import { sendSanadNotification } from '../utils/sanadNotifications';

interface MerchantQrPosPanelProps {
  userUid: string;
  userEmail: string;
  merchant: Merchant;
}

const PAYOUT_CHANNELS: QrPayoutChannel[] = [
  'vodafone_cash',
  'instapay',
  'orange_cash',
  'etisalat_cash',
  'we_pay',
  'bank_transfer',
];

export function MerchantQrPosPanel({
  userUid,
  userEmail,
  merchant,
}: MerchantQrPosPanelProps) {
  const [scannerOpen, setScannerOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [scannedVoucher, setScannedVoucher] = useState<QrCreditPayment | null>(null);
  const [duplicateConfirmed, setDuplicateConfirmed] = useState(false);
  const [redeeming, setRedeeming] = useState(false);
  const [redeemSuccess, setRedeemSuccess] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('sanad_pos_sound_enabled') !== '0';
    } catch {
      return true;
    }
  });

  const triggerPosBeep = useCallback(
    (kind: 'scan' | 'success' | 'error') => {
      if (soundEnabled) playPosBeep(kind);
    },
    [soundEnabled]
  );

  const toggleSoundEnabled = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('sanad_pos_sound_enabled', next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      if (next) playPosBeep('scan');
      return next;
    });
  };

  const [merchantTransactions, setMerchantTransactions] = useState<QrCreditPayment[]>([]);
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [loadingList, setLoadingList] = useState(true);

  // Invoice submission modal state
  const [invoiceTarget, setInvoiceTarget] = useState<QrCreditPayment | null>(null);
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invoiceImageUrl, setInvoiceImageUrl] = useState('');
  const [uploadingInvoiceImg, setUploadingInvoiceImg] = useState(false);
  const [payoutChannel, setPayoutChannel] = useState<QrPayoutChannel>('vodafone_cash');
  const [payoutAccount, setPayoutAccount] = useState(merchant.phone || '');
  const [payoutAccountName, setPayoutAccountName] = useState(merchant.ownerName || merchant.shopName || '');
  const [merchantNote, setMerchantNote] = useState('');
  const [submittingInvoice, setSubmittingInvoice] = useState(false);
  const [invoiceError, setInvoiceError] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const decodingBusyRef = useRef(false);

  // Subscribe to this merchant's redeemed QR credit transactions
  useEffect(() => {
    if (!merchant.id) return;
    setLoadingList(true);
    const q = query(
      collection(db, 'qrCreditPayments'),
      where('merchantId', '==', merchant.id),
      limit(60)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<QrCreditPayment, 'id'>) }))
          .sort((a, b) => {
            const aSec = (a.redeemedAt as { seconds?: number } | undefined)?.seconds || 0;
            const bSec = (b.redeemedAt as { seconds?: number } | undefined)?.seconds || 0;
            return bSec - aSec;
          });
        setMerchantTransactions(list);
        setLoadingList(false);
      },
      (err) => {
        setLoadingList(false);
        handleFirestoreError(err, OperationType.LIST, 'qrCreditPayments');
      }
    );
    return () => unsub();
  }, [merchant.id]);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setScannerOpen(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const lookupVoucherFromRaw = useCallback(
    async (rawText: string) => {
      setLookupError(null);
      setRedeemSuccess(null);
      const parsed = parseQrVoucherInput(rawText);
      if (!parsed) {
        triggerPosBeep('error');
        setLookupError('صيغة كود QR غير صالحة. يرجى مسح كود عميل سند أو كتابة الكود المكون من 8 حروف/أرقام.');
        return;
      }

      setLookupLoading(true);
      try {
        const snap = await getDoc(doc(db, 'qrCreditPayments', parsed.voucherId));
        if (!snap.exists()) {
          triggerPosBeep('error');
          setLookupError(`لم يتم العثور على عملية بالكود ${parsed.normalizedCode}. تأكد من الكود وحاول مجدداً.`);
          return;
        }
        const data = { id: snap.id, ...(snap.data() as Omit<QrCreditPayment, 'id'>) };
        if (data.status !== 'pending') {
          triggerPosBeep('error');
          setLookupError(
            data.status === 'cancelled'
              ? 'هذا الكود تم إلغاؤه من العميل ولا يمكن خصمه.'
              : 'تم استخدام هذا الكود وخصمه مسبقاً — لا يمكن خصمه مرتين.'
          );
          return;
        }
        if (Date.now() > data.expiresAtMs) {
          triggerPosBeep('error');
          setLookupError('انتهت صلاحية هذا الكود (3 دقائق). اطلب من العميل إصدار كود جديد.');
          return;
        }
        if (data.targetMerchantId && data.targetMerchantId !== merchant.id) {
          triggerPosBeep('error');
          setLookupError(
            `هذا الكود مخصص حصرياً لمحل «${data.targetShopName}» وليس لمحلك.`
          );
          return;
        }
        triggerPosBeep('scan');
        setScannedVoucher(data);
        setDuplicateConfirmed(false);
        setManualCode('');
        stopCamera();
      } catch (err) {
        triggerPosBeep('error');
        handleFirestoreError(err, OperationType.GET, `qrCreditPayments/${parsed.voucherId}`);
        setLookupError('تعذر التحقق من الكود. تأكد أن حساب التاجر الخاص بك معتمد ومفعّل.');
      } finally {
        setLookupLoading(false);
      }
    },
    [merchant.id, stopCamera, triggerPosBeep]
  );

  const startCameraScanner = async () => {
    setCameraError(null);
    setLookupError(null);
    setScannedVoucher(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('الكاميرا غير مدعومة في هذا المتصفح. يمكنك استخدام خيار «رفع صورة الكود» أو إدخال الكود يدوياً.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setScannerOpen(true);

      window.setTimeout(() => {
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        video.setAttribute('playsinline', 'true');
        void video.play().catch(() => {});

        const scanLoop = () => {
          if (!streamRef.current) return;
          const v = videoRef.current;
          const canvas = canvasRef.current;
          if (v && canvas && v.readyState >= 2 && v.videoWidth > 0 && !decodingBusyRef.current) {
            decodingBusyRef.current = true;
            try {
              const targetW = Math.min(640, v.videoWidth);
              const scale = targetW / v.videoWidth;
              const targetH = Math.max(1, Math.round(v.videoHeight * scale));
              canvas.width = targetW;
              canvas.height = targetH;
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(v, 0, 0, targetW, targetH);
                const imgData = ctx.getImageData(0, 0, targetW, targetH);
                const decoded = jsQR(imgData.data, imgData.width, imgData.height, {
                  inversionAttempts: 'dontInvert',
                });
                if (decoded && decoded.data) {
                  decodingBusyRef.current = false;
                  void lookupVoucherFromRaw(decoded.data);
                  return;
                }
              }
            } finally {
              decodingBusyRef.current = false;
            }
          }
          rafRef.current = window.requestAnimationFrame(scanLoop);
        };

        rafRef.current = window.requestAnimationFrame(scanLoop);
      }, 120);
    } catch {
      setCameraError('تعذر فتح الكاميرا (يرجى السماح بصلاحية الكاميرا للمتصفح) أو استخدم الإدخال اليدوي / رفع صورة الكود.');
      stopCamera();
    }
  };

  const handleDecodeQrImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLookupError(null);
    setLookupLoading(true);
    try {
      const url = URL.createObjectURL(file);
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('load failed'));
        img.src = url;
      });
      URL.revokeObjectURL(url);

      const canvas = document.createElement('canvas');
      const maxDim = 900;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no canvas');
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const decoded = jsQR(imgData.data, imgData.width, imgData.height);
      if (!decoded?.data) {
        setLookupError('لم يتم العثور على كود QR واضح في الصورة. جرّب التقاط صورة أوضح أو إدخال الكود يدوياً.');
        return;
      }
      await lookupVoucherFromRaw(decoded.data);
    } catch {
      setLookupError('تعذر قراءة الصورة. يرجى المحاولة بصورة أخرى أو إدخال الكود يدوياً.');
    } finally {
      setLookupLoading(false);
    }
  };

  const payoutPrefsStorageKey = `sanad_qr_payout_prefs_${merchant.id}`;

  const getSavedMerchantPayoutDefaults = () => {
    try {
      const raw = window.localStorage.getItem(payoutPrefsStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          channel?: QrPayoutChannel;
          account?: string;
          accountName?: string;
        };
        if (parsed.account && parsed.account.trim().length >= 4) {
          return {
            channel: (parsed.channel && PAYOUT_CHANNELS.includes(parsed.channel)
              ? parsed.channel
              : 'vodafone_cash') as QrPayoutChannel,
            account: parsed.account.trim(),
            accountName: (parsed.accountName || '').trim(),
          };
        }
      }
    } catch {
      // Ignore storage errors
    }
    const lastWithAccount = merchantTransactions.find(
      (t) => t.merchantPayoutAccount && t.merchantPayoutAccount.trim().length >= 4
    );
    if (lastWithAccount) {
      return {
        channel: (lastWithAccount.merchantPayoutChannel || 'vodafone_cash') as QrPayoutChannel,
        account: lastWithAccount.merchantPayoutAccount,
        accountName:
          lastWithAccount.merchantPayoutAccountName || merchant.ownerName || merchant.shopName || '',
      };
    }
    return {
      channel: 'vodafone_cash' as QrPayoutChannel,
      account: merchant.phone || '',
      accountName: merchant.ownerName || merchant.shopName || '',
    };
  };

  const openInvoiceFormFor = (tx: QrCreditPayment) => {
    const saved = getSavedMerchantPayoutDefaults();
    setInvoiceTarget(tx);
    setInvoiceNumber(tx.invoiceNumber || '');
    setInvoiceImageUrl(tx.invoiceImageUrl || '');
    setPayoutChannel(tx.merchantPayoutChannel || saved.channel);
    setPayoutAccount(tx.merchantPayoutAccount || saved.account);
    setPayoutAccountName(tx.merchantPayoutAccountName || saved.accountName);
    setMerchantNote(tx.merchantNote || '');
    setInvoiceError(null);
  };

  const handleConfirmRedeem = async () => {
    if (!scannedVoucher) return;
    setRedeeming(true);
    setLookupError(null);

    const voucherRef = doc(db, 'qrCreditPayments', scannedVoucher.id);
    try {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(voucherRef);
        if (!snap.exists()) {
          throw new Error('NOT_FOUND');
        }
        const current = snap.data() as Omit<QrCreditPayment, 'id'>;
        if (current.status !== 'pending') {
          throw new Error('ALREADY_USED');
        }
        if (Date.now() > current.expiresAtMs) {
          throw new Error('EXPIRED');
        }
        if (current.targetMerchantId && current.targetMerchantId !== merchant.id) {
          throw new Error('WRONG_MERCHANT');
        }
        const breakdown = computeQrCommissionBreakdown(current.amount, merchant.qrCommissionPercent);
        tx.update(voucherRef, {
          status: 'redeemed',
          merchantId: merchant.id,
          merchantShopName: merchant.shopName.slice(0, 140),
          merchantOwnerName: (merchant.ownerName || merchant.shopName).slice(0, 120),
          merchantPhone: (merchant.phone || '').slice(0, 25),
          merchantEmail: (merchant.email || userEmail || '').slice(0, 160),
          commissionPercent: breakdown.commissionPercent,
          commissionAmountEgp: breakdown.commissionAmountEgp,
          merchantNetPayoutEgp: breakdown.merchantNetPayoutEgp,
          redeemedByUid: userUid,
          redeemedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });

      const redeemedBreakdown = computeQrCommissionBreakdown(
        scannedVoucher.amount,
        merchant.qrCommissionPercent
      );
      const redeemedCopy: QrCreditPayment = {
        ...scannedVoucher,
        status: 'redeemed',
        merchantId: merchant.id,
        merchantShopName: merchant.shopName,
        commissionPercent: redeemedBreakdown.commissionPercent,
        commissionAmountEgp: redeemedBreakdown.commissionAmountEgp,
        merchantNetPayoutEgp: redeemedBreakdown.merchantNetPayoutEgp,
      };
      void sendSanadNotification({
        recipientUid: scannedVoucher.customerId,
        senderUid: userUid,
        category: 'system',
        title: `تم خصم ${formatEGP(scannedVoucher.amount)} عبر كود QR`,
        body: `تم تأكيد عملية الشراء لدى «${merchant.shopName}» بالكود ${scannedVoucher.voucherCode} وخصم المبلغ من حدك الائتماني المتاح.`,
        targetPage: 'qr_credit_pay',
        refId: scannedVoucher.id,
      });
      triggerPosBeep('success');
      setRedeemSuccess(
        `تم خصم ${formatEGP(scannedVoucher.amount)} بنجاح من حساب العميل «${scannedVoucher.customerName}»${
          redeemedBreakdown.commissionPercent > 0
            ? ` (صافي مستحقاتك للتحويل: ${formatEGP(redeemedBreakdown.merchantNetPayoutEgp)} بعد عمولة ${redeemedBreakdown.commissionPercent}%)`
            : ''
        }! ارفع الآن صورة الفاتورة لإرسالها لمشرف المتجر وصرف مستحقاتك.`
      );
      setScannedVoucher(null);
      openInvoiceFormFor(redeemedCopy);
    } catch (err) {
      triggerPosBeep('error');
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'ALREADY_USED') {
        setLookupError('تم خصم هذا الكود مسبقاً! لا يمكن إعادة استخدامه.');
      } else if (msg === 'EXPIRED') {
        setLookupError('انتهت صلاحية الكود قبل التأكيد. اطلب من العميل إصدار كود جديد.');
      } else if (msg === 'WRONG_MERCHANT') {
        setLookupError('هذا الكود مخصص لمحل آخر.');
      } else {
        handleFirestoreError(err, OperationType.UPDATE, `qrCreditPayments/${scannedVoucher.id}`);
        setLookupError('تعذر إتمام الخصم حالياً. يرجى المحاولة مجدداً.');
      }
    } finally {
      setRedeeming(false);
    }
  };

  const handleInvoicePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingInvoiceImg(true);
    setInvoiceError(null);
    try {
      const { dataUrl } = await compressImageFileToDataUrl(file, 190000, 'qr_invoices');
      setInvoiceImageUrl(dataUrl);
    } catch (err) {
      setInvoiceError(
        err instanceof Error ? err.message : 'تعذر معالجة صورة الفاتورة. جرّب صورة أصغر.'
      );
    } finally {
      setUploadingInvoiceImg(false);
    }
  };

  const handleSubmitInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoiceTarget) return;
    setInvoiceError(null);

    const cleanInvNo = invoiceNumber.trim();
    const cleanAccount = payoutAccount.trim();
    if (!cleanInvNo) {
      setInvoiceError('يرجى إدخال رقم الفاتورة.');
      return;
    }
    if (!invoiceImageUrl) {
      setInvoiceError('يرجى تصوير أو رفع صورة الفاتورة بوضوح لمراجعتها من مشرف المتجر.');
      return;
    }
    if (cleanAccount.length < 4) {
      setInvoiceError('يرجى إدخال رقم محفظة فودافون كاش أو حساب إنستاباي أو الحساب البنكي لاستلام التحويل.');
      return;
    }

    setSubmittingInvoice(true);
    try {
      await updateDoc(doc(db, 'qrCreditPayments', invoiceTarget.id), {
        status: 'invoice_submitted',
        invoiceNumber: cleanInvNo.slice(0, 60),
        invoiceImageUrl,
        merchantPayoutChannel: payoutChannel,
        merchantPayoutAccount: cleanAccount.slice(0, 100),
        merchantPayoutAccountName: payoutAccountName.trim().slice(0, 120),
        merchantNote: merchantNote.trim().slice(0, 400),
        invoiceSubmittedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      try {
        window.localStorage.setItem(
          payoutPrefsStorageKey,
          JSON.stringify({
            channel: payoutChannel,
            account: cleanAccount.slice(0, 100),
            accountName: payoutAccountName.trim().slice(0, 120),
          })
        );
      } catch {
        // Ignore storage quota errors
      }
      const invBreakdown = computeQrCommissionBreakdown(
        invoiceTarget.amount,
        invoiceTarget.commissionPercent ?? merchant.qrCommissionPercent
      );
      void sendSanadNotification({
        recipientScope: 'store_ops',
        senderUid: userUid,
        category: 'system',
        title: `فاتورة QR جديدة من «${merchant.shopName}»`,
        body: `رفع التاجر فاتورة رقم #${cleanInvNo} بمبلغ ${formatEGP(invoiceTarget.amount)} (صافي للتحويل ${formatEGP(invBreakdown.merchantNetPayoutEgp)}) — بانتظار مراجعة المشرف واعتماد التحويل.`,
        targetPage: 'supervisor',
        targetTab: 'qr_settlements',
        refId: invoiceTarget.id,
      });
      setInvoiceTarget(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `qrCreditPayments/${invoiceTarget.id}`);
      setInvoiceError('تعذر رفع الفاتورة حالياً. تأكد من الاتصال بالإنترنت والمحاولة مجدداً.');
    } finally {
      setSubmittingInvoice(false);
    }
  };

  // Duplicate-charge guard: detect same customer + same amount redeemed within last 10 minutes
  const recentDuplicateMatch = useMemo(() => {
    if (!scannedVoucher) return null;
    const now = Date.now();
    const TEN_MIN_MS = 10 * 60 * 1000;
    for (const tx of merchantTransactions) {
      if (tx.id === scannedVoucher.id || tx.status === 'cancelled') continue;
      if (tx.customerId !== scannedVoucher.customerId || tx.amount !== scannedVoucher.amount) continue;
      const txMs = getQrTimestampMs(tx.redeemedAt || tx.createdAt);
      if (txMs > 0 && now - txMs <= TEN_MIN_MS) {
        return {
          voucherCode: tx.voucherCode,
          minutesAgo: Math.max(1, Math.round((now - txMs) / 60000)),
        };
      }
    }
    return null;
  }, [scannedVoucher, merchantTransactions]);

  const monthOptions = useMemo(() => {
    const set = new Set<string>();
    merchantTransactions.forEach((tx) => {
      const mk = getQrMonthKey(tx.redeemedAt || tx.createdAt);
      if (mk) set.add(mk);
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [merchantTransactions]);

  const filteredTransactions = useMemo(() => {
    if (selectedMonth === 'all') return merchantTransactions;
    return merchantTransactions.filter(
      (tx) => getQrMonthKey(tx.redeemedAt || tx.createdAt) === selectedMonth
    );
  }, [merchantTransactions, selectedMonth]);

  const handleExportMerchantCsv = () => {
    const headers = [
      'كود العملية',
      'التاريخ',
      'الحالة',
      'اسم العميل',
      'الشركة',
      'رقم الفاتورة',
      'إجمالي المبلغ (ج.م)',
      'نسبة عمولة سند %',
      'عمولة سند (ج.م)',
      'صافي المستحق للمحل (ج.م)',
      'وسيلة التحويل',
      'الرقم المرجعي للتحويل',
    ];
    const rows = filteredTransactions.map((tx) => {
      const bd = computeQrCommissionBreakdown(
        tx.amount,
        tx.commissionPercent ?? merchant.qrCommissionPercent
      );
      const statusLabel = QR_CREDIT_STATUS_META[tx.status]?.labelAr || tx.status;
      const ch = tx.payoutChannel || tx.merchantPayoutChannel;
      return [
        tx.voucherCode,
        formatQrTimestampAr(tx.redeemedAt || tx.createdAt),
        statusLabel,
        tx.customerName,
        tx.companyName,
        tx.invoiceNumber || '',
        bd.grossAmount,
        bd.commissionPercent,
        bd.commissionAmountEgp,
        bd.merchantNetPayoutEgp,
        ch ? QR_PAYOUT_CHANNEL_LABELS[ch] : '',
        tx.payoutReference || '',
      ];
    });
    const suffix = selectedMonth === 'all' ? 'all' : selectedMonth;
    downloadArabicCsv(`merchant-qr-statement-${suffix}.csv`, headers, rows);
  };

  const stats = useMemo(() => {
    let awaitingInvoice = 0;
    let underReview = 0;
    let paidOutTotal = 0;
    let totalVolume = 0;
    for (const tx of merchantTransactions) {
      if (tx.status === 'cancelled') continue;
      const bd = computeQrCommissionBreakdown(
        tx.amount,
        tx.commissionPercent ?? merchant.qrCommissionPercent
      );
      totalVolume += tx.amount;
      if (tx.status === 'redeemed' || tx.status === 'invoice_rejected') awaitingInvoice += 1;
      if (tx.status === 'invoice_submitted' || tx.status === 'approved') {
        underReview += bd.merchantNetPayoutEgp;
      }
      if (tx.status === 'paid_out') paidOutTotal += bd.merchantNetPayoutEgp;
    }
    return { awaitingInvoice, underReview, paidOutTotal, totalVolume };
  }, [merchantTransactions, merchant.qrCommissionPercent]);

  return (
    <div className="space-y-6" dir="rtl">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-white border border-slate-200 p-4">
          <div className="text-xs text-slate-500 font-semibold">إجمالي مبيعات QR</div>
          <div className="text-xl font-black text-slate-900 mt-1">{formatEGP(stats.totalVolume)}</div>
        </div>
        <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4">
          <div className="text-xs text-amber-800 font-semibold">فواتير بانتظار الرفع</div>
          <div className="text-xl font-black text-amber-900 mt-1">{stats.awaitingInvoice}</div>
        </div>
        <div className="rounded-2xl bg-indigo-50 border border-indigo-200 p-4">
          <div className="text-xs text-indigo-800 font-semibold">قيد المراجعة / الصرف</div>
          <div className="text-xl font-black text-indigo-900 mt-1">{formatEGP(stats.underReview)}</div>
        </div>
        <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4">
          <div className="text-xs text-emerald-800 font-semibold">تم تحويلها لحسابك</div>
          <div className="text-xl font-black text-emerald-900 mt-1">{formatEGP(stats.paidOutTotal)}</div>
        </div>
      </div>

      {/* POS QR Scanner Box */}
      <div className="rounded-3xl bg-gradient-to-br from-[#13202C] to-[#1E3346] text-white p-6 shadow-lg space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-amber-400/20 text-amber-300 flex items-center justify-center">
              <QrCode className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-black">كاشير مسح كود QR الائتماني</h2>
              <p className="text-xs text-slate-300">
                امسح كود العميل لخصم مبلغ الفاتورة فوراً من حده الائتماني، ثم ارفع صورة الفاتورة للمشرف للتحويل
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!scannerOpen ? (
              <button
                type="button"
                onClick={startCameraScanner}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#13202C] font-black text-sm transition"
              >
                <Camera className="w-4 h-4" />
                <span>فتح كاميرا المسح</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={stopCamera}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-500 hover:bg-rose-600 text-white font-bold text-sm transition"
              >
                <X className="w-4 h-4" />
                <span>إغلاق الكاميرا</span>
              </button>
            )}

            <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-sm cursor-pointer transition">
              <ImageIcon className="w-4 h-4" />
              <span>مسح من صورة</span>
              <input
                type="file"
                accept="image/*"
                onChange={handleDecodeQrImageFile}
                className="hidden"
              />
            </label>

            <button
              type="button"
              onClick={toggleSoundEnabled}
              title={soundEnabled ? 'كتم صفّارة الكاشير' : 'تفعيل صفّارة الكاشير'}
              aria-label={soundEnabled ? 'كتم صفّارة الكاشير' : 'تفعيل صفّارة الكاشير'}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border text-xs font-bold transition ${
                soundEnabled
                  ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200 hover:bg-emerald-500/30'
                  : 'bg-white/5 border-white/15 text-slate-300 hover:bg-white/10'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              <span>{soundEnabled ? 'الصوت مفعّل' : 'صامت'}</span>
            </button>
          </div>
        </div>

        {/* Live Camera Viewport */}
        {scannerOpen && (
          <div className="relative rounded-2xl overflow-hidden bg-black max-w-md mx-auto border-2 border-amber-400">
            <video ref={videoRef} className="w-full h-72 object-cover" muted playsInline />
            <canvas ref={canvasRef} className="hidden" />
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="w-48 h-48 border-2 border-amber-300 rounded-2xl shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
            </div>
            <div className="absolute bottom-3 inset-x-0 text-center text-xs font-bold text-amber-200 bg-black/60 py-1.5">
              وجّه الكاميرا نحو كود QR على شاشة العميل
            </div>
          </div>
        )}

        {cameraError && (
          <div className="rounded-xl bg-amber-500/20 border border-amber-400/40 px-4 py-3 text-xs text-amber-100 font-semibold">
            {cameraError}
          </div>
        )}

        {/* Manual Code Input Fallback */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void lookupVoucherFromRaw(manualCode);
          }}
          className="flex flex-col sm:flex-row gap-2.5"
        >
          <div className="relative flex-1">
            <QrCode className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="أو أدخل الكود اليدوي من شاشة العميل (مثال: QR-8F4K-2M9X)"
              className="w-full rounded-xl bg-white/10 border border-white/20 text-white placeholder:text-slate-400 pr-10 pl-4 py-3 text-sm font-mono focus:outline-none focus:border-amber-400"
              dir="ltr"
            />
          </div>
          <button
            type="submit"
            disabled={lookupLoading || !manualCode.trim()}
            className="px-5 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-black text-sm transition flex items-center justify-center gap-2 shrink-0"
          >
            {lookupLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <QrCode className="w-4 h-4" />}
            <span>فحص الكود</span>
          </button>
        </form>

        {lookupError && (
          <div className="rounded-xl bg-rose-500/20 border border-rose-400/40 px-4 py-3 text-sm text-rose-100 font-semibold flex items-start gap-2">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-rose-300" />
            <span>{lookupError}</span>
          </div>
        )}

        {redeemSuccess && (
          <div className="rounded-xl bg-emerald-500/20 border border-emerald-400/40 px-4 py-3 text-sm text-emerald-100 font-semibold flex items-start gap-2">
            <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5 text-emerald-300" />
            <span>{redeemSuccess}</span>
          </div>
        )}
      </div>

      {/* Verified Voucher Confirmation Modal/Card */}
      {scannedVoucher && (
        <div className="rounded-3xl bg-white border-2 border-emerald-500 p-6 shadow-xl space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-11 h-11 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-black text-slate-900">تأكيد خصم المبلغ من رصيد العميل</h3>
                <p className="text-xs text-slate-500">راجع بيانات العميل والمبلغ قبل الضغط على تأكيد الخصم</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setScannedVoucher(null)}
              className="p-2 rounded-xl bg-slate-100 text-slate-500 hover:bg-slate-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 sm:col-span-2 flex items-center justify-between">
              <span className="font-bold text-emerald-900">المبلغ المراد خصمه الآن:</span>
              <span className="text-3xl font-black text-emerald-700">
                {formatEGP(scannedVoucher.amount)}
              </span>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <div className="text-xs text-slate-500">اسم العميل</div>
              <div className="font-bold text-slate-900 mt-0.5">{scannedVoucher.customerName}</div>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <div className="text-xs text-slate-500">الشركة / الجهة</div>
              <div className="font-bold text-slate-900 mt-0.5">{scannedVoucher.companyName}</div>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <div className="text-xs text-slate-500">رقم الكود</div>
              <div className="font-mono font-bold text-slate-900 mt-0.5" dir="ltr">
                {scannedVoucher.voucherCode}
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <div className="text-xs text-slate-500">الصلاحية المتبقية</div>
              <div className="font-bold text-amber-700 mt-0.5 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" />
                <span>{formatCountdownMmSs(scannedVoucher.expiresAtMs - Date.now())}</span>
              </div>
            </div>
          </div>

          {recentDuplicateMatch && (
            <div className="rounded-2xl bg-amber-50 border-2 border-amber-400 p-4 space-y-2.5">
              <div className="flex items-start gap-2.5 text-amber-950">
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div className="text-xs leading-relaxed">
                  <div className="font-black text-sm">تنبيه حماية من الخصم المزدوج!</div>
                  <div>
                    تم خصم نفس المبلغ (<strong>{formatEGP(scannedVoucher.amount)}</strong>) من نفس العميل{' '}
                    <strong>{scannedVoucher.customerName}</strong> قبل{' '}
                    <strong>{recentDuplicateMatch.minutesAgo} دقيقة</strong> (كود{' '}
                    <span className="font-mono" dir="ltr">{recentDuplicateMatch.voucherCode}</span>).
                  </div>
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs font-bold text-amber-950 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={duplicateConfirmed}
                  onChange={(e) => setDuplicateConfirmed(e.target.checked)}
                  className="rounded border-amber-400"
                />
                <span>أؤكد أن هذه فاتورة مشتريات جديدة ومستقلة وليست خصماً مكرراً بالخطأ</span>
              </label>
            </div>
          )}

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={redeeming || (Boolean(recentDuplicateMatch) && !duplicateConfirmed)}
              onClick={handleConfirmRedeem}
              className="flex-1 py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-black text-base transition flex items-center justify-center gap-2"
            >
              {redeeming ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>جارٍ تنفيذ الخصم الفوري...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-5 h-5" />
                  <span>تأكيد خصم {formatEGP(scannedVoucher.amount)} من رصيد العميل</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => setScannedVoucher(null)}
              className="px-5 py-3.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-sm"
            >
              إلغاء
            </button>
          </div>
        </div>
      )}

      {/* Invoice Upload Modal */}
      {invoiceTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSubmitInvoice}
            className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl space-y-4 my-6"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-lg font-black text-slate-900">
                  رفع الفاتورة لمشرف المتجر لصرف المستحقات
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  العميل: <strong>{invoiceTarget.customerName}</strong> • المبلغ المخصوم:{' '}
                  <strong className="text-slate-900">{formatEGP(invoiceTarget.amount)}</strong>
                  {(() => {
                    const bd = computeQrCommissionBreakdown(
                      invoiceTarget.amount,
                      invoiceTarget.commissionPercent ?? merchant.qrCommissionPercent
                    );
                    if (bd.commissionPercent <= 0) return null;
                    return (
                      <>
                        {' '}
                        • عمولة سند ({bd.commissionPercent}%):{' '}
                        <strong className="text-amber-700">{formatEGP(bd.commissionAmountEgp)}</strong> • صافي
                        للتحويل:{' '}
                        <strong className="text-emerald-700">{formatEGP(bd.merchantNetPayoutEgp)}</strong>
                      </>
                    );
                  })()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInvoiceTarget(null)}
                className="p-2 rounded-xl bg-slate-100 text-slate-500 hover:bg-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {invoiceTarget.status === 'invoice_rejected' && invoiceTarget.supervisorReviewNote && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800 font-semibold">
                <strong>ملاحظة مشرف المتجر السابقة:</strong> {invoiceTarget.supervisorReviewNote}
              </div>
            )}

            {invoiceError && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800 font-semibold">
                {invoiceError}
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">رقم الفاتورة *</label>
              <input
                type="text"
                required
                maxLength={60}
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                placeholder="مثال: INV-2045 أو 4512"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#D81B60]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">
                صورة فاتورة المشتريات (واضحة وبها إجمالي {formatEGP(invoiceTarget.amount)}) *
              </label>
              <label className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 hover:border-[#D81B60] bg-slate-50 p-4 cursor-pointer transition">
                {uploadingInvoiceImg ? (
                  <Loader2 className="w-6 h-6 animate-spin text-[#D81B60]" />
                ) : invoiceImageUrl ? (
                  <img
                    src={invoiceImageUrl}
                    alt="صورة الفاتورة"
                    className="max-h-48 rounded-xl object-contain"
                  />
                ) : (
                  <>
                    <Upload className="w-6 h-6 text-slate-400" />
                    <span className="text-xs font-bold text-slate-600">
                      اضغط لتصوير الفاتورة أو اختيارها من الهاتف
                    </span>
                  </>
                )}
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleInvoicePhotoSelect}
                  className="hidden"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700">طريقة استلام فلوسك *</label>
                <select
                  value={payoutChannel}
                  onChange={(e) => setPayoutChannel(e.target.value as QrPayoutChannel)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm focus:outline-none focus:border-[#D81B60]"
                >
                  {PAYOUT_CHANNELS.map((ch) => (
                    <option key={ch} value={ch}>
                      {QR_PAYOUT_CHANNEL_LABELS[ch]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700">
                  رقم المحفظة / إنستاباي / الحساب *
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={payoutAccount}
                  onChange={(e) => setPayoutAccount(e.target.value)}
                  placeholder="010xxxxxxxx أو user@instapay"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:border-[#D81B60]"
                  dir="ltr"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">اسم صاحب المحفظة / الحساب</label>
              <input
                type="text"
                maxLength={120}
                value={payoutAccountName}
                onChange={(e) => setPayoutAccountName(e.target.value)}
                placeholder="الاسم المسجل على فودافون كاش أو إنستاباي"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#D81B60]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">ملاحظات للمشرف (اختياري)</label>
              <input
                type="text"
                maxLength={400}
                value={merchantNote}
                onChange={(e) => setMerchantNote(e.target.value)}
                placeholder="أي تفاصيل إضافية عن الفاتورة أو التحويل"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#D81B60]"
              />
            </div>

            <div className="flex gap-2.5 pt-2">
              <button
                type="submit"
                disabled={submittingInvoice || uploadingInvoiceImg}
                className="flex-1 py-3 rounded-xl bg-[#D81B60] hover:bg-[#B8144E] disabled:opacity-50 text-white font-black text-sm flex items-center justify-center gap-2 transition"
              >
                {submittingInvoice ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                <span>إرسال الفاتورة لمشرف المتجر</span>
              </button>
              <button
                type="button"
                onClick={() => setInvoiceTarget(null)}
                className="px-4 py-3 rounded-xl bg-slate-100 text-slate-700 font-bold text-sm"
              >
                لاحقاً
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Merchant's QR Credit Transactions & Payout Tracker */}
      <div className="rounded-3xl bg-white border border-slate-200 p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Receipt className="w-5 h-5 text-[#13202C]" />
            <h3 className="text-base font-black text-slate-900">
              سجل عمليات خصم QR وتسويات الفواتير ({filteredTransactions.length})
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {monthOptions.length > 0 && (
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                aria-label="تصفية كشف التاجر حسب الشهر"
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                <option value="all">كل الشهور</option>
                {monthOptions.map((mk) => (
                  <option key={mk} value={mk}>
                    {mk}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              disabled={filteredTransactions.length === 0}
              onClick={handleExportMerchantCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-800 text-xs font-bold transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span>تصدير كشف الحساب CSV</span>
            </button>
          </div>
        </div>

        {loadingList ? (
          <div className="py-10 flex justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-slate-400" />
          </div>
        ) : filteredTransactions.length === 0 ? (
          <div className="text-center py-10 text-sm text-slate-500">
            لا توجد عمليات مسح QR مسجلة في هذه الفترة. اضغط «فتح كاميرا المسح» عند حضور عميل بسند.
          </div>
        ) : (
          <div className="space-y-3">
            {filteredTransactions.map((tx) => {
              const meta = QR_CREDIT_STATUS_META[tx.status] || QR_CREDIT_STATUS_META.redeemed;
              const needsInvoice = tx.status === 'redeemed' || tx.status === 'invoice_rejected';
              const txBd = computeQrCommissionBreakdown(
                tx.amount,
                tx.commissionPercent ?? merchant.qrCommissionPercent
              );
              return (
                <div
                  key={tx.id}
                  className="rounded-2xl border border-slate-200 p-4 space-y-3 hover:border-slate-300 transition"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-lg font-black text-slate-900">{formatEGP(tx.amount)}</span>
                        {txBd.commissionPercent > 0 && (
                          <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">
                            عمولة {txBd.commissionPercent}% · صافي لك: {formatEGP(txBd.merchantNetPayoutEgp)}
                          </span>
                        )}
                        <span
                          className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${meta.bgClass} ${meta.textClass}`}
                        >
                          {meta.labelAr}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500" dir="ltr">
                          {tx.voucherCode}
                        </span>
                      </div>
                      <div className="text-xs text-slate-600">
                        العميل: <strong>{tx.customerName}</strong> ({tx.companyName}) •{' '}
                        {formatQrTimestampAr(tx.redeemedAt || tx.createdAt)}
                      </div>
                      {tx.invoiceNumber && (
                        <div className="text-xs text-slate-600">
                          فاتورة رقم: <strong>#{tx.invoiceNumber}</strong>
                          {tx.merchantPayoutChannel
                            ? ` · طريقة الصرف: ${QR_PAYOUT_CHANNEL_LABELS[tx.merchantPayoutChannel]} (${tx.merchantPayoutAccount})`
                            : ''}
                        </div>
                      )}
                      {tx.supervisorReviewNote && (
                        <div
                          className={`text-xs font-semibold mt-1 ${
                            tx.status === 'invoice_rejected' || tx.status === 'cancelled'
                              ? 'text-rose-700'
                              : 'text-teal-700'
                          }`}
                        >
                          ملاحظة المشرف: {tx.supervisorReviewNote}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {needsInvoice && (
                        <button
                          type="button"
                          onClick={() => openInvoiceFormFor(tx)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#D81B60] hover:bg-[#B8144E] text-white text-xs font-black transition"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>
                            {tx.status === 'invoice_rejected' ? 'إعادة رفع الفاتورة' : 'رفع الفاتورة للمشرف'}
                          </span>
                        </button>
                      )}
                      {tx.invoiceImageUrl && (
                        <button
                          type="button"
                          onClick={() => setPreviewImage(tx.invoiceImageUrl)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
                        >
                          <FileCheck2 className="w-3.5 h-3.5" />
                          <span>عرض الفاتورة</span>
                        </button>
                      )}
                      {tx.status === 'paid_out' && tx.payoutReceiptUrl && (
                        <button
                          type="button"
                          onClick={() => setPreviewImage(tx.payoutReceiptUrl)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold"
                        >
                          <Wallet className="w-3.5 h-3.5" />
                          <span>إيصال التحويل</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {tx.status === 'paid_out' && (
                    <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2">
                      <span>
                        ✓ تم تحويل صافي <strong>{formatEGP(txBd.merchantNetPayoutEgp)}</strong> عبر{' '}
                        <strong>
                          {tx.payoutChannel ? QR_PAYOUT_CHANNEL_LABELS[tx.payoutChannel] : 'تحويل'}
                        </strong>{' '}
                        — مرجع العملية: <strong dir="ltr">{tx.payoutReference}</strong>
                      </span>
                      <span className="text-emerald-700">{formatQrTimestampAr(tx.paidOutAt)}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Full-Screen Image Preview Modal */}
      {previewImage && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setPreviewImage(null)}
        >
          <div className="relative max-w-2xl w-full" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setPreviewImage(null)}
              className="absolute -top-10 left-0 px-3 py-1.5 rounded-xl bg-white text-slate-900 font-bold text-xs"
            >
              إغلاق ✕
            </button>
            <img
              src={previewImage}
              alt="معاينة المستند"
              className="w-full max-h-[82vh] object-contain rounded-2xl bg-white"
            />
          </div>
        </div>
      )}
    </div>
  );
}
