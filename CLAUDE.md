# Wikingerspiel

- Plan: BAUPLAN.md (Peters Entscheidungen nicht ohne Rückfrage ändern). Stand: STAND.md.
- Immer nur der aktuelle Bauabschnitt, erst Plan zeigen, dann bauen. Peter programmiert nicht: kurz, Deutsch, ohne Fachwörter.
- Regeln in src/core (keine Anzeige), Anzeige in src/ui, alle Spielwerte in src/data/*.json, Texte in src/i18n/de.json.
- Karte neu erzeugen: Natural-Earth-10m-Land, -Flüsse und -Seen (GeoJSON, z. B. github.com/nvkelso/natural-earth-vector) laden, dann
  `node scripts/karte-vorbereiten.mjs <land> <fluesse> <seen>` und `node scripts/wege-berechnen.mjs`.
- Kartenbild malen (Python mit numpy, scipy, Pillow; Bild NE2_HR_LC_SR_W.tif von naturalearth.s3.amazonaws.com/10m_raster/):
  `python3 scripts/hintergrund-malen.py <tif> src/ui/bilder/karte.webp` und
  `python3 scripts/hintergrund-malen.py <tif> src/ui/bilder/karte-nah.webp -8 24 50 62 2`.
- Prüfen: `npm test`, `npm run build`. Testmodus im Browser mit `?test` hinter der Adresse (Schnelllauf 60×).
