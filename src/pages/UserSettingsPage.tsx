import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Palette, Save, ArrowLeft, Calendar as CalendarIcon, Sun, Moon, Volume2, VolumeX } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { ColorPicker } from '../components/ColorPicker';
import { profileService, extractApiError } from '../services/api';
import { UXFeedback } from '../lib/UXInteractions';
import type { AccentTheme, ColorMode, KanbanLayout } from '../types';
import SpectacularBackground from '../components/SpectacularBackground';

const THEMES: Array<{ id: AccentTheme; name: string; colors: string[]; desc: string }> = [
  { id: 'space', name: 'Espacio', colors: ['#06b6d4', '#d946ef'], desc: 'Cian y magenta cósmico' },
  { id: 'ocean', name: 'Océano', colors: ['#0a9396', '#10b981'], desc: 'Calma y frescura marina' },
  { id: 'sunset', name: 'Atardecer', colors: ['#f43f5e', '#fbbf24'], desc: 'Cálido, vibrante y solar' },
];

export const UserSettingsPage: React.FC = () => {
  const { user, refreshUser } = useAuth();
  const { colorMode, accentTheme, setAccentTheme, setColorMode } = useTheme();
  const navigate = useNavigate();

  const initialPrefsRef = useRef<{ theme: AccentTheme; color_mode: ColorMode }>({
    theme: user?.theme ?? accentTheme,
    color_mode: user?.color_mode ?? colorMode,
  });
  const savedRef = useRef(false);

  const [fullName, setFullName] = useState(user?.full_name ?? '');
  const [userColor, setUserColor] = useState(user?.color ?? '#06b6d4');
  const [kanbanLayout, setKanbanLayout] = useState<KanbanLayout>(user?.kanban_layout ?? 'sidebar');
  const [appTheme, setAppTheme] = useState<AccentTheme>(user?.theme ?? accentTheme);
  const [selectedMode, setSelectedMode] = useState<ColorMode>(user?.color_mode ?? colorMode);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => !UXFeedback.isMuted());
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (user) {
      setFullName(user.full_name);
      setUserColor(user.color);
      setKanbanLayout(user.kanban_layout);
      setAppTheme(user.theme);
      setSelectedMode(user.color_mode);
      initialPrefsRef.current = {
        theme: user.theme,
        color_mode: user.color_mode,
      };
    }
  }, [user]);

  const restoreUnsavedPrefs = useCallback(() => {
    if (!savedRef.current) {
      setAccentTheme(initialPrefsRef.current.theme);
      setColorMode(initialPrefsRef.current.color_mode);
    }
  }, [setAccentTheme, setColorMode]);

  useEffect(() => {
    return () => {
      if (!savedRef.current) {
        setAccentTheme(initialPrefsRef.current.theme);
        setColorMode(initialPrefsRef.current.color_mode);
      }
    };
  }, [setAccentTheme, setColorMode]);

  const handleBack = () => {
    restoreUnsavedPrefs();
    navigate('/');
  };

  const handleSelectTheme = (id: AccentTheme) => {
    setAppTheme(id);
    setAccentTheme(id); // Vista previa inmediata
  };

  const handleSelectMode = (mode: ColorMode) => {
    setSelectedMode(mode);
    setColorMode(mode); // Vista previa inmediata
  };

  const handleSave = async () => {
    setLoading(true);
    try {
      await profileService.updateMe({
        full_name: fullName.trim() || undefined,
        color: userColor,
        kanban_layout: kanbanLayout,
        theme: appTheme,
        color_mode: selectedMode,
      });
      savedRef.current = true;
      initialPrefsRef.current = { theme: appTheme, color_mode: selectedMode };
      await refreshUser();
      toast.success('Configuración guardada');
    } catch (error) {
      toast.error(extractApiError(error, 'Error guardando configuración'));
    } finally {
      setLoading(false);
    }
  };

  const xpInLevel = (user?.points ?? 0) % 100;

  return (
    <div className="min-h-screen p-4 md:p-8 relative overflow-hidden">
      <SpectacularBackground />

      <div className="max-w-2xl mx-auto space-y-6 pb-8">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={handleBack}
            className="p-2 hover:bg-slate-200/70 dark:hover:bg-white/10 rounded-xl transition-colors"
            aria-label="Volver al inicio"
          >
            <ArrowLeft className="w-6 h-6 text-slate-700 dark:text-slate-200" />
          </button>
          <div>
            <h1 className="text-3xl font-display font-bold text-slate-900 dark:text-white">
              Perfil y Personalización
            </h1>
            <p className="text-slate-500 dark:text-slate-400 text-sm">
              Ajusta tu identidad, paleta de colores y diseño
            </p>
          </div>
        </div>

        {/* Tarjeta de usuario y gamificación */}
        <div className="glass-panel p-6 space-y-5">
          <div className="flex items-center gap-4">
            <div
              className="w-20 h-20 rounded-full flex items-center justify-center text-white text-2xl font-bold shadow-lg border-4 border-white/20 shrink-0"
              style={{ backgroundColor: userColor }}
            >
              {(fullName || user?.full_name || 'US').substring(0, 2).toUpperCase()}
            </div>
            <div className="flex-1 min-w-0">
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="input-field py-2 text-lg font-bold mb-2"
                placeholder="Tu nombre"
              />
              <div className="flex items-center flex-wrap gap-2">
                <span className="px-2.5 py-0.5 bg-primary-500/15 text-primary-600 dark:text-primary-300 rounded-full text-xs font-bold border border-primary-500/30">
                  Nivel {user?.level ?? 1}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400 italic">
                  "{user?.level_name || 'Aprendiz del Orden'}"
                </span>
              </div>
              <div className="w-full max-w-xs h-2 bg-slate-200 dark:bg-white/10 rounded-full mt-2.5 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-primary-500 to-secondary-500 transition-all duration-700"
                  style={{ width: `${xpInLevel}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-mono">
                {xpInLevel} / 100 XP para el próximo nivel ({user?.points ?? 0} XP totales)
              </p>
            </div>
          </div>
        </div>

        {/* Modo Claro / Oscuro */}
        <div className="glass-panel p-6 space-y-4">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Apariencia</h2>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => handleSelectMode('light')}
              className={`p-4 rounded-2xl border-2 transition-all flex items-center justify-center gap-2 font-semibold ${
                selectedMode === 'light'
                  ? 'border-primary-500 bg-primary-500/10 text-primary-600 dark:text-primary-300'
                  : 'border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-slate-600 dark:text-slate-300'
              }`}
            >
              <Sun className="w-5 h-5" />
              Modo Claro
            </button>
            <button
              type="button"
              onClick={() => handleSelectMode('dark')}
              className={`p-4 rounded-2xl border-2 transition-all flex items-center justify-center gap-2 font-semibold ${
                selectedMode === 'dark'
                  ? 'border-primary-500 bg-primary-500/10 text-primary-600 dark:text-primary-300'
                  : 'border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-slate-600 dark:text-slate-300'
              }`}
            >
              <Moon className="w-5 h-5" />
              Modo Oscuro
            </button>
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-slate-200/70 dark:border-white/10">
            <div className="flex items-center gap-3">
              {soundEnabled ? (
                <Volume2 className="w-5 h-5 text-primary-500" />
              ) : (
                <VolumeX className="w-5 h-5 text-slate-400" />
              )}
              <div>
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  Efectos de sonido
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Sonidos sutiles al completar tareas, eventos y recibir mensajes
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={soundEnabled}
              aria-label="Activar efectos de sonido"
              onClick={() => {
                const next = !soundEnabled;
                setSoundEnabled(next);
                UXFeedback.setMuted(!next);
                if (next) UXFeedback.playSound('pop');
              }}
              className={`relative w-14 h-7 rounded-full transition-colors ${
                soundEnabled ? 'bg-primary-500' : 'bg-slate-300 dark:bg-slate-600'
              }`}
            >
              <div
                className={`absolute top-1 w-5 h-5 bg-white rounded-full shadow-lg transition-transform ${
                  soundEnabled ? 'translate-x-8' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>

        {/* Tema Visual */}
        <div className="glass-panel p-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-accent-500/15 rounded-xl">
              <Palette className="w-5 h-5 text-accent-500" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">Paleta de Tema</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Cambia la atmósfera de tu aplicación al instante
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => handleSelectTheme(t.id)}
                className={`p-4 rounded-2xl border-2 transition-all text-left relative ${
                  appTheme === t.id
                    ? 'border-primary-500 bg-primary-500/10'
                    : 'border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 hover:border-primary-500/40'
                }`}
              >
                <div className="flex gap-1.5 mb-2.5">
                  {t.colors.map((c) => (
                    <div key={c} className="w-4 h-4 rounded-full" style={{ backgroundColor: c }} />
                  ))}
                </div>
                <span className="block text-sm font-bold text-slate-900 dark:text-white">
                  {t.name}
                </span>
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                  {t.desc}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Color Personal */}
        <div className="glass-panel p-6 space-y-4">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Color Personal</h2>
          <ColorPicker selectedColor={userColor} onSelectColor={setUserColor} />
          <div className="p-4 bg-slate-100 dark:bg-white/5 rounded-xl border border-slate-200 dark:border-white/10 space-y-2">
            <div
              className="p-2.5 rounded-lg text-white text-sm font-semibold shadow"
              style={{ backgroundColor: userColor }}
            >
              Evento asignado a ti
            </div>
            <div
              className="p-2.5 rounded-lg border-l-4 bg-white dark:bg-slate-800/80 text-sm text-slate-700 dark:text-slate-200"
              style={{ borderLeftColor: userColor }}
            >
              Tarea asignada a ti
            </div>
          </div>
        </div>

        {/* Layout Kanban */}
        <div className="glass-panel p-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-secondary-500/15 rounded-xl">
              <CalendarIcon className="w-5 h-5 text-secondary-500" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">Diseño del Kanban</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Elige dónde prefieres ver tus tareas del día
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setKanbanLayout('sidebar')}
              className={`p-4 rounded-2xl border-2 transition-all flex flex-col items-center gap-2 ${
                kanbanLayout === 'sidebar'
                  ? 'border-primary-500 bg-primary-500/10'
                  : 'border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5'
              }`}
            >
              <div className="w-full aspect-video bg-slate-300 dark:bg-slate-700 rounded-lg flex gap-1 p-1.5">
                <div className="flex-[3] bg-slate-200 dark:bg-slate-600 rounded" />
                <div className="flex-1 bg-primary-500/60 rounded" />
              </div>
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                Barra Lateral
              </span>
            </button>

            <button
              type="button"
              onClick={() => setKanbanLayout('top')}
              className={`p-4 rounded-2xl border-2 transition-all flex flex-col items-center gap-2 ${
                kanbanLayout === 'top'
                  ? 'border-primary-500 bg-primary-500/10'
                  : 'border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5'
              }`}
            >
              <div className="w-full aspect-video bg-slate-300 dark:bg-slate-700 rounded-lg flex flex-col gap-1 p-1.5">
                <div className="flex-1 bg-primary-500/60 rounded" />
                <div className="flex-[2] bg-slate-200 dark:bg-slate-600 rounded" />
              </div>
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                Sección Superior
              </span>
            </button>
          </div>
        </div>

        {/* Acciones */}
        <div className="flex gap-3">
          <button type="button" onClick={handleBack} className="btn-secondary flex-1">
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={loading}
            className="btn-primary flex-1 flex items-center justify-center gap-2"
          >
            {loading ? (
              <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            ) : (
              <>
                <Save className="w-4 h-4" />
                Guardar Cambios
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

export default UserSettingsPage;
