// Spielstand im Browser ablegen und als Datei sichern oder laden.
import type { Spielstand } from './core/regeln';

const SCHLUESSEL = 'wikingerspiel-stand-v2';

export interface Einstellungen {
  /** Während einer Schlacht bleibt die Welt stehen (nur im Spiel gegen den Computer) */
  weltAnhalten: boolean;
  /** Beim Überfall die Schlacht selbst führen (Schiff wartet am Ziel) */
  selbstKaempfen: boolean;
}

export interface Ablage { stand: Spielstand; echtZeit: number; gesehenBis: number; einstellungen: Einstellungen }

export function laden(): Ablage | null {
  try {
    const roh = localStorage.getItem(SCHLUESSEL);
    return roh ? pruefen(JSON.parse(roh)) : null;
  } catch {
    return null;
  }
}

let gesperrt = false;

/** Nach einem Volkswechsel lädt die Seite neu: bis dahin nichts mehr überschreiben. */
export function sperren(): void { gesperrt = true; }

export function speichern(a: Ablage): void {
  if (gesperrt) return;
  try { localStorage.setItem(SCHLUESSEL, JSON.stringify(a)); } catch { /* Speicher voll oder gesperrt */ }
}

export function pruefen(x: unknown): Ablage | null {
  const a = x as Ablage;
  if (!a || typeof a !== 'object' || !a.stand || a.stand.version !== 2 || typeof a.echtZeit !== 'number') return null;
  if (typeof a.gesehenBis !== 'number') a.gesehenBis = a.stand.jetzt;
  a.einstellungen = Object.assign({ weltAnhalten: true, selbstKaempfen: true }, a.einstellungen);
  return a;
}

export function alsDateiSichern(a: Ablage): void {
  const blob = new Blob([JSON.stringify(a)], { type: 'application/json' });
  const link = document.createElement('a');
  const datum = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
  link.href = URL.createObjectURL(blob);
  link.download = `wikingerspiel-${datum}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export async function ausDateiLaden(datei: File): Promise<Ablage | null> {
  try { return pruefen(JSON.parse(await datei.text())); } catch { return null; }
}
