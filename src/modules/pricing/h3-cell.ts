import { cellToLatLng, getResolution, isValidCell, latLngToCell } from 'h3-js';

// Les prix des partenaires sont portes par des cases H3 de cette taille (environ 0,7 km2).
export const CELL_RESOLUTION = 8;

export function isTariffCell(cell: unknown): cell is string {
  return typeof cell === 'string' && isValidCell(cell) && getResolution(cell) === CELL_RESOLUTION;
}

export function cellOf(lat: number, lng: number): string {
  return latLngToCell(lat, lng, CELL_RESOLUTION);
}

export function cellCenter(cell: string): { lat: number; lng: number } {
  const [lat, lng] = cellToLatLng(cell);
  return { lat, lng };
}
