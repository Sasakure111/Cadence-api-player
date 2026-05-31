import { create } from 'zustand';
import type { PlayMode, Song } from '../types';

// 音量与播放模式跨会话保留（与 uiStore 的 layout / 列宽持久化保持一致）。
const VOLUME_KEY = 'player-volume';
const MODE_KEY = 'player-mode';
const MODES: PlayMode[] = ['sequence', 'loop', 'single', 'shuffle'];

function loadVolume(): number {
  const raw = Number(localStorage.getItem(VOLUME_KEY));
  return Number.isFinite(raw) && raw >= 0 && raw <= 1 ? raw : 0.85;
}

function loadMode(): PlayMode {
  const raw = localStorage.getItem(MODE_KEY);
  return raw && (MODES as string[]).includes(raw) ? (raw as PlayMode) : 'sequence';
}

interface PlayerState {
  currentSong: Song | null;
  currentIndex: number;
  queue: Song[];
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  playMode: PlayMode;
  lyrics: string;
  lyricsTrans: string;
  error: string | null;
  setCurrentSong: (song: Song | null, index?: number) => void;
  setQueue: (queue: Song[]) => void;
  addToQueue: (song: Song) => number;
  // 从队列移除指定下标的歌；返回被移除的是否就是当前播放曲（调用方据此决定是否切歌）。
  removeFromQueue: (index: number) => { removedCurrent: boolean };
  // 队列内拖拽排序：把 from 移到 to，并同步维护 currentIndex 指向同一首歌。
  moveInQueue: (from: number, to: number) => void;
  clearQueue: () => void;
  setPlayback: (isPlaying: boolean) => void;
  setProgress: (currentTime: number, duration: number) => void;
  setVolume: (volume: number) => void;
  setPlayMode: (mode: PlayMode) => void;
  setLyrics: (lyrics: string, translation?: string) => void;
  setError: (error: string | null) => void;
}

export const usePlayerStore = create<PlayerState>((set, get) => ({
  currentSong: null,
  currentIndex: -1,
  queue: [],
  isPlaying: false,
  currentTime: 0,
  duration: 0,
  volume: loadVolume(),
  playMode: loadMode(),
  lyrics: '播放歌曲后会显示歌词。',
  lyricsTrans: '',
  error: null,
  setCurrentSong: (song, index = get().currentIndex) => set({ currentSong: song, currentIndex: index }),
  setQueue: (queue) => set({ queue }),
  addToQueue: (song) => {
    const queue = [...get().queue, song];
    set({ queue });
    return queue.length - 1;
  },
  removeFromQueue: (index) => {
    const { queue, currentIndex } = get();
    if (index < 0 || index >= queue.length) return { removedCurrent: false };
    const next = queue.slice(0, index).concat(queue.slice(index + 1));
    const removedCurrent = index === currentIndex;
    // 删的是当前曲之前的项 → 当前曲下标左移一位；删的就是当前曲 → 指向原位（下一首递补）。
    let nextIndex = currentIndex;
    if (index < currentIndex) nextIndex = currentIndex - 1;
    else if (removedCurrent) nextIndex = Math.min(currentIndex, next.length - 1);
    set({ queue: next, currentIndex: next.length ? nextIndex : -1 });
    return { removedCurrent };
  },
  moveInQueue: (from, to) => {
    const { queue, currentIndex } = get();
    if (from === to || from < 0 || to < 0 || from >= queue.length || to >= queue.length) return;
    const next = [...queue];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    // 维护 currentIndex 始终指向“同一首正在播放的歌”在新数组里的位置。
    let nextIndex = currentIndex;
    if (currentIndex === from) {
      nextIndex = to;
    } else if (from < currentIndex && to >= currentIndex) {
      nextIndex = currentIndex - 1;
    } else if (from > currentIndex && to <= currentIndex) {
      nextIndex = currentIndex + 1;
    }
    set({ queue: next, currentIndex: nextIndex });
  },
  clearQueue: () =>
    set({ queue: [], currentIndex: -1, currentSong: null, lyrics: '播放歌曲后会显示歌词。', lyricsTrans: '' }),
  setPlayback: (isPlaying) => set({ isPlaying }),
  setProgress: (currentTime, duration) => set({ currentTime, duration }),
  setVolume: (volume) => {
    localStorage.setItem(VOLUME_KEY, String(volume));
    set({ volume });
  },
  setPlayMode: (playMode) => {
    localStorage.setItem(MODE_KEY, playMode);
    set({ playMode });
  },
  setLyrics: (lyrics, translation = '') => set({ lyrics, lyricsTrans: translation }),
  setError: (error) => set({ error }),
}));
