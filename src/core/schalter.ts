// Schalter für einzelne Neuerungen: in src/data/schalter.json auf false setzen, dann ist sie aus.
import schalterDaten from '../data/schalter.json';

const S = schalterDaten as unknown as Record<string, boolean>;

export function an(name: string): boolean {
  return S[name] !== false;
}
