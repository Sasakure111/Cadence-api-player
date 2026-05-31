import {
  ListOrdered,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { usePlayerStore } from '../stores/playerStore';
import { formatTime } from '../utils/formatTime';
import type { PlayMode } from '../types';

const MODE_ORDER: PlayMode[] = ['sequence', 'loop', 'single', 'shuffle'];
const MODE_LABEL: Record<PlayMode, string> = {
  sequence: '顺序播放',
  loop: '列表循环',
  single: '单曲循环',
  shuffle: '随机播放',
};

function ModeIcon({ mode }: { mode: PlayMode }) {
  if (mode === 'loop') return <Repeat size={17} />;
  if (mode === 'single') return <Repeat1 size={17} />;
  if (mode === 'shuffle') return <Shuffle size={17} />;
  return <ListOrdered size={17} />;
}

function VolumeIcon({ muted, volume }: { muted: boolean; volume: number }) {
  if (muted || volume === 0) return <VolumeX size={17} />;
  if (volume < 0.5) return <Volume1 size={17} />;
  return <Volume2 size={17} />;
}

interface PlayerBarProps {
  onToggle: () => void;
  onNext: () => void;
  onPrevious: () => void;
  onSeek: (time: number) => void;
}

export function PlayerBar({ onToggle, onNext, onPrevious, onSeek }: PlayerBarProps) {
  const currentSong = usePlayerStore((state) => state.currentSong);
  const isPlaying = usePlayerStore((state) => state.isPlaying);
  const currentTime = usePlayerStore((state) => state.currentTime);
  const duration = usePlayerStore((state) => state.duration);
  const volume = usePlayerStore((state) => state.volume);
  const setVolume = usePlayerStore((state) => state.setVolume);
  const playMode = usePlayerStore((state) => state.playMode);
  const setPlayMode = usePlayerStore((state) => state.setPlayMode);

  // 静音：记住静音前的音量，恢复时还原。
  const [mutedVolume, setMutedVolume] = useState<number | null>(null);
  const muted = volume === 0;
  // 进度条 hover 预览。
  const trackRef = useRef<HTMLInputElement | null>(null);
  const [hover, setHover] = useState<{ x: number; time: number } | null>(null);

  const progress = duration ? currentTime / duration : 0;
  const cycleMode = () => setPlayMode(MODE_ORDER[(MODE_ORDER.indexOf(playMode) + 1) % MODE_ORDER.length]);

  function toggleMute() {
    if (muted) {
      setVolume(mutedVolume && mutedVolume > 0 ? mutedVolume : 0.85);
      setMutedVolume(null);
    } else {
      setMutedVolume(volume);
      setVolume(0);
    }
  }

  function onTrackHover(event: ReactPointerEvent<HTMLInputElement>) {
    const el = trackRef.current;
    if (!el || !duration) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    setHover({ x: event.clientX - rect.left, time: ratio * duration });
  }

  return (
    <footer className="playerBar">
      <div className="miniSong">
        {currentSong?.picUrl ? <img src={currentSong.picUrl} alt="" /> : <div />}
        <span>
          <strong>{currentSong?.name || '未播放'}</strong>
          <small>{currentSong?.artists || '准备就绪'}</small>
        </span>
      </div>
      <div className="transport">
        <div className="buttons">
          <button className="roundButton" onClick={cycleMode} aria-label={MODE_LABEL[playMode]} title={MODE_LABEL[playMode]}>
            <ModeIcon mode={playMode} />
          </button>
          <button className="roundButton" onClick={onPrevious} aria-label="上一首"><SkipBack size={18} /></button>
          <button className="roundButton primary" onClick={onToggle} aria-label="播放暂停">
            {isPlaying ? <Pause size={20} /> : <Play size={20} />}
          </button>
          <button className="roundButton" onClick={onNext} aria-label="下一首"><SkipForward size={18} /></button>
        </div>
        <label className="progress">
          <small>{formatTime(currentTime)}</small>
          <div className="progressTrack">
            <input
              ref={trackRef}
              type="range"
              min="0"
              max={Math.max(duration, 1)}
              value={Math.min(currentTime, duration || 1)}
              onChange={(event) => onSeek(Number(event.target.value))}
              onPointerMove={onTrackHover}
              onPointerLeave={() => setHover(null)}
              style={{ ['--progress' as string]: `${progress * 100}%` }}
            />
            {hover ? (
              <span className="seekPreview" style={{ left: `${hover.x}px` }}>
                {formatTime(hover.time)}
              </span>
            ) : null}
          </div>
          <small>{formatTime(duration)}</small>
        </label>
      </div>
      <div className="volume">
        <button className="iconButton" onClick={toggleMute} aria-label={muted ? '取消静音' : '静音'} title={muted ? '取消静音' : '静音'}>
          <VolumeIcon muted={muted} volume={volume} />
        </button>
        <input
          type="range"
          min="0"
          max="1"
          step="0.01"
          value={volume}
          onChange={(event) => setVolume(Number(event.target.value))}
        />
        <small className="volumePct">{Math.round(volume * 100)}</small>
      </div>
    </footer>
  );
}
