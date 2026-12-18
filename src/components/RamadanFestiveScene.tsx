import { useId } from 'react';
import { motion, useReducedMotion } from 'motion/react';

export type LanternGlassVariant = 'emerald' | 'ruby' | 'sapphire' | 'amber';

const GLASS_PALETTES: Record<
  LanternGlassVariant,
  {
    bodyFill: string;
    sideGlass: string;
    coreGlow: string;
    haloColor: string;
  }
> = {
  emerald: {
    bodyFill: '#064E3B',
    sideGlass: '#10B981',
    coreGlow: '#FEF08A',
    haloColor: '#F59E0B',
  },
  ruby: {
    bodyFill: '#7F1D1D',
    sideGlass: '#EF4444',
    coreGlow: '#FDE68A',
    haloColor: '#FB923C',
  },
  sapphire: {
    bodyFill: '#0C4A6E',
    sideGlass: '#38BDF8',
    coreGlow: '#FEF9C3',
    haloColor: '#FACC15',
  },
  amber: {
    bodyFill: '#78350F',
    sideGlass: '#F59E0B',
    coreGlow: '#FFFBEB',
    haloColor: '#FDE047',
  },
};

/**
 * Richly illustrated Egyptian/Arabian Brass & Stained-Glass Ramadan Lantern (فانوس رمضان)
 * with flickering inner candle flame and warm breathing glow halo.
 */
export function OrnateRamadanLanternSvg({
  className = 'w-14 h-20',
  variant = 'emerald',
  chainLength = 24,
  animateFlame = true,
}: {
  className?: string;
  variant?: LanternGlassVariant;
  chainLength?: number;
  animateFlame?: boolean;
}) {
  const uid = useId().replace(/:/g, '');
  const prefersReduced = useReducedMotion();
  const palette = GLASS_PALETTES[variant];
  const viewH = 128 + chainLength;
  const offsetY = chainLength;

  return (
    <svg
      viewBox={`0 0 96 ${viewH}`}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={`glow-${uid}`} cx="50%" cy="54%" r="48%">
          <stop offset="0%" stopColor={palette.coreGlow} stopOpacity="0.95" />
          <stop offset="45%" stopColor={palette.haloColor} stopOpacity="0.48" />
          <stop offset="100%" stopColor={palette.haloColor} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`brass-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="48%" stopColor="#D97706" />
          <stop offset="100%" stopColor="#78350F" />
        </linearGradient>
        <linearGradient id={`window-${uid}`} x1="50%" y1="0%" x2="50%" y2="100%">
          <stop offset="0%" stopColor="#FFFBEB" />
          <stop offset="55%" stopColor={palette.coreGlow} />
          <stop offset="100%" stopColor="#F59E0B" />
        </linearGradient>
      </defs>

      {/* Hanging golden chain from top */}
      {chainLength > 0 && (
        <path
          d={`M48 0 V${offsetY + 6}`}
          stroke="#FDE047"
          strokeWidth="2.2"
          strokeDasharray="4 2.5"
          strokeLinecap="round"
        />
      )}

      <g transform={`translate(0, ${offsetY})`}>
        {/* Warm pulsing ambient glow */}
        <motion.circle
          cx="48"
          cy="68"
          r="42"
          fill={`url(#glow-${uid})`}
          animate={
            !animateFlame || prefersReduced
              ? undefined
              : { opacity: [0.72, 1, 0.78, 0.96, 0.72], scale: [0.96, 1.05, 0.98, 1.03, 0.96] }
          }
          transition={
            !animateFlame || prefersReduced
              ? undefined
              : { duration: 2.8, repeat: Infinity, ease: 'easeInOut' }
          }
          style={{ transformOrigin: '48px 68px' }}
        />

        {/* Top ring & finial */}
        <circle cx="48" cy="11" r="5" stroke="#FEF08A" strokeWidth="2.4" />
        <path d="M48 16 V22" stroke="#FDE047" strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="48" cy="23" r="3" fill="#FEF08A" />

        {/* Layered Islamic Onion Dome */}
        <path
          d="M48 22 C35 26 28 34 24 43 H72 C68 34 61 26 48 22 Z"
          fill={`url(#brass-${uid})`}
          stroke="#FEF08A"
          strokeWidth="1.5"
        />
        {/* Decorative cutouts on dome */}
        <circle cx="48" cy="34" r="2.2" fill="#FEF9C3" opacity="0.9" />
        <circle cx="38" cy="36" r="1.6" fill="#FEF08A" opacity="0.85" />
        <circle cx="58" cy="36" r="1.6" fill="#FEF08A" opacity="0.85" />

        {/* Upper scalloped cornice */}
        <rect
          x="20"
          y="42"
          width="56"
          height="6"
          rx="3"
          fill={`url(#brass-${uid})`}
          stroke="#FEF08A"
          strokeWidth="1.3"
        />

        {/* Hexagonal stained-glass body */}
        <path
          d="M24 48 H72 L65 92 H31 L24 48 Z"
          fill={palette.bodyFill}
          stroke="#FDE047"
          strokeWidth="2.2"
        />

        {/* Left & Right stained glass side panels */}
        <path d="M27 51 H36 L38 89 H33 L27 51 Z" fill={palette.sideGlass} opacity="0.72" />
        <path d="M60 51 H69 L63 89 H58 L60 51 Z" fill={palette.sideGlass} opacity="0.72" />

        {/* Center Islamic pointed arch luminous window */}
        <path
          d="M38 89 V61 C38 54 43 51 48 49 C53 51 58 54 58 61 V89 Z"
          fill={`url(#window-${uid})`}
          stroke="#F59E0B"
          strokeWidth="1.5"
        />

        {/* Animated inner candle flame */}
        <motion.g
          animate={
            !animateFlame || prefersReduced
              ? undefined
              : { scaleY: [0.92, 1.12, 0.96, 1.08, 0.92], opacity: [0.9, 1, 0.88, 1, 0.9] }
          }
          transition={
            !animateFlame || prefersReduced
              ? undefined
              : { duration: 1.5, repeat: Infinity, ease: 'easeInOut' }
          }
          style={{ transformOrigin: '48px 79px' }}
        >
          <path d="M48 59 C52.5 66 53.5 73 48 79 C42.5 73 43.5 66 48 59 Z" fill="#F97316" />
          <path d="M48 64 C50.5 68 51 73 48 76.5 C45 73 45.5 68 48 64 Z" fill="#FFFBEB" />
        </motion.g>

        {/* Brass filigree ribs */}
        <path d="M37 48 L39 92 M59 48 L57 92" stroke="#D97706" strokeWidth="2.2" />
        <path d="M26 67 H70 M29 80 H67" stroke="#FEF08A" strokeWidth="1.2" opacity="0.65" />

        {/* Stepped ornamental base */}
        <rect
          x="27"
          y="92"
          width="42"
          height="5.5"
          rx="2.5"
          fill={`url(#brass-${uid})`}
          stroke="#FEF08A"
          strokeWidth="1.2"
        />
        <path
          d="M31 97.5 H65 L71 108 H25 L31 97.5 Z"
          fill={`url(#brass-${uid})`}
          stroke="#FDE68A"
          strokeWidth="1.4"
        />

        {/* Bottom tassel */}
        <circle cx="48" cy="113" r="3.6" fill="#FDE047" />
        <path d="M48 116.5 V124" stroke="#FEF08A" strokeWidth="2.2" strokeLinecap="round" />
      </g>
    </svg>
  );
}

/**
 * Grand Sculpted Golden Ramadan Crescent Moon with dangling 8-pointed star & warm aura (هلال رمضان).
 */
export function GrandRamadanCrescentSvg({
  className = 'w-20 h-20',
  animate = true,
}: {
  className?: string;
  animate?: boolean;
}) {
  const uid = useId().replace(/:/g, '');
  const prefersReduced = useReducedMotion();

  return (
    <svg
      viewBox="0 0 120 116"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`crescent-${uid}`} x1="15%" y1="10%" x2="88%" y2="90%">
          <stop offset="0%" stopColor="#FFFBEB" />
          <stop offset="45%" stopColor="#FDE047" />
          <stop offset="100%" stopColor="#D97706" />
        </linearGradient>
        <radialGradient id={`moonHalo-${uid}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FEF08A" stopOpacity="0.55" />
          <stop offset="65%" stopColor="#F59E0B" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Breathing golden moonlight aura */}
      <motion.circle
        cx="58"
        cy="58"
        r="50"
        fill={`url(#moonHalo-${uid})`}
        animate={
          !animate || prefersReduced
            ? undefined
            : { scale: [0.94, 1.06, 0.94], opacity: [0.75, 1, 0.75] }
        }
        transition={
          !animate || prefersReduced
            ? undefined
            : { duration: 3.6, repeat: Infinity, ease: 'easeInOut' }
        }
        style={{ transformOrigin: '58px 58px' }}
      />

      {/* Sculpted Crescent Moon */}
      <path
        d="M74 16 C50 18 32 37 32 60 C32 83 51 101 75 101 C85 101 94 97 101 90 C93 93 84 92 76 88 C60 81 50 66 52 49 C54 34 63 23 74 16 Z"
        fill={`url(#crescent-${uid})`}
        stroke="#FEF9C3"
        strokeWidth="1.8"
      />

      {/* Dangling golden cord + 8-pointed Islamic star */}
      <path d="M72 18 V41" stroke="#FEF08A" strokeWidth="1.5" strokeDasharray="2.5 2" />
      <motion.g
        animate={!animate || prefersReduced ? undefined : { rotate: [-10, 10, -10] }}
        transition={
          !animate || prefersReduced
            ? undefined
            : { duration: 3.2, repeat: Infinity, ease: 'easeInOut' }
        }
        style={{ transformOrigin: '72px 41px' }}
      >
        {/* 8-point star (Rub el Hizb silhouette) */}
        <rect
          x="65"
          y="41"
          width="14"
          height="14"
          rx="1.5"
          fill="#FEF08A"
          stroke="#F59E0B"
          strokeWidth="1.2"
        />
        <rect
          x="65"
          y="41"
          width="14"
          height="14"
          rx="1.5"
          fill="#FDE047"
          stroke="#F59E0B"
          strokeWidth="1.2"
          transform="rotate(45 72 48)"
        />
        <circle cx="72" cy="48" r="2.6" fill="#FFFBEB" />
      </motion.g>

      {/* Twinkling companion sparkles */}
      <motion.path
        d="M97 26 L99.2 31.8 L105 34 L99.2 36.2 L97 42 L94.8 36.2 L89 34 L94.8 31.8 Z"
        fill="#FEF08A"
        animate={!animate || prefersReduced ? undefined : { opacity: [0.4, 1, 0.4], scale: [0.85, 1.15, 0.85] }}
        transition={!animate || prefersReduced ? undefined : { duration: 2.2, repeat: Infinity }}
        style={{ transformOrigin: '97px 34px' }}
      />
      <motion.path
        d="M22 34 L23.8 38.4 L28 40 L23.8 41.6 L22 46 L20.2 41.6 L16 40 L20.2 38.4 Z"
        fill="#FDE047"
        animate={!animate || prefersReduced ? undefined : { opacity: [1, 0.35, 1], scale: [1.1, 0.85, 1.1] }}
        transition={!animate || prefersReduced ? undefined : { duration: 2.6, repeat: Infinity }}
        style={{ transformOrigin: '22px 40px' }}
      />
      <circle cx="94" cy="64" r="2.4" fill="#FEF9C3" opacity="0.9" />
      <circle cx="24" cy="82" r="2" fill="#FDE047" opacity="0.8" />
    </svg>
  );
}

/**
 * Compact Ramadan bunting & twinkling bulbs strip for festive banners & welcome dialogs.
 */
export function RamadanMiniBuntingStrip({ className = 'w-full h-5' }: { className?: string }) {
  const prefersReduced = useReducedMotion();
  const colors = ['#EF4444', '#F59E0B', '#10B981', '#0EA5E9', '#A855F7', '#FACC15'];

  return (
    <svg
      viewBox="0 0 600 24"
      preserveAspectRatio="none"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      {/* Draped golden cord */}
      <path
        d="M0 3 Q75 12 150 3 Q225 12 300 3 Q375 12 450 3 Q525 12 600 3"
        stroke="#FDE047"
        strokeWidth="1.6"
        opacity="0.9"
      />
      {/* Pennants */}
      {Array.from({ length: 24 }).map((_, i) => {
        const x = i * 25 + 3;
        const swagY = 4 + Math.sin(((i % 6) / 6) * Math.PI) * 5.5;
        const fill = colors[i % colors.length];
        return (
          <g key={i}>
            <polygon
              points={`${x},${swagY} ${x + 19},${swagY} ${x + 9.5},${swagY + 13}`}
              fill={fill}
              stroke="#FEF08A"
              strokeWidth="0.7"
              opacity="0.92"
            />
            <circle cx={x + 9.5} cy={swagY + 5.5} r="1.4" fill="#FEF9C3" opacity="0.9" />
          </g>
        );
      })}
      {/* Twinkling fairy bulbs */}
      {Array.from({ length: 12 }).map((_, i) => {
        const bx = i * 50 + 25;
        const by = i % 2 === 0 ? 7 : 10;
        const bulbColor = i % 3 === 0 ? '#FEF08A' : i % 3 === 1 ? '#34D399' : '#FB923C';
        return (
          <motion.circle
            key={`b-${i}`}
            cx={bx}
            cy={by}
            r="2.6"
            fill={bulbColor}
            animate={prefersReduced ? undefined : { opacity: [0.35, 1, 0.35] }}
            transition={
              prefersReduced
                ? undefined
                : { duration: 1.4, repeat: Infinity, delay: (i % 4) * 0.32 }
            }
          />
        );
      })}
    </svg>
  );
}

const PENNANT_COLORS = [
  '#DC2626', // Khayamiya crimson
  '#F59E0B', // Warm Ramadan gold
  '#059669', // Royal emerald
  '#0284C7', // Turquoise blue
  '#7C3AED', // Festive plum
  '#EA580C', // Warm amber orange
];

const FAIRY_BULB_COLORS = [
  { core: '#FFFBEB', glow: '#FDE047' }, // Warm gold
  { core: '#ECFDF5', glow: '#34D399' }, // Emerald glow
  { core: '#FEF2F2', glow: '#FB7185' }, // Ruby rose
  { core: '#F0F9FF', glow: '#38BDF8' }, // Turquoise light
  { core: '#FFF7ED', glow: '#FB923C' }, // Amber orange
];

/**
 * Full-width non-blocking Ramadan Celebration Sky Scene:
 * - Authentic colorful Egyptian Ramadan bunting garland (زينة رمضان) draped across the top
 * - Twinkling glowing string fairy lights (حبال أنوار رمضان) pulsing in alternating waves
 * - Multi-height swaying ornate brass & stained-glass lanterns (فوانيس رمضان)
 * - Radiant golden Crescent Moon with swinging 8-point Islamic star (هلال رمضان) visible on mobile & desktop
 */
export function RamadanFestiveScene() {
  const prefersReduced = useReducedMotion();

  // Compute pennant & fairy bulb coordinates along 3 gentle swags across a 1200px SVG viewBox
  const pennants = Array.from({ length: 30 }).map((_, idx) => {
    const segIdx = Math.floor(idx / 10); // 0, 1, 2
    const localT = (idx % 10 + 0.5) / 10; // 0.05..0.95
    const xCenter = segIdx * 400 + localT * 400;
    // Quadratic bezier Y on Q(200, 56) from Y=8 to Y=8: y(t) = 8 + 2*t*(1-t)*44
    const yCord = 8 + 2 * localT * (1 - localT) * 44;
    const width = 32;
    const height = 28;
    const tilt = (0.5 - localT) * 14;
    return {
      idx,
      xCenter,
      yCord,
      width,
      height,
      tilt,
      color: PENNANT_COLORS[idx % PENNANT_COLORS.length],
    };
  });

  const fairyBulbs = Array.from({ length: 24 }).map((_, idx) => {
    const segIdx = Math.floor(idx / 8); // 0, 1, 2
    const localT = (idx % 8 + 0.5) / 8;
    const x = segIdx * 400 + localT * 400;
    // Second lower fairy light cord sagging slightly beneath the bunting
    const y = 12 + 2 * localT * (1 - localT) * 58;
    return {
      idx,
      x,
      y,
      palette: FAIRY_BULB_COLORS[idx % FAIRY_BULB_COLORS.length],
      delay: (idx % 5) * 0.28,
    };
  });

  return (
    <div
      aria-hidden="true"
      className="fixed top-12 sm:top-14 inset-x-0 z-[45] pointer-events-none select-none overflow-hidden h-44 sm:h-52"
    >
      {/* Layer 1: Draped Ramadan Bunting Flags (زينة رمضان) + Twinkling String Lights (أنوار رمضان) */}
      <svg
        viewBox="0 0 1200 104"
        preserveAspectRatio="none"
        fill="none"
        className="w-full h-[64px] sm:h-[82px] drop-shadow-[0_3px_8px_rgba(15,23,42,0.28)]"
      >
        {/* Main golden bunting rope (3 graceful arches) */}
        <path
          d="M0 8 Q200 52 400 8 Q600 52 800 8 Q1000 52 1200 8"
          stroke="#FDE047"
          strokeWidth="2.4"
          strokeLinecap="round"
        />

        {/* Lower fairy-lights wire */}
        <path
          d="M0 12 Q200 70 400 12 Q600 70 800 12 Q1000 70 1200 12"
          stroke="#F59E0B"
          strokeWidth="1.5"
          strokeOpacity="0.85"
        />

        {/* Colorful Ramadan Khayamiya Pennant Flags */}
        {pennants.map((flag) => (
          <g
            key={flag.idx}
            transform={`translate(${flag.xCenter}, ${flag.yCord}) rotate(${flag.tilt})`}
          >
            <polygon
              points={`${-flag.width / 2},0 ${flag.width / 2},0 0,${flag.height}`}
              fill={flag.color}
              stroke="#FEF08A"
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
            {/* Inner arabesque diamond accent */}
            <polygon
              points={`0,6 5,12 0,18 -5,12`}
              fill="#FEF9C3"
              opacity="0.85"
            />
            <circle cx="0" cy="12" r="1.5" fill={flag.color} />
          </g>
        ))}

        {/* Twinkling Fairy Light Bulbs (أنوار رمضان) */}
        {fairyBulbs.map((bulb) => (
          <g key={`bulb-${bulb.idx}`} transform={`translate(${bulb.x}, ${bulb.y})`}>
            {/* Tiny socket */}
            <rect x="-2" y="-1" width="4" height="4" rx="1" fill="#78350F" />
            {/* Animated outer glow halo */}
            <motion.circle
              cx="0"
              cy="6.5"
              r="11"
              fill={bulb.palette.glow}
              animate={
                prefersReduced
                  ? { opacity: 0.35 }
                  : { opacity: [0.12, 0.55, 0.16], scale: [0.82, 1.18, 0.85] }
              }
              transition={
                prefersReduced
                  ? { duration: 0 }
                  : {
                      duration: 1.75,
                      repeat: Infinity,
                      ease: 'easeInOut',
                      delay: bulb.delay,
                    }
              }
              style={{ transformOrigin: '0px 6.5px' }}
            />
            {/* Glowing bulb glass */}
            <motion.ellipse
              cx="0"
              cy="6.5"
              rx="3.4"
              ry="4.6"
              fill={bulb.palette.glow}
              animate={prefersReduced ? { opacity: 0.95 } : { opacity: [0.55, 1, 0.6] }}
              transition={
                prefersReduced
                  ? { duration: 0 }
                  : {
                      duration: 1.75,
                      repeat: Infinity,
                      ease: 'easeInOut',
                      delay: bulb.delay,
                    }
              }
            />
            {/* Bright filament core */}
            <circle cx="0" cy="5.5" r="1.5" fill={bulb.palette.core} />
          </g>
        ))}
      </svg>

      {/* Layer 2: Hanging Swaying Lanterns (فوانيس) + Radiant Golden Crescent Moon (هلال رمضان) */}
      <div className="absolute top-0 inset-x-0 flex items-start justify-between px-2 sm:px-7 lg:px-14">
        {/* Far-Left Tall Emerald Fanous */}
        <motion.div
          animate={prefersReduced ? undefined : { rotate: [-5.5, 5.5, -5.5] }}
          transition={
            prefersReduced
              ? undefined
              : { duration: 4.6, repeat: Infinity, ease: 'easeInOut' }
          }
          style={{ transformOrigin: 'top center' }}
          className="drop-shadow-[0_10px_20px_rgba(245,158,11,0.45)]"
        >
          <OrnateRamadanLanternSvg
            variant="emerald"
            chainLength={28}
            className="w-12 sm:w-16 h-24 sm:h-32"
          />
        </motion.div>

        {/* Inner-Left Ruby Fanous (Tablet & Desktop) */}
        <motion.div
          animate={prefersReduced ? undefined : { rotate: [4.5, -4.5, 4.5] }}
          transition={
            prefersReduced
              ? undefined
              : { duration: 3.9, repeat: Infinity, ease: 'easeInOut', delay: 0.4 }
          }
          style={{ transformOrigin: 'top center' }}
          className="hidden md:block drop-shadow-[0_10px_20px_rgba(251,146,60,0.4)]"
        >
          <OrnateRamadanLanternSvg
            variant="ruby"
            chainLength={48}
            className="w-12 lg:w-14 h-28 lg:h-32"
          />
        </motion.div>

        {/* Center-Sky Luminous Golden Crescent Moon & Hanging Star (Visible on BOTH Mobile & Desktop!) */}
        <motion.div
          animate={
            prefersReduced
              ? undefined
              : { y: [0, -7, 0], rotate: [-3.5, 3.5, -3.5] }
          }
          transition={
            prefersReduced
              ? undefined
              : { duration: 5.2, repeat: Infinity, ease: 'easeInOut' }
          }
          className="mt-2 sm:mt-3 flex flex-col items-center drop-shadow-[0_8px_22px_rgba(250,204,21,0.55)]"
        >
          <GrandRamadanCrescentSvg className="w-14 h-14 sm:w-20 sm:h-20" />
        </motion.div>

        {/* Inner-Right Sapphire Fanous (Tablet & Desktop) */}
        <motion.div
          animate={prefersReduced ? undefined : { rotate: [-4.5, 4.5, -4.5] }}
          transition={
            prefersReduced
              ? undefined
              : { duration: 4.1, repeat: Infinity, ease: 'easeInOut', delay: 0.7 }
          }
          style={{ transformOrigin: 'top center' }}
          className="hidden md:block drop-shadow-[0_10px_20px_rgba(56,189,248,0.38)]"
        >
          <OrnateRamadanLanternSvg
            variant="sapphire"
            chainLength={46}
            className="w-12 lg:w-14 h-28 lg:h-32"
          />
        </motion.div>

        {/* Far-Right Tall Golden-Amber Fanous */}
        <motion.div
          animate={prefersReduced ? undefined : { rotate: [5.5, -5.5, 5.5] }}
          transition={
            prefersReduced
              ? undefined
              : { duration: 4.3, repeat: Infinity, ease: 'easeInOut', delay: 0.25 }
          }
          style={{ transformOrigin: 'top center' }}
          className="drop-shadow-[0_10px_20px_rgba(250,204,21,0.48)]"
        >
          <OrnateRamadanLanternSvg
            variant="amber"
            chainLength={26}
            className="w-12 sm:w-16 h-24 sm:h-32"
          />
        </motion.div>
      </div>
    </div>
  );
}
