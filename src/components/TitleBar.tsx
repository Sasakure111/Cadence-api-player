import { LogOut, Minus, Monitor, Smartphone, Square, User, X } from 'lucide-react';
import { logout as apiLogout } from '../services/api';
import { useUserStore } from '../stores/userStore';
import { useUiStore } from '../stores/uiStore';
import { formatClock, useNow } from '../hooks/useNow';

async function windowAction(action: 'minimize' | 'toggleMaximize' | 'close') {
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const win = getCurrentWindow();
    if (action === 'minimize') await win.minimize();
    if (action === 'toggleMaximize') await win.toggleMaximize();
    if (action === 'close') await win.close();
  } catch {
    // Browser preview keeps these controls inert.
  }
}

interface TitleBarProps {
  onLogin: () => void;
}

export function TitleBar({ onLogin }: TitleBarProps) {
  const loggedIn = useUserStore((state) => state.loggedIn);
  const profile = useUserStore((state) => state.profile);
  const setLogin = useUserStore((state) => state.setLogin);
  const layout = useUiStore((state) => state.layout);
  const toggleLayout = useUiStore((state) => state.toggleLayout);
  const now = useNow();

  async function handleLogout() {
    try {
      await apiLogout();
    } finally {
      setLogin(null);
    }
  }

  return (
    <header className="titlebar" data-tauri-drag-region>
      <div className="brandMark" aria-hidden="true" />
      <strong>Cadence</strong>
      <span className="titleClock" aria-label="当前时间">{formatClock(now)}</span>
      <div className="loginArea">
        {loggedIn ? (
          <div className="userChip">
            {profile?.avatarUrl ? <img src={profile.avatarUrl} alt="" /> : <User size={18} />}
            <strong>{profile?.nickname || '已登录'}</strong>
            {profile?.vipType ? <span className="vipTag">VIP</span> : null}
            <button className="iconButton" onClick={() => void handleLogout()} aria-label="退出登录" title="退出登录">
              <LogOut size={15} />
            </button>
          </div>
        ) : (
          <button className="loginButton" onClick={onLogin}>登录</button>
        )}
      </div>
      <button
        className="iconButton layoutToggle"
        onClick={toggleLayout}
        aria-label={layout === 'portrait' ? '切换到横屏' : '切换到竖屏小窗'}
        title={layout === 'portrait' ? '切换到横屏' : '切换到竖屏小窗'}
      >
        {layout === 'portrait' ? <Monitor size={16} /> : <Smartphone size={16} />}
      </button>
      <div className="windowControls">
        <button aria-label="最小化" onClick={() => void windowAction('minimize')}>
          <Minus size={16} />
        </button>
        <button aria-label="最大化" onClick={() => void windowAction('toggleMaximize')}>
          <Square size={14} />
        </button>
        <button aria-label="关闭" onClick={() => void windowAction('close')}>
          <X size={16} />
        </button>
      </div>
    </header>
  );
}
