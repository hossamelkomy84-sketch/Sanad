/**
 * Scoped Supervisor Real-Time Alert Audio & Sound Preferences
 *
 * Uses Web Audio API (zero external audio files, zero network latency) to play
 * a clear, pleasant multi-tone notification chime for specialized supervisors
 * whenever a new customer request arrives in their assigned service scope.
 */

export const SUPERVISOR_SOUND_STORAGE_KEY = 'sanad_supervisor_alert_sound_v1';
export const SUPERVISOR_SOUND_CHANGE_EVENT = 'sanad:supervisor-alert-sound-change';

let sharedAudioCtx: AudioContext | null = null;
let unlockBound = false;

function getAudioContextConstructor(): (new () => AudioContext) | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  return win.AudioContext || win.webkitAudioContext || null;
}

function getOrCreateAudioContext(): AudioContext | null {
  const Ctor = getAudioContextConstructor();
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => undefined);
  }
  return sharedAudioCtx;
}

export function bindSupervisorAudioUnlock(): void {
  if (unlockBound || typeof window === 'undefined') return;
  unlockBound = true;
  const unlock = () => {
    const ctx = getOrCreateAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => undefined);
    }
    if (ctx && ctx.state === 'running') {
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('keydown', unlock, true);
    }
  };
  window.addEventListener('pointerdown', unlock, { capture: true, passive: true });
  window.addEventListener('keydown', unlock, { capture: true, passive: true });
}

export function isSupervisorAlertSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(SUPERVISOR_SOUND_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function setSupervisorAlertSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SUPERVISOR_SOUND_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage errors
  }
  try {
    window.dispatchEvent(
      new CustomEvent(SUPERVISOR_SOUND_CHANGE_EVENT, { detail: { enabled } })
    );
  } catch {
    // ignore
  }
}

export function playScopedSupervisorChime(
  priority: 'normal' | 'urgent' = 'normal',
  forcePlay = false
): void {
  if (typeof window === 'undefined') return;
  if (!forcePlay && !isSupervisorAlertSoundEnabled()) return;

  // Gentle mobile haptic pulse when available
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(priority === 'urgent' ? [140, 60, 140, 60, 160] : [110, 50, 120]);
    }
  } catch {
    // ignore vibration errors
  }

  const ctx = getOrCreateAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime + 0.01;
    // Harmonic ascending chime: bright, crisp, unmistakable without harsh buzz
    const notes =
      priority === 'urgent'
        ? [
            { freq: 880, start: 0, dur: 0.13, gain: 0.22 },
            { freq: 1174.66, start: 0.11, dur: 0.15, gain: 0.24 },
            { freq: 1567.98, start: 0.22, dur: 0.22, gain: 0.26 },
            { freq: 1174.66, start: 0.48, dur: 0.14, gain: 0.2 },
            { freq: 1567.98, start: 0.6, dur: 0.26, gain: 0.26 },
          ]
        : [
            { freq: 1046.5, start: 0, dur: 0.13, gain: 0.2 },
            { freq: 1318.51, start: 0.11, dur: 0.15, gain: 0.22 },
            { freq: 1567.98, start: 0.23, dur: 0.24, gain: 0.24 },
          ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gainNode = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(note.freq, now + note.start);

      gainNode.gain.setValueAtTime(0.0001, now + note.start);
      gainNode.gain.exponentialRampToValueAtTime(note.gain, now + note.start + 0.018);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.dur);

      osc.connect(gainNode);
      gainNode.connect(ctx.destination);
      osc.start(now + note.start);
      osc.stop(now + note.start + note.dur + 0.02);
    }
  } catch {
    // ignore audio playback restrictions before user gesture
  }
}
