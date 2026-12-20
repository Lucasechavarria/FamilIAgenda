import { useState } from 'react';
import {
  ArrowLeft,
  Users,
  Plus,
  LogIn,
  Copy,
  Check,
  Palette,
  Trophy,
  ChevronRight,
  Calendar,
  RefreshCw,
  UserMinus,
  LogOut,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { useAuth } from '../context/AuthContext';
import { queryKeys, useCurrentFamily, useFamilyMembers } from '../hooks/useFamilyData';
import { extractApiError, familyService } from '../services/api';
import SpectacularBackground from '../components/SpectacularBackground';

export default function SettingsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, refreshUser } = useAuth();
  const { data: family } = useCurrentFamily(Boolean(user?.family_id));
  const { data: members = [] } = useFamilyMembers(Boolean(user?.family_id));
  const [copied, setCopied] = useState(false);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [removingUserId, setRemovingUserId] = useState<string | null>(null);
  const [isLeaving, setIsLeaving] = useState(false);

  const inviteCode = family?.invitation_code ?? user?.family_invitation_code ?? '';
  const isAdmin =
    user?.family_role === 'admin' || members.find((m) => m.id === user?.id)?.role === 'admin';

  const handleCopyCode = async () => {
    if (!inviteCode) return;
    try {
      await navigator.clipboard.writeText(inviteCode);
      setCopied(true);
      toast.success('Código copiado al portapapeles');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('No se pudo copiar el código');
    }
  };

  const handleRegenerateCode = async () => {
    if (!window.confirm('¿Regenerar el código de invitación? El código anterior dejará de funcionar.')) {
      return;
    }
    setIsRegenerating(true);
    try {
      await familyService.regenerateCode();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.family }),
        refreshUser(),
      ]);
      toast.success('Nuevo código de invitación generado');
    } catch (error) {
      toast.error(extractApiError(error, 'No se pudo regenerar el código'));
    } finally {
      setIsRegenerating(false);
    }
  };

  const handleRemoveMember = async (memberId: string, memberName: string) => {
    if (!window.confirm(`¿Quitar a ${memberName} de la familia?`)) return;
    setRemovingUserId(memberId);
    try {
      await familyService.removeMember(memberId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.members }),
        queryClient.invalidateQueries({ queryKey: queryKeys.family }),
      ]);
      toast.success(`${memberName} fue removido de la familia`);
    } catch (error) {
      toast.error(extractApiError(error, 'No se pudo quitar al miembro'));
    } finally {
      setRemovingUserId(null);
    }
  };

  const handleLeaveFamily = async () => {
    const confirmMsg =
      members.length <= 1
        ? 'Eres el único miembro. Si sales, la familia se eliminará. ¿Deseas continuar?'
        : isAdmin
          ? '¿Seguro que deseas salir de la familia? Si eres el único administrador, el rol se transferirá al miembro más antiguo.'
          : '¿Seguro que deseas salir de la familia?';
    if (!window.confirm(confirmMsg)) return;
    setIsLeaving(true);
    try {
      await familyService.leaveFamily();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.family }),
        queryClient.invalidateQueries({ queryKey: queryKeys.members }),
        queryClient.invalidateQueries({ queryKey: queryKeys.events }),
        queryClient.invalidateQueries({ queryKey: ['tasks'] }),
        queryClient.invalidateQueries({ queryKey: ['metrics'] }),
        refreshUser(),
      ]);
      toast.success('Has salido de la familia');
    } catch (error) {
      toast.error(extractApiError(error, 'No se pudo salir de la familia'));
    } finally {
      setIsLeaving(false);
    }
  };

  return (
    <div className="min-h-screen p-4 md:p-8 relative overflow-hidden">
      <SpectacularBackground />

      <div className="max-w-4xl mx-auto space-y-6">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-400 hover:text-primary-500 transition-colors font-medium"
        >
          <ArrowLeft size={20} />
          Volver al Calendario
        </button>

        <h1 className="text-3xl font-display font-bold text-slate-900 dark:text-white">
          Configuración
        </h1>

        {/* Acceso directo a Perfil y Temas */}
        <button
          type="button"
          onClick={() => navigate('/user-settings')}
          className="w-full glass-panel p-5 flex items-center justify-between hover:border-primary-500/50 transition-all group text-left"
        >
          <div className="flex items-center gap-4">
            <div
              className="w-12 h-12 rounded-2xl flex items-center justify-center text-white font-bold shadow-lg"
              style={{ backgroundColor: user?.color || '#06b6d4' }}
            >
              {user?.full_name?.substring(0, 2).toUpperCase() || 'US'}
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Perfil, Temas y Personalización
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 flex items-center gap-2">
                <Palette className="w-3.5 h-3.5 text-primary-500" />
                Nivel {user?.level ?? 1} · {user?.points ?? 0} XP · Color personal, modo claro/oscuro y tema visual
              </p>
            </div>
          </div>
          <ChevronRight className="w-5 h-5 text-slate-400 group-hover:translate-x-1 group-hover:text-primary-500 transition-all" />
        </button>

        {/* Gestión Familiar */}
        <section className="glass-panel p-6 space-y-5">
          <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Users className="w-5 h-5 text-primary-500" />
            Gestión Familiar
          </h2>

          {user?.family_id ? (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-2xl bg-slate-100/80 dark:bg-white/5 border border-slate-200 dark:border-white/10">
                <div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                    {family?.name || user.family_name || 'Tu Familia'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5">
                    <Trophy className="w-3.5 h-3.5 text-amber-500" />
                    {family?.total_points ?? 0} XP totales acumulados en equipo
                  </p>
                </div>

                {inviteCode && (
                  <div className="flex items-center gap-2 bg-white dark:bg-slate-900/70 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-bold">
                        Código de invitación
                      </p>
                      <p className="font-mono text-base font-bold tracking-[0.18em] text-primary-600 dark:text-primary-400">
                        {inviteCode}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyCode}
                      aria-label="Copiar código de invitación"
                      title="Copiar código"
                      className="p-2 rounded-lg bg-primary-500/15 hover:bg-primary-500/25 text-primary-600 dark:text-primary-400 transition-colors"
                    >
                      {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={handleRegenerateCode}
                        disabled={isRegenerating}
                        aria-label="Regenerar código de invitación"
                        title="Regenerar código"
                        className="p-2 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-600 dark:text-amber-400 transition-colors disabled:opacity-50"
                      >
                        <RefreshCw className={`w-4 h-4 ${isRegenerating ? 'animate-spin' : ''}`} />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Lista de miembros */}
              <div className="space-y-2.5">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Miembros ({members.length})
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {members.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center gap-3 p-3 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200/70 dark:border-white/10"
                    >
                      <div
                        className="w-10 h-10 rounded-full flex items-center justify-center text-white text-sm font-bold shrink-0 shadow"
                        style={{ backgroundColor: m.color || '#06b6d4' }}
                      >
                        {m.full_name.substring(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {m.full_name}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          Nivel {m.level} · {m.points} XP
                        </p>
                      </div>
                      {m.role && (
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-primary-500/10 text-primary-600 dark:text-primary-300 border border-primary-500/20">
                          {m.role}
                        </span>
                      )}
                      {isAdmin && m.id !== user.id && (
                        <button
                          type="button"
                          onClick={() => handleRemoveMember(m.id, m.full_name)}
                          disabled={removingUserId === m.id}
                          aria-label={`Quitar a ${m.full_name}`}
                          title="Quitar de la familia"
                          className="p-1.5 rounded-lg text-red-500 hover:bg-red-500/10 transition-colors disabled:opacity-50"
                        >
                          <UserMinus className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200/70 dark:border-white/10 flex justify-end">
                <button
                  type="button"
                  onClick={handleLeaveFamily}
                  disabled={isLeaving}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold text-red-600 dark:text-red-400 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 transition-colors disabled:opacity-50"
                >
                  <LogOut className="w-4 h-4" />
                  {isLeaving ? 'Saliendo...' : 'Salir de la familia'}
                </button>
              </div>
            </div>
          ) : (
            <div className="text-center py-6 space-y-4">
              <p className="text-slate-600 dark:text-slate-300">
                Aún no perteneces a ninguna familia.
              </p>
              <div className="flex flex-col sm:flex-row gap-3 justify-center">
                <button
                  type="button"
                  onClick={() => navigate('/create-family')}
                  className="btn-primary inline-flex items-center justify-center gap-2"
                >
                  <Plus size={18} />
                  Crear Familia
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/join-family')}
                  className="btn-secondary inline-flex items-center justify-center gap-2"
                >
                  <LogIn size={18} />
                  Unirse con Código
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Integraciones futuras */}
        <section className="glass-panel p-6 opacity-70">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-slate-200 dark:bg-white/10">
                <Calendar className="w-5 h-5 text-slate-500 dark:text-slate-300" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Google Calendar Sync
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Sincronización bidireccional planificada para una próxima versión.
                </p>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-300">
              Próximamente
            </span>
          </div>
        </section>
      </div>
    </div>
  );
}
