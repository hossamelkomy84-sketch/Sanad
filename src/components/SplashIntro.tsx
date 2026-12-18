import { useEffect } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { SANAD_LOGO_URL } from '../data/catalogData';

interface SplashIntroProps {
  onComplete: () => void;
}

export function SplashIntro({ onComplete }: SplashIntroProps) {
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const timer = window.setTimeout(() => {
      onComplete();
    }, 3900);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.clearTimeout(timer);
    };
  }, [onComplete]);

  return (
    <motion.div
      dir="rtl"
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.42, ease: [0.16, 1, 0.3, 1] } }}
      className="fixed inset-0 w-full h-[100dvh] z-[100] flex flex-col items-center justify-center bg-gradient-to-b from-[#F8F9FA] via-[#F4F5F6] to-[#EFECE6] px-5 text-center select-none overflow-hidden"
      role="dialog"
      aria-label="شاشة الترحيب لمتجر سند"
    >
      {/* Subtle Ambient Corner Radiance */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-28 -right-28 w-80 h-80 rounded-full bg-amber-400/12 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-28 -left-28 w-80 h-80 rounded-full bg-[#13202C]/8 blur-3xl"
      />

      <div className="relative mx-auto w-full max-w-md flex flex-col items-center justify-center text-center">
        {/* Official Sanad Logo — Animated Entry Medallion with Dual Golden Orbital Arcs */}
        <div className="relative mx-auto w-full max-w-[300px] sm:max-w-[360px] h-52 sm:h-56 flex items-center justify-center">
          {/* Breathing Golden Halo Behind Logo */}
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0, scale: 0.55 }}
            animate={
              prefersReducedMotion
                ? { opacity: 0.32, scale: 1 }
                : {
                    opacity: [0, 0.52, 0.24, 0.48],
                    scale: [0.55, 1.12, 0.94, 1.08],
                  }
            }
            transition={{
              duration: 3.1,
              repeat: prefersReducedMotion ? 0 : Infinity,
              repeatType: 'mirror',
              ease: 'easeInOut',
            }}
            className="absolute inset-4 rounded-full bg-gradient-to-tr from-[#C86D24]/30 via-[#F59E0B]/35 to-[#EA8C1E]/25 blur-3xl pointer-events-none"
          />

          {/* Outer Precision Rotating Orbital Ring */}
          {!prefersReducedMotion && (
            <motion.svg
              aria-hidden="true"
              viewBox="0 0 260 260"
              initial={{ opacity: 0, scale: 0.72, rotate: -40 }}
              animate={{ opacity: [0, 0.85, 0.65], scale: 1, rotate: 320 }}
              transition={{
                opacity: { duration: 0.85, ease: [0.16, 1, 0.3, 1] },
                scale: { duration: 0.9, ease: [0.16, 1, 0.3, 1] },
                rotate: { duration: 16, repeat: Infinity, ease: 'linear' },
              }}
              className="pointer-events-none absolute w-[224px] h-[224px] sm:w-[248px] sm:h-[248px]"
            >
              <defs>
                <linearGradient id="sanadSplashRingGold" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.9" />
                  <stop offset="50%" stopColor="#C86D24" stopOpacity="0.2" />
                  <stop offset="100%" stopColor="#D97706" stopOpacity="0.85" />
                </linearGradient>
              </defs>
              <circle
                cx="130"
                cy="130"
                r="122"
                fill="none"
                stroke="url(#sanadSplashRingGold)"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeDasharray="135 55 40 65"
              />
            </motion.svg>
          )}

          {/* Inner Counter-Rotating Delicate Navy-Gold Ring */}
          {!prefersReducedMotion && (
            <motion.svg
              aria-hidden="true"
              viewBox="0 0 240 240"
              initial={{ opacity: 0, scale: 0.8, rotate: 30 }}
              animate={{ opacity: 0.55, scale: 1, rotate: -330 }}
              transition={{
                opacity: { duration: 0.9, delay: 0.15 },
                scale: { duration: 0.85, delay: 0.1 },
                rotate: { duration: 22, repeat: Infinity, ease: 'linear' },
              }}
              className="pointer-events-none absolute w-[198px] h-[198px] sm:w-[220px] sm:h-[220px]"
            >
              <circle
                cx="120"
                cy="120"
                r="112"
                fill="none"
                stroke="#13202C"
                strokeOpacity="0.2"
                strokeWidth="1.25"
                strokeLinecap="round"
                strokeDasharray="6 14"
              />
            </motion.svg>
          )}

          {/* Elevated Sanad Emblem Card with Spring Entry + Gentle Float */}
          <motion.div
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.68, y: 26, rotate: -3 }
            }
            animate={
              prefersReducedMotion
                ? { opacity: 1 }
                : {
                    opacity: 1,
                    scale: [0.68, 1.05, 0.99, 1.02, 1],
                    y: [26, -6, 0, -4, 0],
                    rotate: [-3, 1, 0, -0.6, 0],
                  }
            }
            transition={
              prefersReducedMotion
                ? { duration: 0.35 }
                : {
                    opacity: { duration: 0.5, ease: [0.16, 1, 0.3, 1] },
                    scale: { duration: 1.05, times: [0, 0.45, 0.68, 0.86, 1], ease: [0.16, 1, 0.3, 1] },
                    y: { duration: 1.05, times: [0, 0.45, 0.68, 0.86, 1], ease: [0.16, 1, 0.3, 1] },
                    rotate: { duration: 1.05, times: [0, 0.45, 0.68, 0.86, 1], ease: [0.16, 1, 0.3, 1] },
                  }
            }
            className="relative z-10 mx-auto w-[238px] sm:w-[276px] h-36 sm:h-40 px-5 py-3.5 rounded-3xl overflow-hidden bg-white sanad-light-surface border border-amber-200/80 shadow-[0_20px_50px_-14px_rgba(200,109,36,0.24)] origin-center flex items-center justify-center"
          >
            <motion.img
              src={SANAD_LOGO_URL}
              alt="شعار شركة سند"
              referrerPolicy="no-referrer"
              initial={prefersReducedMotion ? { opacity: 1 } : { scale: 0.9, opacity: 0 }}
              animate={
                prefersReducedMotion
                  ? { opacity: 1 }
                  : { scale: [0.9, 1.03, 1], opacity: 1 }
              }
              transition={{ duration: 0.75, delay: 0.15, ease: [0.16, 1, 0.3, 1] }}
              className="block mx-auto w-full h-full object-contain object-center"
            />

            {/* Sweeping Golden Metallic Sheen Across the Logo */}
            {!prefersReducedMotion && (
              <motion.div
                aria-hidden="true"
                initial={{ x: '220%', opacity: 0 }}
                animate={{ x: '-220%', opacity: [0, 0.75, 0] }}
                transition={{
                  delay: 0.45,
                  duration: 1.25,
                  repeat: Infinity,
                  repeatDelay: 1.35,
                  ease: [0.16, 1, 0.3, 1],
                }}
                className="pointer-events-none absolute inset-y-0 left-1/2 -ml-14 w-28 -skew-x-12 bg-gradient-to-r from-transparent via-amber-200/80 to-transparent"
              />
            )}
          </motion.div>
        </div>

        {/* Stylish Animated "سند" Wordmark — Smooth RTL Calligraphy Brush Reveal + Golden Swoosh */}
        <div className="relative mt-2 mb-1 inline-flex flex-col items-center justify-center">
          <div className="relative inline-flex items-center justify-center px-5 py-1 overflow-hidden">
            {/* Base Soft Ghost Silhouette (gives depth while writing) */}
            <span
              aria-hidden="true"
              className="font-display text-4xl sm:text-5xl font-black tracking-normal text-[#13202C]/8 select-none"
            >
              سند
            </span>

            {/* Right-to-Left Smooth Calligraphy Reveal of Connected Word "سند" */}
            <motion.span
              initial={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { clipPath: 'inset(0 0 0 100%)', opacity: 1, y: 4 }
              }
              animate={
                prefersReducedMotion
                  ? { opacity: 1 }
                  : { clipPath: 'inset(0 0 0 0%)', opacity: 1, y: 0 }
              }
              transition={{
                delay: 0.48,
                duration: prefersReducedMotion ? 0.35 : 0.95,
                ease: [0.22, 1, 0.36, 1],
              }}
              className="absolute inset-0 flex items-center justify-center font-display text-4xl sm:text-5xl font-black tracking-normal bg-gradient-to-l from-[#13202C] via-[#1E3A5F] to-[#C86D24] bg-clip-text text-transparent drop-shadow-[0_2px_10px_rgba(200,109,36,0.16)]"
            >
              سند
            </motion.span>

            {/* Luminous Golden Calligraphy Nib Spark Following the RTL Writing Edge */}
            {!prefersReducedMotion && (
              <motion.span
                aria-hidden="true"
                initial={{ left: '84%', opacity: 0, scale: 0.4 }}
                animate={{
                  left: ['84%', '52%', '16%'],
                  opacity: [0, 1, 1, 0],
                  scale: [0.5, 1.25, 1, 0.3],
                }}
                transition={{
                  delay: 0.48,
                  duration: 0.98,
                  times: [0, 0.18, 0.82, 1],
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-gradient-to-tr from-[#D97706] via-[#FCD34D] to-white shadow-[0_0_16px_4px_rgba(245,158,11,0.85)]"
              />
            )}

            {/* Post-Write Subtle Shimmer Sweep Across "سند" */}
            {!prefersReducedMotion && (
              <motion.span
                aria-hidden="true"
                initial={{ x: '160%', opacity: 0 }}
                animate={{ x: '-160%', opacity: [0, 0.7, 0] }}
                transition={{
                  delay: 1.55,
                  duration: 0.95,
                  repeat: Infinity,
                  repeatDelay: 1.8,
                  ease: [0.16, 1, 0.3, 1],
                }}
                className="pointer-events-none absolute inset-y-0 left-1/2 -ml-8 w-16 -skew-x-12 bg-gradient-to-r from-transparent via-white/80 to-transparent"
              />
            )}
          </div>

          {/* Hand-Drawn Golden Calligraphic Underline Swoosh (RTL path draw) */}
          <svg
            aria-hidden="true"
            viewBox="0 0 180 18"
            className="w-36 sm:w-44 h-4 -mt-1 overflow-visible"
          >
            <defs>
              <linearGradient id="sanadWordmarkSwoosh" x1="100%" y1="0%" x2="0%" y2="0%">
                <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.2" />
                <stop offset="35%" stopColor="#D97706" stopOpacity="1" />
                <stop offset="75%" stopColor="#C86D24" stopOpacity="0.95" />
                <stop offset="100%" stopColor="#13202C" stopOpacity="0.25" />
              </linearGradient>
            </defs>
            <motion.path
              d="M 168 9 C 132 16, 62 16, 12 7"
              fill="none"
              stroke="url(#sanadWordmarkSwoosh)"
              strokeWidth="3"
              strokeLinecap="round"
              initial={{ pathLength: prefersReducedMotion ? 1 : 0, opacity: prefersReducedMotion ? 1 : 0 }}
              animate={{ pathLength: 1, opacity: 1 }}
              transition={{
                delay: 0.72,
                duration: prefersReducedMotion ? 0.25 : 0.82,
                ease: [0.22, 1, 0.36, 1],
              }}
            />
          </svg>
        </div>

        <motion.p
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 1.05, duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
          className="font-display text-lg sm:text-xl font-bold text-[#13202C] tracking-tight text-center mt-2"
        >
          طبقاً لأحكام الشريعة الإسلامية
        </motion.p>

        <motion.p
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 1.25, duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
          className="mt-1.5 text-xs sm:text-sm text-slate-600 text-center font-medium"
        >
          شركة سند للتوريدات والتجارة الإلكترونية — تأسست عام 2026
        </motion.p>

        <motion.button
          type="button"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          whileHover={prefersReducedMotion ? undefined : { scale: 1.02 }}
          whileTap={prefersReducedMotion ? undefined : { scale: 0.98 }}
          transition={{ delay: 1.45, duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
          onClick={onComplete}
          className="mt-6 mx-auto px-7 py-2.5 text-sm font-bold text-white bg-gradient-to-l from-[#B45309] via-[#C86D24] to-[#D97706] rounded-xl hover:brightness-110 transition-all cursor-pointer whitespace-nowrap shadow-[0_10px_24px_-8px_rgba(200,109,36,0.55)]"
        >
          متابعة لتسجيل الدخول
        </motion.button>

        {/* Sleek Minimal Auto-Progress Accent Bar */}
        {!prefersReducedMotion && (
          <div
            aria-hidden="true"
            className="mt-5 w-28 h-1 rounded-full bg-slate-300/60 overflow-hidden"
          >
            <motion.div
              initial={{ scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{ duration: 3.7, ease: 'linear' }}
              className="h-full w-full origin-right rounded-full bg-gradient-to-l from-[#D97706] to-[#F59E0B]"
            />
          </div>
        )}
      </div>
    </motion.div>
  );
}
