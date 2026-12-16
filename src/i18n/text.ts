// Alle Texte stehen in einer eigenen Datei je Sprache. Später kommen da.json und en.json dazu.
import de from './de.json';

const texte: Record<string, string> = de;

export function t(schluessel: string, werte: Record<string, string | number> = {}): string {
  const roh = texte[schluessel] ?? schluessel;
  return roh.replace(/\{(\w+)\}/g, (_, k) => String(werte[k] ?? ''));
}
