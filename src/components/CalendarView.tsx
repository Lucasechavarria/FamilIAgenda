import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import timeGridPlugin from '@fullcalendar/timegrid';
import interactionPlugin, { type DateClickArg } from '@fullcalendar/interaction';
import listPlugin from '@fullcalendar/list';
import esLocale from '@fullcalendar/core/locales/es';
import type { DatesSetArg, EventClickArg, EventDropArg } from '@fullcalendar/core';
import { X, Clock, AlignLeft, Plus, CheckCircle2, Edit3, Trash2, Share2 } from 'lucide-react';
import toast from 'react-hot-toast';
import {
  useCompleteEvent,
  useDeleteEvent,
  useEvents,
  useFamilyMembers,
  useUpdateEvent,
} from '../hooks/useFamilyData';
import { useAuth } from '../context/AuthContext';
import { calendarService, extractApiError } from '../services/api';
import { EventModal } from './EventModal';
import { UXFeedback } from '../lib/UXInteractions';
import { formatLocalDate, formatLocalTime } from '../lib/dateUtils';
import type { CalendarEvent, EventShare } from '../types';

const CATEGORY_COLORS: Record<string, string> = {
  work: '#3b82f6',
  school: '#6366f1',
  health: '#ef4444',
  leisure: '#10b981',
  personal: '#06b6d4',
  family: '#8b5cf6',
  home: '#0ea5e9',
  general: '#64748b',
  other: '#64748b',
};

interface CalendarViewProps {
  focusedEvent?: { id: string; date?: string; nonce: number } | null;
}

export const CalendarView: React.FC<CalendarViewProps> = ({ focusedEvent }) => {
  const { user, refreshUser } = useAuth();
  const calendarRef = useRef<FullCalendar | null>(null);
  const [visibleRange, setVisibleRange] = useState<{ start: string; end: string } | undefined>(
    undefined
  );
  const { data: rawEvents = [], isLoading } = useEvents(Boolean(visibleRange), visibleRange);
  const { data: members = [] } = useFamilyMembers(Boolean(user?.family_id));
  const updateEvent = useUpdateEvent();
  const deleteEvent = useDeleteEvent();
  const completeEvent = useCompleteEvent();

  const isFamilyAdmin = user?.family_role === 'admin';
  const isFamilyMod = user?.family_role === 'moderator';

  const canEditEvent = useCallback(
    (evt: CalendarEvent) => {
      if (evt.title === 'Ocupado') return false;
      if (typeof evt.can_edit === 'boolean') return evt.can_edit;
      if (evt.owner_id === user?.id) return true;
      return evt.visibility === 'family' && (isFamilyAdmin || isFamilyMod);
    },
    [user?.id, isFamilyAdmin, isFamilyMod]
  );

  const canCompleteEvent = useCallback(
    (evt: CalendarEvent) => {
      if (evt.status === 'completed' || evt.title === 'Ocupado') return false;
      if (typeof evt.can_complete === 'boolean') return evt.can_complete;
      return true;
    },
    []
  );

  const canDeleteEvent = useCallback(
    (evt: CalendarEvent) => {
      if (evt.title === 'Ocupado') return false;
      if (evt.owner_id === user?.id) return true;
      return evt.visibility === 'family' && isFamilyAdmin;
    },
    [user?.id, isFamilyAdmin]
  );

  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [createInitialDate, setCreateInitialDate] = useState<Date | undefined>(undefined);

  // Estado para compartir eventos
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [shares, setShares] = useState<EventShare[]>([]);
  const [isLoadingShares, setIsLoadingShares] = useState(false);
  const [shareMemberId, setShareMemberId] = useState('');
  const [shareEmail, setShareEmail] = useState('');
  const [shareCanEdit, setShareCanEdit] = useState(false);
  const [isSharing, setIsSharing] = useState(false);

  const isEventOwner = Boolean(selectedEvent && user && selectedEvent.owner_id === user.id);
  const handledFocusNonceRef = useRef<number | null>(null);

  const loadShares = useCallback(async (eventId: string) => {
    setIsLoadingShares(true);
    try {
      const list = await calendarService.getEventShares(eventId);
      setShares(list);
    } catch (error) {
      toast.error(extractApiError(error, 'No se pudieron cargar los compartidos'));
    } finally {
      setIsLoadingShares(false);
    }
  }, []);

  useEffect(() => {
    if (isDetailOpen && isShareOpen && isEventOwner && selectedEvent) {
      void loadShares(selectedEvent.id);
    }
  }, [isDetailOpen, isShareOpen, isEventOwner, selectedEvent, loadShares]);

  useEffect(() => {
    if (!isDetailOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsDetailOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDetailOpen]);

  useEffect(() => {
    if (!focusedEvent?.id || handledFocusNonceRef.current === focusedEvent.nonce) return;

    if (focusedEvent.date) {
      const target = new Date(focusedEvent.date);
      if (!Number.isNaN(target.getTime())) {
        calendarRef.current?.getApi().gotoDate(target);
      }
    }
    const existing = rawEvents.find((e) => e.id === focusedEvent.id);
    if (existing) {
      handledFocusNonceRef.current = focusedEvent.nonce;
      setSelectedEvent(existing);
      setIsShareOpen(false);
      setShares([]);
      setIsDetailOpen(true);
      return;
    }
    let cancelled = false;
    void calendarService
      .getEvent(focusedEvent.id)
      .then((evt) => {
        if (cancelled) return;
        handledFocusNonceRef.current = focusedEvent.nonce;
        if (evt.start_time) {
          const target = new Date(evt.start_time);
          if (!Number.isNaN(target.getTime())) {
            calendarRef.current?.getApi().gotoDate(target);
          }
        }
        setSelectedEvent(evt);
        setIsShareOpen(false);
        setShares([]);
        setIsDetailOpen(true);
      })
      .catch(() => {
        if (!cancelled) handledFocusNonceRef.current = focusedEvent.nonce;
      });
    return () => {
      cancelled = true;
    };
  }, [focusedEvent, rawEvents]);

  const handleDatesSet = useCallback((info: DatesSetArg) => {
    const start = info.start.toISOString();
    const end = info.end.toISOString();
    setVisibleRange((prev) => (prev && prev.start === start && prev.end === end ? prev : { start, end }));
  }, []);

  const handleShareSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEvent) return;
    const trimmedEmail = shareEmail.trim();
    if (!shareMemberId && !trimmedEmail) {
      toast.error('Selecciona un miembro o ingresa un correo electrónico.');
      return;
    }
    setIsSharing(true);
    try {
      const created = await calendarService.shareEvent(selectedEvent.id, {
        ...(shareMemberId ? { shared_with_user_id: shareMemberId } : { email: trimmedEmail }),
        can_edit: shareCanEdit,
      });
      setShares((prev) => [...prev, created]);
      setShareMemberId('');
      setShareEmail('');
      setShareCanEdit(false);
      toast.success('Evento compartido');
    } catch (error) {
      toast.error(extractApiError(error, 'No se pudo compartir el evento'));
    } finally {
      setIsSharing(false);
    }
  };

  const handleUnshare = async (shareId: string) => {
    if (!selectedEvent) return;
    try {
      await calendarService.unshareEvent(selectedEvent.id, shareId);
      setShares((prev) => prev.filter((s) => s.id !== shareId));
      toast.success('Acceso revocado');
    } catch (error) {
      toast.error(extractApiError(error, 'No se pudo revocar el acceso'));
    }
  };

  const availableShareMembers = useMemo(() => {
    const sharedUserIds = new Set(shares.map((s) => s.shared_with_user_id));
    return members.filter((m) => m.id !== user?.id && !sharedUserIds.has(m.id));
  }, [members, shares, user?.id]);

  const calendarEvents = useMemo(
    () =>
      rawEvents.map((evt) => ({
        id: evt.id,
        title: evt.status === 'completed' ? `✓ ${evt.title}` : evt.title,
        start: evt.start_time,
        end: evt.end_time,
        editable: canEditEvent(evt),
        backgroundColor: CATEGORY_COLORS[evt.category] ?? '#64748b',
        borderColor: 'transparent',
        textColor: '#ffffff',
        classNames: [
          evt.title === 'Ocupado' ? 'event-busy' : '',
          evt.has_conflict ? 'event-conflict' : '',
          evt.status === 'completed' ? 'opacity-65' : '',
        ].filter(Boolean),
        extendedProps: { raw: evt },
      })),
    [rawEvents, canEditEvent]
  );

  const handleEventDrop = async (info: EventDropArg) => {
    if (!info.event.start) return;
    try {
      await updateEvent.mutateAsync({
        id: info.event.id,
        data: {
          start_time: info.event.start.toISOString(),
          end_time: (
            info.event.end ?? new Date(info.event.start.getTime() + 3_600_000)
          ).toISOString(),
        },
      });
      toast.success('Evento reprogramado');
    } catch {
      info.revert();
      toast.error('No se pudo reprogramar el evento');
    }
  };

  const handleEventClick = (info: EventClickArg) => {
    const raw = info.event.extendedProps.raw as CalendarEvent | undefined;
    if (!raw) return;
    setSelectedEvent(raw);
    setIsShareOpen(false);
    setShares([]);
    setShareMemberId('');
    setShareEmail('');
    setShareCanEdit(false);
    setIsDetailOpen(true);
  };

  const handleDateClick = (info: DateClickArg) => {
    setCreateInitialDate(info.date);
    setIsCreateOpen(true);
  };

  const handleDelete = async () => {
    if (!selectedEvent) return;
    if (!window.confirm('¿Seguro que quieres eliminar este evento?')) return;
    try {
      await deleteEvent.mutateAsync(selectedEvent.id);
      toast.success('Evento eliminado');
      setIsDetailOpen(false);
    } catch {
      toast.error('No tienes permiso o ocurrió un error al eliminar.');
    }
  };

  const handleComplete = async () => {
    if (!selectedEvent) return;
    try {
      await completeEvent.mutateAsync(selectedEvent.id);
      await refreshUser();
      UXFeedback.playSound('success');
      UXFeedback.vibrate('success');
      toast.success('¡Evento completado! +10 XP', { icon: '✨' });
      setIsDetailOpen(false);
    } catch {
      toast.error('No se pudo completar el evento.');
    }
  };

  const selectedColor = selectedEvent ? CATEGORY_COLORS[selectedEvent.category] ?? '#64748b' : '#64748b';

  return (
    <div className="h-full glass-panel p-2 sm:p-4 overflow-hidden flex flex-col relative">
      <style>{`
        .fc { font-family: 'Inter', sans-serif; }
        .fc-toolbar { flex-wrap: wrap; gap: 0.5rem; }
        .fc-toolbar-title { font-size: 1.15rem !important; font-weight: 800; color: #0f172a; text-transform: capitalize; }
        .dark .fc-toolbar-title { color: #f8fafc; }
        .fc-button { border-radius: 10px !important; font-weight: 600 !important; font-size: 0.8rem !important; padding: 6px 12px !important; box-shadow: none !important; border: 1px solid transparent !important; text-transform: capitalize; }
        .fc-button-primary { background: transparent !important; color: #64748b !important; }
        .dark .fc-button-primary { color: #94a3b8 !important; }
        .fc-button-primary:hover { background: rgba(148,163,184,0.15) !important; color: #0f172a !important; }
        .dark .fc-button-primary:hover { color: #f8fafc !important; }
        .fc-button-primary:not(:disabled).fc-button-active { background: color-mix(in srgb, var(--color-primary-500) 20%, transparent) !important; color: var(--color-primary-600) !important; }
        .dark .fc-button-primary:not(:disabled).fc-button-active { color: var(--color-primary-300) !important; }
        .fc-today-button { background: var(--color-primary-600) !important; color: #fff !important; }
        .fc-theme-standard td, .fc-theme-standard th { border-color: rgba(148,163,184,0.2); }
        .dark .fc-theme-standard td, .dark .fc-theme-standard th { border-color: rgba(148,163,184,0.14); }
        .fc-col-header-cell-cushion { font-size: 0.72rem; text-transform: uppercase; font-weight: 700; color: #64748b; }
        .dark .fc-col-header-cell-cushion { color: #94a3b8; }
        .fc-daygrid-day-number { font-weight: 600; font-size: 0.8rem; color: #475569; }
        .dark .fc-daygrid-day-number { color: #cbd5e1; }
        .fc-day-today { background-color: color-mix(in srgb, var(--color-primary-500) 10%, transparent) !important; }
        .fc-timegrid-slot-label-cushion { color: #64748b; font-size: 0.72rem; }
        .dark .fc-timegrid-slot-label-cushion { color: #94a3b8; }
        .fc-event { border-radius: 6px; padding: 1px 4px; font-size: 0.75rem; font-weight: 600; cursor: pointer; }
        .event-busy { background-image: repeating-linear-gradient(45deg, rgba(0,0,0,0.08), rgba(0,0,0,0.08) 8px, transparent 8px, transparent 16px) !important; opacity: 0.85; }
        .event-conflict { border: 2px solid #ef4444 !important; box-shadow: 0 0 10px rgba(239,68,68,0.5) !important; }
        .fc-list-day-cushion { background-color: rgba(148,163,184,0.12) !important; }
        .dark .fc-list-event:hover td { background-color: rgba(255,255,255,0.04) !important; }
      `}</style>

      {isLoading && (
        <div className="absolute top-3 right-3 z-20 flex items-center gap-2 px-3 py-1 rounded-full bg-primary-500/15 text-primary-600 dark:text-primary-300 text-xs font-semibold">
          <span className="w-3 h-3 border-2 border-primary-500 border-t-transparent rounded-full animate-spin" />
          Sincronizando...
        </div>
      )}

      <FullCalendar
        ref={calendarRef}
        plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin, listPlugin]}
        initialView="dayGridMonth"
        locale={esLocale}
        headerToolbar={{
          left: 'prev,next today',
          center: 'title',
          right: 'dayGridMonth,timeGridWeek,timeGridDay,listWeek',
        }}
        buttonText={{
          today: 'Hoy',
          month: 'Mes',
          week: 'Semana',
          day: 'Día',
          list: 'Agenda',
        }}
        navLinks
        slotDuration="00:30:00"
        slotLabelInterval="01:00"
        slotMinTime="06:00:00"
        events={calendarEvents}
        editable
        selectable
        dayMaxEvents
        weekends
        height="100%"
        allDayText="Todo el día"
        eventClick={handleEventClick}
        eventDrop={handleEventDrop}
        dateClick={handleDateClick}
        datesSet={handleDatesSet}
      />

      {/* Botón Flotante para crear evento (reubicado para no solaparse con ChatWidget) */}
      <button
        id="calendar-create-event"
        type="button"
        onClick={() => {
          setCreateInitialDate(new Date());
          setIsCreateOpen(true);
        }}
        aria-label="Crear nuevo evento"
        className="fixed bottom-36 lg:bottom-24 right-4 lg:right-6 z-30 w-12 h-12 sm:w-14 sm:h-14 bg-gradient-to-r from-primary-600 to-secondary-600 hover:from-primary-500 hover:to-secondary-500 text-white rounded-full shadow-lg flex items-center justify-center transition-transform hover:scale-110 active:scale-95 group"
      >
        <Plus className="w-6 h-6 group-hover:rotate-90 transition-transform duration-300" />
      </button>

      {/* Modal detalle de evento */}
      {isDetailOpen && selectedEvent && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="event-detail-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsDetailOpen(false);
          }}
        >
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-200 dark:border-slate-700">
            <div className="h-24 relative p-5 flex items-end" style={{ backgroundColor: selectedColor }}>
              <button
                type="button"
                onClick={() => setIsDetailOpen(false)}
                aria-label="Cerrar detalle"
                className="absolute top-3 right-3 p-2 bg-black/20 hover:bg-black/30 text-white rounded-full"
              >
                <X size={16} />
              </button>
              <div className="text-white">
                <span className="inline-block px-2 py-0.5 rounded bg-black/20 text-[10px] font-bold uppercase tracking-wider mb-1">
                  {selectedEvent.category}
                </span>
                <h3 id="event-detail-title" className="text-xl font-bold leading-tight">
                  {selectedEvent.title}
                </h3>
              </div>
            </div>

            <div className="p-5 space-y-4">
              <div className="flex items-start gap-3 text-slate-700 dark:text-slate-300">
                <Clock className="w-5 h-5 mt-0.5 text-slate-400" />
                <div>
                  <p className="font-medium capitalize">
                    {formatLocalDate(
                      selectedEvent.start_time,
                      {
                        weekday: 'long',
                        day: 'numeric',
                        month: 'long',
                      },
                      'Fecha inválida'
                    )}
                  </p>
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    {formatLocalTime(selectedEvent.start_time, {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}{' '}
                    -{' '}
                    {formatLocalTime(selectedEvent.end_time, {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </p>
                </div>
              </div>

              {selectedEvent.description && (
                <div className="flex items-start gap-3 text-slate-700 dark:text-slate-300">
                  <AlignLeft className="w-5 h-5 mt-0.5 text-slate-400" />
                  <p className="text-sm leading-relaxed">{selectedEvent.description}</p>
                </div>
              )}

              {selectedEvent.has_conflict && (
                <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-xl text-xs text-red-700 dark:text-red-300">
                  <strong className="uppercase tracking-wider block mb-0.5">
                    Conflicto de horario
                  </strong>
                  {selectedEvent.conflict_details}
                </div>
              )}

              {isEventOwner && (
                <div className="border-t border-slate-200 dark:border-slate-700 pt-3 space-y-3">
                  <button
                    type="button"
                    onClick={() => setIsShareOpen((prev) => !prev)}
                    className="w-full flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:text-primary-500 transition-colors"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Share2 className="w-3.5 h-3.5 text-primary-500" />
                      Compartir {shares.length > 0 ? `(${shares.length})` : ''}
                    </span>
                    <span className="text-[11px] font-medium normal-case text-slate-400">
                      {isShareOpen ? 'Ocultar' : 'Gestionar'}
                    </span>
                  </button>

                  {isShareOpen && (
                    <div className="space-y-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 p-3">
                      {isLoadingShares ? (
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Cargando accesos...
                        </p>
                      ) : shares.length > 0 ? (
                        <ul className="space-y-2 max-h-36 overflow-y-auto">
                          {shares.map((s) => (
                            <li
                              key={s.id}
                              className="flex items-center gap-2 text-xs bg-white dark:bg-slate-800/80 rounded-lg px-2.5 py-1.5 border border-slate-200/70 dark:border-slate-700"
                            >
                              <span
                                className="w-6 h-6 rounded-full flex items-center justify-center text-white text-[10px] font-bold shrink-0"
                                style={{ backgroundColor: s.shared_with_user?.color ?? '#06b6d4' }}
                              >
                                {(s.shared_with_user?.full_name ?? 'US')
                                  .substring(0, 2)
                                  .toUpperCase()}
                              </span>
                              <div className="min-w-0 flex-1">
                                <p className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                                  {s.shared_with_user?.full_name ?? s.shared_with_user_id}
                                </p>
                                {s.shared_with_user?.email && (
                                  <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                    {s.shared_with_user.email}
                                  </p>
                                )}
                              </div>
                              <span
                                className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                                  s.can_edit
                                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                                    : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                {s.can_edit ? 'Editar' : 'Lectura'}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleUnshare(s.id)}
                                aria-label="Revocar acceso"
                                className="p-1 text-slate-400 hover:text-red-500 transition-colors"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Aún no has compartido este evento con nadie.
                        </p>
                      )}

                      <form onSubmit={handleShareSubmit} className="space-y-2 pt-2 border-t border-slate-200/70 dark:border-slate-700">
                        {availableShareMembers.length > 0 && (
                          <select
                            value={shareMemberId}
                            onChange={(e) => {
                              setShareMemberId(e.target.value);
                              if (e.target.value) setShareEmail('');
                            }}
                            className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 text-slate-800 dark:text-slate-100"
                          >
                            <option value="">Elegir miembro de la familia...</option>
                            {availableShareMembers.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.full_name} ({m.email})
                              </option>
                            ))}
                          </select>
                        )}
                        <input
                          type="email"
                          value={shareEmail}
                          onChange={(e) => {
                            setShareEmail(e.target.value);
                            if (e.target.value) setShareMemberId('');
                          }}
                          placeholder="O ingresar correo electrónico..."
                          className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 text-slate-800 dark:text-slate-100"
                        />
                        <div className="flex items-center justify-between gap-2">
                          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={shareCanEdit}
                              onChange={(e) => setShareCanEdit(e.target.checked)}
                              className="rounded border-slate-300 text-primary-600 focus:ring-primary-500"
                            />
                            Permitir editar
                          </label>
                          <button
                            type="submit"
                            disabled={isSharing}
                            className="px-3 py-1.5 rounded-lg bg-primary-600 hover:bg-primary-500 text-white text-xs font-bold disabled:opacity-50"
                          >
                            {isSharing ? 'Compartiendo...' : 'Compartir'}
                          </button>
                        </div>
                      </form>
                    </div>
                  )}
                </div>
              )}

              <div className="pt-4 border-t border-slate-200 dark:border-slate-700 flex flex-wrap justify-between items-center gap-2">
                {canDeleteEvent(selectedEvent) ? (
                  <button
                    type="button"
                    onClick={handleDelete}
                    disabled={deleteEvent.isPending}
                    className="px-3 py-2 text-red-500 hover:bg-red-500/10 rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Eliminar
                  </button>
                ) : (
                  <span />
                )}

                <div className="flex items-center gap-2">
                  {canCompleteEvent(selectedEvent) && (
                    <button
                      type="button"
                      onClick={handleComplete}
                      disabled={completeEvent.isPending}
                      className="px-3 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Completar (+10 XP)
                    </button>
                  )}
                  {canEditEvent(selectedEvent) && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsDetailOpen(false);
                        setIsEditOpen(true);
                      }}
                      className="px-3 py-2 bg-primary-600 hover:bg-primary-500 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Editar
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <EventModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        initialDate={createInitialDate}
        existingEvents={rawEvents}
      />

      {selectedEvent && (
        <EventModal
          isOpen={isEditOpen}
          onClose={() => setIsEditOpen(false)}
          initialEvent={selectedEvent}
          existingEvents={rawEvents}
        />
      )}
    </div>
  );
};

export default CalendarView;
