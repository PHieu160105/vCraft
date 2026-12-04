import { fetchApi } from './http.mjs';

let accessToken = null;
let refreshInFlight = null;
const authExpiredListeners = new Set();

export function setAccessToken(token) { accessToken = token || null; }
export function getAccessToken() { return accessToken; }
export function onAuthExpired(callback) {
  authExpiredListeners.add(callback);
  return () => authExpiredListeners.delete(callback);
}
export function notifyAuthExpired() {
  authExpiredListeners.forEach(callback => callback());
}

async function refresh() {
  const response = await fetchApi('/api/v1/auth/refresh', { method: 'POST', credentials: 'include' });
  if (!response.ok) { accessToken = null; return null; }
  const data = await response.json();
  accessToken = data?.token || null;
  return data;
}

export function silentRefresh() {
  if (!refreshInFlight) {
    const locks = globalThis.navigator?.locks;
    refreshInFlight = (locks ? locks.request('vcraft:refresh-session', refresh) : refresh())
      .catch(() => { accessToken = null; return null; })
      .finally(() => { refreshInFlight = null; });
  }
  return refreshInFlight;
}
