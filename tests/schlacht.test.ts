import { describe, expect, it } from 'vitest';
import { befehlen, schlachtAufstellen, schlachtWeiter, ueberlebende, type Aufstellung } from '../src/core/schlacht';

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

describe('Befehle gelten sofort', () => {
  it('ein Trupp im Nahkampf löst sich und geht woanders hin', () => {
    const s = schlachtAufstellen(auf(30, 'dorf', 3, 40));
    const wir = s.trupps.find((t) => t.seite === 'wir' && t.art !== 'bogen')!;
    const feind = s.trupps.find((t) => t.seite === 'feind')!;
    // direkt an den Gegner stellen
    wir.x = feind.x; wir.y = feind.y + 20;
    befehlen(s, wir.id, { art: 'gehen', x: wir.x, y: wir.y + 200 });
    const y0 = wir.y;
    schlachtWeiter(s, 3);
    expect(wir.y).toBeGreaterThan(y0 + 20);
  });

  it('Bogenschützen schießen auf ihr befohlenes Ziel, nicht auf den Nächsten', () => {
    const s = schlachtAufstellen(auf(30, 'dorf', 3, 40));
    const bogen = s.trupps.find((t) => t.seite === 'wir' && t.art === 'bogen')!;
    const feinde = s.trupps.filter((t) => t.seite === 'feind').sort((a, b) => Math.hypot(a.x - bogen.x, a.y - bogen.y) - Math.hypot(b.x - bogen.x, b.y - bogen.y));
    const fern = feinde[feinde.length - 1], nah = feinde[0];
    for (const t of s.trupps) if (t.seite === 'feind') t.befehl = { art: 'halten' };
    befehlen(s, bogen.id, { art: 'angreifen', ziel: fern.id });
    const nahVorher = nah.mann;
    for (let i = 0; i < 300; i++) { schlachtWeiter(s, 0.1); for (const t of s.trupps) if (t.seite === 'feind' && t.zustand === 'kaempft') t.befehl = { art: 'halten' }; }
    expect(fern.mann).toBeLessThan(fern.start);
    if (nah !== fern) expect(nah.mann).toBe(nahVorher);
  });
});
