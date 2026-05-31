import { Loader2, RefreshCw, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { loginQrCheck, loginQrCreate, loginQrKey, loginStatus } from '../services/api';
import { useUserStore } from '../stores/userStore';

interface LoginModalProps {
  open: boolean;
  onClose: () => void;
}

// 二维码登录轮询状态码文案。
const STATUS_TEXT: Record<number, string> = {
  800: '二维码已过期，请刷新',
  801: '请用网易云音乐 App 扫码',
  802: '已扫码，请在手机上确认登录',
  803: '登录成功',
};

export function LoginModal({ open, onClose }: LoginModalProps) {
  const setLogin = useUserStore((state) => state.setLogin);
  const [qrImg, setQrImg] = useState('');
  const [hint, setHint] = useState('正在生成二维码…');
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 自增以手动重新生成二维码（过期后刷新）。
  const [reloadKey, setReloadKey] = useState(0);

  const cancelled = useRef(false);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    if (!open) return;
    cancelled.current = false;
    setExpired(false);
    setError(null);
    setQrImg('');
    setHint('正在生成二维码…');

    let key = '';
    const clearTimer = () => {
      if (timer.current !== null) {
        window.clearTimeout(timer.current);
        timer.current = null;
      }
    };

    const poll = async () => {
      if (cancelled.current) return;
      try {
        const result = await loginQrCheck(key);
        if (cancelled.current) return;
        setHint(STATUS_TEXT[result.code] || `状态 ${result.code}`);
        if (result.code === 803) {
          const status = await loginStatus();
          if (cancelled.current) return;
          setLogin(status.profile);
          onClose();
          return;
        }
        if (result.code === 800) {
          setExpired(true);
          return; // 过期则停止轮询，等用户刷新
        }
      } catch (err) {
        if (cancelled.current) return;
        setError(err instanceof Error ? err.message : String(err));
        return;
      }
      timer.current = window.setTimeout(poll, 2000);
    };

    void (async () => {
      try {
        key = await loginQrKey();
        if (cancelled.current) return;
        if (!key) throw new Error('未能获取登录二维码 key');
        const img = await loginQrCreate(key);
        if (cancelled.current) return;
        setQrImg(img);
        setHint(STATUS_TEXT[801]);
        timer.current = window.setTimeout(poll, 2000);
      } catch (err) {
        if (!cancelled.current) setError(err instanceof Error ? err.message : String(err));
      }
    })();

    return () => {
      cancelled.current = true;
      clearTimer();
    };
  }, [open, reloadKey, onClose, setLogin]);

  if (!open) return null;

  return (
    <div className="modalMask" onClick={onClose}>
      <div className="loginModal" onClick={(event) => event.stopPropagation()}>
        <button className="iconButton modalClose" onClick={onClose} aria-label="关闭">
          <X size={18} />
        </button>
        <h2>扫码登录网易云音乐</h2>
        <div className="qrBox">
          {qrImg ? <img src={qrImg} alt="登录二维码" /> : <Loader2 className="spin" size={32} />}
          {expired ? (
            <button className="qrRefresh" onClick={() => setReloadKey((value) => value + 1)}>
              <RefreshCw size={16} /> 刷新二维码
            </button>
          ) : null}
        </div>
        <p className="qrHint">{error || hint}</p>
        <small>用网易云音乐手机 App 扫描，登录后可享 VIP 音质与个人歌单。</small>
      </div>
    </div>
  );
}
