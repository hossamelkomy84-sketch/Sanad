import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  Award,
  Car,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Headphones,
  LayoutGrid,
  MessageSquare,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Stethoscope,
  Store,
  Truck,
  UtensilsCrossed,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import type { ActivePage } from './StoreHeader';

interface TourSlide {
  id: string;
  tag: string;
  title: string;
  subtitle: string;
  narration: string;
  durationMs: number;
  accentBg: string;
  accentText: string;
  accentBar: string;
  icon: 'welcome' | 'shop' | 'services' | 'payment' | 'track';
  highlights: Array<{
    title: string;
    detail: string;
  }>;
  ctaLabel: string;
  ctaPage: ActivePage;
}

const CUSTOMER_TOUR_SLIDES: TourSlide[] = [
  {
    id: 'welcome',
    tag: 'سوبر آب مرسى مطروح',
    title: 'أهلاً بك في سند — كل احتياجاتك في تطبيق واحد',
    subtitle: 'من مقاضي بيتك ومطاعمك لمشاويرك وصيانة شقتك بخطوات بسيطة وتوصيل موثوق.',
    narration:
      'أهلاً بك في تطبيق سند، سوبر آب مرسى مطروح الأول. في مكان واحد تقدر تطلب مقاضي بيتك، ومطاعمك المفضلة، ومشاويرك، وصيانة بيتك، وكل خدماتك اليومية بسهولة وأمان.',
    durationMs: 6500,
    accentBg: 'from-[#13202C] via-[#1C3144] to-[#0F1B26]',
    accentText: 'text-[#F59E0B]',
    accentBar: 'bg-[#F59E0B]',
    icon: 'welcome',
    highlights: [
      { title: 'تطبيق واحد متكامل', detail: 'متجر + مطاعم + مشاوير + خدمات منزلية وطبية' },
      { title: 'إشراف محلي في مطروح', detail: 'فريق متابعة حقيقي يضمن الجودة والالتزام بالمواعيد' },
      { title: 'سريع وسهل الاستخدام', detail: 'اطلب في أقل من دقيقة وتابع طلبك خطوة بخطوة' },
    ],
    ctaLabel: 'ابدأ التسوق الآن',
    ctaPage: 'store',
  },
  {
    id: 'shop',
    tag: 'تسوق ومطاعم وحلويات',
    title: 'أكثر من 940 منتجاً وأشهر مطاعم مطروح',
    subtitle: 'سوبر ماركت، خضار وفاكهة، لحوم ودواجن، مشويات، حلويات، وأجهزة منزلية لحد باب البيت.',
    narration:
      'في متجر سند هتلاقي أكتر من تسعمية وأربعين منتج من السوبر ماركت والمطاعم والحلويات والملابس والأجهزة المنزلية. اختار اللي محتاجه، ضيفه للسلة، وهيوصلك طازج وسريع لحد باب بيتك أو شغلك.',
    durationMs: 6800,
    accentBg: 'from-[#2A1B12] via-[#3D2414] to-[#1A130E]',
    accentText: 'text-amber-300',
    accentBar: 'bg-[#C86D24]',
    icon: 'shop',
    highlights: [
      { title: 'المطاعم والمقاهي', detail: 'مشويات، بيتزا، كريب، كشري، وحلويات مطروح' },
      { title: 'بقالة وطازج يومياً', detail: 'خضار، فاكهة، ألبان، ومخبوزات طازجة بأسعار السوق' },
      { title: 'عروض وباقات توفير', detail: 'كراتين توفير وخصومات حصرية داخل التطبيق' },
    ],
    ctaLabel: 'تصفح المتجر والمطاعم',
    ctaPage: 'store',
  },
  {
    id: 'services',
    tag: 'جميع خدمات سند',
    title: 'أكثر من 15 خدمة يومية في متناول يدك',
    subtitle: 'مشاوير سند كار، فنيين وصيانة، عيادات وصيدليات، شقق ومصايف، ونقل عفش ومياه.',
    narration:
      'ومن قسم جميع خدمات سند، تقدر تحجز مشوار سند كار، أو تطلب فني صيانة وحرفي مضمون، أو تحجز دكتور وتمريض منزلي، وكمان شقق للإيجار، شواطئ، مغسلة، نقل عفش، وعربيات مياه.',
    durationMs: 7000,
    accentBg: 'from-[#0F2A26] via-[#133C36] to-[#0B1E1B]',
    accentText: 'text-emerald-300',
    accentBar: 'bg-emerald-400',
    icon: 'services',
    highlights: [
      { title: 'سند كار ومشاوير', detail: 'توصيل فوري داخل مطروح والسفر للمحافظات' },
      { title: 'صيانة وتنظيف ومغسلة', detail: 'سباكة، كهرباء، تكييف، نظافة منازل، ومغسلة بالاستلام' },
      { title: 'صحة وإسكان ومصيف', detail: 'عيادات، صيدلية، شقق مصيفية، وحجز شواطئ مطروح' },
    ],
    ctaLabel: 'استكشف جميع الخدمات',
    ctaPage: 'services_hub',
  },
  {
    id: 'payment',
    tag: 'دفع مرن وتقسيط مريح',
    title: 'ادفع بطريقتك — أو قسّط بدون فوائد كموظف',
    subtitle: 'كاش عند الاستلام، إنستا باي، محافظ إلكترونية، فيزا، أو تقسيط فوري لموظفي الشركات المتعاقدة.',
    narration:
      'الدفع في سند مرن ومريح؛ ادفع كاش عند الاستلام، أو إنستا باي، أو محفظة إلكترونية. ولو حضرتك موظف في شركة متعاقدة مع سند، وثّق حسابك وقسّط مشترياتك بدون فوائد وكمان ادفع بالـ QR جوه المحلات.',
    durationMs: 7200,
    accentBg: 'from-[#182235] via-[#223352] to-[#111927]',
    accentText: 'text-sky-300',
    accentBar: 'bg-sky-400',
    icon: 'payment',
    highlights: [
      { title: 'كاش أو تحويل فوري', detail: 'كاش عند الاستلام، إنستا باي، فودافون كاش، وفيزا' },
      { title: 'تقسيط بدون فوائد', detail: 'سقف ائتماني مخصص لموظفي الشركات والهيئات المتعاقدة' },
      { title: 'مسح QR في المحلات', detail: 'اشترِ مباشرة من أي شريك لسند واقسم الفاتورة بضغطة زر' },
    ],
    ctaLabel: 'توثيق حساب موظف',
    ctaPage: 'auth',
  },
  {
    id: 'track',
    tag: 'متابعة لحظية ومكافآت',
    title: 'تتبع طلبك لحظة بلحظة واكسب نقاط سند',
    subtitle: 'إشعارات فورية بكل خطوة، تواصل مباشر مع المندوب أو خدمة العملاء، ومكافآت على كل طلب وإحالة.',
    narration:
      'بعد تأكيد الطلب، هتتابع حالته لحظة بلحظة لحد ما يوصلك، وتقدر تتواصل مع خدمة العملاء في أي وقت، وكل طلب أو دعوة لصاحبك بتكسبك نقاط سند تقدر تستبدلها بخصومات. ابدأ تجربتك مع سند دلوقتي!',
    durationMs: 6800,
    accentBg: 'from-[#1C192E] via-[#2A2347] to-[#131121]',
    accentText: 'text-amber-300',
    accentBar: 'bg-[#F59E0B]',
    icon: 'track',
    highlights: [
      { title: 'متابعة فورية للطلب', detail: 'من لحظة التجهيز والتوصيل حتى الاستلام والتقييم' },
      { title: 'دعم بشري مباشر', detail: 'فريق خدمة عملاء جاهز لمساعدتك وحل أي استفسار' },
      { title: 'نقاط ومكافآت الإحالة', detail: 'اكسب +200 نقطة عند دعوة أصدقائك واستخدمها كخصم' },
    ],
    ctaLabel: 'ابدأ التسوق الآن',
    ctaPage: 'store',
  },
];

function pickArabicVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices || voices.length === 0) return null;
  const eg = voices.find((v) => v.lang.toLowerCase().startsWith('ar-eg'));
  if (eg) return eg;
  const sa = voices.find((v) => v.lang.toLowerCase().startsWith('ar-sa'));
  if (sa) return sa;
  return voices.find((v) => v.lang.toLowerCase().startsWith('ar')) || null;
}

function SlideIllustration({ icon }: { icon: TourSlide['icon'] }) {
  switch (icon) {
    case 'welcome':
      return (
        <div className="relative flex items-center justify-center w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-white/10 border border-white/15 shadow-lg">
          <Sparkles className="w-10 h-10 sm:w-12 sm:h-12 text-[#F59E0B]" />
          <span className="absolute -bottom-2 -left-2 w-8 h-8 rounded-xl bg-[#C86D24] text-white flex items-center justify-center shadow-md">
            <ShieldCheck className="w-4 h-4" />
          </span>
        </div>
      );
    case 'shop':
      return (
        <div className="relative flex items-center justify-center w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-white/10 border border-white/15 shadow-lg">
          <ShoppingBag className="w-10 h-10 sm:w-12 sm:h-12 text-amber-300" />
          <span className="absolute -bottom-2 -left-2 w-8 h-8 rounded-xl bg-[#C86D24] text-white flex items-center justify-center shadow-md">
            <UtensilsCrossed className="w-4 h-4" />
          </span>
        </div>
      );
    case 'services':
      return (
        <div className="relative flex items-center justify-center w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-white/10 border border-white/15 shadow-lg">
          <LayoutGrid className="w-10 h-10 sm:w-12 sm:h-12 text-emerald-300" />
          <span className="absolute -top-2 -right-2 w-7 h-7 rounded-lg bg-emerald-500 text-white flex items-center justify-center shadow-md">
            <Car className="w-3.5 h-3.5" />
          </span>
          <span className="absolute -bottom-2 -left-2 w-7 h-7 rounded-lg bg-[#C86D24] text-white flex items-center justify-center shadow-md">
            <Wrench className="w-3.5 h-3.5" />
          </span>
          <span className="absolute -bottom-2 -right-2 w-7 h-7 rounded-lg bg-sky-500 text-white flex items-center justify-center shadow-md">
            <Stethoscope className="w-3.5 h-3.5" />
          </span>
        </div>
      );
    case 'payment':
      return (
        <div className="relative flex items-center justify-center w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-white/10 border border-white/15 shadow-lg">
          <CreditCard className="w-10 h-10 sm:w-12 sm:h-12 text-sky-300" />
          <span className="absolute -bottom-2 -left-2 w-8 h-8 rounded-xl bg-emerald-500 text-white flex items-center justify-center shadow-md">
            <Store className="w-4 h-4" />
          </span>
        </div>
      );
    case 'track':
      return (
        <div className="relative flex items-center justify-center w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-white/10 border border-white/15 shadow-lg">
          <Truck className="w-10 h-10 sm:w-12 sm:h-12 text-amber-300" />
          <span className="absolute -top-2 -right-2 w-7 h-7 rounded-lg bg-amber-500 text-white flex items-center justify-center shadow-md">
            <Award className="w-3.5 h-3.5" />
          </span>
          <span className="absolute -bottom-2 -left-2 w-7 h-7 rounded-lg bg-emerald-500 text-white flex items-center justify-center shadow-md">
            <Headphones className="w-3.5 h-3.5" />
          </span>
        </div>
      );
  }
}

export interface CustomerQuickTourModalProps {
  open: boolean;
  onClose: () => void;
  onNavigate?: (page: ActivePage) => void;
}

export function CustomerQuickTourModal({
  open,
  onClose,
  onNavigate,
}: CustomerQuickTourModalProps) {
  const [slideIndex, setSlideIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);
  const [slideProgress, setSlideProgress] = useState(0);
  const [hasSpeechApi] = useState<boolean>(
    () => typeof window !== 'undefined' && 'speechSynthesis' in window
  );

  const runTokenRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const speechStartedRef = useRef(false);

  const totalSlides = CUSTOMER_TOUR_SLIDES.length;
  const activeSlide = CUSTOMER_TOUR_SLIDES[slideIndex] || CUSTOMER_TOUR_SLIDES[0];

  const stopPlaybackMedia = useCallback(() => {
    runTokenRef.current += 1;
    speechStartedRef.current = false;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore browser speech synthesis cancellation quirks
      }
    }
  }, []);

  // Reset to first slide whenever modal opens
  useEffect(() => {
    if (open) {
      setSlideIndex(0);
      setIsPlaying(true);
      setSlideProgress(0);
    } else {
      stopPlaybackMedia();
    }
  }, [open, stopPlaybackMedia]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopPlaybackMedia();
    };
  }, [stopPlaybackMedia]);

  // Keyboard navigation (Escape to close, arrows to step, Space to play/pause)
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft') {
        // RTL: ArrowLeft goes to next slide
        setSlideIndex((prev) => Math.min(totalSlides - 1, prev + 1));
      } else if (e.key === 'ArrowRight') {
        setSlideIndex((prev) => Math.max(0, prev - 1));
      } else if (e.key === ' ') {
        e.preventDefault();
        setIsPlaying((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose, totalSlides]);

  // Playback loop (Web Speech narration + graceful visual timer fallback)
  useEffect(() => {
    if (!open) return;
    stopPlaybackMedia();

    if (!isPlaying) {
      return;
    }

    const token = runTokenRef.current;
    const durationMs = activeSlide.durationMs;
    const startedAt = performance.now();
    setSlideProgress(0);

    const advanceOrFinish = () => {
      if (runTokenRef.current !== token) return;
      setSlideProgress(100);
      if (slideIndex < totalSlides - 1) {
        setSlideIndex((prev) => prev + 1);
      } else {
        setIsPlaying(false);
      }
    };

    const tickProgress = (now: number) => {
      if (runTokenRef.current !== token) return;
      const elapsed = now - startedAt;
      const pct = Math.min(99, (elapsed / durationMs) * 100);
      setSlideProgress(pct);
      if (elapsed < durationMs) {
        rafRef.current = window.requestAnimationFrame(tickProgress);
      }
    };
    rafRef.current = window.requestAnimationFrame(tickProgress);

    const canSpeak = hasSpeechApi && !isMuted;
    if (canSpeak) {
      try {
        const utterance = new SpeechSynthesisUtterance(activeSlide.narration);
        utterance.lang = 'ar-EG';
        utterance.rate = 1.02;
        const arVoice = pickArabicVoice();
        if (arVoice) {
          utterance.voice = arVoice;
        }
        utterance.onstart = () => {
          if (runTokenRef.current !== token) return;
          speechStartedRef.current = true;
        };
        utterance.onend = () => {
          if (runTokenRef.current !== token) return;
          // Give brief visual breathing room before next slide
          timerRef.current = window.setTimeout(advanceOrFinish, 450);
        };
        utterance.onerror = () => {
          if (runTokenRef.current !== token) return;
          const remaining = Math.max(1200, durationMs - (performance.now() - startedAt));
          timerRef.current = window.setTimeout(advanceOrFinish, remaining);
        };
        window.speechSynthesis.speak(utterance);

        // Safety fallback if browser silently blocks autoplay speech without firing onstart/onerror
        timerRef.current = window.setTimeout(() => {
          if (runTokenRef.current !== token) return;
          if (!speechStartedRef.current) {
            advanceOrFinish();
          }
        }, durationMs + 1200);
      } catch {
        timerRef.current = window.setTimeout(advanceOrFinish, durationMs);
      }
    } else {
      timerRef.current = window.setTimeout(advanceOrFinish, durationMs);
    }

    return () => {
      stopPlaybackMedia();
    };
  }, [open, isPlaying, isMuted, slideIndex, activeSlide, hasSpeechApi, totalSlides, stopPlaybackMedia]);

  const handleTogglePlay = () => {
    if (!isPlaying && slideIndex === totalSlides - 1 && slideProgress >= 99) {
      setSlideIndex(0);
      setSlideProgress(0);
      setIsPlaying(true);
      return;
    }
    setIsPlaying((prev) => !prev);
  };

  const handleReplay = () => {
    stopPlaybackMedia();
    setSlideIndex(0);
    setSlideProgress(0);
    setIsPlaying(true);
  };

  const handleStep = (nextIndex: number) => {
    const bounded = Math.max(0, Math.min(totalSlides - 1, nextIndex));
    setSlideIndex(bounded);
    setSlideProgress(0);
  };

  const handleNavigateCta = (page: ActivePage) => {
    stopPlaybackMedia();
    onClose();
    if (onNavigate) {
      onNavigate(page);
    }
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-[120] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
          dir="rtl"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ duration: 0.22 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden my-auto"
            role="dialog"
            aria-modal="true"
            aria-label="جولة سريعة: كيف تطلب من سند في 30 ثانية"
          >
            {/* Top Modal Header */}
            <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 bg-[#13202C] text-white border-b border-white/10">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-[#C86D24] text-white flex items-center justify-center shrink-0 shadow-xs">
                  <Play className="w-4 h-4 fill-current" />
                </span>
                <div className="min-w-0">
                  <h2 className="font-display text-sm sm:text-base font-extrabold truncate">
                    كيف تطلب من سند؟ — جولة سريعة في 30 ثانية
                  </h2>
                  <p className="text-[11px] text-slate-300 truncate">
                    عرض مرئي تفاعلي مع تعليق صوتي اختياري لأهم مميزات التطبيق
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="إغلاق الجولة السريعة"
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Interactive Video-Like Stage */}
            <div className={`relative bg-gradient-to-br ${activeSlide.accentBg} text-white transition-colors duration-500`}>
              {/* Top 5-Segment Progress Bar (Instagram/Story style) */}
              <div className="px-4 sm:px-6 pt-3.5 flex items-center gap-1.5">
                {CUSTOMER_TOUR_SLIDES.map((slide, idx) => {
                  const fillWidth =
                    idx < slideIndex ? 100 : idx === slideIndex ? slideProgress : 0;
                  return (
                    <button
                      key={slide.id}
                      type="button"
                      onClick={() => handleStep(idx)}
                      aria-label={`الانتقال إلى الشريحة ${idx + 1}: ${slide.tag}`}
                      className="flex-1 h-1.5 rounded-full bg-white/20 overflow-hidden cursor-pointer hover:bg-white/30 transition-colors"
                    >
                      <div
                        className={`h-full ${activeSlide.accentBar} transition-[width] duration-150`}
                        style={{ width: `${fillWidth}%` }}
                      />
                    </button>
                  );
                })}
              </div>

              {/* Animated Slide Content */}
              <div className="px-4 sm:px-7 py-5 sm:py-7 min-h-[300px] sm:min-h-[330px] flex flex-col justify-between">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={activeSlide.id}
                    initial={{ opacity: 0, x: -16 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 16 }}
                    transition={{ duration: 0.28 }}
                    className="space-y-5"
                  >
                    {/* Header Row: Illustration + Headline */}
                    <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                      <SlideIllustration icon={activeSlide.icon} />
                      <div className="flex-1 min-w-0 space-y-1.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`text-[11px] font-extrabold tracking-wide ${activeSlide.accentText}`}>
                            {activeSlide.tag}
                          </span>
                          <span className="text-[11px] font-mono-nums text-white/60">
                            {slideIndex + 1} / {totalSlides}
                          </span>
                        </div>
                        <h3 className="font-display text-lg sm:text-2xl font-extrabold leading-snug text-white">
                          {activeSlide.title}
                        </h3>
                        <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                          {activeSlide.subtitle}
                        </p>
                      </div>
                    </div>

                    {/* 3 Clean Architectural Feature Cards */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {activeSlide.highlights.map((item) => (
                        <div
                          key={item.title}
                          className="rounded-xl bg-white/8 border border-white/12 p-3 backdrop-blur-xs"
                        >
                          <div className="flex items-center gap-1.5 mb-1">
                            <CheckCircle2 className={`w-3.5 h-3.5 shrink-0 ${activeSlide.accentText}`} />
                            <p className="text-xs font-extrabold text-white">{item.title}</p>
                          </div>
                          <p className="text-[11px] text-slate-200/90 leading-relaxed">
                            {item.detail}
                          </p>
                        </div>
                      ))}
                    </div>
                  </motion.div>
                </AnimatePresence>

                {/* Synchronized Narration Caption Strip */}
                {showCaptions && (
                  <div className="mt-4 rounded-xl bg-black/35 border border-white/10 px-3.5 py-2.5">
                    <p className="text-xs text-slate-100 leading-relaxed text-center">
                      {activeSlide.narration}
                    </p>
                  </div>
                )}
              </div>

              {/* Player Controls Bar */}
              <div className="px-4 sm:px-6 py-3 bg-black/30 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
                {/* Transport Controls */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleTogglePlay}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#C86D24] hover:bg-[#AE5D1D] text-white text-xs font-extrabold transition-colors cursor-pointer"
                  >
                    {isPlaying ? (
                      <>
                        <Pause className="w-3.5 h-3.5" />
                        <span>إيقاف</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>{slideIndex === totalSlides - 1 && slideProgress >= 99 ? 'إعادة' : 'تشغيل'}</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleStep(slideIndex - 1)}
                    disabled={slideIndex === 0}
                    aria-label="الشريحة السابقة"
                    className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-35 text-white transition-colors cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleStep(slideIndex + 1)}
                    disabled={slideIndex === totalSlides - 1}
                    aria-label="الشريحة التالية"
                    className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-35 text-white transition-colors cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={handleReplay}
                    aria-label="إعادة الجولة من البداية"
                    title="إعادة الجولة من البداية"
                    className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Audio & Captions Controls */}
                <div className="flex items-center gap-1.5">
                  {hasSpeechApi && (
                    <button
                      type="button"
                      onClick={() => setIsMuted((prev) => !prev)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                        isMuted
                          ? 'bg-white/10 text-slate-300 hover:bg-white/20'
                          : 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/30 hover:bg-emerald-500/30'
                      }`}
                    >
                      {isMuted ? (
                        <>
                          <VolumeX className="w-3.5 h-3.5" />
                          <span>صامت</span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="w-3.5 h-3.5" />
                          <span>صوت مفعل</span>
                        </>
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowCaptions((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      showCaptions
                        ? 'bg-white/20 text-white'
                        : 'bg-white/10 text-slate-300 hover:bg-white/20'
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">النص</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Direct Action Footer */}
            <div className="px-4 sm:px-6 py-3.5 bg-[#FAFAF8] border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleNavigateCta('store')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#13202C] hover:bg-[#1E3245] text-white text-xs font-extrabold transition-colors cursor-pointer"
                >
                  <ShoppingBag className="w-3.5 h-3.5 text-[#F59E0B]" />
                  <span>ابدأ التسوق</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleNavigateCta('services_hub')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-amber-50 text-[#13202C] border border-slate-200 hover:border-[#C86D24] text-xs font-extrabold transition-colors cursor-pointer"
                >
                  <LayoutGrid className="w-3.5 h-3.5 text-[#C86D24]" />
                  <span>جميع الخدمات</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleNavigateCta('auth')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-extrabold transition-colors cursor-pointer"
                >
                  <CreditCard className="w-3.5 h-3.5 text-emerald-600" />
                  <span>توثيق موظف للتقسيط</span>
                </button>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="text-xs font-bold text-slate-500 hover:text-[#13202C] self-end sm:self-center cursor-pointer"
              >
                إغلاق الجولة
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}

export interface CustomerQuickTourButtonProps {
  variant?: 'sidebar' | 'header';
  onNavigate?: (page: ActivePage) => void;
  onAfterNavigate?: () => void;
}

export function CustomerQuickTourButton({
  variant = 'sidebar',
  onNavigate,
  onAfterNavigate,
}: CustomerQuickTourButtonProps) {
  const [open, setOpen] = useState(false);

  const handleNavigate = (page: ActivePage) => {
    if (onNavigate) onNavigate(page);
    if (onAfterNavigate) onAfterNavigate();
  };

  return (
    <>
      {variant === 'header' ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="كيف تطلب من سند؟ جولة سريعة في 30 ثانية"
          title="كيف تطلب من سند؟ (جولة 30 ثانية)"
          className="inline-flex items-center gap-1.5 h-9 px-2.5 text-xs font-extrabold text-[#13202C] bg-amber-50 hover:bg-amber-100 border border-amber-200/90 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Play className="w-3.5 h-3.5 text-[#C86D24] fill-current shrink-0" />
          <span className="hidden xl:inline">كيف تستخدم سند؟</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="w-full inline-flex items-center justify-between gap-2 px-3 py-2.5 text-xs font-extrabold rounded-xl transition-colors cursor-pointer border bg-gradient-to-l from-[#13202C] to-[#1E3346] text-white border-[#13202C] hover:brightness-110 shadow-xs"
        >
          <span className="inline-flex items-center gap-2 min-w-0">
            <span className="w-5 h-5 rounded-md bg-[#C86D24] text-white inline-flex items-center justify-center shrink-0">
              <Play className="w-3 h-3 fill-current" />
            </span>
            <span className="truncate">كيف تطلب من سند؟</span>
          </span>
          <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-white/15 text-[#F59E0B] leading-none shrink-0">
            30 ثانية
          </span>
        </button>
      )}

      <CustomerQuickTourModal
        open={open}
        onClose={() => setOpen(false)}
        onNavigate={handleNavigate}
      />
    </>
  );
}
