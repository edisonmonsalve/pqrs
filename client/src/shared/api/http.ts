import type { ApiErrorBody, ApiErrorCode } from '@pqr/shared';

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/v1';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ApiErrorCode | 'NETWORK_ERROR',
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

let accessToken: string | null = null;
let refreshPromise: Promise<boolean> | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

async function refreshAccessToken(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
        });

        if (!response.ok) {
          return false;
        }

        const payload = (await response.json()) as { data: { accessToken: string } };
        accessToken = payload.data.accessToken;
        return true;
      } catch {
        return false;
      }
    })().finally(() => {
      refreshPromise = null;
    });
  }

  return refreshPromise;
}

export async function tryRefreshSession(): Promise<boolean> {
  return refreshAccessToken();
}

interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
  retry = true,
): Promise<T> {
  const { body, headers: customHeaders, ...rest } = options;
  const headers = new Headers(customHeaders);

  if (body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (accessToken) {
    headers.set('Authorization', `Bearer ${accessToken}`);
  }

  let response: Response;

  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...rest,
      headers,
      credentials: 'include',
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'No se pudo conectar con el servidor');
  }

  if (response.status === 401 && retry && !path.startsWith('/auth/')) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      return apiRequest<T>(path, options, false);
    }
  }

  if (!response.ok) {
    let payload: ApiErrorBody | null;

    try {
      payload = (await response.json()) as ApiErrorBody;
    } catch {
      payload = null;
    }

    const fallbackCode: ApiErrorCode = response.status === 401 ? 'AUTH_REQUIRED' : 'INTERNAL_ERROR';

    throw new ApiError(
      response.status,
      payload?.error?.code ?? fallbackCode,
      payload?.error?.message ?? 'Ocurrió un error al comunicarse con el servidor',
      payload?.error?.details,
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

async function fetchAuthenticatedBinary(path: string, fallbackMessage: string): Promise<Response> {
  const attempt = async (): Promise<Response> => {
    const headers = new Headers();
    if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
    return fetch(`${API_BASE_URL}${path}`, { headers, credentials: 'include' });
  };

  let response: Response;
  try {
    response = await attempt();
    if (response.status === 401 && (await refreshAccessToken())) {
      response = await attempt();
    }
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'No se pudo conectar con el servidor');
  }

  if (!response.ok) {
    let payload: ApiErrorBody | null = null;
    try {
      payload = (await response.json()) as ApiErrorBody;
    } catch {
      // Sin cuerpo de error legible; se usa el mensaje por defecto.
    }
    throw new ApiError(
      response.status,
      payload?.error?.code ?? 'INTERNAL_ERROR',
      payload?.error?.message ?? fallbackMessage,
      payload?.error?.details,
    );
  }

  return response;
}

/** Sube un archivo como multipart/form-data autenticado y devuelve el JSON. */
export async function apiUpload<T>(
  path: string,
  formData: FormData,
  fallbackMessage = 'No se pudo subir el archivo',
): Promise<T> {
  const attempt = async (): Promise<Response> => {
    const headers = new Headers();
    if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
    return fetch(`${API_BASE_URL}${path}`, {
      method: 'POST',
      headers,
      credentials: 'include',
      body: formData,
    });
  };

  let response: Response;
  try {
    response = await attempt();
    if (response.status === 401 && (await refreshAccessToken())) {
      response = await attempt();
    }
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'No se pudo conectar con el servidor');
  }

  if (!response.ok) {
    let payload: ApiErrorBody | null = null;
    try {
      payload = (await response.json()) as ApiErrorBody;
    } catch {
      // Sin cuerpo de error legible; se usan los valores por defecto.
    }
    throw new ApiError(
      response.status,
      payload?.error?.code ?? 'INTERNAL_ERROR',
      payload?.error?.message ?? fallbackMessage,
      payload?.error?.details,
    );
  }

  return (await response.json()) as T;
}

/** Descarga un archivo binario autenticado y lo guarda con el nombre indicado. */
export async function apiDownload(path: string, filename: string): Promise<void> {
  const response = await fetchAuthenticatedBinary(path, 'No se pudo descargar el archivo');
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

/** Obtiene un archivo binario autenticado para usarlo dentro de la interfaz. */
export async function apiBlob(path: string, fallbackMessage = 'No se pudo cargar el archivo') {
  const response = await fetchAuthenticatedBinary(path, fallbackMessage);
  return response.blob();
}
