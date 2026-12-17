import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  AlertTriangle,
  BadgeCheck,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Compass,
  Copy,
  LayoutGrid,
  Loader2,
  Play,
  Printer,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  formatGuideAsWhatsAppText,
  STAFF_GUIDE_BY_ID,
  STAFF_ROLE_GUIDES,
  type StaffGuideId,
  type StaffRoleGuide,
} from '../data/staffTrainingGuides';
import { StaffGuideVideoPlayer } from './StaffGuideVideoPlayer';

interface TrainingAckRecord {
  id: string;
  userUid: string;
  userEmail: string;
  userName: string;
  guideId: string;
  guideTitleAr: string;
  watchedVideo: boolean;
  acknowledgedAtIso: string;
}

function formatAckDateAr(iso: string): string {
  if (!iso) return '—';
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    return dt.toLocaleString('ar-EG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

type GuideSectionFilter = 'all' | 'icons' | 'workflow' | 'rules';

export interface StaffTrainingGuideModalProps {
  open: boolean;
  onClose: () => void;
  initialGuideId: StaffGuideId;
  allowedGuideIds?: StaffGuideId[];
  canBrowseAllGuides?: boolean;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildPrintableGuideHtml(guide: StaffRoleGuide): string {
  const iconsRows = guide.iconsGuide
    .map(
      (item, idx) => `
      <div class="icon-card">
        <div class="icon-head">
          <span class="icon-num">${idx + 1}</span>
          <strong>${escapeHtml(item.nameAr)}</strong>
          <span class="loc-tag">${escapeHtml(item.locationAr)}</span>
        </div>
        <p class="icon-usage">${escapeHtml(item.usageAr)}</p>
      </div>`
    )
    .join('');

  const workflowItems = guide.dailyWorkflow
    .map(
      (step, idx) => `
      <li>
        <span class="step-badge">${idx + 1}</span>
        <span>${escapeHtml(step)}</span>
      </li>`
    )
    .join('');

  const respItems = guide.responsibilities
    .map((item) => `<li>${escapeHtml(item)}</li>`)
    .join('');

  const ruleItems = guide.rulesAndDonts
    .map((item) => `<li>${escapeHtml(item)}</li>`)
    .join('');

  const printDate = new Date().toLocaleDateString('ar-EG', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>دليل العمل — ${escapeHtml(guide.titleAr)} | منصة سند</title>
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; }
    body {
      font-family: 'Cairo', 'Tajawal', 'Segoe UI', Tahoma, Arial, sans-serif;
      color: #13202c;
      background: #ffffff;
      margin: 0;
      padding: 0;
      line-height: 1.65;
      font-size: 13px;
    }
    .header {
      border: 2px solid #13202c;
      border-radius: 12px;
      padding: 16px 20px;
      margin-bottom: 16px;
      background: #f8fafc;
    }
    .brand-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 11px;
      color: #475569;
      margin-bottom: 8px;
      border-bottom: 1px solid #cbd5e1;
      padding-bottom: 6px;
    }
    .title {
      font-size: 20px;
      font-weight: 800;
      margin: 0 0 6px;
      color: #13202c;
    }
    .meta-row {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      font-size: 12px;
      margin-bottom: 8px;
    }
    .badge {
      display: inline-block;
      background: #13202c;
      color: #ffffff;
      padding: 2px 10px;
      border-radius: 6px;
      font-weight: 700;
      font-size: 11px;
    }
    .summary {
      margin: 6px 0 0;
      color: #334155;
      font-size: 12.5px;
    }
    .section {
      margin-bottom: 16px;
      page-break-inside: avoid;
    }
    .section-title {
      font-size: 14.5px;
      font-weight: 800;
      color: #13202c;
      border-right: 4px solid #c86d24;
      padding-right: 10px;
      margin: 0 0 10px;
    }
    .icons-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }
    .icon-card {
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      padding: 9px 11px;
      background: #ffffff;
      page-break-inside: avoid;
    }
    .icon-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      margin-bottom: 4px;
    }
    .icon-num {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 20px;
      height: 20px;
      border-radius: 6px;
      background: #fff7ed;
      color: #c86d24;
      border: 1px solid #fed7aa;
      font-weight: 800;
      font-size: 11px;
    }
    .loc-tag {
      font-size: 10.5px;
      background: #f1f5f9;
      color: #475569;
      padding: 1px 6px;
      border-radius: 4px;
    }
    .icon-usage {
      margin: 0;
      color: #334155;
      font-size: 12px;
    }
    .workflow-list {
      list-style: none;
      padding: 0;
      margin: 0;
      display: grid;
      gap: 6px;
    }
    .workflow-list li {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      padding: 7px 10px;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      background: #f8fafc;
    }
    .step-badge {
      flex-shrink: 0;
      width: 20px;
      height: 20px;
      border-radius: 50%;
      background: #0f766e;
      color: #ffffff;
      font-weight: 800;
      font-size: 11px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      margin-top: 2px;
    }
    .two-col {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
    }
    .box-ok {
      border: 1px solid #a7f3d0;
      background: #ecfdf5;
      border-radius: 10px;
      padding: 10px 14px;
    }
    .box-warn {
      border: 1px solid #fecaca;
      background: #fef2f2;
      border-radius: 10px;
      padding: 10px 14px;
    }
    .box-ok h3, .box-warn h3 {
      margin: 0 0 8px;
      font-size: 13.5px;
      font-weight: 800;
    }
    .box-ok h3 { color: #065f46; }
    .box-warn h3 { color: #991b1b; }
    .box-ok ul, .box-warn ul {
      margin: 0;
      padding-right: 18px;
    }
    .box-ok li, .box-warn li {
      margin-bottom: 4px;
      font-size: 12px;
    }
    .footer {
      margin-top: 18px;
      padding-top: 8px;
      border-top: 1px solid #cbd5e1;
      display: flex;
      justify-content: space-between;
      font-size: 11px;
      color: #64748b;
    }
  </style>
</head>
<body>
  <div class="header">
    <div class="brand-row">
      <strong>منصة سند — الدليل التشغيلي الرسمي للمشرفين والمديرين</strong>
      <span>تاريخ الإصدار: ${escapeHtml(printDate)}</span>
    </div>
    <h1 class="title">${escapeHtml(guide.titleAr)}</h1>
    <div class="meta-row">
      <span class="badge">${escapeHtml(guide.badgeAr)}</span>
      <span><strong>التبعية الإدارية:</strong> ${escapeHtml(guide.reportsToAr)}</span>
    </div>
    <p class="summary">${escapeHtml(guide.summaryAr)}</p>
  </div>

  <div class="section">
    <h2 class="section-title">1. شرح الأيقونات والأزرار في لوحة العمل</h2>
    <div class="icons-grid">${iconsRows}</div>
  </div>

  <div class="section">
    <h2 class="section-title">2. طريقة العمل اليومية خطوة بخطوة</h2>
    <ol class="workflow-list">${workflowItems}</ol>
  </div>

  <div class="section two-col">
    <div class="box-ok">
      <h3>3. المسؤوليات الأساسية ومؤشرات الأداء</h3>
      <ul>${respItems}</ul>
    </div>
    <div class="box-warn">
      <h3>4. الضوابط والمحظورات الإدارية</h3>
      <ul>${ruleItems}</ul>
    </div>
  </div>

  <div class="footer">
    <span>دليل داخلي خاص بفريق عمل منصة سند</span>
    <span>توقيع المشرف بالاستلام والاطلاع: ______________________</span>
  </div>
</body>
</html>`;
}

function printGuideViaHiddenIframe(guide: StaffRoleGuide): void {
  if (typeof document === 'undefined') return;
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const cleanup = () => {
    window.setTimeout(() => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    }, 800);
  };

  try {
    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc || !iframe.contentWindow) {
      cleanup();
      return;
    }
    doc.open();
    doc.write(buildPrintableGuideHtml(guide));
    doc.close();

    iframe.contentWindow.onafterprint = cleanup;
    window.setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        cleanup();
      }
    }, 180);
  } catch {
    cleanup();
  }
}

async function copyTextSafely(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to temporary textarea below
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export const StaffTrainingGuideModal: React.FC<StaffTrainingGuideModalProps> = ({
  open,
  onClose,
  initialGuideId,
  allowedGuideIds,
  canBrowseAllGuides = false,
}) => {
  const visibleGuides = useMemo<StaffRoleGuide[]>(() => {
    if (canBrowseAllGuides) {
      return STAFF_ROLE_GUIDES;
    }
    const ids = new Set<StaffGuideId>(
      allowedGuideIds && allowedGuideIds.length > 0 ? allowedGuideIds : [initialGuideId]
    );
    const filtered = STAFF_ROLE_GUIDES.filter((g) => ids.has(g.id));
    if (filtered.length > 0) return filtered;
    const fallback = STAFF_GUIDE_BY_ID[initialGuideId] || STAFF_ROLE_GUIDES[0];
    return [fallback];
  }, [canBrowseAllGuides, allowedGuideIds, initialGuideId]);

  const [selectedGuideId, setSelectedGuideId] = useState<StaffGuideId>(initialGuideId);
  const [searchQuery, setSearchQuery] = useState('');
  const [sectionFilter, setSectionFilter] = useState<GuideSectionFilter>('all');
  const [viewMode, setViewMode] = useState<'written' | 'video'>('written');
  const [autoPlayVideo, setAutoPlayVideo] = useState(false);
  const [copiedGuideId, setCopiedGuideId] = useState<StaffGuideId | null>(null);

  // Read & Video Acknowledgement state
  const [myAck, setMyAck] = useState<TrainingAckRecord | null>(null);
  const [ackLoading, setAckLoading] = useState(false);
  const [ackSaving, setAckSaving] = useState(false);
  const [ackFeedback, setAckFeedback] = useState<string | null>(null);
  const [watchedVideoGuides, setWatchedVideoGuides] = useState<Record<string, boolean>>({});

  // Management Team Acknowledgement Log state
  const [showAckLog, setShowAckLog] = useState(false);
  const [ackLogItems, setAckLogItems] = useState<TrainingAckRecord[]>([]);
  const [ackLogLoading, setAckLogLoading] = useState(false);
  const [ackLogSearch, setAckLogSearch] = useState('');

  useEffect(() => {
    if (!open) return;
    const preferred = visibleGuides.some((g) => g.id === initialGuideId)
      ? initialGuideId
      : visibleGuides[0]?.id || 'owner';
    setSelectedGuideId(preferred);
    setSearchQuery('');
    setSectionFilter('all');
    setViewMode('written');
    setAutoPlayVideo(false);
    setShowAckLog(false);
    setAckFeedback(null);
  }, [open, initialGuideId, visibleGuides]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const filteredGuides = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return visibleGuides;
    return visibleGuides.filter((g) => {
      if (
        g.titleAr.toLowerCase().includes(q) ||
        g.badgeAr.toLowerCase().includes(q) ||
        g.summaryAr.toLowerCase().includes(q)
      ) {
        return true;
      }
      return g.iconsGuide.some(
        (ic) =>
          ic.nameAr.toLowerCase().includes(q) ||
          ic.locationAr.toLowerCase().includes(q) ||
          ic.usageAr.toLowerCase().includes(q)
      );
    });
  }, [visibleGuides, searchQuery]);

  const managementGuides = useMemo(
    () => filteredGuides.filter((g) => g.group === 'management'),
    [filteredGuides]
  );

  const specializedGuides = useMemo(
    () => filteredGuides.filter((g) => g.group === 'specialized'),
    [filteredGuides]
  );

  const partnerGuides = useMemo(
    () => filteredGuides.filter((g) => g.group === 'partners'),
    [filteredGuides]
  );

  const activeGuide = useMemo<StaffRoleGuide>(() => {
    return (
      visibleGuides.find((g) => g.id === selectedGuideId) ||
      visibleGuides[0] ||
      STAFF_ROLE_GUIDES[0]
    );
  }, [visibleGuides, selectedGuideId]);

  const currentUser = auth.currentUser;

  // Load current user's acknowledgement for the active guide (single lightweight getDoc)
  useEffect(() => {
    if (!open || !currentUser || !activeGuide?.id) {
      setMyAck(null);
      return;
    }
    let cancelled = false;
    setAckLoading(true);
    setAckFeedback(null);
    const ackDocId = `${currentUser.uid}_${activeGuide.id}`;
    const ackRef = doc(db, 'trainingAcknowledgements', ackDocId);
    getDoc(ackRef)
      .then((snap) => {
        if (cancelled) return;
        if (snap.exists()) {
          const data = snap.data() as Omit<TrainingAckRecord, 'id'>;
          setMyAck({ id: snap.id, ...data });
        } else {
          setMyAck(null);
        }
      })
      .catch(() => {
        if (!cancelled) setMyAck(null);
      })
      .finally(() => {
        if (!cancelled) setAckLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, currentUser, activeGuide?.id]);

  // Fetch full team acknowledgement log for Management (bounded limit 200)
  const fetchTeamAckLog = useCallback(async () => {
    if (!canBrowseAllGuides || !auth.currentUser) return;
    setAckLogLoading(true);
    try {
      const q = query(
        collection(db, 'trainingAcknowledgements'),
        orderBy('updatedAt', 'desc'),
        limit(200)
      );
      const snap = await getDocs(q);
      const items: TrainingAckRecord[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<TrainingAckRecord, 'id'>),
      }));
      setAckLogItems(items);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'trainingAcknowledgements');
    } finally {
      setAckLogLoading(false);
    }
  }, [canBrowseAllGuides]);

  useEffect(() => {
    if (open && showAckLog && canBrowseAllGuides) {
      void fetchTeamAckLog();
    }
  }, [open, showAckLog, canBrowseAllGuides, fetchTeamAckLog]);

  const filteredAckLogItems = useMemo(() => {
    const q = ackLogSearch.trim().toLowerCase();
    if (!q) return ackLogItems;
    return ackLogItems.filter(
      (item) =>
        item.userName.toLowerCase().includes(q) ||
        item.userEmail.toLowerCase().includes(q) ||
        item.guideTitleAr.toLowerCase().includes(q)
    );
  }, [ackLogItems, ackLogSearch]);

  const handleConfirmAck = async () => {
    const user = auth.currentUser;
    if (!user || !activeGuide) return;
    setAckSaving(true);
    setAckFeedback(null);

    const ackDocId = `${user.uid}_${activeGuide.id}`;
    const ackRef = doc(db, 'trainingAcknowledgements', ackDocId);
    const nowIso = new Date().toISOString();
    const safeName = (user.displayName || user.email?.split('@')[0] || 'عضو فريق سند')
      .trim()
      .slice(0, 120);
    const safeEmail = (user.email || '').trim().slice(0, 160);
    const safeTitle = activeGuide.titleAr.trim().slice(0, 160);
    const watchedVideo = Boolean(
      myAck?.watchedVideo || watchedVideoGuides[activeGuide.id] || viewMode === 'video'
    );

    try {
      if (myAck) {
        await updateDoc(ackRef, {
          userName: safeName,
          userEmail: safeEmail,
          guideTitleAr: safeTitle,
          watchedVideo,
          acknowledgedAtIso: nowIso,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ackRef, {
          userUid: user.uid,
          userEmail: safeEmail,
          userName: safeName,
          guideId: activeGuide.id,
          guideTitleAr: safeTitle,
          watchedVideo,
          acknowledgedAtIso: nowIso,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setMyAck({
        id: ackDocId,
        userUid: user.uid,
        userEmail: safeEmail,
        userName: safeName,
        guideId: activeGuide.id,
        guideTitleAr: safeTitle,
        watchedVideo,
        acknowledgedAtIso: nowIso,
      });
      setAckFeedback('تم تسجيل تأكيد اطلاعك واستلامك للدليل بنجاح ✓');
    } catch (err) {
      setAckFeedback('تعذر حفظ تأكيد الاطلاع حالياً، يرجى المحاولة مرة أخرى.');
      handleFirestoreError(err, myAck ? OperationType.UPDATE : OperationType.CREATE, `trainingAcknowledgements/${ackDocId}`);
    } finally {
      setAckSaving(false);
    }
  };

  if (!open) return null;

  const showRoleDirectory = visibleGuides.length > 1;
  const isCopied = copiedGuideId === activeGuide.id;

  const handleCopyWhatsApp = async () => {
    const text = formatGuideAsWhatsAppText(activeGuide);
    const ok = await copyTextSafely(text);
    if (ok) {
      setCopiedGuideId(activeGuide.id);
      window.setTimeout(() => {
        setCopiedGuideId((prev) => (prev === activeGuide.id ? null : prev));
      }, 2400);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="staff-training-guide-title"
      onClick={onClose}
    >
      <div
        className="bg-white w-full max-w-6xl h-[92vh] sm:h-[88vh] rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div className="bg-[#13202C] text-white px-4 sm:px-6 py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#C86D24]/20 border border-[#C86D24]/50 text-[#FDBA74] flex items-center justify-center shrink-0">
              <BookOpen className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="staff-training-guide-title"
                className="font-display text-base sm:text-lg font-bold truncate"
              >
                {canBrowseAllGuides
                  ? 'دليل العمل وشرح الأيقونات لكل مدير ومشرف متخصص'
                  : 'دليل العمل وشرح الأيقونات والمسؤوليات'}
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-300 truncate mt-0.5">
                {canBrowseAllGuides
                  ? `اختر أي دور من أصل ${visibleGuides.length} دوراً لعرض شرحه التفصيلي أو نسخه للواتساب أو طباعته للمشرف`
                  : 'دليلك العملي المخصّص لشرح كل أيقونة وخطوات العمل اليومية ومسؤولياتك في منصة سند'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {canBrowseAllGuides && (
              <button
                type="button"
                onClick={() => setShowAckLog((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  showAckLog
                    ? 'bg-[#C86D24] text-white'
                    : 'bg-white/10 hover:bg-white/20 text-amber-200 border border-white/15'
                }`}
              >
                <BadgeCheck className="w-4 h-4 shrink-0" />
                <span>{showAckLog ? 'العودة للأدلة' : 'سجل اطلاع الفريق'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق الدليل"
              className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body Layout */}
        {showAckLog && canBrowseAllGuides ? (
          <div className="flex-1 min-h-0 overflow-y-auto bg-[#F8F9FA] p-4 sm:p-6 space-y-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base sm:text-lg font-bold text-[#13202C] flex items-center gap-2">
                  <BadgeCheck className="w-5 h-5 text-emerald-600" />
                  <span>سجل اطلاع المشرفين والشركاء على دليل العمل</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  متابعة لحظية لمن أكّدوا قراءة الدليل أو مشاهدة الشرح الصوتي والمرئي وتاريخ الاستلام
                </p>
              </div>
              <button
                type="button"
                disabled={ackLogLoading}
                onClick={() => void fetchTeamAckLog()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#13202C] hover:bg-slate-800 text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 self-start sm:self-center"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${ackLogLoading ? 'animate-spin' : ''}`} />
                <span>تحديث السجل</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="bg-white rounded-xl border border-slate-200 p-4">
                <div className="text-xs text-slate-500">إجمالي تأكيدات الاطلاع</div>
                <div className="font-mono-nums text-2xl font-extrabold text-[#13202C] mt-1">
                  {ackLogItems.length}
                </div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-4">
                <div className="text-xs text-slate-500">شاهدوا الشرح صوت وفيديو</div>
                <div className="font-mono-nums text-2xl font-extrabold text-[#C86D24] mt-1">
                  {ackLogItems.filter((i) => i.watchedVideo).length}
                </div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-4">
                <div className="text-xs text-slate-500">الأدوار التي تم استلامها</div>
                <div className="font-mono-nums text-2xl font-extrabold text-emerald-700 mt-1">
                  {new Set(ackLogItems.map((i) => i.guideId)).size} / {STAFF_ROLE_GUIDES.length}
                </div>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <div className="relative max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={ackLogSearch}
                  onChange={(e) => setAckLogSearch(e.target.value)}
                  placeholder="ابحث باسم المشرف أو البريد أو الدور الوظيفي..."
                  className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-[#13202C] focus:outline-none focus:bg-white focus:border-[#C86D24]"
                />
              </div>

              {ackLogLoading ? (
                <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-slate-500">
                  <Loader2 className="w-6 h-6 animate-spin text-[#C86D24]" />
                  <span>جارٍ تحميل سجل الاطلاع...</span>
                </div>
              ) : filteredAckLogItems.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  لا توجد تأكيدات اطلاع مسجلة حتى الآن. سيظهر هنا كل مشرف أو شريك فور ضغطه على «تأكيد الاطلاع» داخل دليله.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2.5 px-3 font-bold">الاسم</th>
                        <th className="py-2.5 px-3 font-bold">الدليل الوظيفي</th>
                        <th className="py-2.5 px-3 font-bold">طريقة التدريب</th>
                        <th className="py-2.5 px-3 font-bold">تاريخ التأكيد</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredAckLogItems.map((item) => (
                        <tr key={item.id} className="hover:bg-slate-50/80">
                          <td className="py-3 px-3">
                            <div className="font-bold text-[#13202C]">{item.userName}</div>
                            {item.userEmail && (
                              <div className="text-[11px] text-slate-500">{item.userEmail}</div>
                            )}
                          </td>
                          <td className="py-3 px-3 font-semibold text-slate-800">
                            {item.guideTitleAr}
                          </td>
                          <td className="py-3 px-3">
                            {item.watchedVideo ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-[#9A4E12] text-[11px] font-bold">
                                <Play className="w-3 h-3 fill-current" />
                                <span>صوت وفيديو + قراءة</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold">
                                <CheckCircle2 className="w-3 h-3" />
                                <span>قراءة الدليل المكتوب</span>
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-slate-600 tabular-nums whitespace-nowrap">
                            {formatAckDateAr(item.acknowledgedAtIso)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        ) : (
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden bg-[#F8F9FA]">
          {/* Role Directory Sidebar (Desktop) & Quick Picker (Mobile) */}
          {showRoleDirectory && (
            <>
              {/* Mobile / Tablet Role Picker */}
              <div className="lg:hidden bg-white border-b border-slate-200 p-3 flex flex-col gap-2 shrink-0">
                <label className="text-[11px] font-bold text-slate-600 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-[#C86D24]" />
                  <span>اختر المدير أو المشرف المتخصص ({visibleGuides.length}):</span>
                </label>
                <select
                  value={activeGuide.id}
                  onChange={(e) => setSelectedGuideId(e.target.value as StaffGuideId)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-slate-50 text-xs font-bold text-[#13202C] focus:outline-none focus:border-[#C86D24]"
                >
                  {visibleGuides.filter((g) => g.group === 'management').length > 0 && (
                    <optgroup label="الإدارة العليا والقيادة">
                      {visibleGuides
                        .filter((g) => g.group === 'management')
                        .map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.titleAr} — {g.badgeAr}
                          </option>
                        ))}
                    </optgroup>
                  )}
                  {visibleGuides.filter((g) => g.group === 'specialized').length > 0 && (
                    <optgroup label="المشرفون المتخصصون">
                      {visibleGuides
                        .filter((g) => g.group === 'specialized')
                        .map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.titleAr}
                          </option>
                        ))}
                    </optgroup>
                  )}
                  {visibleGuides.filter((g) => g.group === 'partners').length > 0 && (
                    <optgroup label="الشركاء والمناديب والشركات">
                      {visibleGuides
                        .filter((g) => g.group === 'partners')
                        .map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.titleAr}
                          </option>
                        ))}
                    </optgroup>
                  )}
                </select>
              </div>

              {/* Desktop Sidebar */}
              <aside className="hidden lg:flex lg:w-80 xl:w-[340px] flex-col bg-white border-l border-slate-200 shrink-0 min-h-0">
                <div className="p-3.5 border-b border-slate-200 shrink-0">
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="ابحث باسم المشرف أو القسم أو الأيقونة..."
                      className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-[#13202C] placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#C86D24]"
                    />
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto p-3 space-y-4">
                  {managementGuides.length > 0 && (
                    <div>
                      <div className="px-2 mb-1.5 flex items-center justify-between text-[11px] font-bold text-slate-500">
                        <span>الإدارة والقيادة</span>
                        <span className="tabular-nums">{managementGuides.length}</span>
                      </div>
                      <div className="space-y-1">
                        {managementGuides.map((g) => {
                          const selected = g.id === activeGuide.id;
                          return (
                            <button
                              key={g.id}
                              type="button"
                              onClick={() => setSelectedGuideId(g.id)}
                              className={`w-full text-right px-3 py-2.5 rounded-xl border transition-all cursor-pointer ${
                                selected
                                  ? 'bg-[#13202C] text-white border-[#13202C] shadow-xs'
                                  : 'bg-white text-[#13202C] border-transparent hover:bg-slate-50 hover:border-slate-200'
                              }`}
                            >
                              <div className="text-xs font-bold leading-snug">{g.titleAr}</div>
                              <div
                                className={`text-[11px] mt-0.5 truncate ${
                                  selected ? 'text-amber-300' : 'text-slate-500'
                                }`}
                              >
                                {g.badgeAr}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {specializedGuides.length > 0 && (
                    <div>
                      <div className="px-2 mb-1.5 flex items-center justify-between text-[11px] font-bold text-slate-500">
                        <span>المشرفون المتخصصون</span>
                        <span className="tabular-nums">{specializedGuides.length}</span>
                      </div>
                      <div className="space-y-1">
                        {specializedGuides.map((g) => {
                          const selected = g.id === activeGuide.id;
                          return (
                            <button
                              key={g.id}
                              type="button"
                              onClick={() => setSelectedGuideId(g.id)}
                              className={`w-full text-right px-3 py-2.5 rounded-xl border transition-all cursor-pointer ${
                                selected
                                  ? 'bg-[#C86D24] text-white border-[#C86D24] shadow-xs'
                                  : 'bg-white text-[#13202C] border-transparent hover:bg-slate-50 hover:border-slate-200'
                              }`}
                            >
                              <div className="text-xs font-bold leading-snug">{g.titleAr}</div>
                              <div
                                className={`text-[11px] mt-0.5 truncate ${
                                  selected ? 'text-amber-100' : 'text-slate-500'
                                }`}
                              >
                                {g.badgeAr}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {partnerGuides.length > 0 && (
                    <div>
                      <div className="px-2 mb-1.5 flex items-center justify-between text-[11px] font-bold text-slate-500">
                        <span>الشركاء والمناديب والشركات</span>
                        <span className="tabular-nums">{partnerGuides.length}</span>
                      </div>
                      <div className="space-y-1">
                        {partnerGuides.map((g) => {
                          const selected = g.id === activeGuide.id;
                          return (
                            <button
                              key={g.id}
                              type="button"
                              onClick={() => setSelectedGuideId(g.id)}
                              className={`w-full text-right px-3 py-2.5 rounded-xl border transition-all cursor-pointer ${
                                selected
                                  ? 'bg-[#0F766E] text-white border-[#0F766E] shadow-xs'
                                  : 'bg-white text-[#13202C] border-transparent hover:bg-slate-50 hover:border-slate-200'
                              }`}
                            >
                              <div className="text-xs font-bold leading-snug">{g.titleAr}</div>
                              <div
                                className={`text-[11px] mt-0.5 truncate ${
                                  selected ? 'text-teal-100' : 'text-slate-500'
                                }`}
                              >
                                {g.badgeAr}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {filteredGuides.length === 0 && (
                    <div className="text-center py-8 px-3 text-xs text-slate-500">
                      لا توجد نتائج مطابقة لبحثك «{searchQuery}».
                    </div>
                  )}
                </div>
              </aside>
            </>
          )}

          {/* Main Guide Content Pane */}
          <main className="flex-1 min-w-0 overflow-y-auto p-4 sm:p-6 space-y-5">
            {/* Role Header & Share/Print Actions */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs">
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                        activeGuide.group === 'management'
                          ? 'bg-[#13202C] text-white'
                          : 'bg-amber-50 text-[#9A4E12] border border-amber-200'
                      }`}
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>{activeGuide.badgeAr}</span>
                    </span>
                    <span className="text-xs text-slate-500">
                      التبعية الإدارية:{' '}
                      <strong className="text-slate-800">{activeGuide.reportsToAr}</strong>
                    </span>
                  </div>
                  <h3 className="font-display text-xl sm:text-2xl font-bold text-[#13202C] mt-2">
                    {activeGuide.titleAr}
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed mt-1.5">
                    {activeGuide.summaryAr}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      if (viewMode === 'video') {
                        setViewMode('written');
                        setAutoPlayVideo(false);
                      } else {
                        setWatchedVideoGuides((prev) => ({ ...prev, [activeGuide.id]: true }));
                        setAutoPlayVideo(true);
                        setViewMode('video');
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors whitespace-nowrap cursor-pointer shadow-xs ${
                      viewMode === 'video'
                        ? 'bg-slate-800 hover:bg-slate-900 text-white'
                        : 'bg-[#C86D24] hover:bg-[#B45D1B] text-white'
                    }`}
                  >
                    {viewMode === 'video' ? (
                      <>
                        <BookOpen className="w-4 h-4" />
                        <span>العودة للدليل المكتوب</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-4 h-4 fill-current" />
                        <span>تشغيل الشرح صوت وفيديو</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleCopyWhatsApp()}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                      isCopied
                        ? 'bg-emerald-600 text-white'
                        : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200'
                    }`}
                  >
                    {isCopied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    <span>{isCopied ? 'تم نسخ الدليل للواتساب ✓' : 'نسخ الدليل (واتساب)'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => printGuideViaHiddenIframe(activeGuide)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#13202C] hover:bg-slate-800 text-white text-xs font-bold transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                    <span>طباعة / حفظ PDF</span>
                  </button>
                </div>
              </div>

              {/* View Mode & Section Filter Bar */}
              <div className="mt-4 pt-3.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200">
                  <button
                    type="button"
                    onClick={() => {
                      setViewMode('written');
                      setAutoPlayVideo(false);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      viewMode === 'written'
                        ? 'bg-white text-[#13202C] shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>الدليل المكتوب</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWatchedVideoGuides((prev) => ({ ...prev, [activeGuide.id]: true }));
                      setAutoPlayVideo(true);
                      setViewMode('video');
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      viewMode === 'video'
                        ? 'bg-[#C86D24] text-white shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>العرض التفاعلي صوت وفيديو</span>
                  </button>
                </div>

                {viewMode === 'written' && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: 'all', label: 'الدليل الكامل' },
                        {
                          id: 'icons',
                          label: `الأيقونات والأزرار (${activeGuide.iconsGuide.length})`,
                        },
                        {
                          id: 'workflow',
                          label: `طريقة العمل (${activeGuide.dailyWorkflow.length})`,
                        },
                        {
                          id: 'rules',
                          label: `المسؤوليات والضوابط (${activeGuide.responsibilities.length + activeGuide.rulesAndDonts.length})`,
                        },
                      ] as Array<{ id: GuideSectionFilter; label: string }>
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setSectionFilter(tab.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                          sectionFilter === tab.id
                            ? 'bg-[#13202C] text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Interactive Audio & Animated Video Player Mode */}
            {viewMode === 'video' && (
              <StaffGuideVideoPlayer guide={activeGuide} autoPlayOnMount={autoPlayVideo} />
            )}

            {/* Section 1: Icons & Buttons Guide */}
            {viewMode === 'written' && (sectionFilter === 'all' || sectionFilter === 'icons') && (
              <section className="space-y-3">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200 text-[#C86D24] flex items-center justify-center shrink-0">
                    <LayoutGrid className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="font-display text-sm sm:text-base font-bold text-[#13202C]">
                      1. شرح الأيقونات والأزرار في لوحة عملك
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      مكان كل أيقونة وكيفية استخدامها بشكل صحيح أثناء الشيفت
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {activeGuide.iconsGuide.map((item, idx) => (
                    <div
                      key={`${activeGuide.id}-icon-${idx}`}
                      className="bg-white rounded-xl border border-slate-200 p-4 hover:border-[#C86D24]/50 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span className="w-6 h-6 rounded-lg bg-amber-50 border border-amber-200 text-[#9A4E12] text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                            {idx + 1}
                          </span>
                          <div className="min-w-0">
                            <h5 className="text-xs sm:text-sm font-bold text-[#13202C] leading-snug">
                              {item.nameAr}
                            </h5>
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 mt-1">
                              <Compass className="w-3 h-3 text-[#C86D24] shrink-0" />
                              <span>{item.locationAr}</span>
                            </span>
                          </div>
                        </div>
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed mt-2.5 pt-2.5 border-t border-slate-100">
                        {item.usageAr}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Section 2: Daily Workflow */}
            {viewMode === 'written' && (sectionFilter === 'all' || sectionFilter === 'workflow') && (
              <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3.5">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-teal-50 border border-teal-200 text-[#0F766E] flex items-center justify-center shrink-0">
                    <ClipboardList className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="font-display text-sm sm:text-base font-bold text-[#13202C]">
                      2. طريقة العمل اليومية خطوة بخطوة
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      الترتيب العملي المعتمد من بداية استلام الشيفت حتى التسليم
                    </p>
                  </div>
                </div>

                <ol className="space-y-2.5">
                  {activeGuide.dailyWorkflow.map((step, idx) => (
                    <li
                      key={`${activeGuide.id}-step-${idx}`}
                      className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200/80"
                    >
                      <span className="w-6 h-6 rounded-full bg-[#0F766E] text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                        {idx + 1}
                      </span>
                      <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">{step}</p>
                    </li>
                  ))}
                </ol>
              </section>
            )}

            {/* Section 3 & 4: Responsibilities & Rules/Don'ts */}
            {viewMode === 'written' && (sectionFilter === 'all' || sectionFilter === 'rules') && (
              <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Core Responsibilities */}
                <div className="bg-emerald-50/70 rounded-2xl border border-emerald-200 p-4 sm:p-5 space-y-3">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                      <CheckCircle2 className="w-4 h-4" />
                    </div>
                    <h4 className="font-display text-sm sm:text-base font-bold text-emerald-950">
                      3. المسؤوليات الأساسية
                    </h4>
                  </div>
                  <ul className="space-y-2.5">
                    {activeGuide.responsibilities.map((resp, idx) => (
                      <li
                        key={`${activeGuide.id}-resp-${idx}`}
                        className="flex items-start gap-2 text-xs sm:text-sm text-emerald-950/90 leading-relaxed"
                      >
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        <span>{resp}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Strict Rules & Don'ts */}
                <div className="bg-rose-50/70 rounded-2xl border border-rose-200 p-4 sm:p-5 space-y-3">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-lg bg-rose-600 text-white flex items-center justify-center shrink-0">
                      <ShieldAlert className="w-4 h-4" />
                    </div>
                    <h4 className="font-display text-sm sm:text-base font-bold text-rose-950">
                      4. الضوابط والمحظورات الإدارية
                    </h4>
                  </div>
                  <ul className="space-y-2.5">
                    {activeGuide.rulesAndDonts.map((rule, idx) => (
                      <li
                        key={`${activeGuide.id}-rule-${idx}`}
                        className="flex items-start gap-2 text-xs sm:text-sm text-rose-950/90 leading-relaxed"
                      >
                        <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        <span>{rule}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </section>
            )}

            {/* Read & Video Acknowledgement Card */}
            {currentUser && (
              <div
                className={`rounded-2xl border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  myAck
                    ? 'bg-emerald-50 border-emerald-200'
                    : 'bg-white border-slate-200 shadow-2xs'
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      myAck
                        ? 'bg-emerald-600 text-white'
                        : 'bg-amber-50 border border-amber-200 text-[#C86D24]'
                    }`}
                  >
                    <BadgeCheck className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-xs sm:text-sm font-bold text-[#13202C]">
                      {myAck
                        ? 'تم تأكيد اطلاعك واستلامك لهذا الدليل ✓'
                        : 'تأكيد الاطلاع والاستلام الوظيفي'}
                    </h4>
                    <p className="text-[11px] sm:text-xs text-slate-600 mt-0.5 leading-relaxed">
                      {ackLoading ? (
                        'جارٍ التحقق من حالة التأكيد...'
                      ) : myAck ? (
                        <span className="inline-flex flex-wrap items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-emerald-700" />
                          <span>آخر تأكيد: {formatAckDateAr(myAck.acknowledgedAtIso)}</span>
                          {myAck.watchedVideo && (
                            <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-900 font-bold">
                              · شاهدت الشرح صوت وفيديو ✓
                            </span>
                          )}
                        </span>
                      ) : (
                        'اضغط على الزر لتسجيل إقرارك بالاطلاع على شرح الأيقونات وطريقة العمل والمسؤوليات لدى إدارة منصة سند.'
                      )}
                    </p>
                    {ackFeedback && (
                      <p className="text-[11px] font-bold text-emerald-800 mt-1">{ackFeedback}</p>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={ackSaving || ackLoading}
                  onClick={() => void handleConfirmAck()}
                  className={`inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                    myAck
                      ? 'bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-300'
                      : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
                  }`}
                >
                  {ackSaving ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <BadgeCheck className="w-4 h-4" />
                  )}
                  <span>
                    {ackSaving
                      ? 'جارٍ التسجيل...'
                      : myAck
                        ? 'تحديث تأكيد الاطلاع'
                        : 'أقرّ بأنني اطّلعت على دليل عملي ومسؤولياتي'}
                  </span>
                </button>
              </div>
            )}
          </main>
        </div>
        )}
      </div>
    </div>
  );
};

export interface StaffTrainingGuideButtonProps {
  initialGuideId: StaffGuideId;
  allowedGuideIds?: StaffGuideId[];
  canBrowseAllGuides?: boolean;
  variant?: 'light' | 'dark';
  label?: string;
}

export const StaffTrainingGuideButton: React.FC<StaffTrainingGuideButtonProps> = ({
  initialGuideId,
  allowedGuideIds,
  canBrowseAllGuides = false,
  variant = 'light',
  label = 'دليل العمل والشرح',
}) => {
  const [open, setOpen] = useState(false);

  const buttonClasses =
    variant === 'dark'
      ? 'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 border border-amber-400/35 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer'
      : 'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-200 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer';

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={buttonClasses}
        title="فتح دليل شرح الأيقونات وطريقة العمل والمسؤوليات"
      >
        <BookOpen className="w-3.5 h-3.5 shrink-0" />
        <span>{label}</span>
      </button>

      <StaffTrainingGuideModal
        open={open}
        onClose={() => setOpen(false)}
        initialGuideId={initialGuideId}
        allowedGuideIds={allowedGuideIds}
        canBrowseAllGuides={canBrowseAllGuides}
      />
    </>
  );
};
