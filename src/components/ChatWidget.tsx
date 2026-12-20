import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Send,
  MessageCircle,
  X,
  Smile,
  ChevronDown,
  Sparkles,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import toast from 'react-hot-toast';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { aiService, chatService } from '../services/api';
import { useFamilyMembers } from '../hooks/useFamilyData';
import { cn } from '../lib/cn';
import { UXFeedback } from '../lib/UXInteractions';
import type { AIInsight, ChatMessage } from '../types';

const QUICK_EMOJIS = ['😊', '👍', '❤️', '😂', '🎉', '👏', '🙏', '🔥'];

interface TypingUser {
  user_id: string;
  user_name: string;
}

interface ChatWidgetProps {
  externalOpen?: boolean;
  onExternalOpenHandled?: () => void;
}

const fmtTime = (iso?: string) =>
  iso
    ? new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
    : '';

const getInitials = (name?: string) =>
  (name ?? '?')
    .split(' ')
    .map((n) => n[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);

export const ChatWidget: React.FC<ChatWidgetProps> = ({
  externalOpen,
  onExternalOpenHandled,
}) => {
  const { user } = useAuth();
  const familyId = user?.family_id ?? null;
  const { data: members = [] } = useFamilyMembers(Boolean(familyId));

  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [isConnected, setIsConnected] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [typingUsers, setTypingUsers] = useState<TypingUser[]>([]);
  const [showEmojis, setShowEmojis] = useState(false);
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const [auraInsights, setAuraInsights] = useState<AIInsight[]>([]);
  const [hasNewInsight, setHasNewInsight] = useState(false);

  const isOpenRef = useRef(isOpen);
  useEffect(() => {
    isOpenRef.current = isOpen;
  }, [isOpen]);

  useEffect(() => {
    if (externalOpen) {
      setIsOpen(true);
      setUnreadCount(0);
      setHasNewInsight(false);
      onExternalOpenHandled?.();
    }
  }, [externalOpen, onExternalOpenHandled]);

  const channelRef = useRef<ReturnType<NonNullable<typeof supabase>['channel']> | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesAreaRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingTimeoutsRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const lastTypingEmitRef = useRef<number>(0);
  const lastInsightsFetchRef = useRef<number>(0);

  // Limpiar estado al cambiar de familia o salir de ella
  useEffect(() => {
    setMessages([]);
    setTypingUsers([]);
    setUnreadCount(0);
    setAuraInsights([]);
    setHasNewInsight(false);
    lastInsightsFetchRef.current = 0;
  }, [familyId]);

  useEffect(() => {
    const timeouts = typingTimeoutsRef.current;
    return () => {
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      for (const t of timeouts.values()) clearTimeout(t);
      timeouts.clear();
    };
  }, []);

  const membersMap = useRef<Map<string, { full_name: string; color: string }>>(new Map());
  useEffect(() => {
    const map = new Map<string, { full_name: string; color: string }>();
    for (const m of members) {
      map.set(m.id, { full_name: m.full_name, color: m.color });
    }
    membersMap.current = map;
  }, [members]);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  const handleScroll = () => {
    const el = messagesAreaRef.current;
    if (!el) return;
    setShowScrollBtn(el.scrollHeight - el.scrollTop - el.clientHeight > 80);
  };

  useEffect(() => {
    if (isOpen) {
      scrollToBottom();
      setUnreadCount(0);
      setHasNewInsight(false);
    }
  }, [messages, isOpen, scrollToBottom]);

  // Insights proactivos de Aura: solo al abrir el chat si pasaron >30 min y la pestaña está visible
  useEffect(() => {
    if (!isOpen || !user?.id || !familyId) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    const now = Date.now();
    if (now - lastInsightsFetchRef.current < 30 * 60_000) return;

    let cancelled = false;
    lastInsightsFetchRef.current = now;
    void aiService
      .getProactiveInsights()
      .then((res) => {
        if (!cancelled && res.insights?.length > 0) {
          setAuraInsights(res.insights);
        }
      })
      .catch(() => {
        // Silencioso si no hay IA configurada
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, user?.id, familyId]);

  // Cargar historial + suscripción Supabase Realtime (postgres_changes + broadcast typing)
  useEffect(() => {
    if (!user?.id || !familyId) return;
    let active = true;

    void chatService
      .getHistory(familyId)
      .then((history) => {
        if (active) setMessages(history);
      })
      .catch(() => {
        // No bloquear UI
      });

    if (!supabase) return;

    const channel = supabase
      .channel(`chat-family-${familyId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'chat_messages',
          filter: `family_id=eq.${familyId}`,
        },
        (payload) => {
          const row = payload.new as {
            id: string;
            family_id: string;
            user_id: string;
            content: string;
            created_at: string;
          };
          const member = membersMap.current.get(row.user_id);
          const msg: ChatMessage = {
            id: row.id,
            family_id: row.family_id,
            user_id: row.user_id,
            user_name: member?.full_name ?? (row.user_id === user.id ? user.full_name : 'Familiar'),
            user_color: member?.color ?? (row.user_id === user.id ? user.color : '#06b6d4'),
            content: row.content,
            created_at: row.created_at,
          };
          setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
          if (!isOpenRef.current && row.user_id !== user.id) {
            setUnreadCount((c) => c + 1);
            UXFeedback.playSound('pop', { passive: true });
          }
        }
      )
      .on('broadcast', { event: 'typing' }, (event) => {
        const data = event.payload as { user_id?: string; user_name?: string; typing?: boolean };
        if (!data?.user_id || data.user_id === user.id) return;
        const senderId = data.user_id;
        const existingTimer = typingTimeoutsRef.current.get(senderId);
        if (existingTimer) {
          clearTimeout(existingTimer);
          typingTimeoutsRef.current.delete(senderId);
        }

        if (data.typing) {
          setTypingUsers((prev) =>
            prev.some((u) => u.user_id === senderId)
              ? prev
              : [...prev, { user_id: senderId, user_name: data.user_name || 'Familiar' }]
          );
          const timeoutId = setTimeout(() => {
            setTypingUsers((prev) => prev.filter((u) => u.user_id !== senderId));
            typingTimeoutsRef.current.delete(senderId);
          }, 3000);
          typingTimeoutsRef.current.set(senderId, timeoutId);
        } else {
          setTypingUsers((prev) => prev.filter((u) => u.user_id !== senderId));
        }
      })
      .subscribe((status) => {
        setIsConnected(status === 'SUBSCRIBED');
      });

    channelRef.current = channel;
    return () => {
      active = false;
      channelRef.current = null;
      void supabase?.removeChannel(channel);
    };
  }, [user?.id, user?.full_name, user?.color, familyId]);

  const sendTypingSignal = useCallback(() => {
    if (!channelRef.current || !user) return;
    const now = Date.now();
    if (now - lastTypingEmitRef.current < 1500) return;
    lastTypingEmitRef.current = now;

    void channelRef.current.send({
      type: 'broadcast',
      event: 'typing',
      payload: { user_id: user.id, user_name: user.full_name, typing: true },
    });
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => {
      void channelRef.current?.send({
        type: 'broadcast',
        event: 'typing',
        payload: { user_id: user.id, user_name: user.full_name, typing: false },
      });
    }, 2000);
  }, [user]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const content = newMessage.trim();
    if (!content || !familyId || isSending) return;

    setIsSending(true);
    setNewMessage('');
    setShowEmojis(false);
    try {
      const sent = await chatService.sendMessage(familyId, content);
      setMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
      inputRef.current?.focus();
    } catch {
      setNewMessage(content);
      toast.error('No se pudo enviar el mensaje');
    } finally {
      setIsSending(false);
    }
  };

  if (!user || !familyId) return null;

  return (
    <div
      className={cn(
        'fixed bottom-20 lg:bottom-4 right-4 z-40 flex flex-col items-end',
        isOpen ? 'w-[calc(100vw-2rem)] sm:w-96' : 'w-auto'
      )}
    >
      <AnimatePresence>
        {!isOpen && (
          <motion.button
            id="chat-fab"
            type="button"
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            exit={{ scale: 0 }}
            onClick={() => setIsOpen(true)}
            aria-label="Abrir chat familiar"
            className={cn(
              'relative w-12 h-12 sm:w-14 sm:h-14 rounded-full shadow-xl flex items-center justify-center bg-gradient-to-br from-secondary-600 to-accent-600 text-white hover:scale-105 transition-transform',
              hasNewInsight && 'ring-4 ring-primary-500/40'
            )}
          >
            <MessageCircle size={24} />
            {hasNewInsight && (
              <span className="absolute -top-1.5 -left-1.5 bg-primary-500 p-1 rounded-full shadow border-2 border-white dark:border-slate-900">
                <Sparkles size={11} />
              </span>
            )}
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[20px] h-[20px] px-1 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center border-2 border-white dark:border-slate-900">
                {unreadCount}
              </span>
            )}
          </motion.button>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.96 }}
            className="w-full flex flex-col h-[480px] sm:h-[520px] rounded-3xl shadow-2xl border border-slate-200 dark:border-white/10 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl overflow-hidden"
          >
            {/* Header */}
            <div className="p-4 bg-gradient-to-r from-primary-600 to-secondary-600 flex justify-between items-center text-white">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center">
                  <MessageCircle size={18} />
                </div>
                <div>
                  <p className="font-bold text-sm">Chat Familiar</p>
                  <p className="text-white/80 text-[10px] flex items-center gap-1">
                    {isConnected ? (
                      <>
                        <Wifi className="w-3 h-3" /> En vivo
                      </>
                    ) : (
                      <>
                        <WifiOff className="w-3 h-3" /> Conectando...
                      </>
                    )}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Cerrar chat"
                className="p-1.5 hover:bg-white/20 rounded-lg"
              >
                <X size={18} />
              </button>
            </div>

            {/* Mensajes */}
            <div
              ref={messagesAreaRef}
              onScroll={handleScroll}
              className="relative flex-1 overflow-y-auto px-4 py-4 space-y-3 bg-slate-50 dark:bg-slate-950/60"
            >
              {messages.length === 0 && auraInsights.length === 0 && (
                <p className="text-center text-slate-500 text-xs mt-12">
                  ¡Saluda a tu familia!
                </p>
              )}

              {auraInsights.map((insight) => (
                <div
                  key={insight.id}
                  className="bg-gradient-to-br from-primary-500/10 to-accent-500/10 border border-primary-500/25 rounded-2xl p-3 text-xs space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-primary-600 dark:text-primary-300 flex items-center gap-1">
                      <Sparkles className="w-3.5 h-3.5" />
                      {insight.title}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setAuraInsights((prev) => prev.filter((i) => i.id !== insight.id))
                      }
                      className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
                      aria-label="Descartar tip"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <p className="text-slate-700 dark:text-slate-200 leading-relaxed">
                    {insight.content}
                  </p>
                </div>
              ))}

              {messages.map((msg) => {
                const isMe = msg.user_id === user.id;
                return (
                  <div
                    key={msg.id}
                    className={cn('flex gap-2 items-end', isMe ? 'flex-row-reverse' : 'flex-row')}
                  >
                    {!isMe && (
                      <div
                        className="w-7 h-7 rounded-full flex-shrink-0 flex items-center justify-center text-white text-[10px] font-bold"
                        style={{ backgroundColor: msg.user_color || '#06b6d4' }}
                      >
                        {getInitials(msg.user_name)}
                      </div>
                    )}
                    <div className={cn('flex flex-col gap-0.5 max-w-[78%]', isMe && 'items-end')}>
                      {!isMe && (
                        <span className="text-[10px] font-semibold text-slate-500 px-1">
                          {msg.user_name}
                        </span>
                      )}
                      <div
                        className={cn(
                          'px-3.5 py-2 rounded-2xl text-sm shadow-sm break-words',
                          isMe
                            ? 'bg-gradient-to-br from-primary-600 to-secondary-600 text-white rounded-br-sm'
                            : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 rounded-bl-sm border border-slate-200 dark:border-white/10'
                        )}
                      >
                        {msg.content}
                      </div>
                      <time className="text-[10px] text-slate-400 px-1">
                        {fmtTime(msg.created_at)}
                      </time>
                    </div>
                  </div>
                );
              })}

              {typingUsers.length > 0 && (
                <p className="text-[11px] italic text-slate-500 px-1">
                  {typingUsers.map((u) => u.user_name).join(', ')} está escribiendo...
                </p>
              )}
              <div ref={messagesEndRef} />
            </div>

            {showScrollBtn && (
              <button
                type="button"
                onClick={scrollToBottom}
                aria-label="Ir al último mensaje"
                className="absolute bottom-16 right-4 p-2 rounded-full bg-primary-600 text-white shadow-lg"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            )}

            {/* Input */}
            <div className="p-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-white/10">
              <form onSubmit={handleSendMessage} className="flex items-center gap-2">
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowEmojis((v) => !v)}
                    aria-label="Insertar emoji"
                    className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
                  >
                    <Smile size={18} />
                  </button>
                  {showEmojis && (
                    <div className="absolute bottom-full left-0 mb-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-white/10 rounded-2xl shadow-xl p-1.5 flex gap-0.5 z-20">
                      {QUICK_EMOJIS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => {
                            setNewMessage((p) => p + emoji);
                            setShowEmojis(false);
                            inputRef.current?.focus();
                          }}
                          className="w-8 h-8 text-lg rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700"
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <input
                  ref={inputRef}
                  type="text"
                  value={newMessage}
                  onChange={(e) => {
                    setNewMessage(e.target.value);
                    if (e.target.value.length > 0) sendTypingSignal();
                  }}
                  placeholder="Escribe un mensaje..."
                  className="flex-1 bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-slate-900 dark:text-slate-100 text-sm rounded-2xl px-3.5 py-2 outline-none focus:border-primary-500"
                />
                <button
                  type="submit"
                  disabled={!newMessage.trim() || isSending}
                  aria-label="Enviar mensaje"
                  className="p-2.5 rounded-2xl bg-gradient-to-br from-primary-600 to-secondary-600 text-white shadow disabled:opacity-40"
                >
                  <Send size={16} />
                </button>
              </form>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
