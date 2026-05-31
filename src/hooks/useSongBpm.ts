import { useEffect, useRef, useState } from 'react';
import { getBpm, putBpm, streamUrl } from '../services/api';
import type { BpmInfo } from '../services/api';
import { usePlayerStore } from '../stores/playerStore';

// 当前歌曲的全曲平均 BPM（osu 模式驱动唱片脉冲用）。
// 流程：换歌 → 查后端缓存命中即用；未命中且 enabled 时，浏览器原生解码音频 →
// Web Worker 算 BPM → 回写缓存。整首歌一辈子只算一次。
// enabled=false（用户在鼓点模式）时完全不解码，零开销。
const ANALYZE_SECONDS = 120; // 只取前两分钟估计，足够稳，省内存与算力
const MIN_CONFIDENCE_TO_CACHE = 0.15; // 太离谱的结果不污染缓存

export function useSongBpm(enabled: boolean): BpmInfo | null {
  const songId = usePlayerStore((s) => s.currentSong?.id ?? null);
  const [info, setInfo] = useState<BpmInfo | null>(null);

  // 解码用的 AudioContext 与 Worker 跨歌复用，挂载期内只建一次。
  const audioCtxRef = useRef<AudioContext | null>(null);
  const workerRef = useRef<Worker | null>(null);

  useEffect(() => {
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
      void audioCtxRef.current?.close().catch(() => undefined);
      audioCtxRef.current = null;
    };
  }, []);

  useEffect(() => {
    setInfo(null); // 换歌先清空，避免拿上一首的 BPM 弹这一首
    if (!enabled || songId === null || songId === undefined || songId === '') return;

    let cancelled = false;
    const controller = new AbortController();

    (async () => {
      try {
        const cached = await getBpm(songId);
        if (cancelled) return;
        if (cached) {
          setInfo(cached);
          return;
        }

        // 缓存未命中：取音频字节 → 解码 → 丢给 Worker 算。
        const resp = await fetch(streamUrl(songId), { signal: controller.signal });
        if (!resp.ok) return;
        const bytes = await resp.arrayBuffer();
        if (cancelled) return;

        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctx) return;
        const ctx = audioCtxRef.current ?? new Ctx();
        audioCtxRef.current = ctx;
        const buffer = await ctx.decodeAudioData(bytes);
        if (cancelled) return;

        // 下混单声道 + 截取前 ANALYZE_SECONDS 秒。
        const sr = buffer.sampleRate;
        const total = Math.min(buffer.length, Math.floor(ANALYZE_SECONDS * sr));
        const mono = new Float32Array(total);
        const ch0 = buffer.getChannelData(0);
        if (buffer.numberOfChannels > 1) {
          const ch1 = buffer.getChannelData(1);
          for (let i = 0; i < total; i += 1) mono[i] = (ch0[i] + ch1[i]) * 0.5;
        } else {
          mono.set(ch0.subarray(0, total));
        }

        const worker = workerRef.current ?? new Worker(new URL('../workers/bpmWorker.ts', import.meta.url), { type: 'module' });
        workerRef.current = worker;
        worker.onmessage = (e: MessageEvent<BpmInfo>) => {
          if (cancelled) return;
          const result = e.data;
          if (!result || !result.bpm || result.bpm <= 0) return;
          setInfo(result);
          if (result.confidence >= MIN_CONFIDENCE_TO_CACHE) void putBpm(songId, result);
        };
        // 转移底层 buffer 所有权，零拷贝过 Worker 边界。
        worker.postMessage({ channelData: mono, sampleRate: sr }, [mono.buffer]);
      } catch {
        // 解码/网络失败：保持 info=null，调用方自然退回鼓点模式。
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [songId, enabled]);

  return info;
}
