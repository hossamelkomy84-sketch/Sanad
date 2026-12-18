import { motion, useReducedMotion } from 'motion/react';
import {
  Bike,
  Car,
  ChefHat,
  ClipboardList,
  Droplets,
  HeartPulse,
  Home,
  MapPin,
  Shirt,
  Sparkles,
  Store,
  Truck,
  Wrench,
  XCircle,
} from 'lucide-react';
import type {
  ResolvedServiceJourney,
  ServiceProgressAccent,
  ServiceStepIconKey,
} from '../utils/serviceProgressMap';

interface ServiceProgressMapStepperProps {
  journey: ResolvedServiceJourney;
  /** Compact mode for floating mobile notification toasts; card mode for full tracking views */
  variant?: 'toast' | 'card';
  /** Optional override to hide the top headline strip when the parent already displays it */
  showStageBanner?: boolean;
}

const ACCENT_STYLES: Record<
  ServiceProgressAccent,
  {
    railFill: string;
    activeNodeBg: string;
    activeRing: string;
    activeText: string;
    bannerBg: string;
    bannerText: string;
  }
> = {
  amber: {
    railFill: 'bg-gradient-to-l from-emerald-500 to-[#C86D24]',
    activeNodeBg: 'bg-[#C86D24] text-white border-[#C86D24]',
    activeRing: 'bg-[#C86D24]/30',
    activeText: 'text-[#B45309]',
    bannerBg: 'bg-amber-50/90 border-amber-200/80',
    bannerText: 'text-[#92400E]',
  },
  sky: {
    railFill: 'bg-gradient-to-l from-emerald-500 to-[#0369A1]',
    activeNodeBg: 'bg-[#0369A1] text-white border-[#0369A1]',
    activeRing: 'bg-sky-500/30',
    activeText: 'text-[#0369A1]',
    bannerBg: 'bg-sky-50/90 border-sky-200/80',
    bannerText: 'text-[#075985]',
  },
  emerald: {
    railFill: 'bg-gradient-to-l from-emerald-500 to-emerald-600',
    activeNodeBg: 'bg-emerald-600 text-white border-emerald-600',
    activeRing: 'bg-emerald-500/30',
    activeText: 'text-emerald-700',
    bannerBg: 'bg-emerald-50/90 border-emerald-200/80',
    bannerText: 'text-emerald-800',
  },
  indigo: {
    railFill: 'bg-gradient-to-l from-emerald-500 to-indigo-600',
    activeNodeBg: 'bg-indigo-600 text-white border-indigo-600',
    activeRing: 'bg-indigo-500/30',
    activeText: 'text-indigo-700',
    bannerBg: 'bg-indigo-50/90 border-indigo-200/80',
    bannerText: 'text-indigo-800',
  },
  teal: {
    railFill: 'bg-gradient-to-l from-emerald-500 to-[#0F766E]',
    activeNodeBg: 'bg-[#0F766E] text-white border-[#0F766E]',
    activeRing: 'bg-teal-500/30',
    activeText: 'text-[#0F766E]',
    bannerBg: 'bg-teal-50/90 border-teal-200/80',
    bannerText: 'text-[#115E59]',
  },
};

function renderStepIcon(icon: ServiceStepIconKey, className: string) {
  switch (icon) {
    case 'receipt':
      return <ClipboardList className={className} />;
    case 'chef':
      return <ChefHat className={className} />;
    case 'store':
      return <Store className={className} />;
    case 'bike':
      return <Bike className={className} />;
    case 'truck':
      return <Truck className={className} />;
    case 'droplets':
      return <Droplets className={className} />;
    case 'car':
      return <Car className={className} />;
    case 'wrench':
      return <Wrench className={className} />;
    case 'heart':
      return <HeartPulse className={className} />;
    case 'sparkles':
      return <Sparkles className={className} />;
    case 'shirt':
      return <Shirt className={className} />;
    case 'home':
      return <Home className={className} />;
    case 'map_pin':
      return <MapPin className={className} />;
    case 'check':
    default:
      return <AnimatedCheckSvg className={className} instant />;
  }
}

function AnimatedCheckSvg({
  className,
  delay = 0,
  instant = false,
}: {
  className?: string;
  delay?: number;
  instant?: boolean;
}) {
  const prefersReduced = useReducedMotion();
  const skipAnim = Boolean(prefersReduced || instant);

  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      className={className || 'w-3.5 h-3.5'}
      aria-hidden="true"
    >
      <motion.path
        d="M4.5 10.5L8.2 14.2L15.8 6.4"
        stroke="currentColor"
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={skipAnim ? { pathLength: 1, opacity: 1 } : { pathLength: 0, opacity: 0.4 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={
          skipAnim
            ? { duration: 0 }
            : {
                duration: 0.42,
                delay,
                ease: [0.22, 1, 0.36, 1],
              }
        }
      />
    </svg>
  );
}

/**
 * Unified animated RTL visual step-map stepper for Sanad customer notifications & tracking views.
 * - Completed steps animate an SVG checkmark draw-in with a subtle spring scale.
 * - The active step displays a pulsing sonar ring + domain-specific moving icon.
 * - Uses GPU compositor-only properties (transform, opacity) and honors prefers-reduced-motion.
 */
export function ServiceProgressMapStepper({
  journey,
  variant = 'toast',
  showStageBanner = true,
}: ServiceProgressMapStepperProps) {
  const prefersReduced = useReducedMotion();
  const accent = ACCENT_STYLES[journey.accent];

  if (journey.isCancelled) {
    return (
      <div
        dir="rtl"
        className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700"
      >
        <XCircle className="w-4 h-4 shrink-0" />
        <span>تم إلغاء هذا الطلب</span>
      </div>
    );
  }

  const totalSteps = journey.steps.length;
  const maxIdx = Math.max(1, totalSteps - 1);
  const progressRatio = journey.isCompleted
    ? 1
    : Math.max(0, Math.min(1, journey.currentIndex / maxIdx));

  const isToast = variant === 'toast';
  const nodeSizeClass = isToast ? 'w-6 h-6' : 'w-8 h-8';
  const iconSizeClass = isToast ? 'w-3 h-3' : 'w-4 h-4';
  const railTopClass = isToast ? 'top-[11px]' : 'top-[15px]';

  return (
    <div dir="rtl" className={isToast ? 'space-y-2' : 'space-y-3'}>
      {/* Current Step Stage Headline (Clean Unboxed Typographic Row) */}
      {showStageBanner && (
        <div
          className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 ${accent.bannerBg}`}
        >
          <span
            className={`text-[11px] sm:text-xs font-extrabold leading-snug truncate ${accent.bannerText}`}
          >
            {journey.currentTitle}
          </span>
          <span className="text-[10px] font-mono-nums font-bold text-slate-600 shrink-0">
            {journey.isCompleted
              ? `${totalSteps}/${totalSteps}`
              : `${journey.currentIndex + 1}/${totalSteps}`}
          </span>
        </div>
      )}

      {/* Visual Horizontal Journey Map (RTL right-to-left progression) */}
      <div className="relative pt-0.5 pb-0.5">
        {/* Background Rail connecting node centers */}
        <div
          className={`absolute ${railTopClass} left-3 right-3 h-[3px] rounded-full bg-slate-200 overflow-hidden`}
          aria-hidden="true"
        >
          <motion.div
            className={`h-full w-full origin-right rounded-full ${accent.railFill}`}
            initial={prefersReduced ? { scaleX: progressRatio } : { scaleX: 0 }}
            animate={{ scaleX: progressRatio }}
            transition={
              prefersReduced
                ? { duration: 0 }
                : { duration: 0.65, ease: [0.22, 1, 0.36, 1] }
            }
          />
        </div>

        {/* Step Nodes */}
        <div
          className="relative grid gap-1"
          style={{ gridTemplateColumns: `repeat(${totalSteps}, minmax(0, 1fr))` }}
        >
          {journey.steps.map((step, idx) => {
            const isDone = journey.isCompleted || idx < journey.currentIndex;
            const isActive = !journey.isCompleted && idx === journey.currentIndex;

            return (
              <div key={step.id} className="flex flex-col items-center text-center min-w-0">
                <div className="relative flex items-center justify-center">
                  {/* Subtle sonar ripple on current active step */}
                  {isActive && !prefersReduced && (
                    <motion.span
                      aria-hidden="true"
                      className={`absolute inset-0 rounded-full ${accent.activeRing}`}
                      initial={{ scale: 1, opacity: 0.7 }}
                      animate={{ scale: [1, 1.65, 1.65], opacity: [0.65, 0, 0] }}
                      transition={{
                        duration: 1.8,
                        repeat: Infinity,
                        ease: 'easeOut',
                      }}
                    />
                  )}

                  {/* Step Circle Node */}
                  <motion.div
                    initial={
                      prefersReduced
                        ? false
                        : isDone || isActive
                          ? { scale: 0.72, opacity: 0.5 }
                          : false
                    }
                    animate={{ scale: 1, opacity: 1 }}
                    transition={
                      prefersReduced
                        ? { duration: 0 }
                        : {
                            type: 'spring',
                            stiffness: 380,
                            damping: 22,
                            delay: Math.min(idx * 0.06, 0.3),
                          }
                    }
                    className={`relative z-10 ${nodeSizeClass} rounded-full border-2 flex items-center justify-center shadow-xs transition-colors ${
                      isDone
                        ? 'bg-emerald-500 border-emerald-500 text-white'
                        : isActive
                          ? `${accent.activeNodeBg} shadow-sm`
                          : 'bg-white border-slate-300 text-slate-400'
                    }`}
                  >
                    {isDone ? (
                      <AnimatedCheckSvg
                        className={iconSizeClass}
                        delay={Math.min(0.1 + idx * 0.08, 0.45)}
                      />
                    ) : isActive ? (
                      <motion.span
                        className="flex items-center justify-center"
                        animate={prefersReduced ? undefined : { y: [0, -1.5, 0] }}
                        transition={
                          prefersReduced
                            ? undefined
                            : { duration: 1.4, repeat: Infinity, ease: 'easeInOut' }
                        }
                      >
                        {renderStepIcon(step.icon, iconSizeClass)}
                      </motion.span>
                    ) : (
                      <span className="w-1.5 h-1.5 rounded-full bg-slate-300" />
                    )}
                  </motion.div>
                </div>

                {/* Concise Step Label */}
                <span
                  className={`mt-1 w-full truncate px-0.5 leading-tight ${
                    isToast ? 'text-[9px] sm:text-[10px]' : 'text-[10px] sm:text-[11px]'
                  } ${
                    isDone
                      ? 'font-bold text-emerald-700'
                      : isActive
                        ? `font-extrabold ${accent.activeText}`
                        : 'font-medium text-slate-400'
                  }`}
                  title={step.shortLabel}
                >
                  {step.shortLabel}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
