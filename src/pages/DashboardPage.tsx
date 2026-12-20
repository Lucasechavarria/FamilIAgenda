import React, { useState, useEffect, useMemo, Suspense, lazy } from 'react';
import {
  Calendar as CalendarIcon,
  CheckSquare,
  BarChart3,
  Menu,
  X,
  PlusCircle,
  Moon,
  Sun,
  LogOut,
  Settings,
  Search,
  Sparkles,
  User as UserIcon,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { motion, AnimatePresence } from 'framer-motion';
import { DailyKanban } from '../components/DailyKanban';
import { AIInput } from '../components/AIInput';
import { NotificationManager } from '../components/NotificationManager';
import { ChatWidget } from '../components/ChatWidget';
import { GlobalSearch } from '../components/GlobalSearch';
import { AICompanionPanel } from '../components/AICompanionPanel';

const CalendarView = lazy(() => import('../components/CalendarView'));
const TasksView = lazy(() =>
  import('../components/TasksView').then((m) => ({ default: m.TasksView }))
);
const MetricsDashboard = lazy(() =>
  import('../components/MetricsDashboard').then((m) => ({ default: m.MetricsDashboard }))
);

const ViewFallback: React.FC = () => (
  <div className="flex-1 flex items-center justify-center min-h-[300px]">
    <div
      role="status"
      aria-label="Cargando vista..."
      className="w-8 h-8 border-2 border-primary-500/30 border-t-primary-500 rounded-full animate-spin"
    />
  </div>
);
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { aiService, calendarService, extractApiError, profileService } from '../services/api';
import {
  useCreateEvent,
  useDeleteEvent,
  useRealtimeSync,
  useUpdateEvent,
} from '../hooks/useFamilyData';
import { UXFeedback } from '../lib/UXInteractions';
import type { AIOptimizationResponse, AISuggestion, CalendarEvent } from '../types';

type ViewMode = 'calendar' | 'tasks' | 'metrics';

const QUICK_PROMPTS = [
  { text: 'Ir al súper mañana a las 18:00', accent: 'bg-emerald-500' },
  { text: 'Dentista el martes a las 10:00', accent: 'bg-red-500' },
  { text: 'Reunión escolar el viernes a las 09:00', accent: 'bg-indigo-500' },
];

export const DashboardPage: React.FC = () => {
  const { user, logout } = useAuth();
  const { colorMode, setColorMode } = useTheme();
  const navigate = useNavigate();

  const updateEvent = useUpdateEvent();
  const deleteEvent = useDeleteEvent();
  const createEvent = useCreateEvent();

  // Sincronización Realtime de eventos y tareas
  useRealtimeSync(user?.family_id);

  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>('calendar');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [chatExternalOpen, setChatExternalOpen] = useState(false);
  const [aiOptimization, setAiOptimization] = useState<AIOptimizationResponse | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [externalPrompt, setExternalPrompt] = useState<{ text: string; nonce: number } | null>(null);
  const [isMobileKanbanOpen, setIsMobileKanbanOpen] = useState(false);
  const [focusedEvent, setFocusedEvent] = useState<{ id: string; date?: string; nonce: number } | null>(null);
  const [focusedTask, setFocusedTask] = useState<{ id: string; status?: string; nonce: number } | null>(null);

  const handleToggleColorMode = () => {
    const nextMode = colorMode === 'dark' ? 'light' : 'dark';
    setColorMode(nextMode);
    if (user) {
      void profileService.updateMe({ color_mode: nextMode }).catch(() => {
        // Silencioso: se mantiene el cambio local en localStorage
      });
    }
  };

  // Fecha estable memoizada para DailyKanban (evita refetch en cada re-render)
  const today = useMemo(() => new Date(), []);

  // Atajo Ctrl+K / Cmd+K para búsqueda global
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        UXFeedback.playSound('click');
        setIsSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const handleAnalyzeWeek = async () => {
    setIsAnalyzing(true);
    try {
      const result = await aiService.optimizeSchedule(
        'Analiza mi semana y sugiere hasta 3 mejoras de productividad.'
      );
      if (result.sugerencias.length > 0) {
        setAiOptimization(result);
        toast.success('Aura encontró sugerencias para tu semana');
      } else {
        toast(result.analisis || 'Tu semana ya se ve bien organizada.');
      }
    } catch (error) {
      toast.error(extractApiError(error, 'No se pudo analizar la semana'));
    } finally {
      setIsAnalyzing(false);
    }
  };

  // FIX stale closure: pasa el snapshot del evento directamente al botón Deshacer
  const undoAction = async (type: 'mover' | 'eliminar', snapshot: CalendarEvent) => {
    try {
      if (type === 'mover') {
        await updateEvent.mutateAsync({
          id: snapshot.id,
          data: {
            start_time: snapshot.start_time,
            end_time: snapshot.end_time,
          },
        });
        toast('Cambio revertido', { icon: '↩️' });
      } else {
        await createEvent.mutateAsync({
          title: snapshot.title,
          description: snapshot.description ?? null,
          start_time: snapshot.start_time,
          end_time: snapshot.end_time,
          category: snapshot.category,
          priority: snapshot.priority,
          visibility: snapshot.visibility,
          visibility_type: snapshot.visibility_type,
          is_recurring: snapshot.is_recurring,
          recurrence_pattern: snapshot.recurrence_pattern ?? null,
          assigned_to_id: snapshot.assigned_to_id ?? null,
        });
        toast('Evento restaurado', { icon: '↩️' });
      }
      UXFeedback.playSound('undo');
    } catch {
      toast.error('No se pudo deshacer la acción');
    }
  };

  const handleApplySuggestion = async (suggestion: AISuggestion) => {
    try {
      const original = await calendarService.getEvent(suggestion.event_id);

      if (suggestion.accion === 'mover' && suggestion.nuevo_horario) {
        const newStart = new Date(suggestion.nuevo_horario);
        if (Number.isNaN(newStart.getTime())) {
          toast.error('La sugerencia no incluye un horario válido.');
          return;
        }
        // Conserva la duración original al mover el evento
        const durationMs = Math.max(
          15 * 60_000,
          new Date(original.end_time).getTime() - new Date(original.start_time).getTime()
        );
        const newEnd = new Date(newStart.getTime() + durationMs);

        await updateEvent.mutateAsync({
          id: suggestion.event_id,
          data: {
            start_time: newStart.toISOString(),
            end_time: newEnd.toISOString(),
          },
        });

        toast.success(
          (t) => (
            <div className="flex items-center gap-3">
              <span>Evento movido</span>
              <button
                type="button"
                onClick={() => {
                  void undoAction('mover', original);
                  toast.dismiss(t.id);
                }}
                className="px-2 py-0.5 bg-slate-100 text-[10px] font-bold uppercase text-primary-700 rounded"
              >
                Deshacer
              </button>
            </div>
          ),
          { duration: 6000 }
        );
      } else if (suggestion.accion === 'eliminar') {
        await deleteEvent.mutateAsync(suggestion.event_id);
        toast.success(
          (t) => (
            <div className="flex items-center gap-3">
              <span>Evento eliminado</span>
              <button
                type="button"
                onClick={() => {
                  void undoAction('eliminar', original);
                  toast.dismiss(t.id);
                }}
                className="px-2 py-0.5 bg-slate-100 text-[10px] font-bold uppercase text-primary-700 rounded"
              >
                Deshacer
              </button>
            </div>
          ),
          { duration: 6000 }
        );
      } else if (suggestion.accion === 'combinar') {
        const patch: { title?: string; start_time?: string; end_time?: string } = {};
        if (suggestion.nuevo_titulo?.trim()) {
          patch.title = suggestion.nuevo_titulo.trim();
        }
        if (suggestion.nuevo_horario) {
          const newStart = new Date(suggestion.nuevo_horario);
          if (!Number.isNaN(newStart.getTime())) {
            const durationMs = Math.max(
              15 * 60_000,
              new Date(original.end_time).getTime() - new Date(original.start_time).getTime()
            );
            patch.start_time = newStart.toISOString();
            patch.end_time = new Date(newStart.getTime() + durationMs).toISOString();
          }
        }

        if (Object.keys(patch).length === 0) {
          toast(suggestion.razon || 'Revisa este evento manualmente para combinarlo.');
          handleDismissSuggestion(suggestion.event_id);
          return;
        }

        await updateEvent.mutateAsync({
          id: suggestion.event_id,
          data: patch,
        });

        toast.success(
          (t) => (
            <div className="flex items-center gap-3">
              <span>Evento actualizado</span>
              <button
                type="button"
                onClick={() => {
                  void updateEvent.mutateAsync({
                    id: original.id,
                    data: {
                      title: original.title,
                      start_time: original.start_time,
                      end_time: original.end_time,
                    },
                  });
                  toast.dismiss(t.id);
                }}
                className="px-2 py-0.5 bg-slate-100 text-[10px] font-bold uppercase text-primary-700 rounded"
              >
                Deshacer
              </button>
            </div>
          ),
          { duration: 6000 }
        );
      } else {
        toast('Esta sugerencia requiere revisión manual.');
        handleDismissSuggestion(suggestion.event_id);
        return;
      }

      UXFeedback.playSound('success');
      UXFeedback.vibrate('success');
      handleDismissSuggestion(suggestion.event_id);
    } catch (error) {
      toast.error(extractApiError(error, 'Error al aplicar la sugerencia'));
    }
  };

  const handleDismissSuggestion = (eventId: string) => {
    setAiOptimization((prev) => {
      if (!prev) return null;
      const filtered = prev.sugerencias.filter((s) => s.event_id !== eventId);
      return filtered.length === 0 ? null : { ...prev, sugerencias: filtered };
    });
  };

  const handleQuickPrompt = (promptText: string) => {
    setExternalPrompt({ text: promptText, nonce: Date.now() });
    setIsSidebarOpen(true);
  };

  const xpPercent = (user?.points ?? 0) % 100;

  const navItems: Array<{ id: ViewMode; label: string; Icon: React.ElementType }> = [
    { id: 'calendar', label: 'Calendario', Icon: CalendarIcon },
    { id: 'tasks', label: 'Tareas', Icon: CheckSquare },
    { id: 'metrics', label: 'Métricas', Icon: BarChart3 },
  ];

  return (
    <div className="flex h-screen bg-background overflow-hidden font-sans text-slate-800 dark:text-slate-200 transition-colors duration-300">
      {/* Overlay móvil para sidebar Aura */}
      {isSidebarOpen && (
        <div
          className="fixed inset-0 bg-slate-900/60 z-40 lg:hidden backdrop-blur-sm"
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      {/* Sidebar Izquierdo (Asistente Aura + Perfil) */}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-50 lg:z-20 w-80 lg:w-96 bg-white/95 dark:bg-slate-900/95 lg:bg-white/80 lg:dark:bg-slate-900/60 backdrop-blur-xl border-r border-slate-200 dark:border-white/10 flex flex-col shadow-2xl lg:shadow-none transform transition-transform duration-300 ${
          isSidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        {/* Header Sidebar */}
        <div className="p-5 bg-gradient-to-br from-primary-600 to-secondary-600 text-white relative overflow-hidden">
          <div className="flex justify-between items-center lg:hidden mb-3">
            <span className="text-[11px] font-bold uppercase tracking-widest text-white/80">
              Asistente Aura
            </span>
            <button
              type="button"
              onClick={() => setIsSidebarOpen(false)}
              aria-label="Cerrar panel"
              className="p-1 rounded-full hover:bg-white/20"
            >
              <X size={20} />
            </button>
          </div>

          <div className="flex justify-between items-center">
            <div className="flex items-center gap-3">
              <img
                src="/pwa-512x512.png"
                alt="FamilIAgenda"
                className="w-10 h-10 rounded-xl shadow-lg"
              />
              <div>
                <h1 className="text-lg font-display font-bold leading-none">
                  Famil<span className="text-white/80">IA</span>genda
                </h1>
                <span className="text-[10px] uppercase tracking-widest text-white/75 font-semibold">
                  {user?.family_name || 'Sin familia aún'}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleToggleColorMode}
              className="p-2 rounded-xl bg-white/15 hover:bg-white/25 transition-colors"
              title={colorMode === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              aria-label="Alternar modo claro/oscuro"
            >
              {colorMode === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </button>
          </div>
        </div>

        {/* Contenido Sidebar: Aura + Sugerencias Rápidas */}
        <div className="p-4 flex-1 overflow-y-auto space-y-5">
          <AIInput externalPrompt={externalPrompt} />

          <button
            type="button"
            onClick={handleAnalyzeWeek}
            disabled={isAnalyzing}
            className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-accent-600/15 to-primary-500/15 hover:from-accent-600/25 hover:to-primary-500/25 border border-primary-500/25 text-primary-700 dark:text-primary-300 text-xs font-bold flex items-center justify-center gap-2 transition-all disabled:opacity-60"
          >
            {isAnalyzing ? (
              <span className="w-3.5 h-3.5 border-2 border-primary-500 border-t-transparent rounded-full animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            Analizar mi semana con Aura
          </button>

          <div>
            <h3 className="text-[11px] font-extrabold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-2.5 px-1">
              Sugerencias Rápidas
            </h3>
            <div className="space-y-2">
              {QUICK_PROMPTS.map((sug) => (
                <button
                  key={sug.text}
                  type="button"
                  onClick={() => handleQuickPrompt(sug.text)}
                  className="w-full text-left group relative overflow-hidden bg-slate-50 dark:bg-white/5 hover:bg-white dark:hover:bg-white/10 p-3 rounded-xl border border-slate-200 dark:border-white/10 hover:border-primary-500/40 transition-all flex items-center justify-between gap-2"
                >
                  <span className={`absolute left-0 top-0 bottom-0 w-1 ${sug.accent}`} />
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-200 pl-2">
                    "{sug.text}"
                  </span>
                  <PlusCircle className="w-4 h-4 text-slate-400 group-hover:text-primary-500 shrink-0 transition-colors" />
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Footer Sidebar: Perfil, XP y Acciones */}
        <div className="p-3.5 border-t border-slate-200 dark:border-white/10 bg-white/90 dark:bg-slate-900/90 space-y-2.5">
          <button
            type="button"
            onClick={() => navigate('/user-settings')}
            className="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-white/5 transition-colors text-left"
          >
            <div
              className="w-10 h-10 rounded-full flex items-center justify-center text-white font-bold text-sm shadow shrink-0"
              style={{ backgroundColor: user?.color || '#06b6d4' }}
            >
              {(user?.full_name || 'US').substring(0, 2).toUpperCase()}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-1">
                <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                  {user?.full_name || 'Usuario'}
                </p>
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-primary-500/15 text-primary-600 dark:text-primary-300 shrink-0">
                  Nv.{user?.level ?? 1}
                </span>
              </div>
              <div className="w-full h-1.5 bg-slate-200 dark:bg-white/10 rounded-full mt-1 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-primary-500 to-secondary-500 transition-all duration-700"
                  style={{ width: `${xpPercent}%` }}
                />
              </div>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                {user?.points ?? 0} XP · Ver perfil y temas
              </p>
            </div>
          </button>

          <div className="flex items-center justify-between pt-1 border-t border-slate-200/60 dark:border-white/5">
            <div className="flex items-center gap-1">
              <NotificationManager />
              <button
                type="button"
                onClick={() => navigate('/settings')}
                className="p-2 rounded-lg text-slate-500 hover:text-primary-500 hover:bg-primary-500/10 transition-colors"
                title="Configuración de familia"
                aria-label="Configuración de familia"
              >
                <Settings size={17} />
              </button>
              <button
                type="button"
                onClick={() => navigate('/user-settings')}
                className="p-2 rounded-lg text-slate-500 hover:text-primary-500 hover:bg-primary-500/10 transition-colors"
                title="Perfil y temas"
                aria-label="Perfil y temas"
              >
                <UserIcon size={17} />
              </button>
            </div>
            <button
              type="button"
              onClick={() => void logout()}
              className="p-2 rounded-lg text-slate-500 hover:text-red-500 hover:bg-red-500/10 transition-colors"
              title="Cerrar sesión"
              aria-label="Cerrar sesión"
            >
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </aside>

      {/* Columna Principal */}
      <main className="flex-1 flex flex-col min-w-0 relative overflow-hidden">
        {/* Header móvil */}
        <header className="lg:hidden bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-white/10 px-3 py-2.5 flex items-center justify-between z-20">
          <button
            type="button"
            onClick={() => setIsSidebarOpen(true)}
            aria-label="Abrir Aura"
            className="p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10"
          >
            <Menu className="w-5 h-5" />
          </button>
          <span className="font-display font-bold text-slate-900 dark:text-white">
            {viewMode === 'calendar' ? 'Calendario' : viewMode === 'tasks' ? 'Tareas' : 'Métricas'}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setIsSearchOpen(true)}
              aria-label="Buscar"
              className="p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10"
            >
              <Search className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={handleToggleColorMode}
              aria-label="Cambiar tema"
              className="p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10"
            >
              {colorMode === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>
          </div>
        </header>

        {/* Header desktop */}
        <header className="hidden lg:flex items-center justify-between px-6 py-3.5 bg-white/70 dark:bg-slate-900/50 backdrop-blur-md border-b border-slate-200 dark:border-white/10 z-10">
          <h2 className="text-xl font-display font-bold text-slate-900 dark:text-white">
            {viewMode === 'calendar'
              ? 'Calendario Familiar'
              : viewMode === 'tasks'
                ? 'Tareas y Rutinas'
                : 'Métricas y Estadísticas'}
          </h2>

          <div className="flex items-center gap-3">
            <button
              id="global-search-btn"
              type="button"
              onClick={() => setIsSearchOpen(true)}
              className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-white/5 text-slate-500 dark:text-slate-400 text-sm hover:bg-slate-200 dark:hover:bg-white/10 transition-colors border border-slate-200 dark:border-white/10"
            >
              <Search className="w-4 h-4" />
              <span>Buscar...</span>
              <kbd className="ml-1 px-1.5 py-0.5 rounded text-[10px] font-mono bg-white/60 dark:bg-white/10 border border-slate-300 dark:border-white/10">
                Ctrl K
              </kbd>
            </button>

            <nav className="flex items-center bg-slate-100 dark:bg-white/5 rounded-xl p-1 border border-slate-200 dark:border-white/10">
              {navItems.map(({ id, label }) => {
                const active = viewMode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      UXFeedback.playSound('click');
                      setViewMode(id);
                    }}
                    className={`relative px-3.5 py-1.5 text-sm font-semibold rounded-lg transition-colors ${
                      active
                        ? 'text-primary-700 dark:text-white'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="activeViewPill"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute inset-0 bg-white dark:bg-slate-700 rounded-lg shadow-sm"
                      />
                    )}
                    <span className="relative z-10">{label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </header>

        {/* Banner si aún no tiene familia */}
        {!user?.family_id && (
          <div className="mx-3 mt-3 lg:mx-6 lg:mt-4 p-3.5 rounded-2xl bg-amber-500/15 border border-amber-500/35 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-800 dark:text-amber-200">
            <span>
              Crea una familia o únete con un código de invitación para compartir calendario, tareas y chat.
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => navigate('/create-family')}
                className="px-3 py-1.5 bg-primary-600 text-white rounded-lg font-bold"
              >
                Crear Familia
              </button>
              <button
                type="button"
                onClick={() => navigate('/join-family')}
                className="px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-white/20 rounded-lg font-bold"
              >
                Unirse
              </button>
            </div>
          </div>
        )}

        {/* Área de Vistas con scroll correcto */}
        <div
          className={`flex-1 p-3 md:p-5 lg:p-6 pb-20 lg:pb-6 ${
            viewMode === 'metrics' ? 'overflow-y-auto' : 'overflow-hidden flex flex-col'
          }`}
        >
          {aiOptimization && (
            <AICompanionPanel
              data={aiOptimization}
              onApply={handleApplySuggestion}
              onDismiss={() => setAiOptimization(null)}
              onDismissSuggestion={handleDismissSuggestion}
            />
          )}

          <AnimatePresence mode="wait">
            <motion.div
              key={viewMode}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
              className={viewMode === 'metrics' ? '' : 'flex-1 flex flex-col min-h-0'}
            >
              <Suspense fallback={<ViewFallback />}>
                {viewMode === 'calendar' ? (
                  <div
                    className={`flex-1 flex gap-4 min-h-0 ${
                      user?.kanban_layout === 'top' ? 'flex-col' : 'flex-col xl:flex-row'
                    }`}
                  >
                    {user?.kanban_layout === 'top' && (
                      <div className="w-full max-h-[260px] shrink-0 overflow-hidden">
                        <DailyKanban date={today} />
                      </div>
                    )}
                    {user?.kanban_layout !== 'top' && (
                      <div className="xl:hidden shrink-0">
                        <button
                          type="button"
                          onClick={() => setIsMobileKanbanOpen((prev) => !prev)}
                          className="w-full flex items-center justify-between px-3.5 py-2 rounded-xl bg-white/80 dark:bg-slate-800/80 border border-slate-200 dark:border-white/10 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-primary-500/40 transition-colors"
                        >
                          <span className="inline-flex items-center gap-2">
                            <CheckSquare className="w-4 h-4 text-primary-500" />
                            Lista del Día
                          </span>
                          <span className="text-[11px] font-medium text-primary-600 dark:text-primary-400">
                            {isMobileKanbanOpen ? 'Ocultar' : 'Mostrar'}
                          </span>
                        </button>
                        {isMobileKanbanOpen && (
                          <div className="mt-2 max-h-[300px] overflow-hidden rounded-2xl">
                            <DailyKanban date={today} />
                          </div>
                        )}
                      </div>
                    )}
                    <div className="flex-[3] min-w-0 min-h-[380px]">
                      <CalendarView focusedEvent={focusedEvent} />
                    </div>
                    {user?.kanban_layout !== 'top' && (
                      <div className="flex-1 min-w-[300px] hidden xl:flex flex-col min-h-0">
                        <DailyKanban date={today} />
                      </div>
                    )}
                  </div>
                ) : viewMode === 'tasks' ? (
                  <TasksView focusedTask={focusedTask} />
                ) : (
                  <MetricsDashboard aiOptimization={aiOptimization} />
                )}
              </Suspense>
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Barra de navegación inferior móvil */}
        <nav
          aria-label="Navegación móvil"
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border-t border-slate-200 dark:border-white/10 px-2 py-1.5 flex justify-around items-center"
        >
          {navItems.map(({ id, label, Icon }) => {
            const active = viewMode === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setViewMode(id)}
                className={`flex flex-col items-center gap-0.5 px-3 py-1 rounded-xl text-[11px] font-semibold transition-colors ${
                  active ? 'text-primary-600 dark:text-primary-400' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5" />
                {label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => navigate('/user-settings')}
            className="flex flex-col items-center gap-0.5 px-3 py-1 rounded-xl text-[11px] font-semibold text-slate-500 dark:text-slate-400"
          >
            <UserIcon className="w-5 h-5" />
            Perfil
          </button>
        </nav>
      </main>

      {/* Chat Familiar Realtime */}
      <ChatWidget
        externalOpen={chatExternalOpen}
        onExternalOpenHandled={() => setChatExternalOpen(false)}
      />

      {/* Búsqueda Global */}
      <GlobalSearch
        isOpen={isSearchOpen}
        onClose={() => setIsSearchOpen(false)}
        onNavigate={(view) => setViewMode(view)}
        onOpenChat={() => setChatExternalOpen(true)}
        onSelectItem={(item) => {
          if (item.type === 'event') {
            setViewMode('calendar');
            setFocusedEvent({ id: item.id, date: item.date ?? undefined, nonce: Date.now() });
          } else if (item.type === 'task') {
            setViewMode('tasks');
            setFocusedTask({ id: item.id, status: item.status ?? undefined, nonce: Date.now() });
          }
        }}
      />
    </div>
  );
};
