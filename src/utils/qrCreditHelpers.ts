const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const QR_VOUCHER_TTL_MS = 3 * 60 * 1000; // 3 minutes validity window
export const QR_PAYLOAD_PREFIX = 'SANADQR:';

/**
 * Generates an unguessable 8-char human-readable voucher code (`QR-XXXX-XXXX`, 32^8 > 1 trillion combinations)
 * and its deterministic Firestore document ID (`qr_xxxxxxxx`) so merchants can look up a single
 * pending voucher directly via `getDoc` without ever exposing a list query.
 */
export function generateQrCreditVoucherIdentity(): {
  voucherId: string;
  voucherCode: string;
  qrPayload: string;
} {
  const randomBytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(randomBytes);
  } else {
    for (let i = 0; i < randomBytes.length; i += 1) {
      randomBytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let raw = '';
  for (let i = 0; i < 8; i += 1) {
    raw += CODE_ALPHABET[randomBytes[i] % CODE_ALPHABET.length];
  }
  const voucherCode = `QR-${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
  const voucherId = `qr_${raw.toLowerCase()}`;
  const qrPayload = `${QR_PAYLOAD_PREFIX}${voucherId}:${voucherCode}`;
  return { voucherId, voucherCode, qrPayload };
}

/**
 * Parses either a scanned QR string (`SANADQR:qr_xxxx:QR-XXXX-XXXX`)
 * or a manually typed backup code (`QR-XXXX-XXXX`, `XXXX-XXXX`, or `XXXXXXXX`)
 * into the deterministic Firestore document ID `qr_xxxxxxxx`.
 */
export function parseQrVoucherInput(rawInput: string): {
  voucherId: string;
  normalizedCode: string;
} | null {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) return null;

  if (trimmed.toUpperCase().startsWith(QR_PAYLOAD_PREFIX)) {
    const rest = trimmed.slice(QR_PAYLOAD_PREFIX.length);
    const [idPart] = rest.split(':');
    const cleanId = (idPart || '').trim().toLowerCase();
    if (/^qr_[a-z0-9]{8}$/.test(cleanId)) {
      const token = cleanId.slice(3).toUpperCase();
      return {
        voucherId: cleanId,
        normalizedCode: `QR-${token.slice(0, 4)}-${token.slice(4, 8)}`,
      };
    }
  }

  // Convert Arabic-Indic digits just in case user typed them on mobile keyboard
  const ascii = trimmed
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .toUpperCase()
    .replace(/^QR[-_\s]?/i, '')
    .replace(/[^A-Z0-9]/g, '');

  if (ascii.length === 8) {
    return {
      voucherId: `qr_${ascii.toLowerCase()}`,
      normalizedCode: `QR-${ascii.slice(0, 4)}-${ascii.slice(4, 8)}`,
    };
  }

  return null;
}

export function getQrTimestampMs(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    const ms = (ts as { toDate: () => Date }).toDate().getTime();
    return Number.isFinite(ms) ? ms : 0;
  }
  if (typeof ts === 'object' && ts !== null && 'seconds' in ts && typeof (ts as { seconds: number }).seconds === 'number') {
    return (ts as { seconds: number }).seconds * 1000;
  }
  if (typeof ts === 'number' && Number.isFinite(ts)) {
    return ts;
  }
  return 0;
}

export function getQrMonthKey(ts: unknown): string {
  const ms = getQrTimestampMs(ts);
  if (!ms) return '';
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function formatQrTimestampAr(ts: unknown): string {
  const ms = getQrTimestampMs(ts);
  if (!ms) return '—';
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('ar-EG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatCountdownMmSs(remainingMs: number): string {
  const safeSec = Math.max(0, Math.ceil(remainingMs / 1000));
  const mins = Math.floor(safeSec / 60);
  const secs = safeSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export interface QrCommissionBreakdown {
  grossAmount: number;
  commissionPercent: number;
  commissionAmountEgp: number;
  merchantNetPayoutEgp: number;
}

/**
 * Computes Sanad's platform commission and the exact net payout due to the merchant
 * for an in-store QR credit transaction.
 */
export function computeQrCommissionBreakdown(
  grossAmountInput: number,
  commissionPercentInput?: number | null
): QrCommissionBreakdown {
  const grossAmount = Math.max(0, Math.round(Number(grossAmountInput) || 0));
  const rawPct = Number(commissionPercentInput);
  const clampedPct = Number.isFinite(rawPct) ? Math.min(50, Math.max(0, rawPct)) : 0;
  const commissionPercent = Math.round(clampedPct * 100) / 100;
  const commissionAmountEgp = Math.round((grossAmount * commissionPercent) / 100);
  const merchantNetPayoutEgp = Math.max(0, grossAmount - commissionAmountEgp);
  return {
    grossAmount,
    commissionPercent,
    commissionAmountEgp,
    merchantNetPayoutEgp,
  };
}

/**
 * Plays a crisp, non-blocking POS scanner tone (via Web Audio API) and light haptic pulse
 * when scanning a customer QR voucher or confirming a credit deduction.
 */
export function playPosBeep(kind: 'scan' | 'success' | 'error' = 'scan'): void {
  if (typeof window === 'undefined') return;
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      if (kind === 'scan') navigator.vibrate(40);
      else if (kind === 'success') navigator.vibrate([50, 40, 80]);
      else navigator.vibrate([70, 50, 70]);
    }
  } catch {
    // Ignore unsupported vibration APIs
  }

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const scheduleTone = (freq: number, startOffset: number, durationSec: number, gainPeak: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = kind === 'error' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(gainPeak, now + startOffset + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + durationSec);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + durationSec + 0.02);
    };

    if (kind === 'scan') {
      scheduleTone(1240, 0, 0.09, 0.16);
    } else if (kind === 'success') {
      scheduleTone(880, 0, 0.09, 0.16);
      scheduleTone(1320, 0.095, 0.14, 0.18);
    } else {
      scheduleTone(310, 0, 0.12, 0.15);
      scheduleTone(240, 0.13, 0.14, 0.15);
    }

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 450);
  } catch {
    // Ignore autoplay / audio context restrictions
  }
}


