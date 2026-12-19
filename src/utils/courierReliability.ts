import { serverTimestamp } from 'firebase/firestore';
import { Courier } from '../types';

/** 15 minutes threshold for courier pickup delay from restaurant/store */
export const COURIER_PICKUP_DELAY_MINUTES = 15;
export const COURIER_PICKUP_DELAY_MS = COURIER_PICKUP_DELAY_MINUTES * 60 * 1000;

/** 30 minutes threshold for water tanker post-acceptance delay */
export const WATER_ACCEPT_DELAY_MINUTES = 30;
export const WATER_ACCEPT_DELAY_MS = WATER_ACCEPT_DELAY_MINUTES * 60 * 1000;

/** Gradual star rating deduction per post-acceptance cancellation in the current month */
export const CANCEL_RATING_PENALTY_PER_TRIP = 0.15;

/** Standardized prefix stamped on notes when a courier/driver cancels after accepting */
export const POST_ACCEPT_CANCEL_PREFIX = '⚠️ إلغاء بعد الموافقة بواسطة ';

export function getCurrentYearMonthKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function extractTimestampMs(ts: unknown): number | null {
  if (!ts) return null;
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
  if (ts instanceof Date) return ts.getTime();
  if (typeof (ts as { toMillis?: () => number }).toMillis === 'function') {
    const ms = (ts as { toMillis: () => number }).toMillis();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof (ts as { seconds?: number }).seconds === 'number') {
    return (ts as { seconds: number }).seconds * 1000;
  }
  return null;
}

export function getCourierMonthlyCancelCount(
  courier: Pick<Courier, 'monthlyCancelMonth' | 'monthlyCancelCount'> | null | undefined,
  nowDate: Date = new Date()
): number {
  if (!courier) return 0;
  const currentMonth = getCurrentYearMonthKey(nowDate);
  if (courier.monthlyCancelMonth !== currentMonth) return 0;
  return Math.max(0, Math.floor(Number(courier.monthlyCancelCount) || 0));
}

export function getCourierTotalCancelCount(
  courier: Pick<Courier, 'cancelledTripsCount'> | null | undefined
): number {
  if (!courier) return 0;
  return Math.max(0, Math.floor(Number(courier.cancelledTripsCount) || 0));
}

export interface CourierEffectiveRating {
  avg: number;
  rawAvg: number;
  count: number;
  penalty: number;
  monthlyCancels: number;
  totalCancels: number;
}

/**
 * Applies a gradual rating penalty (-0.15 stars per monthly post-acceptance cancellation,
 * clamped to [1.0, 5.0]) so couriers who cancel accepted trips see gradual rating drops
 * and supervisors see the adjusted score + cancellation count for end-of-month reviews.
 */
export function applyCourierCancellationPenalty(
  rawAvg: number,
  rawCount: number,
  courier: Pick<Courier, 'cancelledTripsCount' | 'monthlyCancelMonth' | 'monthlyCancelCount'> | null | undefined
): CourierEffectiveRating {
  const monthlyCancels = getCourierMonthlyCancelCount(courier);
  const totalCancels = getCourierTotalCancelCount(courier);
  const penalty = Math.round(monthlyCancels * CANCEL_RATING_PENALTY_PER_TRIP * 100) / 100;

  if (rawCount <= 0) {
    const base = monthlyCancels > 0 ? Math.max(1, Math.round((5 - penalty) * 10) / 10) : 0;
    return {
      avg: base,
      rawAvg: 0,
      count: 0,
      penalty,
      monthlyCancels,
      totalCancels,
    };
  }

  const effective = Math.max(1, Math.min(5, Math.round((rawAvg - penalty) * 10) / 10));
  return {
    avg: effective,
    rawAvg: Math.round(rawAvg * 10) / 10,
    count: rawCount,
    penalty,
    monthlyCancels,
    totalCancels,
  };
}

/**
 * Builds the Firestore update payload that monotonically increments a courier's
 * post-acceptance cancellation counters (monthly + lifetime total).
 */
export function buildCourierCancelIncrementPayload(
  courier: Pick<Courier, 'cancelledTripsCount' | 'monthlyCancelMonth' | 'monthlyCancelCount'> | null | undefined,
  nowDate: Date = new Date()
): Record<string, unknown> {
  const currentMonth = getCurrentYearMonthKey(nowDate);
  const prevTotal = getCourierTotalCancelCount(courier);
  const prevMonthly = getCourierMonthlyCancelCount(courier, nowDate);
  return {
    cancelledTripsCount: prevTotal + 1,
    monthlyCancelMonth: currentMonth,
    monthlyCancelCount: prevMonthly + 1,
    updatedAt: serverTimestamp(),
  };
}

export function isPostAcceptCancelNote(note: string | undefined | null): boolean {
  if (!note) return false;
  return note.includes('إلغاء بعد الموافقة') || note.startsWith(POST_ACCEPT_CANCEL_PREFIX);
}
