/**
 * @file useProjects.ts
 * @description Typed client for the backend /projects endpoints (login-only project
 * folders). Mirrors the authRequest pattern in useAuth: every call sends the
 * httpOnly session cookie and surfaces the server's error message on failure.
 */

import { useMemo } from 'react';
import { API_URL } from '../apiUrl';
import type {
  ApiErrorResponse,
  ProjectFolder,
  ProjectListResponse,
  ProjectPatch,
  ProjectsApi,
  ProjectWithState,
} from '../types';

/** Identifies this page to the server, so its own saves are never mistaken for someone else's. */
const WRITER = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
  byte.toString(16).padStart(2, '0')
).join('');

/** A failed request, with the HTTP status so callers can tell causes apart. */
export class ProjectRequestError extends Error {
  /**
   * @param message - Message from the server
   * @param status - HTTP status
   * @param project - On a conflicting save (409), the project as it is now
   */
  constructor(
    message: string,
    readonly status: number,
    readonly project?: ProjectFolder
  ) {
    super(message);
  }
}

/**
 * Send a JSON request to a /projects endpoint and return the parsed body.
 * @param path - Endpoint path (e.g. '/projects/3')
 * @param method - HTTP method
 * @param body - Optional JSON payload
 * @param keepalive - Keep the request alive across page unload (final flush)
 * @returns Parsed response body typed as T
 * @throws ProjectRequestError with the server's message on non-2xx responses
 */
async function projectRequest<T>(
  path: string,
  method: string,
  body?: unknown,
  keepalive = false
): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    method,
    credentials: 'include',
    keepalive,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = (await response.json().catch(() => ({}))) as T &
    Partial<ApiErrorResponse> & { project?: ProjectFolder };
  if (!response.ok) {
    throw new ProjectRequestError(
      payload.error || `Request failed (${response.status})`,
      response.status,
      payload.project
    );
  }
  return payload;
}

/**
 * Access a stable, typed /projects API client.
 * @returns Memoized project CRUD functions
 */
export function useProjects(): ProjectsApi {
  return useMemo<ProjectsApi>(
    () => ({
      list: async () =>
        (await projectRequest<ProjectListResponse>('/projects', 'GET')).projects,
      create: (name, description, state) =>
        projectRequest<ProjectFolder>('/projects', 'POST', { name, description, state }),
      get: (id: number) => projectRequest<ProjectWithState>(`/projects/${id}`, 'GET'),
      update: (id: number, patch: ProjectPatch, keepalive = false) =>
        projectRequest<ProjectFolder>(`/projects/${id}`, 'PUT', { ...patch, writer: WRITER }, keepalive),
      remove: async (id: number) => {
        await projectRequest<{ ok: boolean }>(`/projects/${id}`, 'DELETE');
      },
    }),
    []
  );
}
