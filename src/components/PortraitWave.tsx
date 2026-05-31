import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

// 竖屏专属背景动效：从顶端「倒挂」垂下的点阵音浪，占据 .pNow 上半侧、到唱片中心转轴为止
// （canvas 高度 = 18px 内边距 + 半个唱片，恰好不挡下面的歌名/歌词）。唱片 z-index 更高，
// 盖在音浪前面，像从一帘点阵中浮出。读高平滑 analyser（看着柔），与 useDiscPulse 的低平滑
// 节拍 analyser 互不相干。
//
// 性能：小画布 + 每帧几百个 fillRect，可忽略；失焦/隐藏暂停；prefers-reduced-motion 不启动。
interface PortraitWaveProps {
  analyserRef: RefObject<AnalyserNode | null>;
  playing: boolean;
  /** 特效强度倍率（uiStore 档位）。 */
  gain?: number;
}

// 主题色：点阵自顶（青绿）向下（天蓝）渐变。
const GREEN: [number, number, number] = [123, 216, 143];
const BLUE: [number, number, number] = [117, 184, 255];
function mix(t: number): [number, number, number] {
  return [
    Math.round(GREEN[0] + (BLUE[0] - GREEN[0]) * t),
    Math.round(GREEN[1] + (BLUE[1] - GREEN[1]) * t),
    Math.round(GREEN[2] + (BLUE[2] - GREEN[2]) * t),
  ];
}

const DOT = 3; // 点边长(px)
const GAP_X = 7;
const GAP_Y = 4;
const PITCH_X = DOT + GAP_X;
const PITCH_Y = DOT + GAP_Y;
const USABLE_BINS = 96; // fftSize 256 → 128 bins，高端基本是空的，只用前 96

export function PortraitWave({ analyserRef, playing, gain = 1 }: PortraitWaveProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playingRef = useRef(playing);
  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);
  const gainRef = useRef(gain);
  useEffect(() => {
    gainRef.current = gain;
  }, [gain]);

  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    let raf = 0;
    let w = 0;
    let h = 0;
    let cols = 0;
    let levels = new Float32Array(0); // 每列当前显示高度 0..1，做快起慢落
    const freq = new Uint8Array(128);

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = rect.width;
      h = rect.height;
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cols = Math.max(16, Math.min(48, Math.floor(w / PITCH_X)));
      levels = new Float32Array(cols);
    };

    const frame = () => {
      ctx.clearRect(0, 0, w, h);
      const a = analyserRef.current;
      const g = gainRef.current;
      const active = !!a && playingRef.current && g > 0;
      if (a) a.getByteFrequencyData(freq);
      const maxRows = Math.max(1, Math.floor(h / PITCH_Y));
      const blockW = cols * PITCH_X;
      const startX = (w - blockW) / 2; // 整块点阵水平居中

      for (let c = 0; c < cols; c += 1) {
        let target = 0;
        if (active) {
          const bin = Math.floor((c / cols) * USABLE_BINS);
          let v = freq[bin] / 255;
          v *= 1 + (bin / USABLE_BINS) * 1.3; // 高频提亮，免得右侧死气沉沉
          v *= g;
          target = Math.min(1, v);
        }
        // 快起慢落：上冲灵敏、回落柔和，才有「音浪」垂坠感。
        const prev = levels[c];
        levels[c] = target > prev ? prev + (target - prev) * 0.7 : prev + (target - prev) * 0.12;

        const lit = Math.round(levels[c] * maxRows);
        const x = startX + c * PITCH_X;
        for (let r = 0; r < lit; r += 1) {
          const y = r * PITCH_Y; // 从顶端 y=0 往下挂
          const tone = maxRows > 1 ? r / maxRows : 0;
          const [rr, gg, bb] = mix(tone);
          const alpha = (0.85 - tone * 0.5) * Math.min(1, g);
          ctx.fillStyle = `rgba(${rr}, ${gg}, ${bb}, ${alpha})`;
          ctx.fillRect(x, y, DOT, DOT);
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

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('blur', stop);
    window.addEventListener('focus', start);
    start();

    return () => {
      stop();
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('blur', stop);
      window.removeEventListener('focus', start);
    };
  }, [analyserRef]);

  return <canvas ref={canvasRef} className="pWave" aria-hidden="true" />;
}
