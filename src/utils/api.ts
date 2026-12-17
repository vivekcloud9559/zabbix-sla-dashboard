/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export class SessionExpiredError extends Error {
  public readonly isSessionExpired = true;
  constructor(message = 'Session expired or unauthorized') {
    super(message);
    this.name = 'SessionExpiredError';
  }
}

export function isSessionExpiredError(err: unknown): boolean {
  return Boolean(
    err &&
    typeof err === 'object' &&
    ((err as any).isSessionExpired === true || (err as any).name === 'SessionExpiredError')
  );
}

export async function apiFetch(url: string, options: RequestInit = {}) {
  const token = localStorage.getItem('sla_token');
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
    ...(options.headers || {})
  };

  const res = await fetch(url, {
    ...options,
    headers
  });

  if (res.status === 401) {
    localStorage.removeItem('sla_token');
    window.dispatchEvent(new CustomEvent('sla:session-expired'));
    throw new SessionExpiredError();
  }

  const text = await res.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch (err) {
    throw new Error(text || `Invalid JSON response from server (${res.status})`);
  }

  if (!res.ok) {
    throw new Error(data.error || `Request failed with status ${res.status}`);
  }

  return data;
}
