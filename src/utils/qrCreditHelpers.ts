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

export function formatQrTimestampAr(ts: unknown): string {
  if (!ts) return '—';
  let date: Date | null = null;
  if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    date = (ts as { toDate: () => Date }).toDate();
  } else if (typeof ts === 'object' && ts !== null && 'seconds' in ts && typeof (ts as { seconds: number }).seconds === 'number') {
    date = new Date((ts as { seconds: number }).seconds * 1000);
  } else if (typeof ts === 'number' && Number.isFinite(ts)) {
    date = new Date(ts);
  }
  if (!date || Number.isNaN(date.getTime())) return '—';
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
