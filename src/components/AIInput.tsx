import React, { useState, useEffect, useCallback } from 'react';
import { Send, Sparkles, X, Loader2 } from 'lucide-react';
import { aiService, extractApiError } from '../services/api';
import { useCreateEvent, useDeleteEvent, useUpdateEvent } from '../hooks/useFamilyData';
import { UXFeedback } from '../lib/UXInteractions';
import { AuraActionCard, type AuraAction } from './AuraActionCard';

interface AIInputProps {
  onEventCreated?: () => void;
  externalPrompt?: { text: string; nonce: number } | null;
}

export const AIInput: React.FC<AIInputProps> = ({ onEventCreated, externalPrompt }) => {
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);
  const [action, setAction] = useState<AuraAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [streamingText, setStreamingText] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);

  const createEvent = useCreateEvent();
  const updateEvent = useUpdateEvent();
  const deleteEvent = useDeleteEvent();

  const runPrompt = useCallback(async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed) return;
    if (trimmed.length < 3) {
      setError('Escribe al menos 3 caracteres para Aura.');
      return;
    }

    setText(trimmed);
    setLoading(true);
    setError(null);
    setAction(null);
    setStreamingText('');
    setIsStreaming(true);

    UXFeedback.playSound('pop');
    UXFeedback.vibrate('light');

    await aiService.interpretStream(
      trimmed,
      (token) => {
        if (token) setStreamingText(token);
      },
      (result) => {
        setAction(result);
        setIsStreaming(false);
        setLoading(false);
        if (result.action === 'QUERY' && result.answer) {
          setStreamingText(result.answer);
        }
      },
      (errMsg) => {
        setError(errMsg);
        setIsStreaming(false);
        setLoading(false);
      }
    );
  }, []);

  useEffect(() => {
    if (externalPrompt && externalPrompt.text.trim()) {
      void runPrompt(externalPrompt.text);
    }
  }, [externalPrompt, runPrompt]);

  const handleInterpret = async (e: React.FormEvent) => {
    e.preventDefault();
    await runPrompt(text);
  };

  const handleConfirmAction = async () => {
    if (!action) return;
    setLoading(true);
    setError(null);
    try {
      UXFeedback.vibrate('medium');

      if (action.action === 'CREATE') {
        const parsedStart = action.start_time ? new Date(action.start_time) : null;
        const startDate =
          parsedStart && !Number.isNaN(parsedStart.getTime())
            ? parsedStart
            : new Date(Date.now() + 3_600_000);
        const parsedEnd = action.end_time ? new Date(action.end_time) : null;
        const endDate =
          parsedEnd &&
          !Number.isNaN(parsedEnd.getTime()) &&
          parsedEnd.getTime() > startDate.getTime()
            ? parsedEnd
            : new Date(startDate.getTime() + 3_600_000);

        await createEvent.mutateAsync({
          title: action.title || 'Nuevo Evento',
          start_time: startDate.toISOString(),
          end_time: endDate.toISOString(),
          category: action.category || 'family',
          priority: 'normal',
          description: '',
          visibility: 'family',
          visibility_type: 'busy',
          is_recurring: false,
        });
      } else if (action.action === 'UPDATE') {
        if (
          !action.id ||
          !action.changes ||
          Object.keys(action.changes).filter(
            (k) => action.changes?.[k as keyof typeof action.changes] !== undefined
          ).length === 0
        ) {
          setError('Aura no identificó qué evento modificar. Intenta ser más específico.');
          return;
        }
        await updateEvent.mutateAsync({ id: action.id, data: action.changes });
      } else if (action.action === 'DELETE') {
        if (!action.id) {
          setError('Aura no identificó qué evento eliminar. Intenta ser más específico.');
          return;
        }
        await deleteEvent.mutateAsync(action.id);
      } else {
        setAction(null);
        return;
      }

      setAction(null);
      setText('');
      setStreamingText('');
      UXFeedback.playSound('success');
      onEventCreated?.();
    } catch (err) {
      setError(extractApiError(err, 'No pude completar la acción seleccionada.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col">
      <div className="bg-white dark:bg-slate-800/80 rounded-2xl p-4 mb-4 border border-slate-200 dark:border-white/10 shadow-sm relative overflow-hidden">
        <div className="flex items-center gap-2 mb-1.5 text-primary-700 dark:text-primary-300 font-bold text-sm">
          <Sparkles size={18} className="text-primary-500 animate-pulse" />
          <span>Asistente Aura</span>
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          Escribe en lenguaje natural:{' '}
          <span className="italic text-primary-600 dark:text-primary-400 font-medium">
            "Cena familiar mañana a las 21:00"
          </span>
        </p>
      </div>

      <div className="relative">
        {!action ? (
          <form onSubmit={handleInterpret} className="relative flex flex-col">
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  void runPrompt(text);
                }
              }}
              placeholder="¿Qué planeas hacer? Aura puede crear, mover o borrar eventos..."
              className="w-full h-36 p-4 pr-14 bg-white dark:bg-slate-800/90 border border-slate-200 dark:border-white/10 rounded-2xl focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 outline-none resize-none text-sm text-slate-800 dark:text-slate-100 placeholder:text-slate-400 shadow-sm transition-all"
              disabled={loading}
            />
            {isStreaming && (
              <div className="absolute inset-0 bg-white/85 dark:bg-slate-900/85 rounded-2xl flex items-center justify-center backdrop-blur-sm z-20 p-4 text-center">
                <div className="flex flex-col items-center gap-2">
                  <Loader2 className="w-7 h-7 text-primary-500 animate-spin" />
                  <p className="text-xs font-bold text-primary-600 dark:text-primary-400">
                    Aura está pensando...
                  </p>
                  {streamingText && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 max-w-[220px]">
                      {streamingText}
                    </p>
                  )}
                </div>
              </div>
            )}
            <button
              type="submit"
              disabled={loading || !text.trim()}
              aria-label="Enviar mensaje a Aura"
              className="absolute bottom-3 right-3 bg-gradient-to-r from-primary-600 to-secondary-600 hover:from-primary-500 hover:to-secondary-500 disabled:opacity-40 text-white p-2.5 rounded-xl shadow-md transition-all active:scale-95"
            >
              <Send size={18} />
            </button>
          </form>
        ) : (
          <AuraActionCard
            action={action}
            onConfirm={handleConfirmAction}
            onCancel={() => {
              setAction(null);
              setStreamingText('');
            }}
            isProcessing={loading}
          />
        )}

        {error && (
          <div className="mt-3 p-3 bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-300 text-xs rounded-xl flex items-start gap-2">
            <X className="w-4 h-4 shrink-0 mt-0.5 cursor-pointer" onClick={() => setError(null)} />
            <span>{error}</span>
          </div>
        )}
      </div>
    </div>
  );
};
