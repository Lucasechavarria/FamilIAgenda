import { useMemo } from 'react';
import { motion, useReducedMotion } from 'framer-motion';

function seededRand(seed: number): number {
  const x = Math.sin(seed * 9301 + 49297) * 233280;
  return x - Math.floor(x);
}

/**
 * Fondo cósmico animado optimizado:
 * - Memoizado con semillas deterministas (cero saltos al re-renderizar / tipear).
 * - Respeta `prefers-reduced-motion`.
 * - Menos capas blur para mantener 60fps en móvil y desktop.
 */
export default function SpectacularBackground() {
  const reducedMotion = useReducedMotion();

  const shapes = useMemo(
    () =>
      Array.from({ length: 8 }, (_, i) => {
        const types = ['square', 'circle', 'triangle'] as const;
        return {
          id: i,
          shape: types[i % 3],
          size: 48 + seededRand(i + 1) * 72,
          left: seededRand(i + 11) * 92,
          top: seededRand(i + 21) * 92,
          driftX: seededRand(i + 31) * 40 - 20,
          duration: 22 + seededRand(i + 41) * 12,
          delay: seededRand(i + 51) * 4,
        };
      }),
    []
  );

  const particles = useMemo(
    () =>
      Array.from({ length: 24 }, (_, i) => ({
        id: i,
        left: seededRand(i + 101) * 100,
        top: seededRand(i + 121) * 100,
        size: 2 + seededRand(i + 141) * 3,
        color:
          i % 3 === 0
            ? 'var(--color-primary-400)'
            : i % 3 === 1
              ? 'var(--color-secondary-400)'
              : 'var(--color-accent-400)',
        driftY: -40 - seededRand(i + 161) * 60,
        duration: 6 + seededRand(i + 181) * 5,
        delay: seededRand(i + 201) * 4,
      })),
    []
  );

  return (
    <div className="fixed inset-0 -z-10 overflow-hidden bg-background pointer-events-none">
      {/* Capa base gradiente */}
      <div className="absolute inset-0 bg-gradient-to-br from-primary-500/10 via-background to-secondary-500/10 dark:from-slate-950 dark:via-accent-950/50 dark:to-slate-950" />

      {/* Mesh de color animado */}
      <motion.div
        className="absolute -top-1/3 -left-1/4 w-[70vw] h-[70vw] max-w-[760px] max-h-[760px] rounded-full blur-3xl bg-primary-500/20"
        animate={
          reducedMotion
            ? undefined
            : { x: [0, 80, 0], y: [0, 50, 0], scale: [1, 1.15, 1] }
        }
        transition={{ duration: 24, repeat: Infinity, ease: 'easeInOut' }}
      />
      <motion.div
        className="absolute -bottom-1/3 -right-1/4 w-[65vw] h-[65vw] max-w-[720px] max-h-[720px] rounded-full blur-3xl bg-secondary-500/20"
        animate={
          reducedMotion
            ? undefined
            : { x: [0, -70, 0], y: [0, -40, 0], scale: [1, 1.2, 1] }
        }
        transition={{ duration: 28, repeat: Infinity, ease: 'easeInOut', delay: 2 }}
      />

      {/* Formas geométricas deterministas */}
      {shapes.map((s) => (
        <motion.div
          key={`shape-${s.id}`}
          className={`absolute border border-slate-400/15 dark:border-white/10 bg-gradient-to-br from-primary-500/10 to-secondary-500/10 ${
            s.shape === 'circle' ? 'rounded-full' : s.shape === 'square' ? 'rounded-xl' : ''
          }`}
          style={{
            left: `${s.left}%`,
            top: `${s.top}%`,
            width: s.size,
            height: s.size,
            ...(s.shape === 'triangle'
              ? { clipPath: 'polygon(50% 0%, 0% 100%, 100% 100%)' }
              : {}),
          }}
          animate={
            reducedMotion
              ? undefined
              : {
                  y: [0, -45, 0],
                  x: [0, s.driftX, 0],
                  rotate: [0, 180, 360],
                }
          }
          transition={{
            duration: s.duration,
            repeat: Infinity,
            delay: s.delay,
            ease: 'easeInOut',
          }}
        />
      ))}

      {/* Partículas deterministas */}
      {particles.map((p) => (
        <motion.div
          key={`particle-${p.id}`}
          className="absolute rounded-full"
          style={{
            left: `${p.left}%`,
            top: `${p.top}%`,
            width: p.size,
            height: p.size,
            backgroundColor: p.color,
            boxShadow: `0 0 12px ${p.color}`,
          }}
          animate={
            reducedMotion
              ? { opacity: 0.45 }
              : { y: [0, p.driftY, 0], opacity: [0.15, 0.9, 0.15] }
          }
          transition={{
            duration: p.duration,
            repeat: Infinity,
            delay: p.delay,
            ease: 'easeInOut',
          }}
        />
      ))}

      {/* Rejilla sutil */}
      <div
        className="absolute inset-0 opacity-[0.06] dark:opacity-[0.08]"
        style={{
          backgroundImage:
            'linear-gradient(currentColor 1px, transparent 1px), linear-gradient(90deg, currentColor 1px, transparent 1px)',
          backgroundSize: '48px 48px',
        }}
      />
    </div>
  );
}
