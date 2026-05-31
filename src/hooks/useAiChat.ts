import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { aiChatStream, aiConfig, aiResetSession, aiToolGroups, setAiToolGroups } from '../services/api';
import type { AiConfig, AiMessage, AiToolGroup } from '../types';

const SESSION_KEY = 'ai_session_id';

function makeSessionId(): string {
  const fromCrypto = globalThis.crypto?.randomUUID?.();
  return fromCrypto || `s_${Date.now()}_${Math.random().toString(36).slice(2)}`;
}

function loadSessionId(): string {
  const existing = localStorage.getItem(SESSION_KEY);
  if (existing) return existing;
  const created = makeSessionId();
  localStorage.setItem(SESSION_KEY, created);
  return created;
}

// AI 聊天的全部状态与动作；提升到 App 层，横屏浮窗与竖屏内联共用同一份会话。
export function useAiChat() {
  const [config, setConfig] = useState<AiConfig | null>(null);
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showTools, setShowTools] = useState(false);
  const [tools, setTools] = useState<AiToolGroup[] | null>(null);
  const [savingTool, setSavingTool] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState(loadSessionId);
  const listRef = useRef<HTMLDivElement | null>(null);

  const refreshConfig = useCallback(() => {
    aiConfig()
      .then(setConfig)
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
    aiToolGroups()
      .then(setTools)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    refreshConfig();
  }, [refreshConfig]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, loading]);

  const startNewConversation = useCallback(() => {
    if (loading) return;
    void aiResetSession(sessionId).catch(() => undefined);
    const created = makeSessionId();
    localStorage.setItem(SESSION_KEY, created);
    setSessionId(created);
    setMessages([]);
    setError(null);
    setShowTools(false);
  }, [loading, sessionId]);

  const toggleTool = useCallback(
    async (group: AiToolGroup) => {
      if (!tools || savingTool || !group.available) return;
      const enabled = tools
        .filter((item) => (item.id === group.id ? !group.enabled : item.enabled))
        .map((item) => item.id);
      setSavingTool(group.id);
      try {
        setTools(await setAiToolGroups(enabled));
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setSavingTool(null);
      }
    },
    [tools, savingTool],
  );

  const submit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      const text = input.trim();
      if (!text || loading) return;
      const nextMessages: AiMessage[] = [...messages, { role: 'user', content: text }];
      setMessages(nextMessages);
      setInput('');
      setError(null);
      setLoading(true);
      setMessages([...nextMessages, { role: 'assistant', content: '' }]);
      try {
        let reply = '';
        await aiChatStream(text, sessionId, (delta) => {
          reply += delta;
          setMessages([...nextMessages, { role: 'assistant', content: reply }]);
        });
        if (!reply.trim()) {
          setMessages([...nextMessages, { role: 'assistant', content: 'No response.' }]);
        }
        const nextConfig = await aiConfig().catch(() => null);
        if (nextConfig) setConfig(nextConfig);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        setMessages(nextMessages);
      } finally {
        setLoading(false);
      }
    },
    [input, loading, messages, sessionId],
  );

  const statusText = useMemo(() => {
    if (!config) return 'Checking API';
    if (!config.ready) return 'API not configured';
    return `${config.provider} / ${config.model}`;
  }, [config]);

  return {
    config,
    messages,
    input,
    setInput,
    loading,
    error,
    setError,
    showTools,
    setShowTools,
    tools,
    savingTool,
    toggleTool,
    startNewConversation,
    submit,
    statusText,
    listRef,
  };
}

export type AiChat = ReturnType<typeof useAiChat>;
