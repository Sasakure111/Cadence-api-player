import { Bot, Loader2, Send } from 'lucide-react';
import type { AiChat } from '../hooks/useAiChat';

interface AiChatBodyProps {
  ai: AiChat;
  /** 空态文案随形态略有差异。 */
  emptyHint?: string;
}

// AI 聊天的核心可视部分：工具开关 + 消息列表 + 错误 + 输入框。
// 横屏浮窗(AiDock)与竖屏内联(PortraitShell)共用，外层各自提供头部与容器。
export function AiChatBody({ ai, emptyHint }: AiChatBodyProps) {
  return (
    <>
      {ai.showTools ? (
        <div className="aiTools" aria-label="AI 工具开关">
          <p className="aiToolsHint">只把启用的工具交给模型，少发无关工具更省 token、点歌更准。</p>
          {ai.tools === null ? (
            <div className="aiToolsLoading">
              <Loader2 className="spin" size={16} /> 读取中
            </div>
          ) : (
            ai.tools.map((group) => (
              <button
                key={group.id}
                className={`aiToolRow${group.enabled ? ' on' : ''}`}
                onClick={() => void ai.toggleTool(group)}
                disabled={!group.available || ai.savingTool !== null}
                title={group.available ? '' : '缺少前置配置，无法启用'}
              >
                <span className="aiToolText">
                  <strong>
                    {group.label}
                    <em>{group.tool_count}</em>
                  </strong>
                  <small>{group.available ? group.description : `${group.description}（未配置）`}</small>
                </span>
                <span className={`aiToolSwitch${group.enabled ? ' on' : ''}`} aria-hidden>
                  {ai.savingTool === group.id ? <Loader2 className="spin" size={13} /> : null}
                </span>
              </button>
            ))
          )}
        </div>
      ) : null}

      <div className="aiMessages" ref={ai.listRef}>
        {ai.messages.length === 0 ? (
          <div className="aiEmpty">
            <Bot size={26} />
            <strong>{emptyHint || 'API connectivity test'}</strong>
            <small>Send a message after configuring backend/.env.</small>
          </div>
        ) : null}
        {ai.messages.map((message, index) => (
          <div className={`aiBubble ${message.role}`} key={`${message.role}-${index}`}>
            {message.content || (message.role === 'assistant' && ai.loading ? 'Thinking' : '')}
          </div>
        ))}
      </div>

      {ai.error ? <button className="aiError" onClick={() => ai.setError(null)}>{ai.error}</button> : null}

      <form className="aiInput" onSubmit={(event) => void ai.submit(event)}>
        <input
          value={ai.input}
          onChange={(event) => ai.setInput(event.target.value)}
          placeholder={ai.config?.ready ? '对 DJ 说点什么…' : 'Configure AI_API_KEY first'}
          disabled={ai.loading}
        />
        <button type="submit" disabled={ai.loading || !ai.input.trim()} aria-label="Send" title="Send">
          {ai.loading ? <Loader2 className="spin" size={17} /> : <Send size={17} />}
        </button>
      </form>
    </>
  );
}
