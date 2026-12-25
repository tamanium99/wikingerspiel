import { describe, expect, it } from 'vitest';
import { schlachtAufstellen, schlachtWeiter, ueberlebende, type Aufstellung } from '../src/core/schlacht';

const auf = (feind: number, ort: Aufstellung['ort'], seed = 1, krieger = 30): Aufstellung => ({ seed, krieger, hoechstensTrupps: 3, feind, ort, fluss: seed % 2 === 0 });

function ausrechnen(a: Aufstellung) {
  const s = schlachtAufstellen(a);
  schlachtWeiter(s, 900, true);
  return { s, sieg: s.ende?.sieg, zeit: s.zeit, leben: ueberlebende(s) };
}

describe('Schlacht', () => {
  it('30 Wikinger schlagen eine schwache Klosterwache in wenigen Minuten', () => {
    for (const seed of [1, 2, 3, 4]) {
      const r = ausrechnen(auf(12, 'kloster', seed));
      expect(r.sieg).toBe(true);
      expect(r.zeit).toBeLessThan(400);
      expect(r.leben).toBeGreaterThan(18);
    }
  });

  it('gegen eine starke Stadt verlieren 30 Mann', () => {
    const r = ausrechnen(auf(150, 'stadt', 3));
    expect(r.sieg).toBe(false);
  });

  it('gleicher Anfang, gleiches Ende', () => {
    const a = ausrechnen(auf(30, 'franken', 7));
    const b = ausrechnen(auf(30, 'franken', 7));
    expect(b.s).toEqual(a.s);
  });

  it('Bericht über Dauer und Ausgang', () => {
    for (const [f, o] of [[12, 'kloster'], [25, 'dorf'], [40, 'stadt'], [30, 'franken'], [60, 'stadt']] as const) {
      const r = ausrechnen(auf(f, o, 5));
      console.log(o, f, 'Sieg:', r.sieg, 'Sekunden:', Math.round(r.zeit), 'Überlebende:', r.leben);
    }
  });
});
