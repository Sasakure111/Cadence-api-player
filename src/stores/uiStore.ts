import { create } from 'zustand';

export type Layout = 'landscape' | 'portrait';

// 视觉特效（粒子 + 唱片脉冲）强度档位。off=关闭，其余为强度倍率档。
export type FxLevel = 'off' | 'low' | 'medium' | 'high';
const FX_ORDER: FxLevel[] = ['off', 'low', 'medium', 'high'];
const FX_GAIN: Record<FxLevel, number> = { off: 0, low: 0.6, medium: 1, high: 1.7 };
export const FX_LABEL: Record<FxLevel, string> = { off: '特效关', low: '特效弱', medium: '特效中', high: '特效强' };

/** 档位 → 强度倍率，喂给粒子与唱片脉冲。 */
export function fxGain(level: FxLevel): number {
  return FX_GAIN[level];
}

// 唱片脉冲驱动方式：'kick'=实时鼓点突变（零延迟、跟每一下底鼓）；
// 'bpm'=按全曲平均 BPM 的节拍器时钟（osu 同款，永远踩点、不漏拍）。
export type PulseMode = 'kick' | 'bpm';
export const PULSE_LABEL: Record<PulseMode, string> = { kick: '鼓点', bpm: 'BPM' };

const STORAGE_KEY = 'ui-layout';
const FX_KEY = 'ui-fx-level';
const PULSE_KEY = 'ui-pulse-mode';

function loadLayout(): Layout {
  return localStorage.getItem(STORAGE_KEY) === 'portrait' ? 'portrait' : 'landscape';
}

function loadFx(): FxLevel {
  const raw = localStorage.getItem(FX_KEY);
  return raw && (FX_ORDER as string[]).includes(raw) ? (raw as FxLevel) : 'medium';
}

function loadPulseMode(): PulseMode {
  return localStorage.getItem(PULSE_KEY) === 'bpm' ? 'bpm' : 'kick';
}

interface UiState {
  layout: Layout;
  fxLevel: FxLevel;
  pulseMode: PulseMode;
  setLayout: (layout: Layout) => void;
  toggleLayout: () => void;
  setFxLevel: (level: FxLevel) => void;
  cycleFx: () => void;
  togglePulseMode: () => void;
}

export const useUiStore = create<UiState>((set, get) => ({
  layout: loadLayout(),
  fxLevel: loadFx(),
  pulseMode: loadPulseMode(),
  setLayout: (layout) => {
    localStorage.setItem(STORAGE_KEY, layout);
    set({ layout });
  },
  toggleLayout: () => get().setLayout(get().layout === 'portrait' ? 'landscape' : 'portrait'),
  setFxLevel: (level) => {
    localStorage.setItem(FX_KEY, level);
    set({ fxLevel: level });
  },
  cycleFx: () => {
    const next = FX_ORDER[(FX_ORDER.indexOf(get().fxLevel) + 1) % FX_ORDER.length];
    get().setFxLevel(next);
  },
  togglePulseMode: () => {
    const next: PulseMode = get().pulseMode === 'bpm' ? 'kick' : 'bpm';
    localStorage.setItem(PULSE_KEY, next);
    set({ pulseMode: next });
  },
}));
