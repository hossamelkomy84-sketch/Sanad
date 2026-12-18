import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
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
  Droplets,
  Edit3,
  Link2,
  Mail,
  MapPin,
  MessageCircle,
  PauseCircle,
  Phone,
  PlayCircle,
  Search,
  ShieldCheck,
  Trash2,
  Truck,
  UserCheck,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  WATER_TANKER_CAPACITIES,
  WATER_TANKER_CAPACITY_META,
  WATER_TANKER_SOURCE_LABELS,
  WaterTankerCapacity,
  WaterTankerDriver,
  WaterTankerSourceType,
} from '../types';

function normalizeWhatsAppPhone(phone: string): string {
  const digits = phone.replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) return digits.slice(2);
  if (digits.startsWith('20')) return digits;
  if (digits.startsWith('0')) return `2${digits}`;
  return digits;
}

interface RegisteredUserRow {
  uid: string;
  fullName: string;
  email: string;
  phone: string;
  address: string;
}

interface OwnerWaterTankerLinkerPanelProps {
  ownerUid: string;
  ownerName: string;
}

export function OwnerWaterTankerLinkerPanel({
  ownerName,
}: OwnerWaterTankerLinkerPanelProps) {
  const [users, setUsers] = useState<RegisteredUserRow[]>([]);
  const [drivers, setDrivers] = useState<WaterTankerDriver[]>([]);
  const [loading, setLoading] = useState(true);

  // Search & user picker state
  const [userQuery, setUserQuery] = useState('');
  const [showUserDropdown, setShowUserDropdown] = useState(false);
  const [selectedUser, setSelectedUser] = useState<RegisteredUserRow | null>(null);
  const [editingDriverId, setEditingDriverId] = useState<string | null>(null);

  // Form fields
  const [driverName, setDriverName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [truckPlate, setTruckPlate] = useState('');
  const [capacities, setCapacities] = useState<WaterTankerCapacity[]>([10]);
  const [waterSource, setWaterSource] = useState<WaterTankerSourceType>('desalination');
  const [hoseLengthMeters, setHoseLengthMeters] = useState(30);
  const [hasPump, setHasPump] = useState(true);
  const [notes, setNotes] = useState('');

  // List filters
  const [listSearch, setListSearch] = useState('');
  const [capacityFilter, setCapacityFilter] = useState<WaterTankerCapacity | 'all'>('all');

  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  useEffect(() => {
    const unsubUsers = onSnapshot(
      query(collection(db, 'users'), limit(500)),
      (snap) => {
        const list: RegisteredUserRow[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            uid: d.id,
            fullName: String(data.fullName || data.displayName || '').trim(),
            email: String(data.email || '').trim().toLowerCase(),
            phone: String(data.phone || '').trim(),
            address: String(data.address || '').trim(),
          };
        });
        list.sort((a, b) =>
          (a.fullName || a.email).localeCompare(b.fullName || b.email, 'ar')
        );
        setUsers(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'users')
    );

    const unsubDrivers = onSnapshot(
      query(collection(db, 'waterTankerDrivers'), limit(300)),
      (snap) => {
        const list: WaterTankerDriver[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<WaterTankerDriver, 'id'>),
        }));
        list.sort((a, b) => {
          if (a.status === 'pending' && b.status !== 'pending') return -1;
          if (b.status === 'pending' && a.status !== 'pending') return 1;
          if (a.active !== b.active) return a.active ? -1 : 1;
          return (a.driverName || '').localeCompare(b.driverName || '', 'ar');
        });
        setDrivers(list);
        setLoading(false);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'waterTankerDrivers');
        setLoading(false);
      }
    );

    return () => {
      unsubUsers();
      unsubDrivers();
    };
  }, []);

  const driversByUid = useMemo(() => {
    const map = new Map<string, WaterTankerDriver>();
    drivers.forEach((d) => {
      map.set(d.id, d);
      if (d.ownerUid) map.set(d.ownerUid, d);
    });
    return map;
  }, [drivers]);

  const userByUid = useMemo(() => {
    const map = new Map<string, RegisteredUserRow>();
    users.forEach((u) => map.set(u.uid, u));
    return map;
  }, [users]);

  const matchedUsers = useMemo(() => {
    const q = userQuery.trim().toLowerCase();
    if (!q) return users.slice(0, 12);
    return users
      .filter(
        (u) =>
          u.email.includes(q) ||
          u.fullName.toLowerCase().includes(q) ||
          u.phone.includes(q)
      )
      .slice(0, 15);
  }, [users, userQuery]);

  const filteredDrivers = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    return drivers.filter((drv) => {
      if (capacityFilter !== 'all' && !drv.capacities?.includes(capacityFilter)) {
        return false;
      }
      if (!q) return true;
      const linkedEmail = (drv.email || userByUid.get(drv.ownerUid)?.email || '').toLowerCase();
      const addr = (drv.address || drv.coverageArea || '').toLowerCase();
      return (
        (drv.driverName || '').toLowerCase().includes(q) ||
        (drv.phone || '').toLowerCase().includes(q) ||
        linkedEmail.includes(q) ||
        addr.includes(q) ||
        (drv.truckPlate || '').toLowerCase().includes(q)
      );
    });
  }, [drivers, capacityFilter, listSearch, userByUid]);

  const toggleCapacity = (cap: WaterTankerCapacity) => {
    setCapacities((prev) => {
      if (prev.includes(cap)) {
        if (prev.length === 1) return prev;
        return prev.filter((c) => c !== cap);
      }
      return [...prev, cap].sort((a, b) => a - b);
    });
  };

  const resetForm = () => {
    setSelectedUser(null);
    setEditingDriverId(null);
    setUserQuery('');
    setShowUserDropdown(false);
    setDriverName('');
    setEmail('');
    setPhone('');
    setAddress('');
    setTruckPlate('');
    setCapacities([10]);
    setWaterSource('desalination');
    setHoseLengthMeters(30);
    setHasPump(true);
    setNotes('');
  };

  const handleSelectUser = (user: RegisteredUserRow) => {
    setSelectedUser(user);
    setUserQuery(user.email || user.fullName);
    setShowUserDropdown(false);
    setFeedback(null);

    const existing = driversByUid.get(user.uid);
    if (existing) {
      setEditingDriverId(existing.id);
      setDriverName(existing.driverName || user.fullName);
      setEmail(existing.email || user.email);
      setPhone(existing.phone || user.phone);
      setAddress(existing.address || existing.coverageArea || user.address);
      setTruckPlate(existing.truckPlate || '');
      setCapacities(existing.capacities?.length ? existing.capacities : [10]);
      setWaterSource(existing.waterSource || 'desalination');
      setHoseLengthMeters(existing.hoseLengthMeters ?? 30);
      setHasPump(existing.hasPump ?? true);
      setNotes(existing.notes || '');
    } else {
      setEditingDriverId(null);
      setDriverName(user.fullName || '');
      setEmail(user.email || '');
      setPhone(user.phone || '');
      setAddress(user.address || 'مرسى مطروح');
      setTruckPlate('');
      setCapacities([10]);
      setWaterSource('desalination');
      setHoseLengthMeters(30);
      setHasPump(true);
      setNotes('');
    }
  };

  const handleEditExistingDriver = (drv: WaterTankerDriver) => {
    const linkedUser = userByUid.get(drv.ownerUid) || {
      uid: drv.ownerUid,
      fullName: drv.driverName,
      email: drv.email || '',
      phone: drv.phone,
      address: drv.address || drv.coverageArea || '',
    };
    setSelectedUser(linkedUser);
    setEditingDriverId(drv.id);
    setUserQuery(linkedUser.email || drv.driverName);
    setShowUserDropdown(false);
    setDriverName(drv.driverName);
    setEmail(drv.email || linkedUser.email || '');
    setPhone(drv.phone);
    setAddress(drv.address || drv.coverageArea || '');
    setTruckPlate(drv.truckPlate || '');
    setCapacities(drv.capacities?.length ? drv.capacities : [10]);
    setWaterSource(drv.waterSource || 'desalination');
    setHoseLengthMeters(drv.hoseLengthMeters ?? 30);
    setHasPump(drv.hasPump ?? true);
    setNotes(drv.notes || '');
    setFeedback(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    let resolvedUser = selectedUser;
    if (!resolvedUser && email.trim()) {
      const cleanEmailLower = email.trim().toLowerCase();
      resolvedUser = users.find((u) => u.email === cleanEmailLower) || null;
    }

    if (!resolvedUser) {
      setFeedback({
        type: 'error',
        text: 'يرجى اختيار حساب مستخدم مسجل من قائمة البحث (أو إدخال بريد إلكتروني لحساب مسجل بالتطبيق) ليتم فتح صفحة عربية المياه له تلقائياً.',
      });
      return;
    }

    const cleanName = (driverName.trim() || resolvedUser.fullName || 'سائق عربية مياه').slice(0, 120);
    const cleanEmail = (email.trim() || resolvedUser.email).toLowerCase().slice(0, 160);
    const cleanPhone = phone.trim().slice(0, 25);
    const cleanAddress = (address.trim() || 'مرسى مطروح').slice(0, 240);
    const cleanCoverage = cleanAddress.slice(0, 200);
    const sortedCaps = [...capacities].sort((a, b) => a - b);
    const cleanPlate = (
      truckPlate.trim() || `عربية مياه ${sortedCaps.join('/')} طن`
    ).slice(0, 40);
    const cleanNotes = notes.trim().slice(0, 400);
    const cleanHose = Math.max(0, Math.min(200, Math.round(Number(hoseLengthMeters) || 0)));

    if (cleanName.length < 2) {
      setFeedback({ type: 'error', text: 'يرجى كتابة اسم السائق / صاحب العربية (حرفين على الأقل).' });
      return;
    }
    if (cleanPhone.length < 8) {
      setFeedback({ type: 'error', text: 'يرجى إدخال رقم تليفون صحيح (8 أرقام على الأقل).' });
      return;
    }
    if (sortedCaps.length === 0) {
      setFeedback({ type: 'error', text: 'يرجى اختيار سعة العربية (5 / 10 / 20 / 25 طن).' });
      return;
    }

    setSaving(true);
    try {
      const targetDocId = editingDriverId || resolvedUser.uid;
      const docRef = doc(db, 'waterTankerDrivers', targetDocId);
      const existingSnap = await getDoc(docRef);

      if (existingSnap.exists()) {
        await updateDoc(docRef, {
          driverName: cleanName,
          email: cleanEmail,
          phone: cleanPhone,
          address: cleanAddress,
          coverageArea: cleanCoverage,
          truckPlate: cleanPlate,
          capacities: sortedCaps,
          waterSource,
          hoseLengthMeters: cleanHose,
          hasPump,
          notes: cleanNotes,
          status: 'approved',
          active: true,
          available: true,
          rejectionReason: '',
          approvedByName: (ownerName || 'المالك').slice(0, 120),
          updatedAt: serverTimestamp(),
        });
        setFeedback({
          type: 'success',
          text: `تم تحديث بيانات عربية المياه (${sortedCaps.map((c) => `${c} طن`).join(' / ')}) للحساب ${cleanEmail} وتفعيل صفحته بنجاح.`,
        });
      } else {
        await setDoc(docRef, {
          ownerUid: resolvedUser.uid,
          driverName: cleanName,
          email: cleanEmail,
          phone: cleanPhone,
          address: cleanAddress,
          coverageArea: cleanCoverage,
          truckPlate: cleanPlate,
          capacities: sortedCaps,
          waterSource,
          hoseLengthMeters: cleanHose,
          hasPump,
          available: true,
          status: 'approved',
          active: true,
          rejectionReason: '',
          approvedByName: (ownerName || 'المالك').slice(0, 120),
          notes: cleanNotes,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setFeedback({
          type: 'success',
          text: `تم ربط الحساب (${cleanEmail}) بعربية مياه (${sortedCaps.map((c) => `${c} طن`).join(' / ')}) بنجاح! ستُفتح له صفحة «بوابة عربية المياه» فوراً لاستلام الطلبات وتفعيل اللوكيشن بعد ملء المياه من الغراب.`,
        });
      }

      resetForm();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'waterTankerDrivers');
      setFeedback({
        type: 'error',
        text: 'تعذر حفظ الربط حالياً. تأكد من صحة البيانات والاتصال بالإنترنت وحاول مجدداً.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (drv: WaterTankerDriver) => {
    setBusyId(drv.id);
    setFeedback(null);
    try {
      const nextActive = !drv.active;
      await updateDoc(doc(db, 'waterTankerDrivers', drv.id), {
        status: 'approved',
        active: nextActive,
        available: nextActive ? true : false,
        approvedByName: (ownerName || 'المالك').slice(0, 120),
        updatedAt: serverTimestamp(),
      });
      setFeedback({
        type: 'success',
        text: nextActive
          ? `تم تفعيل عربية المياه الخاصة بـ ${drv.driverName} وفتح صفحته لاستقبال الطلبات.`
          : `تم إيقاف عربية المياه الخاصة بـ ${drv.driverName} مؤقتاً.`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `waterTankerDrivers/${drv.id}`);
      setFeedback({ type: 'error', text: 'تعذر تحديث حالة العربية الآن.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteDriver = async (drv: WaterTankerDriver) => {
    setBusyId(drv.id);
    setFeedback(null);
    try {
      await deleteDoc(doc(db, 'waterTankerDrivers', drv.id));
      if (editingDriverId === drv.id) resetForm();
      setFeedback({
        type: 'success',
        text: `تم إلغاء ربط وحذف عربية المياه الخاصة بـ ${drv.driverName}.`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `waterTankerDrivers/${drv.id}`);
      setFeedback({ type: 'error', text: 'تعذر حذف السجل حالياً.' });
    } finally {
      setBusyId(null);
    }
  };

  const approvedActiveCount = drivers.filter((d) => d.status === 'approved' && d.active).length;

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-2xl bg-[#13202C] text-white p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 text-xs font-bold text-sky-300">
            <Droplets className="w-4 h-4" />
            <span>إدارة وربط أسطول عربيات المياه — سند</span>
          </div>
          <h2 className="font-display text-xl sm:text-2xl font-extrabold">
            ربط المستخدمين بعربيات المياه (5 / 10 / 20 / 25 طن)
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 max-w-2xl leading-relaxed">
            ابحث عن أي مستخدم مسجل بالإيميل أو الاسم واربطه بسعة العربية ورقم التليفون والعنوان. فور
            الحفظ تُفتح له تلقائياً «بوابة عربية المياه» لاستقبال الطلبات، ولا يتفعّل اللوكيشن للعميل
            إلا بعد ملء المياه من الغراب والضغط على بدء التحرك للعميل.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2.5 shrink-0">
          <div className="rounded-xl bg-white/10 border border-white/10 px-4 py-3 text-center">
            <div className="text-xs text-slate-300">إجمالي العربيات</div>
            <div className="text-xl font-extrabold font-mono-nums mt-0.5">{drivers.length}</div>
          </div>
          <div className="rounded-xl bg-sky-500/20 border border-sky-400/30 px-4 py-3 text-center">
            <div className="text-xs text-sky-200">مفعّلة ونشطة</div>
            <div className="text-xl font-extrabold font-mono-nums text-sky-300 mt-0.5">
              {approvedActiveCount}
            </div>
          </div>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-xs sm:text-sm font-bold flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 rounded-lg hover:bg-black/5 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Link / Add Water Tanker Form */}
      <form
        onSubmit={handleSaveLink}
        className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-sky-50 border border-sky-200 text-[#0369A1] flex items-center justify-center">
              <Link2 className="w-4.5 h-4.5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-[#13202C]">
                {editingDriverId ? 'تعديل بيانات عربية المياه المرتبطة' : 'إضافة وربط مستخدم بعربية مياه'}
              </h3>
              <p className="text-xs text-slate-500">
                اختر حساب المستخدم المسجل، حدد سعة العربية (5 / 10 / 20 / 25 طن)، وأكد الإيميل ورقم
                التليفون والعنوان.
              </p>
            </div>
          </div>
          {(selectedUser || editingDriverId) && (
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>تفريغ النموذج</span>
            </button>
          )}
        </div>

        {/* Step 1: User Autocomplete Search */}
        <div className="space-y-1.5 relative">
          <label className="block text-xs font-extrabold text-[#13202C]">
            1. ابحث عن حساب المستخدم المسجل (بالبريد الإلكتروني أو الاسم أو رقم التليفون) *
          </label>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={userQuery}
              onFocus={() => setShowUserDropdown(true)}
              onChange={(e) => {
                setUserQuery(e.target.value);
                setShowUserDropdown(true);
                if (selectedUser && e.target.value.trim() !== selectedUser.email) {
                  setSelectedUser(null);
                  setEditingDriverId(null);
                }
              }}
              placeholder="اكتب أول حرفين من الإيميل أو الاسم لاختيار الحساب..."
              className="w-full pr-10 pl-4 py-2.5 rounded-xl border border-slate-300 text-sm text-[#13202C] focus:outline-none focus:border-[#0369A1]"
            />
          </div>

          {selectedUser && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-sky-50 border border-sky-200 px-3.5 py-2 text-xs text-sky-950">
              <div className="flex flex-wrap items-center gap-2">
                <UserCheck className="w-4 h-4 text-[#0369A1] shrink-0" />
                <span className="font-extrabold">{selectedUser.fullName || 'مستخدم مسجل'}</span>
                <span className="font-mono-nums text-sky-800">{selectedUser.email}</span>
                {driversByUid.has(selectedUser.uid) && (
                  <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 font-bold text-[11px]">
                    مربوط مسبقاً — سيتم التحديث
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={resetForm}
                className="text-sky-700 hover:text-sky-950 font-bold cursor-pointer"
              >
                تغيير الحساب
              </button>
            </div>
          )}

          {showUserDropdown && !selectedUser && (
            <div className="z-20 mt-1 max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg divide-y divide-slate-100">
              {matchedUsers.length === 0 ? (
                <div className="p-3 text-xs text-slate-500 text-center">
                  لا توجد حسابات مطابقة للبحث — تأكد أن السائق سجّل حساباً في التطبيق أولاً.
                </div>
              ) : (
                matchedUsers.map((u) => {
                  const alreadyLinked = driversByUid.has(u.uid);
                  return (
                    <button
                      key={u.uid}
                      type="button"
                      onClick={() => handleSelectUser(u)}
                      className="w-full text-right px-3.5 py-2.5 hover:bg-sky-50 transition-colors flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-[#13202C] truncate">
                          {u.fullName || 'مستخدم بدون اسم'}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono-nums truncate">
                          {u.email}
                          {u.phone ? ` · ${u.phone}` : ''}
                        </div>
                      </div>
                      {alreadyLinked ? (
                        <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold shrink-0">
                          عربية مرتبطة
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-md bg-sky-50 text-[#0369A1] text-[10px] font-bold shrink-0">
                          اختيار
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Step 2: Capacities (5 / 10 / 20 / 25 Ton) */}
        <div className="space-y-2">
          <label className="block text-xs font-extrabold text-[#13202C]">
            2. اختر سعة عربية المياه (يمكن اختيار سعة واحدة أو أكثر) *
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {WATER_TANKER_CAPACITIES.map((cap) => {
              const active = capacities.includes(cap);
              const meta = WATER_TANKER_CAPACITY_META[cap];
              return (
                <button
                  key={cap}
                  type="button"
                  onClick={() => toggleCapacity(cap)}
                  className={`rounded-xl border-2 p-3 text-right transition-all cursor-pointer ${
                    active
                      ? 'border-[#0369A1] bg-sky-50 text-[#0369A1] shadow-xs'
                      : 'border-slate-200 bg-white text-[#13202C] hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-base font-extrabold font-mono-nums">{cap} طن</span>
                    {active && <CheckCircle2 className="w-4 h-4 text-[#0369A1] shrink-0" />}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono-nums mt-0.5">
                    {meta.litersLabel}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Step 3: Driver Details (Name, Email, Phone, Address) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-extrabold text-[#13202C]">
              اسم صاحب العربية / السائق *
            </label>
            <input
              type="text"
              required
              value={driverName}
              onChange={(e) => setDriverName(e.target.value)}
              placeholder="الاسم الثلاثي للسائق"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-[#13202C] focus:outline-none focus:border-[#0369A1]"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-extrabold text-[#13202C]">
              البريد الإلكتروني *
            </label>
            <input
              type="email"
              required
              dir="ltr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="driver@example.com"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono-nums text-[#13202C] focus:outline-none focus:border-[#0369A1]"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-extrabold text-[#13202C]">
              رقم التليفون *
            </label>
            <input
              type="tel"
              required
              dir="ltr"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="01xxxxxxxxx"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono-nums text-[#13202C] focus:outline-none focus:border-[#0369A1]"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-extrabold text-[#13202C]">
              العنوان ومنطقة التغطية *
            </label>
            <input
              type="text"
              required
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="مثال: مرسى مطروح - الكيلو 4 / شارع الإسكندرية"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-[#13202C] focus:outline-none focus:border-[#0369A1]"
            />
          </div>
        </div>

        {/* Optional Truck Specs */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
          <div className="space-y-1">
            <label className="block text-[11px] font-bold text-slate-600">
              رقم لوحة العربية (اختياري)
            </label>
            <input
              type="text"
              value={truckPlate}
              onChange={(e) => setTruckPlate(e.target.value)}
              placeholder="مثال: ج هـ م 4821"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-[#13202C] focus:outline-none focus:border-[#0369A1]"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] font-bold text-slate-600">مصدر المياه</label>
            <select
              value={waterSource}
              onChange={(e) => setWaterSource(e.target.value as WaterTankerSourceType)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-[#13202C] bg-white focus:outline-none focus:border-[#0369A1]"
            >
              {(Object.keys(WATER_TANKER_SOURCE_LABELS) as WaterTankerSourceType[]).map((src) => (
                <option key={src} value={src}>
                  {WATER_TANKER_SOURCE_LABELS[src].ar}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] font-bold text-slate-600">
              طول الخرطوم (متر) وموتور الرفع
            </label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={0}
                max={200}
                value={hoseLengthMeters}
                onChange={(e) => setHoseLengthMeters(Number(e.target.value))}
                className="w-20 px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-mono-nums text-[#13202C]"
              />
              <label className="inline-flex items-center gap-1.5 text-xs font-bold text-[#13202C] cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasPump}
                  onChange={(e) => setHasPump(e.target.checked)}
                  className="accent-[#0369A1] w-4 h-4"
                />
                <span>يوجد موتور رفع</span>
              </label>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="text-[11px] text-slate-600 leading-relaxed">
            فور الحفظ يُفعّل الحساب فوراً وتظهر للسائق صفحته لتفعيل اللوكيشن بعد ملء المياه من الغراب.
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0369A1] hover:bg-[#075985] text-white text-xs sm:text-sm font-extrabold transition-colors disabled:opacity-60 cursor-pointer"
          >
            <Truck className="w-4 h-4" />
            <span>
              {saving
                ? 'جاري الحفظ والربط...'
                : editingDriverId
                  ? 'حفظ تحديث بيانات العربية'
                  : 'ربط وتفعيل عربية المياه الآن'}
            </span>
          </button>
        </div>
      </form>

      {/* Linked Water Tanker Drivers List */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#0369A1]" />
            <div>
              <h3 className="text-base font-extrabold text-[#13202C]">
                عربيات المياه المرتبطة والمسجلة ({filteredDrivers.length})
              </h3>
              <p className="text-xs text-slate-500">
                متابعة كل سائق، السعة المربوطة، الإيميل، رقم التليفون، والعنوان مع إمكانية التعديل
                أو الإيقاف أو إلغاء الربط.
              </p>
            </div>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={listSearch}
              onChange={(e) => setListSearch(e.target.value)}
              placeholder="بحث بالاسم أو الإيميل أو التليفون..."
              className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-200 text-xs text-[#13202C] focus:outline-none focus:border-[#0369A1]"
            />
          </div>
        </div>

        {/* Capacity Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCapacityFilter('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${
              capacityFilter === 'all'
                ? 'bg-[#13202C] text-white border-[#13202C]'
                : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
            }`}
          >
            الكل ({drivers.length})
          </button>
          {WATER_TANKER_CAPACITIES.map((cap) => {
            const count = drivers.filter((d) => d.capacities?.includes(cap)).length;
            return (
              <button
                key={cap}
                type="button"
                onClick={() => setCapacityFilter(cap)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold font-mono-nums border cursor-pointer transition-colors ${
                  capacityFilter === cap
                    ? 'bg-[#0369A1] text-white border-[#0369A1]'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-[#0369A1]'
                }`}
              >
                {cap} طن ({count})
              </button>
            );
          })}
        </div>

        {loading ? (
          <div className="py-8 text-center text-xs text-slate-500">جاري تحميل عربيات المياه...</div>
        ) : filteredDrivers.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
            لا توجد عربيات مياه مطابقة حالياً — استخدم النموذج بالأعلى لربط أول سائق عربية مياه.
          </div>
        ) : (
          <div className="space-y-3">
            {filteredDrivers.map((drv) => {
              const drvEmail = drv.email || userByUid.get(drv.ownerUid)?.email || '';
              const drvAddr = drv.address || drv.coverageArea || '';
              return (
                <div
                  key={drv.id}
                  className="rounded-xl border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:border-sky-200 transition-colors"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-extrabold text-[#13202C]">{drv.driverName}</span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                          drv.status === 'approved' && drv.active
                            ? drv.available
                              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                              : 'bg-slate-100 text-slate-700 border border-slate-200'
                            : drv.status === 'pending'
                              ? 'bg-amber-50 text-amber-800 border border-amber-200'
                              : 'bg-rose-50 text-rose-800 border border-rose-200'
                        }`}
                      >
                        {drv.status === 'pending'
                          ? 'بانتظار الاعتماد'
                          : !drv.active
                            ? 'موقوف مؤقتاً'
                            : drv.available
                              ? 'مفعّل ومتاح'
                              : 'مفعّل (غير متاح الآن)'}
                      </span>
                      <div className="flex flex-wrap items-center gap-1">
                        {(drv.capacities || []).map((c) => (
                          <span
                            key={c}
                            className="px-2 py-0.5 rounded-md bg-sky-50 border border-sky-200 text-[#0369A1] text-[11px] font-extrabold font-mono-nums"
                          >
                            {c} طن
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                      {drvEmail && (
                        <span className="inline-flex items-center gap-1 font-mono-nums">
                          <Mail className="w-3.5 h-3.5 text-slate-400" />
                          <span>{drvEmail}</span>
                        </span>
                      )}
                      <a
                        href={`tel:${drv.phone}`}
                        className="inline-flex items-center gap-1 font-mono-nums font-bold text-[#13202C] hover:text-[#0369A1]"
                      >
                        <Phone className="w-3.5 h-3.5 text-[#0369A1]" />
                        <span>{drv.phone}</span>
                      </a>
                      {drvAddr && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-slate-400" />
                          <span>{drvAddr}</span>
                        </span>
                      )}
                      {drv.truckPlate && (
                        <span className="text-slate-500">لوحة/وصف: {drv.truckPlate}</span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <a
                      href={`https://wa.me/${normalizeWhatsAppPhone(drv.phone)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-bold hover:bg-emerald-100"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>واتساب</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => handleEditExistingDriver(drv)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-sky-200 bg-sky-50 text-[#0369A1] text-xs font-bold hover:bg-sky-100 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>تعديل</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyId === drv.id}
                      onClick={() => handleToggleActive(drv)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-[#13202C] hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                    >
                      {drv.status === 'approved' && drv.active ? (
                        <>
                          <PauseCircle className="w-3.5 h-3.5 text-amber-600" />
                          <span>إيقاف</span>
                        </>
                      ) : (
                        <>
                          <PlayCircle className="w-3.5 h-3.5 text-emerald-600" />
                          <span>تفعيل</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === drv.id}
                      onClick={() => handleDeleteDriver(drv)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs font-bold cursor-pointer disabled:opacity-50"
                      title="إلغاء الربط وحذف"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
