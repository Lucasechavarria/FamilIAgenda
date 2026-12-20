import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  AlertTriangle,
  Plus,
  Trash2,
  Repeat,
  Sparkles,
  X,
  Edit3,
} from 'lucide-react';
import { motion } from 'framer-motion';
import toast from 'react-hot-toast';
import { aiService, extractApiError } from '../services/api';
import { useCompleteTask, useDeleteTask, useTasks } from '../hooks/useFamilyData';
import { useAuth } from '../context/AuthContext';
import { TaskModal } from './TaskModal';
import { UXFeedback } from '../lib/UXInteractions';
import { formatLocalDateTime } from '../lib/dateUtils';
import type { AIRoutineAnalysis, Task } from '../types';

interface TasksViewProps {
  focusedTask?: { id: string; status?: string; nonce: number } | null;
}

export const TasksView: React.FC<TasksViewProps> = ({ focusedTask }) => {
  const { refreshUser } = useAuth();
  const [filter, setFilter] = useState<'pending' | 'in_progress' | 'completed'>('pending');
  const { data: tasks = [], isLoading } = useTasks({ status: filter });
  const completeTask = useCompleteTask();
  const deleteTask = useDeleteTask();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<AIRoutineAnalysis | null>(null);
  const handledFocusNonceRef = useRef<number | null>(null);

  useEffect(() => {
    if (!focusedTask?.id) return;
    if (handledFocusNonceRef.current === focusedTask.nonce) return;

    const validStatuses: Array<'pending' | 'in_progress' | 'completed'> = [
      'pending',
      'in_progress',
      'completed',
    ];
    if (
      focusedTask.status &&
      validStatuses.includes(focusedTask.status as 'pending' | 'in_progress' | 'completed') &&
      filter !== focusedTask.status
    ) {
      setFilter(focusedTask.status as 'pending' | 'in_progress' | 'completed');
      return;
    }

    const found = tasks.find((t) => t.id === focusedTask.id);
    if (found) {
      handledFocusNonceRef.current = focusedTask.nonce;
      setEditingTask(found);
      setIsModalOpen(true);
    }
  }, [focusedTask, tasks, filter]);

  const handleCompleteTask = async (taskId: string) => {
    try {
      await completeTask.mutateAsync(taskId);
      await refreshUser();
      UXFeedback.playSound('success');
      UXFeedback.vibrate('success');
      toast.success('¡Tarea completada! +10 XP', { icon: '✨' });
    } catch (error) {
      toast.error(extractApiError(error, 'Error completando tarea'));
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    if (!window.confirm('¿Estás seguro de eliminar esta tarea?')) return;
    try {
      await deleteTask.mutateAsync(taskId);
      toast.success('Tarea eliminada');
    } catch (error) {
      toast.error(extractApiError(error, 'Error eliminando tarea'));
    }
  };

  const handleAnalyzeRoutine = async () => {
    setIsAnalyzing(true);
    setAnalysis(null);
    try {
      const data = await aiService.analyzeRoutine();
      setAnalysis(data);
    } catch (error) {
      toast.error(extractApiError(error, 'No se pudo analizar la rutina'));
    } finally {
      setIsAnalyzing(false);
    }
  };

  return (
    <div className="h-full glass-panel flex flex-col overflow-hidden relative">
      {/* Header */}
      <div className="p-4 border-b border-slate-200 dark:border-white/10 flex flex-wrap justify-between items-center gap-3">
        <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <CheckCircle2 className="w-5 h-5 text-primary-500" />
          Tareas y Rutinas
        </h2>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleAnalyzeRoutine}
            disabled={isAnalyzing}
            className="px-3 py-1.5 text-xs font-bold text-white bg-gradient-to-r from-accent-600 to-secondary-600 hover:from-accent-500 hover:to-secondary-500 rounded-xl shadow-sm inline-flex items-center gap-1.5 disabled:opacity-60 transition-all"
          >
            {isAnalyzing ? (
              <span className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              <Sparkles size={13} />
            )}
            Optimizar Rutina
          </button>

          <div className="flex items-center bg-slate-100 dark:bg-white/5 p-1 rounded-xl">
            {(
              [
                { id: 'pending', label: 'Pendientes' },
                { id: 'in_progress', label: 'En Proceso' },
                { id: 'completed', label: 'Completadas' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                  filter === tab.id
                    ? 'bg-white dark:bg-slate-700 text-primary-600 dark:text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Panel Análisis IA */}
      {analysis && (
        <div className="bg-gradient-to-br from-accent-500/10 to-secondary-500/10 border-b border-accent-500/20 p-4 space-y-3">
          <div className="flex justify-between items-start gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Sparkles className="text-accent-500 w-5 h-5" />
              <h3 className="font-bold text-slate-900 dark:text-white">Análisis de Rutina</h3>
              <span
                className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                  analysis.score > 80
                    ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                    : analysis.score > 50
                      ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                      : 'bg-red-500/20 text-red-700 dark:text-red-300'
                }`}
              >
                Salud: {Math.round(analysis.score)}/100
              </span>
            </div>
            <button
              type="button"
              onClick={() => setAnalysis(null)}
              aria-label="Cerrar análisis"
              className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
            >
              <X size={16} />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
            {analysis.alerts.length > 0 && (
              <div className="bg-white/70 dark:bg-slate-900/40 p-3 rounded-xl">
                <h4 className="font-bold text-red-600 dark:text-red-400 mb-1.5 flex items-center gap-1.5 text-xs uppercase tracking-wider">
                  <AlertTriangle size={14} /> Alertas
                </h4>
                <ul className="list-disc list-inside space-y-1 text-slate-700 dark:text-slate-300 text-xs">
                  {analysis.alerts.map((alert, idx) => (
                    <li key={idx}>{alert}</li>
                  ))}
                </ul>
              </div>
            )}
            {analysis.suggestions.length > 0 && (
              <div className="bg-white/70 dark:bg-slate-900/40 p-3 rounded-xl">
                <h4 className="font-bold text-accent-600 dark:text-accent-300 mb-1.5 flex items-center gap-1.5 text-xs uppercase tracking-wider">
                  <Sparkles size={14} /> Sugerencias
                </h4>
                <ul className="list-disc list-inside space-y-1 text-slate-700 dark:text-slate-300 text-xs">
                  {analysis.suggestions.map((sug, idx) => (
                    <li key={idx}>{sug}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Lista de Tareas */}
      <div className="flex-1 overflow-y-auto p-4 space-y-2.5 pb-20">
        {isLoading ? (
          <div className="flex justify-center py-12">
            <div className="animate-spin rounded-full h-8 w-8 border-2 border-primary-500 border-t-transparent" />
          </div>
        ) : tasks.length === 0 ? (
          <div className="text-center py-14 text-slate-400 dark:text-slate-500">
            <CheckCircle2 className="w-12 h-12 mx-auto mb-3 opacity-25" />
            <p className="text-sm font-medium">
              No hay tareas{' '}
              {filter === 'pending'
                ? 'pendientes'
                : filter === 'in_progress'
                  ? 'en proceso'
                  : 'completadas'}
            </p>
          </div>
        ) : (
          tasks.map((task, idx) => {
            const isOverdue =
              task.due_date &&
              new Date(task.due_date).getTime() < Date.now() &&
              task.status !== 'completed';
            return (
              <motion.div
                key={task.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(idx * 0.03, 0.25) }}
                className="group flex items-start gap-3 p-3.5 rounded-2xl bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-white/10 hover:border-primary-500/40 hover:shadow-md transition-all"
              >
                <button
                  type="button"
                  onClick={() => handleCompleteTask(task.id)}
                  disabled={task.status === 'completed'}
                  aria-label={`Marcar "${task.title}" como completada`}
                  className={`mt-0.5 flex-shrink-0 w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors ${
                    task.status === 'completed'
                      ? 'bg-emerald-500 border-emerald-500 text-white'
                      : 'border-slate-300 dark:border-slate-500 hover:border-primary-500 text-transparent hover:text-primary-500'
                  }`}
                >
                  <CheckCircle2 size={13} strokeWidth={3} />
                </button>

                <div className="flex-1 min-w-0">
                  <h3
                    className={`font-semibold text-sm text-slate-900 dark:text-slate-100 ${
                      task.status === 'completed' ? 'line-through text-slate-400' : ''
                    }`}
                  >
                    {task.title}
                  </h3>
                  {task.description && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                      {task.description}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-2.5 mt-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className={`flex items-center gap-1 ${isOverdue ? 'text-red-500 font-semibold' : ''}`}>
                      <Clock size={12} />
                      {task.due_date
                        ? formatLocalDateTime(
                            task.due_date,
                            {
                              weekday: 'short',
                              day: 'numeric',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit',
                            },
                            'Sin fecha'
                          )
                        : 'Sin fecha'}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/5 uppercase text-[10px] font-bold">
                      {task.priority}
                    </span>
                    {task.is_recurring && (
                      <span className="flex items-center gap-1 text-primary-600 dark:text-primary-300 bg-primary-500/10 px-1.5 py-0.5 rounded text-[10px] font-bold">
                        <Repeat size={11} />
                        Recurrente
                      </span>
                    )}
                    {task.assigned_to && (
                      <span className="inline-flex items-center gap-1 text-[11px]">
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: task.assigned_to.color || '#06b6d4' }}
                        />
                        {task.assigned_to.full_name}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingTask(task);
                      setIsModalOpen(true);
                    }}
                    aria-label="Editar tarea"
                    className="p-1.5 text-slate-400 hover:text-primary-500 hover:bg-primary-500/10 rounded-lg"
                  >
                    <Edit3 size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteTask(task.id)}
                    aria-label="Eliminar tarea"
                    className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-500/10 rounded-lg"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </motion.div>
            );
          })
        )}
      </div>

      {/* FAB nueva tarea */}
      <button
        type="button"
        onClick={() => {
          setEditingTask(null);
          setIsModalOpen(true);
        }}
        aria-label="Crear nueva tarea"
        className="fixed bottom-36 lg:bottom-24 right-4 lg:right-6 z-30 w-12 h-12 sm:w-14 sm:h-14 bg-gradient-to-r from-primary-600 to-secondary-600 text-white rounded-full shadow-lg flex items-center justify-center hover:scale-110 active:scale-95 transition-transform"
      >
        <Plus size={22} />
      </button>

      <TaskModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setEditingTask(null);
        }}
        initialTask={editingTask}
      />
    </div>
  );
};
