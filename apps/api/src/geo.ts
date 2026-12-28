import type { ExcludeZoneRow, GroupRow } from './types';

const EARTH_RADIUS_M = 6_371_000;
const DEG = Math.PI / 180;

export function haversineMeters(
  aLat: number,
  aLng: number,
  bLat: number,
  bLng: number,
): number {
  const dLat = (bLat - aLat) * DEG;
  const dLng = (bLng - aLng) * DEG;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(aLat * DEG) * Math.cos(bLat * DEG) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Ray-casting point-in-polygon in [lat, lng] coordinates. */
export function pointInPolygon(
  lat: number,
  lng: number,
  polygon: Array<[number, number]>,
): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const yi = polygon[i][0];
    const xi = polygon[i][1];
    const yj = polygon[j][0];
    const xj = polygon[j][1];
    const intersect =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi || Number.EPSILON) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export type ZoneStatus = 'inside' | 'excluded' | 'outside';

export function classifyPosition(
  lat: number,
  lng: number,
  group: GroupRow,
  zones: ExcludeZoneRow[],
): ZoneStatus {
  for (const zone of zones) {
    if (zone.kind === 'circle') {
      const d = haversineMeters(lat, lng, zone.center_lat!, zone.center_lng!);
      if (d <= (zone.radius_m ?? 0)) return 'excluded';
    } else {
      let polygon: Array<[number, number]> = [];
      try {
        polygon = JSON.parse(zone.polygon_json || '[]');
      } catch {
        polygon = [];
      }
      if (polygon.length >= 3 && pointInPolygon(lat, lng, polygon)) {
        return 'excluded';
      }
    }
  }

  const distanceFromCenter = haversineMeters(
    lat,
    lng,
    group.area_center_lat,
    group.area_center_lng,
  );
  if (group.area_polygon_json) {
    try {
      const polygon = JSON.parse(group.area_polygon_json) as Array<[number, number]>;
      if (polygon.length >= 3) return pointInPolygon(lat, lng, polygon) ? 'inside' : 'outside';
    } catch {
      // Fall back to the circular area if an old or malformed polygon exists.
    }
  }
  return distanceFromCenter <= group.area_radius_m ? 'inside' : 'outside';
}

/** Human-readable day key respecting the group's UTC day rollover hour. */
export function dayKeyFor(now: number, dayStartHour: number): string {
  const shifted = new Date(now - dayStartHour * 3_600_000);
  return shifted.toISOString().slice(0, 10);
}

export function dayBounds(dayKey: string, dayStartHour: number) {
  const start = Date.parse(`${dayKey}T00:00:00.000Z`) + dayStartHour * 3_600_000;
  return {
    startedAt: start,
    reviewAt: start + 86_400_000,
    closedAt: start + 86_400_000 + 86_400_000,
  };
}

/** Deterministic 32-bit unsigned hash from arbitrary string (FNV-1a variant). */
export function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Seeded deterministic target selection, avoiding recent repeats where possible. */
export function pickDeterministic<T extends { id: string }>(
  candidates: T[],
  seed: string,
  excludeIds: string[] = [],
): T | null {
  if (candidates.length === 0) return null;
  const fresh = candidates.filter((c) => !excludeIds.includes(c.id));
  const pool = fresh.length > 0 ? fresh : candidates;
  const index = hashString(seed) % pool.length;
  return pool[index];
}

export const AREA_PRESETS = [
  { name: 'Manchester', lat: 53.4808, lng: -2.2426, radius_m: 12000 },
  { name: 'Sale', lat: 53.4285, lng: -2.3262, radius_m: 5000 },
  { name: 'London', lat: 51.5072, lng: -0.1276, radius_m: 20000 },
  { name: 'Birmingham', lat: 52.4862, lng: -1.8904, radius_m: 12000 },
  { name: 'Leeds', lat: 53.8008, lng: -1.5491, radius_m: 10000 },
  { name: 'Small town', lat: 53.3200, lng: -2.2100, radius_m: 3000 },
] as const;
