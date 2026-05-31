import { Bot, MessageCircle, Settings2, SquarePen, X } from 'lucide-react';
import { useState } from 'react';
import { AiChatBody } from './AiChatBody';
import type { AiChat } from '../hooks/useAiChat';

interface AiPanelProps {
  ai: AiChat;
}

// 横屏形态：右下角可收起的浮窗。聊天状态由 App 注入（与竖屏共用）。
export function AiPanel({ ai }: AiPanelProps) {
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button className="aiFab" onClick={() => setOpen(true)} aria-label="Open AI assistant" title="AI Assistant">
        <MessageCircle size={20} />
      </button>
    );
  }

  return (
    <section className="aiPanel" aria-label="AI Assistant">
      <header className="aiHead">
        <span>
          <Bot size={17} />
          AI Assistant
        </span>
        <small className={ai.config?.ready ? 'ready' : ''}>{ai.statusText}</small>
        <button
          className="iconButton"
          onClick={ai.startNewConversation}
          disabled={ai.loading || ai.messages.length === 0}
          aria-label="New conversation"
          title="新对话（清空记忆）"
        >
          <SquarePen size={16} />
        </button>
        <button
          className={`iconButton${ai.showTools ? ' active' : ''}`}
          onClick={() => ai.setShowTools((value) => !value)}
          aria-label="Tool settings"
          aria-pressed={ai.showTools}
          title="工具开关"
        >
          <Settings2 size={16} />
        </button>
        <button className="iconButton" onClick={() => setOpen(false)} aria-label="Close AI assistant" title="Close">
          <X size={16} />
        </button>
      </header>
      <AiChatBody ai={ai} />
    </section>
  );
}
