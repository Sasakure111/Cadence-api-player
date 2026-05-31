export interface LyricLine {
  time: number;
  text: string;
  /** 对应的中文翻译（来自 tlyric，按时间轴对齐）；无则缺省。 */
  trans?: string;
}

export interface ParsedLyric {
  lines: LyricLine[];
  /** 是否解析出了带时间轴的歌词；为 false 时调用方应回退到纯文本展示。 */
  synced: boolean;
}

// 支持 [mm:ss]、[mm:ss.xx]、[mm:ss.xxx]、[mm:ss:xx]。
// 形如 [ar:]/[ti:]/[by:] 的元数据标签因冒号前是字母而天然不匹配，被自动跳过。
const TIME_TAG = /\[(\d{1,2}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;

// 原词与译词时间戳的最大容差（秒）：网易云两边偶有几十毫秒偏差。
const TRANS_TOLERANCE = 0.3;

function parseRaw(raw: string): LyricLine[] {
  const lines: LyricLine[] = [];
  for (const rawLine of raw.split(/\r?\n/)) {
    TIME_TAG.lastIndex = 0;
    const stamps: number[] = [];
    let match: RegExpExecArray | null;
    while ((match = TIME_TAG.exec(rawLine))) {
      const frac = Number((match[3] ?? '0').padEnd(3, '0').slice(0, 3)) / 1000;
      stamps.push(Number(match[1]) * 60 + Number(match[2]) + frac);
    }
    if (!stamps.length) continue;
    const text = rawLine.replace(TIME_TAG, '').trim();
    // 同一行可能挂多个时间戳（[t1][t2]词），逐个展开；空文本行保留作留白。
    for (const time of stamps) lines.push({ time, text });
  }
  lines.sort((a, b) => a.time - b.time);
  return lines;
}

export function parseLrc(raw: string, translation = ''): ParsedLyric {
  if (!raw) return { lines: [], synced: false };
  const lines = parseRaw(raw);
  if (translation) {
    // tlyric 与 lrc 的时间戳基本逐句对齐，但两边偶有几十毫秒偏差，
    // 精确比对会丢句；改成双指针就近匹配（两组均已按时间排序），
    // 容差内取最接近的一条译文。
    const trans = parseRaw(translation).filter((line) => line.text);
    let j = 0;
    for (const line of lines) {
      // 推进 j 到第一条「不早于当前主歌词」的译文。
      while (j < trans.length && trans[j].time < line.time - TRANS_TOLERANCE) j += 1;
      if (j >= trans.length) break;
      const after = trans[j];
      const before = j > 0 ? trans[j - 1] : null;
      // 在前后两条候选里挑时间最近的，且需落在容差内。
      const best =
        before && Math.abs(before.time - line.time) <= Math.abs(after.time - line.time) ? before : after;
      if (Math.abs(best.time - line.time) <= TRANS_TOLERANCE) line.trans = best.text;
    }
  }
  return { lines, synced: lines.length > 0 };
}

/** 返回当前时间对应的高亮行下标（最后一句 time ≤ currentTime），无则 -1。 */
export function activeLineIndex(lines: LyricLine[], currentTime: number): number {
  let index = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].time <= currentTime) index = i;
    else break;
  }
  return index;
}
