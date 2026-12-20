import { z } from 'zod';

// =============================================================================
// Primitivas y Enums (Única Fuente de Verdad Frontend <-> Backend)
// =============================================================================

export const EventCategorySchema = z.enum([
  'general',
  'home',
  'family',
  'personal',
  'work',
  'school',
  'health',
  'leisure',
  'other',
]);
export type EventCategory = z.infer<typeof EventCategorySchema>;

export const PrioritySchema = z.enum(['low', 'normal', 'high', 'critical']);
export type Priority = z.infer<typeof PrioritySchema>;

export const StatusSchema = z.enum(['pending', 'in_progress', 'completed', 'cancelled']);
export type EntityStatus = z.infer<typeof StatusSchema>;
export type TaskStatus = EntityStatus;

export const VisibilitySchema = z.enum(['private', 'family']);
export type EventVisibility = z.infer<typeof VisibilitySchema>;

export const VisibilityTypeSchema = z.enum(['invisible', 'busy']);
export type EventVisibilityType = z.infer<typeof VisibilityTypeSchema>;

export const ThemeSchema = z.enum(['space', 'ocean', 'sunset']);
export type AccentTheme = z.infer<typeof ThemeSchema>;

export const ColorModeSchema = z.enum(['dark', 'light']);
export type ColorMode = z.infer<typeof ColorModeSchema>;

export const KanbanLayoutSchema = z.enum(['sidebar', 'top']);
export type KanbanLayout = z.infer<typeof KanbanLayoutSchema>;

export const FamilyRoleSchema = z.enum(['admin', 'moderator', 'member']);
export type FamilyRole = z.infer<typeof FamilyRoleSchema>;

export const DeviceTypeSchema = z.enum(['web', 'android', 'ios']);
export type DeviceType = z.infer<typeof DeviceTypeSchema>;

export const MetricsRangeSchema = z.enum(['week', 'month', 'all']);
export type MetricsRange = z.infer<typeof MetricsRangeSchema>;

// =============================================================================
// Perfil / Usuario
// =============================================================================

export const HexColorSchema = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, 'El color debe tener formato hexadecimal #RRGGBB');

export const ProfileUpdateSchema = z.object({
  full_name: z.string().trim().min(2, 'Mínimo 2 caracteres').max(100).optional(),
  avatar_url: z.string().url().nullable().optional(),
  color: HexColorSchema.optional(),
  theme: ThemeSchema.optional(),
  color_mode: ColorModeSchema.optional(),
  kanban_layout: KanbanLayoutSchema.optional(),
});
export type ProfileUpdateInput = z.infer<typeof ProfileUpdateSchema>;

export const UserProfileSchema = z.object({
  id: z.string(),
  email: z.string().email(),
  full_name: z.string(),
  avatar_url: z.string().nullable().optional(),
  color: z.string().default('#06b6d4'),
  theme: ThemeSchema.default('space'),
  color_mode: ColorModeSchema.default('dark'),
  kanban_layout: KanbanLayoutSchema.default('sidebar'),
  points: z.number().int().default(0),
  level: z.number().int().default(1),
  level_name: z.string().default('Aprendiz del Orden'),
  family_id: z.string().nullable().optional(),
  family_name: z.string().nullable().optional(),
  family_invitation_code: z.string().nullable().optional(),
  family_role: FamilyRoleSchema.nullable().optional(),
});
export type UserProfile = z.infer<typeof UserProfileSchema>;

// =============================================================================
// Familia
// =============================================================================

export const FamilySchema = z.object({
  id: z.string(),
  name: z.string(),
  invitation_code: z.string().length(8),
  total_points: z.number().int().default(0),
  created_at: z.string().optional(),
});
export type Family = z.infer<typeof FamilySchema>;

export const FamilyMemberSchema = z.object({
  id: z.string(),
  full_name: z.string(),
  email: z.string(),
  avatar_url: z.string().nullable().optional(),
  color: z.string().default('#06b6d4'),
  points: z.number().int().default(0),
  level: z.number().int().default(1),
  level_name: z.string().default('Aprendiz del Orden'),
  role: FamilyRoleSchema.optional(),
});
export type FamilyMember = z.infer<typeof FamilyMemberSchema>;

export const FamilyCreateSchema = z.object({
  name: z.string().trim().min(2, 'Mínimo 2 caracteres').max(80, 'Máximo 80 caracteres'),
});
export type FamilyCreateInput = z.infer<typeof FamilyCreateSchema>;

export const JoinFamilySchema = z.object({
  invitation_code: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .pipe(z.string().length(8, 'El código de invitación debe tener exactamente 8 caracteres')),
});
export type JoinFamilyInput = z.infer<typeof JoinFamilySchema>;

// =============================================================================
// Eventos
// =============================================================================

export const NotificationConfigSchema = z.object({
  pre: z.array(z.number().int().min(0)).default([15]),
  post: z.boolean().default(false),
  unit: z.enum(['minutes', 'hours', 'days']).optional(),
  stages: z.array(z.number().int().min(0)).optional(),
  time: z.string().optional(),
});
export type NotificationConfig = z.infer<typeof NotificationConfigSchema>;

const EventBaseFields = {
  title: z.string().trim().min(1, 'El título es obligatorio').max(200),
  description: z.string().max(2000).nullable().optional(),
  start_time: z.string().datetime({ offset: true }),
  end_time: z.string().datetime({ offset: true }),
  category: EventCategorySchema.default('family'),
  priority: PrioritySchema.default('normal'),
  visibility: VisibilitySchema.default('family'),
  visibility_type: VisibilityTypeSchema.default('busy'),
  is_recurring: z.boolean().default(false),
  recurrence_pattern: z.string().max(500).nullable().optional(),
  parent_id: z.string().nullable().optional(),
  assigned_to_id: z.string().nullable().optional(),
  family_id: z.string().nullable().optional(),
  notification_config: NotificationConfigSchema.optional(),
};

export const EventCreateSchema = z
  .object(EventBaseFields)
  .refine((d) => new Date(d.end_time).getTime() > new Date(d.start_time).getTime(), {
    message: 'La fecha de fin debe ser posterior a la de inicio',
    path: ['end_time'],
  });
export type EventCreateInput = z.infer<typeof EventCreateSchema>;

export const EventUpdateSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().max(2000).nullable().optional(),
    start_time: z.string().datetime({ offset: true }).optional(),
    end_time: z.string().datetime({ offset: true }).optional(),
    category: EventCategorySchema.optional(),
    priority: PrioritySchema.optional(),
    visibility: VisibilitySchema.optional(),
    visibility_type: VisibilityTypeSchema.optional(),
    is_recurring: z.boolean().optional(),
    recurrence_pattern: z.string().max(500).nullable().optional(),
    assigned_to_id: z.string().nullable().optional(),
    status: StatusSchema.optional(),
    notification_config: NotificationConfigSchema.optional(),
  })
  .refine(
    (d) =>
      !d.start_time ||
      !d.end_time ||
      new Date(d.end_time).getTime() > new Date(d.start_time).getTime(),
    {
      message: 'La fecha de fin debe ser posterior a la de inicio',
      path: ['end_time'],
    }
  );
export type EventUpdateInput = z.infer<typeof EventUpdateSchema>;

export const EventReadSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().nullable().optional(),
  start_time: z.string(),
  end_time: z.string(),
  category: EventCategorySchema,
  priority: PrioritySchema,
  visibility: VisibilitySchema,
  visibility_type: VisibilityTypeSchema,
  is_recurring: z.boolean(),
  recurrence_pattern: z.string().nullable().optional(),
  parent_id: z.string().nullable().optional(),
  has_conflict: z.boolean().default(false),
  conflict_details: z.string().nullable().optional(),
  notification_config: NotificationConfigSchema.optional(),
  assigned_to_id: z.string().nullable().optional(),
  status: StatusSchema,
  completed_at: z.string().nullable().optional(),
  completed_by_id: z.string().nullable().optional(),
  owner_id: z.string(),
  family_id: z.string().nullable().optional(),
  created_at: z.string().optional(),
  can_edit: z.boolean().optional(),
  can_complete: z.boolean().optional(),
});
export type CalendarEvent = z.infer<typeof EventReadSchema>;

export const EventShareCreateSchema = z
  .object({
    shared_with_user_id: z.string().min(1).optional(),
    email: z.string().trim().email('Correo electrónico inválido').optional(),
    can_edit: z.boolean().default(false),
  })
  .refine((d) => Boolean(d.shared_with_user_id || d.email), {
    message: 'Debes indicar un usuario o correo electrónico',
  });
export type EventShareCreateInput = z.infer<typeof EventShareCreateSchema>;

export const EventShareUserSchema = z.object({
  id: z.string(),
  full_name: z.string(),
  email: z.string(),
  color: z.string().default('#06b6d4'),
});

export const EventShareReadSchema = z.object({
  id: z.string(),
  event_id: z.string(),
  shared_with_user_id: z.string(),
  can_edit: z.boolean().default(false),
  created_at: z.string().optional(),
  shared_with_user: EventShareUserSchema.nullable().optional(),
});
export type EventShare = z.infer<typeof EventShareReadSchema>;

export const AssignEventSchema = z.object({
  assigned_to_id: z.string().min(1),
});

// =============================================================================
// Tareas
// =============================================================================

export const TaskCreateSchema = z.object({
  title: z.string().trim().min(1, 'El título es obligatorio').max(200),
  description: z.string().max(2000).nullable().optional(),
  due_date: z.string().datetime({ offset: true }).nullable().optional(),
  priority: PrioritySchema.default('normal'),
  category: z.string().max(50).default('tasks'),
  assigned_to_id: z.string().nullable().optional(),
  is_recurring: z.boolean().default(false),
  recurrence_pattern: z.string().max(500).nullable().optional(),
  parent_id: z.string().nullable().optional(),
  notification_config: NotificationConfigSchema.optional(),
});
export type TaskCreateInput = z.infer<typeof TaskCreateSchema>;

export const TaskUpdateSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(2000).nullable().optional(),
  due_date: z.string().datetime({ offset: true }).nullable().optional(),
  priority: PrioritySchema.optional(),
  category: z.string().max(50).optional(),
  status: StatusSchema.optional(),
  assigned_to_id: z.string().nullable().optional(),
  is_recurring: z.boolean().optional(),
  recurrence_pattern: z.string().max(500).nullable().optional(),
  notification_config: NotificationConfigSchema.optional(),
});
export type TaskUpdateInput = z.infer<typeof TaskUpdateSchema>;

export const TaskAssigneeSchema = z.object({
  id: z.string(),
  full_name: z.string(),
  avatar_url: z.string().nullable().optional(),
  color: z.string().optional(),
});

export const TaskReadSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().nullable().optional(),
  due_date: z.string().nullable().optional(),
  priority: PrioritySchema,
  category: z.string(),
  status: StatusSchema,
  assigned_to_id: z.string().nullable().optional(),
  assigned_to: TaskAssigneeSchema.nullable().optional(),
  family_id: z.string(),
  created_by_id: z.string(),
  completed_at: z.string().nullable().optional(),
  completed_by_id: z.string().nullable().optional(),
  is_recurring: z.boolean(),
  recurrence_pattern: z.string().nullable().optional(),
  parent_id: z.string().nullable().optional(),
  notification_config: NotificationConfigSchema.optional(),
  created_at: z.string().optional(),
});
export type Task = z.infer<typeof TaskReadSchema>;

// =============================================================================
// Chat
// =============================================================================

export const ChatMessageCreateSchema = z.object({
  family_id: z.string().min(1),
  content: z.string().trim().min(1, 'El mensaje no puede estar vacío').max(4000),
});
export type ChatMessageCreateInput = z.infer<typeof ChatMessageCreateSchema>;

export const ChatMessageReadSchema = z.object({
  id: z.string(),
  family_id: z.string(),
  user_id: z.string(),
  user_name: z.string().optional(),
  user_color: z.string().optional(),
  content: z.string(),
  created_at: z.string(),
});
export type ChatMessage = z.infer<typeof ChatMessageReadSchema>;

// =============================================================================
// Búsqueda Global
// =============================================================================

export const SearchResultTypeSchema = z.enum(['event', 'task', 'chat']);
export type SearchResultType = z.infer<typeof SearchResultTypeSchema>;

export const SearchResultItemSchema = z.object({
  id: z.string(),
  type: SearchResultTypeSchema,
  title: z.string(),
  subtitle: z.string().nullable().optional(),
  category: z.string().nullable().optional(),
  status: z.string().nullable().optional(),
  date: z.string().nullable().optional(),
  family_id: z.string().nullable().optional(),
});
export type SearchResultItem = z.infer<typeof SearchResultItemSchema>;

export const SearchResultsSchema = z.object({
  query: z.string(),
  total: z.number().int(),
  events: z.array(SearchResultItemSchema),
  tasks: z.array(SearchResultItemSchema),
  chat: z.array(SearchResultItemSchema),
});
export type SearchResults = z.infer<typeof SearchResultsSchema>;

// =============================================================================
// Métricas
// =============================================================================

export const MemberStatSchema = z.object({
  user_id: z.string(),
  user_name: z.string(),
  color: z.string().default('#06b6d4'),
  assigned_count: z.number().int(),
  completed_count: z.number().int(),
  completion_rate: z.number().min(0).max(100),
  points: z.number().int(),
  level: z.number().int(),
  level_name: z.string(),
});
export type MemberStat = z.infer<typeof MemberStatSchema>;

export const MetricsReadSchema = z.object({
  totalEvents: z.number().int(),
  completedEvents: z.number().int(),
  pendingEvents: z.number().int(),
  eventsThisWeek: z.number().int(),
  eventsThisMonth: z.number().int(),
  totalTasks: z.number().int().default(0),
  completedTasks: z.number().int().default(0),
  pendingTasks: z.number().int().default(0),
  categoryBreakdown: z.record(z.string(), z.number()),
  memberStats: z.array(MemberStatSchema),
});
export type MetricsData = z.infer<typeof MetricsReadSchema>;

// =============================================================================
// Notificaciones Web Push
// =============================================================================

export const NotificationSubscribeSchema = z
  .object({
    endpoint: z
      .string()
      .url()
      .refine((u) => u.startsWith('https://'), 'El endpoint Push debe usar HTTPS'),
    subscription: z.record(z.string(), z.unknown()),
    device_type: DeviceTypeSchema.default('web'),
    device_info: z.string().max(500).optional(),
  })
  .refine(
    (d) =>
      typeof d.subscription.endpoint !== 'string' ||
      d.subscription.endpoint === d.endpoint,
    {
      message: 'El endpoint de la suscripción no coincide.',
      path: ['subscription'],
    }
  );
export type NotificationSubscribeInput = z.infer<typeof NotificationSubscribeSchema>;

// =============================================================================
// Inteligencia Artificial (Aura — Structured Outputs)
// =============================================================================

export const AIPromptSchema = z.object({
  texto: z.string().trim().min(3, 'Escribe al menos 3 caracteres').max(1000),
  timezone: z.string().max(64).optional(),
  tzOffset: z.number().int().min(-840).max(840).optional(),
});

export const AuraActionSchema = z.object({
  action: z.enum(['CREATE', 'UPDATE', 'DELETE', 'QUERY']),
  id: z.string().optional(),
  title: z.string().optional(),
  start_time: z.string().optional(),
  end_time: z.string().optional(),
  category: EventCategorySchema.optional(),
  changes: z
    .object({
      title: z.string().optional(),
      description: z.string().optional(),
      start_time: z.string().optional(),
      end_time: z.string().optional(),
      category: EventCategorySchema.optional(),
    })
    .optional(),
  answer: z.string().optional(),
});
export type AuraAction = z.infer<typeof AuraActionSchema>;

export const AIProposeEditSchema = z.object({
  title: z.string().optional(),
  description: z.string().nullable().optional(),
  start_time: z.string().optional(),
  end_time: z.string().optional(),
  category: EventCategorySchema.optional(),
});
export type AIProposeEditResponse = z.infer<typeof AIProposeEditSchema>;

export const AIRoutineAnalysisSchema = z.object({
  score: z.number().min(0).max(100),
  alerts: z.array(z.string()),
  suggestions: z.array(z.string()),
  patterns: z.array(z.string()),
  top_categories: z.array(z.string()),
});
export type AIRoutineAnalysis = z.infer<typeof AIRoutineAnalysisSchema>;

export const AISuggestionSchema = z.object({
  event_id: z.string(),
  accion: z.enum(['mover', 'eliminar', 'combinar']),
  razon: z.string(),
  nuevo_horario: z.string().optional(),
  nuevo_titulo: z.string().optional(),
});
export type AISuggestion = z.infer<typeof AISuggestionSchema>;

export const AIOptimizationSchema = z.object({
  analisis: z.string(),
  sugerencias: z.array(AISuggestionSchema),
  tiempo_libre_ganado: z.string().optional(),
});
export type AIOptimizationResponse = z.infer<typeof AIOptimizationSchema>;

export const AIInsightSchema = z.object({
  id: z.string(),
  title: z.string(),
  content: z.string(),
  action: z.enum(['mover', 'eliminar', 'nada']).default('nada'),
  event_id: z.string().optional(),
  suggestion: z.string().optional(),
});
export type AIInsight = z.infer<typeof AIInsightSchema>;

export const AIProactiveInsightsSchema = z.object({
  insights: z.array(AIInsightSchema),
});
export type AIProactiveInsightsResponse = z.infer<typeof AIProactiveInsightsSchema>;
