import { useState, useEffect, useCallback } from 'react';
import type {
  UserProfile,
  AccountSummary,
  OfflineProfile,
  AuthResult,
  OfflineProfileResult
} from '../../shared/types';

export function useAuth() {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [accounts, setAccounts] = useState<AccountSummary[]>([]);
  const [offlineProfiles, setOfflineProfiles] = useState<OfflineProfile[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [offlineLaunchMode, setOfflineLaunchMode] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const fetchAuthData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      // Check current profile
      if (window.api?.auth?.getProfile) {
        const user = await window.api.auth.getProfile();
        setProfile(user);
      }

      // Check all accounts
      if (window.api?.auth?.getAccounts) {
        const accs = await window.api.auth.getAccounts();
        setAccounts(accs || []);
      }

      // Check offline profiles
      if (window.api?.offline?.getAll) {
        const offlines = await window.api.offline.getAll();
        setOfflineProfiles(offlines || []);
      }
      if (window.api?.auth?.getOfflineMode) {
        setOfflineLaunchMode(await window.api.auth.getOfflineMode());
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al obtener estado de autenticación';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAuthData();
  }, [fetchAuthData]);

  const loginMicrosoft = useCallback(async (): Promise<AuthResult> => {
    setLoading(true);
    setError(null);
    try {
      if (!window.api?.auth?.login) {
        throw new Error('API de autenticación no disponible');
      }
      const res = await window.api.auth.login();
      if (res.success && res.profile) {
        setProfile(res.profile);
        await fetchAuthData();
      } else if (res.error) {
        setError(res.error);
      }
      return res;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error en inicio de sesión con Microsoft';
      setError(msg);
      return { success: false, error: msg };
    } finally {
      setLoading(false);
    }
  }, [fetchAuthData]);

  const logout = useCallback(async (accountId?: string): Promise<void> => {
    setLoading(true);
    try {
      if (window.api?.auth?.logout) {
        await window.api.auth.logout(accountId);
      }
      setProfile(null);
      await fetchAuthData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al cerrar sesión';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [fetchAuthData]);

  const createOfflineProfile = useCallback(
    async (username: string): Promise<OfflineProfileResult> => {
      setLoading(true);
      setError(null);
      try {
        if (!window.api?.offline?.create) {
          throw new Error('API de perfiles offline no disponible');
        }
        const res = await window.api.offline.create(username);
        if (res.success && res.profile) {
          await fetchAuthData();
        } else if (res.error) {
          setError(res.error);
        }
        return res;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Error al crear perfil offline';
        setError(msg);
        return { success: false, error: msg };
      } finally {
        setLoading(false);
      }
    },
    [fetchAuthData]
  );

  const deleteOfflineProfile = useCallback(
    async (id: string): Promise<boolean> => {
      setLoading(true);
      try {
        if (window.api?.offline?.delete) {
          const success = await window.api.offline.delete(id);
          if (success) {
            await fetchAuthData();
          }
          return success;
        }
        return false;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Error al eliminar perfil offline';
        setError(msg);
        return false;
      } finally {
        setLoading(false);
      }
    },
    [fetchAuthData]
  );

  const setOfflineMode = useCallback(async (enabled: boolean): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      if (!window.api?.auth?.setOfflineMode) throw new Error('El modo sin conexión no está disponible. Reinicia el launcher.');
      await window.api.auth.setOfflineMode(enabled);
      setOfflineLaunchMode(enabled);
      await fetchAuthData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'No se pudo cambiar el modo de conexión.';
      setError(msg);
      throw new Error(msg);
    } finally {
      setLoading(false);
    }
  }, [fetchAuthData]);

  return {
    profile,
    accounts,
    offlineProfiles,
    loading,
    offlineLaunchMode,
    error,
    loginMicrosoft,
    logout,
    createOfflineProfile,
    deleteOfflineProfile,
    setOfflineMode,
    refreshAuth: fetchAuthData
  };
}
