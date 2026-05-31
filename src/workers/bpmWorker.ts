// 全曲平均 BPM 估计（osu 模式用）。在 Web Worker 里跑，不卡 UI。
// 思路：能量包络(onset envelope) → 自相关找主周期 → 折叠到常用区间 → 找相位锚点。
// 这是给视觉脉冲用的近似值，不追求音乐学级精度；变速/无明显节拍的曲子置信度会很低，
// 调用方据此退回鼓点模式。
//
// tsconfig 的 lib 只有 DOM（没有 WebWorker），直接用全局 postMessage/onmessage 会撞
// window 的签名，所以把 self 当成 Worker 句柄来用，类型干净。
const ctx = self as unknown as Worker;

interface BpmRequest {
  channelData: Float32Array;
  sampleRate: number;
}
interface BpmResult {
  bpm: number;
  beatOffset: number;
  confidence: number;
}

const HOP = 256; // 每帧步进样本数 → 包络帧率 = sampleRate/HOP（44.1k 时 ≈172Hz）
const BPM_MIN = 60;
const BPM_MAX = 200;
const FOLD_LO = 90; // 八度折叠的目标区间：把 70/170 这种折进 [90,180]
const FOLD_HI = 180;

function analyze(pcm: Float32Array, sampleRate: number): BpmResult {
  const fr = sampleRate / HOP; // 包络帧率（帧/秒）
  const frames = Math.floor(pcm.length / HOP);
  if (frames < 64 || !Number.isFinite(fr) || fr <= 0) return { bpm: 0, beatOffset: 0, confidence: 0 };

  // 1) onset 包络：逐帧 RMS 的正向差分（能量骤增 = 一次冲击）。
  const env = new Float32Array(frames);
  let prevRms = 0;
  for (let i = 0; i < frames; i += 1) {
    let sum = 0;
    const base = i * HOP;
    for (let j = 0; j < HOP; j += 1) {
      const s = pcm[base + j];
      sum += s * s;
    }
    const rms = Math.sqrt(sum / HOP);
    env[i] = Math.max(0, rms - prevRms);
    prevRms = rms;
  }

  // 去均值，让自相关聚焦周期性而非直流。
  let mean = 0;
  for (let i = 0; i < frames; i += 1) mean += env[i];
  mean /= frames;
  for (let i = 0; i < frames; i += 1) env[i] -= mean;

  // 2) 自相关：在 BPM 区间对应的 lag 范围找最强周期。
  const lagMin = Math.max(1, Math.round((60 * fr) / BPM_MAX));
  const lagMax = Math.min(frames - 1, Math.round((60 * fr) / BPM_MIN));
  if (lagMax <= lagMin) return { bpm: 0, beatOffset: 0, confidence: 0 };

  let bestLag = lagMin;
  let bestVal = -Infinity;
  let acSum = 0;
  let acCount = 0;
  for (let lag = lagMin; lag <= lagMax; lag += 1) {
    let ac = 0;
    const n = frames - lag;
    for (let i = 0; i < n; i += 1) ac += env[i] * env[i + lag];
    ac /= n;
    acSum += ac;
    acCount += 1;
    if (ac > bestVal) {
      bestVal = ac;
      bestLag = lag;
    }
  }

  let bpm = (60 * fr) / bestLag;
  // 3) 八度折叠到常用区间。
  while (bpm < FOLD_LO) bpm *= 2;
  while (bpm > FOLD_HI) bpm /= 2;

  // 置信度：主峰相对区间均值的突出程度。
  const acMean = acCount > 0 ? acSum / acCount : 0;
  const ratio = acMean > 0 ? bestVal / acMean : 0;
  const confidence = Math.max(0, Math.min(1, (ratio - 1) / 3));

  // 4) 相位锚点：用折叠后的周期，找让脉冲序列能量最大的起始偏移。
  const period = (60 * fr) / bpm; // 帧
  const P = Math.max(1, Math.round(period));
  let bestOffset = 0;
  let bestScore = -Infinity;
  for (let o = 0; o < P; o += 1) {
    let score = 0;
    for (let k = 0; o + k * period < frames; k += 1) {
      score += env[Math.round(o + k * period)] ?? 0;
    }
    if (score > bestScore) {
      bestScore = score;
      bestOffset = o;
    }
  }
  const beatOffset = bestOffset / fr;

  return { bpm: Math.round(bpm * 10) / 10, beatOffset, confidence };
}

ctx.onmessage = (e: MessageEvent<BpmRequest>) => {
  try {
    const { channelData, sampleRate } = e.data;
    ctx.postMessage(analyze(channelData, sampleRate));
  } catch {
    ctx.postMessage({ bpm: 0, beatOffset: 0, confidence: 0 } satisfies BpmResult);
  }
};
