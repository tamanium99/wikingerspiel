# Malt das Kartenbild (Land, Meer, Papier) aus Natural-Earth-Daten (gemeinfrei).
# Aufruf: python3 scripts/hintergrund-malen.py <NE2_HR_LC_SR_W.tif> <ausgabe.webp> [w e s n faktor]
# Küsten und Seen kommen aus src/data/karte.json (vorher karte-vorbereiten.mjs laufen lassen),
# damit Bild und gezeichnete Küstenlinie genau zusammenpassen.
# Ohne Ausschnitt: ganze Karte. Mit Ausschnitt und Faktor 2: schärferes Bild für die Nahansicht.
# Braucht: numpy, scipy, Pillow.
import json, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd

Image.MAX_IMAGE_PIXELS = None
import os
tif, aus = sys.argv[1:3]
KARTE = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src', 'data', 'karte.json')))
if len(sys.argv) > 3:
    w_, e_, s_, n_, f_ = map(float, sys.argv[3:8])
    BOX = {'w': w_, 'e': e_, 's': s_, 'n': n_}
else:
    BOX, f_ = KARTE['box'], 1
Q = 60  # Bildpunkte pro Grad im Natural-Earth-Bild
P = int(Q * f_)
W, H = int((BOX['e'] - BOX['w']) * P), int((BOX['n'] - BOX['s']) * P)

roh = Image.open(tif).crop((int((BOX['w'] + 180) * Q), int((90 - BOX['n']) * Q), int((BOX['w'] + 180) * Q) + int((BOX['e'] - BOX['w']) * Q), int((90 - BOX['n']) * Q) + int((BOX['n'] - BOX['s']) * Q)))
if f_ != 1:
    roh = roh.resize((W, H), Image.BICUBIC)
farbe = np.asarray(roh, dtype=np.float32) / 255.0

def xy(p):
    return ((p[0] - BOX['w']) * P, (BOX['n'] - p[1]) * P)

# Land und Seen doppelt so fein zeichnen und verkleinern, das glättet die Kanten
maske = Image.new('L', (W * 2, H * 2), 0)
zd = ImageDraw.Draw(maske)
xy2 = lambda p: (xy(p)[0] * 2, xy(p)[1] * 2)
for poly in KARTE['land']:
    zd.polygon([xy2(p) for p in poly], fill=255)
for poly in KARTE['seen']:
    zd.polygon([xy2(p) for p in poly], fill=0)
land = np.asarray(maske.resize((W, H), Image.BILINEAR)) > 127

rng = np.random.default_rng(7)
def rauschen(groesse, staerke):
    r = nd.gaussian_filter(rng.standard_normal((H // 4 + 1, W // 4 + 1)).astype(np.float32), groesse / 4)
    r = r / (r.std() + 1e-6)
    r = np.asarray(Image.fromarray(r).resize((W, H), Image.BILINEAR))
    return r * staerke

hell = farbe @ np.array([0.3, 0.59, 0.11], dtype=np.float32)

# Land: Farben gedämpft und warm, Relief bleibt
grau = hell[..., None] * np.array([1.06, 0.98, 0.84], dtype=np.float32)
landf = farbe * 0.8 + grau * 0.2
landf = landf * np.array([1.02, 0.97, 0.84], dtype=np.float32) + np.array([0.03, 0.025, 0.01], dtype=np.float32)
# Kontrast im Relief etwas betonen
landf = np.clip((landf - 0.55) * 1.12 + 0.55, 0, 1)

# Meer: ruhiges Graublau mit leichter Tiefenstruktur aus dem Bild
abst = nd.distance_transform_edt(~land).astype(np.float32)
tief = nd.gaussian_filter(hell, 1.5 * f_)
tief = (tief - nd.gaussian_filter(tief, 25 * f_)) * 0.5
meer = np.array([0.60, 0.69, 0.70], dtype=np.float32) * (1 + tief[..., None])
abst = abst / f_
nahe = np.exp(-abst / 10)[..., None]
meer = meer * (1 - nahe * 0.55) + np.array([0.80, 0.82, 0.75], dtype=np.float32) * nahe * 0.55
# Linien entlang der Küste wie auf alten Karten
for d, s in [(3, 0.16), (6.5, 0.11), (11, 0.07)]:
    meer *= (1 - s * np.clip(1 - np.abs(abst - d) / 0.8, 0, 1))[..., None]

bild = np.where(land[..., None], landf, meer)

# Leichter Schatten am Land entlang der Küste
abstl = nd.distance_transform_edt(land).astype(np.float32) / f_
bild *= (1 - 0.18 * np.exp(-abstl / 2.5) * land)[..., None]

# Papier: Körnung, Wolken, Flecken
papier = 1 + rauschen(1.5, 0.02) + rauschen(18 * f_, 0.015) + rauschen(160 * f_, 0.03)
bild *= papier[..., None]
fleck = np.clip(rauschen(300 * f_, 1.0) - 1.3, 0, None)
bild *= (1 - np.clip(fleck, 0, 1) * 0.12)[..., None] * np.array([1, 0.97, 0.9], dtype=np.float32) ** np.clip(fleck, 0, 1)[..., None]

out = Image.fromarray((np.clip(bild, 0, 1) * 255).astype(np.uint8))
out.save(aus, quality=82, method=4)
print(W, H, aus)
