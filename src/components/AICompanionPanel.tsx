import React, { useState } from 'react';
import { Sparkles, X, Calendar, Check, Loader2 } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '../lib/cn';
import { UXFeedback } from '../lib/UXInteractions';
import type { AIOptimizationResponse, AISuggestion } from '../types';

interface AICompanionPanelProps {
  data: AIOptimizationResponse;
  onApply: (suggestion: AISuggestion) => Promise<void> | void;
  onDismiss: () => void;
  onDismissSuggestion: (id: string) => void;
}

function formatSuggestedTime(raw?: string): string | null {
  if (!raw) return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleString('es-ES', {
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const AICompanionPanel: React.FC<AICompanionPanelProps> = ({
  data,
  onApply,
  onDismiss,
  onDismissSuggestion,
}) => {
  const [applyingKey, setApplyingKey] = useState<string | null>(null);

  if (data.sugerencias.length === 0) return null;

  const handleApplyClick = async (sug: AISuggestion, key: string) => {
    if (applyingKey) return;
    setApplyingKey(key);
    try {
      await onApply(sug);
    } finally {
      setApplyingKey(null);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      className="mb-4"
    >
      <div className="bg-gradient-to-br from-primary-500/10 via-secondary-500/5 to-accent-500/10 border border-primary-500/25 rounded-2xl p-4 sm:p-5 relative">
        <button
          type="button"
          onClick={() => {
            UXFeedback.playSound('click');
            onDismiss();
          }}
          aria-label="Cerrar panel de Aura"
          className="absolute top-3 right-3 p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-full"
        >
          <X size={16} />
        </button>

        <div className="flex items-start gap-3">
          <div className="p-2.5 bg-gradient-to-br from-primary-500 to-secondary-500 rounded-xl shadow text-white shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Sugerencias de Aura
              </h3>
              {data.tiempo_libre_ganado && (
                <span className="text-[11px] font-bold px-2 py-0.5 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 rounded-full">
                  +{data.tiempo_libre_ganado} libre
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 mb-4 leading-relaxed">
              {data.analisis}
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              <AnimatePresence mode="popLayout">
                {data.sugerencias.map((sug) => {
                  const key = `${sug.event_id}-${sug.accion}`;
                  const isApplying = applyingKey === key;
                  const formattedTime = formatSuggestedTime(sug.nuevo_horario);
                  return (
                    <motion.div
                      key={key}
                      layout
                      initial={{ scale: 0.95, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.95, opacity: 0 }}
                      className="bg-white/90 dark:bg-slate-800/90 border border-slate-200 dark:border-white/10 rounded-xl p-3.5 shadow-sm flex flex-col justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <span
                            className={cn(
                              'text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full',
                              sug.accion === 'mover'
                                ? 'bg-blue-500/15 text-blue-600 dark:text-blue-300'
                                : sug.accion === 'eliminar'
                                  ? 'bg-red-500/15 text-red-600 dark:text-red-300'
                                  : 'bg-purple-500/15 text-purple-600 dark:text-purple-300'
                            )}
                          >
                            {sug.accion}
                          </span>
                          <button
                            type="button"
                            onClick={() => onDismissSuggestion(sug.event_id)}
                            aria-label="Descartar sugerencia"
                            className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
                          >
                            <X size={13} />
                          </button>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 italic">
                          "{sug.razon}"
                        </p>
                        {formattedTime && (
                          <div className="flex items-center gap-1 text-xs text-primary-600 dark:text-primary-400 font-semibold mt-2">
                            <Calendar size={12} />
                            {formattedTime}
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={Boolean(applyingKey)}
                        onClick={() => void handleApplyClick(sug, key)}
                        className="w-full py-1.5 bg-primary-600 hover:bg-primary-500 disabled:opacity-60 text-white text-xs font-bold rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors"
                      >
                        {isApplying ? (
                          <Loader2 size={13} className="animate-spin" />
                        ) : (
                          <Check size={13} />
                        )}
                        {isApplying ? 'Aplicando...' : 'Aplicar'}
                      </button>
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
};
