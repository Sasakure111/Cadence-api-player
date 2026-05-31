import { Activity, Drum } from 'lucide-react';
import { PULSE_LABEL, useUiStore } from '../stores/uiStore';

// 唱片脉冲驱动方式切换：鼓点 ↔ BPM。状态在 uiStore，横竖屏共用。
// 样式复用 FxToggle 的 fxToggle/iconButton 类，外观一致。
export function PulseModeToggle({ className = '' }: { className?: string }) {
  const pulseMode = useUiStore((state) => state.pulseMode);
  const togglePulseMode = useUiStore((state) => state.togglePulseMode);
  const label = `脉冲：${PULSE_LABEL[pulseMode]}`;
  return (
    <button
      className={`fxToggle iconButton ${className}`}
      onClick={togglePulseMode}
      aria-label={label}
      title={`${label}（点击切换鼓点/BPM）`}
    >
      {pulseMode === 'bpm' ? <Activity size={15} /> : <Drum size={15} />}
      <span className="fxLabel">{PULSE_LABEL[pulseMode]}</span>
    </button>
  );
}
