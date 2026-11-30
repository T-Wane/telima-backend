// Geometrie des zones de service. Une zone est soit un contour dessine sur la carte
// (polygone de points [lat, lng]), soit, a defaut, un cercle (centre + rayon).
// A l'echelle d'une ville, un calcul plan sur les latitudes / longitudes suffit.

export type LatLng = [number, number];

export interface ZoneShape {
  centerLat: number;
  centerLng: number;
  radiusKm: number;
  polygon?: LatLng[] | null;
}

export const MIN_POLYGON_POINTS = 3;
export const MAX_POLYGON_POINTS = 200;

const EARTH_RADIUS_KM = 6371;
const KM_PER_DEGREE = 111.32;

const toRad = (deg: number) => (deg * Math.PI) / 180;

export function isLatLng(value: unknown): value is LatLng {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === 'number' &&
    typeof value[1] === 'number' &&
    Math.abs(value[0]) <= 90 &&
    Math.abs(value[1]) <= 180
  );
}

// Contour lu en base (JSON) : null s'il est absent ou invalide.
export function parsePolygon(value: unknown): LatLng[] | null {
  if (!Array.isArray(value)) return null;
  if (value.length < MIN_POLYGON_POINTS || value.length > MAX_POLYGON_POINTS) return null;
  return value.every(isLatLng) ? (value as LatLng[]) : null;
}

export function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(a));
}

// Lancer de rayon : le point est dedans si une demi-droite coupe le contour un nombre impair de fois.
export function isPointInPolygon(lat: number, lng: number, polygon: LatLng[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [latI, lngI] = polygon[i];
    const [latJ, lngJ] = polygon[j];
    const crosses =
      latI > lat !== latJ > lat &&
      lng < ((lngJ - lngI) * (lat - latI)) / (latJ - latI) + lngI;
    if (crosses) inside = !inside;
  }
  return inside;
}

export function zoneContains(zone: ZoneShape, lat: number, lng: number): boolean {
  if (zone.polygon) return isPointInPolygon(lat, lng, zone.polygon);
  return distanceKm(lat, lng, zone.centerLat, zone.centerLng) <= zone.radiusKm;
}

export function zoneAreaKm2(zone: ZoneShape): number {
  const polygon = zone.polygon;
  if (!polygon) return Math.PI * zone.radiusKm ** 2;
  const kmPerDegreeLng = KM_PER_DEGREE * Math.cos(toRad(polygon[0][0]));
  let twice = 0;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i][1] * kmPerDegreeLng;
    const yi = polygon[i][0] * KM_PER_DEGREE;
    const xj = polygon[j][1] * kmPerDegreeLng;
    const yj = polygon[j][0] * KM_PER_DEGREE;
    twice += xj * yi - xi * yj;
  }
  return Math.abs(twice) / 2;
}

// Si plusieurs zones se chevauchent, la plus petite (la plus precise) l'emporte.
export function findZone<T extends ZoneShape>(zones: T[], lat: number, lng: number): T | undefined {
  return zones
    .filter((z) => zoneContains(z, lat, lng))
    .sort((a, b) => zoneAreaKm2(a) - zoneAreaKm2(b))[0];
}

// Centre et rayon englobant d'un contour : renseignent les colonnes obligatoires de la zone.
export function enclosingCircle(polygon: LatLng[]): {
  centerLat: number;
  centerLng: number;
  radiusKm: number;
} {
  const centerLat = polygon.reduce((sum, p) => sum + p[0], 0) / polygon.length;
  const centerLng = polygon.reduce((sum, p) => sum + p[1], 0) / polygon.length;
  const radius = Math.max(...polygon.map((p) => distanceKm(centerLat, centerLng, p[0], p[1])));
  return {
    centerLat: Number(centerLat.toFixed(6)),
    centerLng: Number(centerLng.toFixed(6)),
    radiusKm: Number(Math.max(radius, 0.1).toFixed(3)),
  };
}
