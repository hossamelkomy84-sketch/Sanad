import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Clock,
  CloudRain,
  Droplets,
  Flame,
  Gift,
  Loader2,
  Moon,
  PartyPopper,
  Power,
  Sparkles,
  X,
} from 'lucide-react';
import {
  DELAY_MODE_LIST,
  DELAY_MODE_PRESETS,
  OperationalDelayMode,
  saveWeatherRainAlert,
  useLocalRainEffectMuted,
  useWeatherRainAlert,
} from '../utils/weatherRainAlert';
import {
  FestiveCampaignTheme,
  saveChristmasCampaignEnabled,
  useChristmasCampaign,
} from '../utils/christmasCampaign';

const DELAY_MODAL_DISMISSED_KEY = 'sanad_delay_notice_dismissed_v2';

interface RainDrop {
  x: number;
  y: number;
  len: number;
  speedY: number;
  speedX: number;
  opacity: number;
  width: number;
  layer: 0 | 1;
}

interface SplashRipple {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  opacity: number;
}

interface FestiveBalloon {
  x: number;
  y: number;
  radiusX: number;
  radiusY: number;
  speedY: number;
  swayAmp: number;
  swaySpeed: number;
  phase: number;
  color: string;
  highlight: string;
  opacity: number;
  stringLen: number;
}

interface ConfettiBit {
  x: number;
  y: number;
  size: number;
  speedY: number;
  speedX: number;
  angle: number;
  spin: number;
  color: string;
  opacity: number;
}

const BALLOON_PALETTE: Array<{ color: string; highlight: string }> = [
  { color: '#F59E0B', highlight: '#FDE68A' }, // Gold
  { color: '#10B981', highlight: '#A7F3D0' }, // Emerald
  { color: '#38BDF8', highlight: '#BAE6FD' }, // Sky
  { color: '#F43F5E', highlight: '#FECDD3' }, // Rose
  { color: '#A855F7', highlight: '#E9D5FF' }, // Violet
  { color: '#FB7185', highlight: '#FFE4E6' }, // Coral
  { color: '#EAB308', highlight: '#FEF08A' }, // Warm Yellow
];

function ModeIcon({
  mode,
  className = 'w-4 h-4',
}: {
  mode: OperationalDelayMode;
  className?: string;
}) {
  if (mode === 'holiday') return <PartyPopper className={className} />;
  if (mode === 'peak_hours') return <Flame className={className} />;
  return <CloudRain className={className} />;
}

/**
 * Full-screen atmospheric canvas effect (Falling Rain OR Rising Eid Balloons) + App-open Notice Modal.
 * Renders whenever any operational delay alert mode (`rain`, `holiday`, `peak_hours`) is active.
 * Completely non-blocking (`pointer-events-none`) so touch, clicks, and scrolling stay 100% smooth.
 */
export function RainWeatherOverlay({
  suppressEntryModal = false,
}: { suppressEntryModal?: boolean } = {}) {
  const alertState = useWeatherRainAlert();
  const [effectMuted, setEffectMuted] = useLocalRainEffectMuted();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [showEntryModal, setShowEntryModal] = useState(false);

  const preset = DELAY_MODE_PRESETS[alertState.mode];
  const sessionKey = `${alertState.mode}:${alertState.updatedAtMs || 'active'}`;

  // Show the alert modal once when opening the app while any delay mode is active
  useEffect(() => {
    if (!alertState.enabled || suppressEntryModal) {
      setShowEntryModal(false);
      return;
    }
    try {
      const dismissedKey = window.sessionStorage.getItem(DELAY_MODAL_DISMISSED_KEY);
      if (dismissedKey !== sessionKey) {
        setShowEntryModal(true);
      }
    } catch {
      setShowEntryModal(true);
    }
  }, [alertState.enabled, sessionKey, suppressEntryModal]);

  const dismissEntryModal = () => {
    setShowEntryModal(false);
    try {
      window.sessionStorage.setItem(DELAY_MODAL_DISMISSED_KEY, sessionKey);
    } catch {
      // Ignore storage errors
    }
  };

  // Lightweight 60fps HTML5 canvas renderer for Rain & Holiday Balloons
  useEffect(() => {
    const shouldRenderCanvas =
      alertState.enabled &&
      !effectMuted &&
      (alertState.mode === 'rain' || alertState.mode === 'holiday');

    if (!shouldRenderCanvas) return;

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

    if (alertState.mode === 'rain') {
      const dropCount = width < 640 ? 62 : width < 1024 ? 95 : 130;
      const drops: RainDrop[] = [];
      const splashes: SplashRipple[] = [];

      const createDrop = (randomY: boolean): RainDrop => {
        const isForeground = Math.random() > 0.48;
        const layer: 0 | 1 = isForeground ? 1 : 0;
        return {
          x: Math.random() * (width + 180) - 60,
          y: randomY ? Math.random() * height : -20 - Math.random() * 120,
          len: isForeground ? 14 + Math.random() * 14 : 9 + Math.random() * 9,
          speedY: isForeground ? 10.5 + Math.random() * 5.5 : 6.5 + Math.random() * 3.5,
          speedX: isForeground ? -1.9 - Math.random() * 0.9 : -1.1 - Math.random() * 0.6,
          opacity: isForeground ? 0.34 + Math.random() * 0.24 : 0.16 + Math.random() * 0.15,
          width: isForeground ? 1.35 : 0.95,
          layer,
        };
      };

      for (let i = 0; i < dropCount; i += 1) {
        drops.push(createDrop(true));
      }

      const renderRain = (now: number) => {
        rafId = window.requestAnimationFrame(renderRain);
        if (document.hidden) {
          lastTime = now;
          return;
        }
        const dt = Math.min(2.2, Math.max(0.4, (now - lastTime) / 16.667));
        lastTime = now;

        ctx.clearRect(0, 0, width, height);
        ctx.lineCap = 'round';

        const topMist = ctx.createLinearGradient(0, 0, 0, Math.min(180, height * 0.24));
        topMist.addColorStop(0, 'rgba(14, 58, 99, 0.08)');
        topMist.addColorStop(1, 'rgba(14, 58, 99, 0)');
        ctx.fillStyle = topMist;
        ctx.fillRect(0, 0, width, Math.min(180, height * 0.24));

        for (let i = 0; i < drops.length; i += 1) {
          const d = drops[i];
          d.x += d.speedX * dt;
          d.y += d.speedY * dt;

          const tailX = d.x - d.speedX * (d.len / d.speedY);
          const tailY = d.y - d.len;

          ctx.beginPath();
          ctx.moveTo(tailX, tailY);
          ctx.lineTo(d.x, d.y);
          ctx.lineWidth = d.width;
          ctx.strokeStyle =
            d.layer === 1
              ? `rgba(125, 211, 252, ${d.opacity.toFixed(3)})`
              : `rgba(56, 189, 248, ${d.opacity.toFixed(3)})`;
          ctx.stroke();

          if (d.y > height - 8) {
            if (d.layer === 1 && splashes.length < 18 && Math.random() < 0.28) {
              splashes.push({
                x: d.x,
                y: height - 4 - Math.random() * 14,
                radius: 1,
                maxRadius: 6 + Math.random() * 6,
                opacity: 0.32,
              });
            }
            drops[i] = createDrop(false);
          } else if (d.x < -80) {
            d.x = width + 40;
          }
        }

        for (let i = splashes.length - 1; i >= 0; i -= 1) {
          const s = splashes[i];
          s.radius += 0.42 * dt;
          s.opacity -= 0.022 * dt;
          if (s.opacity <= 0.01 || s.radius >= s.maxRadius) {
            splashes.splice(i, 1);
            continue;
          }
          ctx.beginPath();
          ctx.ellipse(s.x, s.y, s.radius, s.radius * 0.32, 0, 0, Math.PI * 2);
          ctx.lineWidth = 1;
          ctx.strokeStyle = `rgba(125, 211, 252, ${s.opacity.toFixed(3)})`;
          ctx.stroke();
        }
      };

      rafId = window.requestAnimationFrame(renderRain);
    } else if (alertState.mode === 'holiday') {
      // Rising colorful Eid celebration balloons + gentle sparkling confetti
      const balloonCount = width < 640 ? 14 : width < 1024 ? 20 : 26;
      const confettiCount = width < 640 ? 18 : 30;
      const balloons: FestiveBalloon[] = [];
      const confetti: ConfettiBit[] = [];

      const createBalloon = (randomY: boolean): FestiveBalloon => {
        const pal = BALLOON_PALETTE[Math.floor(Math.random() * BALLOON_PALETTE.length)];
        const radiusX = 16 + Math.random() * 13;
        return {
          x: 24 + Math.random() * Math.max(80, width - 48),
          y: randomY ? Math.random() * (height + 140) : height + 70 + Math.random() * 220,
          radiusX,
          radiusY: radiusX * (1.18 + Math.random() * 0.1),
          speedY: 0.85 + Math.random() * 1.15,
          swayAmp: 0.35 + Math.random() * 0.55,
          swaySpeed: 0.015 + Math.random() * 0.018,
          phase: Math.random() * Math.PI * 2,
          color: pal.color,
          highlight: pal.highlight,
          opacity: 0.42 + Math.random() * 0.24,
          stringLen: 28 + Math.random() * 20,
        };
      };

      const createConfetti = (randomY: boolean): ConfettiBit => {
        const pal = BALLOON_PALETTE[Math.floor(Math.random() * BALLOON_PALETTE.length)];
        return {
          x: Math.random() * width,
          y: randomY ? Math.random() * height : -15 - Math.random() * 80,
          size: 4 + Math.random() * 4,
          speedY: 0.7 + Math.random() * 1.1,
          speedX: (Math.random() - 0.5) * 0.7,
          angle: Math.random() * Math.PI * 2,
          spin: (Math.random() - 0.5) * 0.08,
          color: pal.color,
          opacity: 0.38 + Math.random() * 0.25,
        };
      };

      for (let i = 0; i < balloonCount; i += 1) {
        balloons.push(createBalloon(true));
      }
      for (let i = 0; i < confettiCount; i += 1) {
        confetti.push(createConfetti(true));
      }

      const renderHoliday = (now: number) => {
        rafId = window.requestAnimationFrame(renderHoliday);
        if (document.hidden) {
          lastTime = now;
          return;
        }
        const dt = Math.min(2.2, Math.max(0.4, (now - lastTime) / 16.667));
        lastTime = now;

        ctx.clearRect(0, 0, width, height);

        // Draw subtle festive confetti bits gently drifting
        for (let i = 0; i < confetti.length; i += 1) {
          const c = confetti[i];
          c.y += c.speedY * dt;
          c.x += c.speedX * dt;
          c.angle += c.spin * dt;
          if (c.y > height + 20) {
            confetti[i] = createConfetti(false);
            continue;
          }
          ctx.save();
          ctx.translate(c.x, c.y);
          ctx.rotate(c.angle);
          ctx.globalAlpha = c.opacity;
          ctx.fillStyle = c.color;
          ctx.fillRect(-c.size / 2, -c.size / 3, c.size, c.size * 0.65);
          ctx.restore();
        }

        // Draw rising Eid balloons with glossy highlight, knot, and wavy string
        for (let i = 0; i < balloons.length; i += 1) {
          const b = balloons[i];
          b.phase += b.swaySpeed * dt;
          b.y -= b.speedY * dt;
          const swayX = Math.sin(b.phase) * b.swayAmp;
          b.x += swayX * dt;

          if (b.y < -b.radiusY - b.stringLen - 30) {
            balloons[i] = createBalloon(false);
            continue;
          }

          ctx.save();
          ctx.globalAlpha = b.opacity;

          // Wavy balloon string
          ctx.beginPath();
          const knotY = b.y + b.radiusY + 2;
          ctx.moveTo(b.x, knotY);
          const wave = Math.sin(b.phase * 1.6) * 5;
          ctx.quadraticCurveTo(
            b.x + wave,
            knotY + b.stringLen * 0.5,
            b.x - wave * 0.6,
            knotY + b.stringLen
          );
          ctx.lineWidth = 1.1;
          ctx.strokeStyle = 'rgba(100, 116, 139, 0.55)';
          ctx.stroke();

          // Balloon knot triangle
          ctx.beginPath();
          ctx.moveTo(b.x - 3.2, knotY + 2.5);
          ctx.lineTo(b.x + 3.2, knotY + 2.5);
          ctx.lineTo(b.x, knotY - 2);
          ctx.closePath();
          ctx.fillStyle = b.color;
          ctx.fill();

          // Balloon body oval with soft radial shading
          const grad = ctx.createRadialGradient(
            b.x - b.radiusX * 0.32,
            b.y - b.radiusY * 0.32,
            b.radiusX * 0.1,
            b.x,
            b.y,
            b.radiusY * 1.15
          );
          grad.addColorStop(0, b.highlight);
          grad.addColorStop(0.45, b.color);
          grad.addColorStop(1, b.color);

          ctx.beginPath();
          ctx.ellipse(b.x, b.y, b.radiusX, b.radiusY, 0, 0, Math.PI * 2);
          ctx.fillStyle = grad;
          ctx.fill();

          // Crisp specular highlight on upper-left of balloon
          ctx.beginPath();
          ctx.ellipse(
            b.x - b.radiusX * 0.36,
            b.y - b.radiusY * 0.34,
            b.radiusX * 0.18,
            b.radiusY * 0.28,
            -0.35,
            0,
            Math.PI * 2
          );
          ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
          ctx.fill();

          ctx.restore();
        }
      };

      rafId = window.requestAnimationFrame(renderHoliday);
    }

    window.addEventListener('resize', resize, { passive: true });
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [alertState.enabled, alertState.mode, effectMuted]);

  if (!alertState.enabled) return null;

  const isHoliday = alertState.mode === 'holiday';
  const isPeak = alertState.mode === 'peak_hours';
  const hasVisualCanvas = preset.hasVisualEffect && !effectMuted;

  const modalTheme = isHoliday
    ? {
        card: 'bg-gradient-to-b from-[#064E3B] via-[#065F46] to-[#0B3B31] border-amber-300/45',
        iconBox: 'bg-amber-400/20 border-amber-300/45 text-amber-300',
        subtitle: 'text-amber-200',
        body: 'text-emerald-50/95',
        pill: 'bg-white/12 border-amber-300/30 text-amber-200',
        primaryBtn: 'bg-amber-400 hover:bg-amber-300 text-slate-950',
      }
    : isPeak
      ? {
          card: 'bg-gradient-to-b from-[#3B1D0A] via-[#5C2B0E] to-[#2B1508] border-orange-400/40',
          iconBox: 'bg-orange-400/20 border-orange-300/40 text-orange-300',
          subtitle: 'text-orange-200',
          body: 'text-orange-50/95',
          pill: 'bg-white/10 border-orange-300/25 text-amber-200',
          primaryBtn: 'bg-orange-400 hover:bg-orange-300 text-slate-950',
        }
      : {
          card: 'bg-gradient-to-b from-[#0E2A47] via-[#13385B] to-[#0F263D] border-sky-400/35',
          iconBox: 'bg-sky-400/20 border-sky-300/35 text-sky-300',
          subtitle: 'text-sky-200',
          body: 'text-sky-100/95',
          pill: 'bg-white/10 border-sky-300/20 text-amber-200',
          primaryBtn: 'bg-sky-400 hover:bg-sky-300 text-slate-950',
        };

  return (
    <>
      {/* Full-viewport animated visual overlay (Rain drops OR Festive Eid Balloons) */}
      {hasVisualCanvas && (
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="fixed inset-0 z-[45] pointer-events-none select-none"
        />
      )}

      {/* App-open operational delay / Eid celebration popup */}
      {showEntryModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={preset.bannerTitleAr}
          className="fixed inset-0 z-[85] flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-[2px]"
          onClick={dismissEntryModal}
        >
          <div
            className={`relative w-full max-w-md rounded-2xl overflow-hidden text-white shadow-2xl border ${modalTheme.card}`}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={dismissEntryModal}
              aria-label="إغلاق التنبيه"
              className="absolute top-3 left-3 p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white/90 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="p-6 text-center space-y-4">
              <div
                className={`mx-auto w-16 h-16 rounded-2xl border flex items-center justify-center shadow-inner ${modalTheme.iconBox}`}
              >
                <ModeIcon mode={alertState.mode} className="w-9 h-9 animate-pulse" />
              </div>

              <div className="space-y-1.5">
                <div
                  className={`inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wide ${modalTheme.subtitle}`}
                >
                  {isHoliday ? (
                    <Sparkles className="w-3.5 h-3.5" />
                  ) : isPeak ? (
                    <Flame className="w-3.5 h-3.5" />
                  ) : (
                    <Droplets className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {isHoliday
                      ? 'تهنئة وتنبيه من أسرة سند'
                      : isPeak
                        ? 'تنبيه تشغيل في سند'
                        : 'تنبيه حالة الطقس في سند'}
                  </span>
                </div>
                <h2 className="font-display text-xl font-extrabold text-white">
                  {preset.modalTitleAr}
                </h2>
              </div>

              <p className={`text-sm leading-relaxed font-medium ${modalTheme.body}`}>
                {alertState.message || preset.defaultMessage}
              </p>

              <div
                className={`rounded-xl border px-4 py-2.5 flex items-center justify-center gap-2 text-xs font-bold ${modalTheme.pill}`}
              >
                <Clock className="w-4 h-4 shrink-0" />
                <span>
                  التأخير المتوقع على بعض الأوردرات: من {alertState.delayMinMinutes} إلى{' '}
                  {alertState.delayMaxMinutes} دقيقة
                </span>
              </div>

              <div className="flex flex-col sm:flex-row items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={dismissEntryModal}
                  className={`w-full sm:flex-1 py-2.5 px-4 rounded-xl text-sm font-extrabold transition-colors cursor-pointer shadow-lg ${modalTheme.primaryBtn}`}
                >
                  {isHoliday ? 'وأنتم بخير، متابعة' : 'حسناً، شكراً لتوضيحكم'}
                </button>
                {preset.hasVisualEffect && (
                  <button
                    type="button"
                    onClick={() => setEffectMuted(!effectMuted)}
                    className="w-full sm:w-auto py-2.5 px-3.5 rounded-xl bg-white/12 hover:bg-white/22 text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {effectMuted ? preset.unmuteEffectLabelAr : preset.muteEffectLabelAr}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/**
 * Persistent top alert bar displayed under the app header while any delay mode is active.
 */
export function RainWeatherBanner() {
  const alertState = useWeatherRainAlert();
  const [effectMuted, setEffectMuted] = useLocalRainEffectMuted();

  if (!alertState.enabled) return null;

  const preset = DELAY_MODE_PRESETS[alertState.mode];
  const isHoliday = alertState.mode === 'holiday';
  const isPeak = alertState.mode === 'peak_hours';

  const bannerStyles = isHoliday
    ? {
        bar: 'bg-gradient-to-l from-[#064E3B] via-[#047857] to-[#0F766E] border-amber-300/35',
        iconBox: 'bg-amber-400/20 border-amber-300/40 text-amber-200',
        heading: 'text-amber-200',
        pill: 'text-emerald-950 bg-amber-300',
      }
    : isPeak
      ? {
          bar: 'bg-gradient-to-l from-[#431407] via-[#7C2D12] to-[#9A3412] border-orange-400/35',
          iconBox: 'bg-orange-400/20 border-orange-300/35 text-orange-200',
          heading: 'text-orange-200',
          pill: 'text-amber-100 bg-white/15',
        }
      : {
          bar: 'bg-gradient-to-l from-[#0C2640] via-[#133A5E] to-[#1A4D7A] border-sky-400/30',
          iconBox: 'bg-sky-400/20 border-sky-300/35 text-sky-300',
          heading: 'text-sky-200',
          pill: 'text-amber-200 bg-white/10',
        };

  return (
    <div className={`w-full text-white border-b shadow-sm ${bannerStyles.bar}`}>
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
          <div
            className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 sm:mt-0 ${bannerStyles.iconBox}`}
          >
            <ModeIcon mode={alertState.mode} className="w-4.5 h-4.5 animate-pulse" />
          </div>
          <div className="min-w-0">
            <div className={`flex flex-wrap items-center gap-2 text-xs font-extrabold ${bannerStyles.heading}`}>
              <span>{preset.bannerTitleAr}</span>
              <span className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${bannerStyles.pill}`}>
                تأخير محتمل {alertState.delayMinMinutes} – {alertState.delayMaxMinutes} دقيقة
              </span>
            </div>
            <p className="text-xs text-white/95 leading-relaxed mt-0.5">
              {alertState.message || preset.defaultMessage}
            </p>
          </div>
        </div>

        {preset.hasVisualEffect && (
          <button
            type="button"
            onClick={() => setEffectMuted(!effectMuted)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/14 hover:bg-white/24 border border-white/25 text-white text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isHoliday ? (
              <Sparkles className="w-3.5 h-3.5 text-amber-200" />
            ) : (
              <Droplets className="w-3.5 h-3.5 text-sky-200" />
            )}
            <span>{effectMuted ? preset.unmuteEffectLabelAr : preset.muteEffectLabelAr}</span>
          </button>
        )}
      </div>
    </div>
  );
}

interface RainAlertToggleButtonProps {
  actorUid: string;
  actorName: string;
  actorRole: string;
  isSiteOwner?: boolean;
}

/**
 * 3-mode operational delay selector dropdown for Owner, CEO, General Supervisor, and Store Ops Supervisor:
 * 1. الأمطار (15-30 min + falling rain)
 * 2. الأعياد (30-45 min + Eid greeting + rising balloons)
 * 3. ساعات الذروة (30-45 min + peak-hours delay notice)
 * + Owner-only festive Christmas & Gift Wheel mode (no delay)
 */
export function RainAlertToggleButton({
  actorUid,
  actorName,
  actorRole,
  isSiteOwner = false,
}: RainAlertToggleButtonProps) {
  const alertState = useWeatherRainAlert();
  const christmasState = useChristmasCampaign();
  const [menuOpen, setMenuOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, [menuOpen]);

  const showTempFeedback = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(null), 3500);
  };

  const handleSelectMode = async (mode: OperationalDelayMode) => {
    if (saving) return;
    const preset = DELAY_MODE_PRESETS[mode];
    // Clicking the already-active mode disables it; clicking another mode switches directly to it
    const nextEnabled = !(alertState.enabled && alertState.mode === mode);
    setSaving(true);
    setMenuOpen(false);
    try {
      await saveWeatherRainAlert({
        enabled: nextEnabled,
        mode,
        message: preset.defaultMessage,
        delayMinMinutes: preset.delayMinMinutes,
        delayMaxMinutes: preset.delayMaxMinutes,
        actorUid,
        actorName,
        actorRole,
      });
      showTempFeedback(
        nextEnabled ? `تم تفعيل تنبيه «${preset.shortLabelAr}» للجميع` : 'تم إيقاف تنبيه التأخير'
      );
    } catch {
      showTempFeedback('تعذّر تحديث التنبيه، حاول مجدداً');
    } finally {
      setSaving(false);
    }
  };

  const handleDisable = async () => {
    if (saving) return;
    setSaving(true);
    setMenuOpen(false);
    try {
      await saveWeatherRainAlert({
        enabled: false,
        mode: alertState.mode,
        actorUid,
        actorName,
        actorRole,
      });
      showTempFeedback('تم إيقاف التنبيه والعودة للوضع الطبيعي');
    } catch {
      showTempFeedback('تعذّر إيقاف التنبيه، حاول مجدداً');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleFestiveCampaign = async (theme: FestiveCampaignTheme) => {
    if (saving || !isSiteOwner) return;
    const isAlreadyActive = christmasState.enabled && christmasState.theme === theme;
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
        showTempFeedback('تم إيقاف الاحتفالية الموسمية');
      } else if (theme === 'ramadan') {
        showTempFeedback('تم تفعيل تأثيرات رمضان كريم وعجلة الهدايا للجميع');
      } else {
        showTempFeedback('تم تفعيل تأثيرات الكريسماس وعجلة الهدايا للجميع');
      }
    } catch {
      showTempFeedback('تعذّر تحديث الاحتفالية الموسمية');
    } finally {
      setSaving(false);
    }
  };

  const activePreset = DELAY_MODE_PRESETS[alertState.mode];

  const triggerClass = !alertState.enabled
    ? 'bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-300'
    : alertState.mode === 'holiday'
      ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm ring-2 ring-amber-300/70'
      : alertState.mode === 'peak_hours'
        ? 'bg-orange-600 hover:bg-orange-700 text-white shadow-sm ring-2 ring-orange-300/70'
        : 'bg-sky-600 hover:bg-sky-700 text-white shadow-sm ring-2 ring-sky-300/70';

  return (
    <div ref={containerRef} className="relative inline-flex items-center gap-1.5">
      <button
        type="button"
        onClick={() => setMenuOpen((prev) => !prev)}
        disabled={saving || alertState.isLoading}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        title="اختيار حالة التأخير وإشعار جميع المستخدمين (الأمطار / الأعياد / ساعات الذروة)"
        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${triggerClass}`}
      >
        {saving ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
        ) : (
          <ModeIcon
            mode={alertState.enabled ? alertState.mode : 'rain'}
            className={`w-4 h-4 shrink-0 ${
              alertState.enabled ? 'animate-pulse text-white' : 'text-sky-600'
            }`}
          />
        )}
        <span>
          {alertState.enabled
            ? `تنبيه التأخير: ${activePreset.shortLabelAr}`
            : 'تنبيهات التأخير'}
        </span>
        {alertState.enabled && (
          <span className="w-2 h-2 rounded-full bg-amber-300 animate-ping shrink-0" />
        )}
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 transition-transform ${menuOpen ? 'rotate-180' : ''}`}
        />
      </button>

      {feedback && (
        <span className="text-[11px] font-bold text-sky-900 bg-sky-50 border border-sky-200 px-2 py-1 rounded-md whitespace-nowrap">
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
              <div className="text-xs font-extrabold">تنبيهات تأخير الطلبات للعملاء</div>
              <div className="text-[10px] text-slate-300">
                اختر السبب لإظهار الرسالة والتأثير فوراً لجميع المستخدمين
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
            {DELAY_MODE_LIST.map((item) => {
              const isSelected = alertState.enabled && alertState.mode === item.mode;
              const badgeColors =
                item.mode === 'holiday'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : item.mode === 'peak_hours'
                    ? 'bg-orange-50 text-orange-700 border-orange-200'
                    : 'bg-sky-50 text-sky-700 border-sky-200';
              const activeBorder =
                item.mode === 'holiday'
                  ? 'bg-emerald-50/75 border-emerald-400'
                  : item.mode === 'peak_hours'
                    ? 'bg-orange-50/75 border-orange-400'
                    : 'bg-sky-50/75 border-sky-400';

              return (
                <button
                  key={item.mode}
                  type="button"
                  role="menuitem"
                  onClick={() => handleSelectMode(item.mode)}
                  className={`w-full text-right p-2.5 rounded-xl border transition-all flex items-start gap-2.5 cursor-pointer ${
                    isSelected
                      ? activeBorder
                      : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <div
                    className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 ${badgeColors}`}
                  >
                    <ModeIcon mode={item.mode} className="w-4.5 h-4.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-[#13202C]">
                        {item.menuTitleAr}
                      </span>
                      {isSelected ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded-md">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>مفعّل</span>
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold text-slate-500 font-mono-nums">
                          {item.delayMinMinutes}–{item.delayMaxMinutes} د
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600 leading-snug mt-0.5">
                      {item.menuDescAr}
                    </p>
                  </div>
                </button>
              );
            })}

            {isSiteOwner && (
              <div className="pt-1.5 mt-1.5 border-t border-slate-200 space-y-1.5">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => handleToggleFestiveCampaign('ramadan')}
                  className={`w-full text-right p-2.5 rounded-xl border transition-all flex items-start gap-2.5 cursor-pointer ${
                    christmasState.enabled && christmasState.theme === 'ramadan'
                      ? 'bg-emerald-50/85 border-emerald-500'
                      : 'bg-white border-amber-200/80 hover:border-amber-400 hover:bg-amber-50/40'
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
                      {christmasState.enabled && christmasState.theme === 'ramadan' ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded-md">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>مفعّل</span>
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold text-amber-800">
                          للمالك فقط
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600 leading-snug mt-0.5">
                      بدون تأخير — فانوس مضيء وهلال رمضان وعجلة حظ الهدايا (كل 48 ساعة)
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => handleToggleFestiveCampaign('christmas')}
                  className={`w-full text-right p-2.5 rounded-xl border transition-all flex items-start gap-2.5 cursor-pointer ${
                    christmasState.enabled && christmasState.theme === 'christmas'
                      ? 'bg-rose-50/85 border-rose-400'
                      : 'bg-white border-rose-200/80 hover:border-rose-300 hover:bg-rose-50/40'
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
                      {christmasState.enabled && christmasState.theme === 'christmas' ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded-md">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>مفعّل</span>
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold text-rose-700">
                          للمالك فقط
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600 leading-snug mt-0.5">
                      بدون تأخير — بابا نويل وشجرة الكريسماس وعجلة حظ الهدايا (كل 48 ساعة)
                    </p>
                  </div>
                </button>
              </div>
            )}
          </div>

          {alertState.enabled && (
            <div className="p-2 pt-0">
              <button
                type="button"
                role="menuitem"
                onClick={handleDisable}
                className="w-full py-2 px-3 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Power className="w-3.5 h-3.5" />
                <span>إيقاف التنبيه والعودة للوضع الطبيعي</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
