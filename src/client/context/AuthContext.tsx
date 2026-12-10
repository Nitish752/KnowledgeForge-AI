import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { PermissionAction } from '../../shared/constants/rbac.ts';
import type { Organization, Role, TenantContext, Workspace } from '../../shared/types/domain.ts';
import { apiFetch, setAuthToken } from '../api/client.ts';

export interface DemoPersonaDto {
  userId: string;
  email: string;
  displayName: string;
  title: string;
  organizationId: string;
  organizationName: string;
  workspaceId: string;
  role: Role;
  description: string;
}

interface AuthState {
  isAuthenticated: boolean;
  isLoading: boolean;
  context: TenantContext | null;
  permissions: PermissionAction[];
  organization: Organization | null;
  workspaces: Workspace[];
  personas: DemoPersonaDto[];
  route: string;
  navigate: (to: string) => void;
  loginAsPersona: (email: string, organizationId?: string, workspaceId?: string) => Promise<void>;
  switchWorkspace: (workspaceId: string) => Promise<void>;
  logout: () => Promise<void>;
  can: (action: PermissionAction) => boolean;
  refreshMe: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [route, setRoute] = useState<string>(() => window.location.pathname || '/');
  const [isLoading, setIsLoading] = useState(true);
  const [context, setContext] = useState<TenantContext | null>(null);
  const [permissions, setPermissions] = useState<PermissionAction[]>([]);
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [personas, setPersonas] = useState<DemoPersonaDto[]>([]);

  const navigate = useCallback((to: string) => {
    if (window.location.pathname !== to) {
      window.history.pushState({}, '', to);
    }
    setRoute(to);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  useEffect(() => {
    const onPop = () => setRoute(window.location.pathname || '/');
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiFetch<{ personas: DemoPersonaDto[] }>('/auth/personas');
        if (active) setPersonas(res.data.personas);
      } catch {
        // Handled cleanly in UI
      } finally {
        if (active) setIsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const refreshMe = useCallback(async () => {
    const res = await apiFetch<{
      context: TenantContext;
      permissions: PermissionAction[];
      organization: Organization;
      workspaces: Workspace[];
    }>('/auth/me');
    setContext(res.data.context);
    setPermissions(res.data.permissions);
    setOrganization(res.data.organization);
    setWorkspaces(res.data.workspaces);
  }, []);

  const loginAsPersona = useCallback(
    async (email: string, organizationId?: string, workspaceId?: string) => {
      const res = await apiFetch<{
        token: string;
        context: TenantContext;
        permissions: PermissionAction[];
        organization: Organization;
        workspaces: Workspace[];
      }>('/auth/session', {
        method: 'POST',
        body: { email, organizationId, workspaceId },
      });
      setAuthToken(res.data.token);
      setContext(res.data.context);
      setPermissions(res.data.permissions);
      setOrganization(res.data.organization);
      setWorkspaces(res.data.workspaces);
    },
    [],
  );

  const switchWorkspace = useCallback(async (workspaceId: string) => {
    const res = await apiFetch<{
      context: TenantContext;
      permissions: PermissionAction[];
    }>('/auth/switch-workspace', {
      method: 'POST',
      body: { workspaceId },
    });
    setContext(res.data.context);
    setPermissions(res.data.permissions);
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network errors on logout
    }
    setAuthToken(null);
    setContext(null);
    setPermissions([]);
    setOrganization(null);
    setWorkspaces([]);
    navigate('/auth');
  }, [navigate]);

  const can = useCallback(
    (action: PermissionAction) => permissions.includes(action),
    [permissions],
  );

  return (
    <AuthContext.Provider
      value={{
        isAuthenticated: Boolean(context),
        isLoading,
        context,
        permissions,
        organization,
        workspaces,
        personas,
        route,
        navigate,
        loginAsPersona,
        switchWorkspace,
        logout,
        can,
        refreshMe,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
