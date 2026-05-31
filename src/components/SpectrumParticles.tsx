import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

interface SpectrumParticlesProps {
  analyserRef: RefObject<AnalyserNode | null>;
  playing: boolean;
  /** 强度倍率（来自 uiStore 的特效档位）。 */
  gain?: number;
}

// 固定主题色：粒子在青绿↔天蓝之间取色，不随封面变。
const GREEN: [number, number, number] = [123, 216, 143];
const BLUE: [number, number, number] = [117, 184, 255];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
function mix(t: number): string {
  return `${Math.round(lerp(GREEN[0], BLUE[0], t))}, ${Math.round(lerp(GREEN[1], BLUE[1], t))}, ${Math.round(
    lerp(GREEN[2], BLUE[2], t),
  )}`;
}

interface Particle {
  x: number;
  y: number;
  r: number;
  vy: number;
  sway: number;
  phase: number;
  tone: number;
}

// 频谱驱动的氛围粒子：安静时缓慢上浮，有音乐时随低/中/高频能量爆发、中心光环随贝斯胀动。
// 放在 NowPlaying 模糊背景之上、封面之下。声音由 useAudioPlayer 的旁路 tap 提供，
// analyser 为空（未建链/不支持）时退化为纯漂浮，不报错。
export function SpectrumParticles({ analyserRef, playing, gain = 1 }: SpectrumParticlesProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  // 用 ref 跟踪播放态/强度，避免变化时重建 RAF 与粒子池。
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
    let particles: Particle[] = [];
    const freq = new Uint8Array(128); // fftSize 256 → 128 bins

    const spawn = (atBottom = false): Particle => ({
      x: Math.random() * w,
      y: atBottom ? h + Math.random() * 20 : Math.random() * h,
      r: 1 + Math.random() * 2.5,
      vy: 0.15 + Math.random() * 0.5,
      sway: 8 + Math.random() * 22,
      phase: Math.random() * Math.PI * 2,
      tone: Math.random(),
    });

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = rect.width;
      h = rect.height;
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.max(24, Math.min(90, Math.round((w * h) / 14000)));
      particles = Array.from({ length: count }, () => spawn());
    };

    const bands = () => {
      const a = analyserRef.current;
      if (!a) return { bass: 0, mid: 0, treble: 0 };
      a.getByteFrequencyData(freq);
      const avg = (lo: number, hi: number) => {
        let s = 0;
        for (let i = lo; i < hi; i += 1) s += freq[i];
        return s / ((hi - lo) * 255);
      };
      return { bass: avg(0, 8), mid: avg(8, 40), treble: avg(40, 128) };
    };

    const frame = () => {
      const g = gainRef.current;
      const raw = playingRef.current ? bands() : { bass: 0, mid: 0, treble: 0 };
      // 强度档位作用于音频响应量，安静漂浮的基底保持不变。
      const bass = raw.bass * g;
      const mid = raw.mid * g;
      const treble = raw.treble * g;
      const energy = bass * 0.6 + mid * 0.3 + treble * 0.1;

      ctx.clearRect(0, 0, w, h);

      // 中心光环随贝斯胀动
      const cx = w / 2;
      const cy = h * 0.46;
      const haloR = Math.min(w, h) * 0.18 * (1 + bass * 1.1);
      const grad = ctx.createRadialGradient(cx, cy, haloR * 0.2, cx, cy, haloR);
      grad.addColorStop(0, `rgba(${mix(treble)}, ${0.05 + energy * 0.22})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, haloR, 0, Math.PI * 2);
      ctx.fill();

      for (const p of particles) {
        p.phase += 0.01;
        p.y -= p.vy * (1 + energy * 3.4);
        const x = p.x + Math.sin(p.phase) * p.sway * (0.5 + mid * 1.6);
        if (p.y < -10) Object.assign(p, spawn(true));
        const size = p.r * (1 + bass * 2.6);
        const alpha = Math.min(0.95, 0.2 + energy * 0.8 + mid * 0.25);
        ctx.beginPath();
        ctx.fillStyle = `rgba(${mix(p.tone)}, ${alpha})`;
        ctx.arc(x, p.y, size, 0, Math.PI * 2);
        ctx.fill();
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

  return <canvas ref={canvasRef} className="spectrumCanvas" aria-hidden="true" />;
}
