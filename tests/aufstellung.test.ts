import { describe, expect, it } from 'vitest';
import { aufstellBereich, aufstellen, schlachtAufstellen, schlachtWeiter } from '../src/core/schlacht';

describe('Aufstellphase', () => {
  const neu = () => schlachtAufstellen({ seed: 3, krieger: 30, hoechstensTrupps: 3, feind: 20, ort: 'dorf', fluss: false });

  it('eigene Trupps bleiben im unteren Bereich', () => {
    const s = neu();
    const t = s.trupps.find((x) => x.seite === 'wir')!;
    expect(aufstellen(s, t.id, 10, 10)).toBe(true);
    const b = aufstellBereich();
    expect(t.x).toBe(b.x0);
    expect(t.y).toBe(b.y0);
  });

  it('Gegner und laufende Schlacht lassen sich nicht umstellen', () => {
    const s = neu();
    const f = s.trupps.find((x) => x.seite === 'feind')!;
    expect(aufstellen(s, f.id, 300, 700)).toBe(false);
    schlachtWeiter(s, 1);
    const t = s.trupps.find((x) => x.seite === 'wir')!;
    expect(aufstellen(s, t.id, 300, 700)).toBe(false);
  });

  it('Trupps schieben sich beim Umstellen nicht ineinander', () => {
    const s = neu();
    const [a, b] = s.trupps.filter((x) => x.seite === 'wir');
    aufstellen(s, a.id, b.x, b.y);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(20);
  });
});
