import { motion, useReducedMotion } from 'motion/react';
import { SANAD_LOGO_URL } from '../data/catalogData';

interface SanadAnimatedLoaderProps {
  compact?: boolean;
}

export function SanadAnimatedLoader({ compact = false }: SanadAnimatedLoaderProps) {
  const prefersReducedMotion = useReducedMotion();

  return (
    <div
      dir="rtl"
      role="status"
      aria-label="جاري التحميل"
      className={
        compact
          ? 'w-full py-10 flex flex-col items-center justify-center gap-4 px-4 select-none'
          : 'min-h-[100dvh] w-full flex flex-col items-center justify-center gap-5 px-4 bg-gradient-to-b from-[#F8F9FA] via-[#F4F5F6] to-[#EFECE6] select-none overflow-hidden'
      }
    >
      {/* Orbital Crest + Breathing Sanad Emblem */}
      <div
        className={`relative flex items-center justify-center ${
          compact ? 'w-40 h-40' : 'w-52 h-52'
        }`}
      >
        {/* Warm Breathing Halo */}
        <motion.div
          aria-hidden="true"
          animate={
            prefersReducedMotion
              ? { opacity: 0.25 }
              : {
                  opacity: [0.18, 0.45, 0.18],
                  scale: [0.85, 1.12, 0.85],
                }
          }
          transition={{
            duration: 2.2,
            repeat: prefersReducedMotion ? 0 : Infinity,
            ease: 'easeInOut',
          }}
          className="pointer-events-none absolute inset-5 rounded-full bg-gradient-to-tr from-[#C86D24]/30 via-[#F59E0B]/35 to-[#EA8C1E]/20 blur-2xl"
        />

        {/* Outer Rotating Golden Orbital Arc */}
        <motion.svg
          aria-hidden="true"
          viewBox="0 0 180 180"
          animate={prefersReducedMotion ? undefined : { rotate: 360 }}
          transition={{ duration: 2.1, repeat: Infinity, ease: 'linear' }}
          className="pointer-events-none absolute inset-0 w-full h-full"
        >
          <defs>
            <linearGradient id="sanadLoaderGoldArc" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#F59E0B" />
              <stop offset="55%" stopColor="#C86D24" />
              <stop offset="100%" stopColor="#D97706" stopOpacity="0.08" />
            </linearGradient>
          </defs>
          <circle
            cx="90"
            cy="90"
            r="82"
            fill="none"
            stroke="#13202C"
            strokeOpacity="0.07"
            strokeWidth="2.5"
          />
          <circle
            cx="90"
            cy="90"
            r="82"
            fill="none"
            stroke="url(#sanadLoaderGoldArc)"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeDasharray="135 385"
          />
        </motion.svg>

        {/* Inner Counter-Rotating Navy Accent Arc */}
        {!prefersReducedMotion && (
          <motion.svg
            aria-hidden="true"
            viewBox="0 0 160 160"
            animate={{ rotate: -360 }}
            transition={{ duration: 3.2, repeat: Infinity, ease: 'linear' }}
            className="pointer-events-none absolute inset-3 w-[calc(100%-24px)] h-[calc(100%-24px)]"
          >
            <circle
              cx="80"
              cy="80"
              r="72"
              fill="none"
              stroke="#13202C"
              strokeOpacity="0.28"
              strokeWidth="2"
              strokeLinecap="round"
              strokeDasharray="55 170 25 205"
            />
          </motion.svg>
        )}

        {/* Sanad Emblem Card with Gentle Pulse & Metallic Shimmer */}
        <motion.div
          animate={
            prefersReducedMotion
              ? undefined
              : {
                  scale: [0.96, 1.03, 0.96],
                  y: [0, -2.5, 0],
                }
          }
          transition={{
            duration: 2.2,
            repeat: Infinity,
            ease: 'easeInOut',
          }}
          className={`relative z-10 overflow-hidden rounded-2xl bg-white sanad-light-surface border border-amber-200/75 shadow-[0_14px_34px_-12px_rgba(200,109,36,0.28)] flex items-center justify-center ${
            compact ? 'w-24 h-16 px-2.5 py-1.5' : 'w-32 h-20 px-3.5 py-2'
          }`}
        >
          <img
            src={SANAD_LOGO_URL}
            alt="شعار سند"
            referrerPolicy="no-referrer"
            className="w-full h-full object-contain object-center"
          />
          {!prefersReducedMotion && (
            <motion.div
              aria-hidden="true"
              initial={{ x: '220%', opacity: 0 }}
              animate={{ x: '-220%', opacity: [0, 0.7, 0] }}
              transition={{
                duration: 1.2,
                repeat: Infinity,
                repeatDelay: 0.9,
                ease: [0.16, 1, 0.3, 1],
              }}
              className="pointer-events-none absolute inset-y-0 left-1/2 -ml-8 w-16 -skew-x-12 bg-gradient-to-r from-transparent via-amber-200/80 to-transparent"
            />
          )}
        </motion.div>
      </div>

      {/* Animated Golden Wave Dots + Smooth Ribbon — Clean Visual Motion, No Technical Text */}
      <div className="flex flex-col items-center gap-3">
        <div className="flex items-center justify-center gap-2" aria-hidden="true">
          {[0, 1, 2].map((idx) => (
            <motion.span
              key={idx}
              animate={
                prefersReducedMotion
                  ? { opacity: 0.8 }
                  : {
                      scale: [0.72, 1.22, 0.72],
                      opacity: [0.35, 1, 0.35],
                      y: [0, -4, 0],
                    }
              }
              transition={{
                duration: 1.15,
                repeat: Infinity,
                delay: idx * 0.18,
                ease: 'easeInOut',
              }}
              className="w-2.5 h-2.5 rounded-full bg-gradient-to-tr from-[#B45309] via-[#D97706] to-[#F59E0B] shadow-[0_0_10px_rgba(217,119,6,0.45)]"
            />
          ))}
        </div>

        {/* Sleek Indeterminate Golden Shimmer Track */}
        <div
          aria-hidden="true"
          className="relative w-36 h-1.5 rounded-full bg-slate-200/90 overflow-hidden"
        >
          <motion.div
            animate={
              prefersReducedMotion
                ? { x: 0 }
                : {
                    x: ['115%', '-115%'],
                  }
            }
            transition={{
              duration: 1.35,
              repeat: Infinity,
              ease: [0.4, 0, 0.2, 1],
            }}
            className="absolute inset-y-0 left-0 w-1/2 rounded-full bg-gradient-to-r from-transparent via-[#D97706] to-[#F59E0B]"
          />
        </div>
      </div>
    </div>
  );
}
