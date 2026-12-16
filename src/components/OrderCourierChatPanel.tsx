import React, { useEffect, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
} from 'firebase/firestore';
import {
  AlertCircle,
  Loader2,
  MessageSquare,
  Phone,
  Send,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { OrderChatSenderRole, OrderCourierMessage } from '../types';

interface OrderCourierChatPanelProps {
  orderId: string;
  orderNumber: string;
  currentUid: string;
  currentName: string;
  currentRole: OrderChatSenderRole;
  peerLabel: string;
  peerPhone?: string;
  onClose?: () => void;
}

const CUSTOMER_QUICK_MESSAGES = [
  'فينك دلوقتي؟',
  'أنا مستنيك قدام العنوان',
  'اتصل بيّ لما توصل',
  'شكراً لك، في انتظارك',
];

const COURIER_QUICK_MESSAGES = [
  'أنا في الطريق إليك الآن',
  'باقي 5 دقائق وأوصل',
  'وصلت عند العنوان الآن',
  'اتصلت بيك، يرجى الرد',
];

function formatMessageTimeAr(ts: unknown): string {
  const date = (ts as { toDate?: () => Date } | null | undefined)?.toDate?.();
  if (!date) return 'الآن';
  return date.toLocaleTimeString('ar-EG', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getRoleBadgeAr(role: OrderChatSenderRole): string {
  if (role === 'courier') return 'الدليفري';
  if (role === 'supervisor') return 'المشرف';
  return 'العميل';
}

export function OrderCourierChatPanel({
  orderId,
  orderNumber,
  currentUid,
  currentName,
  currentRole,
  peerLabel,
  peerPhone,
  onClose,
}: OrderCourierChatPanelProps) {
  const [messages, setMessages] = useState<OrderCourierMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const listEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setLoading(true);
    setErrorMsg(null);
    const q = query(
      collection(db, 'orders', orderId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(60)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: OrderCourierMessage[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<OrderCourierMessage, 'id'>),
        }));
        setMessages(list);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        setErrorMsg('تعذر تحميل الرسائل حالياً.');
        handleFirestoreError(err, OperationType.LIST, `orders/${orderId}/messages`);
      }
    );
    return () => unsub();
  }, [orderId]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length]);

  async function sendText(rawText: string) {
    const clean = rawText.trim().slice(0, 400);
    if (!clean || sending) return;
    setSending(true);
    setErrorMsg(null);
    try {
      await addDoc(collection(db, 'orders', orderId, 'messages'), {
        orderId,
        senderUid: currentUid,
        senderName: (currentName || getRoleBadgeAr(currentRole)).slice(0, 120),
        senderRole: currentRole,
        text: clean,
        createdAt: serverTimestamp(),
      });
      setDraft('');
    } catch (err) {
      setErrorMsg('تعذر إرسال الرسالة. تأكد من الاتصال وحاول مرة أخرى.');
      handleFirestoreError(err, OperationType.CREATE, `orders/${orderId}/messages`);
    } finally {
      setSending(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void sendText(draft);
  }

  const quickChips =
    currentRole === 'courier' ? COURIER_QUICK_MESSAGES : CUSTOMER_QUICK_MESSAGES;

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-2xs">
      {/* Chat Header */}
      <div className="px-3.5 py-2.5 bg-[#13202C] text-white flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-[#C86D24]/25 text-amber-300 flex items-center justify-center shrink-0">
            <MessageSquare className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-extrabold truncate">
              محادثة مباشرة مع {peerLabel}
            </div>
            <div className="text-[10px] text-slate-300 font-mono-nums">
              طلب رقم {orderNumber} · فورية ومباشرة
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {peerPhone && (
            <a
              href={`tel:${peerPhone}`}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold transition-colors"
            >
              <Phone className="w-3.5 h-3.5" />
              <span>اتصال</span>
            </a>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق المحادثة"
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Messages Stream */}
      <div className="max-h-60 overflow-y-auto p-3 space-y-2.5 bg-[#F8F9FA]">
        {loading ? (
          <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-[#C86D24]" />
            <span>جاري تحميل المحادثة...</span>
          </div>
        ) : messages.length === 0 ? (
          <div className="py-5 text-center space-y-1">
            <p className="text-xs font-bold text-[#13202C]">
              لا توجد رسائل بعد على هذا الطلب
            </p>
            <p className="text-[11px] text-slate-500">
              يمكنك إرسال رسالة سريعة أو كتابة أي ملاحظة لمساعدة التسليم بسرعة.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isMine = msg.senderUid === currentUid;
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isMine ? 'items-start' : 'items-end'}`}
              >
                <div
                  className={`max-w-[85%] rounded-xl px-3 py-2 text-xs leading-relaxed shadow-2xs ${
                    isMine
                      ? 'bg-[#C86D24] text-white rounded-tr-xs'
                      : 'bg-white border border-slate-200 text-[#13202C] rounded-tl-xs'
                  }`}
                >
                  <div
                    className={`text-[10px] font-bold mb-0.5 ${
                      isMine ? 'text-amber-100' : 'text-slate-500'
                    }`}
                  >
                    {isMine ? 'أنت' : `${msg.senderName} (${getRoleBadgeAr(msg.senderRole)})`}
                  </div>
                  <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                  <div
                    className={`text-[10px] mt-1 font-mono-nums ${
                      isMine ? 'text-amber-100/90' : 'text-slate-400'
                    }`}
                  >
                    {formatMessageTimeAr(msg.createdAt)}
                  </div>
                </div>
              </div>
            );
          })
        )}
        <div ref={listEndRef} />
      </div>

      {/* Quick Reply Chips */}
      <div className="px-3 py-2 bg-white border-t border-slate-100 flex flex-wrap gap-1.5">
        {quickChips.map((chip) => (
          <button
            key={chip}
            type="button"
            disabled={sending}
            onClick={() => void sendText(chip)}
            className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-[#9A4E12] text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50"
          >
            {chip}
          </button>
        ))}
      </div>

      {/* Error */}
      {errorMsg && (
        <div className="px-3 py-1.5 bg-rose-50 border-t border-rose-200 text-rose-800 text-[11px] font-semibold flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Message Input */}
      <form
        onSubmit={handleSubmit}
        className="p-2.5 bg-white border-t border-slate-200 flex items-center gap-2"
      >
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={400}
          placeholder={
            currentRole === 'courier'
              ? 'اكتب رسالة للعميل...'
              : 'اكتب رسالة لمندوب الدليفري...'
          }
          className="flex-1 min-w-0 px-3 py-2 text-xs bg-[#F8F9FA] border border-slate-200 rounded-lg focus:outline-none focus:border-[#C86D24] focus:bg-white"
        />
        <button
          type="submit"
          disabled={sending || !draft.trim()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#13202C] hover:bg-[#C86D24] text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 shrink-0"
        >
          {sending ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Send className="w-3.5 h-3.5" />
          )}
          <span>إرسال</span>
        </button>
      </form>
    </div>
  );
}
