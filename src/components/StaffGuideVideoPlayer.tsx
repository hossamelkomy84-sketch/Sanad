import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Compass,
  LayoutGrid,
  MessageSquare,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { GuideIconItem, StaffRoleGuide } from '../data/staffTrainingGuides';

type SceneKind = 'intro' | 'icon' | 'workflow' | 'responsibilities' | 'rules';

interface TrainingScene {
  id: string;
  kind: SceneKind;
  chapterLabelAr: string;
  titleAr: string;
  subtitleAr?: string;
  narrationAr: string;
  iconItem?: GuideIconItem;
  iconIndex?: number;
  totalIcons?: number;
  workflowSteps?: Array<{ number: number; text: string }>;
  bulletItems?: string[];
}

function buildTrainingScenes(guide: StaffRoleGuide): TrainingScene[] {
  const scenes: TrainingScene[] = [];

  // 1. Intro Scene
  scenes.push({
    id: `${guide.id}-intro`,
    kind: 'intro',
    chapterLabelAr: 'المقدمة والتعريف بالدور',
    titleAr: guide.titleAr,
    subtitleAr: `${guide.badgeAr} · التبعية الإدارية: ${guide.reportsToAr}`,
    narrationAr: `مرحباً بك في التدريب المرئي والصوتي لمنصة سند. هذا الشرح مخصّص لدور ${guide.titleAr}. ${guide.summaryAr} وتكون التبعية الإدارية لـ ${guide.reportsToAr}.`,
  });

  // 2. One dedicated spotlight scene per icon/button
  const totalIcons = guide.iconsGuide.length;
  guide.iconsGuide.forEach((ic, idx) => {
    scenes.push({
      id: `${guide.id}-icon-${idx}`,
      kind: 'icon',
      chapterLabelAr: `شرح الأيقونات (${idx + 1} من ${totalIcons})`,
      titleAr: ic.nameAr,
      subtitleAr: ic.locationAr,
      iconItem: ic,
      iconIndex: idx + 1,
      totalIcons,
      narrationAr: `الأيقونة رقم ${idx + 1}: ${ic.nameAr}. مكانها في الشاشة: ${ic.locationAr}. طريقة الاستخدام: ${ic.usageAr}`,
    });
  });

  // 3. Daily Workflow (2 steps per crisp visual slide)
  const chunkSize = 2;
  const totalWorkflowChunks = Math.ceil(guide.dailyWorkflow.length / chunkSize);
  for (let i = 0; i < guide.dailyWorkflow.length; i += chunkSize) {
    const chunkIdx = Math.floor(i / chunkSize) + 1;
    const steps = guide.dailyWorkflow.slice(i, i + chunkSize).map((text, offset) => ({
      number: i + offset + 1,
      text,
    }));
    const spokenSteps = steps.map((s) => `الخطوة ${s.number}: ${s.text}`).join(' ');
    scenes.push({
      id: `${guide.id}-workflow-${chunkIdx}`,
      kind: 'workflow',
      chapterLabelAr:
        totalWorkflowChunks > 1
          ? `طريقة العمل اليومية (${chunkIdx} من ${totalWorkflowChunks})`
          : 'طريقة العمل اليومية',
      titleAr: 'خطوات العمل اليومية المعتمدة',
      subtitleAr: 'الترتيب العملي من بداية الشيفت حتى التسليم',
      workflowSteps: steps,
      narrationAr: `طريقة العمل اليومية. ${spokenSteps}`,
    });
  }

  // 4. Responsibilities Scene
  if (guide.responsibilities.length > 0) {
    scenes.push({
      id: `${guide.id}-responsibilities`,
      kind: 'responsibilities',
      chapterLabelAr: 'المسؤوليات الأساسية',
      titleAr: 'المسؤوليات ومؤشرات الأداء',
      subtitleAr: `المهام الأساسية المطلوبة من ${guide.titleAr}`,
      bulletItems: guide.responsibilities,
      narrationAr: `المسؤوليات الأساسية المطلوبة منك: ${guide.responsibilities.join('. ')}.`,
    });
  }

  // 5. Rules & Closing Scene
  if (guide.rulesAndDonts.length > 0) {
    scenes.push({
      id: `${guide.id}-rules`,
      kind: 'rules',
      chapterLabelAr: 'الضوابط والمحظورات',
      titleAr: 'الضوابط الإدارية والمحظورات',
      subtitleAr: 'قواعد أساسية لضمان جودة الخدمة وأمان الحسابات',
      bulletItems: guide.rulesAndDonts,
      narrationAr: `وأخيراً، الضوابط والمحظورات الإدارية الواجب الالتزام بها: ${guide.rulesAndDonts.join('. ')}. مع تمنيات إدارة منصة سند لك بكل التوفيق والنجاح.`,
    });
  }

  return scenes;
}

function pickBestArabicVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  if (!voices.length) return null;
  const normalized = voices.map((v) => ({
    voice: v,
    lang: (v.lang || '').toLowerCase(),
    name: (v.name || '').toLowerCase(),
  }));

  return (
    normalized.find((v) => v.lang.startsWith('ar-eg'))?.voice ||
    normalized.find((v) => v.lang.startsWith('ar-sa'))?.voice ||
    normalized.find((v) => v.lang.startsWith('ar'))?.voice ||
    normalized.find((v) => v.name.includes('arabic') || v.name.includes('عربي'))?.voice ||
    null
  );
}

function estimateSceneDurationMs(text: string, rate: number): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  const safeRate = Math.max(0.75, Math.min(1.6, rate));
  // Average comfortable Arabic narration ~125-135 WPM => ~460ms per word at 1x
  return Math.max(4600, Math.round((words * 465) / safeRate));
}

function formatSeconds(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

const SPEED_OPTIONS = [0.85, 1, 1.2, 1.4] as const;

export interface StaffGuideVideoPlayerProps {
  guide: StaffRoleGuide;
  autoPlayOnMount?: boolean;
}

export const StaffGuideVideoPlayer: React.FC<StaffGuideVideoPlayerProps> = ({
  guide,
  autoPlayOnMount = false,
}) => {
  const scenes = useMemo(() => buildTrainingScenes(guide), [guide]);

  const [sceneIndex, setSceneIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(autoPlayOnMount);
  const [isFinished, setIsFinished] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [sceneProgress, setSceneProgress] = useState(0);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);

  const speechSupported =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined';

  const runTokenRef = useRef(0);
  const timersRef = useRef<number[]>([]);

  const clearScheduledWork = useCallback(() => {
    timersRef.current.forEach((id) => {
      window.clearTimeout(id);
      window.clearInterval(id);
    });
    timersRef.current = [];
    if (speechSupported) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore browser speech cancel edge cases
      }
    }
    setIsSpeaking(false);
  }, [speechSupported]);

  // Load available SpeechSynthesis voices cleanly
  useEffect(() => {
    if (!speechSupported) return;
    const syncVoices = () => {
      try {
        const list = window.speechSynthesis.getVoices();
        if (list.length > 0) setVoices(list);
      } catch {
        // Ignore
      }
    };
    syncVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', syncVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', syncVoices);
    };
  }, [speechSupported]);

  const arabicVoice = useMemo(() => pickBestArabicVoice(voices), [voices]);

  // Reset player cleanly whenever the selected role guide changes
  useEffect(() => {
    runTokenRef.current += 1;
    clearScheduledWork();
    setSceneIndex(0);
    setSceneProgress(0);
    setIsFinished(false);
    setIsPlaying(autoPlayOnMount);
  }, [guide.id, autoPlayOnMount, clearScheduledWork]);

  // Cancel speech cleanly on unmount
  useEffect(() => {
    return () => {
      runTokenRef.current += 1;
      clearScheduledWork();
    };
  }, [clearScheduledWork]);

  const activeScene = scenes[Math.min(sceneIndex, scenes.length - 1)] || scenes[0];

  const totalEstimatedSeconds = useMemo(() => {
    return (
      scenes.reduce((acc, sc) => acc + estimateSceneDurationMs(sc.narrationAr, playbackRate), 0) /
      1000
    );
  }, [scenes, playbackRate]);

  const elapsedEstimatedSeconds = useMemo(() => {
    const beforeMs = scenes
      .slice(0, sceneIndex)
      .reduce((acc, sc) => acc + estimateSceneDurationMs(sc.narrationAr, playbackRate), 0);
    const currentMs =
      (estimateSceneDurationMs(activeScene.narrationAr, playbackRate) * sceneProgress) / 100;
    return (beforeMs + currentMs) / 1000;
  }, [scenes, sceneIndex, activeScene.narrationAr, playbackRate, sceneProgress]);

  const advanceToNextScene = useCallback(
    (token: number) => {
      if (runTokenRef.current !== token) return;
      setSceneProgress(100);
      setIsSpeaking(false);

      const pauseId = window.setTimeout(() => {
        if (runTokenRef.current !== token) return;
        if (sceneIndex + 1 < scenes.length) {
          setSceneIndex((prev) => prev + 1);
          setSceneProgress(0);
        } else {
          setIsPlaying(false);
          setIsFinished(true);
        }
      }, 450);
      timersRef.current.push(pauseId);
    },
    [sceneIndex, scenes.length]
  );

  // Core playback & Arabic narration orchestration effect
  useEffect(() => {
    runTokenRef.current += 1;
    const token = runTokenRef.current;
    clearScheduledWork();

    if (!isPlaying || !activeScene) return;

    const estimatedMs = estimateSceneDurationMs(activeScene.narrationAr, playbackRate);
    const startedAt = Date.now();
    let speechHandledCompletion = false;
    let speechStarted = false;

    const startVisualTicker = (autoAdvanceOnEnd: boolean) => {
      const intervalId = window.setInterval(() => {
        if (runTokenRef.current !== token) return;
        const pct = Math.min(100, ((Date.now() - startedAt) / estimatedMs) * 100);
        setSceneProgress(autoAdvanceOnEnd ? pct : Math.min(96, pct));
        if (autoAdvanceOnEnd && pct >= 100) {
          window.clearInterval(intervalId);
          advanceToNextScene(token);
        }
      }, 60);
      timersRef.current.push(intervalId);
    };

    if (!isMuted && speechSupported) {
      startVisualTicker(false);

      try {
        const utterance = new SpeechSynthesisUtterance(activeScene.narrationAr);
        utterance.lang = arabicVoice?.lang || 'ar-EG';
        if (arabicVoice) {
          utterance.voice = arabicVoice;
        }
        utterance.rate = playbackRate;
        utterance.pitch = 1;

        utterance.onstart = () => {
          if (runTokenRef.current !== token) return;
          speechStarted = true;
          setIsSpeaking(true);
        };

        utterance.onend = () => {
          if (runTokenRef.current !== token || speechHandledCompletion) return;
          speechHandledCompletion = true;
          advanceToNextScene(token);
        };

        utterance.onerror = () => {
          if (runTokenRef.current !== token || speechHandledCompletion) return;
          speechHandledCompletion = true;
          setIsSpeaking(false);
          // Smooth fallback to visual auto-advance if speech fails
          const remaining = Math.max(1200, estimatedMs - (Date.now() - startedAt));
          const fallbackId = window.setTimeout(() => {
            advanceToNextScene(token);
          }, remaining);
          timersRef.current.push(fallbackId);
        };

        window.speechSynthesis.speak(utterance);

        // Safety watchdog: if browser silently ignores speechSynthesis (no voice or blocked),
        // seamlessly fall back to timed visual playback so the presentation never stalls.
        const startWatchdogId = window.setTimeout(() => {
          if (runTokenRef.current !== token || speechStarted || speechHandledCompletion) return;
          speechHandledCompletion = true;
          setIsSpeaking(false);
          const remaining = Math.max(1500, estimatedMs - (Date.now() - startedAt));
          const finishId = window.setTimeout(() => {
            advanceToNextScene(token);
          }, remaining);
          timersRef.current.push(finishId);
        }, 2000);
        timersRef.current.push(startWatchdogId);

        // Hard cap watchdog in case Chrome misses `onend` on very long utterances
        const maxDurationId = window.setTimeout(() => {
          if (runTokenRef.current !== token || speechHandledCompletion) return;
          speechHandledCompletion = true;
          try {
            window.speechSynthesis.cancel();
          } catch {
            // Ignore
          }
          advanceToNextScene(token);
        }, estimatedMs + 6000);
        timersRef.current.push(maxDurationId);
      } catch {
        // Fallback purely to visual timer
        const fallbackId = window.setTimeout(() => {
          advanceToNextScene(token);
        }, estimatedMs);
        timersRef.current.push(fallbackId);
      }
    } else {
      startVisualTicker(true);
    }

    return () => {
      if (runTokenRef.current === token) {
        clearScheduledWork();
      }
    };
  }, [
    isPlaying,
    sceneIndex,
    isMuted,
    playbackRate,
    activeScene,
    arabicVoice,
    speechSupported,
    clearScheduledWork,
    advanceToNextScene,
  ]);

  const handleTogglePlay = () => {
    if (isFinished) {
      setSceneIndex(0);
      setSceneProgress(0);
      setIsFinished(false);
      setIsPlaying(true);
      return;
    }
    setIsPlaying((prev) => !prev);
  };

  const handleReplay = () => {
    setSceneIndex(0);
    setSceneProgress(0);
    setIsFinished(false);
    setIsPlaying(true);
  };

  const handleJumpToScene = (idx: number, autoPlay = true) => {
    const safeIdx = Math.max(0, Math.min(scenes.length - 1, idx));
    setSceneIndex(safeIdx);
    setSceneProgress(0);
    setIsFinished(false);
    if (autoPlay) setIsPlaying(true);
  };

  const handleCycleSpeed = () => {
    const currentPos = SPEED_OPTIONS.indexOf(playbackRate as (typeof SPEED_OPTIONS)[number]);
    const nextPos = (currentPos + 1) % SPEED_OPTIONS.length;
    setPlaybackRate(SPEED_OPTIONS[nextPos]);
  };

  const chapterShortcuts = useMemo(() => {
    const findIdx = (kind: SceneKind) => scenes.findIndex((s) => s.kind === kind);
    return [
      { kind: 'intro' as SceneKind, label: 'المقدمة', index: findIdx('intro') },
      { kind: 'icon' as SceneKind, label: 'شرح الأيقونات', index: findIdx('icon') },
      { kind: 'workflow' as SceneKind, label: 'طريقة العمل', index: findIdx('workflow') },
      {
        kind: 'responsibilities' as SceneKind,
        label: 'المسؤوليات',
        index: findIdx('responsibilities'),
      },
      { kind: 'rules' as SceneKind, label: 'الضوابط', index: findIdx('rules') },
    ].filter((c) => c.index >= 0);
  }, [scenes]);

  return (
    <div className="space-y-3" dir="rtl">
      {/* Main Cinema Stage Card */}
      <div className="rounded-2xl overflow-hidden bg-[#0E1822] border border-slate-800 shadow-xl">
        {/* Stage Header Overlay */}
        <div className="px-4 sm:px-5 py-3 bg-slate-950/75 border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#C86D24]/20 border border-[#C86D24]/45 text-[#FDBA74] text-[11px] font-bold whitespace-nowrap">
              <Sparkles className="w-3.5 h-3.5" />
              <span>{activeScene.chapterLabelAr}</span>
            </span>
            <span className="text-xs font-semibold text-slate-300 truncate hidden sm:inline">
              {guide.titleAr}
            </span>
          </div>

          <div className="flex items-center gap-2.5 text-[11px] font-bold">
            {isPlaying && !isMuted && isSpeaking ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-300">
                <span className="inline-flex items-end gap-0.5 h-3" aria-hidden="true">
                  <span className="w-0.5 h-2 bg-emerald-400 rounded-full animate-pulse" />
                  <span className="w-0.5 h-3 bg-emerald-300 rounded-full animate-bounce" />
                  <span className="w-0.5 h-1.5 bg-emerald-400 rounded-full animate-pulse" />
                </span>
                <span>جارٍ الشرح الصوتي</span>
              </span>
            ) : isPlaying && (isMuted || !speechSupported) ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 text-slate-300">
                <VolumeX className="w-3 h-3" />
                <span>عرض مرئي صامت</span>
              </span>
            ) : null}

            <span className="text-slate-400 tabular-nums">
              مشهد {sceneIndex + 1} / {scenes.length}
            </span>
          </div>
        </div>

        {/* Visual Animated Stage */}
        <div
          onClick={handleTogglePlay}
          className="relative min-h-[320px] sm:min-h-[370px] px-5 sm:px-8 py-6 sm:py-8 flex flex-col justify-center cursor-pointer select-none overflow-hidden"
          style={{
            background:
              'radial-gradient(circle at 82% 18%, rgba(200, 109, 36, 0.22), transparent 44%), radial-gradient(circle at 18% 85%, rgba(15, 118, 110, 0.22), transparent 46%), linear-gradient(145deg, #0E1822 0%, #142434 55%, #0D1721 100%)',
          }}
        >
          {/* Animated Scene Content (keyed by activeScene.id for crisp fade/slide entrance) */}
          <div
            key={activeScene.id}
            className="relative z-10 w-full max-w-3xl mx-auto transition-all duration-300"
          >
            {/* SCENE KIND 1: INTRO */}
            {activeScene.kind === 'intro' && (
              <div className="text-center space-y-4">
                <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 border border-white/15 text-amber-300 text-xs font-bold">
                  <ShieldCheck className="w-4 h-4" />
                  <span>التدريب التشغيلي التفاعلي · منصة سند</span>
                </div>
                <h3 className="font-display text-2xl sm:text-4xl font-extrabold text-white leading-tight">
                  {guide.titleAr}
                </h3>
                <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
                  <span className="px-3 py-1 rounded-lg bg-[#C86D24] text-white font-bold">
                    {guide.badgeAr}
                  </span>
                  <span className="px-3 py-1 rounded-lg bg-white/10 text-slate-200 font-semibold">
                    التبعية: {guide.reportsToAr}
                  </span>
                </div>
                <p className="text-sm sm:text-base text-slate-200 leading-relaxed max-w-2xl mx-auto bg-white/5 border border-white/10 rounded-2xl p-4">
                  {guide.summaryAr}
                </p>
              </div>
            )}

            {/* SCENE KIND 2: ICON & BUTTON SPOTLIGHT */}
            {activeScene.kind === 'icon' && activeScene.iconItem && (
              <div className="space-y-4">
                {/* Stylized App Screen Mockup Preview */}
                <div className="rounded-2xl bg-slate-900/90 border border-white/15 overflow-hidden shadow-lg">
                  <div className="px-4 py-2.5 bg-slate-950/90 border-b border-white/10 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5" aria-hidden="true">
                      <span className="w-2.5 h-2.5 rounded-full bg-rose-400/80" />
                      <span className="w-2.5 h-2.5 rounded-full bg-amber-400/80" />
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-400/80" />
                    </div>
                    <span className="text-[11px] font-semibold text-slate-400 truncate">
                      شاشة {guide.titleAr} — منصة سند
                    </span>
                    <span className="text-[11px] font-bold text-amber-300 tabular-nums">
                      أيقونة {activeScene.iconIndex} / {activeScene.totalIcons}
                    </span>
                  </div>

                  <div className="p-4 sm:p-5 space-y-4">
                    {/* Highlighted Interactive Icon Pill */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-gradient-to-l from-[#C86D24]/25 via-[#C86D24]/15 to-transparent border border-[#FDBA74]/50">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-xl bg-[#C86D24] text-white flex items-center justify-center shrink-0 shadow-md ring-4 ring-[#C86D24]/25">
                          <LayoutGrid className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[11px] font-bold text-amber-300">
                            الأيقونة / الزر المحدّد
                          </div>
                          <h4 className="font-display text-base sm:text-xl font-extrabold text-white leading-snug">
                            {activeScene.iconItem.nameAr}
                          </h4>
                        </div>
                      </div>

                      <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-950/80 border border-white/15 text-xs font-bold text-sky-300 shrink-0 self-start sm:self-center">
                        <Compass className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        <span>{activeScene.iconItem.locationAr}</span>
                      </div>
                    </div>

                    {/* Usage Explanation Box */}
                    <div className="p-4 rounded-xl bg-white/5 border border-white/10">
                      <div className="text-[11px] font-bold text-teal-300 mb-1">
                        كيف تستخدمها عملياً؟
                      </div>
                      <p className="text-sm sm:text-base text-slate-100 leading-relaxed">
                        {activeScene.iconItem.usageAr}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* SCENE KIND 3: DAILY WORKFLOW STEPS */}
            {activeScene.kind === 'workflow' && activeScene.workflowSteps && (
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-teal-500/20 border border-teal-400/40 text-teal-300 flex items-center justify-center shrink-0">
                    <ClipboardList className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="font-display text-xl sm:text-2xl font-extrabold text-white">
                      {activeScene.titleAr}
                    </h4>
                    <p className="text-xs text-slate-300">{activeScene.subtitleAr}</p>
                  </div>
                </div>

                <div className="space-y-3">
                  {activeScene.workflowSteps.map((step) => (
                    <div
                      key={step.number}
                      className="flex items-start gap-3.5 p-4 rounded-2xl bg-white/8 border border-white/12"
                    >
                      <span className="w-8 h-8 rounded-full bg-teal-500 text-slate-950 font-extrabold text-sm flex items-center justify-center shrink-0 tabular-nums shadow-sm">
                        {step.number}
                      </span>
                      <p className="text-sm sm:text-base text-slate-100 leading-relaxed pt-0.5">
                        {step.text}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* SCENE KIND 4: RESPONSIBILITIES */}
            {activeScene.kind === 'responsibilities' && activeScene.bulletItems && (
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="font-display text-xl sm:text-2xl font-extrabold text-white">
                      {activeScene.titleAr}
                    </h4>
                    <p className="text-xs text-emerald-200/80">{activeScene.subtitleAr}</p>
                  </div>
                </div>

                <ul className="space-y-2.5">
                  {activeScene.bulletItems.map((item, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-3 p-3.5 rounded-xl bg-emerald-950/55 border border-emerald-500/30 text-sm sm:text-base text-emerald-50 leading-relaxed"
                    >
                      <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* SCENE KIND 5: RULES & GUARDRAILS */}
            {activeScene.kind === 'rules' && activeScene.bulletItems && (
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-rose-500/20 border border-rose-400/40 text-rose-300 flex items-center justify-center shrink-0">
                    <ShieldAlert className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="font-display text-xl sm:text-2xl font-extrabold text-white">
                      {activeScene.titleAr}
                    </h4>
                    <p className="text-xs text-rose-200/80">{activeScene.subtitleAr}</p>
                  </div>
                </div>

                <ul className="space-y-2.5">
                  {activeScene.bulletItems.map((item, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-3 p-3.5 rounded-xl bg-rose-950/50 border border-rose-500/30 text-sm sm:text-base text-rose-50 leading-relaxed"
                    >
                      <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Center Play / Replay Overlay when paused */}
          {!isPlaying && (
            <div className="absolute inset-0 z-20 bg-slate-950/40 backdrop-blur-[1px] flex items-center justify-center">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleTogglePlay();
                }}
                className="group inline-flex items-center gap-3 px-6 py-3.5 rounded-2xl bg-[#C86D24] hover:bg-[#B45D1B] text-white font-bold text-sm sm:text-base shadow-2xl ring-4 ring-[#C86D24]/30 transition-transform hover:scale-[1.02] cursor-pointer"
              >
                {isFinished ? (
                  <>
                    <RotateCcw className="w-5 h-5" />
                    <span>إعادة تشغيل الشرح بالصوت والفيديو</span>
                  </>
                ) : (
                  <>
                    <Play className="w-5 h-5 fill-current" />
                    <span>
                      {sceneIndex === 0 && sceneProgress === 0
                        ? 'ابدأ الشرح التفاعلي بالصوت والفيديو'
                        : 'استكمال الشرح بالصوت والفيديو'}
                    </span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>

        {/* Synchronized Arabic Subtitles / Captions Bar */}
        {showCaptions && (
          <div className="px-4 sm:px-6 py-2.5 bg-slate-950/90 border-t border-white/10 text-center">
            <p className="text-xs sm:text-[13px] text-amber-100/95 leading-relaxed">
              {activeScene.narrationAr}
            </p>
          </div>
        )}

        {/* Segmented Chapter Scrubber Timeline */}
        <div className="px-4 pt-3 pb-1.5 bg-slate-950 border-t border-white/10">
          <div className="flex items-center gap-1" role="tablist" aria-label="مشاهد الشرح">
            {scenes.map((sc, idx) => {
              const fillPct =
                idx < sceneIndex ? 100 : idx === sceneIndex ? Math.max(0, sceneProgress) : 0;
              return (
                <button
                  key={sc.id}
                  type="button"
                  title={`${idx + 1}. ${sc.titleAr}`}
                  aria-label={`الانتقال إلى مشهد ${idx + 1}: ${sc.titleAr}`}
                  onClick={() => handleJumpToScene(idx, true)}
                  className="group relative flex-1 h-2 rounded-full bg-white/15 overflow-hidden cursor-pointer hover:h-2.5 transition-all"
                >
                  <span
                    className={`block h-full rounded-full transition-[width] duration-100 ${
                      idx === sceneIndex ? 'bg-[#F59E0B]' : 'bg-[#C86D24]'
                    }`}
                    style={{ width: `${fillPct}%` }}
                  />
                </button>
              );
            })}
          </div>
        </div>

        {/* Bottom Video Transport Controls */}
        <div className="px-4 py-3 bg-slate-950 flex flex-wrap items-center justify-between gap-2 text-white">
          {/* Primary Play / Prev / Next / Replay Controls */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleTogglePlay}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#C86D24] hover:bg-[#B45D1B] text-white text-xs font-bold transition-colors cursor-pointer"
            >
              {isPlaying ? (
                <>
                  <Pause className="w-4 h-4" />
                  <span>إيقاف مؤقت</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-current" />
                  <span>{isFinished ? 'إعادة' : 'تشغيل'}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleJumpToScene(sceneIndex - 1, isPlaying)}
              disabled={sceneIndex === 0}
              aria-label="المشهد السابق"
              title="المشهد السابق"
              className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center transition-colors cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => handleJumpToScene(sceneIndex + 1, isPlaying)}
              disabled={sceneIndex >= scenes.length - 1}
              aria-label="المشهد التالي"
              title="المشهد التالي"
              className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={handleReplay}
              aria-label="إعادة من البداية"
              title="إعادة من البداية"
              className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>

            <span className="text-[11px] font-semibold text-slate-400 tabular-nums mr-1.5 hidden sm:inline">
              {formatSeconds(elapsedEstimatedSeconds)} / {formatSeconds(totalEstimatedSeconds)}
            </span>
          </div>

          {/* Audio / Speed / Subtitles Controls */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleCycleSpeed}
              title="تغيير سرعة الشرح"
              className="px-2.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-amber-200 tabular-nums transition-colors cursor-pointer"
            >
              {playbackRate}×
            </button>

            <button
              type="button"
              onClick={() => setShowCaptions((prev) => !prev)}
              title="إظهار أو إخفاء النص المتزامن"
              className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                showCaptions
                  ? 'bg-sky-500/20 text-sky-200 border border-sky-400/35'
                  : 'bg-white/10 text-slate-300 hover:bg-white/20'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">النص</span>
            </button>

            <button
              type="button"
              onClick={() => setIsMuted((prev) => !prev)}
              title={isMuted ? 'تشغيل التعليق الصوتي' : 'كتم التعليق الصوتي'}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                isMuted
                  ? 'bg-rose-500/20 text-rose-200 border border-rose-400/35'
                  : 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/35'
              }`}
            >
              {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              <span className="hidden sm:inline">{isMuted ? 'صامت' : 'الصوت مفعل'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Quick Chapter Jump Strip */}
      <div className="bg-white rounded-xl border border-slate-200 p-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold text-slate-500 px-1">الانتقال السريع للفصول:</span>
          {chapterShortcuts.map((ch) => {
            const isCurrentKind = activeScene.kind === ch.kind;
            return (
              <button
                key={ch.kind}
                type="button"
                onClick={() => handleJumpToScene(ch.index, true)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  isCurrentKind
                    ? 'bg-[#13202C] text-white'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                }`}
              >
                {ch.label}
              </button>
            );
          })}
        </div>
        {!speechSupported && (
          <span className="text-[11px] text-amber-700 font-semibold">
            المتصفح يعمل بوضع العرض المرئي التلقائي (الصوت غير مدعوم في هذا الجهاز)
          </span>
        )}
      </div>
    </div>
  );
};
