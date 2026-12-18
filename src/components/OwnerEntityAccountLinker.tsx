import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  CheckCircle2,
  Coffee,
  Link2,
  MapPin,
  Phone,
  Pill,
  Plus,
  RefreshCw,
  Search,
  Stethoscope,
  Store,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { MATROUH_SEEDED_RESTAURANTS } from '../data/matrouhRestaurants';
import {
  MATROUH_CLINICS_DIRECTORY,
  MatrouhDirectoryDoctor,
} from '../data/matrouhClinicsDirectory';
import {
  CLINIC_SPECIALTIES,
  ClinicDoctor,
  LinkedAccountEntry,
  Merchant,
  MerchantType,
  RestaurantProfile,
} from '../types';

interface RegisteredUserRow {
  uid: string;
  fullName: string;
  email: string;
  phone: string;
  address?: string;
}

type EntityKind = 'restaurant' | 'cafe' | 'pharmacy' | 'shop' | 'doctor';
type FilterTab = 'all' | 'restaurants' | 'pharmacies' | 'shops' | 'doctors';

interface OwnerEntityAccountLinkerProps {
  ownerUid: string;
  ownerName: string;
  merchants: Merchant[];
}

const ENTITY_META: Record<
  EntityKind,
  {
    label: string;
    badgeClass: string;
    icon: React.ReactNode;
  }
> = {
  restaurant: {
    label: 'مطعم',
    badgeClass: 'bg-orange-50 text-orange-800 border-orange-200',
    icon: <UtensilsCrossed className="w-3.5 h-3.5" />,
  },
  cafe: {
    label: 'كافيه',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    icon: <Coffee className="w-3.5 h-3.5" />,
  },
  pharmacy: {
    label: 'صيدلية',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    icon: <Pill className="w-3.5 h-3.5" />,
  },
  shop: {
    label: 'محل تجاري / تاجر',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
    icon: <Store className="w-3.5 h-3.5" />,
  },
  doctor: {
    label: 'طبيب / عيادة',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    icon: <Stethoscope className="w-3.5 h-3.5" />,
  },
};

function sanitizeLinkedEntries(entries: LinkedAccountEntry[]): LinkedAccountEntry[] {
  const seen = new Set<string>();
  const clean: LinkedAccountEntry[] = [];
  for (const item of entries) {
    if (!item.uid || seen.has(item.uid)) continue;
    seen.add(item.uid);
    clean.push({
      uid: item.uid.slice(0, 128),
      email: (item.email || '').trim().toLowerCase().slice(0, 160),
      fullName: (item.fullName || 'مستخدم مسجل').trim().slice(0, 120),
      phone: (item.phone || '').trim().slice(0, 25),
      linkedAtIso: item.linkedAtIso || new Date().toISOString(),
    });
  }
  return clean.slice(0, 10);
}

function normalizeArabicEntityName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

function ensureValidPhone(primary?: string, secondary?: string, minLen = 8): string {
  const p1 = (primary || '').trim().slice(0, 25);
  if (p1.length >= minLen) return p1;
  const p2 = (secondary || '').trim().slice(0, 25);
  if (p2.length >= minLen) return p2;
  return '01000000000';
}

interface UserSearchPickerProps {
  users: RegisteredUserRow[];
  excludeUids?: string[];
  buttonLabel: string;
  placeholder?: string;
  busy?: boolean;
  onSelect: (user: RegisteredUserRow) => void;
  onCancel?: () => void;
}

function UserSearchPicker({
  users,
  excludeUids = [],
  buttonLabel,
  placeholder = 'ابحث باسم المستخدم أو رقم الهاتف أو الإيميل...',
  busy = false,
  onSelect,
  onCancel,
}: UserSearchPickerProps) {
  const [q, setQ] = useState('');
  const [selectedUid, setSelectedUid] = useState<string>('');

  const excludedSet = useMemo(() => new Set(excludeUids), [excludeUids]);

  const matches = useMemo(() => {
    const term = q.trim().toLowerCase();
    const eligible = users.filter((u) => !excludedSet.has(u.uid));
    if (!term) return eligible.slice(0, 12);
    return eligible
      .filter(
        (u) =>
          u.fullName.toLowerCase().includes(term) ||
          u.email.toLowerCase().includes(term) ||
          u.phone.includes(term)
      )
      .slice(0, 15);
  }, [users, excludedSet, q]);

  const selectedUser = useMemo(
    () => users.find((u) => u.uid === selectedUid) || null,
    [users, selectedUid]
  );

  return (
    <div className="bg-[#F8F9FA] border border-slate-200 rounded-xl p-3 space-y-2.5">
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={placeholder}
          className="w-full pr-8 pl-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#C86D24]"
        />
      </div>

      <div className="max-h-44 overflow-y-auto space-y-1">
        {matches.length === 0 ? (
          <div className="py-3 text-center text-[11px] text-slate-500">
            لا يوجد مستخدمون مطابقون لهذا الاسم أو الهاتف. تأكد أن صاحب المحل/الدكتور أنشأ حساباً بالتطبيق أولاً.
          </div>
        ) : (
          matches.map((u) => {
            const isSelected = selectedUid === u.uid;
            return (
              <button
                key={u.uid}
                type="button"
                onClick={() => setSelectedUid(u.uid)}
                className={`w-full text-right px-2.5 py-2 rounded-lg border text-xs transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                  isSelected
                    ? 'bg-[#13202C] text-white border-[#13202C]'
                    : 'bg-white text-[#13202C] border-slate-200 hover:border-[#C86D24]'
                }`}
              >
                <div className="min-w-0">
                  <div className="font-bold truncate">{u.fullName || 'بدون اسم'}</div>
                  <div
                    dir="ltr"
                    className={`text-[10px] truncate ${
                      isSelected ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    {u.phone ? `${u.phone} · ` : ''}
                    {u.email}
                  </div>
                </div>
                {isSelected && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
              </button>
            );
          })
        )}
      </div>

      <div className="flex items-center justify-between gap-2 pt-1">
        {onCancel ? (
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-1.5 text-[11px] font-bold rounded-lg bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            إلغاء
          </button>
        ) : (
          <span />
        )}
        <button
          type="button"
          disabled={!selectedUser || busy}
          onClick={() => {
            if (selectedUser) onSelect(selectedUser);
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg bg-[#C86D24] hover:bg-[#AE5D1D] text-white disabled:opacity-40 cursor-pointer transition-colors"
        >
          <Link2 className="w-3.5 h-3.5" />
          <span>{busy ? 'جاري الربط...' : buttonLabel}</span>
        </button>
      </div>
    </div>
  );
}

export function OwnerEntityAccountLinker({
  ownerUid,
  ownerName,
  merchants,
}: OwnerEntityAccountLinkerProps) {
  const [users, setUsers] = useState<RegisteredUserRow[]>([]);
  const [doctors, setDoctors] = useState<ClinicDoctor[]>([]);
  const [firestoreRestaurants, setFirestoreRestaurants] = useState<RestaurantProfile[]>([]);
  const [loading, setLoading] = useState(true);

  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Active picker state per entity card
  const [addingForKey, setAddingForKey] = useState<string | null>(null);
  const [replacingTarget, setReplacingTarget] = useState<{
    entityKey: string;
    oldUid: string;
  } | null>(null);

  // Quick Link Existing OR Create New Entity panel
  const [createOpen, setCreateOpen] = useState(false);
  const [panelMode, setPanelMode] = useState<'existing' | 'new'>('existing');
  const [existingKindFilter, setExistingKindFilter] = useState<EntityKind | 'all'>('restaurant');
  const [existingEntitySearch, setExistingEntitySearch] = useState('');
  const [selectedExistingKey, setSelectedExistingKey] = useState('');
  const [existingLinkUser, setExistingLinkUser] = useState<RegisteredUserRow | null>(null);

  const [newKind, setNewKind] = useState<EntityKind>('restaurant');
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [newSpecialty, setNewSpecialty] = useState<string>(CLINIC_SPECIALTIES[0] || 'باطنة');
  const [newBookingHours, setNewBookingHours] = useState('يومياً من 5 مساءً حتى 10 مساءً');
  const [newCheckupFee, setNewCheckupFee] = useState('250');
  const [newLinkedUser, setNewLinkedUser] = useState<RegisteredUserRow | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const unsubUsers = onSnapshot(
      query(collection(db, 'users'), limit(500)),
      (snap) => {
        const list: RegisteredUserRow[] = snap.docs
          .map((d) => {
            const data = d.data() as Record<string, unknown>;
            return {
              uid: d.id,
              fullName: String(data.fullName || data.displayName || '').trim(),
              email: String(data.email || '').trim().toLowerCase(),
              phone: String(data.phone || '').trim(),
              address: String(data.address || '').trim(),
            };
          })
          .filter((u) => u.email.length > 0 || u.fullName.length > 0)
          .sort((a, b) => (a.fullName || a.email).localeCompare(b.fullName || b.email, 'ar'));
        setUsers(list);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        handleFirestoreError(err, OperationType.LIST, 'users');
      }
    );

    const unsubDoctors = onSnapshot(
      query(collection(db, 'clinicDoctors'), limit(300)),
      (snap) => {
        const list: ClinicDoctor[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ClinicDoctor, 'id'>),
        }));
        setDoctors(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'clinicDoctors');
      }
    );

    const unsubRestaurants = onSnapshot(
      query(collection(db, 'restaurants'), limit(250)),
      (snap) => {
        const list: RestaurantProfile[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<RestaurantProfile, 'id'>),
        }));
        setFirestoreRestaurants(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'restaurants');
      }
    );

    return () => {
      unsubUsers();
      unsubDoctors();
      unsubRestaurants();
    };
  }, []);

  const usersByUid = useMemo(() => {
    const map = new Map<string, RegisteredUserRow>();
    users.forEach((u) => map.set(u.uid, u));
    return map;
  }, [users]);

  const usersByEmail = useMemo(() => {
    const map = new Map<string, RegisteredUserRow>();
    users.forEach((u) => {
      if (u.email) map.set(u.email.toLowerCase(), u);
    });
    return map;
  }, [users]);

  function resolveMerchantAccounts(m: Merchant): {
    accounts: LinkedAccountEntry[];
    isLegacyImplicit: boolean;
  } {
    if (m.accountLinkManaged || Array.isArray(m.linkedAccounts)) {
      const explicit = Array.isArray(m.linkedAccounts) ? m.linkedAccounts : [];
      if (explicit.length > 0) {
        return {
          accounts: explicit.map((a) => {
            const live = usersByUid.get(a.uid);
            return {
              ...a,
              fullName: live?.fullName || a.fullName || a.email,
              phone: live?.phone || a.phone || '',
              email: live?.email || a.email,
            };
          }),
          isLegacyImplicit: false,
        };
      }
      if (m.accountLinkManaged) {
        return { accounts: [], isLegacyImplicit: false };
      }
    }

    // Legacy merchant (created before owner-managed multi-account linking)
    const byUid = m.submittedByUid ? usersByUid.get(m.submittedByUid) : undefined;
    const byEmail = m.email ? usersByEmail.get(m.email.toLowerCase()) : undefined;
    const matched = byEmail || byUid;
    if (matched) {
      return {
        accounts: [
          {
            uid: matched.uid,
            email: matched.email,
            fullName: matched.fullName || m.ownerName || matched.email,
            phone: matched.phone || m.phone || '',
          },
        ],
        isLegacyImplicit: true,
      };
    }
    if (m.email && !m.email.endsWith('@sanad.local')) {
      return {
        accounts: [
          {
            uid: m.submittedByUid || `legacy_${m.id}`,
            email: m.email.toLowerCase(),
            fullName: m.ownerName || m.shopName,
            phone: m.phone || '',
          },
        ],
        isLegacyImplicit: true,
      };
    }
    return { accounts: [], isLegacyImplicit: false };
  }

  function resolveDoctorAccounts(d: ClinicDoctor): {
    accounts: LinkedAccountEntry[];
    isLegacyImplicit: boolean;
  } {
    if (Array.isArray(d.linkedAccounts) && d.linkedAccounts.length > 0) {
      return {
        accounts: d.linkedAccounts.map((a) => {
          const live = usersByUid.get(a.uid);
          return {
            ...a,
            fullName: live?.fullName || a.fullName || a.email,
            phone: live?.phone || a.phone || '',
            email: live?.email || a.email,
          };
        }),
        isLegacyImplicit: false,
      };
    }
    if (Array.isArray(d.linkedAccountUids)) {
      // Explicitly managed (possibly emptied)
      const list: LinkedAccountEntry[] = d.linkedAccountUids.map((uid) => {
        const u = usersByUid.get(uid);
        return {
          uid,
          email: u?.email || '',
          fullName: u?.fullName || d.doctorName,
          phone: u?.phone || d.clinicPhone || '',
        };
      });
      return { accounts: list, isLegacyImplicit: false };
    }
    if (d.submittedByUid && d.submittedByUid !== ownerUid) {
      const u = usersByUid.get(d.submittedByUid);
      if (u) {
        return {
          accounts: [
            {
              uid: u.uid,
              email: u.email,
              fullName: u.fullName || d.doctorName,
              phone: u.phone || d.clinicPhone || '',
            },
          ],
          isLegacyImplicit: true,
        };
      }
    }
    return { accounts: [], isLegacyImplicit: false };
  }

  async function saveMerchantLinkedAccounts(
    m: Merchant,
    nextEntries: LinkedAccountEntry[],
    successText: string
  ) {
    const clean = sanitizeLinkedEntries(nextEntries);
    const key = `merchant:${m.id}`;
    setBusyKey(key);
    setErrorMsg(null);
    setFeedback(null);
    try {
      await updateDoc(doc(db, 'merchants', m.id), {
        accountLinkManaged: true,
        linkedAccountUids: clean.map((a) => a.uid),
        linkedAccountEmails: clean.map((a) => a.email).filter(Boolean),
        linkedAccounts: clean,
        ownerName: clean[0]?.fullName ? clean[0].fullName.slice(0, 120) : m.ownerName,
        updatedAt: serverTimestamp(),
      });
      setFeedback(successText);
      setAddingForKey(null);
      setReplacingTarget(null);
    } catch (err) {
      setErrorMsg('تعذر حفظ تعديل ربط الحسابات لهذا الكيان حالياً.');
      handleFirestoreError(err, OperationType.UPDATE, `merchants/${m.id}`);
    } finally {
      setBusyKey(null);
    }
  }

  async function saveDoctorLinkedAccounts(
    d: ClinicDoctor,
    nextEntries: LinkedAccountEntry[],
    successText: string
  ) {
    const clean = sanitizeLinkedEntries(nextEntries);
    const key = `doctor:${d.id}`;
    setBusyKey(key);
    setErrorMsg(null);
    setFeedback(null);
    try {
      await updateDoc(doc(db, 'clinicDoctors', d.id), {
        submittedByUid: clean[0]?.uid || ownerUid,
        linkedAccountUids: clean.map((a) => a.uid),
        linkedAccountEmails: clean.map((a) => a.email).filter(Boolean),
        linkedAccounts: clean,
        updatedAt: serverTimestamp(),
      });
      setFeedback(successText);
      setAddingForKey(null);
      setReplacingTarget(null);
    } catch (err) {
      setErrorMsg('تعذر حفظ تعديل ربط حسابات الطبيب حالياً.');
      handleFirestoreError(err, OperationType.UPDATE, `clinicDoctors/${d.id}`);
    } finally {
      setBusyKey(null);
    }
  }

  async function linkDirectoryRestaurant(
    rest: RestaurantProfile,
    user: RegisteredUserRow,
    successText: string
  ) {
    const merchId = (rest.merchantId || rest.id).trim().slice(0, 128);
    const key = `dir_rest:${merchId}`;
    setBusyKey(key);
    setErrorMsg(null);
    setFeedback(null);

    const cleanEntry = sanitizeLinkedEntries([
      {
        uid: user.uid,
        email: user.email.toLowerCase(),
        fullName: user.fullName || rest.name,
        phone: user.phone || '',
        linkedAtIso: new Date().toISOString(),
      },
    ]);
    const primary = cleanEntry[0];
    const merchantType: MerchantType = rest.businessType === 'cafe' ? 'cafe' : 'restaurant';
    const safeName = (rest.name || 'مطعم شريك').trim().slice(0, 140);
    const safeOwnerName = (primary?.fullName || ownerName || 'صاحب المطعم').trim().slice(0, 120);
    const safeEmail =
      primary?.email && primary.email.length >= 5 ? primary.email : `${merchId}@sanad.local`;
    const safePhone = ensureValidPhone(primary?.phone, '', 8);
    const safeAddress = (rest.address || 'مرسى مطروح').trim().slice(0, 200);
    const safeImageUrl = (rest.imageUrl || '').slice(0, 100000);
    const safeMenuCategories = Array.isArray(rest.menuCategories)
      ? rest.menuCategories.slice(0, 15)
      : [];

    try {
      const merchantPayload: Record<string, unknown> = {
        email: safeEmail,
        shopName: safeName.length >= 2 ? safeName : 'مطعم سند',
        phone: safePhone,
        ownerName: safeOwnerName.length >= 2 ? safeOwnerName : 'صاحب المطعم',
        notes: 'تم تفعيل وربط هذا المطعم الموجود بالدليل من صفحة ربط الحسابات للمالك',
        merchantType,
        shopImageUrl: safeImageUrl,
        shopAddress: safeAddress,
        menuCategories: safeMenuCategories,
        openingTime: (rest.openingTime || '').slice(0, 20),
        closingTime: (rest.closingTime || '').slice(0, 20),
        deliveryTimeText: (rest.deliveryTimeText || '30 - 45 دقيقة').slice(0, 60),
        prepTimeMinutes:
          typeof rest.prepTimeMinutes === 'number' &&
          rest.prepTimeMinutes >= 5 &&
          rest.prepTimeMinutes <= 120
            ? Math.round(rest.prepTimeMinutes)
            : 25,
        busyMode: Boolean(rest.busyMode),
        status: 'approved',
        catalogSubmitted: false,
        submittedByUid: primary?.uid || ownerUid,
        approvedBy: ownerUid,
        accountLinkManaged: true,
        linkedAccountUids: cleanEntry.map((a) => a.uid),
        linkedAccountEmails: cleanEntry.map((a) => a.email).filter(Boolean),
        linkedAccounts: cleanEntry,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(doc(db, 'merchants', merchId), merchantPayload);

      // Ensure live Firestore /restaurants/{merchId} exists so the owner can manage prep times & busy mode
      const restRef = doc(db, 'restaurants', merchId);
      const restSnap = await getDoc(restRef).catch(() => null);
      if (!restSnap || !restSnap.exists()) {
        await setDoc(restRef, {
          merchantId: merchId,
          name: safeName.length >= 2 ? safeName : 'مطعم سند',
          businessType: merchantType,
          imageUrl: safeImageUrl,
          description: (rest.description || `${merchantType === 'cafe' ? 'كافيه' : 'مطعم'} شريك عبر تطبيق سند`).slice(0, 400),
          address: safeAddress,
          menuCategories: safeMenuCategories,
          openingTime: (rest.openingTime || '').slice(0, 20),
          closingTime: (rest.closingTime || '').slice(0, 20),
          deliveryTimeText: (rest.deliveryTimeText || '30 - 45 دقيقة').slice(0, 60),
          prepTimeMinutes:
            typeof rest.prepTimeMinutes === 'number' &&
            rest.prepTimeMinutes >= 5 &&
            rest.prepTimeMinutes <= 120
              ? Math.round(rest.prepTimeMinutes)
              : 25,
          busyMode: false,
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }

      // Ensure /publicPartners/{merchId} exists so checkout automatically generates merchantOrders for this restaurant
      const partnerRef = doc(db, 'publicPartners', merchId);
      const partnerSnap = await getDoc(partnerRef).catch(() => null);
      if (!partnerSnap || !partnerSnap.exists()) {
        await setDoc(partnerRef, {
          merchantId: merchId,
          name: safeName.length >= 2 ? safeName : 'مطعم سند',
          businessType: merchantType,
          imageUrl: safeImageUrl,
          address: safeAddress,
          prepTimeMinutes:
            typeof rest.prepTimeMinutes === 'number' &&
            rest.prepTimeMinutes >= 5 &&
            rest.prepTimeMinutes <= 120
              ? Math.round(rest.prepTimeMinutes)
              : 25,
          busyMode: false,
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }

      setFeedback(successText);
      setAddingForKey(null);
      setReplacingTarget(null);
    } catch (err) {
      setErrorMsg('تعذر ربط هذا المطعم بحساب المستخدم حالياً. يرجى المحاولة مرة أخرى.');
      handleFirestoreError(err, OperationType.CREATE, `merchants/${merchId}`);
    } finally {
      setBusyKey(null);
    }
  }

  async function linkDirectoryDoctor(
    dirDoc: MatrouhDirectoryDoctor,
    user: RegisteredUserRow,
    successText: string
  ) {
    const docId = dirDoc.id.trim().slice(0, 128);
    const key = `dir_doc:${docId}`;
    setBusyKey(key);
    setErrorMsg(null);
    setFeedback(null);

    const cleanEntry = sanitizeLinkedEntries([
      {
        uid: user.uid,
        email: user.email.toLowerCase(),
        fullName: user.fullName || dirDoc.doctorName,
        phone: user.phone || dirDoc.clinicPhone || '',
        linkedAtIso: new Date().toISOString(),
      },
    ]);
    const primary = cleanEntry[0];
    const safePhone = ensureValidPhone(dirDoc.clinicPhone, primary?.phone, 7);

    try {
      await setDoc(doc(db, 'clinicDoctors', docId), {
        doctorName: (dirDoc.doctorName || 'طبيب شريك').trim().slice(0, 120),
        specialty: (dirDoc.specialty || 'باطنة').trim().slice(0, 120),
        address: (dirDoc.address || 'مرسى مطروح').trim().slice(0, 200),
        clinicPhone: safePhone,
        bookingHours: (dirDoc.bookingHours || 'يومياً من 5م - 10م').trim().slice(0, 140),
        notes: (dirDoc.notes || 'تم التفعيل والربط من دليل مطروح الطبي عبر لوحة المالك').slice(0, 400),
        status: 'approved',
        active: true,
        submittedByUid: primary?.uid || ownerUid,
        rejectionReason: '',
        approvedByName: (ownerName || 'صاحب الموقع').slice(0, 120),
        checkupFeeEgp: dirDoc.checkupFeeEgp ?? 200,
        consultationFeeEgp: dirDoc.consultationFeeEgp ?? 80,
        sanadDiscountPercent: dirDoc.sanadDiscountPercent ?? 10,
        linkedAccountUids: cleanEntry.map((a) => a.uid),
        linkedAccountEmails: cleanEntry.map((a) => a.email).filter(Boolean),
        linkedAccounts: cleanEntry,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setFeedback(successText);
      setAddingForKey(null);
      setReplacingTarget(null);
    } catch (err) {
      setErrorMsg('تعذر ربط هذه العيادة بحساب المستخدم حالياً.');
      handleFirestoreError(err, OperationType.CREATE, `clinicDoctors/${docId}`);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCreateAndLinkEntity(e: React.FormEvent) {
    e.preventDefault();
    const cleanName = newName.trim().slice(0, 120);
    const cleanPhone = newPhone.trim().slice(0, 25);
    const cleanAddress = (newAddress.trim() || 'مرسى مطروح').slice(0, 200);

    if (cleanName.length < 2) {
      setErrorMsg('يرجى كتابة اسم الكيان (المطعم أو الصيدلية أو المحل أو الطبيب).');
      return;
    }
    if (cleanPhone.length < 7) {
      setErrorMsg('يرجى إدخال رقم هاتف صحيح للتواصل.');
      return;
    }

    setCreating(true);
    setErrorMsg(null);
    setFeedback(null);

    const linkedEntry: LinkedAccountEntry | null = newLinkedUser
      ? {
          uid: newLinkedUser.uid,
          email: newLinkedUser.email.toLowerCase(),
          fullName: newLinkedUser.fullName || cleanName,
          phone: newLinkedUser.phone || cleanPhone,
          linkedAtIso: new Date().toISOString(),
        }
      : null;

    try {
      if (newKind === 'doctor') {
        const docId = `doc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const feeNum = Math.max(0, Math.min(50000, Number(newCheckupFee) || 200));
        await setDoc(doc(db, 'clinicDoctors', docId), {
          doctorName: cleanName,
          specialty: newSpecialty,
          address: cleanAddress,
          clinicPhone: cleanPhone,
          bookingHours: (newBookingHours.trim() || 'يومياً من 5م - 10م').slice(0, 140),
          notes: 'تمت الإضافة والربط من لوحة المالك',
          status: 'approved',
          active: true,
          submittedByUid: linkedEntry ? linkedEntry.uid : ownerUid,
          rejectionReason: '',
          approvedByName: (ownerName || 'صاحب الموقع').slice(0, 120),
          checkupFeeEgp: feeNum,
          consultationFeeEgp: Math.round(feeNum * 0.4),
          sanadDiscountPercent: 10,
          linkedAccountUids: linkedEntry ? [linkedEntry.uid] : [],
          linkedAccountEmails: linkedEntry ? [linkedEntry.email] : [],
          linkedAccounts: linkedEntry ? [linkedEntry] : [],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setFeedback(
          linkedEntry
            ? `تم إضافة العيادة «${cleanName}» وربطها مباشرةً بحساب «${linkedEntry.fullName}» ✓`
            : `تم إضافة العيادة «${cleanName}» بنجاح — يمكنك ربط حساب مستخدم بها الآن.`
        );
      } else {
        const merchId = `ent_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const merchantType: MerchantType = newKind;
        await setDoc(doc(db, 'merchants', merchId), {
          email: linkedEntry ? linkedEntry.email : `${merchId}@sanad.local`,
          shopName: cleanName,
          phone: cleanPhone,
          ownerName: (linkedEntry?.fullName || ownerName || 'صاحب المحل').slice(0, 120),
          notes: 'تمت الإضافة والربط مباشرة من صفحة ربط الحسابات للمالك',
          merchantType,
          shopAddress: cleanAddress,
          status: 'approved',
          catalogSubmitted: false,
          submittedByUid: linkedEntry ? linkedEntry.uid : ownerUid,
          approvedBy: ownerUid,
          accountLinkManaged: true,
          linkedAccountUids: linkedEntry ? [linkedEntry.uid] : [],
          linkedAccountEmails: linkedEntry ? [linkedEntry.email] : [],
          linkedAccounts: linkedEntry ? [linkedEntry] : [],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        // Also seed restaurants & publicPartners directory if restaurant/cafe
        if (merchantType === 'restaurant' || merchantType === 'cafe') {
          await setDoc(doc(db, 'restaurants', merchId), {
            merchantId: merchId,
            name: cleanName,
            businessType: merchantType,
            imageUrl: '',
            description: `${merchantType === 'restaurant' ? 'مطعم' : 'كافيه'} شريك عبر تطبيق سند`,
            address: cleanAddress,
            deliveryTimeText: '30 - 45 دقيقة',
            prepTimeMinutes: 30,
            busyMode: false,
            active: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
        await setDoc(doc(db, 'publicPartners', merchId), {
          merchantId: merchId,
          name: cleanName,
          businessType: merchantType,
          imageUrl: '',
          address: cleanAddress,
          prepTimeMinutes: 30,
          busyMode: false,
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => {});

        setFeedback(
          linkedEntry
            ? `تم إنشاء «${cleanName}» (${ENTITY_META[newKind].label}) وربطه فوراً بحساب «${linkedEntry.fullName}» ✓`
            : `تم إنشاء «${cleanName}» (${ENTITY_META[newKind].label}) بنجاح — يمكنك ربطه بحساب مستخدم من القائمة أدناه.`
        );
      }

      setNewName('');
      setNewPhone('');
      setNewAddress('');
      setNewLinkedUser(null);
      setCreateOpen(false);
    } catch (err) {
      setErrorMsg('تعذر إنشاء الكيان وربطه حالياً. يرجى المحاولة مرة أخرى.');
      handleFirestoreError(err, OperationType.CREATE, newKind === 'doctor' ? 'clinicDoctors' : 'merchants');
    } finally {
      setCreating(false);
    }
  }

  // Unified list of entities (registered merchants + existing directory restaurants + registered doctors + medical directory)
  const unifiedItems = useMemo(() => {
    const items: Array<{
      key: string;
      kind: EntityKind;
      id: string;
      title: string;
      subtitle: string;
      phone: string;
      address: string;
      status: string;
      accounts: LinkedAccountEntry[];
      isLegacyImplicit: boolean;
      isDirectoryOnly?: boolean;
      rawMerchant?: Merchant;
      rawDoctor?: ClinicDoctor;
      rawDirectoryRestaurant?: RestaurantProfile;
      rawDirectoryDoctor?: MatrouhDirectoryDoctor;
    }> = [];

    const merchantIds = new Set<string>();
    const merchantNormNames = new Set<string>();

    merchants.forEach((m) => {
      merchantIds.add(m.id);
      const norm = normalizeArabicEntityName(m.shopName || '');
      if (norm) merchantNormNames.add(norm);

      const mType: EntityKind =
        m.merchantType === 'restaurant' ||
        m.merchantType === 'cafe' ||
        m.merchantType === 'pharmacy'
          ? m.merchantType
          : 'shop';
      const resolved = resolveMerchantAccounts(m);
      items.push({
        key: `merchant:${m.id}`,
        kind: mType,
        id: m.id,
        title: m.shopName,
        subtitle: m.ownerName ? `المسؤول: ${m.ownerName}` : ENTITY_META[mType].label,
        phone: m.phone,
        address: m.shopAddress || '',
        status: m.status,
        accounts: resolved.accounts,
        isLegacyImplicit: resolved.isLegacyImplicit,
        rawMerchant: m,
      });
    });

    // Merge existing live Firestore restaurants + Matrouh seeded directory restaurants that don't yet have a /merchants doc
    const seenRestIds = new Set<string>();
    const seenRestNames = new Set<string>();
    const mergedRestaurants: RestaurantProfile[] = [
      ...firestoreRestaurants,
      ...MATROUH_SEEDED_RESTAURANTS,
    ];

    mergedRestaurants.forEach((r) => {
      const rid = (r.merchantId || r.id || '').trim();
      const norm = normalizeArabicEntityName(r.name || '');
      if (!rid || merchantIds.has(rid) || (norm && merchantNormNames.has(norm))) return;
      if (seenRestIds.has(rid) || (norm && seenRestNames.has(norm))) return;
      seenRestIds.add(rid);
      if (norm) seenRestNames.add(norm);

      const kind: EntityKind = r.businessType === 'cafe' ? 'cafe' : 'restaurant';
      items.push({
        key: `dir_rest:${rid}`,
        kind,
        id: rid,
        title: r.name,
        subtitle: r.cuisineTag ? `${r.cuisineTag} • موجود بدليل المطاعم` : 'موجود بدليل المطاعم',
        phone: '',
        address: r.address || 'مرسى مطروح',
        status: 'approved',
        accounts: [],
        isLegacyImplicit: false,
        isDirectoryOnly: true,
        rawDirectoryRestaurant: r,
      });
    });

    const doctorIds = new Set<string>();
    const doctorNormNames = new Set<string>();

    doctors.forEach((d) => {
      doctorIds.add(d.id);
      const norm = normalizeArabicEntityName(d.doctorName || '');
      if (norm) doctorNormNames.add(norm);

      const resolved = resolveDoctorAccounts(d);
      items.push({
        key: `doctor:${d.id}`,
        kind: 'doctor',
        id: d.id,
        title: d.doctorName,
        subtitle: d.specialty || 'طبيب',
        phone: d.clinicPhone,
        address: d.address || '',
        status: d.status,
        accounts: resolved.accounts,
        isLegacyImplicit: resolved.isLegacyImplicit,
        rawDoctor: d,
      });
    });

    // Merge Matrouh medical directory entries not yet linked in /clinicDoctors
    MATROUH_CLINICS_DIRECTORY.forEach((dirDoc) => {
      const norm = normalizeArabicEntityName(dirDoc.doctorName || '');
      if (doctorIds.has(dirDoc.id) || (norm && doctorNormNames.has(norm))) return;
      items.push({
        key: `dir_doc:${dirDoc.id}`,
        kind: 'doctor',
        id: dirDoc.id,
        title: dirDoc.doctorName,
        subtitle: `${dirDoc.specialty || 'طبيب'} • دليل مطروح الطبي`,
        phone: dirDoc.clinicPhone || '',
        address: dirDoc.address || 'مرسى مطروح',
        status: 'approved',
        accounts: [],
        isLegacyImplicit: false,
        isDirectoryOnly: true,
        rawDirectoryDoctor: dirDoc,
      });
    });

    return items.sort((a, b) => {
      // Show already-linked entities first, then alphabetical
      if (a.accounts.length > 0 && b.accounts.length === 0) return -1;
      if (a.accounts.length === 0 && b.accounts.length > 0) return 1;
      return a.title.localeCompare(b.title, 'ar');
    });
  }, [merchants, firestoreRestaurants, doctors, usersByUid, usersByEmail]);

  const existingPickerMatches = useMemo(() => {
    const q = existingEntitySearch.trim().toLowerCase();
    return unifiedItems
      .filter((item) => {
        if (existingKindFilter !== 'all' && item.kind !== existingKindFilter) return false;
        if (!q) return true;
        return (
          item.title.toLowerCase().includes(q) ||
          item.subtitle.toLowerCase().includes(q) ||
          item.address.toLowerCase().includes(q)
        );
      })
      .slice(0, 120);
  }, [unifiedItems, existingKindFilter, existingEntitySearch]);

  const selectedExistingEntity = useMemo(
    () => unifiedItems.find((i) => i.key === selectedExistingKey) || null,
    [unifiedItems, selectedExistingKey]
  );

  async function handleQuickLinkExistingEntity() {
    if (!selectedExistingEntity) {
      setErrorMsg('يرجى اختيار المطعم أو الكيان الموجود من القائمة أولاً.');
      return;
    }
    if (!existingLinkUser) {
      setErrorMsg('يرجى اختيار حساب المستخدم المراد ربطه بالكيان.');
      return;
    }
    const entry: LinkedAccountEntry = {
      uid: existingLinkUser.uid,
      email: existingLinkUser.email.toLowerCase(),
      fullName: existingLinkUser.fullName || existingLinkUser.email,
      phone: existingLinkUser.phone || '',
      linkedAtIso: new Date().toISOString(),
    };
    const msg = `تم ربط حساب «${entry.fullName}» بـ «${selectedExistingEntity.title}» بنجاح ✓`;

    if (selectedExistingEntity.rawMerchant) {
      await saveMerchantLinkedAccounts(
        selectedExistingEntity.rawMerchant,
        [...selectedExistingEntity.accounts, entry],
        msg
      );
    } else if (selectedExistingEntity.rawDoctor) {
      await saveDoctorLinkedAccounts(
        selectedExistingEntity.rawDoctor,
        [...selectedExistingEntity.accounts, entry],
        msg
      );
    } else if (selectedExistingEntity.rawDirectoryRestaurant) {
      await linkDirectoryRestaurant(
        selectedExistingEntity.rawDirectoryRestaurant,
        existingLinkUser,
        msg
      );
    } else if (selectedExistingEntity.rawDirectoryDoctor) {
      await linkDirectoryDoctor(
        selectedExistingEntity.rawDirectoryDoctor,
        existingLinkUser,
        msg
      );
    }

    setSelectedExistingKey('');
    setExistingLinkUser(null);
    setExistingEntitySearch('');
    setCreateOpen(false);
  }

  const counts = useMemo(() => {
    return {
      all: unifiedItems.length,
      restaurants: unifiedItems.filter((i) => i.kind === 'restaurant' || i.kind === 'cafe').length,
      pharmacies: unifiedItems.filter((i) => i.kind === 'pharmacy').length,
      shops: unifiedItems.filter((i) => i.kind === 'shop').length,
      doctors: unifiedItems.filter((i) => i.kind === 'doctor').length,
      linkedTotal: unifiedItems.filter((i) => i.accounts.length > 0).length,
    };
  }, [unifiedItems]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return unifiedItems.filter((item) => {
      if (filterTab === 'restaurants' && item.kind !== 'restaurant' && item.kind !== 'cafe') {
        return false;
      }
      if (filterTab === 'pharmacies' && item.kind !== 'pharmacy') return false;
      if (filterTab === 'shops' && item.kind !== 'shop') return false;
      if (filterTab === 'doctors' && item.kind !== 'doctor') return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        item.phone.includes(q) ||
        item.accounts.some(
          (a) =>
            a.fullName.toLowerCase().includes(q) ||
            a.email.toLowerCase().includes(q) ||
            (a.phone || '').includes(q)
        )
      );
    });
  }, [unifiedItems, filterTab, searchQuery]);

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-[#13202C] text-white rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-300">
            <Link2 className="w-4 h-4" />
            <span>إدارة ربط الكيانات بحسابات المستخدمين (حصرية للمالك)</span>
          </div>
          <h2 className="font-display text-lg sm:text-xl font-extrabold">
            ربط المطاعم والصيدليات والتجار والمحلات والأطباء عن طريق اسم المستخدم
          </h2>
          <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
            بمجرد أن ينشئ صاحب المطعم أو الصيدلية أو المحل أو الدكتور حساباً على تطبيق سند، يمكنك ربط
            حسابه مباشرة بالكيان الخاص به، أو إضافة أكثر من حساب للإدارة، أو تغيير الحساب أو إلغاء
            أحد الحسابات فوراً.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setCreateOpen((v) => !v)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#C86D24] hover:bg-[#AE5D1D] text-white text-xs font-extrabold transition-colors shrink-0 cursor-pointer"
        >
          {createOpen ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
          <span>
            {createOpen ? 'إغلاق نموذج الربط' : 'ربط مطعم / كيان موجود أو إضافة جديد'}
          </span>
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        <div className="bg-white border border-slate-200 rounded-xl p-3">
          <div className="text-[11px] text-slate-500">إجمالي الكيانات</div>
          <div className="font-mono-nums text-lg font-extrabold text-[#13202C] mt-0.5">
            {counts.all}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3">
          <div className="text-[11px] text-slate-500">مطاعم وكافيهات</div>
          <div className="font-mono-nums text-lg font-extrabold text-orange-700 mt-0.5">
            {counts.restaurants}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3">
          <div className="text-[11px] text-slate-500">صيدليات</div>
          <div className="font-mono-nums text-lg font-extrabold text-emerald-700 mt-0.5">
            {counts.pharmacies}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3">
          <div className="text-[11px] text-slate-500">محلات وتجار</div>
          <div className="font-mono-nums text-lg font-extrabold text-sky-700 mt-0.5">
            {counts.shops}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3">
          <div className="text-[11px] text-slate-500">أطباء وعيادات</div>
          <div className="font-mono-nums text-lg font-extrabold text-indigo-700 mt-0.5">
            {counts.doctors}
          </div>
        </div>
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3">
          <div className="text-[11px] text-emerald-800 font-semibold">حسابات مسجلة للربط</div>
          <div className="font-mono-nums text-lg font-extrabold text-emerald-900 mt-0.5">
            {users.length}
          </div>
        </div>
      </div>

      {/* Feedback / Error */}
      {feedback && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-bold flex items-center justify-between gap-2">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Collapsible Link Existing Entity OR Create New Entity Panel */}
      {createOpen && (
        <div className="bg-white border-2 border-[#C86D24]/40 rounded-2xl p-5 space-y-4 shadow-sm">
          {/* Mode Switcher: Existing vs New */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-1.5 rounded-xl bg-[#F4F5F7] border border-slate-200">
            <button
              type="button"
              onClick={() => setPanelMode('existing')}
              className={`px-3 py-2.5 rounded-lg text-xs font-extrabold transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                panelMode === 'existing'
                  ? 'bg-[#13202C] text-white shadow-sm'
                  : 'text-slate-700 hover:bg-white'
              }`}
            >
              <Link2 className="w-4 h-4 text-[#C86D24]" />
              <span>اختيار مطعم / كيان موجود بالفعل ({unifiedItems.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setPanelMode('new')}
              className={`px-3 py-2.5 rounded-lg text-xs font-extrabold transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                panelMode === 'new'
                  ? 'bg-[#13202C] text-white shadow-sm'
                  : 'text-slate-700 hover:bg-white'
              }`}
            >
              <Plus className="w-4 h-4 text-amber-400" />
              <span>إضافة كيان جديد غير موجود وربطه</span>
            </button>
          </div>

          {panelMode === 'existing' ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-base font-extrabold text-[#13202C]">
                  اختر المطعم أو الكيان الموجود واربطه بحساب المستخدم مباشرة
                </h3>
                <span className="text-[11px] text-slate-500">
                  يشمل جميع المطاعم والكافيهات والأطباء الموجودين بالفعل في التطبيق
                </span>
              </div>

              {/* Kind Filter Pills */}
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setExistingKindFilter('all');
                    setSelectedExistingKey('');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                    existingKindFilter === 'all'
                      ? 'bg-[#13202C] text-white border-[#13202C]'
                      : 'bg-[#F8F9FA] text-slate-700 border-slate-200 hover:border-[#C86D24]'
                  }`}
                >
                  <span>الكل ({unifiedItems.length})</span>
                </button>
                {(Object.keys(ENTITY_META) as EntityKind[]).map((k) => {
                  const cnt = unifiedItems.filter((i) => i.kind === k).length;
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => {
                        setExistingKindFilter(k);
                        setSelectedExistingKey('');
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                        existingKindFilter === k
                          ? 'bg-[#13202C] text-white border-[#13202C]'
                          : 'bg-[#F8F9FA] text-slate-700 border-slate-200 hover:border-[#C86D24]'
                      }`}
                    >
                      {ENTITY_META[k].icon}
                      <span>
                        {ENTITY_META[k].label} ({cnt})
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Searchable Existing Entity Selector */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-700">
                  1) ابحث واختر المطعم أو الكيان الموجود:
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={existingEntitySearch}
                    onChange={(e) => setExistingEntitySearch(e.target.value)}
                    placeholder="ابحث باسم المطعم الموجود... مثال: كمنه، عيش وملح، بـ لبن، كفتة وطرب..."
                    className="w-full pr-9 pl-3 py-2.5 text-xs bg-[#F8F9FA] border border-slate-200 rounded-xl focus:outline-none focus:border-[#C86D24]"
                  />
                </div>

                <div className="max-h-56 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 p-2 rounded-xl bg-[#F8F9FA] border border-slate-200">
                  {existingPickerMatches.length === 0 ? (
                    <div className="col-span-full py-4 text-center text-xs text-slate-500">
                      لا يوجد كيان مطابق لهذا الاسم — يمكنك التبديل إلى «إضافة كيان جديد غير موجود».
                    </div>
                  ) : (
                    existingPickerMatches.map((ent) => {
                      const isPicked = selectedExistingKey === ent.key;
                      return (
                        <button
                          key={ent.key}
                          type="button"
                          onClick={() => {
                            setSelectedExistingKey(ent.key);
                            setExistingLinkUser(null);
                          }}
                          className={`text-right px-3 py-2 rounded-xl border text-xs transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                            isPicked
                              ? 'bg-[#13202C] text-white border-[#13202C]'
                              : 'bg-white text-[#13202C] border-slate-200 hover:border-[#C86D24]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="font-extrabold truncate">{ent.title}</div>
                            <div
                              className={`text-[10px] truncate mt-0.5 ${
                                isPicked ? 'text-slate-300' : 'text-slate-500'
                              }`}
                            >
                              {ENTITY_META[ent.kind].label}
                              {ent.isDirectoryOnly
                                ? ' · موجود بالتطبيق'
                                : ent.accounts.length > 0
                                  ? ` · مربوط بـ ${ent.accounts.length} حساب`
                                  : ' · غير مربوط بعد'}
                            </div>
                          </div>
                          {isPicked && (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* User Account Picker for Selected Existing Entity */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-700">
                  2) اختر حساب المستخدم لربطه بـ{' '}
                  <span className="text-[#C86D24]">
                    {selectedExistingEntity ? `«${selectedExistingEntity.title}»` : 'الكيان المختار'}
                  </span>
                  :
                </label>
                {existingLinkUser ? (
                  <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs">
                    <div>
                      <div className="font-bold text-emerald-900">
                        تم اختيار الحساب: {existingLinkUser.fullName}
                      </div>
                      <div dir="ltr" className="text-[11px] text-emerald-700">
                        {existingLinkUser.phone ? `${existingLinkUser.phone} · ` : ''}
                        {existingLinkUser.email}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setExistingLinkUser(null)}
                      className="px-2.5 py-1 rounded-lg bg-white border border-emerald-300 text-emerald-800 text-[11px] font-bold cursor-pointer"
                    >
                      تغيير
                    </button>
                  </div>
                ) : (
                  <UserSearchPicker
                    users={users}
                    excludeUids={selectedExistingEntity?.accounts.map((a) => a.uid) || []}
                    buttonLabel="اختيار هذا الحساب للربط"
                    onSelect={(u) => setExistingLinkUser(u)}
                  />
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={!selectedExistingEntity || !existingLinkUser || Boolean(busyKey)}
                  onClick={() => void handleQuickLinkExistingEntity()}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#13202C] hover:bg-[#C86D24] text-white text-xs font-bold disabled:opacity-40 cursor-pointer transition-colors"
                >
                  <Link2 className="w-4 h-4" />
                  <span>{busyKey ? 'جاري الربط...' : 'تأكيد ربط الحساب بالكيان المختار'}</span>
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleCreateAndLinkEntity} className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-base font-extrabold text-[#13202C]">
                  إضافة كيان جديد وربطه بحساب مستخدم على الفور
                </h3>
                <span className="text-[11px] text-slate-500">مثال: مطعم جديد / صيدلية / دكتور</span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(Object.keys(ENTITY_META) as EntityKind[]).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setNewKind(k)}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                      newKind === k
                        ? 'bg-[#13202C] text-white border-[#13202C]'
                        : 'bg-[#F8F9FA] text-slate-700 border-slate-200 hover:border-[#C86D24]'
                    }`}
                  >
                    {ENTITY_META[k].icon}
                    <span>{ENTITY_META[k].label}</span>
                  </button>
                ))}
              </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {newKind === 'doctor' ? 'اسم الطبيب *' : `اسم ${ENTITY_META[newKind].label} *`}
              </label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={
                  newKind === 'restaurant'
                    ? 'مثال: مطعم كمنه'
                    : newKind === 'pharmacy'
                      ? 'مثال: صيدلية الشفاء'
                      : newKind === 'doctor'
                        ? 'مثال: د. أحمد محمود'
                        : 'اسم المحل أو المتجر'
                }
                className="w-full text-xs px-3 py-2.5 bg-[#F8F9FA] border border-slate-200 rounded-lg focus:outline-none focus:border-[#C86D24]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">رقم الهاتف *</label>
              <input
                type="tel"
                required
                dir="ltr"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                placeholder="010xxxxxxxx"
                className="w-full text-xs text-right px-3 py-2.5 bg-[#F8F9FA] border border-slate-200 rounded-lg focus:outline-none focus:border-[#C86D24]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">العنوان / المنطقة</label>
              <input
                type="text"
                value={newAddress}
                onChange={(e) => setNewAddress(e.target.value)}
                placeholder="مثال: شارع الإسكندرية - مرسى مطروح"
                className="w-full text-xs px-3 py-2.5 bg-[#F8F9FA] border border-slate-200 rounded-lg focus:outline-none focus:border-[#C86D24]"
              />
            </div>
          </div>

          {newKind === 'doctor' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">التخصص الطبي *</label>
                <select
                  value={newSpecialty}
                  onChange={(e) => setNewSpecialty(e.target.value)}
                  className="w-full text-xs px-3 py-2.5 bg-[#F8F9FA] border border-slate-200 rounded-lg focus:outline-none focus:border-[#C86D24]"
                >
                  {CLINIC_SPECIALTIES.map((sp) => (
                    <option key={sp} value={sp}>
                      {sp}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">مواعيد العيادة</label>
                <input
                  type="text"
                  value={newBookingHours}
                  onChange={(e) => setNewBookingHours(e.target.value)}
                  className="w-full text-xs px-3 py-2.5 bg-[#F8F9FA] border border-slate-200 rounded-lg focus:outline-none focus:border-[#C86D24]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">سعر الكشف (ج.م)</label>
                <input
                  type="number"
                  min={0}
                  max={50000}
                  value={newCheckupFee}
                  onChange={(e) => setNewCheckupFee(e.target.value)}
                  className="w-full font-mono-nums text-xs px-3 py-2.5 bg-[#F8F9FA] border border-slate-200 rounded-lg focus:outline-none focus:border-[#C86D24]"
                />
              </div>
            </div>
          )}

          <div className="space-y-2">
            <label className="block text-xs font-bold text-slate-700">
              ربط حساب المستخدم الآن (اختياري — ابحث باسم المستخدم):
            </label>
            {newLinkedUser ? (
              <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs">
                <div>
                  <div className="font-bold text-emerald-900">
                    تم اختيار الحساب: {newLinkedUser.fullName}
                  </div>
                  <div dir="ltr" className="text-[11px] text-emerald-700">
                    {newLinkedUser.phone ? `${newLinkedUser.phone} · ` : ''}
                    {newLinkedUser.email}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setNewLinkedUser(null)}
                  className="px-2.5 py-1 rounded-lg bg-white border border-emerald-300 text-emerald-800 text-[11px] font-bold cursor-pointer"
                >
                  تغيير
                </button>
              </div>
            ) : (
              <UserSearchPicker
                users={users}
                buttonLabel="اختيار هذا الحساب للربط"
                onSelect={(u) => setNewLinkedUser(u)}
              />
            )}
          </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#13202C] hover:bg-[#C86D24] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{creating ? 'جاري الحفظ...' : 'حفظ الكيان وتفعيل الربط'}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Filter Bar & Search */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: `الكل (${counts.all})` },
              { id: 'restaurants', label: `المطاعم والكافيهات (${counts.restaurants})` },
              { id: 'pharmacies', label: `الصيدليات (${counts.pharmacies})` },
              { id: 'shops', label: `التجار والمحلات (${counts.shops})` },
              { id: 'doctors', label: `الأطباء والعيادات (${counts.doctors})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterTab(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                filterTab === tab.id
                  ? 'bg-[#13202C] text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full lg:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="بحث باسم المطعم أو الصيدلية أو الطبيب أو اسم المستخدم..."
            className="w-full pr-9 pl-3 py-2 text-xs bg-[#F8F9FA] border border-slate-200 rounded-lg focus:outline-none focus:border-[#C86D24]"
          />
        </div>
      </div>

      {/* Entities Grid */}
      {loading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-xs text-slate-500">
          جاري تحميل قائمة الكيانات والمستخدمين...
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2">
          <Users className="w-10 h-10 text-slate-300 mx-auto" />
          <div className="font-display text-sm font-bold text-[#13202C]">
            لا توجد كيانات مطابقة للبحث حالياً
          </div>
          <p className="text-xs text-slate-500">
            يمكنك الضغط على «إضافة مطعم / صيدلية / محل / دكتور وربطه» بالأعلى لإضافة كيان جديد وربطه
            فوراً.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {filteredItems.map((item) => {
            const meta = ENTITY_META[item.kind];
            const isBusy = busyKey === item.key;
            const isAddingHere = addingForKey === item.key;
            const linkedUids = item.accounts.map((a) => a.uid);

            return (
              <div
                key={item.key}
                className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col justify-between gap-3.5"
              >
                {/* Entity Info Header */}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${meta.badgeClass}`}
                        >
                          {meta.icon}
                          <span>{meta.label}</span>
                        </span>
                        <h3 className="font-display text-sm font-extrabold text-[#13202C] truncate">
                          {item.title}
                        </h3>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                            item.isDirectoryOnly
                              ? 'bg-sky-50 text-sky-800 border border-sky-200'
                              : item.status === 'approved'
                                ? 'bg-emerald-50 text-emerald-700'
                                : item.status === 'rejected'
                                  ? 'bg-rose-50 text-rose-700'
                                  : 'bg-amber-50 text-amber-800'
                          }`}
                        >
                          {item.isDirectoryOnly
                            ? 'موجود بالتطبيق'
                            : item.status === 'approved'
                              ? 'معتمد'
                              : item.status === 'rejected'
                                ? 'مرفوض'
                                : 'قيد المراجعة'}
                        </span>
                      </div>
                      <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span>{item.subtitle}</span>
                        {item.phone && (
                          <a
                            href={`tel:${item.phone}`}
                            dir="ltr"
                            className="inline-flex items-center gap-1 font-mono-nums font-bold text-[#13202C] hover:text-[#C86D24]"
                          >
                            <Phone className="w-3 h-3 text-[#C86D24]" />
                            {item.phone}
                          </a>
                        )}
                      </div>
                      {item.address && (
                        <div className="text-[11px] text-slate-500 flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                          <span className="truncate">{item.address}</span>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setReplacingTarget(null);
                        setAddingForKey(isAddingHere ? null : item.key);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#13202C] hover:bg-[#C86D24] text-white text-[11px] font-bold transition-colors shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>{item.accounts.length > 0 ? 'إضافة حساب آخر' : 'ربط حساب مستخدم'}</span>
                    </button>
                  </div>
                </div>

                {/* Linked Accounts Section */}
                <div className="space-y-2 pt-2.5 border-t border-slate-100">
                  <div className="flex items-center justify-between text-[11px] font-bold text-slate-600">
                    <span className="inline-flex items-center gap-1">
                      <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                      <span>الحسابات المربوطة بهذا الكيان ({item.accounts.length})</span>
                    </span>
                    {item.isLegacyImplicit && (
                      <span className="text-[10px] text-slate-400 font-normal">
                        مربوط تلقائياً بحساب التسجيل
                      </span>
                    )}
                  </div>

                  {item.accounts.length === 0 ? (
                    <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 text-[11px] text-amber-900">
                      لا يوجد حساب مستخدم مربوط حالياً — اضغط «ربط حساب مستخدم» لاختيار صاحبه باسم
                      المستخدم.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {item.accounts.map((acc) => {
                        const isReplacingThis =
                          replacingTarget?.entityKey === item.key &&
                          replacingTarget?.oldUid === acc.uid;
                        return (
                          <div
                            key={acc.uid}
                            className="rounded-xl border border-slate-200 bg-[#FAFAF8] p-2.5 space-y-2"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-xs font-extrabold text-[#13202C] truncate">
                                  {acc.fullName || 'مستخدم مسجل'}
                                </div>
                                <div
                                  dir="ltr"
                                  className="text-[11px] text-slate-500 font-mono-nums truncate"
                                >
                                  {acc.phone ? `${acc.phone} · ` : ''}
                                  {acc.email}
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => {
                                    setAddingForKey(null);
                                    setReplacingTarget(
                                      isReplacingThis
                                        ? null
                                        : { entityKey: item.key, oldUid: acc.uid }
                                    );
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-amber-50 text-[#13202C] border border-slate-200 hover:border-[#C86D24] text-[11px] font-bold cursor-pointer disabled:opacity-50"
                                >
                                  <RefreshCw className="w-3 h-3 text-[#C86D24]" />
                                  <span>تغيير الحساب</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => {
                                    const remaining = item.accounts.filter(
                                      (x) => x.uid !== acc.uid
                                    );
                                    const msg = `تم إلغاء ربط حساب «${acc.fullName}» من «${item.title}» بنجاح.`;
                                    if (item.rawMerchant) {
                                      void saveMerchantLinkedAccounts(
                                        item.rawMerchant,
                                        remaining,
                                        msg
                                      );
                                    } else if (item.rawDoctor) {
                                      void saveDoctorLinkedAccounts(
                                        item.rawDoctor,
                                        remaining,
                                        msg
                                      );
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>إلغاء الحساب</span>
                                </button>
                              </div>
                            </div>

                            {isReplacingThis && (
                              <UserSearchPicker
                                users={users}
                                excludeUids={linkedUids}
                                busy={isBusy}
                                buttonLabel="تأكيد التبديل لهذا الحساب"
                                placeholder="ابحث باسم المستخدم الجديد للاستبدال..."
                                onCancel={() => setReplacingTarget(null)}
                                onSelect={(newUser) => {
                                  const replacement: LinkedAccountEntry = {
                                    uid: newUser.uid,
                                    email: newUser.email.toLowerCase(),
                                    fullName: newUser.fullName || newUser.email,
                                    phone: newUser.phone || '',
                                    linkedAtIso: new Date().toISOString(),
                                  };
                                  const updated = item.accounts.map((x) =>
                                    x.uid === acc.uid ? replacement : x
                                  );
                                  const msg = `تم تغيير الحساب المربوط بـ «${item.title}» إلى «${replacement.fullName}» بنجاح ✓`;
                                  if (item.rawMerchant) {
                                    void saveMerchantLinkedAccounts(
                                      item.rawMerchant,
                                      updated,
                                      msg
                                    );
                                  } else if (item.rawDoctor) {
                                    void saveDoctorLinkedAccounts(item.rawDoctor, updated, msg);
                                  }
                                }}
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {isAddingHere && (
                    <UserSearchPicker
                      users={users}
                      excludeUids={linkedUids}
                      busy={isBusy}
                      buttonLabel="ربط هذا الحساب بالكيان"
                      onCancel={() => setAddingForKey(null)}
                      onSelect={(newUser) => {
                        const entry: LinkedAccountEntry = {
                          uid: newUser.uid,
                          email: newUser.email.toLowerCase(),
                          fullName: newUser.fullName || newUser.email,
                          phone: newUser.phone || '',
                          linkedAtIso: new Date().toISOString(),
                        };
                        const updated = [...item.accounts, entry];
                        const msg = `تم ربط حساب «${entry.fullName}» بـ «${item.title}» بنجاح ✓`;
                        if (item.rawMerchant) {
                          void saveMerchantLinkedAccounts(item.rawMerchant, updated, msg);
                        } else if (item.rawDoctor) {
                          void saveDoctorLinkedAccounts(item.rawDoctor, updated, msg);
                        } else if (item.rawDirectoryRestaurant) {
                          void linkDirectoryRestaurant(item.rawDirectoryRestaurant, newUser, msg);
                        } else if (item.rawDirectoryDoctor) {
                          void linkDirectoryDoctor(item.rawDirectoryDoctor, newUser, msg);
                        }
                      }}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
