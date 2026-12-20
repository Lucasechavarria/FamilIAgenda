import React, { useEffect } from 'react';
import { X, Calendar, Clock, Bell, Repeat, User as UserIcon, Flag } from 'lucide-react';
import { useForm } from 'react-hook-form';
import toast from 'react-hot-toast';
import { useCreateTask, useFamilyMembers, useUpdateTask } from '../hooks/useFamilyData';
import { extractApiError } from '../services/api';
import { toLocalDateString, toLocalTimeInput } from '../lib/dateUtils';
import { cn } from '../lib/cn';
import type { Priority, Task } from '../types';

interface TaskFormValues {
  title: string;
  description: string;
  due_date: string;
  due_time: string;
  priority: Priority;
  assigned_to_id: string;
  is_recurring: boolean;
  recurrence_pattern: 'FREQ=DAILY' | 'FREQ=WEEKLY' | 'FREQ=MONTHLY';
  notify_pre_30: boolean;
  notify_pre_15: boolean;
  notify_post: boolean;
}

interface TaskModalProps {
  isOpen: boolean;
  onClose: () => void;
  onTaskCreated?: () => void;
  initialTask?: Task | null;
}

export const TaskModal: React.FC<TaskModalProps> = ({
  isOpen,
  onClose,
  onTaskCreated,
  initialTask,
}) => {
  const { data: members = [] } = useFamilyMembers(isOpen);
  const createTask = useCreateTask();
  const updateTask = useUpdateTask();

  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors },
  } = useForm<TaskFormValues>({
    defaultValues: {
      title: '',
      description: '',
      due_date: toLocalDateString(new Date()),
      due_time: '18:00',
      priority: 'normal',
      assigned_to_id: '',
      is_recurring: false,
      recurrence_pattern: 'FREQ=WEEKLY',
      notify_pre_30: false,
      notify_pre_15: true,
      notify_post: false,
    },
  });

  const isRecurring = watch('is_recurring');
  const dueDate = watch('due_date');

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    if (initialTask) {
      const pre = initialTask.notification_config?.pre ?? [];
      reset({
        title: initialTask.title,
        description: initialTask.description ?? '',
        due_date: initialTask.due_date ? toLocalDateString(initialTask.due_date) : '',
        due_time: initialTask.due_date ? toLocalTimeInput(initialTask.due_date) : '18:00',
        priority: initialTask.priority,
        assigned_to_id: initialTask.assigned_to_id ?? '',
        is_recurring: initialTask.is_recurring,
        recurrence_pattern:
          initialTask.recurrence_pattern?.includes('DAILY')
            ? 'FREQ=DAILY'
            : initialTask.recurrence_pattern?.includes('MONTHLY')
              ? 'FREQ=MONTHLY'
              : 'FREQ=WEEKLY',
        notify_pre_30: pre.includes(30),
        notify_pre_15: pre.includes(15),
        notify_post: Boolean(initialTask.notification_config?.post),
      });
    } else {
      reset({
        title: '',
        description: '',
        due_date: toLocalDateString(new Date()),
        due_time: '18:00',
        priority: 'normal',
        assigned_to_id: '',
        is_recurring: false,
        recurrence_pattern: 'FREQ=WEEKLY',
        notify_pre_30: false,
        notify_pre_15: true,
        notify_post: false,
      });
    }
  }, [isOpen, initialTask, reset]);

  if (!isOpen) return null;

  const isSubmitting = createTask.isPending || updateTask.isPending;

  const onSubmit = async (data: TaskFormValues) => {
    if (data.is_recurring && !data.due_date) {
      toast.error('Selecciona una fecha para repetir la tarea.');
      return;
    }

    try {
      const pre: number[] = [];
      if (data.notify_pre_30) pre.push(30);
      if (data.notify_pre_15) pre.push(15);

      const dueDateIso = data.due_date
        ? new Date(`${data.due_date}T${data.due_time || '18:00'}`).toISOString()
        : null;

      const payload = {
        title: data.title.trim(),
        description: data.description.trim() || null,
        due_date: dueDateIso,
        priority: data.priority,
        assigned_to_id: data.assigned_to_id || null,
        is_recurring: data.is_recurring,
        recurrence_pattern: data.is_recurring ? data.recurrence_pattern : null,
        notification_config: { pre, post: data.notify_post },
      };

      if (initialTask) {
        await updateTask.mutateAsync({ id: initialTask.id, data: payload });
        toast.success('Tarea actualizada');
      } else {
        await createTask.mutateAsync({ ...payload, category: 'tasks' });
        toast.success('Tarea creada');
      }

      onTaskCreated?.();
      onClose();
    } catch (error) {
      toast.error(extractApiError(error, 'Error guardando la tarea'));
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="task-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto border border-slate-200 dark:border-slate-700">
        <div className="p-4 border-b border-slate-200 dark:border-slate-700 flex justify-between items-center bg-gradient-to-r from-primary-600 to-secondary-600 rounded-t-2xl">
          <h3 id="task-modal-title" className="text-lg font-bold text-white">
            {initialTask ? 'Editar Tarea' : 'Nueva Tarea'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal"
            className="p-1.5 text-white/80 hover:text-white hover:bg-white/20 rounded-lg"
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} noValidate className="p-6 space-y-4">
          <div>
            <label
              htmlFor="task-title"
              className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              Título *
            </label>
            <input
              id="task-title"
              {...register('title', { required: 'El título es obligatorio' })}
              type="text"
              placeholder="Ej: Sacar la basura"
              className="input-field py-2.5"
            />
            {errors.title && (
              <p className="text-xs text-red-500 mt-1">{errors.title.message}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="task-description"
              className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              Descripción <span className="text-slate-400 font-normal">(Opcional)</span>
            </label>
            <textarea
              id="task-description"
              {...register('description')}
              rows={2}
              className="input-field py-2 resize-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="task-assigned-to"
                className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                <UserIcon className="w-3.5 h-3.5 inline mr-1 text-slate-400" />
                Asignar a
              </label>
              <select
                id="task-assigned-to"
                {...register('assigned_to_id')}
                className="input-field py-2.5 text-sm"
              >
                <option value="">Sin asignar</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.full_name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="task-priority"
                className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                <Flag className="w-3.5 h-3.5 inline mr-1 text-slate-400" />
                Prioridad
              </label>
              <select
                id="task-priority"
                {...register('priority')}
                className="input-field py-2.5 text-sm"
              >
                <option value="low">Baja</option>
                <option value="normal">Normal</option>
                <option value="high">Alta</option>
                <option value="critical">Crítica</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="task-due-date"
                className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                <Calendar className="w-3.5 h-3.5 inline mr-1 text-slate-400" />
                Fecha
              </label>
              <input
                id="task-due-date"
                {...register('due_date')}
                type="date"
                className="input-field py-2.5 text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="task-due-time"
                className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                <Clock className="w-3.5 h-3.5 inline mr-1 text-slate-400" />
                Hora
              </label>
              <input
                id="task-due-time"
                {...register('due_time')}
                type="time"
                disabled={!dueDate}
                className="input-field py-2.5 text-sm disabled:opacity-50"
              />
            </div>
          </div>

          <fieldset className="p-3.5 bg-slate-50 dark:bg-white/5 rounded-xl border border-slate-200 dark:border-white/10">
            <legend className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 px-1">
              <Repeat className="w-3.5 h-3.5 text-primary-500" />
              Recurrencia
            </legend>
            <div className="flex flex-wrap items-center justify-between gap-3 mt-1">
              <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  {...register('is_recurring')}
                  className="rounded text-primary-600 focus:ring-primary-500"
                />
                Repetir tarea
              </label>
              <select
                {...register('recurrence_pattern')}
                disabled={!isRecurring}
                className="text-sm rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-800 dark:text-white py-1.5 px-2.5 disabled:opacity-50"
              >
                <option value="FREQ=DAILY">Diariamente</option>
                <option value="FREQ=WEEKLY">Semanalmente</option>
                <option value="FREQ=MONTHLY">Mensualmente</option>
              </select>
            </div>
          </fieldset>

          <fieldset className="p-3.5 bg-amber-500/10 rounded-xl border border-amber-500/25">
            <legend className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400 px-1">
              <Bell className="w-3.5 h-3.5" />
              Recordatorios
            </legend>
            <div className="space-y-1.5 mt-1 text-sm text-slate-700 dark:text-slate-300">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" {...register('notify_pre_30')} className="rounded" />
                Avisar 30 min antes
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" {...register('notify_pre_15')} className="rounded" />
                Avisar 15 min antes
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" {...register('notify_post')} className="rounded" />
                Verificación posterior («¿Lo hiciste?»)
              </label>
            </div>
          </fieldset>

          <div className="pt-2 flex justify-end gap-3">
            <button type="button" onClick={onClose} className="btn-secondary py-2.5">
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className={cn('btn-primary py-2.5', isSubmitting && 'opacity-60')}
            >
              {isSubmitting ? 'Guardando...' : initialTask ? 'Guardar Cambios' : 'Crear Tarea'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
