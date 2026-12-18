import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  Gift,
  Loader2,
  LogIn,
  Moon,
  PartyPopper,
  Power,
  RotateCcw,
  ShoppingCart,
  Snowflake,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import {
  ChristmasPrizeDefinition,
  FestiveCampaignTheme,
  formatRemaining48h,
  getChristmasPrizeById,
  getWheelPrizesForTheme,
  openChristmasGiftWheel,
  pickWeightedChristmasPrize,
  recordChristmasUserSpin,
  saveChristmasCampaignEnabled,
  useChristmasCampaign,
  useChristmasUserSpin,
  useChristmasWheelModalControl,
  useLocalChristmasEffectMuted,
} from '../utils/christmasCampaign';
import {
  GrandRamadanCrescentSvg,
  OrnateRamadanLanternSvg,
  RamadanFestiveScene,
  RamadanMiniBuntingStrip,
} from './RamadanFestiveScene';

const FESTIVE_WELCOME_DISMISSED_KEY = 'sanad_christmas_welcome_dismissed_v1';

interface SnowFlake {
  x: number;
  y: number;
  r: number;
  speedY: number;
  swayAmp: number;
  swaySpeed: number;
  phase: number;
  opacity: number;
  isStar: boolean;
}

interface RamadanParticle {
  x: number;
  y: number;
  r: number;
  speedY: number;
  swayAmp: number;
  swaySpeed: number;
  phase: number;
  opacity: number;
  kind: 'star4' | 'star8' | 'bokeh' | 'crescent';
  tint: 'gold' | 'amber' | 'emerald' | 'warm';
}

/** Custom illustrated SVG: Santa Claus riding his sleigh pulled by reindeer */
function SantaSleighIllustration({ className = 'w-44 h-14' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 260 80"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Golden magic sparkles behind sleigh */}
      <circle cx="14" cy="48" r="2.6" fill="#FDE047" opacity="0.9" />
      <circle cx="26" cy="56" r="1.9" fill="#FBBF24" opacity="0.8" />
      <circle cx="38" cy="44" r="2.2" fill="#FEF08A" opacity="0.85" />
      <path d="M8 54 L20 50 L36 53" stroke="#FDE047" strokeWidth="1.4" strokeDasharray="3 3" opacity="0.7" />

      {/* Sleigh golden runners */}
      <path
        d="M34 65 H112 C121 65 127 60 128 53"
        stroke="#F59E0B"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <path d="M52 65 V56 M92 65 V56" stroke="#F59E0B" strokeWidth="2.8" strokeLinecap="round" />

      {/* Sleigh body (ruby red with gold trim) */}
      <path
        d="M42 36 C42 52 52 57 68 57 H106 C114 57 120 51 121 43 H96 C90 43 85 38 82 34 H42 Z"
        fill="#DC2626"
        stroke="#FDE047"
        strokeWidth="2"
      />

      {/* Gift sack & wrapped boxes inside sleigh */}
      <circle cx="56" cy="31" r="11" fill="#92400E" />
      <rect x="46" y="21" width="11" height="10" rx="2" fill="#10B981" stroke="#FEF08A" strokeWidth="1.2" />
      <path d="M51.5 21 V31 M46 26 H57" stroke="#FEF08A" strokeWidth="1.2" />
      <rect x="59" y="23" width="10" height="9" rx="2" fill="#3B82F6" stroke="#FDE047" strokeWidth="1.2" />

      {/* Santa Claus */}
      <circle cx="84" cy="24" r="8" fill="#FDE68A" />
      <path d="M78 26 C79 34 89 34 91 26 Z" fill="#FFFFFF" />
      <path d="M73 36 C75 29 93 29 96 37 V43 H73 Z" fill="#EF4444" />
      <rect x="82" y="32" width="4" height="11" fill="#FFFFFF" />
      <path d="M75 20 C78 10 92 10 94 20 Z" fill="#DC2626" />
      <rect x="74" y="18" width="21" height="4" rx="2" fill="#FFFFFF" />
      <circle cx="74" cy="14" r="3" fill="#FFFFFF" />
      <path d="M94 34 L103 25" stroke="#EF4444" strokeWidth="4" strokeLinecap="round" />
      <circle cx="104" cy="24" r="2.6" fill="#FFFFFF" />

      {/* Golden reins to reindeer */}
      <path d="M106 38 Q134 32 162 40" stroke="#FDE047" strokeWidth="1.5" />
      <path d="M108 42 Q158 37 210 38" stroke="#F59E0B" strokeWidth="1.3" opacity="0.85" />

      {/* Reindeer 1 */}
      <g transform="translate(152, 24)">
        <ellipse cx="18" cy="24" rx="13" ry="7" fill="#92400E" />
        <path d="M10 30 L6 42 M15 30 L16 42 M24 29 L28 41 M28 28 L34 38" stroke="#78350F" strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="30" cy="15" r="5.5" fill="#B45309" />
        <path d="M27 10 L24 3 M27 10 L30 4 M32 10 L35 3" stroke="#FDE68A" strokeWidth="1.5" strokeLinecap="round" />
        <circle cx="35.5" cy="15.5" r="2" fill="#F59E0B" />
      </g>

      {/* Reindeer 2 (Rudolph) */}
      <g transform="translate(198, 20)">
        <ellipse cx="18" cy="24" rx="14" ry="7.5" fill="#B45309" />
        <path d="M9 30 L4 42 M15 30 L17 43 M25 29 L30 41 M29 27 L36 37" stroke="#78350F" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="31" cy="15" r="6" fill="#D97706" />
        <path d="M28 10 L25 2 M28 10 L31 4 M33 10 L37 2" stroke="#FEF08A" strokeWidth="1.6" strokeLinecap="round" />
        <circle cx="37.5" cy="15.5" r="3" fill="#EF4444" />
        <circle cx="37.5" cy="15.5" r="5.5" fill="#EF4444" opacity="0.3" />
      </g>
    </svg>
  );
}

/** Custom illustrated SVG: Decorated Christmas Tree with twinkling star & wrapped gifts underneath */
function ChristmasTreeWithGiftsSvg({ className = 'w-14 h-16' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 88 96"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M44 4 L47 12 L55 12 L48.5 17 L51 25 L44 20 L37 25 L39.5 17 L33 12 L41 12 Z"
        fill="#FDE047"
      />
      <path d="M44 18 L63 40 H25 Z" fill="#10B981" />
      <path d="M44 31 L69 58 H19 Z" fill="#059669" />
      <path d="M44 45 L75 76 H13 Z" fill="#047857" />
      <rect x="38" y="76" width="12" height="14" rx="2" fill="#78350F" />
      <path d="M31 38 Q44 45 57 38" stroke="#FDE047" strokeWidth="2" strokeLinecap="round" />
      <path d="M25 54 Q44 63 63 54" stroke="#FDE047" strokeWidth="2" strokeLinecap="round" />
      <circle cx="39" cy="34" r="3" fill="#EF4444" />
      <circle cx="51" cy="48" r="3.2" fill="#F59E0B" />
      <circle cx="33" cy="52" r="3" fill="#38BDF8" />
      <circle cx="46" cy="64" r="3.3" fill="#EF4444" />
      <circle cx="60" cy="68" r="2.8" fill="#FDE047" />
      <circle cx="27" cy="68" r="2.8" fill="#FB7185" />
      <rect x="10" y="76" width="20" height="16" rx="3" fill="#DC2626" stroke="#FEF08A" strokeWidth="1.5" />
      <path d="M20 76 V92 M10 84 H30" stroke="#FEF08A" strokeWidth="2" />
      <rect x="57" y="78" width="20" height="14" rx="3" fill="#F59E0B" stroke="#FFFFFF" strokeWidth="1.5" />
      <path d="M67 78 V92 M57 85 H77" stroke="#B91C1C" strokeWidth="2" />
    </svg>
  );
}


/** Custom SVG 6-Slice Seasonal Gift Wheel (supports both Christmas and Ramadan Kareem) */
function SpinWheelSvg({
  rotationDeg,
  theme,
}: {
  rotationDeg: number;
  theme: FestiveCampaignTheme;
}) {
  const prizes = getWheelPrizesForTheme(theme);
  const isRamadan = theme === 'ramadan';
  const count = prizes.length;
  const sliceAngle = 360 / count;
  const cx = 160;
  const cy = 160;
  const radius = 142;

  const toRad = (deg: number) => ((deg - 90) * Math.PI) / 180;

  return (
    <div className="relative w-[276px] h-[276px] sm:w-[320px] sm:h-[320px] mx-auto select-none">
      {/* Stationary Golden Top Pointer */}
      <div
        className="absolute -top-2.5 left-1/2 -translate-x-1/2 z-20 drop-shadow-md"
        aria-hidden="true"
      >
        <svg width="34" height="38" viewBox="0 0 34 38" fill="none">
          <path
            d="M17 36 L4 10 C2.5 6 5.5 2 10 2 H24 C28.5 2 31.5 6 30 10 L17 36 Z"
            fill="#F59E0B"
            stroke="#FFFBEB"
            strokeWidth="2.5"
          />
          <circle cx="17" cy="11" r="4" fill={isRamadan ? '#064E3B' : '#991B1B'} />
        </svg>
      </div>

      {/* Rotating Wheel Container */}
      <div
        className="w-full h-full rounded-full shadow-2xl"
        style={{
          transform: `rotate(${rotationDeg}deg)`,
          transition: 'transform 4.6s cubic-bezier(0.12, 0.85, 0.14, 1)',
        }}
      >
        <svg viewBox="0 0 320 320" className="w-full h-full">
          {/* Outer festive gold rim */}
          <circle
            cx={cx}
            cy={cy}
            r="156"
            fill={isRamadan ? '#0F172A' : '#78350F'}
            stroke="#FDE047"
            strokeWidth="5"
          />

          {/* 12 rim bulbs around wheel */}
          {Array.from({ length: 12 }).map((_, i) => {
            const a = toRad(i * 30);
            const bx = cx + Math.cos(a) * 149;
            const by = cy + Math.sin(a) * 149;
            return (
              <circle
                key={i}
                cx={bx}
                cy={by}
                r="4"
                fill={
                  isRamadan
                    ? i % 2 === 0
                      ? '#FEF08A'
                      : '#34D399'
                    : i % 2 === 0
                      ? '#FEF08A'
                      : '#FCA5A5'
                }
              />
            );
          })}

          {/* 6 Prize Slices */}
          {prizes.map((prize, idx) => {
            const startDeg = idx * sliceAngle;
            const endDeg = startDeg + sliceAngle;
            const midDeg = startDeg + sliceAngle / 2;

            const x1 = cx + Math.cos(toRad(startDeg)) * radius;
            const y1 = cy + Math.sin(toRad(startDeg)) * radius;
            const x2 = cx + Math.cos(toRad(endDeg)) * radius;
            const y2 = cy + Math.sin(toRad(endDeg)) * radius;
            const pathD = `M ${cx} ${cy} L ${x1} ${y1} A ${radius} ${radius} 0 0 1 ${x2} ${y2} Z`;

            const textRadius = 92;
            const tx = cx + Math.cos(toRad(midDeg)) * textRadius;
            const ty = cy + Math.sin(toRad(midDeg)) * textRadius;

            return (
              <g key={prize.id}>
                <path d={pathD} fill={prize.sliceFill} stroke="#FDE68A" strokeWidth="2" />
                <g transform={`translate(${tx}, ${ty}) rotate(${midDeg})`}>
                  <text
                    x="0"
                    y="-5"
                    textAnchor="middle"
                    fill="#FFFFFF"
                    fontSize="13.5"
                    fontWeight="800"
                    fontFamily="system-ui, -apple-system, 'Segoe UI', Tahoma, sans-serif"
                  >
                    {prize.wheelLine1}
                  </text>
                  <text
                    x="0"
                    y="12"
                    textAnchor="middle"
                    fill={prize.sliceAccent}
                    fontSize="10.5"
                    fontWeight="700"
                    fontFamily="system-ui, -apple-system, 'Segoe UI', Tahoma, sans-serif"
                  >
                    {prize.wheelLine2}
                  </text>
                </g>
              </g>
            );
          })}

          {/* Center hub medallion */}
          <circle cx={cx} cy={cy} r="32" fill="#13202C" stroke="#FDE047" strokeWidth="4" />
          <circle cx={cx} cy={cy} r="24" fill={isRamadan ? '#065F46' : '#DC2626'} />
          <text
            x={cx}
            y={cy + 5}
            textAnchor="middle"
            fill="#FEF08A"
            fontSize="13"
            fontWeight="900"
            fontFamily="system-ui, -apple-system, 'Segoe UI', Tahoma, sans-serif"
          >
            سند
          </text>
        </svg>
      </div>
    </div>
  );
}

export interface ChristmasFestiveOverlayProps {
  userUid: string | null;
  suppressEntryModal?: boolean;
  onRequestAuth?: () => void;
  onOpenCart?: () => void;
}

/**
 * Full-screen seasonal visual layer:
 * - Christmas: falling snowflakes + gliding Santa & Reindeer Sleigh + Christmas Tree & Gifts
 * - Ramadan Kareem: golden starlight/bokeh + glowing swaying lanterns (فوانيس) + golden crescent moon (هلال)
 * + Welcome festive popup (once per session)
 * + Interactive 6-prize Spin-the-Wheel modal with 48-hour server-enforced cooldown.
 */
export function ChristmasFestiveOverlay({
  userUid,
  suppressEntryModal = false,
  onRequestAuth,
  onOpenCart,
}: ChristmasFestiveOverlayProps) {
  const campaign = useChristmasCampaign();
  const isRamadan = campaign.theme === 'ramadan';
  const [effectMuted] = useLocalChristmasEffectMuted();
  const [wheelOpen, setWheelOpen] = useChristmasWheelModalControl();
  const { spinRecord, loading: spinLoading } = useChristmasUserSpin(userUid);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [showWelcomePopup, setShowWelcomePopup] = useState(false);

  // Spin state
  const [spinning, setSpinning] = useState(false);
  const [rotationDeg, setRotationDeg] = useState(0);
  const [justWonPrize, setJustWonPrize] = useState<ChristmasPrizeDefinition | null>(null);
  const [spinError, setSpinError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const spinTimeoutRef = useRef<number | null>(null);

  const sessionKey = `${campaign.theme}:${campaign.updatedAtMs || 'active'}`;

  // Show festive welcome popup once per browser session when Owner activates Christmas or Ramadan
  useEffect(() => {
    if (!campaign.enabled || suppressEntryModal) {
      setShowWelcomePopup(false);
      return;
    }
    try {
      const dismissed = window.sessionStorage.getItem(FESTIVE_WELCOME_DISMISSED_KEY);
      if (dismissed !== sessionKey) {
        setShowWelcomePopup(true);
      }
    } catch {
      setShowWelcomePopup(true);
    }
  }, [campaign.enabled, sessionKey, suppressEntryModal]);

  const dismissWelcomePopup = () => {
    setShowWelcomePopup(false);
    try {
      window.sessionStorage.setItem(FESTIVE_WELCOME_DISMISSED_KEY, sessionKey);
    } catch {
      // Ignore storage errors
    }
  };

  // Live 1-second timer while wheel modal is open to update the 48-hour countdown
  useEffect(() => {
    if (!wheelOpen) return;
    setNowTick(Date.now());
    const id = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [wheelOpen]);

  // Clear pending spin timeout on unmount
  useEffect(() => {
    return () => {
      if (spinTimeoutRef.current !== null) {
        window.clearTimeout(spinTimeoutRef.current);
      }
    };
  }, []);

  // Lightweight 60fps atmospheric canvas (Christmas snow OR Ramadan warm golden stars & lantern bokeh)
  useEffect(() => {
    if (!campaign.enabled || effectMuted) return;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    let rafId = 0;
    let lastTime = performance.now();

    if (campaign.theme === 'ramadan') {
      const count = width < 640 ? 44 : width < 1024 ? 64 : 84;
      const tints: RamadanParticle['tint'][] = ['gold', 'amber', 'emerald', 'warm'];
      const particles: RamadanParticle[] = Array.from({ length: count }).map((_, i) => ({
        x: Math.random() * width,
        y: Math.random() * height,
        r: i % 5 === 0 ? 4.2 + Math.random() * 4.2 : 2 + Math.random() * 3.2,
        speedY: -(0.3 + Math.random() * 0.7), // warm upward Ramadan lantern glow drift
        swayAmp: 0.28 + Math.random() * 0.55,
        swaySpeed: 0.014 + Math.random() * 0.02,
        phase: Math.random() * Math.PI * 2,
        opacity: 0.38 + Math.random() * 0.5,
        kind:
          i % 10 === 0
            ? 'crescent'
            : i % 7 === 0
              ? 'star8'
              : i % 3 === 0
                ? 'star4'
                : 'bokeh',
        tint: tints[i % tints.length],
      }));

      const drawStar4 = (x: number, y: number, r: number) => {
        ctx.beginPath();
        ctx.moveTo(x, y - r * 2);
        ctx.quadraticCurveTo(x, y, x + r * 2, y);
        ctx.quadraticCurveTo(x, y, x, y + r * 2);
        ctx.quadraticCurveTo(x, y, x - r * 2, y);
        ctx.quadraticCurveTo(x, y, x, y - r * 2);
        ctx.fill();
      };

      const drawStar8 = (x: number, y: number, r: number, rot: number) => {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rot);
        const s = r * 1.35;
        ctx.fillRect(-s / 2, -s / 2, s, s);
        ctx.rotate(Math.PI / 4);
        ctx.fillRect(-s / 2, -s / 2, s, s);
        ctx.restore();
      };

      const tintColor = (t: RamadanParticle['tint']) =>
        t === 'emerald'
          ? '#6EE7B7'
          : t === 'amber'
            ? '#FDBA74'
            : t === 'warm'
              ? '#FFFBEB'
              : '#FEF08A';

      const renderRamadan = (now: number) => {
        rafId = window.requestAnimationFrame(renderRamadan);
        if (document.hidden) {
          lastTime = now;
          return;
        }
        const dt = Math.min(2.2, Math.max(0.4, (now - lastTime) / 16.667));
        lastTime = now;
        ctx.clearRect(0, 0, width, height);

        for (let i = 0; i < particles.length; i += 1) {
          const p = particles[i];
          p.phase += p.swaySpeed * dt;
          p.y += p.speedY * dt;
          p.x += Math.sin(p.phase) * p.swayAmp * dt;

          if (p.y < -22) {
            p.y = height + 22;
            p.x = Math.random() * width;
          }
          if (p.x < -22) p.x = width + 22;
          if (p.x > width + 22) p.x = -22;

          const twinkle = 0.48 + 0.52 * Math.sin(p.phase * 2.3);
          ctx.save();
          ctx.globalAlpha = p.opacity * twinkle;

          if (p.kind === 'star4') {
            ctx.fillStyle = tintColor(p.tint);
            drawStar4(p.x, p.y, p.r);
          } else if (p.kind === 'star8') {
            ctx.fillStyle = '#FDE047';
            drawStar8(p.x, p.y, p.r, p.phase * 0.4);
          } else if (p.kind === 'crescent') {
            ctx.translate(p.x, p.y);
            ctx.rotate(Math.sin(p.phase) * 0.28);
            ctx.fillStyle = '#FACC15';
            ctx.beginPath();
            ctx.arc(0, 0, p.r * 1.35, 0.35 * Math.PI, 1.85 * Math.PI);
            ctx.arc(p.r * 0.58, -p.r * 0.26, p.r * 1.05, 1.85 * Math.PI, 0.35 * Math.PI, true);
            ctx.closePath();
            ctx.fill();
          } else {
            const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 2.6);
            if (p.tint === 'emerald') {
              grad.addColorStop(0, 'rgba(110, 231, 183, 0.9)');
              grad.addColorStop(0.5, 'rgba(16, 185, 129, 0.32)');
              grad.addColorStop(1, 'rgba(16, 185, 129, 0)');
            } else {
              grad.addColorStop(0, 'rgba(254, 240, 138, 0.95)');
              grad.addColorStop(0.5, 'rgba(245, 158, 11, 0.42)');
              grad.addColorStop(1, 'rgba(245, 158, 11, 0)');
            }
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.r * 2.6, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }
      };

      rafId = window.requestAnimationFrame(renderRamadan);
    } else {
      const count = width < 640 ? 44 : width < 1024 ? 66 : 86;
      const flakes: SnowFlake[] = Array.from({ length: count }).map(() => ({
        x: Math.random() * width,
        y: Math.random() * height,
        r: 1.6 + Math.random() * 3.4,
        speedY: 0.75 + Math.random() * 1.45,
        swayAmp: 0.35 + Math.random() * 0.65,
        swaySpeed: 0.014 + Math.random() * 0.02,
        phase: Math.random() * Math.PI * 2,
        opacity: 0.35 + Math.random() * 0.48,
        isStar: Math.random() < 0.16,
      }));

      const renderSnow = (now: number) => {
        rafId = window.requestAnimationFrame(renderSnow);
        if (document.hidden) {
          lastTime = now;
          return;
        }
        const dt = Math.min(2.2, Math.max(0.4, (now - lastTime) / 16.667));
        lastTime = now;

        ctx.clearRect(0, 0, width, height);

        for (let i = 0; i < flakes.length; i += 1) {
          const f = flakes[i];
          f.phase += f.swaySpeed * dt;
          f.y += f.speedY * dt;
          f.x += Math.sin(f.phase) * f.swayAmp * dt;

          if (f.y > height + 12) {
            f.y = -12;
            f.x = Math.random() * width;
          }
          if (f.x < -12) f.x = width + 12;
          if (f.x > width + 12) f.x = -12;

          ctx.save();
          ctx.globalAlpha = f.opacity;
          if (f.isStar) {
            ctx.fillStyle = '#FDE047';
            ctx.beginPath();
            ctx.arc(f.x, f.y, f.r * 0.85, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.fillStyle = '#FFFFFF';
            ctx.beginPath();
            ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = 'rgba(186, 230, 253, 0.55)';
            ctx.lineWidth = 0.7;
            ctx.stroke();
          }
          ctx.restore();
        }
      };

      rafId = window.requestAnimationFrame(renderSnow);
    }

    window.addEventListener('resize', resize, { passive: true });
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [campaign.enabled, campaign.theme, effectMuted]);

  const cooldownRemainingMs = useMemo(() => {
    if (!spinRecord) return 0;
    return Math.max(0, spinRecord.nextSpinAtMs - nowTick);
  }, [spinRecord, nowTick]);

  const isOnCooldown = Boolean(spinRecord && cooldownRemainingMs > 0);
  const savedPrize = useMemo(
    () =>
      spinRecord
        ? getChristmasPrizeById(spinRecord.prizeId, spinRecord.promoCode || campaign.theme)
        : null,
    [spinRecord, campaign.theme]
  );

  // Display prize: either freshly spun or saved active prize within current 48h window
  const displayedPrize = justWonPrize || (isOnCooldown ? savedPrize : null);

  const handleSpinWheel = async () => {
    setSpinError(null);
    if (!userUid) {
      if (onRequestAuth) {
        setWheelOpen(false);
        onRequestAuth();
      }
      return;
    }
    if (spinning || spinLoading || isOnCooldown) return;

    const wheelPrizes = getWheelPrizesForTheme(campaign.theme);
    const chosen = pickWeightedChristmasPrize(campaign.theme);
    const sliceIndex = wheelPrizes.findIndex((p) => p.id === chosen.id);
    const sliceAngle = 360 / wheelPrizes.length;
    const sliceCenterDeg = sliceIndex * sliceAngle + sliceAngle / 2;
    const targetMod = (360 - sliceCenterDeg) % 360;
    const jitter = (Math.random() - 0.5) * 20;
    const currentMod = ((rotationDeg % 360) + 360) % 360;
    let delta = targetMod - currentMod + jitter;
    while (delta < 0) delta += 360;
    const extraSpins = 5 * 360;
    const nextRotation = rotationDeg + extraSpins + delta;

    setSpinning(true);
    setJustWonPrize(null);
    setRotationDeg(nextRotation);

    try {
      await recordChristmasUserSpin(userUid, chosen);
    } catch {
      setSpinning(false);
      setSpinError('لم يمر 48 ساعة على آخر محاولة أو تعذّر حفظ النتيجة، حاول مجدداً.');
      return;
    }

    spinTimeoutRef.current = window.setTimeout(() => {
      setSpinning(false);
      setJustWonPrize(chosen);
      setNowTick(Date.now());
    }, 4650);
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  if (!campaign.enabled) return null;

  const modalSurfaceGradient = isRamadan
    ? 'bg-gradient-to-b from-[#0F172A] via-[#064E3B] to-[#1E293B]'
    : 'bg-gradient-to-b from-[#7F1D1D] via-[#450A0A] to-[#064E3B]';

  const welcomeSurfaceGradient = isRamadan
    ? 'bg-gradient-to-b from-[#0F172A] via-[#064E3B] to-[#78350F]'
    : 'bg-gradient-to-b from-[#7F1D1D] via-[#991B1B] to-[#064E3B]';

  return (
    <>
      {/* Full-viewport atmospheric particle canvas (non-blocking) */}
      {!effectMuted && (
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="fixed inset-0 z-[44] pointer-events-none select-none"
        />
      )}

      {/* Top sky seasonal visual decoration (non-blocking) */}
      {!effectMuted && !isRamadan && (
        <div
          aria-hidden="true"
          className="fixed top-14 inset-x-0 z-[45] pointer-events-none overflow-hidden h-20 select-none"
        >
          <motion.div
            initial={{ x: '-320px', y: 4 }}
            animate={{
              x: ['-320px', '115vw'],
              y: [6, -6, 8, -4, 6],
            }}
            transition={{
              x: { duration: 19, repeat: Infinity, repeatDelay: 4, ease: 'linear' },
              y: { duration: 4.5, repeat: Infinity, ease: 'easeInOut' },
            }}
            className="w-fit drop-shadow-[0_6px_14px_rgba(0,0,0,0.28)]"
          >
            <SantaSleighIllustration className="w-44 sm:w-56 h-14 sm:h-16" />
          </motion.div>
        </div>
      )}

      {!effectMuted && isRamadan && <RamadanFestiveScene />}

      {/* Festive Welcome Popup (shown once per session when Owner activates campaign) */}
      {showWelcomePopup &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={isRamadan ? 'رمضان كريم وهدايا سند' : 'احتفالات الكريسماس وهدايا سند'}
            dir="rtl"
            className="fixed inset-0 z-[88] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]"
            onClick={dismissWelcomePopup}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 14 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={{ duration: 0.24 }}
              onClick={(e) => e.stopPropagation()}
              className={`relative w-full max-w-md rounded-2xl overflow-hidden text-white shadow-2xl border border-amber-300/45 ${welcomeSurfaceGradient}`}
            >
              {isRamadan && <RamadanMiniBuntingStrip className="w-full h-6" />}

              <button
                type="button"
                onClick={dismissWelcomePopup}
                aria-label="إغلاق التهنئة"
                className="absolute top-3 left-3 p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer z-10"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="p-6 pt-4 text-center space-y-4">
                <div className="flex items-center justify-center gap-3">
                  {isRamadan ? (
                    <>
                      <OrnateRamadanLanternSvg
                        variant="emerald"
                        chainLength={0}
                        className="w-14 h-20 shrink-0 drop-shadow-md"
                      />
                      <GrandRamadanCrescentSvg className="w-20 h-20 shrink-0 drop-shadow-md" />
                      <OrnateRamadanLanternSvg
                        variant="ruby"
                        chainLength={0}
                        className="w-14 h-20 shrink-0 drop-shadow-md"
                      />
                    </>
                  ) : (
                    <>
                      <ChristmasTreeWithGiftsSvg className="w-16 h-18 shrink-0 drop-shadow-md" />
                      <SantaSleighIllustration className="w-40 h-14 shrink-0 drop-shadow-md" />
                    </>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-amber-200">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      {isRamadan
                        ? 'مفاجآت رمضان كريم من أسرة سند'
                        : 'مفاجآت الكريسماس من أسرة سند'}
                    </span>
                  </div>
                  <h2 className="font-display text-xl sm:text-2xl font-extrabold text-white">
                    {isRamadan
                      ? 'رمضان كريم — اختار هديتك الآن!'
                      : 'كل عام وأنتم بخير — اختار هديتك الآن!'}
                  </h2>
                </div>

                <p className="text-xs sm:text-sm text-amber-50/95 leading-relaxed">
                  {isRamadan ? (
                    <>
                      بمناسبة شهر رمضان المبارك، جهزنا لك <strong>عجلة حظ هدايا رمضان</strong>:
                      خصومات 5% و10%، توصيل مجاني، وقسائم شراء 50 ج و100 ج تتجدد كل 48 ساعة!
                    </>
                  ) : (
                    <>
                      بمناسبة أجواء الكريسماس والعام الجديد، جهزنا لك <strong>عجلة حظ الهدايا</strong>:
                      خصومات 5% و10%، توصيل مجاني، وقسائم شراء 50 ج و100 ج تتجدد كل 48 ساعة!
                    </>
                  )}
                </p>

                <div className="flex flex-col sm:flex-row items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      dismissWelcomePopup();
                      setWheelOpen(true);
                    }}
                    className="w-full sm:flex-1 inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-sm font-extrabold shadow-lg transition-colors cursor-pointer"
                  >
                    <Gift className="w-4 h-4" />
                    <span>اختار هديتك الآن</span>
                  </button>
                  <button
                    type="button"
                    onClick={dismissWelcomePopup}
                    className="w-full sm:w-auto py-3 px-4 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold transition-colors cursor-pointer"
                  >
                    لاحقاً
                  </button>
                </div>
              </div>
            </motion.div>
          </div>,
          document.body
        )}

      {/* Interactive Spin-the-Wheel Modal */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {wheelOpen && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                dir="rtl"
                role="dialog"
                aria-modal="true"
                aria-label={
                  isRamadan ? 'عجلة حظ هدايا رمضان كريم في سند' : 'عجلة حظ هدايا الكريسماس في سند'
                }
                className="fixed inset-0 z-[125] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
                onClick={() => !spinning && setWheelOpen(false)}
              >
                <motion.div
                  initial={{ opacity: 0, scale: 0.94, y: 14 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.94, y: 14 }}
                  transition={{ duration: 0.22 }}
                  onClick={(e) => e.stopPropagation()}
                  className={`w-full max-w-xl rounded-2xl overflow-hidden shadow-2xl border border-amber-300/40 text-white my-auto ${modalSurfaceGradient}`}
                >
                  {/* Modal Header */}
                  <div className="px-4 sm:px-6 py-3.5 bg-black/25 border-b border-white/15 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-9 h-9 rounded-xl bg-amber-400 text-slate-950 flex items-center justify-center shrink-0 shadow-xs">
                        {isRamadan ? <Moon className="w-5 h-5" /> : <Gift className="w-5 h-5" />}
                      </span>
                      <div className="min-w-0">
                        <h2 className="font-display text-base sm:text-lg font-extrabold truncate">
                          {isRamadan
                            ? 'عجلة هدايا رمضان كريم — سند'
                            : 'عجلة هدايا الكريسماس — سند'}
                        </h2>
                        <p className="text-[11px] text-amber-200 truncate">
                          اضغط للف العجلة واربح هديتك الفورية · تتجدد كل 48 ساعة
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={spinning}
                      onClick={() => setWheelOpen(false)}
                      aria-label="إغلاق عجلة الهدايا"
                      className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 disabled:opacity-40 text-white transition-colors shrink-0 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Wheel & Prize Body */}
                  <div className="p-4 sm:p-6 space-y-5">
                    <SpinWheelSvg rotationDeg={rotationDeg} theme={campaign.theme} />

                    {spinError && (
                      <div className="rounded-xl bg-rose-950/70 border border-rose-400/50 px-4 py-2.5 text-xs text-rose-100 text-center font-bold">
                        {spinError}
                      </div>
                    )}

                    {/* Result Card */}
                    {!spinning && displayedPrize && (
                      <motion.div
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        className={`rounded-2xl border p-4 text-center space-y-3 ${
                          displayedPrize.isWin
                            ? 'bg-emerald-950/75 border-amber-300/60'
                            : 'bg-slate-900/75 border-white/20'
                        }`}
                      >
                        <div className="flex items-center justify-center gap-2 text-amber-300">
                          {displayedPrize.isWin ? (
                            <PartyPopper className="w-5 h-5" />
                          ) : (
                            <RotateCcw className="w-5 h-5 text-slate-300" />
                          )}
                          <h3 className="font-display text-base sm:text-lg font-extrabold text-white">
                            {displayedPrize.titleAr}
                          </h3>
                        </div>

                        <p className="text-xs text-amber-50/90 leading-relaxed">
                          {displayedPrize.descriptionAr}
                        </p>

                        {displayedPrize.isWin && displayedPrize.promoCode && (
                          <div className="space-y-2.5 pt-1">
                            {spinRecord?.redeemed ? (
                              <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-300">
                                <CheckCircle2 className="w-4 h-4" />
                                <span>تم استخدام هديتك بنجاح في طلبك!</span>
                              </div>
                            ) : (
                              <>
                                <div className="flex items-center justify-center gap-2 flex-wrap">
                                  <span
                                    dir="ltr"
                                    className="font-mono text-sm font-black tracking-wider px-4 py-1.5 rounded-lg bg-amber-400 text-slate-950 shadow-xs"
                                  >
                                    {displayedPrize.promoCode}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleCopyCode(displayedPrize.promoCode)}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-bold transition-colors cursor-pointer"
                                  >
                                    {copiedCode ? (
                                      <>
                                        <Check className="w-3.5 h-3.5 text-emerald-300" />
                                        <span>تم النسخ</span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="w-3.5 h-3.5" />
                                        <span>نسخ الكود</span>
                                      </>
                                    )}
                                  </button>
                                </div>

                                {onOpenCart && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setWheelOpen(false);
                                      onOpenCart();
                                    }}
                                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold transition-colors cursor-pointer shadow-md"
                                  >
                                    <ShoppingCart className="w-4 h-4" />
                                    <span>افتح السلة وفعّل هديتك بضغطة زر</span>
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        )}
                      </motion.div>
                    )}

                    {/* Action Area */}
                    <div className="space-y-2.5 text-center">
                      {!userUid ? (
                        <button
                          type="button"
                          onClick={handleSpinWheel}
                          className="w-full inline-flex items-center justify-center gap-2 py-3.5 px-5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-sm font-extrabold shadow-lg transition-colors cursor-pointer"
                        >
                          <LogIn className="w-4 h-4" />
                          <span>سجّل الدخول الآن للف العجلة وحفظ هديتك</span>
                        </button>
                      ) : isOnCooldown ? (
                        <div className="rounded-xl bg-black/30 border border-white/15 px-4 py-3 flex flex-col sm:flex-row items-center justify-center gap-2 text-xs">
                          <div className="inline-flex items-center gap-1.5 text-amber-200 font-bold">
                            <Clock className="w-4 h-4 shrink-0" />
                            <span>تتجدد فرصتك القادمة خلال:</span>
                          </div>
                          <span
                            dir="ltr"
                            className="font-mono text-sm font-black text-white bg-white/10 px-3 py-1 rounded-lg"
                          >
                            {formatRemaining48h(cooldownRemainingMs)}
                          </span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={handleSpinWheel}
                          disabled={spinning || spinLoading}
                          className="w-full inline-flex items-center justify-center gap-2 py-3.5 px-5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-65 text-slate-950 text-sm sm:text-base font-extrabold shadow-xl transition-all cursor-pointer"
                        >
                          {spinning ? (
                            <>
                              <Loader2 className="w-5 h-5 animate-spin" />
                              <span>العجلة تدور... حظاً سعيداً!</span>
                            </>
                          ) : (
                            <>
                              <Star className="w-5 h-5 fill-current" />
                              <span>لف العجلة واختار هديتك الآن</span>
                            </>
                          )}
                        </button>
                      )}

                      <p className="text-[11px] text-amber-100/80">
                        الهدايا المتاحة: خصم 5% · خصم 10% · توصيل مجاناً · قسيمة 50 ج (حد أدنى 300 ج) · قسيمة 100 ج (حد أدنى 500 ج)
                      </p>
                    </div>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
}

/**
 * Persistent festive ribbon displayed under the header while the Owner enables Christmas or Ramadan Kareem.
 * Pure festive celebration (NO delay warning) with seasonal artwork & "اختار هديتك الآن" CTA.
 */
export function ChristmasFestiveBanner({ userUid }: { userUid: string | null }) {
  const campaign = useChristmasCampaign();
  const [effectMuted, setEffectMuted] = useLocalChristmasEffectMuted();
  const { spinRecord } = useChristmasUserSpin(userUid);

  if (!campaign.enabled) return null;

  const isRamadan = campaign.theme === 'ramadan';
  const activePrize =
    spinRecord && !spinRecord.redeemed && spinRecord.nextSpinAtMs > Date.now()
      ? getChristmasPrizeById(spinRecord.prizeId, spinRecord.promoCode || campaign.theme)
      : null;

  return (
    <div
      dir="rtl"
      className={`w-full text-white border-b border-amber-300/35 shadow-sm relative overflow-hidden ${
        isRamadan
          ? 'bg-gradient-to-l from-[#0F172A] via-[#064E3B] to-[#78350F]'
          : 'bg-gradient-to-l from-[#7F1D1D] via-[#991B1B] to-[#064E3B]'
      }`}
    >
      {isRamadan && <RamadanMiniBuntingStrip className="w-full h-4 opacity-95" />}
      <div className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          {isRamadan ? (
            <div className="flex items-center gap-1 shrink-0">
              <OrnateRamadanLanternSvg
                variant="emerald"
                chainLength={0}
                className="w-8 h-11 shrink-0 drop-shadow-sm"
              />
              <GrandRamadanCrescentSvg className="w-9 h-9 hidden sm:block shrink-0 drop-shadow-sm" />
            </div>
          ) : (
            <ChristmasTreeWithGiftsSvg className="w-10 h-11 shrink-0 drop-shadow-sm" />
          )}

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm font-extrabold text-amber-200">
              <span>{isRamadan ? 'رمضان كريم في سند' : 'احتفالات الكريسماس في سند'}</span>
              <span className="text-white/50" aria-hidden="true">
                ·
              </span>
              <span className="text-white font-bold text-xs">
                {activePrize && activePrize.isWin
                  ? `هديتك الجاهزة: ${activePrize.titleAr} (${activePrize.promoCode})`
                  : isRamadan
                    ? 'فانوس وهلال رمضان جابلك هدية — لف عجلة الحظ الآن!'
                    : 'بابا نويل جاب لك هدية — لف عجلة الحظ الآن!'}
              </span>
            </div>
            <p className="text-[11px] text-amber-50/90 leading-snug mt-0.5 truncate">
              خصم 5% أو 10% · توصيل مجاني · قسائم 50 ج و100 ج تتجدد كل 48 ساعة
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={openChristmasGiftWheel}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold shadow-md transition-colors whitespace-nowrap cursor-pointer"
          >
            <Gift className="w-4 h-4 shrink-0" />
            <span>{activePrize && activePrize.isWin ? 'عرض هديتي' : 'اختار هديتك الآن'}</span>
          </button>

          <button
            type="button"
            onClick={() => setEffectMuted(!effectMuted)}
            title={
              isRamadan
                ? effectMuted
                  ? 'تشغيل الفانوس والهلال'
                  : 'إيقاف الفانوس والهلال'
                : effectMuted
                  ? 'تشغيل الثلج وبابا نويل'
                  : 'إيقاف الثلج وبابا نويل'
            }
            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer"
          >
            {isRamadan ? (
              <Moon className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            ) : (
              <Snowflake className="w-3.5 h-3.5 text-sky-200 shrink-0" />
            )}
            <span className="hidden sm:inline">
              {effectMuted ? 'تشغيل التأثير' : 'إيقاف التأثير'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Owner-only seasonal campaign selector (Ramadan Kareem OR Christmas + Gift Wheel).
 * Rendered exclusively for the Site Owner (enforced in both UI and Firestore security rules).
 */
export function ChristmasOwnerToggleButton({
  actorUid,
  actorName,
}: {
  actorUid: string;
  actorName: string;
}) {
  const campaign = useChristmasCampaign();
  const [menuOpen, setMenuOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const showFeedback = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(null), 3500);
  };

  const handleSelectTheme = async (theme: FestiveCampaignTheme) => {
    if (saving) return;
    const isAlreadyActive = campaign.enabled && campaign.theme === theme;
    const nextEnabled = !isAlreadyActive;
    setSaving(true);
    setMenuOpen(false);
    try {
      await saveChristmasCampaignEnabled({
        enabled: nextEnabled,
        theme,
        actorUid,
        actorName,
      });
      if (!nextEnabled) {
        showFeedback('تم إيقاف الاحتفالية الموسمية');
      } else if (theme === 'ramadan') {
        showFeedback('تم تفعيل رمضان كريم والفانوس وعجلة الهدايا');
      } else {
        showFeedback('تم تفعيل الكريسماس وبابا نويل وعجلة الهدايا');
      }
    } catch {
      showFeedback('تعذّر تحديث الاحتفالية الموسمية');
    } finally {
      setSaving(false);
    }
  };

  const handleDisable = async () => {
    if (saving) return;
    setSaving(true);
    setMenuOpen(false);
    try {
      await saveChristmasCampaignEnabled({
        enabled: false,
        theme: campaign.theme,
        actorUid,
        actorName,
      });
      showFeedback('تم إيقاف الاحتفالية الموسمية');
    } catch {
      showFeedback('تعذّر إيقاف الاحتفالية');
    } finally {
      setSaving(false);
    }
  };

  const isRamadanActive = campaign.enabled && campaign.theme === 'ramadan';
  const isChristmasActive = campaign.enabled && campaign.theme === 'christmas';

  const triggerStyle = isRamadanActive
    ? 'bg-gradient-to-l from-[#0F172A] via-[#065F46] to-[#B45309] text-white shadow-sm ring-2 ring-amber-300/80'
    : isChristmasActive
      ? 'bg-gradient-to-l from-[#991B1B] to-[#065F46] text-white shadow-sm ring-2 ring-amber-300/80'
      : 'bg-amber-50 hover:bg-amber-100 text-amber-950 border border-amber-300';

  return (
    <div ref={containerRef} className="relative inline-flex items-center gap-1.5">
      <button
        type="button"
        onClick={() => setMenuOpen((prev) => !prev)}
        disabled={saving || campaign.isLoading}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        title="تفعيل احتفالية رمضان كريم أو الكريسماس وعجلة الهدايا (خاص بالمالك فقط)"
        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-extrabold transition-all whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${triggerStyle}`}
      >
        {saving ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
        ) : isRamadanActive ? (
          <Moon className="w-3.5 h-3.5 text-amber-300 shrink-0" />
        ) : (
          <Gift className={`w-3.5 h-3.5 shrink-0 ${isChristmasActive ? 'text-amber-300' : 'text-amber-700'}`} />
        )}
        <span>
          {isRamadanActive
            ? 'رمضان كريم مفعّل'
            : isChristmasActive
              ? 'الكريسماس مفعّل'
              : 'احتفاليات وعجلة الهدايا'}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 transition-transform ${menuOpen ? 'rotate-180' : ''}`}
        />
      </button>

      {feedback && (
        <span className="text-[11px] font-bold text-emerald-900 bg-emerald-50 border border-emerald-200 px-2 py-1 rounded-md whitespace-nowrap">
          {feedback}
        </span>
      )}

      {menuOpen && (
        <div
          role="menu"
          dir="rtl"
          className="absolute top-full right-0 sm:right-auto sm:left-0 mt-2 w-72 sm:w-80 bg-white border border-slate-200 rounded-xl shadow-2xl z-50 overflow-hidden"
        >
          <div className="px-3.5 py-2.5 bg-[#13202C] text-white flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-extrabold">الاحتفاليات وعجلة الهدايا (للمالك فقط)</div>
              <div className="text-[10px] text-slate-300">
                بدون تنبيه تأخير — عجلة 6 جوائز تتجدد كل 48 ساعة
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMenuOpen(false)}
              aria-label="إغلاق القائمة"
              className="p-1 text-slate-300 hover:text-white rounded cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="p-2 space-y-1.5">
            <button
              type="button"
              role="menuitem"
              onClick={() => handleSelectTheme('ramadan')}
              className={`w-full text-right p-2.5 rounded-xl border transition-all flex items-start gap-2.5 cursor-pointer ${
                isRamadanActive
                  ? 'bg-emerald-50/90 border-emerald-500'
                  : 'bg-white border-amber-200 hover:border-amber-400 hover:bg-amber-50/40'
              }`}
            >
              <div className="w-9 h-9 rounded-lg border bg-gradient-to-br from-[#0F172A] via-[#065F46] to-[#B45309] text-amber-200 border-amber-300/60 flex items-center justify-center shrink-0 mt-0.5">
                <Moon className="w-4.5 h-4.5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-[#13202C]">
                    رمضان كريم وعجلة الهدايا
                  </span>
                  {isRamadanActive && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded-md">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>مفعّل</span>
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-600 leading-snug mt-0.5">
                  فوانيس مضيئة وهلال رمضان وزينة وأنوار متلألئة + عجلة حظ الهدايا
                </p>
              </div>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => handleSelectTheme('christmas')}
              className={`w-full text-right p-2.5 rounded-xl border transition-all flex items-start gap-2.5 cursor-pointer ${
                isChristmasActive
                  ? 'bg-rose-50/90 border-rose-500'
                  : 'bg-white border-rose-200 hover:border-rose-400 hover:bg-rose-50/40'
              }`}
            >
              <div className="w-9 h-9 rounded-lg border bg-gradient-to-br from-rose-600 to-emerald-700 text-amber-200 border-amber-300/60 flex items-center justify-center shrink-0 mt-0.5">
                <Gift className="w-4.5 h-4.5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-[#13202C]">
                    الكريسماس وعجلة الهدايا
                  </span>
                  {isChristmasActive && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded-md">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>مفعّل</span>
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-600 leading-snug mt-0.5">
                  بابا نويل وعربيته وشجرة الكريسماس والثلوج + عجلة حظ الهدايا
                </p>
              </div>
            </button>
          </div>

          {campaign.enabled && (
            <div className="p-2 pt-0">
              <button
                type="button"
                role="menuitem"
                onClick={handleDisable}
                className="w-full py-2 px-3 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Power className="w-3.5 h-3.5" />
                <span>إيقاف الاحتفالية الحالية</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
