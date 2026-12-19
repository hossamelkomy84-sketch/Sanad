import { useEffect, useState } from 'react';
import { Check, Edit3, ExternalLink, Loader2, X } from 'lucide-react';
import { sanitizeSocialUrl, saveSocialLinks, useSocialLinks } from '../utils/socialLinks';

interface SocialFollowFooterProps {
  isSiteOwner?: boolean;
  ownerName?: string;
}

function TikTokIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1-.1Z" />
    </svg>
  );
}

function FacebookIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M14 13.5h2.5l1-4H14v-2c0-1.03 0-2 2-2h1.5V2.14c-.326-.043-1.557-.14-2.857-.14C11.928 2 10 3.657 10 6.7v2.8H7v4h3V22h4v-8.5Z" />
    </svg>
  );
}

function InstagramIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
    </svg>
  );
}

export function SocialFollowFooter({ isSiteOwner = false, ownerName = 'المالك' }: SocialFollowFooterProps) {
  const socialLinks = useSocialLinks();
  const [comingSoonLabel, setComingSoonLabel] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [tiktokInput, setTiktokInput] = useState('');
  const [facebookInput, setFacebookInput] = useState('');
  const [instagramInput, setInstagramInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    setTiktokInput(socialLinks.tiktokUrl);
    setFacebookInput(socialLinks.facebookUrl);
    setInstagramInput(socialLinks.instagramUrl);
  }, [socialLinks.tiktokUrl, socialLinks.facebookUrl, socialLinks.instagramUrl]);

  useEffect(() => {
    if (!comingSoonLabel) return;
    const timer = window.setTimeout(() => setComingSoonLabel(null), 3600);
    return () => window.clearTimeout(timer);
  }, [comingSoonLabel]);

  const platforms = [
    {
      id: 'tiktok' as const,
      labelAr: 'تيك توك',
      url: socialLinks.tiktokUrl,
      icon: TikTokIcon,
      activeStyle:
        'bg-[#111827] text-white border-[#111827] hover:bg-black hover:shadow-md hover:-translate-y-0.5',
      inactiveStyle:
        'bg-slate-900/90 text-white border-slate-800 hover:bg-black hover:-translate-y-0.5',
    },
    {
      id: 'facebook' as const,
      labelAr: 'فيسبوك',
      url: socialLinks.facebookUrl,
      icon: FacebookIcon,
      activeStyle:
        'bg-[#1877F2] text-white border-[#1877F2] hover:bg-[#166FE5] hover:shadow-md hover:-translate-y-0.5',
      inactiveStyle:
        'bg-[#1877F2]/90 text-white border-[#1877F2] hover:bg-[#1877F2] hover:-translate-y-0.5',
    },
    {
      id: 'instagram' as const,
      labelAr: 'إنستجرام',
      url: socialLinks.instagramUrl,
      icon: InstagramIcon,
      activeStyle:
        'bg-gradient-to-tr from-[#F58529] via-[#DD2A7B] to-[#8134AF] text-white border-transparent hover:brightness-110 hover:shadow-md hover:-translate-y-0.5',
      inactiveStyle:
        'bg-gradient-to-tr from-[#F58529]/90 via-[#DD2A7B]/90 to-[#8134AF]/90 text-white border-transparent hover:brightness-105 hover:-translate-y-0.5',
    },
  ];

  async function handleSaveLinks() {
    if (!isSiteOwner) return;
    const rawValues = [
      { label: 'تيك توك', raw: tiktokInput.trim() },
      { label: 'فيسبوك', raw: facebookInput.trim() },
      { label: 'إنستجرام', raw: instagramInput.trim() },
    ];
    for (const item of rawValues) {
      if (item.raw && !sanitizeSocialUrl(item.raw)) {
        setSaveMessage({
          type: 'error',
          text: `يرجى إدخال رابط صحيح لصفحة ${item.label} (مثال: https://...) أو تركه فارغاً.`,
        });
        return;
      }
    }

    setSaving(true);
    setSaveMessage(null);
    try {
      await saveSocialLinks({
        tiktokUrl: tiktokInput,
        facebookUrl: facebookInput,
        instagramUrl: instagramInput,
        updatedBy: ownerName,
      });
      setSaveMessage({
        type: 'success',
        text: 'تم حفظ روابط صفحات السوشيال ميديا بنجاح — ستظهر وتعمل فوراً لجميع المستخدمين.',
      });
      window.setTimeout(() => {
        setEditing(false);
        setSaveMessage(null);
      }, 1500);
    } catch {
      setSaveMessage({
        type: 'error',
        text: 'تعذر حفظ الروابط حالياً. يرجى التأكد من الاتصال والمحاولة مرة أخرى.',
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-xl mx-auto flex flex-col items-center gap-3">
      <div className="flex flex-wrap items-center justify-center gap-2">
        <span className="text-xs sm:text-sm font-extrabold text-[#13202C]">تابعنا على</span>
        {isSiteOwner && (
          <button
            type="button"
            onClick={() => {
              setEditing((prev) => !prev);
              setSaveMessage(null);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 transition-colors cursor-pointer"
          >
            {editing ? <X className="w-3 h-3" /> : <Edit3 className="w-3 h-3" />}
            <span>{editing ? 'إغلاق التعديل' : 'إضافة الروابط (المالك)'}</span>
          </button>
        )}
      </div>

      {/* Three Brand Icons: TikTok, Facebook, Instagram */}
      <div className="flex items-center justify-center gap-3.5">
        {platforms.map((platform) => {
          const IconComponent = platform.icon;
          const hasUrl = Boolean(platform.url);
          if (hasUrl) {
            return (
              <a
                key={platform.id}
                href={platform.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`تابعنا على ${platform.labelAr}`}
                title={`تابعنا على ${platform.labelAr}`}
                className={`group inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-bold shadow-xs transition-all duration-200 ${platform.activeStyle}`}
              >
                <IconComponent className="w-4 h-4 shrink-0" />
                <span>{platform.labelAr}</span>
                <ExternalLink className="w-3 h-3 opacity-75 group-hover:opacity-100" />
              </a>
            );
          }

          return (
            <button
              key={platform.id}
              type="button"
              onClick={() => setComingSoonLabel(platform.labelAr)}
              aria-label={`صفحة سند على ${platform.labelAr} (قريباً)`}
              title={`صفحة سند على ${platform.labelAr} — قريباً`}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-bold shadow-xs transition-all duration-200 cursor-pointer ${platform.inactiveStyle}`}
            >
              <IconComponent className="w-4 h-4 shrink-0" />
              <span>{platform.labelAr}</span>
            </button>
          );
        })}
      </div>

      {/* Friendly inline notice when a page link has not been added by the owner yet */}
      {comingSoonLabel && (
        <div className="text-[11px] font-bold text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-1.5 shadow-2xs">
          صفحتنا الرسمية على {comingSoonLabel} قيد التجهيز وسيتم إضافتها قريباً بإذن الله.
        </div>
      )}

      {/* Owner-only inline URL manager */}
      {isSiteOwner && editing && (
        <div className="w-full mt-1 rounded-2xl border border-slate-200 bg-[#F8FAFC] p-4 text-right space-y-3 shadow-xs">
          <div className="text-xs font-extrabold text-[#13202C]">
            إدارة روابط صفحات التواصل الاجتماعي الرسمية (للمالك فقط)
          </div>
          <div className="grid grid-cols-1 gap-2.5">
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                رابط صفحة تيك توك (TikTok)
              </label>
              <input
                type="url"
                dir="ltr"
                value={tiktokInput}
                onChange={(e) => setTiktokInput(e.target.value)}
                placeholder="https://www.tiktok.com/@sanad"
                className="w-full px-3 py-2 text-xs font-mono-nums bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#C86D24]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                رابط صفحة فيسبوك (Facebook)
              </label>
              <input
                type="url"
                dir="ltr"
                value={facebookInput}
                onChange={(e) => setFacebookInput(e.target.value)}
                placeholder="https://www.facebook.com/sanad"
                className="w-full px-3 py-2 text-xs font-mono-nums bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#C86D24]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                رابط صفحة إنستجرام (Instagram)
              </label>
              <input
                type="url"
                dir="ltr"
                value={instagramInput}
                onChange={(e) => setInstagramInput(e.target.value)}
                placeholder="https://www.instagram.com/sanad"
                className="w-full px-3 py-2 text-xs font-mono-nums bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#C86D24]"
              />
            </div>
          </div>

          {saveMessage && (
            <div
              className={`text-[11px] font-bold px-3 py-2 rounded-xl border ${
                saveMessage.type === 'success'
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-rose-50 text-rose-800 border-rose-200'
              }`}
            >
              {saveMessage.text}
            </div>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setEditing(false);
                setSaveMessage(null);
              }}
              className="px-3 py-1.5 text-xs font-bold rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveLinks()}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-extrabold rounded-xl bg-[#13202C] text-white hover:bg-[#1E3142] disabled:opacity-60 cursor-pointer"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              <span>حفظ الروابط</span>
            </button>
          </div>
        </div>
      )}

      <p className="text-xs sm:text-sm font-bold text-[#13202C] pt-1 border-t border-slate-200/80 w-full">
        جميع الحقوق محفوظة لشركة سند © 2027
      </p>
    </div>
  );
}
