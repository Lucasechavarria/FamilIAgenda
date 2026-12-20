import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  TrendingUp,
  CheckCircle,
  Clock,
  Users,
  Calendar,
  Target,
  FileDown,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
} from 'recharts';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useMetrics } from '../hooks/useFamilyData';
import { UXFeedback } from '../lib/UXInteractions';
import type { AIOptimizationResponse, MetricsRange } from '../types';

const CATEGORY_META: Record<string, { label: string; color: string }> = {
  work: { label: 'Trabajo', color: '#3b82f6' },
  personal: { label: 'Personal', color: '#06b6d4' },
  family: { label: 'Familia', color: '#8b5cf6' },
  health: { label: 'Salud', color: '#ef4444' },
  leisure: { label: 'Ocio', color: '#10b981' },
  school: { label: 'Escuela', color: '#6366f1' },
  home: { label: 'Hogar', color: '#0ea5e9' },
  general: { label: 'General', color: '#64748b' },
  other: { label: 'Otro', color: '#94a3b8' },
};

interface MetricsDashboardProps {
  aiOptimization?: AIOptimizationResponse | null;
}

export const MetricsDashboard: React.FC<MetricsDashboardProps> = ({ aiOptimization }) => {
  const { user } = useAuth();
  const { colorMode } = useTheme();
  const [timeRange, setTimeRange] = useState<MetricsRange>('month');
  const [isExporting, setIsExporting] = useState(false);
  const { data: metrics, isLoading, isError, refetch } = useMetrics(timeRange);

  const isDark = colorMode === 'dark';
  const tooltipStyle = useMemo(
    () => ({
      backgroundColor: isDark ? '#0f172a' : '#ffffff',
      border: `1px solid ${isDark ? 'rgba(255,255,255,0.12)' : '#e2e8f0'}`,
      borderRadius: '12px',
      color: isDark ? '#f1f5f9' : '#0f172a',
      boxShadow: '0 10px 25px rgba(0,0,0,0.2)',
    }),
    [isDark]
  );
  const tooltipItemStyle = useMemo(
    () => ({ color: isDark ? '#e2e8f0' : '#334155', fontSize: '12px' }),
    [isDark]
  );
  const tooltipLabelStyle = useMemo(
    () => ({ color: isDark ? '#94a3b8' : '#64748b', fontWeight: 700, marginBottom: '2px' }),
    [isDark]
  );

  const sortedMembers = useMemo(
    () => (metrics?.memberStats ? [...metrics.memberStats].sort((a, b) => b.points - a.points) : []),
    [metrics]
  );

  const categoryChartData = useMemo(() => {
    if (!metrics) return [];
    return Object.entries(metrics.categoryBreakdown)
      .filter(([, count]) => count > 0)
      .map(([key, value]) => ({
        name: CATEGORY_META[key]?.label ?? key,
        value,
        color: CATEGORY_META[key]?.color ?? '#64748b',
      }));
  }, [metrics]);

  const memberChartData = useMemo(
    () =>
      sortedMembers.map((m) => ({
        name: m.user_name.split(' ')[0],
        XP: m.points,
        Completadas: m.completed_count,
        color: m.color || '#06b6d4',
      })),
    [sortedMembers]
  );

  const handleExportPDF = async () => {
    if (!metrics) return;
    setIsExporting(true);
    UXFeedback.playSound('click');
    try {
      const { generateWeeklyReport } = await import('../lib/pdfReport');
      await generateWeeklyReport(
        metrics,
        user?.family_name || 'Mi Familia',
        timeRange,
        aiOptimization ?? null
      );
      UXFeedback.playSound('success');
      UXFeedback.vibrate('success');
    } catch (error) {
      console.error('Error exportando PDF:', error);
      toast.error('No se pudo exportar el reporte PDF');
    } finally {
      setIsExporting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="w-8 h-8 border-4 border-primary-500/30 border-t-primary-500 rounded-full animate-spin" />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="glass-panel p-8 text-center space-y-4">
        <div className="mx-auto w-12 h-12 rounded-2xl bg-red-500/15 text-red-500 flex items-center justify-center">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            No se pudieron cargar las métricas
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Verifica tu conexión e intenta nuevamente.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refetch()}
          className="btn-primary inline-flex items-center gap-2 py-2.5 px-5 text-sm"
        >
          <RefreshCw className="w-4 h-4" />
          Reintentar
        </button>
      </div>
    );
  }

  if (!metrics) {
    return (
      <div className="text-center p-10 text-slate-500 dark:text-slate-400">
        No hay datos disponibles todavía.
      </div>
    );
  }

  const completionRate =
    metrics.totalEvents > 0
      ? Math.round((metrics.completedEvents / metrics.totalEvents) * 100)
      : 0;

  return (
    <div className="space-y-6 pb-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <h2 className="text-2xl font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <BarChart3 className="w-6 h-6 text-primary-500" />
          Métricas y Estadísticas
        </h2>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleExportPDF}
            disabled={isExporting}
            className="flex items-center gap-2 px-4 py-2 bg-secondary-600 hover:bg-secondary-500 text-white rounded-xl text-sm font-bold shadow-md transition-all disabled:opacity-50"
          >
            {isExporting ? (
              <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            ) : (
              <FileDown className="w-4 h-4" />
            )}
            Exportar PDF
          </button>

          <div className="flex gap-1 bg-slate-100 dark:bg-white/5 p-1 rounded-xl border border-slate-200 dark:border-white/10">
            {(
              [
                { value: 'week', label: 'Semana' },
                { value: 'month', label: 'Mes' },
                { value: 'all', label: 'Todo' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setTimeRange(opt.value)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  timeRange === opt.value
                    ? 'bg-primary-600 text-white shadow'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-panel p-5">
          <div className="flex items-center justify-between mb-2">
            <div className="p-2 bg-primary-500/15 rounded-lg">
              <Calendar className="w-5 h-5 text-primary-500" />
            </div>
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
              Eventos
            </span>
          </div>
          <p className="text-3xl font-bold text-slate-900 dark:text-white">
            {metrics.totalEvents}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {metrics.eventsThisWeek} esta semana
          </p>
        </div>

        <div className="glass-panel p-5">
          <div className="flex items-center justify-between mb-2">
            <div className="p-2 bg-emerald-500/15 rounded-lg">
              <CheckCircle className="w-5 h-5 text-emerald-500" />
            </div>
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
              Completados
            </span>
          </div>
          <p className="text-3xl font-bold text-emerald-600 dark:text-emerald-400">
            {metrics.completedEvents}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {completionRate}% de efectividad
          </p>
        </div>

        <div className="glass-panel p-5">
          <div className="flex items-center justify-between mb-2">
            <div className="p-2 bg-amber-500/15 rounded-lg">
              <Clock className="w-5 h-5 text-amber-500" />
            </div>
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
              Pendientes
            </span>
          </div>
          <p className="text-3xl font-bold text-amber-600 dark:text-amber-400">
            {metrics.pendingEvents}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Por completar</p>
        </div>

        <div className="glass-panel p-5">
          <div className="flex items-center justify-between mb-2">
            <div className="p-2 bg-secondary-500/15 rounded-lg">
              <TrendingUp className="w-5 h-5 text-secondary-500" />
            </div>
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
              Tareas
            </span>
          </div>
          <p className="text-3xl font-bold text-secondary-600 dark:text-secondary-400">
            {metrics.completedTasks}/{metrics.totalTasks}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {metrics.pendingTasks} pendientes
          </p>
        </div>
      </div>

      {/* Gráficos Recharts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-panel p-6">
          <h3 className="text-base font-bold text-slate-900 dark:text-white mb-4 flex items-center gap-2">
            <Target className="w-5 h-5 text-primary-500" />
            Distribución por Categoría
          </h3>
          {categoryChartData.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 text-center py-14">
              Sin eventos en este período
            </p>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={categoryChartData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={88}
                    paddingAngle={3}
                  >
                    {categoryChartData.map((entry, idx) => (
                      <Cell key={idx} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={tooltipStyle}
                    itemStyle={tooltipItemStyle}
                    labelStyle={tooltipLabelStyle}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
          <div className="flex flex-wrap gap-2 mt-3 justify-center">
            {categoryChartData.map((c) => (
              <span
                key={c.name}
                className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-white/5 px-2.5 py-1 rounded-full"
              >
                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: c.color }} />
                {c.name}: <strong>{c.value}</strong>
              </span>
            ))}
          </div>
        </div>

        <div className="glass-panel p-6">
          <h3 className="text-base font-bold text-slate-900 dark:text-white mb-4 flex items-center gap-2">
            <Users className="w-5 h-5 text-secondary-500" />
            Comparativa Familiar (XP)
          </h3>
          {memberChartData.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 text-center py-14">
              Aún no hay miembros en el ranking
            </p>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={memberChartData}>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                  <XAxis dataKey="name" tick={{ fontSize: 12, fill: isDark ? '#cbd5e1' : '#475569' }} />
                  <YAxis tick={{ fontSize: 12, fill: isDark ? '#cbd5e1' : '#475569' }} />
                  <Tooltip
                    cursor={{ fill: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.05)' }}
                    contentStyle={tooltipStyle}
                    itemStyle={tooltipItemStyle}
                    labelStyle={tooltipLabelStyle}
                  />
                  <Bar dataKey="XP" radius={[8, 8, 0, 0]}>
                    {memberChartData.map((entry, idx) => (
                      <Cell key={idx} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Ranking Familiar */}
      <div className="glass-panel p-6 space-y-4">
        <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Users className="w-5 h-5 text-primary-500" />
          Ranking Familiar
        </h3>

        <div className="space-y-3">
          {sortedMembers.map((member, index) => {
            const medals = ['🥇', '🥈', '🥉'];
            return (
              <div
                key={member.user_id}
                className="p-4 rounded-2xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10"
              >
                <div className="flex items-center justify-between gap-3 mb-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="relative shrink-0">
                      <div
                        className="w-11 h-11 rounded-full flex items-center justify-center text-white text-sm font-bold shadow"
                        style={{ backgroundColor: member.color || '#06b6d4' }}
                      >
                        {member.user_name.substring(0, 2).toUpperCase()}
                      </div>
                      {index < 3 && (
                        <span className="absolute -top-1 -right-1 text-sm">{medals[index]}</span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-bold text-slate-900 dark:text-white truncate">
                          {member.user_name}
                        </p>
                        <span className="px-2 py-0.5 bg-primary-500/15 text-primary-600 dark:text-primary-300 rounded-full text-[10px] font-bold">
                          Nivel {member.level}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 italic">
                        "{member.level_name}"
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xl font-bold text-slate-900 dark:text-white">
                      {member.points.toLocaleString()}
                    </p>
                    <p className="text-[10px] text-slate-500 font-mono">XP</p>
                  </div>
                </div>

                <div className="h-1.5 bg-slate-200 dark:bg-white/10 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-primary-500 to-secondary-500 transition-all duration-700"
                    style={{ width: `${member.points % 100}%` }}
                  />
                </div>

                <div className="flex items-center gap-4 mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>{member.completed_count} completadas</span>
                  <span>{member.completion_rate}% efectividad</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
