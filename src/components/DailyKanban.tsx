import React, { useState, useMemo } from 'react';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  useDroppable,
  useDraggable,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  CheckCircle2,
  MoreVertical,
  Plus,
  User as UserIcon,
  GripVertical,
  Trash2,
  Edit3,
  ArrowRight,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useDeleteTask, useTasks, useUpdateTask } from '../hooks/useFamilyData';
import { useAuth } from '../context/AuthContext';
import { toLocalDateString } from '../lib/dateUtils';
import { cn } from '../lib/cn';
import { UXFeedback } from '../lib/UXInteractions';
import { TaskModal } from './TaskModal';
import type { Task, TaskStatus } from '../types';

interface DailyKanbanProps {
  date: Date;
}

const COLUMNS: Array<{ id: TaskStatus; label: string; color: string; dot: string }> = [
  { id: 'pending', label: 'Pendiente', color: 'text-slate-600 dark:text-slate-300', dot: 'bg-slate-400' },
  { id: 'in_progress', label: 'En Proceso', color: 'text-amber-600 dark:text-amber-400', dot: 'bg-amber-400' },
  { id: 'completed', label: 'Hecho', color: 'text-emerald-600 dark:text-emerald-400', dot: 'bg-emerald-400' },
];

const PRIORITY_STYLES: Record<string, string> = {
  critical: 'bg-rose-500 animate-pulse',
  high: 'bg-red-500',
  normal: 'bg-primary-500',
  low: 'bg-slate-400',
};

const KanbanCard: React.FC<{
  task: Task;
  onMoveStatus: (taskId: string, status: TaskStatus) => void;
  onEdit: (task: Task) => void;
  onDelete: (taskId: string) => void;
  isOverlay?: boolean;
}> = ({ task, onMoveStatus, onEdit, onDelete, isOverlay = false }) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: task.id,
    disabled: isOverlay,
  });

  const style = transform
    ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` }
    : undefined;

  return (
    <div
      ref={isOverlay ? undefined : setNodeRef}
      style={style}
      className={cn(
        'relative group p-3.5 bg-white dark:bg-slate-800/90 border border-slate-200 dark:border-white/10 rounded-2xl shadow-sm hover:border-primary-500/40 transition-colors',
        isDragging && !isOverlay && 'opacity-35',
        isOverlay && 'shadow-2xl ring-2 ring-primary-500 rotate-2'
      )}
    >
      <div className="flex items-start gap-2">
        <button
          type="button"
          {...(isOverlay ? {} : listeners)}
          {...(isOverlay ? {} : attributes)}
          aria-label={`Arrastrar ${task.title}`}
          className="mt-0.5 text-slate-400 hover:text-primary-500 cursor-grab active:cursor-grabbing touch-none shrink-0"
        >
          <GripVertical className="w-4 h-4" />
        </button>

        <div className="flex-1 min-w-0">
          <h4
            className={cn(
              'text-sm font-semibold text-slate-800 dark:text-slate-100 leading-snug break-words',
              task.status === 'completed' && 'line-through text-slate-400 dark:text-slate-500'
            )}
          >
            {task.title}
          </h4>
          {task.description && (
            <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 mt-1">
              {task.description}
            </p>
          )}
        </div>

        {!isOverlay && (
          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="Opciones de tarea"
              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10"
            >
              <MoreVertical className="w-4 h-4" />
            </button>
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
                <div className="absolute right-0 top-7 z-20 w-44 bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 rounded-xl shadow-xl py-1.5 text-xs">
                  {COLUMNS.filter((c) => c.id !== task.status).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onMoveStatus(task.id, c.id);
                      }}
                      className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-white/5 text-slate-700 dark:text-slate-200"
                    >
                      <ArrowRight className="w-3.5 h-3.5 text-primary-500" />
                      Mover a {c.label}
                    </button>
                  ))}
                  <div className="my-1 border-t border-slate-200 dark:border-white/10" />
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onEdit(task);
                    }}
                    className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-white/5 text-slate-700 dark:text-slate-200"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onDelete(task.id);
                    }}
                    className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-red-500/10 text-red-500"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Eliminar
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      <div className="mt-3 flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <span
            className={cn(
              'w-2 h-2 rounded-full',
              PRIORITY_STYLES[task.priority] ?? 'bg-slate-400'
            )}
          />
          <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wide">
            {task.priority}
          </span>
        </div>

        {task.assigned_to ? (
          <div
            className="w-6 h-6 rounded-full flex items-center justify-center text-white text-[10px] font-bold shadow overflow-hidden"
            style={{ backgroundColor: task.assigned_to.color || '#06b6d4' }}
            title={task.assigned_to.full_name}
          >
            {task.assigned_to.avatar_url ? (
              <img
                src={task.assigned_to.avatar_url}
                alt={task.assigned_to.full_name}
                className="w-full h-full object-cover"
              />
            ) : (
              task.assigned_to.full_name.slice(0, 1).toUpperCase()
            )}
          </div>
        ) : (
          <div className="w-6 h-6 rounded-full border border-dashed border-slate-300 dark:border-white/20 flex items-center justify-center">
            <UserIcon className="w-3 h-3 text-slate-400" />
          </div>
        )}
      </div>
    </div>
  );
};

const KanbanColumn: React.FC<{
  id: TaskStatus;
  label: string;
  color: string;
  dot: string;
  tasks: Task[];
  onMoveStatus: (taskId: string, status: TaskStatus) => void;
  onEdit: (task: Task) => void;
  onDelete: (taskId: string) => void;
}> = ({ id, label, color, dot, tasks, onMoveStatus, onEdit, onDelete }) => {
  const { setNodeRef, isOver } = useDroppable({ id });

  return (
    <div
      ref={setNodeRef}
      className={cn(
        'flex-1 min-w-[230px] flex flex-col gap-2.5 p-2.5 rounded-2xl transition-colors border',
        isOver
          ? 'bg-primary-500/10 border-primary-500/50 border-dashed'
          : 'bg-slate-100/70 dark:bg-white/[0.03] border-slate-200/70 dark:border-white/5'
      )}
    >
      <div className="flex items-center justify-between px-1.5 py-0.5">
        <span className={cn('text-xs font-bold uppercase tracking-wider flex items-center gap-2', color)}>
          <span className={cn('w-2 h-2 rounded-full', dot)} />
          {label}
        </span>
        <span className="bg-white dark:bg-white/10 px-2 py-0.5 rounded-full text-[10px] font-bold text-slate-600 dark:text-slate-300">
          {tasks.length}
        </span>
      </div>

      <div className="flex-1 flex flex-col gap-2.5 min-h-[100px]">
        {tasks.map((task) => (
          <KanbanCard
            key={task.id}
            task={task}
            onMoveStatus={onMoveStatus}
            onEdit={onEdit}
            onDelete={onDelete}
          />
        ))}
        {tasks.length === 0 && (
          <div className="flex-1 flex flex-col items-center justify-center p-5 border border-dashed border-slate-300/70 dark:border-white/10 rounded-xl text-center">
            <CheckCircle2 className="w-5 h-5 text-slate-300 dark:text-slate-600 mb-1.5" />
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Lista limpia
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

export const DailyKanban: React.FC<DailyKanbanProps> = ({ date }) => {
  const { refreshUser } = useAuth();
  const dateStr = useMemo(() => toLocalDateString(date), [date]);
  const { data: tasks = [], isLoading } = useTasks({ date: dateStr });
  const updateTask = useUpdateTask();
  const deleteTask = useDeleteTask();

  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
    useSensor(KeyboardSensor)
  );

  const activeTask = useMemo(
    () => tasks.find((t) => t.id === activeTaskId) ?? null,
    [tasks, activeTaskId]
  );

  const handleMoveStatus = async (taskId: string, newStatus: TaskStatus) => {
    const task = tasks.find((t) => t.id === taskId);
    if (!task || task.status === newStatus) return;

    try {
      UXFeedback.vibrate('light');
      await updateTask.mutateAsync({ id: taskId, data: { status: newStatus } });
      if (newStatus === 'completed') {
        await refreshUser();
        UXFeedback.playSound('success');
        toast.success('¡Tarea completada! +10 XP', { icon: '✨' });
      }
    } catch {
      toast.error('No se pudo mover la tarea');
    }
  };

  const handleDelete = async (taskId: string) => {
    if (!window.confirm('¿Eliminar esta tarea?')) return;
    try {
      await deleteTask.mutateAsync(taskId);
      toast.success('Tarea eliminada');
    } catch {
      toast.error('No se pudo eliminar la tarea');
    }
  };

  const handleDragStart = (event: DragStartEvent) => {
    setActiveTaskId(String(event.active.id));
    UXFeedback.vibrate('light');
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveTaskId(null);
    if (!over) return;
    const targetStatus = String(over.id) as TaskStatus;
    if (COLUMNS.some((c) => c.id === targetStatus)) {
      void handleMoveStatus(String(active.id), targetStatus);
    }
  };

  return (
    <div className="flex flex-col h-full glass-panel overflow-hidden">
      <div className="p-4 flex items-center justify-between border-b border-slate-200/80 dark:border-white/10">
        <div>
          <h3 className="text-base font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-primary-500" />
            Lista del Día
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Arrastra para actualizar progreso
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setEditingTask(null);
            setIsModalOpen(true);
          }}
          className="p-2 bg-primary-500/15 hover:bg-primary-500/25 text-primary-600 dark:text-primary-400 rounded-xl transition-colors"
          title="Nueva Tarea"
          aria-label="Nueva Tarea"
        >
          <Plus className="w-5 h-5" />
        </button>
      </div>

      {isLoading && tasks.length === 0 ? (
        <div className="flex-1 flex items-center justify-center p-8">
          <div className="w-7 h-7 border-4 border-primary-500/30 border-t-primary-500 rounded-full animate-spin" />
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
        >
          <div className="flex-1 overflow-x-auto overflow-y-auto p-3 flex gap-3">
            {COLUMNS.map((col) => (
              <KanbanColumn
                key={col.id}
                id={col.id}
                label={col.label}
                color={col.color}
                dot={col.dot}
                tasks={tasks.filter((t) => t.status === col.id)}
                onMoveStatus={handleMoveStatus}
                onEdit={(task) => {
                  setEditingTask(task);
                  setIsModalOpen(true);
                }}
                onDelete={handleDelete}
              />
            ))}
          </div>

          <DragOverlay>
            {activeTask ? (
              <KanbanCard
                task={activeTask}
                onMoveStatus={handleMoveStatus}
                onEdit={() => {}}
                onDelete={() => {}}
                isOverlay
              />
            ) : null}
          </DragOverlay>
        </DndContext>
      )}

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
