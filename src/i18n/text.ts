// Alle Texte stehen in einer eigenen Datei je Sprache. Später kommen da.json und en.json dazu.
import de from './de.json';

const texte: Record<string, string> = de;

let heimatName = 'Lejre';

/** Spielt man nicht als Däne, heißt die Heimat in allen Texten anders. */
export function heimatSetzen(name: string): void { heimatName = name; }

export function t(schluessel: string, werte: Record<string, string | number> = {}): string {
  const roh = texte[schluessel] ?? schluessel;
  const text = heimatName === 'Lejre' || schluessel.startsWith('bekannt.') ? roh : roh.replace(/Lejre/g, heimatName);
  // Kommazahlen auf Deutsch: 1,4 statt 1.4
  return text.replace(/\{(\w+)\}/g, (_, k) => { const v = werte[k]; return typeof v === 'number' && !Number.isInteger(v) ? String(v).replace('.', ',') : String(v ?? ''); });
}

/** Zahl mit einer Stelle hinter dem Komma, auf Deutsch (10 statt 10,0) */
export function komma(n: number): string {
  return String(Math.round(n * 10) / 10).replace('.', ',');
}
