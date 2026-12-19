/**
 * Shared excellence criteria & labels for the Sanad "مميّز" (Top-Rated) badge.
 * Awarded automatically to top-rated restaurants, shops, couriers, and Sanad Car captains
 * to reward consistent quality and help customers choose trusted partners.
 */

export const EXCELLENCE_MIN_RATING = 4.7;
export const EXCELLENCE_MIN_REVIEWS = 1;

export interface MerchantExcellenceInput {
  average: number;
  count: number;
  isLive?: boolean;
}

export interface CourierExcellenceInput {
  avg: number;
  count: number;
}

/**
 * Returns true if a restaurant, café, sweets shop, or store merchant earns the "مميّز" badge.
 * Requires at least one real customer rating with average >= 4.7/5, OR a high-rated verified
 * rating summary when live count is present.
 */
export function isTopRatedMerchant(
  rating?: MerchantExcellenceInput | null
): boolean {
  if (!rating) return false;
  if (typeof rating.average !== 'number' || !Number.isFinite(rating.average)) return false;
  if (rating.isLive === false) return false;
  return rating.count >= EXCELLENCE_MIN_REVIEWS && rating.average >= EXCELLENCE_MIN_RATING;
}

/**
 * Returns true if a delivery courier earns the "مندوب مميّز" badge.
 */
export function isTopRatedCourier(
  rating?: CourierExcellenceInput | null
): boolean {
  if (!rating) return false;
  if (typeof rating.avg !== 'number' || !Number.isFinite(rating.avg)) return false;
  return rating.count >= EXCELLENCE_MIN_REVIEWS && rating.avg >= EXCELLENCE_MIN_RATING;
}

/**
 * Returns true if a Sanad Car captain earns the "كابتن مميّز" badge.
 */
export function isTopRatedCarDriver(
  ratingAvgOrSum?: number | null,
  ratingCount?: number | null,
  isSum = false
): boolean {
  const count = typeof ratingCount === 'number' && Number.isFinite(ratingCount) ? ratingCount : 0;
  if (count < EXCELLENCE_MIN_REVIEWS) return false;
  const raw = typeof ratingAvgOrSum === 'number' && Number.isFinite(ratingAvgOrSum) ? ratingAvgOrSum : 0;
  const avg = isSum ? raw / count : raw;
  return avg >= EXCELLENCE_MIN_RATING;
}
