import { GripVertical, ListMusic, Trash2, Volume2, X } from 'lucide-react';
import { useState } from 'react';
import type { DragEvent } from 'react';
import { usePlayerStore } from '../stores/playerStore';

interface QueuePanelProps {
  onPlayAt: (index: number) => void;
  onClear: () => void;
  // 删除当前正在播放的那首时，由 App 决定是否续播补位的歌。
  onRemoveCurrent: (nextIndex: number) => void;
}

export function QueuePanel({ onPlayAt, onClear, onRemoveCurrent }: QueuePanelProps) {
  const queue = usePlayerStore((state) => state.queue);
  const currentIndex = usePlayerStore((state) => state.currentIndex);
  const isPlaying = usePlayerStore((state) => state.isPlaying);
  const removeFromQueue = usePlayerStore((state) => state.removeFromQueue);
  const moveInQueue = usePlayerStore((state) => state.moveInQueue);

  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);

  function handleRemove(index: number) {
    const { removedCurrent } = removeFromQueue(index);
    if (removedCurrent) {
      // 删的是当前曲：store 已让 currentIndex 指向补位的歌，交给 App 续播。
      onRemoveCurrent(usePlayerStore.getState().currentIndex);
    }
  }

  function onDrop(event: DragEvent, to: number) {
    event.preventDefault();
    if (dragIndex !== null && dragIndex !== to) moveInQueue(dragIndex, to);
    setDragIndex(null);
    setOverIndex(null);
  }

  return (
    <aside className="queuePanel">
      <div className="panelHead">
        <span><ListMusic size={17} /> 播放队列</span>
        <button className="iconButton" onClick={onClear} aria-label="清空队列" title="清空队列" disabled={!queue.length}>
          <Trash2 size={16} />
        </button>
      </div>
      <div className="songList">
        {queue.map((song, index) => {
          const active = index === currentIndex;
          return (
            <div
              className={`songRow queueRow${active ? ' active' : ''}${overIndex === index ? ' dropTarget' : ''}${
                dragIndex === index ? ' dragging' : ''
              }`}
              key={`${song.id}-${index}`}
              draggable
              onDragStart={() => setDragIndex(index)}
              onDragEnd={() => {
                setDragIndex(null);
                setOverIndex(null);
              }}
              onDragOver={(event) => {
                event.preventDefault();
                if (overIndex !== index) setOverIndex(index);
              }}
              onDrop={(event) => onDrop(event, index)}
            >
              <span className="dragHandle" aria-hidden="true"><GripVertical size={15} /></span>
              <button className="songRowMain" onClick={() => onPlayAt(index)}>
                <span>
                  <strong>{song.name}</strong>
                  <small>{song.artists} · {song.album}</small>
                </span>
              </button>
              {active ? (
                <span className="nowBadge" aria-label="正在播放">
                  <Volume2 size={15} className={isPlaying ? 'pulse' : ''} />
                </span>
              ) : null}
              <button className="rowAction" onClick={() => handleRemove(index)} aria-label="从队列移除" title="移除">
                <X size={15} />
              </button>
            </div>
          );
        })}
        {!queue.length ? <div className="notice">队列为空。</div> : null}
      </div>
    </aside>
  );
}
