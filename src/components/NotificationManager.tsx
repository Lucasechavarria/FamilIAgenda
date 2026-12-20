import React, { useState, useEffect } from 'react';
import { Bell, BellOff, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { notificationService } from '../services/api';

const VAPID_PUBLIC_KEY = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined)?.trim();

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export const NotificationManager: React.FC = () => {
  const [permissionState, setPermissionState] = useState<NotificationPermission>('default');
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setPermissionState(Notification.permission);
    }
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window) {
      void navigator.serviceWorker.ready
        .then((reg) => reg.pushManager.getSubscription())
        .then((sub) => setIsSubscribed(Boolean(sub)))
        .catch(() => {
          // Silencioso si el SW aún no está disponible
        });
    }
  }, []);

  const handleToggleNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      toast('Tu navegador no soporta notificaciones.');
      return;
    }

    setLoading(true);
    try {
      // Si ya existe una suscripción Push activa, permitir desuscribirse
      if (isSubscribed && 'serviceWorker' in navigator && 'PushManager' in window) {
        const registration = await navigator.serviceWorker.ready;
        const existingSub = await registration.pushManager.getSubscription();
        if (existingSub) {
          const endpoint = existingSub.endpoint;
          await existingSub.unsubscribe();
          await notificationService.unsubscribe(endpoint).catch(() => {});
          setIsSubscribed(false);
          toast.success('Notificaciones Push desactivadas');
          return;
        }
        setIsSubscribed(false);
      }

      const permission = await Notification.requestPermission();
      setPermissionState(permission);
      if (permission !== 'granted') return;

      // Fallback limpio: solo intenta PushManager si existe una VAPID key real configurada
      if (VAPID_PUBLIC_KEY && 'serviceWorker' in navigator && 'PushManager' in window) {
        const registration = await navigator.serviceWorker.ready;
        const subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
        });
        await notificationService.subscribe({
          endpoint: subscription.endpoint,
          subscription: subscription.toJSON() as Record<string, unknown>,
          device_type: 'web',
          device_info: navigator.userAgent.slice(0, 200),
        });
        setIsSubscribed(true);
        toast.success('Notificaciones Push activadas');
      } else {
        toast.success('Alertas del navegador activadas');
      }
    } catch (error) {
      console.error('Error gestionando notificaciones:', error);
      toast.error('No se pudieron actualizar las notificaciones Push.');
    } finally {
      setLoading(false);
    }
  };

  if (permissionState === 'denied') {
    return (
      <button
        type="button"
        disabled
        title="Notificaciones bloqueadas en el navegador"
        className="w-8 h-8 flex items-center justify-center rounded-lg bg-slate-200 dark:bg-white/5 text-slate-400 cursor-not-allowed"
      >
        <BellOff size={16} />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleToggleNotifications}
      disabled={loading}
      title={
        isSubscribed
          ? 'Notificaciones Push activas (clic para desactivar)'
          : permissionState === 'granted'
            ? 'Alertas activas'
            : 'Activar alertas'
      }
      aria-label={isSubscribed ? 'Desactivar notificaciones Push' : 'Configurar notificaciones'}
      className={`relative w-8 h-8 flex items-center justify-center rounded-lg transition-colors ${
        permissionState === 'granted'
          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
          : 'text-slate-500 hover:bg-primary-500/15 hover:text-primary-500'
      }`}
    >
      {loading ? <Loader2 size={16} className="animate-spin" /> : <Bell size={16} />}
      {permissionState === 'granted' && (
        <span className="absolute top-1 right-1 w-2 h-2 bg-emerald-500 rounded-full" />
      )}
    </button>
  );
};
