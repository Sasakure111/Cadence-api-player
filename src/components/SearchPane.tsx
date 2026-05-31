import { ListMusic, ListPlus, Loader2, Play, Search, Volume2 } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { searchSongs } from '../services/api';
import { usePlayerStore } from '../stores/playerStore';
import type { Song } from '../types';

interface SearchPaneProps {
  onPlay: (song: Song) => void;
  onEnqueue: (song: Song) => void;
  onOpenLibrary: () => void;
}

export function SearchPane({ onPlay, onEnqueue, onOpenLibrary }: SearchPaneProps) {
  const [keywords, setKeywords] = useState('');
  const [results, setResults] = useState<Song[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 当前正在播放的歌 id，用于在搜索结果里高亮同一首。
  const currentId = usePlayerStore((state) => state.currentSong?.id);
  const isPlaying = usePlayerStore((state) => state.isPlaying);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!keywords.trim()) return;
    setLoading(true);
    setError(null);
    try {
      setResults(await searchSongs(keywords.trim()));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <aside className="sidePanel">
      <form className="searchBox" onSubmit={(event) => void submit(event)}>
        <Search size={18} />
        <input value={keywords} onChange={(event) => setKeywords(event.target.value)} placeholder="搜索歌曲或歌手" />
        <button type="submit" disabled={loading} aria-label="搜索">
          {loading ? <Loader2 className="spin" size={18} /> : <Search size={18} />}
        </button>
      </form>
      <button className="libraryEntry" onClick={onOpenLibrary}>
        <ListMusic size={16} /> 我的歌单
      </button>
      <div className="panelHead">
        <span>搜索结果</span>
        <small>{results.length ? `${results.length} 首` : '待搜索'}</small>
      </div>
      {error ? <div className="notice">{error}</div> : null}
      <div className="songList">
        {results.map((song) => {
          const active = currentId !== undefined && song.id === currentId;
          return (
            <div className={`songRow withActions ${active ? 'active' : ''}`} key={song.id}>
              <button className="songRowMain" onClick={() => onPlay(song)} onDoubleClick={() => onPlay(song)}>
                <span>
                  <strong>{song.name}</strong>
                  <small>{song.artists} · {song.album}</small>
                </span>
              </button>
              {active ? (
                <span className="nowBadge" title={isPlaying ? '正在播放' : '已暂停'} aria-label="正在播放">
                  <Volume2 size={15} className={isPlaying ? 'pulse' : ''} />
                </span>
              ) : null}
              <button className="rowAction" onClick={() => onEnqueue(song)} aria-label="加入队列" title="加入队列">
                <ListPlus size={16} />
              </button>
              <button className="rowAction" onClick={() => onPlay(song)} aria-label="播放" title="播放">
                <Play size={16} />
              </button>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
