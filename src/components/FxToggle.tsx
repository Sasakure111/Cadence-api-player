import { Sparkles } from 'lucide-react';
import { FX_LABEL, useUiStore } from '../stores/uiStore';

// 视觉特效强度切换：点击循环 关→弱→中→强。状态在 uiStore，横竖屏共用。
export function FxToggle({ className = '' }: { className?: string }) {
  const fxLevel = useUiStore((state) => state.fxLevel);
  const cycleFx = useUiStore((state) => state.cycleFx);
  return (
    <button
      className={`fxToggle iconButton${fxLevel === 'off' ? ' off' : ''} ${className}`}
      onClick={cycleFx}
      aria-label={FX_LABEL[fxLevel]}
      title={`${FX_LABEL[fxLevel]}（点击切换）`}
    >
      <Sparkles size={15} />
      <span className="fxLabel">{FX_LABEL[fxLevel].replace('特效', '')}</span>
    </button>
  );
}
