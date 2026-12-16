import { useEffect, useState } from 'react';
import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { logAdminAction } from './adminAuditLog';

export type OperationalDelayMode = 'rain' | 'holiday' | 'peak_hours';

export interface DelayModePreset {
  mode: OperationalDelayMode;
  shortLabelAr: string;
  menuTitleAr: string;
  menuDescAr: string;
  bannerTitleAr: string;
  modalTitleAr: string;
  delayMinMinutes: number;
  delayMaxMinutes: number;
  defaultMessage: string;
  hasVisualEffect: boolean;
  muteEffectLabelAr: string;
  unmuteEffectLabelAr: string;
}

export const DELAY_MODE_PRESETS: Record<OperationalDelayMode, DelayModePreset> = {
  rain: {
    mode: 'rain',
    shortLabelAr: 'الأمطار',
    menuTitleAr: 'حالة الأمطار',
    menuDescAr: 'تأخير 15 – 30 دقيقة + تأثير مطر داخل التطبيق',
    bannerTitleAr: 'تنبيه هطول الأمطار',
    modalTitleAr: 'الأجواء الآن ممطرة 🌧️',
    delayMinMinutes: 15,
    delayMaxMinutes: 30,
    defaultMessage:
      'الوقت الآن به أمطار، وحرصاً على سلامة مناديب التوصيل قد يؤدي ذلك إلى تأخر بعض الأوردرات لمدة من 15 إلى 30 دقيقة. نشكركم على تفهمكم!',
    hasVisualEffect: true,
    muteEffectLabelAr: 'إيقاف تأثير المطر',
    unmuteEffectLabelAr: 'تشغيل تأثير المطر',
  },
  holiday: {
    mode: 'holiday',
    shortLabelAr: 'الأعياد',
    menuTitleAr: 'الأعياد والمناسبات',
    menuDescAr: 'تهنئة بالعيد + بالونات متطايرة + تأخير 30 – 45 دقيقة',
    bannerTitleAr: 'كل عام وأنتم بخير وعيدكم مبارك 🎉',
    modalTitleAr: 'كل عام وأنتم بخير وعيدكم مبارك! 🎈',
    delayMinMinutes: 30,
    delayMaxMinutes: 45,
    defaultMessage:
      'كل عام وأنتم بخير وعيدكم مبارك! 🎉 نظراً للضغط الشديد في أجواء العيد قد يتم تأخير بعض الأوردرات لمدة من 30 إلى 45 دقيقة. شكراً لتعاونكم وتفهمكم!',
    hasVisualEffect: true,
    muteEffectLabelAr: 'إيقاف البالونات',
    unmuteEffectLabelAr: 'تشغيل البالونات',
  },
  peak_hours: {
    mode: 'peak_hours',
    shortLabelAr: 'ساعات الذروة',
    menuTitleAr: 'ساعات الذروة',
    menuDescAr: 'ضغط طلبات مرتفع — تأخير متوقع 30 – 45 دقيقة',
    bannerTitleAr: 'تنبيه ساعات الذروة',
    modalTitleAr: 'ضغط مرتفع في ساعات الذروة ⏱️',
    delayMinMinutes: 30,
    delayMaxMinutes: 45,
    defaultMessage:
      'نشهد حالياً ساعات الذروة والضغط المرتفع على الطلبات، لذا قد يتأخر توصيل بعض الأوردرات لمدة من 30 إلى 45 دقيقة. شكراً لتعاونكم وتفهمكم!',
    hasVisualEffect: false,
    muteEffectLabelAr: '',
    unmuteEffectLabelAr: '',
  },
};

export const DELAY_MODE_LIST: DelayModePreset[] = [
  DELAY_MODE_PRESETS.rain,
  DELAY_MODE_PRESETS.holiday,
  DELAY_MODE_PRESETS.peak_hours,
];

export interface WeatherRainAlertConfig {
  enabled: boolean;
  mode: OperationalDelayMode;
  message: string;
  delayMinMinutes: number;
  delayMaxMinutes: number;
  updatedBy?: string;
  updatedByRole?: string;
  updatedAt?: unknown;
  updatedAtMs: number;
}

export interface WeatherRainAlertState extends WeatherRainAlertConfig {
  isLoading: boolean;
}

export const DEFAULT_RAIN_ALERT_MESSAGE = DELAY_MODE_PRESETS.rain.defaultMessage;

export const DEFAULT_WEATHER_RAIN_ALERT: WeatherRainAlertConfig = {
  enabled: false,
  mode: 'rain',
  message: DEFAULT_RAIN_ALERT_MESSAGE,
  delayMinMinutes: 15,
  delayMaxMinutes: 30,
  updatedAtMs: 0,
};

type RainAlertListener = (state: WeatherRainAlertState) => void;

let sharedRainState: WeatherRainAlertState = {
  ...DEFAULT_WEATHER_RAIN_ALERT,
  isLoading: true,
};
const rainListeners = new Set<RainAlertListener>();
let sharedRainUnsub: (() => void) | null = null;

const RAIN_EFFECT_MUTE_STORAGE_KEY = 'sanad_rain_effect_muted_v1';
const rainMuteListeners = new Set<(muted: boolean) => void>();

function readLocalRainEffectMuted(): boolean {
  try {
    return window.localStorage.getItem(RAIN_EFFECT_MUTE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

let sharedRainEffectMuted = false;
if (typeof window !== 'undefined') {
  sharedRainEffectMuted = readLocalRainEffectMuted();
}

export function setLocalRainEffectMuted(muted: boolean) {
  sharedRainEffectMuted = muted;
  try {
    if (muted) {
      window.localStorage.setItem(RAIN_EFFECT_MUTE_STORAGE_KEY, '1');
    } else {
      window.localStorage.removeItem(RAIN_EFFECT_MUTE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in private browsing modes
  }
  for (const listener of rainMuteListeners) {
    listener(sharedRainEffectMuted);
  }
}

export function useLocalRainEffectMuted(): [boolean, (muted: boolean) => void] {
  const [muted, setMuted] = useState<boolean>(sharedRainEffectMuted);

  useEffect(() => {
    rainMuteListeners.add(setMuted);
    setMuted(sharedRainEffectMuted);
    return () => {
      rainMuteListeners.delete(setMuted);
    };
  }, []);

  return [muted, setLocalRainEffectMuted];
}

function sanitizeDelayMode(val: unknown): OperationalDelayMode {
  if (val === 'rain' || val === 'holiday' || val === 'peak_hours') {
    return val;
  }
  return 'rain';
}

function extractTimestampMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'object' && val !== null) {
    const maybeTs = val as { toMillis?: () => number; seconds?: number };
    if (typeof maybeTs.toMillis === 'function') {
      try {
        return maybeTs.toMillis();
      } catch {
        return 0;
      }
    }
    if (typeof maybeTs.seconds === 'number') {
      return maybeTs.seconds * 1000;
    }
  }
  return 0;
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function notifyRainListeners() {
  for (const listener of rainListeners) {
    listener(sharedRainState);
  }
}

function ensureSharedRainSubscription() {
  if (sharedRainUnsub) return;
  sharedRainUnsub = onSnapshot(
    doc(db, 'storeSettings', 'weather_rain_alert'),
    (snap) => {
      if (snap.exists()) {
        const data = snap.data() as Partial<WeatherRainAlertConfig>;
        const mode = sanitizeDelayMode(data.mode);
        const preset = DELAY_MODE_PRESETS[mode];
        const minM = clampInt(data.delayMinMinutes, preset.delayMinMinutes, 5, 180);
        const maxM = Math.max(minM, clampInt(data.delayMaxMinutes, preset.delayMaxMinutes, 5, 240));
        const rawMsg = typeof data.message === 'string' ? data.message.trim() : '';
        sharedRainState = {
          enabled: data.enabled === true,
          mode,
          message: rawMsg || preset.defaultMessage,
          delayMinMinutes: minM,
          delayMaxMinutes: maxM,
          updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : undefined,
          updatedByRole: typeof data.updatedByRole === 'string' ? data.updatedByRole : undefined,
          updatedAt: data.updatedAt,
          updatedAtMs: extractTimestampMs(data.updatedAt),
          isLoading: false,
        };
      } else {
        sharedRainState = {
          ...DEFAULT_WEATHER_RAIN_ALERT,
          isLoading: false,
        };
      }
      notifyRainListeners();
    },
    () => {
      sharedRainState = {
        ...sharedRainState,
        isLoading: false,
      };
      notifyRainListeners();
    }
  );
}

/**
 * Shared singleton Firestore listener for `storeSettings/weather_rain_alert`.
 * Broadcasts global operational delay modes (Rain / Holiday / Peak Hours) live to all users.
 */
export function useWeatherRainAlert(): WeatherRainAlertState {
  const [state, setState] = useState<WeatherRainAlertState>(sharedRainState);

  useEffect(() => {
    rainListeners.add(setState);
    ensureSharedRainSubscription();
    setState(sharedRainState);

    return () => {
      rainListeners.delete(setState);
      if (rainListeners.size === 0 && sharedRainUnsub) {
        sharedRainUnsub();
        sharedRainUnsub = null;
      }
    };
  }, []);

  return state;
}

export async function saveWeatherRainAlert(params: {
  enabled: boolean;
  mode: OperationalDelayMode;
  message?: string;
  delayMinMinutes?: number;
  delayMaxMinutes?: number;
  actorUid: string;
  actorName: string;
  actorRole: string;
}): Promise<void> {
  const safeMode = sanitizeDelayMode(params.mode);
  const preset = DELAY_MODE_PRESETS[safeMode];
  const delayMinMinutes = clampInt(
    params.delayMinMinutes ?? preset.delayMinMinutes,
    preset.delayMinMinutes,
    5,
    180
  );
  const delayMaxMinutes = Math.max(
    delayMinMinutes,
    clampInt(params.delayMaxMinutes ?? preset.delayMaxMinutes, preset.delayMaxMinutes, 5, 240)
  );
  const safeMessage =
    (params.message || preset.defaultMessage).trim().slice(0, 320) || preset.defaultMessage;
  const safeUpdatedBy = (params.actorName || 'الإدارة').trim().slice(0, 120) || 'الإدارة';
  const safeUpdatedByRole = (params.actorRole || 'إدارة').trim().slice(0, 40) || 'إدارة';

  try {
    await setDoc(doc(db, 'storeSettings', 'weather_rain_alert'), {
      enabled: Boolean(params.enabled),
      mode: safeMode,
      message: safeMessage,
      delayMinMinutes,
      delayMaxMinutes,
      updatedBy: safeUpdatedBy,
      updatedByRole: safeUpdatedByRole,
      updatedAt: serverTimestamp(),
    });

    if (params.actorUid) {
      void logAdminAction({
        category: 'operations',
        action: params.enabled
          ? `تفعيل تنبيه التأخير (${preset.shortLabelAr})`
          : 'إيقاف تنبيه التأخير',
        summary: params.enabled
          ? `تم تفعيل وضع «${preset.menuTitleAr}» وإشعار العملاء باحتمال تأخر الطلبات من ${delayMinMinutes} إلى ${delayMaxMinutes} دقيقة.`
          : 'تم إيقاف تنبيه التأخير والعودة لوضع التشغيل الطبيعي.',
        targetId: 'weather_rain_alert',
        targetLabel: `تنبيه التأخير — ${preset.shortLabelAr}`,
        actorUid: params.actorUid,
        actorName: safeUpdatedBy,
        actorRole: safeUpdatedByRole,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'storeSettings/weather_rain_alert');
    throw err;
  }
}
