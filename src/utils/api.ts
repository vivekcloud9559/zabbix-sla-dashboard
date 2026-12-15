/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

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

  if (res.status === 401 || res.status === 403) {
    localStorage.removeItem('sla_token');
    window.location.reload();
    throw new Error('Session expired or unauthorized');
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
