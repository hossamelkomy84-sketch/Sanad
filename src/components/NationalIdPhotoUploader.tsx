import React, { useRef, useState } from 'react';
import { Camera, CheckCircle2, CreditCard, Eye, Loader2, Trash2, Upload, X } from 'lucide-react';
import { compressImageFileToDataUrl } from '../utils/imageUpload';

interface NationalIdPhotoUploaderProps {
  frontImageUrl: string;
  backImageUrl: string;
  onChangeFront: (dataUrl: string) => void;
  onChangeBack: (dataUrl: string) => void;
  storageFolder?: string;
  disabled?: boolean;
  title?: string;
  subtitle?: string;
}

export function NationalIdPhotoUploader({
  frontImageUrl,
  backImageUrl,
  onChangeFront,
  onChangeBack,
  storageFolder = 'kyc_ids',
  disabled = false,
  title = 'تصوير بطاقة الرقم القومي (وش وظهر) — إجباري لإكمال الطلب *',
  subtitle = 'التقط صورة واضحة لوجه البطاقة الأمامي ووجهها الخلفي لتأكيد هويتك واعتماد طلبك بسرعة.',
}: NationalIdPhotoUploaderProps) {
  const frontCamRef = useRef<HTMLInputElement | null>(null);
  const frontGalleryRef = useRef<HTMLInputElement | null>(null);
  const backCamRef = useRef<HTMLInputElement | null>(null);
  const backGalleryRef = useRef<HTMLInputElement | null>(null);

  const [busySide, setBusySide] = useState<'front' | 'back' | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  async function handleFileChange(side: 'front' | 'back', file: File | null | undefined) {
    if (!file) return;
    setUploadError(null);
    setBusySide(side);
    try {
      const { dataUrl } = await compressImageFileToDataUrl(file, 94000, storageFolder);
      if (side === 'front') {
        onChangeFront(dataUrl);
      } else {
        onChangeBack(dataUrl);
      }
    } catch (err) {
      setUploadError(
        err instanceof Error
          ? err.message
          : 'تعذر معالجة صورة البطاقة. يرجى إعادة التصوير بإضاءة واضحة.'
      );
    } finally {
      setBusySide(null);
    }
  }

  const sides: Array<{
    key: 'front' | 'back';
    label: string;
    hint: string;
    value: string;
    camRef: React.RefObject<HTMLInputElement | null>;
    galRef: React.RefObject<HTMLInputElement | null>;
    onClear: () => void;
  }> = [
    {
      key: 'front',
      label: 'وش البطاقة (الوجه الأمامي) *',
      hint: 'تظهر فيه الصورة الشخصية والاسم والرقم القومي',
      value: frontImageUrl,
      camRef: frontCamRef,
      galRef: frontGalleryRef,
      onClear: () => onChangeFront(''),
    },
    {
      key: 'back',
      label: 'ظهر البطاقة (الوجه الخلفي) *',
      hint: 'يظهر فيه العنوان والوظيفة وتاريخ الإصدار',
      value: backImageUrl,
      camRef: backCamRef,
      galRef: backGalleryRef,
      onClear: () => onChangeBack(''),
    },
  ];

  return (
    <div className="rounded-2xl border-2 border-amber-200 bg-amber-50/40 p-4 space-y-3">
      <div className="flex items-start gap-2.5">
        <div className="w-9 h-9 rounded-xl bg-[#13202C] text-amber-300 flex items-center justify-center shrink-0">
          <CreditCard className="w-4.5 h-4.5" />
        </div>
        <div className="min-w-0">
          <div className="text-xs sm:text-sm font-extrabold text-[#13202C]">{title}</div>
          <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">{subtitle}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {sides.map((side) => {
          const isBusy = busySide === side.key;
          return (
            <div
              key={side.key}
              className={`rounded-xl border p-3 bg-white space-y-2.5 ${
                side.value ? 'border-emerald-300' : 'border-slate-200'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-extrabold text-[#13202C]">{side.label}</div>
                  <div className="text-[10px] text-slate-500">{side.hint}</div>
                </div>
                {side.value && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold shrink-0">
                    <CheckCircle2 className="w-3 h-3" />
                    <span>تم الرفع</span>
                  </span>
                )}
              </div>

              <input
                ref={side.camRef}
                type="file"
                accept="image/*"
                capture="environment"
                disabled={disabled || isBusy}
                onChange={(e) => {
                  void handleFileChange(side.key, e.target.files?.[0]);
                  e.target.value = '';
                }}
                className="hidden"
              />
              <input
                ref={side.galRef}
                type="file"
                accept="image/*"
                disabled={disabled || isBusy}
                onChange={(e) => {
                  void handleFileChange(side.key, e.target.files?.[0]);
                  e.target.value = '';
                }}
                className="hidden"
              />

              {side.value ? (
                <div className="space-y-2">
                  <div className="relative rounded-lg overflow-hidden border border-slate-200 bg-slate-100 aspect-[16/10]">
                    <img
                      src={side.value}
                      alt={side.label}
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={side.onClear}
                      title="حذف وإعادة التصوير"
                      className="absolute top-1.5 left-1.5 w-7 h-7 rounded-lg bg-rose-600/90 hover:bg-rose-700 text-white flex items-center justify-center shadow-sm cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={disabled || isBusy}
                      onClick={() => side.camRef.current?.click()}
                      className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-[#13202C] text-[11px] font-bold cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5 text-[#C86D24]" />
                      <span>إعادة التصوير</span>
                    </button>
                    <button
                      type="button"
                      disabled={disabled || isBusy}
                      onClick={() => side.galRef.current?.click()}
                      className="inline-flex items-center justify-center gap-1 py-1.5 px-2.5 rounded-lg bg-white border border-slate-200 hover:border-[#C86D24] text-slate-700 text-[11px] font-bold cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>المعرض</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="rounded-lg border border-dashed border-slate-300 bg-[#F8F9FA] py-5 px-3 text-center">
                    {isBusy ? (
                      <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#C86D24]">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>جاري تجهيز الصورة...</span>
                      </div>
                    ) : (
                      <div className="text-[11px] text-slate-500">
                        اضغط «تصوير بالكاميرا» أو اختر صورة واضحة من الجهاز
                      </div>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      disabled={disabled || isBusy}
                      onClick={() => side.camRef.current?.click()}
                      className="inline-flex items-center justify-center gap-1 py-2 px-2 rounded-lg bg-[#13202C] hover:bg-[#C86D24] text-white text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>تصوير بالكاميرا</span>
                    </button>
                    <button
                      type="button"
                      disabled={disabled || isBusy}
                      onClick={() => side.galRef.current?.click()}
                      className="inline-flex items-center justify-center gap-1 py-2 px-2 rounded-lg bg-white border border-slate-300 hover:border-[#C86D24] text-[#13202C] text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Upload className="w-3.5 h-3.5 text-[#C86D24]" />
                      <span>من المعرض</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {uploadError && (
        <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold">
          {uploadError}
        </div>
      )}

      <div className="text-[11px] text-slate-600 flex items-center justify-between gap-2">
        <span>صور البطاقة محفوظة بسرية ولا تظهر إلا لإدارة سند للمراجعة والاعتماد.</span>
        <span
          className={`font-bold shrink-0 ${
            frontImageUrl && backImageUrl ? 'text-emerald-700' : 'text-amber-800'
          }`}
        >
          {frontImageUrl && backImageUrl ? '✓ مكتمل (وش وظهر)' : 'مطلوب الصورتين معاً'}
        </span>
      </div>
    </div>
  );
}

interface NationalIdPhotoPreviewProps {
  frontImageUrl?: string;
  backImageUrl?: string;
  holderName: string;
}

export function NationalIdPhotoPreview({
  frontImageUrl,
  backImageUrl,
  holderName,
}: NationalIdPhotoPreviewProps) {
  const [zoomSrc, setZoomSrc] = useState<{ src: string; label: string } | null>(null);

  if (!frontImageUrl && !backImageUrl) return null;

  return (
    <>
      <div className="mt-2 pt-2 border-t border-slate-200/70 space-y-1.5">
        <div className="text-[11px] font-bold text-[#13202C] inline-flex items-center gap-1">
          <CreditCard className="w-3.5 h-3.5 text-[#C86D24]" />
          <span>صور البطاقة الشخصية (وش وظهر):</span>
        </div>
        <div className="grid grid-cols-2 gap-2 max-w-sm">
          {frontImageUrl && (
            <button
              type="button"
              onClick={() =>
                setZoomSrc({ src: frontImageUrl, label: `وش البطاقة — ${holderName}` })
              }
              className="group relative rounded-lg overflow-hidden border border-slate-200 bg-slate-100 aspect-[16/10] text-right cursor-pointer"
            >
              <img
                src={frontImageUrl}
                alt={`وش بطاقة ${holderName}`}
                className="w-full h-full object-cover"
              />
              <span className="absolute inset-x-0 bottom-0 bg-black/65 text-white text-[10px] font-bold px-1.5 py-0.5 flex items-center justify-between">
                <span>وش البطاقة</span>
                <Eye className="w-3 h-3" />
              </span>
            </button>
          )}
          {backImageUrl && (
            <button
              type="button"
              onClick={() =>
                setZoomSrc({ src: backImageUrl, label: `ظهر البطاقة — ${holderName}` })
              }
              className="group relative rounded-lg overflow-hidden border border-slate-200 bg-slate-100 aspect-[16/10] text-right cursor-pointer"
            >
              <img
                src={backImageUrl}
                alt={`ظهر بطاقة ${holderName}`}
                className="w-full h-full object-cover"
              />
              <span className="absolute inset-x-0 bottom-0 bg-black/65 text-white text-[10px] font-bold px-1.5 py-0.5 flex items-center justify-between">
                <span>ظهر البطاقة</span>
                <Eye className="w-3 h-3" />
              </span>
            </button>
          )}
        </div>
      </div>

      {zoomSrc && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setZoomSrc(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 bg-[#13202C] text-white">
              <span className="text-xs sm:text-sm font-bold">{zoomSrc.label}</span>
              <button
                type="button"
                onClick={() => setZoomSrc(null)}
                className="p-1 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 bg-slate-100 flex items-center justify-center">
              <img
                src={zoomSrc.src}
                alt={zoomSrc.label}
                className="max-h-[75vh] w-auto rounded-lg object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
