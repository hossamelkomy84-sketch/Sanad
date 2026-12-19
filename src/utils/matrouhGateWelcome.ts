import {
  haversineDistanceKm,
  LatLngPoint,
  MATROUH_DEFAULT_CENTER,
} from './matrouhGeo';

/**
 * Kilo 20 Eastern Gate on the Matrouh–Alexandria International Coastal Highway
 * (بوابة الكيلو 20 طريق مطروح الإسكندرية — المدخل الشرقي لمرسى مطروح).
 * Positioned ~20 km east-southeast of Marsa Matrouh city center along the coastal highway.
 */
export const MATROUH_KILO_20_GATE: LatLngPoint = {
  lat: 31.2856,
  lng: 27.4318,
};

/**
 * Detection radius around Kilo 20 Gate (3.5 km) so highway driving speeds (100–120 km/h)
 * and mobile GPS polling intervals reliably catch the crossing between Kilo 17 and Kilo 23.
 */
export const MATROUH_GATE_RADIUS_KM = 3.5;

/** Cooldown between automatic welcome triggers (12 hours) so one entry triggers exactly once. */
export const MATROUH_GATE_COOLDOWN_MS = 12 * 60 * 60 * 1000;

export const MATROUH_GATE_WELCOME_TITLE =
  'أهلاً بكم في مطروح مدينة السحر والجمال.. اطمن تطبيق سند دايماً معاك';
export const MATROUH_GATE_WELCOME_SUBTITLE = 'بوابة الكيلو 20 (الجراولة) — طريق مطروح الإسكندرية';
export const MATROUH_GATE_WELCOME_BODY =
  'حمداً لله على سلامتكم في مرسى مطروح! تطبيق سند معاك في كل خطوة: طوارئ الطرق والونش، المطاعم والمتجر، الشواطئ والشقق، وكل خدماتك واحتياجاتك في مكان واحد.';

const ENABLED_STORAGE_KEY = 'sanad_matrouh_gate_welcome_enabled_v1';
const GPS_OPTIN_STORAGE_KEY = 'sanad_matrouh_gate_gps_optin_v1';
const LAST_TRIGGERED_STORAGE_KEY = 'sanad_matrouh_gate_welcome_last_ms_v1';

export const MATROUH_GATE_PREVIEW_EVENT = 'sanad:preview-matrouh-gate-welcome';
export const MATROUH_GATE_PREF_CHANGE_EVENT = 'sanad:matrouh-gate-pref-change';

export function isMatrouhGateWelcomeEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(ENABLED_STORAGE_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

export function setMatrouhGateWelcomeEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ENABLED_STORAGE_KEY, enabled ? '1' : '0');
    window.dispatchEvent(new CustomEvent(MATROUH_GATE_PREF_CHANGE_EVENT));
  } catch {
    // Ignore storage restrictions
  }
}

export function hasMatrouhGateGpsOptIn(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(GPS_OPTIN_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setMatrouhGateGpsOptIn(optedIn: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(GPS_OPTIN_STORAGE_KEY, optedIn ? '1' : '0');
    window.dispatchEvent(new CustomEvent(MATROUH_GATE_PREF_CHANGE_EVENT));
  } catch {
    // Ignore storage restrictions
  }
}

export function canTriggerMatrouhGateWelcome(nowMs = Date.now()): boolean {
  if (typeof window === 'undefined') return false;
  if (!isMatrouhGateWelcomeEnabled()) return false;
  try {
    const raw = window.localStorage.getItem(LAST_TRIGGERED_STORAGE_KEY);
    if (!raw) return true;
    const lastMs = Number(raw);
    if (!Number.isFinite(lastMs)) return true;
    return nowMs - lastMs >= MATROUH_GATE_COOLDOWN_MS;
  } catch {
    return true;
  }
}

export function markMatrouhGateWelcomeTriggered(nowMs = Date.now()): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LAST_TRIGGERED_STORAGE_KEY, String(nowMs));
  } catch {
    // Ignore storage restrictions
  }
}

export function dispatchMatrouhGateWelcomePreview(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(MATROUH_GATE_PREVIEW_EVENT));
}

export interface MatrouhGateSample extends LatLngPoint {
  heading?: number | null;
  speedMps?: number | null;
}

export interface MatrouhGateEvaluation {
  triggered: boolean;
  reason: 'entered_inbound' | 'outside_gate' | 'heading_outbound';
  distanceToGateKm: number;
  distanceToMatrouhKm: number;
}

/**
 * Evaluates whether the user's current GPS position is crossing the Kilo 20 Gate
 * on the Matrouh–Alexandria highway heading INTO Marsa Matrouh (west/northwest).
 * Rejects clearly outbound traffic driving east toward Alexandria.
 */
export function evaluateMatrouhGateEntry(
  current: MatrouhGateSample,
  previous?: MatrouhGateSample | null
): MatrouhGateEvaluation {
  const distanceToGateKm = haversineDistanceKm(current, MATROUH_KILO_20_GATE);
  const distanceToMatrouhKm = haversineDistanceKm(current, MATROUH_DEFAULT_CENTER);

  if (distanceToGateKm > MATROUH_GATE_RADIUS_KM) {
    return {
      triggered: false,
      reason: 'outside_gate',
      distanceToGateKm,
      distanceToMatrouhKm,
    };
  }

  // Reject clearly outbound heading (east-southeast 65°..160° away from Marsa Matrouh) at driving speed (>= 6 m/s ≈ 21 km/h)
  if (
    typeof current.heading === 'number' &&
    Number.isFinite(current.heading) &&
    typeof current.speedMps === 'number' &&
    Number.isFinite(current.speedMps) &&
    current.speedMps >= 6 &&
    current.heading >= 65 &&
    current.heading <= 160
  ) {
    return {
      triggered: false,
      reason: 'heading_outbound',
      distanceToGateKm,
      distanceToMatrouhKm,
    };
  }

  // If we have a previous GPS sample >= 120 m away, verify user is NOT moving further away from Marsa Matrouh
  if (previous) {
    const movedKm = haversineDistanceKm(previous, current);
    if (movedKm >= 0.12) {
      const prevDistToMatrouhKm = haversineDistanceKm(previous, MATROUH_DEFAULT_CENTER);
      if (distanceToMatrouhKm > prevDistToMatrouhKm + 0.25) {
        return {
          triggered: false,
          reason: 'heading_outbound',
          distanceToGateKm,
          distanceToMatrouhKm,
        };
      }
    }
  }

  return {
    triggered: true,
    reason: 'entered_inbound',
    distanceToGateKm,
    distanceToMatrouhKm,
  };
}

/**
 * Plays a gentle, welcoming 3-note ascending chime via Web Audio API.
 */
export function playMatrouhWelcomeChime(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99]; // C5 -> E5 -> G5 warm triad
    const now = ctx.currentTime;
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.12);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.11, now + idx * 0.12 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.12 + 0.36);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.12);
      osc.stop(now + idx * 0.12 + 0.38);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 1000);
  } catch {
    // Ignore autoplay / audio context restrictions
  }
}
