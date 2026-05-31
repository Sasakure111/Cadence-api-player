export type PlayMode = 'sequence' | 'loop' | 'shuffle' | 'single';

export interface Song {
  id: number | string;
  name: string;
  artists: string;
  album: string;
  picUrl?: string;
  durationMs?: number;
}

export interface ClientStatus {
  playing: boolean;
  paused: boolean;
  current_time: number;
  duration: number | null;
  queue_length: number;
  current_index: number;
  current_song: Song | null;
  last_error?: string;
}

export interface ClientCommand {
  id: number;
  type: 'play_song' | 'play_search' | 'control' | 'set_queue';
  payload: Record<string, unknown>;
  created_at: number;
}

export interface LoginProfile {
  userId?: number;
  nickname?: string;
  avatarUrl?: string;
  vipType?: number;
}

// 二维码登录轮询状态码：800 过期 / 801 待扫码 / 802 待确认 / 803 成功。
export interface QrCheckResult {
  code: number;
  message?: string;
  cookie_saved?: boolean;
}

export interface LoginStatusResult {
  loggedIn: boolean;
  profile: LoginProfile | null;
  hasSavedCookie: boolean;
}

export interface PlaylistMeta {
  id: number | string;
  name: string;
  coverImgUrl?: string;
  description?: string;
  creator?: string;
  trackCount?: number;
}

export interface PlaylistDetail {
  meta: PlaylistMeta;
  tracks: Song[];
}

export interface AiConfig {
  provider: string;
  base_url: string;
  model: string;
  timeout: number;
  temperature: number;
  max_tokens: number;
  has_api_key: boolean;
  ready: boolean;
}

export interface AiMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AiToolGroup {
  id: string;
  label: string;
  description: string;
  tool_count: number;
  available: boolean;
  enabled: boolean;
}
