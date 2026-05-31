import { useCallback, useEffect, useRef, useState } from 'react';

// 工作区左右两栏宽度可拖拽调整，中栏自适应；记忆到 localStorage。
const STORAGE_KEY = 'workspace-columns-v1';
const LEFT = { min: 240, max: 480, def: 340 };
const RIGHT = { min: 220, max: 440, def: 320 };

type Side = 'left' | 'right';

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function loadWidths(): { left: number; right: number } {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { left?: number; right?: number };
      return {
        left: clamp(Number(parsed.left) || LEFT.def, LEFT.min, LEFT.max),
        right: clamp(Number(parsed.right) || RIGHT.def, RIGHT.min, RIGHT.max),
      };
    }
  } catch {
    // 损坏的存储值忽略，回退默认。
  }
  return { left: LEFT.def, right: RIGHT.def };
}

export function useResizableColumns() {
  const [widths, setWidths] = useState(loadWidths);
  const [active, setActive] = useState<Side | null>(null);
  // 拖拽起点与起始宽度放 ref，避免 pointermove 期间反复重建监听。
  const drag = useRef<{ side: Side; startX: number; startW: number } | null>(null);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(widths));
  }, [widths]);

  const onPointerMove = useCallback((event: PointerEvent) => {
    const current = drag.current;
    if (!current) return;
    const dx = event.clientX - current.startX;
    if (current.side === 'left') {
      // 左栏：向右拖变宽。
      setWidths((w) => ({ ...w, left: clamp(current.startW + dx, LEFT.min, LEFT.max) }));
    } else {
      // 右栏：向左拖变宽（dx 为负 → 宽度增加）。
      setWidths((w) => ({ ...w, right: clamp(current.startW - dx, RIGHT.min, RIGHT.max) }));
    }
  }, []);

  const endDrag = useCallback(() => {
    drag.current = null;
    setActive(null);
    document.body.classList.remove('resizing');
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', endDrag);
  }, [onPointerMove]);

  useEffect(() => endDrag, [endDrag]);

  const startResize = useCallback(
    (side: Side) => (event: React.PointerEvent) => {
      event.preventDefault();
      drag.current = { side, startX: event.clientX, startW: side === 'left' ? widths.left : widths.right };
      setActive(side);
      document.body.classList.add('resizing');
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', endDrag);
    },
    [widths.left, widths.right, onPointerMove, endDrag],
  );

  return {
    left: widths.left,
    right: widths.right,
    active,
    startResize,
    gridTemplateColumns: `${widths.left}px 6px minmax(0, 1fr) 6px ${widths.right}px`,
  };
}
