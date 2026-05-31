import { Bot, Library, ListMusic, Pause, Play, Search, Settings2, SkipBack, SkipForward, SquarePen } from 'lucide-react';
import { useMemo } from 'react';
import type { RefObject } from 'react';
import { AiChatBody } from './AiChatBody';
import { FxToggle } from './FxToggle';
import { PulseModeToggle } from './PulseModeToggle';
import { PortraitWave } from './PortraitWave';
import type { AiChat } from '../hooks/useAiChat';
import { useDiscPulse } from '../hooks/useDiscPulse';
import { fxGain, useUiStore } from '../stores/uiStore';
import type { PulseMode } from '../stores/uiStore';
import type { BpmInfo } from '../services/api';
import { usePlayerStore } from '../stores/playerStore';
import { activeLineIndex, parseLrc } from '../utils/lrcParser';
import { formatTime } from '../utils/formatTime';

interface PortraitShellProps {
  ai: AiChat;
  onToggle: () => void;
  onNext: () => void;
  onPrevious: () => void;
  onSeek: (time: number) => void;
  onOpenSearch: () => void;
  onOpenQueue: () => void;
  onOpenLibrary: () => void;
  /** 高平滑 analyser，给顶部点阵音浪（看着柔）。 */
  analyserRef: RefObject<AnalyserNode | null>;
  /** 低平滑 analyser，专供唱片节拍脉冲。 */
  beatAnalyserRef: RefObject<AnalyserNode | null>;
  /** 音频元素，BPM 时钟模式读 currentTime 算相位。 */
  audioRef: RefObject<HTMLAudioElement | null>;
  pulseMode: PulseMode;
  bpmInfo: BpmInfo | null;
}

// 竖屏形态：单列竖排——精简 now-playing + 控制 + 工具入口 + AI DJ 聊天流。
export function PortraitShell({
  ai,
  onToggle,
  onNext,
  onPrevious,
  onSeek,
  onOpenSearch,
  onOpenQueue,
  onOpenLibrary,
  analyserRef,
  beatAnalyserRef,
  audioRef,
  pulseMode,
  bpmInfo,
}: PortraitShellProps) {
  const currentSong = usePlayerStore((state) => state.currentSong);
  const isPlaying = usePlayerStore((state) => state.isPlaying);
  const currentTime = usePlayerStore((state) => state.currentTime);
  const duration = usePlayerStore((state) => state.duration);
  const lyrics = usePlayerStore((state) => state.lyrics);
  const lyricsTrans = usePlayerStore((state) => state.lyricsTrans);

  const progress = duration ? currentTime / duration : 0;
  const gain = fxGain(useUiStore((state) => state.fxLevel));
  const pulseRef = useDiscPulse(beatAnalyserRef, isPlaying, gain, { mode: pulseMode, bpm: bpmInfo, audioRef });

  // 当前高亮歌词单行（带翻译时拼在一起）。
  const currentLyric = useMemo(() => {
    const parsed = parseLrc(lyrics, lyricsTrans);
    if (!parsed.synced) return '';
    const index = activeLineIndex(parsed.lines, currentTime);
    const line = index >= 0 ? parsed.lines[index] : null;
    if (!line) return '';
    return line.trans ? `${line.text}  ·  ${line.trans}` : line.text;
  }, [lyrics, lyricsTrans, currentTime]);

  return (
    <main className="portraitMain">
      <section className="pNow">
        <div className="pNowFx fxCluster">
          <PulseModeToggle />
          <FxToggle />
        </div>
        {/* 顶部倒挂点阵音浪：铺在唱片之后、歌词之上方区域，特效关闭时不挂载。 */}
        {gain > 0 ? <PortraitWave analyserRef={analyserRef} playing={isPlaying} gain={gain} /> : null}
        <div className="pPulse" ref={pulseRef}>
          <div className={`pDisc ${isPlaying ? 'playing' : ''}`}>
            {currentSong?.picUrl ? <img src={currentSong.picUrl} alt={currentSong.name} /> : <span>♪</span>}
            <i aria-hidden="true" />
          </div>
        </div>
        <h2>{currentSong?.name || '还没有播放'}</h2>
        <p>{currentSong ? currentSong.artists : '和 DJ 聊聊，让它为你点歌'}</p>
        {currentLyric ? <div className="pLyricLine">{currentLyric}</div> : null}
      </section>

      <section className="pTransport">
        <div className="buttons">
          <button className="roundButton" onClick={onPrevious} aria-label="上一首"><SkipBack size={18} /></button>
          <button className="roundButton primary" onClick={onToggle} aria-label="播放暂停">
            {isPlaying ? <Pause size={20} /> : <Play size={20} />}
          </button>
          <button className="roundButton" onClick={onNext} aria-label="下一首"><SkipForward size={18} /></button>
        </div>
        <label className="progress">
          <small>{formatTime(currentTime)}</small>
          <input
            type="range"
            min="0"
            max={Math.max(duration, 1)}
            value={Math.min(currentTime, duration || 1)}
            onChange={(event) => onSeek(Number(event.target.value))}
            style={{ ['--progress' as string]: `${progress * 100}%` }}
          />
          <small>{formatTime(duration)}</small>
        </label>
      </section>

      <nav className="pToolbar">
        <button onClick={onOpenSearch}><Search size={16} /> 搜索</button>
        <button onClick={onOpenQueue}><ListMusic size={16} /> 队列</button>
        <button onClick={onOpenLibrary}><Library size={16} /> 歌单</button>
      </nav>

      <section className="pChat">
        <header className="pChatHead">
          <span><Bot size={16} /> AI DJ</span>
          <small className={ai.config?.ready ? 'ready' : ''}>{ai.statusText}</small>
          <button
            className="iconButton"
            onClick={ai.startNewConversation}
            disabled={ai.loading || ai.messages.length === 0}
            aria-label="新对话"
            title="新对话（清空记忆）"
          >
            <SquarePen size={15} />
          </button>
          <button
            className={`iconButton${ai.showTools ? ' active' : ''}`}
            onClick={() => ai.setShowTools((value) => !value)}
            aria-label="工具开关"
            aria-pressed={ai.showTools}
            title="工具开关"
          >
            <Settings2 size={15} />
          </button>
        </header>
        <div className="pChatBody">
          <AiChatBody ai={ai} emptyHint="和 DJ 聊聊，点歌、解读、生成歌单" />
        </div>
      </section>
    </main>
  );
}
