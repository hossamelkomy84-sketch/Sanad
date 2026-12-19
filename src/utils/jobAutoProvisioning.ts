import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  CRAFTSMAN_TRADE_META,
  type CraftsmanTrade,
  type JobApplication,
  type SanadNotificationTargetPage,
  type ServiceJobRoleId,
  type UserProfile,
  type WaterTankerCapacity,
} from '../types';

const MATROUH_DEFAULT_LAT = 31.3543;
const MATROUH_DEFAULT_LNG = 27.2373;

export interface AutoLinkPreview {
  targetPage: SanadNotificationTargetPage;
  collectionName: string;
  labelAr: string;
}

export interface AutoLinkResult {
  linked: boolean;
  alreadyLinked?: boolean;
  collectionName: string;
  docId: string;
  targetPage: SanadNotificationTargetPage;
  labelAr: string;
  resolvedEmail?: string;
  warning?: string;
}

function emailToId(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_');
}

function normalizePhone(raw: string): string {
  const cleaned = raw.trim().slice(0, 25);
  return cleaned.length >= 8 ? cleaned : '01000000000';
}

function normalizeName(raw: string, fallback = 'شريك سند'): string {
  const cleaned = raw.trim().slice(0, 120);
  return cleaned.length >= 2 ? cleaned : fallback;
}

function normalizeArea(raw: string): string {
  const cleaned = raw.trim().slice(0, 160);
  return cleaned.length >= 2 ? cleaned : 'مرسى مطروح';
}

export function inferCraftsmanTradeFromSpecialty(
  roleId: ServiceJobRoleId,
  customSpecialty = '',
  notes = ''
): CraftsmanTrade {
  if (roleId === 'plumber') return 'plumbing';
  if (roleId === 'electrician') return 'electrical';
  if (roleId === 'painter') return 'painting_gypsum';

  const haystack = `${customSpecialty} ${notes}`.toLowerCase();
  if (/سباك|صحى|صحي|مواسير|صرف|plumb/.test(haystack)) return 'plumbing';
  if (/كهرب|إنارة|انارة|electr/.test(haystack)) return 'electrical';
  if (/تكييف|تبريد|تلاجة|ثلاجة|فريزر|فريون|ac|hvac/.test(haystack)) return 'ac_refrigeration';
  if (/غسالة|بوتاجاز|سخان|ميكروويف|أجهزة|اجهزة|appliance/.test(haystack)) return 'appliances';
  if (/نجار|خشب|أبواب|ابواب|أثاث|اثاث|مطبخ|مطابخ|carpent/.test(haystack)) return 'carpentry';
  if (/نقاش|دهان|جبس|بوية|محارة|paint|gypsum/.test(haystack)) return 'painting_gypsum';
  if (/ألوميتال|الوميتال|زجاج|شبابيك|pvc|alum/.test(haystack)) return 'alumetal_glass';
  if (/سيراميك|بلاط|رخام|بورسلين|جرانيت|tile|ceramic/.test(haystack)) return 'ceramic_tiling';
  if (/دش|ستالايت|كاميرا|مراقبة|إنتركم|انتركم|شبك|cctv/.test(haystack)) return 'satellite_cctv';
  return 'general_handyman';
}

function getCraftsmanTradeLabel(trade: CraftsmanTrade): string {
  return CRAFTSMAN_TRADE_META[trade]?.label || 'صيانة عامة';
}

function inferCourierVehicleType(
  notes: string
): 'motorcycle' | 'tricycle' | 'car' | 'bicycle' | 'van' | 'other' {
  const text = notes.toLowerCase();
  if (/تروسيكل|تريسيكل|tricycle/.test(text)) return 'tricycle';
  if (/سيارة|عربية|ملاكي|car/.test(text)) return 'car';
  if (/فان|ربع نقل|ميكروباص|van/.test(text)) return 'van';
  if (/دراجة|عجلة|بسكليت|bicycle/.test(text)) return 'bicycle';
  return 'motorcycle';
}

function inferNurseGender(fullName: string, notes: string, customSpecialty: string): 'male' | 'female' {
  const text = `${customSpecialty} ${notes}`.toLowerCase();
  if (/ممرضة|ممرضه|أنثى|انثى|سيدة|آنسة|انسة|female/.test(text)) return 'female';
  if (/ممرض\b|ذكر|شاب|male/.test(text)) return 'male';
  const firstWord = fullName.trim().split(/\s+/)[0] || '';
  if (/(ة|ى|اء|ين|ير|ان)$/.test(firstWord) && !/^(حمزة|أسامة|اسامة|علاء|بهاء|مصطفى|يحيى|عيسى|موسى|أحمد|محمد|حسن|حسين|رمضان|سليمان|عثمان|أيمن|ايمن)$/.test(firstWord)) {
    return 'female';
  }
  return 'male';
}

function inferWaterCapacities(notes: string, customSpecialty: string): WaterTankerCapacity[] {
  const text = `${customSpecialty} ${notes}`;
  const found: WaterTankerCapacity[] = [];
  if (/(^|[^0-9])5([^0-9]|$)|خمسة|خمس/.test(text)) found.push(5);
  if (/(^|[^0-9])10([^0-9]|$)|عشرة|عشر/.test(text)) found.push(10);
  if (/(^|[^0-9])20([^0-9]|$)|عشرين/.test(text)) found.push(20);
  if (/(^|[^0-9])25([^0-9]|$)|خمسة وعشرين|خمسه وعشرين/.test(text)) found.push(25);
  return found.length > 0 ? found : [10];
}

function inferCarVehicleType(notes: string, customSpecialty: string): 'taxi' | 'private' {
  const text = `${customSpecialty} ${notes}`.toLowerCase();
  return /تاكسي|تاكسى|أجرة|اجرة|taxi/.test(text) ? 'taxi' : 'private';
}

async function ensureImageWithinRuleLimit(dataUrl: string, maxChars = 96000): Promise<string> {
  const trimmed = (dataUrl || '').trim();
  if (!trimmed) return '';
  if (trimmed.length <= maxChars) return trimmed;
  if (!trimmed.startsWith('data:image/') || typeof document === 'undefined') {
    return '';
  }

  return new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const maxSide = 760;
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
        canvas.width = Math.max(120, Math.round(img.width * scale));
        canvas.height = Math.max(80, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve('');
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        for (const quality of [0.68, 0.52, 0.38, 0.25]) {
          const out = canvas.toDataURL('image/jpeg', quality);
          if (out.length <= maxChars) {
            resolve(out);
            return;
          }
        }
        resolve('');
      } catch {
        resolve('');
      }
    };
    img.onerror = () => resolve('');
    img.src = trimmed;
  });
}

export function getServiceJobAutoLinkPreview(
  roleId: ServiceJobRoleId,
  customSpecialty = '',
  notes = ''
): AutoLinkPreview {
  switch (roleId) {
    case 'delivery_driver':
      return {
        targetPage: 'courier',
        collectionName: 'couriers',
        labelAr: 'مندوب توصيل ودليفري معتمد (متاح فوراً للطلبات)',
      };
    case 'plumber':
    case 'electrician':
    case 'painter':
    case 'other_craftsman': {
      const trade = inferCraftsmanTradeFromSpecialty(roleId, customSpecialty, notes);
      return {
        targetPage: 'sanad_craftsman',
        collectionName: 'craftsmanProviders',
        labelAr: `سند صنايعي — ${getCraftsmanTradeLabel(trade)}`,
      };
    }
    case 'nurse':
      return {
        targetPage: 'sanad_home_care',
        collectionName: 'homeCareNurses',
        labelAr: 'سند العلاج المنزلي — ممرض / ممرضة معتمد',
      };
    case 'cleaning_worker':
      return {
        targetPage: 'sanad_cleaning',
        collectionName: 'cleaningProviders',
        labelAr: 'سند تنظيف المنازل — فريق تنظيف معتمد',
      };
    case 'moving_worker':
      return {
        targetPage: 'sanad_moving',
        collectionName: 'movingProviders',
        labelAr: 'سند نقل العفش — شريك نقل أثاث معتمد',
      };
    case 'winch_owner':
      return {
        targetPage: 'sanad_roadside',
        collectionName: 'roadsideProviders',
        labelAr: 'سند إنقاذ الطريق — ونش إنقاذ معتمد',
      };
    case 'car_owner':
      return {
        targetPage: 'sanad_car',
        collectionName: 'carDrivers',
        labelAr: 'سند كار — كابتن مشاوير معتمد',
      };
    case 'microbus_owner':
      return {
        targetPage: 'sanad_car',
        collectionName: 'carDrivers',
        labelAr: 'سند شواطئ — كابتن ميكروباص معتمد (حتى 14 راكب)',
      };
    case 'suzuki_owner':
      return {
        targetPage: 'sanad_car',
        collectionName: 'carDrivers',
        labelAr: 'سند شواطئ — كابتن سيارة سوزوكي معتمد (حتى 7 ركاب)',
      };
    case 'water_tanker_owner':
      return {
        targetPage: 'sanad_water',
        collectionName: 'waterTankerDrivers',
        labelAr: 'سند عربيات المياه — سائق عربية مياه معتمد',
      };
    case 'laundry_owner':
      return {
        targetPage: 'sanad_laundry',
        collectionName: 'laundryProviders',
        labelAr: 'سند دراي كلين وسجاد — مغسلة معتمدة',
      };
    case 'doctor':
      return {
        targetPage: 'sanad_clinic',
        collectionName: 'clinicDoctors',
        labelAr: 'سند عيادة — طبيب معتمد في الدليل',
      };
  }
}

export async function autoProvisionApprovedServiceJob({
  app,
  approverUid,
  approverName,
  emailOverride,
}: {
  app: JobApplication;
  approverUid: string;
  approverName: string;
  emailOverride?: string;
}): Promise<AutoLinkResult> {
  const roleId = app.roleId as ServiceJobRoleId;
  const preview = getServiceJobAutoLinkPreview(roleId, app.customSpecialty, app.notes);
  const cleanApproverName = (approverName || 'المالك').trim().slice(0, 120);
  const cleanFullName = normalizeName(app.fullName);
  const cleanPhone = normalizePhone(app.phone);
  const cleanArea = normalizeArea(app.address);
  const cleanNotes = (app.notes || '').trim().slice(0, 380);
  const applicantUid = (app.applicantUid || '').trim();

  // Resolve applicant email from users/{applicantUid} if available
  let resolvedEmail = (emailOverride || '').trim().toLowerCase();
  if (!resolvedEmail && applicantUid) {
    try {
      const userSnap = await getDoc(doc(db, 'users', applicantUid));
      if (userSnap.exists()) {
        const prof = userSnap.data() as Partial<UserProfile>;
        if (typeof prof.email === 'string' && prof.email.trim().includes('@')) {
          resolvedEmail = prof.email.trim().toLowerCase();
        }
      }
    } catch {
      // Proceed with fallback email if profile lookup fails
    }
  }
  const fallbackContactEmail = resolvedEmail || `${applicantUid || 'partner'}@sanad.local`;

  // 1. Delivery Driver -> couriers/{emailToId(email)}
  if (roleId === 'delivery_driver') {
    if (!resolvedEmail || !resolvedEmail.includes('@') || resolvedEmail.length < 5) {
      return {
        linked: false,
        collectionName: 'couriers',
        docId: '',
        targetPage: 'courier',
        labelAr: preview.labelAr,
        warning:
          'تم قبول الطلب، ولكن لم يتم العثور على بريد إلكتروني (Google) بحساب المتقدم لربطه كمندوب توصيل. يرجى إدخال بريده الإلكتروني أدناه لإتمام الربط التلقائي.',
      };
    }

    const courierDocId = emailToId(resolvedEmail);
    const courierRef = doc(db, 'couriers', courierDocId);
    const existing = await getDoc(courierRef);
    const vehicleType = inferCourierVehicleType(cleanNotes);

    if (existing.exists()) {
      await updateDoc(courierRef, {
        name: cleanFullName,
        phone: cleanPhone,
        zone: cleanArea,
        vehicleType,
        vehicleOwnership: 'own_vehicle',
        notes: (cleanNotes || 'تم التفعيل تلقائياً عبر بوابة توظيف سند').slice(0, 350),
        status: 'approved',
        active: true,
        updatedAt: serverTimestamp(),
      });
    } else {
      const frontImg = await ensureImageWithinRuleLimit(app.idFrontPhotoUrl, 96000);
      const backImg = await ensureImageWithinRuleLimit(app.idBackPhotoUrl, 96000);
      await setDoc(courierRef, {
        email: resolvedEmail.slice(0, 160),
        name: cleanFullName,
        phone: cleanPhone,
        zone: cleanArea,
        vehicleType,
        vehicleOwnership: 'own_vehicle',
        notes: (cleanNotes || 'تم التفعيل تلقائياً عبر بوابة توظيف سند').slice(0, 350),
        status: 'approved',
        active: true,
        addedBy: approverUid,
        submittedByUid: applicantUid,
        idCardFrontImageUrl: frontImg,
        idCardBackImageUrl: backImg,
        isOnline: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    return {
      linked: true,
      alreadyLinked: existing.exists(),
      collectionName: 'couriers',
      docId: courierDocId,
      targetPage: 'courier',
      labelAr: preview.labelAr,
      resolvedEmail,
    };
  }

  // 2. Plumber / Electrician / Painter / Any Craftsman -> craftsmanProviders/{uid} + craftsmanDirectory/{uid}
  if (
    roleId === 'plumber' ||
    roleId === 'electrician' ||
    roleId === 'painter' ||
    roleId === 'other_craftsman'
  ) {
    const trade = inferCraftsmanTradeFromSpecialty(roleId, app.customSpecialty, app.notes);
    const skillsSummary = (
      app.customSpecialty ||
      cleanNotes ||
      `${getCraftsmanTradeLabel(trade)} — فني معتمد عبر سند`
    ).slice(0, 260);
    const provRef = doc(db, 'craftsmanProviders', applicantUid);
    const dirRef = doc(db, 'craftsmanDirectory', applicantUid);
    const existing = await getDoc(provRef);

    if (existing.exists()) {
      const existingData = existing.data() as Record<string, unknown>;
      await updateDoc(provRef, {
        craftsmanName: cleanFullName,
        craftsmanPhone: cleanPhone,
        primaryTrade: trade,
        skillsSummary,
        coverageArea: cleanArea,
        notes: cleanNotes,
        status: 'approved',
        active: true,
        isAvailable: true,
        rejectionReason: '',
        approvedByUid: approverUid,
        approvedByName: cleanApproverName,
        updatedAt: serverTimestamp(),
      });

      const ratingCount = typeof existingData.ratingCount === 'number' ? existingData.ratingCount : 0;
      const ratingSum = typeof existingData.ratingSum === 'number' ? existingData.ratingSum : 0;
      const jobsCount = typeof existingData.jobsCount === 'number' ? existingData.jobsCount : 0;
      const yearsExperience =
        typeof existingData.yearsExperience === 'number' ? existingData.yearsExperience : 3;

      await setDoc(dirRef, {
        craftsmanUid: applicantUid,
        craftsmanName: cleanFullName,
        primaryTrade: trade,
        skillsSummary,
        coverageArea: cleanArea,
        yearsExperience,
        isAvailable: true,
        active: true,
        ratingAvg: ratingCount > 0 ? Math.min(5, Math.round((ratingSum / ratingCount) * 10) / 10) : 5,
        ratingCount,
        jobsCount,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(provRef, {
        ownerUid: applicantUid,
        email: fallbackContactEmail.slice(0, 160),
        craftsmanName: cleanFullName,
        craftsmanPhone: cleanPhone,
        primaryTrade: trade,
        skillsSummary,
        coverageArea: cleanArea,
        yearsExperience: 3,
        notes: cleanNotes,
        status: 'approved',
        active: true,
        isAvailable: true,
        rejectionReason: '',
        approvedByUid: approverUid,
        approvedByName: cleanApproverName,
        ratingSum: 0,
        ratingCount: 0,
        jobsCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await setDoc(dirRef, {
        craftsmanUid: applicantUid,
        craftsmanName: cleanFullName,
        primaryTrade: trade,
        skillsSummary,
        coverageArea: cleanArea,
        yearsExperience: 3,
        isAvailable: true,
        active: true,
        ratingAvg: 5,
        ratingCount: 0,
        jobsCount: 0,
        updatedAt: serverTimestamp(),
      });
    }

    return {
      linked: true,
      alreadyLinked: existing.exists(),
      collectionName: 'craftsmanProviders',
      docId: applicantUid,
      targetPage: 'sanad_craftsman',
      labelAr: preview.labelAr,
      resolvedEmail: resolvedEmail || undefined,
    };
  }

  // 3. Nurse -> homeCareNurses/nurse_{uid}
  if (roleId === 'nurse') {
    const nurseDocId = `nurse_${applicantUid}`;
    const nurseRef = doc(db, 'homeCareNurses', nurseDocId);
    const existing = await getDoc(nurseRef);

    if (existing.exists()) {
      await updateDoc(nurseRef, {
        status: 'approved',
        available: true,
        rejectionReason: '',
        reviewedByName: cleanApproverName,
        updatedAt: serverTimestamp(),
      });
    } else {
      const gender = inferNurseGender(cleanFullName, cleanNotes, app.customSpecialty || '');
      await setDoc(nurseRef, {
        uid: applicantUid,
        fullName: cleanFullName,
        gender,
        phone: cleanPhone,
        qualification: (app.customSpecialty || 'تمريض منزلي معتمد — سند').slice(0, 140),
        yearsExperience: 2,
        specialties: ['injection', 'iv_drip', 'vitals_check', 'wound_dressing'],
        coverageArea: cleanArea,
        bioNote: (cleanNotes || 'تم الاعتماد تلقائياً عبر بوابة توظيف سند').slice(0, 300),
        available: true,
        status: 'approved',
        rejectionReason: '',
        reviewedByName: cleanApproverName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    return {
      linked: true,
      alreadyLinked: existing.exists(),
      collectionName: 'homeCareNurses',
      docId: nurseDocId,
      targetPage: 'sanad_home_care',
      labelAr: preview.labelAr,
      resolvedEmail: resolvedEmail || undefined,
    };
  }

  // 4. Cleaning Worker -> cleaningProviders/clean_{uid}
  if (roleId === 'cleaning_worker') {
    const cleanDocId = `clean_${applicantUid}`;
    const cleanRef = doc(db, 'cleaningProviders', cleanDocId);
    const existing = await getDoc(cleanRef);

    if (existing.exists()) {
      await updateDoc(cleanRef, {
        status: 'approved',
        available: true,
        rejectionReason: '',
        reviewedByName: cleanApproverName,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(cleanRef, {
        uid: applicantUid,
        teamName: cleanFullName,
        leadName: cleanFullName,
        phone: cleanPhone,
        teamSize: 1,
        packages: ['checkout', 'hourly', 'deep'],
        providesSupplies: false,
        coverageArea: cleanArea,
        bioNote: (cleanNotes || 'تم الاعتماد تلقائياً عبر بوابة توظيف سند').slice(0, 300),
        available: true,
        status: 'approved',
        rejectionReason: '',
        reviewedByName: cleanApproverName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    return {
      linked: true,
      alreadyLinked: existing.exists(),
      collectionName: 'cleaningProviders',
      docId: cleanDocId,
      targetPage: 'sanad_cleaning',
      labelAr: preview.labelAr,
      resolvedEmail: resolvedEmail || undefined,
    };
  }

  // 5. Moving Worker -> movingProviders/mvpr_job_{uid}
  if (roleId === 'moving_worker') {
    const movingDocId = `mvpr_job_${applicantUid}`;
    const movingRef = doc(db, 'movingProviders', movingDocId);
    const existing = await getDoc(movingRef);

    if (existing.exists()) {
      await updateDoc(movingRef, {
        status: 'approved',
        active: true,
        rejectionReason: '',
        approvedByName: cleanApproverName,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(movingRef, {
        companyName: cleanFullName,
        specialty: 'full_moving',
        ownerUid: applicantUid,
        ownerName: cleanFullName,
        phone: cleanPhone,
        coverageArea: cleanArea,
        vehicleInfo: (cleanNotes || 'فريق نقل عفش معتمد — سند').slice(0, 160),
        hasWinch: /ونش/.test(cleanNotes),
        hasCarpenters: true,
        priceNote: 'حسب المعاينة — معتمد عبر سند',
        status: 'approved',
        active: true,
        rejectionReason: '',
        approvedByName: cleanApproverName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    return {
      linked: true,
      alreadyLinked: existing.exists(),
      collectionName: 'movingProviders',
      docId: movingDocId,
      targetPage: 'sanad_moving',
      labelAr: preview.labelAr,
      resolvedEmail: resolvedEmail || undefined,
    };
  }

  // 6. Winch Owner -> roadsideProviders/{uid} + roadsideMapPins/{uid} (and optional movingProviders winch_lift if furniture winch)
  if (roleId === 'winch_owner') {
    const provRef = doc(db, 'roadsideProviders', applicantUid);
    const pinRef = doc(db, 'roadsideMapPins', applicantUid);
    const existing = await getDoc(provRef);

    if (existing.exists()) {
      await updateDoc(provRef, {
        providerName: cleanFullName,
        providerPhone: cleanPhone,
        coverageArea: cleanArea,
        notes: cleanNotes,
        status: 'approved',
        active: true,
        rejectionReason: '',
        approvedByUid: approverUid,
        approvedByName: cleanApproverName,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(provRef, {
        ownerUid: applicantUid,
        email: fallbackContactEmail.slice(0, 160),
        providerName: cleanFullName,
        providerPhone: cleanPhone,
        unitType: 'winch_truck',
        vehicleModel: (cleanNotes || 'ونش إنقاذ معتمد — سند').slice(0, 120),
        plateNumber: 'يتم التحديث من بوابة السائق',
        coverageArea: cleanArea,
        notes: cleanNotes,
        status: 'approved',
        active: true,
        isOnline: false,
        lat: MATROUH_DEFAULT_LAT,
        lng: MATROUH_DEFAULT_LNG,
        rejectionReason: '',
        approvedByUid: approverUid,
        approvedByName: cleanApproverName,
        ratingSum: 0,
        ratingCount: 0,
        rescuesCount: 0,
        lastLocationAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await setDoc(pinRef, {
        providerUid: applicantUid,
        providerName: cleanFullName,
        unitType: 'winch_truck',
        vehicleModel: (cleanNotes || 'ونش إنقاذ معتمد — سند').slice(0, 120),
        plateNumber: 'يتم التحديث من بوابة السائق',
        coverageArea: cleanArea,
        isOnline: false,
        lat: MATROUH_DEFAULT_LAT,
        lng: MATROUH_DEFAULT_LNG,
        ratingAvg: 5,
        ratingCount: 0,
        rescuesCount: 0,
        updatedAt: serverTimestamp(),
      });
    }

    // If notes explicitly mention furniture lifting winch, also link into movingProviders!
    if (/عفش|أثاث|اثاث|رفع/.test(`${app.customSpecialty} ${cleanNotes}`)) {
      const movingWinchRef = doc(db, 'movingProviders', `mvpr_winch_${applicantUid}`);
      const existingMv = await getDoc(movingWinchRef);
      if (!existingMv.exists()) {
        await setDoc(movingWinchRef, {
          companyName: `ونش رفع — ${cleanFullName}`.slice(0, 120),
          specialty: 'winch_lift',
          ownerUid: applicantUid,
          ownerName: cleanFullName,
          phone: cleanPhone,
          coverageArea: cleanArea,
          vehicleInfo: (cleanNotes || 'ونش رفع أثاث معتمد').slice(0, 160),
          hasWinch: true,
          hasCarpenters: false,
          priceNote: 'حسب الدور والمعاينة',
          status: 'approved',
          active: true,
          rejectionReason: '',
          approvedByName: cleanApproverName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    return {
      linked: true,
      alreadyLinked: existing.exists(),
      collectionName: 'roadsideProviders',
      docId: applicantUid,
      targetPage: 'sanad_roadside',
      labelAr: preview.labelAr,
      resolvedEmail: resolvedEmail || undefined,
    };
  }

  // 7. Car Owner / Microbus Owner (سند شواطئ) / Suzuki Owner (سند شواطئ) -> carDrivers/{uid} + carMapPins/{uid}
  if (roleId === 'car_owner' || roleId === 'microbus_owner' || roleId === 'suzuki_owner') {
    const drvRef = doc(db, 'carDrivers', applicantUid);
    const pinRef = doc(db, 'carMapPins', applicantUid);
    const existing = await getDoc(drvRef);
    const isMicrobus = roleId === 'microbus_owner';
    const isSuzuki = roleId === 'suzuki_owner';
    const vehicleType =
      isMicrobus || isSuzuki
        ? 'private'
        : inferCarVehicleType(cleanNotes, app.customSpecialty || '');
    const carModel = isMicrobus
      ? (cleanNotes
          ? `ميكروباص (سند شواطئ) — ${cleanNotes}`
          : 'ميكروباص — سند شواطئ (14 راكب)'
        ).slice(0, 100)
      : isSuzuki
        ? (cleanNotes
            ? `سيارة سوزوكي (سند شواطئ) — ${cleanNotes}`
            : 'سيارة سوزوكي — سند شواطئ (7 ركاب)'
          ).slice(0, 100)
        : (cleanNotes || 'سيارة معتمدة — سند كار').slice(0, 100);
    const taggedNotes = isMicrobus
      ? `[سند شواطئ · ميكروباص] ${cleanNotes}`.trim().slice(0, 380)
      : isSuzuki
        ? `[سند شواطئ · سوزوكي] ${cleanNotes}`.trim().slice(0, 380)
        : cleanNotes;

    if (existing.exists()) {
      await updateDoc(drvRef, {
        driverName: cleanFullName,
        driverPhone: cleanPhone,
        carBrandModel: carModel,
        areaLabel: cleanArea,
        notes: taggedNotes,
        status: 'approved',
        active: true,
        rejectionReason: '',
        approvedByUid: approverUid,
        approvedByName: cleanApproverName,
        updatedAt: serverTimestamp(),
      });
    } else {
      const frontImg = await ensureImageWithinRuleLimit(app.idFrontPhotoUrl, 96000);
      const backImg = await ensureImageWithinRuleLimit(app.idBackPhotoUrl, 96000);
      if (!frontImg || !backImg) {
        return {
          linked: false,
          collectionName: 'carDrivers',
          docId: applicantUid,
          targetPage: 'sanad_car',
          labelAr: preview.labelAr,
          warning:
            isMicrobus || isSuzuki
              ? 'تم قبول الطلب، لكن صور البطاقة الشخصية مطلوبة بحجم مناسب لتفعيل حساب كابتن سند شواطئ تلقائياً. يمكن للكابتن استكمال التسجيل من بوابة سند كار وشواطئ.'
              : 'تم قبول الطلب، لكن صور البطاقة الشخصية مطلوبة بحجم مناسب لتفعيل حساب كابتن سند كار تلقائياً. يمكن للكابتن استكمال التسجيل من بوابة سند كار.',
        };
      }

      await setDoc(drvRef, {
        ownerUid: applicantUid,
        email: fallbackContactEmail.slice(0, 160),
        driverName: cleanFullName,
        driverPhone: cleanPhone,
        vehicleType,
        carBrandModel: carModel,
        carYear: '2024',
        carColor: 'يتم التحديث',
        plateNumber: 'يتم التحديث من البوابة',
        licenseNumber: 'معتمد عبر الإدارة',
        areaLabel: cleanArea,
        notes: taggedNotes,
        idCardFrontImageUrl: frontImg,
        idCardBackImageUrl: backImg,
        status: 'approved',
        active: true,
        isOnline: false,
        lat: MATROUH_DEFAULT_LAT,
        lng: MATROUH_DEFAULT_LNG,
        rejectionReason: '',
        approvedByUid: approverUid,
        approvedByName: cleanApproverName,
        ratingSum: 0,
        ratingCount: 0,
        tripsCount: 0,
        lastLocationAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await setDoc(pinRef, {
        driverUid: applicantUid,
        driverName: cleanFullName,
        vehicleType,
        carBrandModel: carModel,
        carYear: '2024',
        carColor: 'يتم التحديث',
        plateNumber: 'يتم التحديث من البوابة',
        areaLabel: cleanArea,
        isOnline: false,
        lat: MATROUH_DEFAULT_LAT,
        lng: MATROUH_DEFAULT_LNG,
        ratingAvg: 5,
        ratingCount: 0,
        tripsCount: 0,
        updatedAt: serverTimestamp(),
      });
    }

    return {
      linked: true,
      alreadyLinked: existing.exists(),
      collectionName: 'carDrivers',
      docId: applicantUid,
      targetPage: 'sanad_car',
      labelAr: preview.labelAr,
      resolvedEmail: resolvedEmail || undefined,
    };
  }

  // 8. Water Tanker Owner -> waterTankerDrivers/{uid}
  if (roleId === 'water_tanker_owner') {
    const waterRef = doc(db, 'waterTankerDrivers', applicantUid);
    const existing = await getDoc(waterRef);

    if (existing.exists()) {
      await updateDoc(waterRef, {
        driverName: cleanFullName,
        phone: cleanPhone,
        email: resolvedEmail.slice(0, 160),
        address: cleanArea,
        status: 'approved',
        active: true,
        available: true,
        rejectionReason: '',
        approvedByName: cleanApproverName,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(waterRef, {
        ownerUid: applicantUid,
        driverName: cleanFullName,
        phone: cleanPhone,
        email: resolvedEmail.slice(0, 160),
        address: cleanArea,
        truckPlate: 'يتم التحديث من بوابة السائق',
        capacities: inferWaterCapacities(cleanNotes, app.customSpecialty || ''),
        waterSource: 'municipality_approved',
        coverageArea: cleanArea,
        hoseLengthMeters: 30,
        hasPump: true,
        available: true,
        status: 'approved',
        active: true,
        rejectionReason: '',
        approvedByName: cleanApproverName,
        notes: cleanNotes,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    return {
      linked: true,
      alreadyLinked: existing.exists(),
      collectionName: 'waterTankerDrivers',
      docId: applicantUid,
      targetPage: 'sanad_water',
      labelAr: preview.labelAr,
      resolvedEmail: resolvedEmail || undefined,
    };
  }

  // 9. Laundry Owner -> laundryProviders/{uid}
  if (roleId === 'laundry_owner') {
    const laundryRef = doc(db, 'laundryProviders', applicantUid);
    const existing = await getDoc(laundryRef);

    if (existing.exists()) {
      await updateDoc(laundryRef, {
        status: 'approved',
        available: true,
        rejectionReason: '',
        reviewedByName: cleanApproverName,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(laundryRef, {
        uid: applicantUid,
        laundryName: (app.customSpecialty || `مغسلة ${cleanFullName}`).slice(0, 120),
        ownerName: cleanFullName,
        phone: cleanPhone,
        services: ['carpets', 'clothes'],
        hasOwnDelivery: true,
        coverageArea: cleanArea,
        addressDetails: cleanArea,
        bioNote: (cleanNotes || 'تم الاعتماد تلقائياً عبر بوابة توظيف سند').slice(0, 300),
        available: true,
        status: 'approved',
        rejectionReason: '',
        reviewedByName: cleanApproverName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    return {
      linked: true,
      alreadyLinked: existing.exists(),
      collectionName: 'laundryProviders',
      docId: applicantUid,
      targetPage: 'sanad_laundry',
      labelAr: preview.labelAr,
      resolvedEmail: resolvedEmail || undefined,
    };
  }

  // 10. Doctor -> clinicDoctors/doc_job_{uid}
  const doctorDocId = `doc_job_${applicantUid}`;
  const doctorRef = doc(db, 'clinicDoctors', doctorDocId);
  const existingDoctor = await getDoc(doctorRef);

  if (existingDoctor.exists()) {
    await updateDoc(doctorRef, {
      status: 'approved',
      active: true,
      rejectionReason: '',
      approvedByName: cleanApproverName,
      updatedAt: serverTimestamp(),
    });
  } else {
    const formattedDoctorName =
      cleanFullName.startsWith('د.') || cleanFullName.startsWith('د/')
        ? cleanFullName
        : `د. ${cleanFullName}`;
    await setDoc(doctorRef, {
      doctorName: formattedDoctorName.slice(0, 120),
      specialty: (app.customSpecialty || 'باطنة وطب عام').slice(0, 100),
      address: cleanArea,
      clinicPhone: cleanPhone,
      bookingHours: 'يومياً من 5:00 م إلى 10:00 م',
      notes: (cleanNotes || 'طبيب معتمد عبر بوابة توظيف سند').slice(0, 380),
      status: 'approved',
      active: true,
      submittedByUid: applicantUid,
      rejectionReason: '',
      approvedByName: cleanApproverName,
      checkupFeeEgp: 0,
      consultationFeeEgp: 0,
      sanadDiscountPercent: 0,
      workingDays: ['sat', 'sun', 'mon', 'tue', 'wed', 'thu'],
      dailyBookingLimit: 30,
      closedDates: [],
      vacationNote: '',
      communityPartnerBadge: false,
      linkedAccountUids: [applicantUid],
      linkedAccountEmails: resolvedEmail ? [resolvedEmail] : [],
      linkedAccounts: [
        {
          uid: applicantUid,
          email: resolvedEmail || '',
          name: cleanFullName,
        },
      ],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  return {
    linked: true,
    alreadyLinked: existingDoctor.exists(),
    collectionName: 'clinicDoctors',
    docId: doctorDocId,
    targetPage: 'sanad_clinic',
    labelAr: preview.labelAr,
    resolvedEmail: resolvedEmail || undefined,
  };
}
