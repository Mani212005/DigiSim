/**
 * @file useAuth.tsx
 * @description Auth context for the DigiSim frontend. Session state lives in an
 * httpOnly cookie set by the server. This hook mirrors the signed-in user, or a guest
 * when there is none, and says whether the sign-in card is open. Passwords are hashed
 * here, in the browser, and never sent.
 */

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { API_URL } from '../apiUrl';
import { PASSWORD_ITERATIONS, derivePasswordKey, newSalt } from '../logic/passwordKey';
import type { ApiErrorResponse, AuthResponse, AuthUser } from '../types/api';
import type { AuthContextValue } from '../types';

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: false,
  isGuest: false,
  signInOpen: false,
  openSignIn: () => {},
  closeSignIn: () => {},
  login: async () => {},
  signup: async () => {},
  logout: async () => {},
});

/**
 * POST JSON to an auth endpoint and return the parsed body.
 * @param path - Endpoint path (e.g. '/auth/login')
 * @param body - Optional JSON payload
 * @returns Parsed response body typed as T
 * @throws Error with the server's message on non-2xx responses
 */
async function authRequest<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = (await response.json().catch(() => ({}))) as T & Partial<ApiErrorResponse>;
  if (!response.ok) {
    throw new Error(payload.error || `Request failed (${response.status})`);
  }
  return payload;
}

/**
 * Provider that restores the session on mount and exposes auth actions.
 * @param props - Subtree to provide auth to
 * @returns Provider-wrapped children
 */
export function AuthProvider({ children }: { children: React.ReactNode }): React.ReactElement {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [signInOpen, setSignInOpen] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    /** Ask the server who the session cookie belongs to, if there is one. */
    const restore = async (): Promise<void> => {
      try {
        const response = await fetch(`${API_URL}/auth/me`, { credentials: 'include' });
        if (response.ok) {
          const payload = (await response.json()) as AuthResponse;
          if (!payload.user.guest) setUser(payload.user);
        }
      } catch {
        // Server unreachable: carry on as a guest. The simulator runs in the browser.
      } finally {
        setLoading(false);
      }
    };
    restore();
  }, []);

  const login = useCallback(async (email: string, password: string): Promise<void> => {
    const { salt, iterations } = await authRequest<{ salt: string; iterations: number }>(
      '/auth/challenge',
      { email }
    );
    const passwordKey = await derivePasswordKey(password, salt, iterations);
    const payload = await authRequest<AuthResponse>('/auth/login', { email, passwordKey });
    setUser(payload.user);
    setSignInOpen(false);
  }, []);

  const signup = useCallback(async (email: string, password: string): Promise<void> => {
    const salt = newSalt();
    const passwordKey = await derivePasswordKey(password, salt, PASSWORD_ITERATIONS);
    const payload = await authRequest<AuthResponse>('/auth/signup', {
      email,
      salt,
      iterations: PASSWORD_ITERATIONS,
      passwordKey,
    });
    setUser(payload.user);
    setSignInOpen(false);
  }, []);

  const logout = useCallback(async (): Promise<void> => {
    // A failure must be seen: the person would leave believing they are signed out.
    await authRequest('/auth/logout');
    setUser(null);
  }, []);

  const openSignIn = useCallback(() => setSignInOpen(true), []);
  const closeSignIn = useCallback(() => setSignInOpen(false), []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isGuest: !loading && !user,
        signInOpen,
        openSignIn,
        closeSignIn,
        login,
        signup,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

/**
 * Access the auth context.
 * @returns Auth state and actions
 */
export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
