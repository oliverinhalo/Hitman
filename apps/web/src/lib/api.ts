export const API_BASE =
  import.meta.env.VITE_API_URL || 'https://hitman.jacoblevy.co.uk';

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const token = localStorage.getItem('hitman_token');
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const response = await fetch(`${API_BASE}/api${path}`, { ...init, headers, credentials: 'include' });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Something went wrong');
  return data as T;
}

export type User = { id: string; handle: string; avatarColor: string; createdAt?: number };
export type Group = { id: string; name: string; inviteCode: string; mode: string; areaName: string; areaCenterLat?: number; areaCenterLng?: number; areaRadiusM: number; areaPolygon?: Array<[number, number]> | null; locationIntervalS: number; verificationRadiusM: number; catchRadiusM: number };
export type Mode = { id: string; name: string; subtitle: string; description: string; tag: string; rules: string[]; targetCount: number; photoPoints: number; survivalPoints: number };

export const fmtDistance = (m: number) => m >= 1000 ? `${(m / 1000).toFixed(1)}km` : `${Math.round(m)}m`;
export const relativeTime = (time: number) => {
  const mins = Math.max(0, Math.floor((Date.now() - time) / 60000));
  if (mins < 1) return 'just now'; if (mins < 60) return `${mins}m ago`; return `${Math.floor(mins / 60)}h ago`;
};
