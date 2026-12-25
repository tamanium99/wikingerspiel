// Alle Texte stehen in einer eigenen Datei je Sprache. Später kommen da.json und en.json dazu.
import de from './de.json';

const texte: Record<string, string> = de;

let heimatName = 'Lejre';

/** Spielt man nicht als Däne, heißt die Heimat in allen Texten anders. */
export function heimatSetzen(name: string): void { heimatName = name; }

export function t(schluessel: string, werte: Record<string, string | number> = {}): string {
  const roh = texte[schluessel] ?? schluessel;
  const text = heimatName === 'Lejre' || schluessel.startsWith('bekannt.') ? roh : roh.replace(/Lejre/g, heimatName);
  return text.replace(/\{(\w+)\}/g, (_, k) => String(werte[k] ?? ''));
}
