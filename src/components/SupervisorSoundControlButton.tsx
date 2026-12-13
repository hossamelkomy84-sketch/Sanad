import React, { useEffect, useState } from 'react';
import { BellRing, Volume2, VolumeX } from 'lucide-react';
import {
  bindSupervisorAudioUnlock,
  isSupervisorAlertSoundEnabled,
  playScopedSupervisorChime,
  setSupervisorAlertSoundEnabled,
  SUPERVISOR_SOUND_CHANGE_EVENT,
} from '../utils/supervisorAlertAudio';

interface SupervisorSoundControlButtonProps {
  compact?: boolean;
}

export const SupervisorSoundControlButton: React.FC<SupervisorSoundControlButtonProps> = ({
  compact = false,
}) => {
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => isSupervisorAlertSoundEnabled());

  useEffect(() => {
    bindSupervisorAudioUnlock();
    const sync = () => setSoundEnabled(isSupervisorAlertSoundEnabled());
    window.addEventListener(SUPERVISOR_SOUND_CHANGE_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(SUPERVISOR_SOUND_CHANGE_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const handleToggle = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    setSupervisorAlertSoundEnabled(next);
    if (next) {
      playScopedSupervisorChime('normal', true);
    }
  };

  const handleTest = () => {
    playScopedSupervisorChime('urgent', true);
  };

  return (
    <div className="inline-flex items-center gap-1 shrink-0">
      <button
        type="button"
        onClick={handleToggle}
        title={soundEnabled ? 'كتم صوت تنبيهات الطلبات الجديدة' : 'تفعيل صوت تنبيهات الطلبات الجديدة'}
        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          soundEnabled
            ? 'bg-emerald-50 hover:bg-emerald-100 border-emerald-200 text-emerald-900'
            : 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-600'
        }`}
      >
        {soundEnabled ? (
          <Volume2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
        ) : (
          <VolumeX className="w-3.5 h-3.5 text-slate-500 shrink-0" />
        )}
        {!compact && <span>{soundEnabled ? 'جرس التنبيه: مفعل' : 'جرس التنبيه: مكتوم'}</span>}
      </button>

      {soundEnabled && !compact && (
        <button
          type="button"
          onClick={handleTest}
          title="تجربة صوت جرس التنبيه الآن"
          className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-white hover:bg-amber-50 border border-slate-200 hover:border-[#C86D24] text-[#13202C] text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <BellRing className="w-3.5 h-3.5 text-[#C86D24] shrink-0" />
          <span>تجربة</span>
        </button>
      )}
    </div>
  );
};
