import { enclosingCircle, findZone, isPointInPolygon, LatLng, parsePolygon, zoneAreaKm2, zoneContains } from './zone-geometry';

// Carre d'environ 2,2 km de cote.
const square: LatLng[] = [
  [12.60, -7.98],
  [12.60, -7.96],
  [12.62, -7.96],
  [12.62, -7.98],
];
const zone = (polygon: LatLng[]) => ({ ...enclosingCircle(polygon), polygon });

describe('zone-geometry', () => {
  it('sait si un point est dans le contour', () => {
    expect(isPointInPolygon(12.61, -7.97, square)).toBe(true);
    expect(isPointInPolygon(12.63, -7.97, square)).toBe(false);
    expect(isPointInPolygon(12.61, -7.95, square)).toBe(false);
  });

  it('gere un contour en forme de L (le creux est dehors)', () => {
    const l: LatLng[] = [[0, 0], [0, 3], [1, 3], [1, 1], [3, 1], [3, 0]];
    expect(isPointInPolygon(0.5, 2, l)).toBe(true);
    expect(isPointInPolygon(2, 2, l)).toBe(false);
  });

  it('suit le contour et non le cercle englobant', () => {
    const z = zone(square);
    // Juste hors du carre mais dans le cercle qui l'entoure.
    expect(zoneContains(z, 12.6215, -7.97)).toBe(false);
    expect(zoneContains({ ...z, polygon: null }, 12.6215, -7.97)).toBe(true);
  });

  it('garde le comportement en cercle pour les anciennes zones', () => {
    const circle = { centerLat: 12.65, centerLng: -8.0, radiusKm: 2 };
    expect(zoneContains(circle, 12.66, -8.0)).toBe(true);
    expect(zoneContains(circle, 12.70, -8.0)).toBe(false);
  });

  it('calcule une surface plausible', () => {
    expect(zoneAreaKm2(zone(square))).toBeGreaterThan(4.5);
    expect(zoneAreaKm2(zone(square))).toBeLessThan(5.1);
  });

  it('choisit la zone la plus petite quand deux zones se chevauchent', () => {
    const big = { id: 'quartier', ...zone(square) };
    const small = { id: 'sous-zone', ...zone([[12.605, -7.975], [12.605, -7.965], [12.615, -7.965], [12.615, -7.975]]) };
    expect(findZone([big, small], 12.61, -7.97)?.id).toBe('sous-zone');
    expect(findZone([small, big], 12.601, -7.979)?.id).toBe('quartier');
    expect(findZone([big, small], 12.7, -7.97)).toBeUndefined();
  });

  it('place le centre au milieu du contour', () => {
    const c = enclosingCircle(square);
    expect(c.centerLat).toBeCloseTo(12.61, 5);
    expect(c.centerLng).toBeCloseTo(-7.97, 5);
    expect(c.radiusKm).toBeGreaterThan(1.4);
  });

  it('rejette un contour invalide lu en base', () => {
    expect(parsePolygon(null)).toBeNull();
    expect(parsePolygon([[1, 2], [3, 4]])).toBeNull();
    expect(parsePolygon([[1, 2], [3, 4], ['a', 5]])).toBeNull();
    expect(parsePolygon([[1, 2], [3, 4], [95, 5]])).toBeNull();
    expect(parsePolygon(square)).toEqual(square);
  });
});
