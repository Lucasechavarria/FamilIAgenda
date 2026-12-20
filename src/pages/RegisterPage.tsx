import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Mail, Lock, User, Users, Key, UserPlus, Eye, EyeOff, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { familyService, extractApiError } from '../services/api';
import { isSupabaseConfigured } from '../lib/supabase';
import SpectacularBackground from '../components/SpectacularBackground';

export default function RegisterPage() {
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [createFamily, setCreateFamily] = useState(true);
  const [familyName, setFamilyName] = useState('');
  const [invitationCode, setInvitationCode] = useState('');
  const [error, setError] = useState('');
  const [confirmationMsg, setConfirmationMsg] = useState('');
  const [accountCreated, setAccountCreated] = useState(false);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const { user, isAuthenticated, isLoading, register, refreshUser, logout } = useAuth();

  // Si ya inició sesión y tiene familia, volver al inicio
  useEffect(() => {
    if (!isLoading && isAuthenticated && user?.family_id) {
      navigate('/', { replace: true });
    } else if (!isLoading && isAuthenticated && user && !user.family_id) {
      setAccountCreated(true);
    }
  }, [isLoading, isAuthenticated, user, navigate]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError('');
    setConfirmationMsg('');

    if (!accountCreated) {
      if (password.length < 8) {
        setError('La contraseña debe tener al menos 8 caracteres.');
        return;
      }

      if (password !== confirmPassword) {
        setError('Las contraseñas no coinciden.');
        return;
      }
    }

    if (createFamily && familyName.trim().length < 2) {
      setError('Ingresa un nombre válido para tu familia.');
      return;
    }

    const normalizedCode = invitationCode.trim().toUpperCase();
    if (!createFamily && normalizedCode.length !== 8) {
      setError('El código de invitación debe tener exactamente 8 caracteres.');
      return;
    }

    setLoading(true);
    try {
      if (!accountCreated) {
        const result = await register({
          email,
          full_name: fullName,
          password,
        });

        if (result.needsEmailConfirmation) {
          setConfirmationMsg(
            '¡Cuenta creada! Revisa tu correo para confirmarla. Luego inicia sesión para crear o unirte a tu familia.'
          );
          return;
        }

        // La cuenta ya existe en Supabase Auth: evitar volver a llamar signUp si falla la familia
        setAccountCreated(true);
      }

      if (createFamily) {
        await familyService.createFamily(familyName.trim());
      } else {
        await familyService.joinFamily(normalizedCode);
      }

      await refreshUser();
      navigate('/');
    } catch (err) {
      setError(extractApiError(err, 'Error al registrarse'));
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
        className="w-full max-w-md my-6"
      >
        <div className="glass-panel p-8">
          <div className="text-center mb-6">
            <h1 className="text-3xl font-display font-bold bg-gradient-to-r from-secondary-500 to-accent-500 bg-clip-text text-transparent">
              Crear Cuenta
            </h1>
            <p className="text-slate-500 dark:text-slate-400 mt-1">
              Únete a FamilIAgenda
            </p>
          </div>

          {confirmationMsg ? (
            <div className="space-y-4 text-center py-4">
              <div className="mx-auto w-14 h-14 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                {confirmationMsg}
              </p>
              <Link to="/login" className="btn-primary inline-flex items-center justify-center w-full">
                Ir a Iniciar Sesión
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <motion.div
                  initial={{ opacity: 0, x: -12 }}
                  animate={{ opacity: 1, x: 0 }}
                  className="p-3.5 bg-red-500/10 border border-red-500/40 rounded-xl text-red-600 dark:text-red-400 text-sm"
                >
                  {error}
                </motion.div>
              )}

              {accountCreated && (
                <div className="p-3.5 bg-primary-500/10 border border-primary-500/35 rounded-xl text-primary-700 dark:text-primary-300 text-xs">
                  Tu cuenta ya fue creada e iniciaste sesión. Solo falta crear o unirte a tu familia para continuar.
                </div>
              )}

              {!accountCreated && (
                <>
                  <div>
                    <label
                      htmlFor="register-full-name"
                      className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Nombre Completo
                    </label>
                    <div className="relative">
                      <User className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                      <input
                        id="register-full-name"
                        type="text"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="input-field pl-10"
                        placeholder="Juan Pérez"
                        required
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="register-email"
                      className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Email
                    </label>
                    <div className="relative">
                      <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                      <input
                        id="register-email"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="input-field pl-10"
                        placeholder="tu@email.com"
                        required
                        autoComplete="email"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="register-password"
                        className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        Contraseña
                      </label>
                      <div className="relative">
                        <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                        <input
                          id="register-password"
                          type={showPassword ? 'text' : 'password'}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          className="input-field pl-9 pr-9 text-sm"
                          placeholder="Mín. 8 chars"
                          required
                          minLength={8}
                          autoComplete="new-password"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          aria-label={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-primary-500"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="register-confirm-password"
                        className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        Confirmar
                      </label>
                      <div className="relative">
                        <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                        <input
                          id="register-confirm-password"
                          type={showConfirmPassword ? 'text' : 'password'}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          className="input-field pl-9 pr-9 text-sm"
                          placeholder="Repetir"
                          required
                          minLength={8}
                          autoComplete="new-password"
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                          aria-label={
                            showConfirmPassword
                              ? 'Ocultar confirmación de contraseña'
                              : 'Ver confirmación de contraseña'
                          }
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-primary-500"
                        >
                          {showConfirmPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                </>
              )}

              <div className="space-y-3 pt-3 border-t border-slate-200 dark:border-white/10">
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setCreateFamily(true)}
                    className={`py-2.5 px-3 rounded-xl font-medium text-sm transition-all flex flex-col items-center gap-1 ${
                      createFamily
                        ? 'bg-primary-500/15 border-2 border-primary-500 text-primary-600 dark:text-primary-300'
                        : 'bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <Users className="w-4 h-4" />
                    Crear Familia
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreateFamily(false)}
                    className={`py-2.5 px-3 rounded-xl font-medium text-sm transition-all flex flex-col items-center gap-1 ${
                      !createFamily
                        ? 'bg-secondary-500/15 border-2 border-secondary-500 text-secondary-600 dark:text-secondary-300'
                        : 'bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <Key className="w-4 h-4" />
                    Unirse
                  </button>
                </div>

                {createFamily ? (
                  <div>
                    <label
                      htmlFor="register-family-name"
                      className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Nombre de la Familia
                    </label>
                    <input
                      id="register-family-name"
                      type="text"
                      value={familyName}
                      onChange={(e) => setFamilyName(e.target.value)}
                      className="input-field"
                      placeholder="Familia Pérez"
                      required
                    />
                  </div>
                ) : (
                  <div>
                    <label
                      htmlFor="register-invitation-code"
                      className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Código de Invitación (8 caracteres)
                    </label>
                    <input
                      id="register-invitation-code"
                      type="text"
                      value={invitationCode}
                      onChange={(e) =>
                        setInvitationCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                      }
                      className="input-field font-mono tracking-[0.2em] text-center uppercase"
                      placeholder="ABCD2345"
                      required
                      maxLength={8}
                      minLength={8}
                    />
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={loading || !isSupabaseConfigured}
                className="btn-primary w-full flex items-center justify-center gap-2 mt-2"
              >
                {loading ? (
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  <>
                    <UserPlus className="w-5 h-5" />
                    {accountCreated ? 'Completar Familia' : 'Crear Cuenta'}
                  </>
                )}
              </button>

              {accountCreated && (
                <div className="flex flex-col sm:flex-row gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => navigate('/')}
                    className="btn-secondary flex-1 py-2 text-xs"
                  >
                    Continuar sin familia por ahora
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void logout().then(() => navigate('/login', { replace: true }));
                    }}
                    className="px-4 py-2 rounded-xl text-xs font-semibold text-red-500 hover:bg-red-500/10 border border-red-500/20 transition-colors"
                  >
                    Cerrar sesión
                  </button>
                </div>
              )}
            </form>
          )}

          <div className="mt-6 text-center text-sm text-slate-500 dark:text-slate-400">
            ¿Ya tienes cuenta?{' '}
            <Link
              to="/login"
              className="text-secondary-600 dark:text-secondary-400 font-semibold hover:underline"
            >
              Inicia sesión
            </Link>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
