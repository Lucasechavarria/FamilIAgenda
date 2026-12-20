import React from 'react';
import { Check, X, Calendar, Clock, Trash2, Edit3, PlusCircle, Sparkles } from 'lucide-react';
import { cn } from '../lib/cn';
import type { AuraAction } from '../types';

export type { AuraAction };

interface AuraActionCardProps {
  action: AuraAction;
  onConfirm: () => void;
  onCancel: () => void;
  isProcessing?: boolean;
}

export const AuraActionCard: React.FC<AuraActionCardProps> = ({
  action,
  onConfirm,
  onCancel,
  isProcessing,
}) => {
  // FIX bug UX: antes las respuestas QUERY no tenían botón de cerrar y bloqueaban el input
  if (action.action === 'QUERY') {
    return (
      <div className="bg-primary-500/10 border border-primary-500/30 rounded-2xl p-4 space-y-3 animate-in fade-in">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 text-primary-600 dark:text-primary-300 font-bold text-xs uppercase tracking-wider">
            <Sparkles className="w-4 h-4" />
            Respuesta de Aura
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cerrar respuesta"
            className="p-1 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
          {action.answer || 'No encontré información suficiente para responder.'}
        </p>
        <button
          type="button"
          onClick={onCancel}
          className="w-full py-2 text-xs font-semibold rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200 hover:border-primary-500/50 transition-colors"
        >
          Hacer otra consulta
        </button>
      </div>
    );
  }

  const icon =
    action.action === 'CREATE' ? (
      <PlusCircle className="text-emerald-500" />
    ) : action.action === 'UPDATE' ? (
      <Edit3 className="text-blue-500" />
    ) : (
      <Trash2 className="text-rose-500" />
    );

  const title =
    action.action === 'CREATE'
      ? 'Nuevo Evento'
      : action.action === 'UPDATE'
        ? 'Modificar Evento'
        : '¿Eliminar Evento?';

  const startTime = action.start_time || action.changes?.start_time;
  const parsedStart = startTime ? new Date(startTime) : null;
  const formattedStart =
    parsedStart && !Number.isNaN(parsedStart.getTime())
      ? parsedStart.toLocaleString('es-ES', {
          weekday: 'short',
          day: '2-digit',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
        })
      : null;

  return (
    <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-lg p-5 space-y-4">
      <div className="flex items-center gap-3">
        <div className="p-2 bg-slate-100 dark:bg-slate-700 rounded-xl">{icon}</div>
        <div>
          <h4 className="font-bold text-slate-900 dark:text-white">{title}</h4>
          <p className="text-xs text-slate-500 dark:text-slate-400">Propuesta de Aura</p>
        </div>
      </div>

      <div className="space-y-2.5 text-sm text-slate-700 dark:text-slate-300">
        <div className="flex items-center gap-2">
          <Calendar className="w-4 h-4 text-primary-500 shrink-0" />
          <span className="font-medium">{action.title || action.changes?.title || 'Evento'}</span>
        </div>

        {formattedStart && (
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-primary-500 shrink-0" />
            <span>{formattedStart}</span>
          </div>
        )}

        {action.action === 'UPDATE' && action.changes && (
          <div className="p-2.5 bg-blue-500/10 rounded-xl border border-blue-500/20 space-y-1">
            <p className="text-[10px] font-bold text-blue-600 dark:text-blue-300 uppercase tracking-wider">
              Cambios propuestos
            </p>
            {Object.entries(action.changes)
              .filter(([, value]) => value !== undefined && value !== null)
              .map(([key, value]) => (
                <p key={key} className="text-xs text-slate-600 dark:text-slate-300">
                  <span className="capitalize font-medium">{key.replace('_', ' ')}</span>:{' '}
                  {String(value)}
                </p>
              ))}
          </div>
        )}
      </div>

      <div className="flex gap-2.5">
        <button
          type="button"
          onClick={onCancel}
          disabled={isProcessing}
          className="flex-1 px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-700/60 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition-colors"
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={isProcessing}
          className={cn(
            'flex-1 px-4 py-2 text-sm font-bold text-white rounded-xl transition-all shadow-sm flex items-center justify-center gap-2',
            action.action === 'DELETE'
              ? 'bg-rose-500 hover:bg-rose-600'
              : 'bg-primary-600 hover:bg-primary-500'
          )}
        >
          {isProcessing ? (
            <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
          ) : (
            <>
              <Check className="w-4 h-4" />
              Confirmar
            </>
          )}
        </button>
      </div>
    </div>
  );
};
