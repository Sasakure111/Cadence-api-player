import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import type { BpmInfo } from '../services/api';
import type { PulseMode } from '../stores/uiStore';

// 让唱片随节拍“打碟”式跳动。两种驱动方式（由 opts.mode 切换）：
//
// 'kick'（鼓点）：对低频(底鼓)做能量突变检测，一次底鼓冲击 = 一次 beat → 唱片瞬间放大
//   再回落。零延迟、跟每一下鼓；缺点是鼓点很轻/被压缩的段落会漏。
//
// 'bpm'（osu 同款）：用全曲平均 BPM 当节拍器时钟，按 audio.currentTime 算相位，每个节拍
//   边界重新触发一个衰减包络。永远踩点、绝不漏拍；强弱随 BPM 快慢调节。BPM 还没算出来或
//   置信度太低时自动退回鼓点模式，所以任何情况下都有反馈。
//
// 性能：60fps 直接 RAF 写 DOM style（绝不走 React state，避免重渲染风暴）；
// 失焦/隐藏暂停；prefers-reduced-motion 不启动。
interface DiscPulseOptions {
  mode?: PulseMode;
  bpm?: BpmInfo | null;
  /** 音频元素，bpm 时钟模式读 currentTime 算相位。 */
  audioRef?: RefObject<HTMLAudioElement | null>;
}

// 置信度低于此值时 bpm 模式退回鼓点（避免拿瞎猜的 BPM 乱弹）。
const MIN_CLOCK_CONFIDENCE = 0.2;

export function useDiscPulse(
  analyserRef: RefObject<AnalyserNode | null>,
  playing: boolean,
  gain = 1,
  opts: DiscPulseOptions = {},
) {
  const ref = useRef<HTMLDivElement>(null);
  const playingRef = useRef(playing);
  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);
  // gain / 模式 / bpm 全用 ref 跟踪，切档或换歌时不重建 RAF。
  const gainRef = useRef(gain);
  useEffect(() => {
    gainRef.current = gain;
  }, [gain]);
  const modeRef = useRef<PulseMode>(opts.mode ?? 'kick');
  useEffect(() => {
    modeRef.current = opts.mode ?? 'kick';
  }, [opts.mode]);
  const bpmRef = useRef<BpmInfo | null>(opts.bpm ?? null);
  useEffect(() => {
    bpmRef.current = opts.bpm ?? null;
  }, [opts.bpm]);
  const audioRefRef = useRef<RefObject<HTMLAudioElement | null> | null>(opts.audioRef ?? null);
  useEffect(() => {
    audioRefRef.current = opts.audioRef ?? null;
  }, [opts.audioRef]);

  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    let raf = 0;
    const freq = new Uint8Array(128); // fftSize 256 → 128 bins
    const history: number[] = []; // 近 ~0.7s 的低频能量，用于鼓点模式的动态阈值
    const HIST = 43;
    let pulse = 0; // 当前脉冲强度 0..1
    let lastBeat = 0;
    let energyEnv = 0; // 平滑后的低频能量，bpm 模式用作「静音不弹」的闸门

    const frame = (t: number) => {
      const a = analyserRef.current;
      const g = gainRef.current;
      const playingNow = playingRef.current;

      // 低频能量两种模式都要：鼓点模式做突变检测，bpm 模式做静音闸门。
      let bass = 0;
      if (a && playingNow && g > 0) {
        a.getByteFrequencyData(freq);
        let s = 0;
        for (let i = 0; i < 6; i += 1) s += freq[i]; // 低频 6 个 bin ≈ 底鼓(~0-1kHz)
        bass = s / (6 * 255);
      }

      const bpm = bpmRef.current;
      const audioEl = audioRefRef.current?.current ?? null;
      const useClock =
        modeRef.current === 'bpm' &&
        !!bpm &&
        bpm.bpm > 0 &&
        bpm.confidence >= MIN_CLOCK_CONFIDENCE &&
        !!audioEl;

      if (useClock && playingNow && g > 0 && bpm && audioEl) {
        // 静音闸门：低频能量平滑跟踪，安静段落不弹（间奏/前奏留白）。
        energyEnv += (bass - energyEnv) * 0.1;
        const gate = Math.min(1, energyEnv * 5);
        const period = 60 / bpm.bpm; // 秒/拍
        const phase = (((audioEl.currentTime - bpm.beatOffset) % period) + period) % period;
        const np = phase / period; // 0..1，0=刚踩点
        const env = Math.exp(-np * 5); // 拍点最强、拍内衰减
        // 强弱随 BPM：越快越冲（80→0.55，160+→1.0）。
        const ampBpm = Math.max(0.55, Math.min(1, 0.55 + (bpm.bpm - 80) / 160));
        pulse = env * ampBpm * gate;
      } else if (a && playingNow && g > 0) {
        // 鼓点模式：低频能量突变检测。
        history.push(bass);
        if (history.length > HIST) history.shift();
        const avg = history.reduce((x, y) => x + y, 0) / history.length;
        // 高于近期均值 + 绝对下限(滤静音) + 不应期(≤~460bpm 间隔)。
        if (bass > 0.04 && bass > avg * 1.06 && t - lastBeat > 130) {
          // 脉冲强弱 = 这一拍相对均值的「冲击力度」：软鼓轻跳、重锤满格。
          pulse = Math.max(pulse, Math.min(1, 0.25 + (bass - avg) * 4.5));
          lastBeat = t;
        }
        pulse *= 0.86; // 砰一下后平滑回落
      } else {
        pulse *= 0.86; // 暂停/特效关：淡出
      }

      const el = ref.current;
      if (el) {
        if (pulse > 0.01 && g > 0) {
          el.style.transform = `scale(${1 + pulse * 0.1 * g})`;
          el.style.filter = `drop-shadow(0 0 ${pulse * 26 * g}px rgba(123,216,143,${pulse * 0.5}))`;
        } else {
          el.style.transform = '';
          el.style.filter = '';
        }
      }
      raf = requestAnimationFrame(frame);
    };

    const start = () => {
      if (!raf) raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    };
    const onVis = () => (document.hidden ? stop() : start());

    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('blur', stop);
    window.addEventListener('focus', start);
    start();
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('blur', stop);
      window.removeEventListener('focus', start);
      const el = ref.current;
      if (el) {
        el.style.transform = '';
        el.style.filter = '';
      }
    };
  }, [analyserRef]);

  return ref;
}
