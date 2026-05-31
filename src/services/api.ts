import type {
  ClientCommand,
  ClientStatus,
  LoginProfile,
  LoginStatusResult,
  PlaylistDetail,
  PlaylistMeta,
  QrCheckResult,
  Song,
  AiConfig,
  AiToolGroup,
} from '../types';

// 网易云调用统一走后端的 ncm 代理（注入登录 cookie），不再直连 api-enhanced(:3000)。
const configuredBackend = import.meta.env.VITE_PLAYER_BACKEND_URL || 'http://127.0.0.1:8848';
const DEFAULT_CLIENT_BASE = configuredBackend.replace(/\/$/, '');

export const settings = {
  apiBase: `${DEFAULT_CLIENT_BASE}/api/ncm`,
  clientBase: DEFAULT_CLIENT_BASE,
  quality: 'exhigh',
};

interface ApiSong {
  id: number;
  name: string;
  artists?: Array<{ name?: string }>;
  ar?: Array<{ name?: string }>;
  album?: { name?: string; picUrl?: string };
  al?: { name?: string; picUrl?: string };
  duration?: number;
  dt?: number;
}

async function readJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(text.slice(0, 240) || '服务返回了非 JSON 内容');
  }
  if (!response.ok) {
    let message = '';
    if (data && typeof data === 'object') {
      if ('message' in data) message = String(data.message || '');
      if (!message && 'error' in data) message = String(data.error || '');
    }
    throw new Error(message || `HTTP ${response.status}`);
  }
  return data as T;
}

async function netease<T>(path: string, params: Record<string, unknown> = {}): Promise<T> {
  const url = new URL(settings.apiBase.replace(/\/$/, '') + path);
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      url.searchParams.set(key, String(value));
    }
  });
  const data = await readJson<T & { code?: number | string; message?: string; msg?: string }>(await fetch(url));
  if (data.code && Number(data.code) !== 200) {
    throw new Error(data.message || data.msg || `网易云 API 返回 ${data.code}`);
  }
  return data;
}

function names(value: ApiSong): string {
  const list = value.artists || value.ar || [];
  return list.map((artist) => artist.name).filter(Boolean).join(' / ') || '未知歌手';
}

function compactSong(value: ApiSong): Song {
  const album = value.album || value.al || {};
  return {
    id: value.id,
    name: value.name,
    artists: names(value),
    album: album.name || '未知专辑',
    picUrl: album.picUrl,
    durationMs: value.duration || value.dt,
  };
}

export async function searchSongs(keywords: string, limit = 30): Promise<Song[]> {
  const data = await netease<{ result?: { songs?: ApiSong[] } }>('/search', {
    keywords,
    limit,
    type: 1,
  });
  return (data.result?.songs || []).map(compactSong);
}

export async function songDetail(id: Song['id']): Promise<Song | null> {
  const data = await netease<{ songs?: ApiSong[] }>('/song/detail', { ids: id });
  const detail = data.songs?.[0];
  return detail ? compactSong(detail) : null;
}

export interface LyricResult {
  original: string;
  /** 网易云提供的中文翻译（tlyric），同样带 [mm:ss.xx] 时间轴；无翻译时为空串。 */
  translation: string;
}

export async function lyric(id: Song['id']): Promise<LyricResult> {
  const data = await netease<{
    lrc?: { lyric?: string };
    tlyric?: { lyric?: string };
    yrc?: { lyric?: string };
  }>('/lyric', { id });
  return {
    original: data.lrc?.lyric || data.yrc?.lyric || '暂无歌词',
    translation: data.tlyric?.lyric || '',
  };
}

interface ApiPlaylist {
  id: number;
  name: string;
  coverImgUrl?: string;
  description?: string;
  trackCount?: number;
  creator?: { nickname?: string };
  tracks?: ApiSong[];
}

export async function playlistDetail(id: PlaylistMeta['id']): Promise<PlaylistDetail> {
  // /playlist/detail 带 n=100000 一次返回全部 tracks（含 ar/al/dt）。
  const data = await netease<{ playlist?: ApiPlaylist }>('/playlist/detail', { id });
  const playlist = data.playlist;
  if (!playlist) throw new Error('歌单不存在或无法访问');
  return {
    meta: {
      id: playlist.id,
      name: playlist.name,
      coverImgUrl: playlist.coverImgUrl,
      description: playlist.description,
      creator: playlist.creator?.nickname,
      trackCount: playlist.trackCount,
    },
    tracks: (playlist.tracks || []).map(compactSong),
  };
}

export async function userPlaylists(uid: number | string): Promise<PlaylistMeta[]> {
  const data = await netease<{ playlist?: ApiPlaylist[] }>('/user/playlist', { uid, limit: 50 });
  return (data.playlist || []).map((playlist) => ({
    id: playlist.id,
    name: playlist.name,
    coverImgUrl: playlist.coverImgUrl,
    trackCount: playlist.trackCount,
    creator: playlist.creator?.nickname,
  }));
}

/** 全曲平均 BPM 与节拍锚点（osu 同款：整首一个 BPM，浏览器侧算一次、后端缓存）。 */
export interface BpmInfo {
  bpm: number;
  /** 第一个节拍落点（秒），用于和 audio.currentTime 对齐相位。 */
  beatOffset: number;
  /** 0..1，估计置信度。过低时前端会退回鼓点模式。 */
  confidence: number;
}

/** 查缓存：命中返回 BpmInfo，未命中返回 null（调用方负责计算后回写）。 */
export async function getBpm(id: Song['id']): Promise<BpmInfo | null> {
  const data = await client<{ cached?: boolean; bpm?: number; beatOffset?: number; confidence?: number }>(
    `/api/analysis/bpm?id=${encodeURIComponent(String(id))}`,
  );
  if (!data.cached || typeof data.bpm !== 'number') return null;
  return { bpm: data.bpm, beatOffset: data.beatOffset || 0, confidence: data.confidence || 0 };
}

/** 回写缓存。失败静默（缓存只是优化，算不出也不影响播放）。 */
export async function putBpm(id: Song['id'], info: BpmInfo): Promise<void> {
  await client('/api/analysis/bpm', {
    method: 'POST',
    body: JSON.stringify({ id: String(id), ...info }),
  }).catch(() => undefined);
}

export function streamUrl(id: Song['id']): string {
  const base = settings.clientBase.replace(/\/$/, '');
  const url = new URL(`${base}/api/audio/stream`);
  url.searchParams.set('id', String(id));
  url.searchParams.set('level', settings.quality);
  return url.toString();
}

async function client<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(settings.clientBase.replace(/\/$/, '') + path, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  const data = await readJson<T & { ok?: boolean; error?: string }>(response);
  if (data.ok === false) {
    throw new Error(data.error || '本地播放器服务返回错误');
  }
  return data;
}

export function postClientStatus(status: ClientStatus): Promise<unknown> {
  return client('/api/client/status', {
    method: 'POST',
    body: JSON.stringify(status),
  });
}

export async function getClientCommands(since: number): Promise<ClientCommand[]> {
  const data = await client<{ commands?: ClientCommand[] }>(`/api/client/commands?since=${since}`);
  return data.commands || [];
}

// 登录相关接口走后端 :8848 的 /api/login/*（不经 ncm 代理），后端负责注入/落盘 cookie。
function loginBase(): string {
  return settings.clientBase.replace(/\/$/, '');
}

export async function loginQrKey(): Promise<string> {
  const data = await readJson<{ data?: { unikey?: string } }>(await fetch(`${loginBase()}/api/login/qr/key`));
  return data.data?.unikey || '';
}

export async function loginQrCreate(key: string): Promise<string> {
  const data = await readJson<{ data?: { qrimg?: string } }>(
    await fetch(`${loginBase()}/api/login/qr/create?key=${encodeURIComponent(key)}&qrimg=true`),
  );
  return data.data?.qrimg || '';
}

export async function loginQrCheck(key: string): Promise<QrCheckResult> {
  return readJson<QrCheckResult>(await fetch(`${loginBase()}/api/login/qr/check?key=${encodeURIComponent(key)}`));
}

interface ApiLoginStatus {
  data?: { profile?: LoginProfile | null };
  has_saved_cookie?: boolean;
}

export async function loginStatus(): Promise<LoginStatusResult> {
  const data = await readJson<ApiLoginStatus>(await fetch(`${loginBase()}/api/login/status`));
  const profile = data.data?.profile || null;
  return { loggedIn: !!profile, profile, hasSavedCookie: !!data.has_saved_cookie };
}

export async function logout(): Promise<void> {
  await fetch(`${loginBase()}/api/logout`, { method: 'POST' });
}

export async function aiConfig(): Promise<AiConfig> {
  const data = await client<{ config: AiConfig }>('/api/ai/config');
  return data.config;
}

export async function aiToolGroups(): Promise<AiToolGroup[]> {
  const data = await client<{ groups?: AiToolGroup[] }>('/api/ai/tools');
  return data.groups || [];
}

export async function setAiToolGroups(enabled: string[]): Promise<AiToolGroup[]> {
  const data = await client<{ groups?: AiToolGroup[] }>('/api/ai/tools', {
    method: 'POST',
    body: JSON.stringify({ enabled }),
  });
  return data.groups || [];
}

export async function aiChat(message: string, sessionId: string): Promise<string> {
  const data = await client<{ reply?: string }>('/api/ai/chat', {
    method: 'POST',
    body: JSON.stringify({ message, session_id: sessionId }),
  });
  return data.reply || '';
}

export async function aiResetSession(sessionId: string): Promise<void> {
  await client('/api/ai/reset', {
    method: 'POST',
    body: JSON.stringify({ session_id: sessionId }),
  });
}

export async function aiChatStream(
  message: string,
  sessionId: string,
  onDelta: (delta: string) => void,
): Promise<void> {
  const response = await fetch(`${settings.clientBase.replace(/\/$/, '')}/api/ai/chat/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, session_id: sessionId }),
  });
  if (!response.ok) {
    await readJson<unknown>(response);
    return;
  }
  if (!response.body) throw new Error('Streaming response is not available.');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split('\n\n');
    buffer = parts.pop() || '';
    for (const part of parts) handleSseEvent(part, onDelta);
  }
  if (buffer) handleSseEvent(buffer, onDelta);
}

function handleSseEvent(raw: string, onDelta: (delta: string) => void) {
  const lines = raw.split('\n');
  const event = lines.find((line) => line.startsWith('event:'))?.slice(6).trim() || 'message';
  const dataLines = lines.filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trim());
  if (!dataLines.length) return;
  let payload: unknown;
  try {
    payload = JSON.parse(dataLines.join('\n'));
  } catch {
    return;
  }
  if (!payload || typeof payload !== 'object') return;
  if (event === 'delta' && 'delta' in payload) {
    onDelta(String(payload.delta || ''));
  }
  if (event === 'error' && 'error' in payload) {
    throw new Error(String(payload.error || 'AI stream failed.'));
  }
}
