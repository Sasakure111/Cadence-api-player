import { ChevronLeft, ListMusic, Loader2, Play, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { playlistDetail, userPlaylists } from '../services/api';
import { useUserStore } from '../stores/userStore';
import { formatTime } from '../utils/formatTime';
import type { PlaylistDetail, PlaylistMeta, Song } from '../types';

interface LibraryPanelProps {
  open: boolean;
  onClose: () => void;
  onPlay: (tracks: Song[], startIndex: number) => void;
}

export function LibraryPanel({ open, onClose, onPlay }: LibraryPanelProps) {
  const loggedIn = useUserStore((state) => state.loggedIn);
  const profile = useUserStore((state) => state.profile);

  const [playlists, setPlaylists] = useState<PlaylistMeta[]>([]);
  const [detail, setDetail] = useState<PlaylistDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 打开且已登录时拉取「我的歌单」。
  useEffect(() => {
    if (!open || !loggedIn || !profile?.userId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    userPlaylists(profile.userId)
      .then((list) => {
        if (!cancelled) setPlaylists(list);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, loggedIn, profile?.userId]);

  async function openPlaylist(id: PlaylistMeta['id']) {
    setLoading(true);
    setError(null);
    try {
      setDetail(await playlistDetail(id));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  function play(tracks: Song[], index: number) {
    onPlay(tracks, index);
    onClose();
  }

  if (!open) return null;

  return (
    <div className="modalMask" onClick={onClose}>
      <div className="libraryPanel" onClick={(event) => event.stopPropagation()}>
        <div className="libraryHead">
          {detail ? (
            <button className="iconButton" onClick={() => setDetail(null)} aria-label="返回">
              <ChevronLeft size={18} />
            </button>
          ) : (
            <span className="libraryTitle"><ListMusic size={18} /> 我的歌单</span>
          )}
          {detail ? <span className="libraryTitle">{detail.meta.name}</span> : <span />}
          <button className="iconButton" onClick={onClose} aria-label="关闭"><X size={18} /></button>
        </div>

        {error ? <div className="notice">{error}</div> : null}

        {!loggedIn ? (
          <div className="notice">请先登录（右上角「登录」）再查看你的歌单。</div>
        ) : loading ? (
          <div className="libraryLoading"><Loader2 className="spin" size={28} /></div>
        ) : detail ? (
          <PlaylistTracks detail={detail} onPlay={play} />
        ) : (
          <div className="playlistGrid">
            {playlists.map((playlist) => (
              <button className="playlistCard" key={playlist.id} onClick={() => void openPlaylist(playlist.id)}>
                {playlist.coverImgUrl ? <img src={`${playlist.coverImgUrl}?param=200y200`} alt="" /> : <div className="coverFallback">♪</div>}
                <strong>{playlist.name}</strong>
                <small>{playlist.trackCount ?? 0} 首</small>
              </button>
            ))}
            {!playlists.length ? <div className="notice">没有找到歌单。</div> : null}
          </div>
        )}
      </div>
    </div>
  );
}

interface PlaylistTracksProps {
  detail: PlaylistDetail;
  onPlay: (tracks: Song[], startIndex: number) => void;
}

function PlaylistTracks({ detail, onPlay }: PlaylistTracksProps) {
  return (
    <div className="playlistDetail">
      <div className="playlistMeta">
        {detail.meta.coverImgUrl ? <img src={`${detail.meta.coverImgUrl}?param=240y240`} alt="" /> : <div className="coverFallback">♪</div>}
        <div className="playlistMetaText">
          <h2>{detail.meta.name}</h2>
          <p>{detail.meta.creator ? `${detail.meta.creator} · ` : ''}{detail.tracks.length} 首</p>
          {detail.meta.description ? <p className="playlistDesc">{detail.meta.description}</p> : null}
          <button className="playAllButton" onClick={() => onPlay(detail.tracks, 0)} disabled={!detail.tracks.length}>
            <Play size={16} /> 全部播放
          </button>
        </div>
      </div>
      <div className="songList">
        {detail.tracks.map((song, index) => (
          <button className="songRow trackRow" key={`${song.id}-${index}`} onClick={() => onPlay(detail.tracks, index)}>
            <span className="trackIndex">{index + 1}</span>
            <span>
              <strong>{song.name}</strong>
              <small>{song.artists} · {song.album}</small>
            </span>
            <small className="trackDur">{song.durationMs ? formatTime(song.durationMs / 1000) : ''}</small>
          </button>
        ))}
      </div>
    </div>
  );
}
