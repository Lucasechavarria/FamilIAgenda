import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Lock, Eye, EyeOff, CheckCircle2, KeyRound, AlertTriangle } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { authService } from '../services/auth';
import { useAuth } from '../context/AuthContext';
import SpectacularBackground from '../components/SpectacularBackground';

export default function ResetPasswordPage() {
  const navigate = useNavigate();
  const { refreshUser } = useAuth();
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [hasRecoverySession, setHasRecoverySession] = useState(false);
  const [checking, setChecking] = useState(true);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function checkSession() {
      if (!supabase) {
        if (active) setChecking(false);
        return;
      }
      const { data } = await supabase.auth.getSession();
      if (active && data.session) {
        setHasRecoverySession(true);
      }
      if (active) setChecking(false);
    }

    void checkSession();

    const listener = supabase?.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if ((event === 'PASSWORD_RECOVERY' || event === 'SIGNED_IN') && session) {
        setHasRecoverySession(true);
        setChecking(false);
      }
    });

    return () => {
      active = false;
      listener?.data.subscription.unsubscribe();
      if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError('');

    if (password.length < 8) {
      setError('La contraseña debe tener al menos 8 caracteres.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Las contraseñas no coinciden.');
      return;
    }

    setLoading(true);
    try {
      await authService.updatePassword(password);
      await refreshUser().catch(() => null);
      setDone(true);
      redirectTimerRef.current = setTimeout(() => navigate('/', { replace: true }), 1800);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo actualizar la contraseña.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 relative overflow-hidden">
      <SpectacularBackground />
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md"
      >
        <div className="glass-panel p-8">
          <div className="text-center mb-6">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-gradient-to-br from-primary-500 to-secondary-500 flex items-center justify-center text-white shadow-lg mb-4">
              <KeyRound className="w-7 h-7" />
            </div>
            <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
              Nueva Contraseña
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Elige una contraseña segura para tu cuenta
            </p>
          </div>

          {checking ? (
            <div className="flex justify-center py-8">
              <div className="w-8 h-8 border-2 border-primary-500/30 border-t-primary-500 rounded-full animate-spin" />
            </div>
          ) : done ? (
            <div className="space-y-4 text-center py-2">
              <div className="mx-auto w-14 h-14 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <p className="text-sm text-slate-700 dark:text-slate-200">
                ¡Contraseña actualizada correctamente! Redirigiendo a tu espacio familiar...
              </p>
              <Link to="/" className="btn-primary inline-flex items-center justify-center w-full">
                Ir al Inicio
              </Link>
            </div>
          ) : !hasRecoverySession ? (
            <div className="space-y-4 text-center py-2">
              <div className="mx-auto w-14 h-14 rounded-2xl bg-amber-500/15 text-amber-500 flex items-center justify-center">
                <AlertTriangle className="w-7 h-7" />
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                El enlace de recuperación no es válido o ya expiró. Solicita uno nuevo desde el
                inicio de sesión.
              </p>
              <Link
                to="/login"
                className="btn-primary inline-flex items-center justify-center w-full"
              >
                Volver a Iniciar Sesión
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div
                  role="alert"
                  className="p-3.5 bg-red-500/10 border border-red-500/40 rounded-xl text-red-600 dark:text-red-400 text-sm"
                >
                  {error}
                </div>
              )}

              <div>
                <label
                  htmlFor="new-password"
                  className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Nueva contraseña
                </label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    id="new-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="input-field pl-9 pr-10"
                    placeholder="Mínimo 8 caracteres"
                    minLength={8}
                    required
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-primary-500"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="confirm-new-password"
                  className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Confirmar contraseña
                </label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    id="confirm-new-password"
                    type={showConfirm ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="input-field pl-9 pr-10"
                    placeholder="Repetir contraseña"
                    minLength={8}
                    required
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirm((v) => !v)}
                    aria-label={showConfirm ? 'Ocultar confirmación' : 'Ver confirmación'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-primary-500"
                  >
                    {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="btn-primary w-full flex items-center justify-center gap-2"
              >
                {loading ? (
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  'Guardar nueva contraseña'
                )}
              </button>
            </form>
          )}
        </div>
      </motion.div>
    </div>
  );
}
