import { useEffect, useState } from 'react';
import { doc, onSnapshot, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { PromoCode } from '../types';
import { logAdminAction } from './adminAuditLog';

export const CHRISTMAS_SPIN_COOLDOWN_MS = 48 * 60 * 60 * 1000; // 48 hours

export type FestiveCampaignTheme = 'christmas' | 'ramadan';

export type ChristmasPrizeId =
  | 'try_again'
  | 'discount_5'
  | 'discount_10'
  | 'free_delivery'
  | 'voucher_100'
  | 'voucher_50';

export type ChristmasPromoCodeStr =
  | ''
  | 'XMAS5'
  | 'XMAS10'
  | 'XMASSHIP'
  | 'XMAS100'
  | 'XMAS50'
  | 'RAMADAN5'
  | 'RAMADAN10'
  | 'RAMADANSHIP'
  | 'RAMADAN100'
  | 'RAMADAN50';

export interface ChristmasPrizeDefinition {
  id: ChristmasPrizeId;
  titleAr: string;
  wheelLine1: string;
  wheelLine2: string;
  descriptionAr: string;
  promoCode: ChristmasPromoCodeStr;
  discountType: 'none' | 'percent' | 'fixed' | 'free_delivery';
  discountValue: number;
  minOrderAmount: number;
  weight: number;
  sliceFill: string;
  sliceAccent: string;
  isWin: boolean;
}

export const CHRISTMAS_WHEEL_PRIZES: ChristmasPrizeDefinition[] = [
  {
    id: 'discount_5',
    titleAr: 'خصم 5% على طلبك',
    wheelLine1: 'خصم 5%',
    wheelLine2: 'على طلبك',
    descriptionAr: 'مبروك! حصلت على خصم فوري 5% على مشترياتك من متجر سند.',
    promoCode: 'XMAS5',
    discountType: 'percent',
    discountValue: 5,
    minOrderAmount: 0,
    weight: 24,
    sliceFill: '#B91C1C',
    sliceAccent: '#FEF08A',
    isWin: true,
  },
  {
    id: 'try_again',
    titleAr: 'جرب مرة أخرى',
    wheelLine1: 'جرب مرة',
    wheelLine2: 'أخرى',
    descriptionAr: 'حظ أوفر المرة القادمة! تتجدد فرصتك تلقائياً بعد 48 ساعة لتجربة جديدة.',
    promoCode: '',
    discountType: 'none',
    discountValue: 0,
    minOrderAmount: 0,
    weight: 20,
    sliceFill: '#1E293B',
    sliceAccent: '#CBD5E1',
    isWin: false,
  },
  {
    id: 'free_delivery',
    titleAr: 'توصيل مجاناً',
    wheelLine1: 'توصيل',
    wheelLine2: 'مجاناً',
    descriptionAr: 'مبروك! توصيل طلبك القادم من متجر سند مجاناً بالكامل.',
    promoCode: 'XMASSHIP',
    discountType: 'free_delivery',
    discountValue: 0,
    minOrderAmount: 0,
    weight: 18,
    sliceFill: '#D97706',
    sliceAccent: '#FFFBEB',
    isWin: true,
  },
  {
    id: 'voucher_50',
    titleAr: 'قسيمة شراء 50 ج.م',
    wheelLine1: 'قسيمة 50 ج',
    wheelLine2: 'حد أدنى 300',
    descriptionAr: 'مبروك! قسيمة شراء بقيمة 50 ج.م صالحة للطلبات بحد أدنى 300 ج.م مشتريات.',
    promoCode: 'XMAS50',
    discountType: 'fixed',
    discountValue: 50,
    minOrderAmount: 300,
    weight: 14,
    sliceFill: '#047857',
    sliceAccent: '#FEF08A',
    isWin: true,
  },
  {
    id: 'discount_10',
    titleAr: 'خصم 10% على طلبك',
    wheelLine1: 'خصم 10%',
    wheelLine2: 'هدية سند',
    descriptionAr: 'رائع! فزت بخصم 10% على قيمة مشترياتك في طلبك القادم.',
    promoCode: 'XMAS10',
    discountType: 'percent',
    discountValue: 10,
    minOrderAmount: 0,
    weight: 16,
    sliceFill: '#991B1B',
    sliceAccent: '#FDE68A',
    isWin: true,
  },
  {
    id: 'voucher_100',
    titleAr: 'قسيمة شراء 100 ج.م',
    wheelLine1: 'قسيمة 100 ج',
    wheelLine2: 'حد أدنى 500',
    descriptionAr: 'الجائزة الكبرى! قسيمة شراء بقيمة 100 ج.م صالحة للطلبات بحد أدنى 500 ج.م.',
    promoCode: 'XMAS100',
    discountType: 'fixed',
    discountValue: 100,
    minOrderAmount: 500,
    weight: 8,
    sliceFill: '#065F46',
    sliceAccent: '#FDE047',
    isWin: true,
  },
];

export const RAMADAN_WHEEL_PRIZES: ChristmasPrizeDefinition[] = [
  {
    id: 'discount_5',
    titleAr: 'خصم 5% على طلبك',
    wheelLine1: 'خصم 5%',
    wheelLine2: 'رمضان كريم',
    descriptionAr: 'رمضان كريم! حصلت على خصم فوري 5% على مشترياتك من متجر سند.',
    promoCode: 'RAMADAN5',
    discountType: 'percent',
    discountValue: 5,
    minOrderAmount: 0,
    weight: 24,
    sliceFill: '#065F46',
    sliceAccent: '#FDE68A',
    isWin: true,
  },
  {
    id: 'try_again',
    titleAr: 'جرب مرة أخرى',
    wheelLine1: 'جرب مرة',
    wheelLine2: 'أخرى',
    descriptionAr: 'حظ أوفر المرة القادمة! تتجدد فرصتك في فانوس الهدايا تلقائياً بعد 48 ساعة.',
    promoCode: '',
    discountType: 'none',
    discountValue: 0,
    minOrderAmount: 0,
    weight: 20,
    sliceFill: '#1E293B',
    sliceAccent: '#CBD5E1',
    isWin: false,
  },
  {
    id: 'free_delivery',
    titleAr: 'توصيل مجاناً',
    wheelLine1: 'توصيل',
    wheelLine2: 'مجاناً',
    descriptionAr: 'رمضان كريم! توصيل طلبك القادم من متجر سند مجاناً بالكامل.',
    promoCode: 'RAMADANSHIP',
    discountType: 'free_delivery',
    discountValue: 0,
    minOrderAmount: 0,
    weight: 18,
    sliceFill: '#B45309',
    sliceAccent: '#FEF3C7',
    isWin: true,
  },
  {
    id: 'voucher_50',
    titleAr: 'قسيمة شراء 50 ج.م',
    wheelLine1: 'قسيمة 50 ج',
    wheelLine2: 'حد أدنى 300',
    descriptionAr: 'مبروك! قسيمة شراء رمضانية بقيمة 50 ج.م صالحة للطلبات بحد أدنى 300 ج.م مشتريات.',
    promoCode: 'RAMADAN50',
    discountType: 'fixed',
    discountValue: 50,
    minOrderAmount: 300,
    weight: 14,
    sliceFill: '#0F4C5C',
    sliceAccent: '#FDE68A',
    isWin: true,
  },
  {
    id: 'discount_10',
    titleAr: 'خصم 10% على طلبك',
    wheelLine1: 'خصم 10%',
    wheelLine2: 'هدية رمضان',
    descriptionAr: 'رائع! فزت بخصم 10% هدية رمضان كريم على قيمة مشترياتك في طلبك القادم.',
    promoCode: 'RAMADAN10',
    discountType: 'percent',
    discountValue: 10,
    minOrderAmount: 0,
    weight: 16,
    sliceFill: '#047857',
    sliceAccent: '#FEF08A',
    isWin: true,
  },
  {
    id: 'voucher_100',
    titleAr: 'قسيمة شراء 100 ج.م',
    wheelLine1: 'قسيمة 100 ج',
    wheelLine2: 'حد أدنى 500',
    descriptionAr: 'الجائزة الكبرى في شهر الخير! قسيمة شراء بقيمة 100 ج.م بحد أدنى 500 ج.م مشتريات.',
    promoCode: 'RAMADAN100',
    discountType: 'fixed',
    discountValue: 100,
    minOrderAmount: 500,
    weight: 8,
    sliceFill: '#1E3A5F',
    sliceAccent: '#FDE047',
    isWin: true,
  },
];

export const CHRISTMAS_PROMO_CODES = new Set<string>([
  'XMAS5',
  'XMAS10',
  'XMASSHIP',
  'XMAS100',
  'XMAS50',
  'RAMADAN5',
  'RAMADAN10',
  'RAMADANSHIP',
  'RAMADAN100',
  'RAMADAN50',
]);

export function getWheelPrizesForTheme(theme: FestiveCampaignTheme): ChristmasPrizeDefinition[] {
  return theme === 'ramadan' ? RAMADAN_WHEEL_PRIZES : CHRISTMAS_WHEEL_PRIZES;
}

export function getChristmasPrizeById(
  prizeId: string | undefined | null,
  themeOrPromoCode?: FestiveCampaignTheme | string | null
): ChristmasPrizeDefinition | null {
  if (!prizeId) return null;
  const isRamadan =
    themeOrPromoCode === 'ramadan' ||
    (typeof themeOrPromoCode === 'string' && themeOrPromoCode.toUpperCase().startsWith('RAMADAN'));
  const list = isRamadan ? RAMADAN_WHEEL_PRIZES : CHRISTMAS_WHEEL_PRIZES;
  return list.find((p) => p.id === prizeId) || null;
}

export function getChristmasPrizeByPromoCode(
  code: string | undefined | null
): ChristmasPrizeDefinition | null {
  if (!code) return null;
  const clean = code.trim().toUpperCase();
  return (
    RAMADAN_WHEEL_PRIZES.find((p) => p.promoCode === clean && p.isWin) ||
    CHRISTMAS_WHEEL_PRIZES.find((p) => p.promoCode === clean && p.isWin) ||
    null
  );
}

export function pickWeightedChristmasPrize(
  theme: FestiveCampaignTheme = 'christmas'
): ChristmasPrizeDefinition {
  const list = getWheelPrizesForTheme(theme);
  const totalWeight = list.reduce((sum, p) => sum + p.weight, 0);
  let r = Math.random() * totalWeight;
  for (const prize of list) {
    r -= prize.weight;
    if (r <= 0) return prize;
  }
  return list[0];
}

export function christmasPrizeToPromoCode(
  prize: ChristmasPrizeDefinition,
  shippingFeeEgp: number
): PromoCode | null {
  if (!prize.isWin || !prize.promoCode) return null;
  const safeShip = Math.max(1, Math.round(shippingFeeEgp || 30));
  const creator = prize.promoCode.startsWith('RAMADAN') ? 'ramadan_wheel' : 'christmas_wheel';
  if (prize.discountType === 'free_delivery') {
    return {
      id: prize.promoCode,
      code: prize.promoCode,
      discountType: 'fixed',
      discountValue: safeShip,
      companyRestriction: '',
      minOrderAmount: safeShip + 1,
      expiresAt: '2029-12-31',
      active: true,
      createdBy: creator,
    };
  }
  return {
    id: prize.promoCode,
    code: prize.promoCode,
    discountType: prize.discountType === 'percent' ? 'percent' : 'fixed',
    discountValue: prize.discountValue,
    companyRestriction: '',
    minOrderAmount: prize.minOrderAmount,
    expiresAt: '2029-12-31',
    active: true,
    createdBy: creator,
  };
}

export interface ChristmasCampaignState {
  enabled: boolean;
  theme: FestiveCampaignTheme;
  updatedBy?: string;
  updatedAtMs: number;
  isLoading: boolean;
}

export interface ChristmasUserSpinRecord {
  customerId: string;
  prizeId: ChristmasPrizeId;
  promoCode: ChristmasPromoCodeStr;
  spunAtMs: number;
  nextSpinAtMs: number;
  redeemed: boolean;
}

const DEFAULT_CHRISTMAS_STATE: ChristmasCampaignState = {
  enabled: false,
  theme: 'christmas',
  updatedAtMs: 0,
  isLoading: true,
};

let sharedChristmasState: ChristmasCampaignState = { ...DEFAULT_CHRISTMAS_STATE };
const campaignListeners = new Set<(state: ChristmasCampaignState) => void>();
let sharedCampaignUnsub: (() => void) | null = null;

function extractMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'object' && val !== null) {
    const ts = val as { toMillis?: () => number; seconds?: number };
    if (typeof ts.toMillis === 'function') {
      try {
        return ts.toMillis();
      } catch {
        return 0;
      }
    }
    if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  }
  return 0;
}

function notifyCampaignListeners() {
  for (const l of campaignListeners) {
    l(sharedChristmasState);
  }
}

function ensureCampaignSubscription() {
  if (sharedCampaignUnsub) return;
  sharedCampaignUnsub = onSnapshot(
    doc(db, 'storeSettings', 'christmas_campaign'),
    (snap) => {
      if (snap.exists()) {
        const data = snap.data() as {
          enabled?: boolean;
          theme?: string;
          updatedBy?: string;
          updatedAt?: unknown;
        };
        const resolvedTheme: FestiveCampaignTheme =
          data.theme === 'ramadan' ? 'ramadan' : 'christmas';
        sharedChristmasState = {
          enabled: data.enabled === true,
          theme: resolvedTheme,
          updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : undefined,
          updatedAtMs: extractMs(data.updatedAt),
          isLoading: false,
        };
      } else {
        sharedChristmasState = {
          enabled: false,
          theme: 'christmas',
          updatedAtMs: 0,
          isLoading: false,
        };
      }
      notifyCampaignListeners();
    },
    () => {
      sharedChristmasState = {
        ...sharedChristmasState,
        isLoading: false,
      };
      notifyCampaignListeners();
    }
  );
}

export function useChristmasCampaign(): ChristmasCampaignState {
  const [state, setState] = useState<ChristmasCampaignState>(sharedChristmasState);

  useEffect(() => {
    campaignListeners.add(setState);
    ensureCampaignSubscription();
    setState(sharedChristmasState);

    return () => {
      campaignListeners.delete(setState);
      if (campaignListeners.size === 0 && sharedCampaignUnsub) {
        sharedCampaignUnsub();
        sharedCampaignUnsub = null;
      }
    };
  }, []);

  return state;
}

export async function saveChristmasCampaignEnabled(params: {
  enabled: boolean;
  theme?: FestiveCampaignTheme;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  const safeActor = (params.actorName || 'صاحب الموقع').trim().slice(0, 120) || 'صاحب الموقع';
  const targetTheme: FestiveCampaignTheme =
    params.theme === 'ramadan'
      ? 'ramadan'
      : params.theme === 'christmas'
        ? 'christmas'
        : sharedChristmasState.theme || 'christmas';
  const isRamadan = targetTheme === 'ramadan';
  try {
    await setDoc(doc(db, 'storeSettings', 'christmas_campaign'), {
      enabled: Boolean(params.enabled),
      theme: targetTheme,
      updatedBy: safeActor,
      updatedAt: serverTimestamp(),
    });
    if (params.actorUid) {
      void logAdminAction({
        category: 'operations',
        action: params.enabled
          ? isRamadan
            ? 'تفعيل احتفالية رمضان كريم وعجلة الهدايا'
            : 'تفعيل احتفالية الكريسماس وعجلة الهدايا'
          : isRamadan
            ? 'إيقاف احتفالية رمضان كريم وعجلة الهدايا'
            : 'إيقاف احتفالية الكريسماس وعجلة الهدايا',
        summary: params.enabled
          ? isRamadan
            ? 'تم تفعيل تأثيرات رمضان كريم والفانوس والهلال وعجلة حظ الهدايا (متجددة كل 48 ساعة) لجميع المستخدمين.'
            : 'تم تفعيل تأثيرات بابا نويل وشجرة الكريسماس وعجلة حظ الهدايا (متجددة كل 48 ساعة) لجميع المستخدمين.'
          : 'تم إيقاف الاحتفالية الموسمية وعجلة الهدايا.',
        targetId: 'christmas_campaign',
        targetLabel: isRamadan ? 'احتفالية رمضان كريم وعجلة الهدايا' : 'احتفالية الكريسماس وعجلة الهدايا',
        actorUid: params.actorUid,
        actorName: safeActor,
        actorRole: 'المالك',
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'storeSettings/christmas_campaign');
    throw err;
  }
}

/* Local mute toggle for festive visual overlay */
const CHRISTMAS_EFFECT_MUTE_KEY = 'sanad_christmas_effect_muted_v1';
const christmasMuteListeners = new Set<(muted: boolean) => void>();
let sharedChristmasMuted = false;

if (typeof window !== 'undefined') {
  try {
    sharedChristmasMuted = window.localStorage.getItem(CHRISTMAS_EFFECT_MUTE_KEY) === '1';
  } catch {
    sharedChristmasMuted = false;
  }
}

export function setLocalChristmasEffectMuted(muted: boolean) {
  sharedChristmasMuted = muted;
  try {
    if (muted) {
      window.localStorage.setItem(CHRISTMAS_EFFECT_MUTE_KEY, '1');
    } else {
      window.localStorage.removeItem(CHRISTMAS_EFFECT_MUTE_KEY);
    }
  } catch {
    // Ignore storage quota / private mode
  }
  for (const l of christmasMuteListeners) {
    l(sharedChristmasMuted);
  }
}

export function useLocalChristmasEffectMuted(): [boolean, (muted: boolean) => void] {
  const [muted, setMuted] = useState<boolean>(sharedChristmasMuted);
  useEffect(() => {
    christmasMuteListeners.add(setMuted);
    setMuted(sharedChristmasMuted);
    return () => {
      christmasMuteListeners.delete(setMuted);
    };
  }, []);
  return [muted, setLocalChristmasEffectMuted];
}

/* Global wheel modal open bus so banner / welcome modal / cart can open the wheel */
const wheelModalListeners = new Set<(open: boolean) => void>();

export function openChristmasGiftWheel() {
  for (const l of wheelModalListeners) {
    l(true);
  }
}

export function closeChristmasGiftWheel() {
  for (const l of wheelModalListeners) {
    l(false);
  }
}

export function useChristmasWheelModalControl(): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    wheelModalListeners.add(setOpen);
    return () => {
      wheelModalListeners.delete(setOpen);
    };
  }, []);
  return [open, setOpen];
}

/* Per-user 48-hour spin & prize Firestore state */
export function useChristmasUserSpin(userUid: string | null): {
  spinRecord: ChristmasUserSpinRecord | null;
  loading: boolean;
} {
  const [spinRecord, setSpinRecord] = useState<ChristmasUserSpinRecord | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(userUid));

  useEffect(() => {
    if (!userUid) {
      setSpinRecord(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    const unsub = onSnapshot(
      doc(db, 'christmasWheelSpins', userUid),
      (snap) => {
        if (snap.exists()) {
          const d = snap.data() as Partial<ChristmasUserSpinRecord>;
          const prize = getChristmasPrizeById(d.prizeId, d.promoCode);
          if (prize && typeof d.spunAtMs === 'number' && typeof d.nextSpinAtMs === 'number') {
            const validCode =
              typeof d.promoCode === 'string' &&
              (d.promoCode === '' || CHRISTMAS_PROMO_CODES.has(d.promoCode))
                ? (d.promoCode as ChristmasPromoCodeStr)
                : prize.promoCode;
            setSpinRecord({
              customerId: userUid,
              prizeId: prize.id,
              promoCode: validCode,
              spunAtMs: d.spunAtMs,
              nextSpinAtMs: d.nextSpinAtMs,
              redeemed: d.redeemed === true,
            });
          } else {
            setSpinRecord(null);
          }
        } else {
          setSpinRecord(null);
        }
        setLoading(false);
      },
      () => {
        setSpinRecord(null);
        setLoading(false);
      }
    );
    return () => unsub();
  }, [userUid]);

  return { spinRecord, loading };
}

export async function recordChristmasUserSpin(
  userUid: string,
  prize: ChristmasPrizeDefinition
): Promise<ChristmasUserSpinRecord> {
  const nowMs = Date.now();
  const nextSpinAtMs = nowMs + CHRISTMAS_SPIN_COOLDOWN_MS;
  const payload = {
    customerId: userUid,
    prizeId: prize.id,
    promoCode: prize.promoCode,
    spunAtMs: nowMs,
    nextSpinAtMs,
    redeemed: false,
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'christmasWheelSpins', userUid), payload);
    return {
      customerId: userUid,
      prizeId: prize.id,
      promoCode: prize.promoCode,
      spunAtMs: nowMs,
      nextSpinAtMs,
      redeemed: false,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `christmasWheelSpins/${userUid}`);
    throw err;
  }
}

export async function markChristmasSpinRedeemed(userUid: string): Promise<void> {
  if (!userUid) return;
  try {
    await updateDoc(doc(db, 'christmasWheelSpins', userUid), {
      redeemed: true,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal if already redeemed or doc missing
  }
}

export function formatRemaining48h(msRemaining: number): string {
  const clamped = Math.max(0, Math.floor(msRemaining / 1000));
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = clamped % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}
