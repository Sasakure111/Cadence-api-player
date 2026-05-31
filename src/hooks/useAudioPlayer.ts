import { useCallback, useEffect, useRef } from 'react';
import { getClientCommands, lyric, postClientStatus, searchSongs, songDetail, streamUrl } from '../services/api';
import { usePlayerStore } from '../stores/playerStore';
import type { ClientStatus, Song } from '../types';

// 注意：本 hook 刻意不订阅 store（不写 `const store = usePlayerStore()`）。
// 否则播放时 timeupdate 每秒多次 setProgress 会让所有回调与 effect 反复重建，
// 进而把指令轮询的 `primed` 不断重置、静默吞掉播放期间到达的 MCP 指令。
// 这里一律用 usePlayerStore.getState() 读状态/调 action（action 引用本身是稳定的），
// 所有 useCallback 依赖保持为空，effect 只在挂载时执行一次。
export function useAudioPlayer() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lastCommandId = useRef(0);
  // 切歌代次令牌：每次 playAt 自增，await 返回后若已不是最新一次播放则放弃写入，
  // 避免快速连点两首时「先点那首」的歌词/详情迟到覆盖「后点那首」。
  const playToken = useRef(0);

  // ── 频谱分析链路（供 SpectrumParticles 读取律动）────────────────────
  // 设计铁律：声音绝不能受影响。所以采用「旁路 tap」——
  //   source → destination   先接通，保证有声音
  //   source → analyser       仅做侧录读数据（analyser 不接回 destination）
  // 即便 analyser 那一支建失败，声音路径已先接好，照常出声。
  // 另：createMediaElementSource 对同一元素只能建一次，用 sourceBuilt 守卫。
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  // 第二个 analyser，专供节拍/打碟脉冲。和粒子那个分开是因为两者诉求相反：
  // 粒子要高平滑(0.8)看着柔；节拍要低平滑看清瞬态，否则高 BPM 的密集底鼓被抹平。
  const beatAnalyserRef = useRef<AnalyserNode | null>(null);
  const sourceBuilt = useRef(false);

  const ensureAnalyser = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || sourceBuilt.current) return;
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) {
        sourceBuilt.current = true; // 环境不支持，标记后不再重试。
        return;
      }
      const ctx = audioCtxRef.current ?? new Ctx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaElementSource(audio);
      // 关键顺序：先把声音接到输出，之后任何异常都不影响播放。
      source.connect(ctx.destination);
      sourceBuilt.current = true;
      // 侧录：analyser 只读不回流，失败也无所谓。两个 analyser 都从 source 旁路出去，
      // 互不影响也都不接回 destination。
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.8; // 粒子用：高平滑看着柔
      source.connect(analyser);
      analyserRef.current = analyser;
      // 节拍专用：低平滑保留瞬态。smoothing 越高，相邻底鼓越被平均成一条水平线，
      // 高 BPM 的密集鼓点直接被抹没（这正是之前快歌检测不到鼓点的根因）。
      const beatAnalyser = ctx.createAnalyser();
      beatAnalyser.fftSize = 256;
      beatAnalyser.smoothingTimeConstant = 0.2; // kick 的能量尖峰清晰冒头
      source.connect(beatAnalyser);
      beatAnalyserRef.current = beatAnalyser;
    } catch {
      // 频谱建链失败：保持原生播放，声音不受影响；不再重试。
      sourceBuilt.current = true;
    }
    // 用户手势内 resume，绕过 autoplay 限制。
    void audioCtxRef.current?.resume().catch(() => undefined);
  }, []);

  const playAt = useCallback(async (index: number) => {
    const store = usePlayerStore.getState();
    const song = store.queue[index];
    const audio = audioRef.current;
    if (!song || !audio) return;
    const token = (playToken.current += 1);
    const isStale = () => token !== playToken.current;
    try {
      const detail = song.picUrl ? song : (await songDetail(song.id)) || song;
      if (isStale()) return;
      const queue = [...usePlayerStore.getState().queue];
      queue[index] = detail;
      store.setQueue(queue);
      store.setCurrentSong(detail, index);
      audio.src = streamUrl(detail.id);
      audio.volume = usePlayerStore.getState().volume;
      // 在用户手势（点击播放）链路内懒建频谱分析；只会成功执行一次。
      ensureAnalyser();
      await audio.play();
      if (isStale()) return;
      store.setPlayback(true);
      const lyricResult = await lyric(detail.id);
      if (isStale()) return;
      store.setLyrics(lyricResult.original, lyricResult.translation);
    } catch (error) {
      if (isStale()) return;
      store.setError(error instanceof Error ? error.message : String(error));
    }
  }, []);

  const enqueueAndPlay = useCallback(
    async (song: Song) => {
      const index = usePlayerStore.getState().addToQueue(song);
      await playAt(index);
    },
    [playAt],
  );

  const setQueueAndPlay = useCallback(
    async (songs: Song[], startPlaying: boolean) => {
      const store = usePlayerStore.getState();
      store.setQueue(songs);
      if (startPlaying && songs.length) {
        await playAt(0);
      } else {
        store.setCurrentSong(songs[0] ?? null, songs.length ? 0 : -1);
      }
    },
    [playAt],
  );

  const toggle = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!audio.src) {
      await playAt(usePlayerStore.getState().currentIndex);
      return;
    }
    if (audio.paused) {
      // 暂停后恢复播放：浏览器可能把 AudioContext 挂起，手势内 resume。
      void audioCtxRef.current?.resume().catch(() => undefined);
      await audio.play();
    } else {
      audio.pause();
    }
  }, [playAt]);

  // auto=true 时为「自动播放下一首」（歌曲结束），会遵循 single；
  // auto=false 时为用户手动「下一首」，single 也跳到下一首。
  const advance = useCallback(
    (auto: boolean) => {
      const { currentIndex, queue, playMode } = usePlayerStore.getState();
      if (!queue.length) return;
      if (auto && playMode === 'single') {
        void playAt(currentIndex);
        return;
      }
      if (playMode === 'shuffle') {
        if (queue.length === 1) {
          void playAt(currentIndex);
          return;
        }
        let target = currentIndex;
        while (target === currentIndex) {
          target = Math.floor(Math.random() * queue.length);
        }
        void playAt(target);
        return;
      }
      const nextIndex = currentIndex + 1;
      if (nextIndex < queue.length) {
        void playAt(nextIndex);
        return;
      }
      if (playMode === 'loop') void playAt(0);
    },
    [playAt],
  );

  const next = useCallback(() => advance(false), [advance]);

  // 把当前播放状态推给后端（指令桥 + 听歌历史落库的数据源）。
  const reportStatus = useCallback(() => {
    const state = usePlayerStore.getState();
    const status: ClientStatus = {
      playing: state.isPlaying,
      paused: !state.isPlaying,
      current_time: state.currentTime,
      duration: state.duration || null,
      queue_length: state.queue.length,
      current_index: state.currentIndex,
      current_song: state.currentSong,
      last_error: state.error || undefined,
    };
    void postClientStatus(status).catch(() => undefined);
  }, []);

  // 歌曲自然结束：先立即上报「已到结尾」的快照（否则要等下一次 2.5s 采样，
  // 队列最后一首往往就被漏记了），再决定是否续播下一首。
  const onEnded = useCallback(() => {
    reportStatus();
    advance(true);
  }, [advance, reportStatus]);

  const previous = useCallback(() => {
    const { currentIndex } = usePlayerStore.getState();
    if (currentIndex > 0) void playAt(currentIndex - 1);
  }, [playAt]);

  const clear = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.removeAttribute('src');
      audio.load();
    }
    const store = usePlayerStore.getState();
    store.clearQueue();
    store.setPlayback(false);
  }, []);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const store = usePlayerStore.getState();
    const update = () => store.setProgress(audio.currentTime || 0, Number.isFinite(audio.duration) ? audio.duration : 0);
    const play = () => store.setPlayback(true);
    const pause = () => store.setPlayback(false);
    audio.addEventListener('timeupdate', update);
    audio.addEventListener('loadedmetadata', update);
    audio.addEventListener('play', play);
    audio.addEventListener('pause', pause);
    audio.addEventListener('ended', onEnded);
    return () => {
      audio.removeEventListener('timeupdate', update);
      audio.removeEventListener('loadedmetadata', update);
      audio.removeEventListener('play', play);
      audio.removeEventListener('pause', pause);
      audio.removeEventListener('ended', onEnded);
    };
  }, [onEnded]);

  useEffect(() => {
    const timer = window.setInterval(reportStatus, 2500);
    return () => window.clearInterval(timer);
  }, [reportStatus]);

  useEffect(() => {
    let cancelled = false;
    let primed = false;
    async function poll() {
      try {
        const commands = await getClientCommands(lastCommandId.current);
        if (!primed) {
          // 首次轮询只对齐最新指令 id，避免重放上次会话遗留的历史指令。
          primed = true;
          for (const command of commands) {
            lastCommandId.current = Math.max(lastCommandId.current, command.id);
          }
          return;
        }
        for (const command of commands) {
          lastCommandId.current = Math.max(lastCommandId.current, command.id);
          const payload = command.payload;
          if (command.type === 'play_song' && payload.id) {
            await enqueueAndPlay({
              id: String(payload.id),
              name: String(payload.name || `Song ${payload.id}`),
              artists: String(payload.artists || payload.artist || '未知歌手'),
              album: String(payload.album || '未知专辑'),
            });
          }
          if (command.type === 'play_search' && payload.keywords) {
            const songs = await searchSongs(String(payload.keywords), Number(payload.limit || 5));
            const pick = Math.max(0, Math.min(Number(payload.pick_index || 0), songs.length - 1));
            if (songs[pick]) await enqueueAndPlay(songs[pick]);
          }
          if (command.type === 'set_queue' && Array.isArray(payload.songs)) {
            const songs: Song[] = (payload.songs as Array<Record<string, unknown>>)
              .map((song) => ({
                id: song.id as Song['id'],
                name: String(song.name || `Song ${song.id}`),
                artists: String(song.artists || song.artist || '未知歌手'),
                album: String(song.album || '未知专辑'),
                picUrl: song.picUrl ? String(song.picUrl) : undefined,
                durationMs: typeof song.durationMs === 'number' ? song.durationMs : undefined,
              }))
              .filter((song) => song.id !== undefined && song.id !== null && song.id !== '');
            if (songs.length) await setQueueAndPlay(songs, payload.start_playing !== false);
          }
          if (command.type === 'control') {
            if (payload.action === 'play_pause') await toggle();
            if (payload.action === 'play') await audioRef.current?.play();
            if (payload.action === 'pause') audioRef.current?.pause();
            if (payload.action === 'next') next();
            if (payload.action === 'previous') previous();
            if (payload.action === 'clear') clear();
          }
        }
      } catch {
        // The app remains usable when the local control server is offline.
      } finally {
        if (!cancelled) window.setTimeout(poll, 800);
      }
    }
    void poll();
    return () => {
      cancelled = true;
    };
  }, [clear, enqueueAndPlay, next, previous, toggle, setQueueAndPlay]);

  return { audioRef, analyserRef, beatAnalyserRef, enqueueAndPlay, setQueueAndPlay, playAt, toggle, next, previous, clear };
}
