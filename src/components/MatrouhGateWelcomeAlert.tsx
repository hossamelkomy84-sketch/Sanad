import React, { useEffect, useRef, useState } from 'react';
import {
  Building2,
  MapPin,
  ShieldCheck,
  Sparkles,
  Store,
  Waves,
  Wrench,
  X,
} from 'lucide-react';
import { triggerHaptic } from '../utils/appExperience';
import {
  canTriggerMatrouhGateWelcome,
  evaluateMatrouhGateEntry,
  hasMatrouhGateGpsOptIn,
  isMatrouhGateWelcomeEnabled,
  markMatrouhGateWelcomeTriggered,
  MATROUH_GATE_PREF_CHANGE_EVENT,
  MATROUH_GATE_PREVIEW_EVENT,
  MATROUH_GATE_WELCOME_BODY,
  MATROUH_GATE_WELCOME_SUBTITLE,
  MATROUH_GATE_WELCOME_TITLE,
  MatrouhGateSample,
  playMatrouhWelcomeChime,
} from '../utils/matrouhGateWelcome';
import { notifyMatrouhGateWelcome } from '../utils/mobileNotifications';

interface MatrouhGateWelcomeAlertProps {
  suppressed?: boolean;
  onNavigate?: (target: 'home' | 'roadside' | 'beaches' | 'apartments') => void;
}

export const MatrouhGateWelcomeAlert: React.FC<MatrouhGateWelcomeAlertProps> = ({
  suppressed = false,
  onNavigate,
}) => {
  const [visible, setVisible] = useState(false);
  const [isPreview, setIsPreview] = useState(false);
  const [prefTick, setPrefTick] = useState(0);
  const prevSampleRef = useRef<MatrouhGateSample | null>(null);

  const triggerWelcome = (previewMode: boolean) => {
    setIsPreview(previewMode);
    setVisible(true);
    playMatrouhWelcomeChime();
    triggerHaptic('success');
    void notifyMatrouhGateWelcome();
  };

  // Listen for manual preview trigger & preference changes from settings
  useEffect(() => {
    const onPreview = () => {
      triggerWelcome(true);
    };
    const onPrefChange = () => {
      setPrefTick((t) => t + 1);
    };
    window.addEventListener(MATROUH_GATE_PREVIEW_EVENT, onPreview);
    window.addEventListener(MATROUH_GATE_PREF_CHANGE_EVENT, onPrefChange);
    return () => {
      window.removeEventListener(MATROUH_GATE_PREVIEW_EVENT, onPreview);
      window.removeEventListener(MATROUH_GATE_PREF_CHANGE_EVENT, onPrefChange);
    };
  }, []);

  // Passive geofence watcher: runs automatically when geolocation is already granted or opted in
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return;
    if (!isMatrouhGateWelcomeEnabled()) return;

    let cancelled = false;
    let watchId: number | null = null;

    const startWatching = () => {
      if (cancelled || watchId !== null) return;
      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          if (cancelled) return;
          const sample: MatrouhGateSample = {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            heading: pos.coords.heading,
            speedMps: pos.coords.speed,
          };

          const evalResult = evaluateMatrouhGateEntry(sample, prevSampleRef.current);
          prevSampleRef.current = sample;

          if (evalResult.triggered && canTriggerMatrouhGateWelcome()) {
            markMatrouhGateWelcomeTriggered();
            triggerWelcome(false);
          }
        },
        () => {
          // Silently ignore GPS unavailable or permission errors
        },
        {
          enableHighAccuracy: true,
          maximumAge: 15000,
          timeout: 20000,
        }
      );
    };

    const optIn = hasMatrouhGateGpsOptIn();
    if (optIn) {
      startWatching();
    } else if ('permissions' in navigator && typeof navigator.permissions.query === 'function') {
      navigator.permissions
        .query({ name: 'geolocation' as PermissionName })
        .then((status) => {
          if (cancelled) return;
          if (status.state === 'granted') {
            startWatching();
          }
          status.onchange = () => {
            if (!cancelled && status.state === 'granted' && isMatrouhGateWelcomeEnabled()) {
              startWatching();
            }
          };
        })
        .catch(() => {
          // Permissions API not available; will activate once user grants GPS anywhere
        });
    }

    return () => {
      cancelled = true;
      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
      }
    };
  }, [prefTick]);

  // Close on Escape key
  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setVisible(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visible]);

  if (!visible || suppressed) return null;

  const handleAction = (target: 'home' | 'roadside' | 'beaches' | 'apartments') => {
    setVisible(false);
    onNavigate?.(target);
  };

  return (
    <div
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label={MATROUH_GATE_WELCOME_TITLE}
      onClick={() => setVisible(false)}
      className="fixed inset-0 z-[80] bg-slate-950/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl overflow-hidden shadow-2xl border border-slate-200 animate-in slide-in-from-bottom-5 duration-300"
      >
        {/* Coastal Marsa Matrouh + Sanad Shield Banner */}
        <div className="relative bg-gradient-to-bl from-[#0E4A6B] via-[#13202C] to-[#1A2F42] px-5 pt-6 pb-5 text-white overflow-hidden">
          <div className="absolute -left-10 -top-10 w-36 h-36 rounded-full bg-cyan-400/15 blur-2xl pointer-events-none" />
          <div className="absolute -right-8 -bottom-10 w-36 h-36 rounded-full bg-[#C86D24]/25 blur-2xl pointer-events-none" />

          <button
            type="button"
            onClick={() => setVisible(false)}
            aria-label="إغلاق رسالة الترحيب"
            className="absolute top-3.5 left-3.5 p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white/85 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="relative flex flex-col items-center text-center space-y-3">
            {/* Location Gate Badge */}
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-400/15 border border-cyan-300/35 text-cyan-100 text-[11px] font-bold">
              <MapPin className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span>{MATROUH_GATE_WELCOME_SUBTITLE}</span>
              {isPreview && <span className="text-amber-300">(معاينة)</span>}
            </div>

            {/* Shield + Sea Waves Emblem */}
            <div className="relative w-16 h-16 rounded-2xl bg-gradient-to-br from-[#C86D24] to-[#E5903E] p-0.5 shadow-lg shadow-amber-900/30">
              <div className="w-full h-full rounded-[14px] bg-[#13202C] flex items-center justify-center relative">
                <ShieldCheck className="w-8 h-8 text-amber-300" />
                <Waves className="w-4 h-4 text-cyan-300 absolute bottom-1.5 right-1.5" />
              </div>
            </div>

            {/* Main Exact Welcome Message */}
            <div className="space-y-1.5">
              <h2 className="font-display text-xl sm:text-2xl font-black leading-snug tracking-tight text-white">
                {MATROUH_GATE_WELCOME_TITLE}
              </h2>
              <div className="inline-flex items-center gap-1 text-xs font-bold text-amber-300">
                <Sparkles className="w-3.5 h-3.5" />
                <span>نورت عروس البحر المتوسط — مرسى مطروح</span>
              </div>
            </div>
          </div>
        </div>

        {/* Body & Quick Arrival Shortcuts */}
        <div className="p-5 space-y-4">
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed text-center">
            {MATROUH_GATE_WELCOME_BODY}
          </p>

          {/* Helpful 1-tap services for travelers entering Matrouh */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => handleAction('roadside')}
              className="flex flex-col items-center justify-center gap-1.5 p-2.5 rounded-2xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-900 transition-colors cursor-pointer"
            >
              <Wrench className="w-4 h-4 text-rose-600" />
              <span className="text-[11px] font-extrabold leading-tight text-center">
                طوارئ الطرق
              </span>
            </button>
            <button
              type="button"
              onClick={() => handleAction('beaches')}
              className="flex flex-col items-center justify-center gap-1.5 p-2.5 rounded-2xl bg-cyan-50 hover:bg-cyan-100 border border-cyan-200 text-cyan-950 transition-colors cursor-pointer"
            >
              <Waves className="w-4 h-4 text-cyan-700" />
              <span className="text-[11px] font-extrabold leading-tight text-center">
                شواطئ مطروح
              </span>
            </button>
            <button
              type="button"
              onClick={() => handleAction('apartments')}
              className="flex flex-col items-center justify-center gap-1.5 p-2.5 rounded-2xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-950 transition-colors cursor-pointer"
            >
              <Building2 className="w-4 h-4 text-[#C86D24]" />
              <span className="text-[11px] font-extrabold leading-tight text-center">
                شقق وإقامة
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => handleAction('home')}
            className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-2xl bg-[#13202C] hover:bg-[#C86D24] text-white text-sm font-extrabold shadow-md transition-colors cursor-pointer"
          >
            <Store className="w-4 h-4 text-amber-300" />
            <span>أهلاً بكم — استكشف خدمات سند الآن</span>
          </button>
        </div>
      </div>
    </div>
  );
};
