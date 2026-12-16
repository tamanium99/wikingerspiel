import type { LatLon } from './daten';

const R = 6371;
const RAD = Math.PI / 180;

export function abstandKm(a: LatLon, b: LatLon): number {
  const d =
    Math.sin(((b[0] - a[0]) * RAD) / 2) ** 2 +
    Math.cos(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.sin(((b[1] - a[1]) * RAD) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(d));
}

export function weglaengeKm(w: LatLon[]): number {
  let km = 0;
  for (let i = 1; i < w.length; i++) km += abstandKm(w[i - 1], w[i]);
  return km;
}

/** Punkt auf dem Weg bei Anteil 0..1 der Strecke. */
export function punktAufWeg(w: LatLon[], anteil: number): LatLon {
  const gesamt = weglaengeKm(w);
  let rest = Math.max(0, Math.min(1, anteil)) * gesamt;
  for (let i = 1; i < w.length; i++) {
    const s = abstandKm(w[i - 1], w[i]);
    if (rest <= s || i === w.length - 1) {
      const t = s === 0 ? 0 : Math.min(1, rest / s);
      return [w[i - 1][0] + (w[i][0] - w[i - 1][0]) * t, w[i - 1][1] + (w[i][1] - w[i - 1][1]) * t];
    }
    rest -= s;
  }
  return w[w.length - 1];
}
