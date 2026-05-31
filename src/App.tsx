import { X } from 'lucide-react';
import { AiPanel } from './components/AiPanel';
import { LibraryPanel } from './components/LibraryPanel';
import { LoginModal } from './components/LoginModal';
import { NowPlaying } from './components/NowPlaying';
import { PlayerBar } from './components/PlayerBar';
import { PortraitShell } from './components/PortraitShell';
import { QueuePanel } from './components/QueuePanel';
import { SearchPane } from './components/SearchPane';
import { TitleBar } from './components/TitleBar';
import { useAiChat } from './hooks/useAiChat';
import { useAudioPlayer } from './hooks/useAudioPlayer';
import { useResizableColumns } from './hooks/useResizableColumns';
import { useSongBpm } from './hooks/useSongBpm';
import { loginStatus } from './services/api';
import { usePlayerStore } from './stores/playerStore';
import { useUiStore } from './stores/uiStore';
import { useUserStore } from './stores/userStore';
import type { Song } from './types';
import { useCallback, useEffect, useRef, useState } from 'react';

export default function App() {
  const player = useAudioPlayer();
  const ai = useAiChat();
  const columns = useResizableColumns();
  const layout = useUiStore((state) => state.layout);
  // 唱片脉冲：鼓点 / BPM 时钟。BPM 仅在该模式下才解码计算（鼓点模式零开销）。
  const pulseMode = useUiStore((state) => state.pulseMode);
  const bpmInfo = useSongBpm(pulseMode === 'bpm');
  const setError = usePlayerStore((state) => state.setError);
  const volume = usePlayerStore((state) => state.volume);
  const error = usePlayerStore((state) => state.error);
  const setLogin = useUserStore((state) => state.setLogin);
  const [loginOpen, setLoginOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);

  const openLogin = useCallback(() => setLoginOpen(true), []);
  const closeLogin = useCallback(() => setLoginOpen(false), []);
  const openLibrary = useCallback(() => setLibraryOpen(true), []);
  const closeLibrary = useCallback(() => setLibraryOpen(false), []);

  // 播放整张歌单：替换队列并从指定位置开始。
  const playList = useCallback(
    (tracks: Song[], startIndex: number) => {
      usePlayerStore.getState().setQueue(tracks);
      void player.playAt(startIndex);
    },
    [player],
  );

  const seek = useCallback(
    (time: number) => {
      if (player.audioRef.current) player.audioRef.current.currentTime = time;
    },
    [player.audioRef],
  );

  useEffect(() => {
    if (player.audioRef.current) {
      player.audioRef.current.volume = volume;
    }
  }, [player.audioRef, volume]);

  // 启动时拉一次登录状态：若已存 cookie 则恢复登录显示。
  useEffect(() => {
    loginStatus()
      .then((status) => setLogin(status.profile))
      .catch(() => undefined);
  }, [setLogin]);

  // 形态切换时联动 Tauri 窗口尺寸（浏览器预览无 Tauri，静默忽略）。
  // 首次挂载若是横屏则跳过（窗口已是配置里的默认大小，避免每次热重载重新居中）。
  const firstResize = useRef(true);
  useEffect(() => {
    const isFirst = firstResize.current;
    firstResize.current = false;
    if (isFirst && layout === 'landscape') return;
    let active = true;
    (async () => {
      try {
        const [{ getCurrentWindow }, { LogicalSize }] = await Promise.all([
          import('@tauri-apps/api/window'),
          import('@tauri-apps/api/dpi'),
        ]);
        if (!active) return;
        const win = getCurrentWindow();
        // 竖屏放宽到 420×860：760 高度挤不下 pNow + 控制 + 工具栏 + AI 聊天，初始会显示不全。
        const min = layout === 'portrait' ? new LogicalSize(380, 640) : new LogicalSize(960, 600);
        const size = layout === 'portrait' ? new LogicalSize(420, 860) : new LogicalSize(1180, 780);
        // setMinSize 单独兜底：它需要 set-min-size 权限，缺权限/不支持时只跳过下限约束，
        // 绝不能连累后面的 setSize（这正是之前“切换后尺寸不变”的成因）。
        try {
          await win.setMinSize(min);
        } catch {
          // 忽略：下限约束不是必需的，尺寸切换才是关键。
        }
        if (!active) return;
        await win.setSize(size);
        await win.center();
      } catch {
        // 非 Tauri 环境忽略。
      }
    })();
    return () => {
      active = false;
    };
  }, [layout]);

  const playFromSearch = useCallback(
    (song: Song) => {
      void player.enqueueAndPlay(song);
      setSearchOpen(false);
    },
    [player],
  );

  // 仅加入队列、不打断当前播放。
  const enqueue = useCallback((song: Song) => {
    usePlayerStore.getState().addToQueue(song);
  }, []);

  // 删除了当前正在播放的歌：若队列还有补位的歌则续播，否则停。
  const handleRemoveCurrent = useCallback(
    (nextIndex: number) => {
      if (nextIndex >= 0) void player.playAt(nextIndex);
      else player.clear();
    },
    [player],
  );

  return (
    <div className={`appShell ${layout}`}>
      <TitleBar onLogin={openLogin} />

      {layout === 'portrait' ? (
        <PortraitShell
          ai={ai}
          onToggle={() => void player.toggle()}
          onNext={player.next}
          onPrevious={player.previous}
          onSeek={seek}
          onOpenSearch={() => setSearchOpen(true)}
          onOpenQueue={() => setQueueOpen(true)}
          onOpenLibrary={openLibrary}
          analyserRef={player.analyserRef}
          beatAnalyserRef={player.beatAnalyserRef}
          audioRef={player.audioRef}
          pulseMode={pulseMode}
          bpmInfo={bpmInfo}
        />
      ) : (
        <>
          <div className="workspace" style={{ gridTemplateColumns: columns.gridTemplateColumns }}>
            <SearchPane
              onPlay={(song) => void player.enqueueAndPlay(song)}
              onEnqueue={enqueue}
              onOpenLibrary={openLibrary}
            />
            <div
              className={`gutter${columns.active === 'left' ? ' active' : ''}`}
              onPointerDown={columns.startResize('left')}
              role="separator"
              aria-orientation="vertical"
              aria-label="调整搜索栏宽度"
            />
            <NowPlaying
              onSeek={seek}
              analyserRef={player.analyserRef}
              beatAnalyserRef={player.beatAnalyserRef}
              audioRef={player.audioRef}
              pulseMode={pulseMode}
              bpmInfo={bpmInfo}
            />
            <div
              className={`gutter${columns.active === 'right' ? ' active' : ''}`}
              onPointerDown={columns.startResize('right')}
              role="separator"
              aria-orientation="vertical"
              aria-label="调整播放列表宽度"
            />
            <QueuePanel
              onPlayAt={(index) => void player.playAt(index)}
              onClear={player.clear}
              onRemoveCurrent={handleRemoveCurrent}
            />
          </div>
          <PlayerBar onToggle={() => void player.toggle()} onNext={player.next} onPrevious={player.previous} onSeek={seek} />
          <AiPanel ai={ai} />
        </>
      )}

      {/* crossOrigin 必需：音频跨域(:1420→:18848)，无 CORS 时 AnalyserNode 只能读到全 0、
          粒子不会律动。后端 CORS 为 *，故安全；设在此处早于 playAt 赋 src。 */}
      <audio ref={player.audioRef} preload="metadata" crossOrigin="anonymous" />
      <LoginModal open={loginOpen} onClose={closeLogin} />
      <LibraryPanel open={libraryOpen} onClose={closeLibrary} onPlay={playList} />

      {searchOpen ? (
        <div className="modalMask" onClick={() => setSearchOpen(false)}>
          <div className="portraitDrawer" onClick={(event) => event.stopPropagation()}>
            <button className="modalClose iconButton" onClick={() => setSearchOpen(false)} aria-label="关闭">
              <X size={16} />
            </button>
            <SearchPane
              onPlay={playFromSearch}
              onEnqueue={enqueue}
              onOpenLibrary={() => {
                setSearchOpen(false);
                openLibrary();
              }}
            />
          </div>
        </div>
      ) : null}

      {queueOpen ? (
        <div className="modalMask" onClick={() => setQueueOpen(false)}>
          <div className="portraitDrawer" onClick={(event) => event.stopPropagation()}>
            <button className="modalClose iconButton" onClick={() => setQueueOpen(false)} aria-label="关闭">
              <X size={16} />
            </button>
            <QueuePanel
              onPlayAt={(index) => {
                void player.playAt(index);
                setQueueOpen(false);
              }}
              onClear={player.clear}
              onRemoveCurrent={handleRemoveCurrent}
            />
          </div>
        </div>
      ) : null}

      {error ? (
        <button className="toast" onClick={() => setError(null)}>
          {error}
        </button>
      ) : null}
    </div>
  );
}
