import React, { useEffect, useState } from 'react';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  CheckCircle2,
  Coins,
  Image as ImageIcon,
  Edit3,
  Save,
  Store,
  Tag,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { getCategoryName, Product } from '../types';
import { invalidatePublicCache } from '../utils/firestorePublicCache';
import {
  calculateFinalUnitPrice,
  formatEGP,
  getCategoryCommissionPercent,
  isDirectMenuPriceCategory,
} from '../utils/pricing';
import { ProductImagePicker } from './ProductImagePicker';

interface QuickProductEditModalProps {
  product: Product | null;
  onClose: () => void;
  onSaved?: (productId: string, patch: Partial<Product>) => void;
}

export function QuickProductEditModal({
  product,
  onClose,
  onSaved,
}: QuickProductEditModalProps) {
  const [name, setName] = useState('');
  const [basePriceInput, setBasePriceInput] = useState('');
  const [comparePriceInput, setComparePriceInput] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (!product) return;
    setName(product.name || '');
    setBasePriceInput(
      Number.isFinite(product.basePrice) ? String(product.basePrice) : '0'
    );
    setComparePriceInput(
      typeof product.compareAtBasePrice === 'number' && product.compareAtBasePrice > 0
        ? String(product.compareAtBasePrice)
        : ''
    );
    setImageUrl(product.imageUrl || '');
    setErrorMsg(null);
    setSavedNotice(false);
  }, [product]);

  // Close on Escape key
  useEffect(() => {
    if (!product) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [product, saving, onClose]);

  if (!product) return null;

  const isMenuCategory = isDirectMenuPriceCategory(product.category);
  const commissionPercent = getCategoryCommissionPercent(product.category);
  const commissionLabel = isMenuCategory
    ? 'عمولة المطاعم'
    : product.category === 'mobile_accessories'
      ? 'عمولة إكسسوارات المحمول'
      : 'عمولة المتجر';
  const parsedPrice = Number(basePriceInput);
  const validPreviewPrice =
    Number.isFinite(parsedPrice) && parsedPrice >= 0 ? parsedPrice : 0;
  const previewCustomerCashPrice = calculateFinalUnitPrice(
    validPreviewPrice,
    'cod',
    product.category
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!product || saving) return;

    const cleanName = name.trim();
    if (cleanName.length < 2 || cleanName.length > 140) {
      setErrorMsg('يرجى إدخال اسم منتج صالح (من حرفين إلى 140 حرفاً).');
      return;
    }

    const cleanPrice = Number(basePriceInput);
    if (!Number.isFinite(cleanPrice) || cleanPrice < 0 || cleanPrice > 500000) {
      setErrorMsg('يرجى إدخال سعر صحيح بين 0 و 500,000 ج.م.');
      return;
    }

    const trimmedCompare = comparePriceInput.trim();
    let cleanComparePrice: number | undefined;
    if (trimmedCompare !== '') {
      const parsedCompare = Number(trimmedCompare);
      if (!Number.isFinite(parsedCompare) || parsedCompare < 0 || parsedCompare > 500000) {
        setErrorMsg('السعر قبل الخصم يجب أن يكون رقماً صحيحاً بين 0 و 500,000 ج.م.');
        return;
      }
      if (parsedCompare > 0) {
        cleanComparePrice = Math.round(parsedCompare * 100) / 100;
      }
    }

    const cleanImageUrl = imageUrl.trim();
    if (cleanImageUrl.length > 100000) {
      setErrorMsg('حجم الصورة كبير جداً، يرجى اختيار صورة أصغر أو رابط صورة مباشر.');
      return;
    }

    const roundedPrice = Math.round(cleanPrice * 100) / 100;
    const productRef = doc(db, 'products', product.id);
    const path = `products/${product.id}`;

    setSaving(true);
    setErrorMsg(null);

    try {
      const existingSnap = await getDoc(productRef);

      if (existingSnap.exists()) {
        const updatePayload: Record<string, unknown> = {
          name: cleanName,
          basePrice: roundedPrice,
          imageUrl: cleanImageUrl,
          updatedAt: serverTimestamp(),
        };

        if (cleanComparePrice !== undefined) {
          updatePayload.compareAtBasePrice = cleanComparePrice;
          updatePayload.isOnOffer = cleanComparePrice > roundedPrice;
        } else if (trimmedCompare === '' && product.compareAtBasePrice) {
          updatePayload.compareAtBasePrice = 0;
          updatePayload.isOnOffer = false;
        }

        await updateDoc(productRef, updatePayload);
      } else {
        // Seed/bundled catalog item not yet stored in Firestore — persist a full valid product doc
        const safeImage =
          cleanImageUrl.length >= 5
            ? cleanImageUrl
            : 'https://placehold.co/600x450/F1F3F5/13202C?text=SANAD';
        const safeStock = Number.isFinite(product.stock)
          ? Math.max(0, Math.min(100000, Math.trunc(product.stock)))
          : 50;
        const safeSold = Number.isFinite(product.soldCount)
          ? Math.max(0, Math.min(10000000, Math.trunc(product.soldCount)))
          : 0;
        const isOffer =
          cleanComparePrice !== undefined
            ? cleanComparePrice > roundedPrice
            : Boolean(product.isOnOffer);

        const createPayload: Record<string, unknown> = {
          name: cleanName,
          description: (product.description || '').slice(0, 600),
          category: product.category,
          basePrice: roundedPrice,
          stock: safeStock,
          unitLabel: product.unitLabel || 'قطعة',
          imageUrl: safeImage,
          isBestSeller: Boolean(product.isBestSeller),
          isOnOffer: isOffer,
          active: product.active !== false,
          soldCount: safeSold,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };

        if (cleanComparePrice !== undefined && cleanComparePrice > 0) {
          createPayload.compareAtBasePrice = cleanComparePrice;
        } else if (
          typeof product.compareAtBasePrice === 'number' &&
          product.compareAtBasePrice > 0 &&
          trimmedCompare !== ''
        ) {
          createPayload.compareAtBasePrice = product.compareAtBasePrice;
        }
        if (product.merchantId) createPayload.merchantId = product.merchantId;
        if (product.merchantShopName) createPayload.merchantShopName = product.merchantShopName;
        if (product.menuCategory) createPayload.menuCategory = product.menuCategory;
        if (Array.isArray(product.mealSizes) && product.mealSizes.length > 0) {
          createPayload.mealSizes = product.mealSizes.slice(0, 6);
        }
        if (Array.isArray(product.mealAddons) && product.mealAddons.length > 0) {
          createPayload.mealAddons = product.mealAddons.slice(0, 15);
        }

        await setDoc(productRef, createPayload);
      }

      invalidatePublicCache(['products']);
      onSaved?.(product.id, {
        name: cleanName,
        basePrice: roundedPrice,
        imageUrl: cleanImageUrl,
        ...(cleanComparePrice !== undefined
          ? { compareAtBasePrice: cleanComparePrice, isOnOffer: cleanComparePrice > roundedPrice }
          : trimmedCompare === '' && product.compareAtBasePrice
            ? { compareAtBasePrice: 0, isOnOffer: false }
            : {}),
      });

      setSavedNotice(true);
      window.setTimeout(() => {
        onClose();
      }, 650);
    } catch (err) {
      setErrorMsg('تعذر حفظ التعديلات حالياً. تأكد من صلاحية حسابك وحاول مرة أخرى.');
      handleFirestoreError(err, OperationType.WRITE, path);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label={`تعديل سريع: ${product.name}`}
      onClick={() => {
        if (!saving) onClose();
      }}
      className="fixed inset-0 z-[75] bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[92dvh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 animate-in fade-in slide-in-from-bottom-4 duration-200"
      >
        {/* Header */}
        <div className="bg-gradient-to-l from-[#13202C] via-[#1C2F41] to-[#13202C] px-5 py-4 text-white flex items-start justify-between gap-3 sticky top-0 z-10">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-400/20 border border-amber-300/40 text-amber-300 flex items-center justify-center shrink-0">
              <Edit3 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-amber-300">
                <span>تعديل سريع للإدارة</span>
                <span className="opacity-60">·</span>
                <span className="inline-flex items-center gap-1">
                  {isMenuCategory ? (
                    <UtensilsCrossed className="w-3 h-3" />
                  ) : (
                    <Store className="w-3 h-3" />
                  )}
                  <span>{getCategoryName(product.category)}</span>
                </span>
              </div>
              <h2 className="font-display text-sm sm:text-base font-extrabold truncate mt-0.5">
                {product.name}
              </h2>
              {product.merchantShopName && (
                <div className="text-[11px] text-slate-300 truncate mt-0.5">
                  {isMenuCategory ? 'المطعم / المحل:' : 'التاجر:'} {product.merchantShopName}
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="إغلاق نافذة التعديل السريع"
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <div className="p-5 space-y-4">
          {/* Product Name */}
          <div className="space-y-1.5">
            <label
              htmlFor="quick-edit-product-name"
              className="flex items-center gap-1.5 text-xs font-extrabold text-[#13202C]"
            >
              <Tag className="w-3.5 h-3.5 text-[#C86D24]" />
              <span>{isMenuCategory ? 'اسم الوجبة / الصنف' : 'اسم المنتج'}</span>
            </label>
            <input
              id="quick-edit-product-name"
              type="text"
              required
              minLength={2}
              maxLength={140}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="اكتب الاسم الجديد..."
              className="w-full px-3.5 py-2.5 text-sm font-bold text-[#13202C] bg-[#F8F9FA] border border-slate-300 rounded-xl focus:outline-none focus:border-[#C86D24] focus:bg-white transition-colors"
            />
          </div>

          {/* Price & Optional Compare-At Price */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label
                htmlFor="quick-edit-product-price"
                className="flex items-center gap-1.5 text-xs font-extrabold text-[#13202C]"
              >
                <Coins className="w-3.5 h-3.5 text-[#C86D24]" />
                <span>{isMenuCategory ? 'سعر المنيو (ج.م)' : 'السعر الأساسي (ج.م)'}</span>
              </label>
              <input
                id="quick-edit-product-price"
                type="number"
                inputMode="decimal"
                step="0.5"
                min={0}
                max={500000}
                required
                value={basePriceInput}
                onChange={(e) => setBasePriceInput(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm font-mono-nums font-extrabold text-[#13202C] bg-[#F8F9FA] border border-slate-300 rounded-xl focus:outline-none focus:border-[#C86D24] focus:bg-white transition-colors"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="quick-edit-compare-price"
                className="flex items-center gap-1.5 text-xs font-bold text-slate-600"
              >
                <span>السعر قبل الخصم (اختياري)</span>
              </label>
              <input
                id="quick-edit-compare-price"
                type="number"
                inputMode="decimal"
                step="0.5"
                min={0}
                max={500000}
                value={comparePriceInput}
                onChange={(e) => setComparePriceInput(e.target.value)}
                placeholder="اتركه فارغاً بدون خصم"
                className="w-full px-3.5 py-2.5 text-sm font-mono-nums font-semibold text-[#13202C] bg-[#F8F9FA] border border-slate-200 rounded-xl focus:outline-none focus:border-[#C86D24] focus:bg-white transition-colors"
              />
            </div>
          </div>

          {/* Live Customer Price Preview */}
          <div className="rounded-xl bg-amber-50/75 border border-amber-200 px-3.5 py-2.5 space-y-1 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-700 font-semibold">
                {isMenuCategory
                  ? `السعر الظاهر للعميل (+${commissionPercent}% ${commissionLabel}):`
                  : `السعر النهائي الظاهر للعميل (+${commissionPercent}% ${commissionLabel}):`}
              </span>
              <span className="font-mono-nums text-sm font-extrabold text-[#9A4E12]">
                {validPreviewPrice > 0 ? formatEGP(previewCustomerCashPrice) : 'غير مسعّر'}
              </span>
            </div>
            {validPreviewPrice > 0 && (
              <div className="text-[11px] text-amber-900/80 font-mono-nums">
                السعر الأساسي ({formatEGP(validPreviewPrice)}) + نسبة التطبيق {commissionPercent}% ={' '}
                {formatEGP(previewCustomerCashPrice)}
              </div>
            )}
          </div>

          {/* Image Picker (Upload from device / camera / paste URL / AI studio option) */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#13202C]">
              <ImageIcon className="w-3.5 h-3.5 text-[#C86D24]" />
              <span>{isMenuCategory ? 'صورة الوجبة / الصنف' : 'صورة المنتج'}</span>
            </div>
            <ProductImagePicker
              value={imageUrl}
              onChange={setImageUrl}
              label="اختر صورة جديدة من الجهاز أو الكاميرا أو الصق رابط الصورة"
              compact
              defaultAiStudio={false}
            />
          </div>

          {errorMsg && (
            <div className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5">
              {errorMsg}
            </div>
          )}

          {savedNotice && (
            <div className="inline-flex items-center gap-2 w-full text-xs font-extrabold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>تم حفظ التعديلات وتحديث العرض فوراً بنجاح ✓</span>
            </div>
          )}

          {/* Submit / Cancel Buttons */}
          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="submit"
              disabled={saving || savedNotice}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#C86D24] hover:bg-[#AE5D1D] text-white text-xs sm:text-sm font-extrabold shadow-md shadow-amber-900/15 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'جاري حفظ التعديلات...' : 'حفظ التغييرات فوراً'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-4 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors cursor-pointer"
            >
              إلغاء
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
