import React, { useState, useEffect, useMemo } from 'react';
import { X, Calendar, Clock, Tag, FileText, Sparkles, Wand2, AlertCircle, Flag, Bell } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import toast from 'react-hot-toast';
import { aiService, extractApiError } from '../services/api';
import { useCreateEvent, useEvents, useUpdateEvent } from '../hooks/useFamilyData';
import { FamilyMemberSelector } from './FamilyMemberSelector';
import { RecurrenceSelector } from './RecurrenceSelector';
import { cn } from '../lib/cn';
import { UXFeedback } from '../lib/UXInteractions';
import { parseRRULEToPattern, patternToRRULE, toLocalDateTimeInput } from '../lib/dateUtils';
import type { EventCategory, Priority, RecurrencePattern, CalendarEvent } from '../types';

interface EventModalProps {
  isOpen: boolean;
  onClose: () => void;
  onEventCreated?: () => void;
  initialDate?: Date;
  initialEvent?: CalendarEvent;
  existingEvents?: CalendarEvent[];
}

const CATEGORIES: Array<{ value: EventCategory; label: string; colorClass: string }> = [
  { value: 'family', label: 'Familia', colorClass: 'bg-purple-500' },
  { value: 'work', label: 'Trabajo', colorClass: 'bg-blue-500' },
  { value: 'personal', label: 'Personal', colorClass: 'bg-emerald-500' },
  { value: 'health', label: 'Salud', colorClass: 'bg-red-500' },
  { value: 'leisure', label: 'Ocio', colorClass: 'bg-amber-500' },
  { value: 'school', label: 'Escuela', colorClass: 'bg-indigo-500' },
  { value: 'home', label: 'Hogar', colorClass: 'bg-cyan-500' },
  { value: 'general', label: 'General', colorClass: 'bg-slate-500' },
];

export const EventModal: React.FC<EventModalProps> = ({
  isOpen,
  onClose,
  onEventCreated,
  initialDate,
  initialEvent,
  existingEvents: existingEventsProp,
}) => {
  const { data: fetchedEvents = [] } = useEvents(isOpen && !existingEventsProp);
  const existingEvents = existingEventsProp ?? fetchedEvents;
  const createEvent = useCreateEvent();
  const updateEvent = useUpdateEvent();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [startDate, setStartDate] = useState(() => toLocalDateTimeInput(initialDate ?? new Date()));
  const [endDate, setEndDate] = useState(() =>
    toLocalDateTimeInput(new Date((initialDate ?? new Date()).getTime() + 3_600_000))
  );
  const [category, setCategory] = useState<EventCategory>('family');
  const [priority, setPriority] = useState<Priority>('normal');
  const [notifyPre30, setNotifyPre30] = useState(false);
  const [notifyPre15, setNotifyPre15] = useState(true);
  const [notifyPost, setNotifyPost] = useState(false);
  const [assignedTo, setAssignedTo] = useState<string | null>(null);
  const [isRecurring, setIsRecurring] = useState(false);
  const [recurrencePattern, setRecurrencePattern] = useState<RecurrencePattern>({
    frequency: 'weekly',
    interval: 1,
    daysOfWeek: [],
  });
  const [visibility, setVisibility] = useState<'private' | 'family'>('family');
  const [visibilityType, setVisibilityType] = useState<'invisible' | 'busy'>('busy');
  const [error, setError] = useState('');

  // Edición asistida IA
  const [aiPrompt, setAiPrompt] = useState('');
  const [isAiLoading, setIsAiLoading] = useState(false);
  const [aiSuccess, setAiSuccess] = useState(false);

  useEffect(() => {
    if (!isOpen) return;

    if (initialEvent) {
      const pre = initialEvent.notification_config?.pre ?? [15];
      setTitle(initialEvent.title);
      setDescription(initialEvent.description || '');
      setStartDate(toLocalDateTimeInput(initialEvent.start_time));
      setEndDate(toLocalDateTimeInput(initialEvent.end_time));
      setCategory(initialEvent.category);
      setPriority(initialEvent.priority);
      setNotifyPre30(pre.includes(30));
      setNotifyPre15(pre.includes(15));
      setNotifyPost(Boolean(initialEvent.notification_config?.post));
      setAssignedTo(initialEvent.assigned_to_id ?? null);
      setIsRecurring(Boolean(initialEvent.is_recurring));
      setRecurrencePattern(parseRRULEToPattern(initialEvent.recurrence_pattern));
      setVisibility(initialEvent.visibility);
      setVisibilityType(initialEvent.visibility_type);
    } else {
      const base = initialDate ?? new Date();
      setTitle('');
      setDescription('');
      setStartDate(toLocalDateTimeInput(base));
      setEndDate(toLocalDateTimeInput(new Date(base.getTime() + 3_600_000)));
      setCategory('family');
      setPriority('normal');
      setNotifyPre30(false);
      setNotifyPre15(true);
      setNotifyPost(false);
      setAssignedTo(null);
      setIsRecurring(false);
      setRecurrencePattern({ frequency: 'weekly', interval: 1, daysOfWeek: [] });
      setVisibility('family');
      setVisibilityType('busy');
    }
    setAiPrompt('');
    setAiSuccess(false);
    setError('');
  }, [initialEvent, isOpen, initialDate]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  // Detección proactiva de conflictos desde caché de React Query (sin fetch en cada tecla)
  const conflict = useMemo(() => {
    if (!isOpen || !startDate || !endDate) return null;
    const curStart = new Date(startDate).getTime();
    const curEnd = new Date(endDate).getTime();
    if (Number.isNaN(curStart) || Number.isNaN(curEnd) || curEnd <= curStart) return null;

    const collision = existingEvents.find((e) => {
      if (initialEvent && e.id === initialEvent.id) return false;
      if (e.status === 'cancelled') return false;
      const eStart = new Date(e.start_time).getTime();
      const eEnd = new Date(e.end_time).getTime();
      return curStart < eEnd && curEnd > eStart;
    });

    return collision ? `Aura: este horario se solapa con "${collision.title}"` : null;
  }, [existingEvents, startDate, endDate, isOpen, initialEvent]);

  const handleAiAssist = async () => {
    if (!aiPrompt.trim() || !initialEvent?.id) return;
    setIsAiLoading(true);
    setAiSuccess(false);
    setError('');
    try {
      const suggestion = await aiService.proposeEdit(initialEvent.id, aiPrompt);
      if (suggestion.title) setTitle(suggestion.title);
      if (suggestion.description !== undefined) setDescription(suggestion.description || '');
      if (suggestion.start_time) setStartDate(toLocalDateTimeInput(suggestion.start_time));
      if (suggestion.end_time) setEndDate(toLocalDateTimeInput(suggestion.end_time));
      if (suggestion.category) setCategory(suggestion.category);
      setAiSuccess(true);
      setAiPrompt('');
      UXFeedback.playSound('success');
      setTimeout(() => setAiSuccess(false), 3000);
    } catch (err) {
      setError(extractApiError(err, 'La IA no pudo procesar el cambio'));
      UXFeedback.playSound('error');
    } finally {
      setIsAiLoading(false);
    }
  };

  const isSubmitting = createEvent.isPending || updateEvent.isPending;

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError('');

    if (!title.trim()) {
      setError('El título es obligatorio.');
      return;
    }

    const startObj = new Date(startDate);
    const endObj = new Date(endDate);
    if (Number.isNaN(startObj.getTime()) || Number.isNaN(endObj.getTime())) {
      setError('Ingresa fechas y horas válidas.');
      return;
    }
    if (endObj.getTime() <= startObj.getTime()) {
      setError('La fecha de fin debe ser posterior a la de inicio.');
      return;
    }

    try {
      const pre: number[] = [];
      if (notifyPre30) pre.push(30);
      if (notifyPre15) pre.push(15);

      const payload = {
        title: title.trim(),
        description: description.trim() || null,
        start_time: startObj.toISOString(),
        end_time: endObj.toISOString(),
        category,
        priority,
        visibility,
        visibility_type: visibilityType,
        is_recurring: isRecurring,
        recurrence_pattern: isRecurring ? patternToRRULE(recurrencePattern) : null,
        assigned_to_id: assignedTo,
        notification_config: { pre, post: notifyPost },
      };

      if (initialEvent?.id) {
        await updateEvent.mutateAsync({ id: initialEvent.id, data: payload });
        toast.success('Evento actualizado');
      } else {
        await createEvent.mutateAsync(payload);
        toast.success('Evento creado');
      }

      UXFeedback.playSound('click');
      onEventCreated?.();
      onClose();
    } catch (err) {
      setError(extractApiError(err, initialEvent ? 'Error al actualizar el evento' : 'Error al crear el evento'));
    }
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="event-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="glass-panel w-full max-w-lg max-h-[90vh] overflow-y-auto"
      >
        {/* Header */}
        <div className="sticky top-0 bg-gradient-to-r from-primary-600 to-secondary-600 p-4 flex justify-between items-center rounded-t-2xl z-10">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-white/20 rounded-lg">
              <Calendar className="w-5 h-5 text-white" />
            </div>
            <h2 id="event-modal-title" className="text-xl font-display font-bold text-white">
              {initialEvent ? 'Editar Evento' : 'Nuevo Evento'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="p-2 hover:bg-white/20 rounded-lg transition-colors text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {initialEvent && (
            <div
              className={cn(
                'p-4 rounded-2xl bg-primary-500/10 border border-primary-500/30 transition-all',
                aiSuccess && 'ring-2 ring-emerald-500/50 bg-emerald-500/10 border-emerald-500/30'
              )}
            >
              <div className="flex items-center gap-2 mb-2.5">
                <Sparkles className={cn('w-4 h-4 text-primary-500', isAiLoading && 'animate-spin')} />
                <span className="text-xs font-bold uppercase tracking-wider text-primary-600 dark:text-primary-400">
                  Edición asistida por Aura
                </span>
                {aiSuccess && (
                  <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-300 bg-emerald-500/15 px-2 py-0.5 rounded-full">
                    ¡Campos actualizados!
                  </span>
                )}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleAiAssist();
                    }
                  }}
                  placeholder="Ej: Pásalo a las 18:00 y cambia el título..."
                  className="input-field py-2 text-sm"
                />
                <button
                  type="button"
                  onClick={handleAiAssist}
                  disabled={isAiLoading || !aiPrompt.trim()}
                  className="p-2.5 bg-primary-600 hover:bg-primary-500 disabled:opacity-50 text-white rounded-xl transition-all"
                >
                  <Wand2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          <AnimatePresence>
            {conflict && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="overflow-hidden"
              >
                <div className="p-3 bg-amber-500/15 border border-amber-500/40 rounded-xl flex items-center gap-2.5 text-amber-700 dark:text-amber-300 text-xs">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <p>{conflict}</p>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {error && (
              <div
                role="alert"
                className="p-3 bg-red-500/10 border border-red-500/40 rounded-xl text-red-600 dark:text-red-400 text-sm"
              >
                {error}
              </div>
            )}

            <div>
              <label
                htmlFor="event-title"
                className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                <FileText className="w-4 h-4 inline mr-1.5 text-slate-400" />
                Título *
              </label>
              <input
                id="event-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="input-field"
                placeholder="Ej: Turno médico"
                required
              />
            </div>

            <div>
              <label
                htmlFor="event-description"
                className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Descripción
              </label>
              <textarea
                id="event-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="input-field min-h-[72px] resize-none"
                placeholder="Detalles adicionales..."
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="event-start-date"
                  className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  <Clock className="w-4 h-4 inline mr-1.5 text-slate-400" />
                  Inicio *
                </label>
                <input
                  id="event-start-date"
                  type="datetime-local"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="input-field text-sm"
                  required
                />
              </div>

              <div>
                <label
                  htmlFor="event-end-date"
                  className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  <Clock className="w-4 h-4 inline mr-1.5 text-slate-400" />
                  Fin *
                </label>
                <input
                  id="event-end-date"
                  type="datetime-local"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="input-field text-sm"
                  required
                />
              </div>
            </div>

            <fieldset>
              <legend className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                <Tag className="w-4 h-4 inline mr-1.5 text-slate-400" />
                Categoría
              </legend>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat.value}
                    type="button"
                    onClick={() => setCategory(cat.value)}
                    className={cn(
                      'p-2 rounded-xl border transition-all flex items-center gap-2',
                      category === cat.value
                        ? 'border-primary-500 bg-primary-500/15'
                        : 'border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 hover:border-primary-500/40'
                    )}
                  >
                    <div className={cn('w-2.5 h-2.5 rounded-full shrink-0', cat.colorClass)} />
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-200 truncate">
                      {cat.label}
                    </span>
                  </button>
                ))}
              </div>
            </fieldset>

            <FamilyMemberSelector
              selectedMemberId={assignedTo}
              onSelectMember={setAssignedTo}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="event-priority"
                  className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  <Flag className="w-4 h-4 inline mr-1.5 text-slate-400" />
                  Prioridad
                </label>
                <select
                  id="event-priority"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as Priority)}
                  className="input-field py-2.5 text-sm"
                >
                  <option value="low">Baja</option>
                  <option value="normal">Normal</option>
                  <option value="high">Alta</option>
                  <option value="critical">Crítica</option>
                </select>
              </div>
            </div>

            <fieldset className="p-3.5 bg-amber-500/10 rounded-xl border border-amber-500/25">
              <legend className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400 px-1">
                <Bell className="w-3.5 h-3.5" />
                Recordatorios
              </legend>
              <div className="space-y-1.5 mt-1 text-sm text-slate-700 dark:text-slate-300">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={notifyPre30}
                    onChange={(e) => setNotifyPre30(e.target.checked)}
                    className="rounded"
                  />
                  Avisar 30 min antes
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={notifyPre15}
                    onChange={(e) => setNotifyPre15(e.target.checked)}
                    className="rounded"
                  />
                  Avisar 15 min antes
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={notifyPost}
                    onChange={(e) => setNotifyPost(e.target.checked)}
                    className="rounded"
                  />
                  Verificación posterior («¿Lo hiciste?»)
                </label>
              </div>
            </fieldset>

            <RecurrenceSelector
              isRecurring={isRecurring}
              onToggleRecurring={setIsRecurring}
              pattern={recurrencePattern}
              onPatternChange={setRecurrencePattern}
            />

            {/* Privacidad */}
            <div className="space-y-3 p-4 bg-slate-50 dark:bg-white/5 rounded-2xl border border-slate-200 dark:border-white/10">
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
                Privacidad del Evento
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setVisibility('family')}
                  className={cn(
                    'p-2 rounded-xl border text-xs font-semibold transition-all',
                    visibility === 'family'
                      ? 'border-primary-500 bg-primary-500/15 text-primary-600 dark:text-primary-300'
                      : 'border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
                  )}
                >
                  Familiar (Visible)
                </button>
                <button
                  type="button"
                  onClick={() => setVisibility('private')}
                  className={cn(
                    'p-2 rounded-xl border text-xs font-semibold transition-all',
                    visibility === 'private'
                      ? 'border-primary-500 bg-primary-500/15 text-primary-600 dark:text-primary-300'
                      : 'border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
                  )}
                >
                  Personal (Privado)
                </button>
              </div>

              {visibility === 'private' && (
                <div className="pt-2 border-t border-slate-200 dark:border-white/10 space-y-2">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 italic">
                    Los demás miembros verán este horario como:
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setVisibilityType('busy')}
                      className={cn(
                        'p-1.5 rounded-lg border text-xs font-medium transition-all',
                        visibilityType === 'busy'
                          ? 'border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          : 'border-slate-200 dark:border-white/10 text-slate-500'
                      )}
                    >
                      "Ocupado"
                    </button>
                    <button
                      type="button"
                      onClick={() => setVisibilityType('invisible')}
                      className={cn(
                        'p-1.5 rounded-lg border text-xs font-medium transition-all',
                        visibilityType === 'invisible'
                          ? 'border-slate-500 bg-slate-500/15 text-slate-700 dark:text-slate-200'
                          : 'border-slate-200 dark:border-white/10 text-slate-500'
                      )}
                    >
                      Invisible
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="flex gap-3 pt-2">
              <button type="button" onClick={onClose} className="btn-secondary flex-1">
                Cancelar
              </button>
              <button type="submit" disabled={isSubmitting} className="btn-primary flex-1">
                {isSubmitting ? (
                  <span className="inline-block w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : initialEvent ? (
                  'Actualizar Evento'
                ) : (
                  'Crear Evento'
                )}
              </button>
            </div>
          </form>
        </div>
      </motion.div>
    </div>
  );
};
