import { supabase } from '../lib/supabase';

export interface LoginData {
  email: string;
  password: string;
}

export interface RegisterData {
  email: string;
  password: string;
  full_name: string;
}

function translateAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return 'Email o contraseña incorrectos.';
  }
  if (lower.includes('user already registered')) {
    return 'Ya existe una cuenta con ese correo electrónico.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Por favor confirma tu correo electrónico antes de iniciar sesión.';
  }
  if (lower.includes('password should be at least')) {
    return 'La contraseña debe tener al menos 8 caracteres.';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Demasiados intentos. Espera unos minutos e intenta nuevamente.';
  }
  if (lower.includes('weak password') || lower.includes('password is known to be weak')) {
    return 'La contraseña elegida es demasiado débil. Usa una combinación más segura.';
  }
  if (lower.includes('different from the old password') || lower.includes('same password')) {
    return 'La nueva contraseña debe ser diferente a la anterior.';
  }
  if (lower.includes('failed to fetch') || lower.includes('network')) {
    return 'No se pudo conectar con el servidor. Verifica tu conexión a internet.';
  }
  return message;
}

export const authService = {
  async login({ email, password }: LoginData) {
    if (!supabase) {
      throw new Error(
        'Falta configurar VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY en el entorno.'
      );
    }
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
    if (error) throw new Error(translateAuthError(error.message));
    return data;
  },

  async register({ email, password, full_name }: RegisterData) {
    if (!supabase) {
      throw new Error(
        'Falta configurar VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY en el entorno.'
      );
    }
    const { data, error } = await supabase.auth.signUp({
      email: email.trim().toLowerCase(),
      password,
      options: {
        data: {
          full_name: full_name.trim(),
        },
      },
    });
    if (error) throw new Error(translateAuthError(error.message));
    return data;
  },

  async resetPassword(email: string) {
    if (!supabase) {
      throw new Error(
        'Falta configurar VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY en el entorno.'
      );
    }
    const redirectTo =
      typeof window !== 'undefined' ? `${window.location.origin}/reset-password` : undefined;
    const { error } = await supabase.auth.resetPasswordForEmail(
      email.trim().toLowerCase(),
      redirectTo ? { redirectTo } : undefined
    );
    if (error) throw new Error(translateAuthError(error.message));
  },

  async updatePassword(password: string) {
    if (!supabase) {
      throw new Error(
        'Falta configurar VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY en el entorno.'
      );
    }
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw new Error(translateAuthError(error.message));
  },

  async logout() {
    if (!supabase) return;
    await supabase.auth.signOut();
  },

  async getSession() {
    if (!supabase) return null;
    const { data } = await supabase.auth.getSession();
    return data.session;
  },
};
