import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Users, ArrowRight, Loader2, KeyRound, ArrowLeft } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { familyService, extractApiError } from '../services/api';
import { useAuth } from '../context/AuthContext';
import SpectacularBackground from '../components/SpectacularBackground';

export default function JoinFamilyPage() {
  const navigate = useNavigate();
  const { user, refreshUser } = useAuth();
  const queryClient = useQueryClient();
  const [inviteCode, setInviteCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (user?.family_id) {
    return (
      <div className="min-h-screen flex flex-col justify-center p-4 relative overflow-hidden">
        <SpectacularBackground />
        <div className="sm:mx-auto sm:w-full sm:max-w-md">
          <div className="glass-panel p-8 text-center space-y-5">
            <div className="mx-auto w-14 h-14 bg-gradient-to-br from-secondary-500 to-accent-500 rounded-2xl flex items-center justify-center shadow-lg">
              <Users className="w-7 h-7 text-white" />
            </div>
            <div>
              <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
                Ya perteneces a una familia
              </h1>
              <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                Actualmente estás en{' '}
                <strong className="text-slate-800 dark:text-slate-200">
                  {user.family_name || 'tu familia'}
                </strong>
                . Para unirte a otra, primero sal de tu familia actual desde Configuración.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                onClick={() => navigate('/settings')}
                className="btn-primary flex-1"
              >
                Ir a Configuración
              </button>
              <button
                type="button"
                onClick={() => navigate('/')}
                className="btn-secondary flex-1"
              >
                Volver al inicio
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = inviteCode.trim().toUpperCase();
    if (cleaned.length !== 8) {
      setError('El código debe tener exactamente 8 caracteres.');
      return;
    }

    setLoading(true);
    setError('');
    try {
      await familyService.joinFamily(cleaned);
      await refreshUser();
      await queryClient.invalidateQueries();
      navigate('/');
    } catch (err) {
      setError(extractApiError(err, 'Código inválido o error al unirse.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-center p-4 relative overflow-hidden">
      <SpectacularBackground />
      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <button
          type="button"
          onClick={() => navigate('/settings')}
          className="inline-flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400 hover:text-primary-500 mb-6 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Volver
        </button>

        <div className="glass-panel p-8">
          <div className="text-center mb-6">
            <div className="mx-auto w-14 h-14 bg-gradient-to-br from-secondary-500 to-accent-500 rounded-2xl flex items-center justify-center shadow-lg mb-4">
              <Users className="w-7 h-7 text-white" />
            </div>
            <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
              Únete a tu Familia
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Ingresa el código de invitación de 8 caracteres.
            </p>
          </div>

          <form className="space-y-5" onSubmit={handleJoin}>
            <div>
              <label
                htmlFor="inviteCode"
                className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Código de Invitación
              </label>
              <div className="relative">
                <KeyRound className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-400" />
                <input
                  id="inviteCode"
                  type="text"
                  required
                  maxLength={8}
                  className="input-field pl-10 uppercase tracking-[0.2em] font-mono text-center"
                  placeholder="ABCD2345"
                  value={inviteCode}
                  onChange={(e) =>
                    setInviteCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                  }
                />
              </div>
            </div>

            {error && (
              <div className="text-red-600 dark:text-red-400 text-sm text-center bg-red-500/10 border border-red-500/30 p-3 rounded-xl">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="btn-primary w-full flex justify-center items-center gap-2"
            >
              {loading ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <>
                  Unirse
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          <div className="mt-6 text-center">
            <button
              type="button"
              onClick={() => navigate('/create-family')}
              className="text-sm font-medium text-secondary-600 dark:text-secondary-400 hover:underline"
            >
              ¿No tienes familia? Crea una nueva
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
