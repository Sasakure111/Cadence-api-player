import { useEffect, useMemo, useRef } from 'react';
import type { RefObject } from 'react';
import { usePlayerStore } from '../stores/playerStore';
import { activeLineIndex, parseLrc } from '../utils/lrcParser';
import { SpectrumParticles } from './SpectrumParticles';
import { FxToggle } from './FxToggle';
import { PulseModeToggle } from './PulseModeToggle';
import { useDiscPulse } from '../hooks/useDiscPulse';
import { formatClock, formatDate, greeting, useNow } from '../hooks/useNow';
import { fxGain, useUiStore } from '../stores/uiStore';
import type { PulseMode } from '../stores/uiStore';
import type { BpmInfo } from '../services/api';

interface NowPlayingProps {
  onSeek: (time: number) => void;
  analyserRef: RefObject<AnalyserNode | null>;
  /** 低平滑 analyser，专供唱片节拍脉冲（与粒子用的高平滑 analyser 分开）。 */
  beatAnalyserRef: RefObject<AnalyserNode | null>;
  /** 音频元素，BPM 时钟模式读 currentTime 算相位。 */
  audioRef: RefObject<HTMLAudioElement | null>;
  pulseMode: PulseMode;
  bpmInfo: BpmInfo | null;
}

export function NowPlaying({ onSeek, analyserRef, beatAnalyserRef, audioRef, pulseMode, bpmInfo }: NowPlayingProps) {
  const currentSong = usePlayerStore((state) => state.currentSong);
  const lyrics = usePlayerStore((state) => state.lyrics);
  const lyricsTrans = usePlayerStore((state) => state.lyricsTrans);
  const isPlaying = usePlayerStore((state) => state.isPlaying);
  const currentTime = usePlayerStore((state) => state.currentTime);
  const now = useNow();
  const gain = fxGain(useUiStore((state) => state.fxLevel));
  // 唱片随节拍跳动：脉冲缩放写在外层 wrapper，内层 coverDisc 继续做 CSS 旋转，互不冲突。
  const pulseRef = useDiscPulse(beatAnalyserRef, isPlaying, gain, { mode: pulseMode, bpm: bpmInfo, audioRef });

  const parsed = useMemo(() => parseLrc(lyrics, lyricsTrans), [lyrics, lyricsTrans]);
  const activeIndex = useMemo(
    () => (parsed.synced ? activeLineIndex(parsed.lines, currentTime) : -1),
    [parsed, currentTime],
  );

  const activeRef = useRef<HTMLLIElement | null>(null);
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [activeIndex]);

  return (
    <main className="nowArea">
      {/* 当前封面做一层模糊铺底，营造氛围；无封面时不渲染。 */}
      {currentSong?.picUrl ? (
        <div className="coverBackdrop" style={{ backgroundImage: `url(${currentSong.picUrl})` }} aria-hidden="true" />
      ) : null}
      {/* 频谱粒子：模糊背景之上、封面之下。特效关闭时不挂载。 */}
      {gain > 0 ? <SpectrumParticles analyserRef={analyserRef} playing={isPlaying} gain={gain} /> : null}
      <div className="nowFx fxCluster">
        <PulseModeToggle />
        <FxToggle />
      </div>
      {currentSong ? (
        <section className="coverStage">
          <div className="coverPulse" ref={pulseRef}>
            <div className={`coverDisc ${isPlaying ? 'playing' : ''}`}>
              {currentSong.picUrl ? <img src={currentSong.picUrl} alt={currentSong.name} /> : <span>♪</span>}
              <i aria-hidden="true" />
            </div>
          </div>
          <h1>{currentSong.name}</h1>
          <p>{currentSong.artists} · {currentSong.album}</p>
        </section>
      ) : (
        // 空闲态：大时钟 + 日期 + 问候，开播后让位给封面。
        <section className="coverStage idleClock">
          <div className="clockBig">{formatClock(now)}</div>
          <div className="clockDate">{formatDate(now)}</div>
          <div className="clockGreeting">{greeting(now)} {now.getHours() >= 6 && now.getHours() < 18 ? '☀️' : '🌙'}</div>
          <p className="clockHint">从左侧搜索开始，或者让 MCP 远程点歌。</p>
        </section>
      )}
      <section className="lyricPanel">
        {parsed.synced ? (
          <ul className="lyricLines">
            {parsed.lines.map((line, index) => (
              <li
                // 时间戳可能重复，叠加下标保证 key 唯一。
                key={`${line.time}-${index}`}
                ref={index === activeIndex ? activeRef : null}
                className={index === activeIndex ? 'active' : ''}
                onClick={() => onSeek(line.time)}
              >
                <span className="lyricMain">{line.text || '♪'}</span>
                {line.trans ? <span className="lyricTrans">{line.trans}</span> : null}
              </li>
            ))}
          </ul>
        ) : (
          <pre>{lyrics}</pre>
        )}
      </section>
    </main>
  );
}
