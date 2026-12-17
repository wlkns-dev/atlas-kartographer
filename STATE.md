# STATE

**Stand:** 2026-12-17 · **Version:** 0.1.0-alpha.0 (unveröffentlicht) · **Letztes Arbeitspaket:** ATLAS-007 abgeschlossen (Version 0.1 inhaltlich vollständig)

## Tatsächlicher Projektstand
Die Architektur ist freigegeben (2026-12-17). Das Monorepo-Gerüst mit vollständiger Qualitätskette steht. Implementiert sind Fehler und Logging, die **Geometrie- und Koordinatenschicht** (ATLAS-003), **Datenmodell, Validierung, kanonische Serialisierung und Migrationsgerüst** (ATLAS-004), **Operationen** (ATLAS-005) **reproduzierbarer Zufall und Selbsttests** (ATLAS-006) sowie das **Bundle-Format und das vollständige neutrale Beispiel** (ATLAS-007). Damit ist Version 0.1 (Foundation + Operationen) inhaltlich vollständig. Runtime, Renderer, CLI, MCP und Editor fehlen noch.

| Bereich | Stand |
|---|---|
| Architektur, Verträge, Schemas (Entwurf) | ✅ freigegeben |
| Workspace, Lint, Format, Typecheck, Tests, CI | ✅ ATLAS-002 |
| Fehler und Logging (aus ATLAS-006 vorgezogen) | ✅ |
| Geometrie und Koordinaten | ✅ ATLAS-003 |
| Modell, Validierung, Serialisierung | ✅ ATLAS-004 |
| Operationen | ✅ ATLAS-005 |
| Zufall, Selbsttest | ✅ ATLAS-006 |
| Neutrales Beispiel + Bundle | ✅ ATLAS-007 |
| Renderer (Szene, MapView, Distribution) | ⏳ ATLAS-008 (nächster Schritt, Version 0.2) |
| Runtime, Tools, Editor | ⏳ später |

## Abgeschlossen
- **ATLAS-001**: Brief, Analyse Gold & Gischt, ADR-0001 bis ADR-0012 (angenommen), API-, MCP- und CLI-Entwürfe, Datenmodell, Koordinatenkonzept, Schemas, neutrales Beispiel, Integrationsvertrag (freigegeben), Roadmap, Teststrategie, Quality Gates, Risiken
- **ATLAS-002**:
  - Workspaces `packages/atlas` (`atlas-kartographer`), `packages/tools` (`atlas-kartographer-tools`), `packages/editor` (Platzhalter)
  - TypeScript 6.0 strict (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`). Core, Runtime und Ops werden zusätzlich **ohne DOM-Lib** geprüft (`tsconfig.core.json`)
  - ESLint: Importrichtungen je Schicht, Verbot von `Math.random`, `Date.now`, Timern, `process` und `console` in der Bibliothek, Tools und Editor nur über öffentliche Einstiegspunkte
  - Architekturtest (`test/architecture.test.ts`) als zweite Absicherung, mit Gegentest geprüft (Verstoß → Test schlägt fehl)
  - Konsistenztest: Versionen synchron, Fehlercodes in `API.md` = Code
  - CI: `npm run ci` auf Node 20 und 22, Coverage-Artefakt
- **ATLAS-003** (`packages/atlas/src/core/geometry`, `core/coords`):
  - Vektoren, Rechtecke, affine Matrizen (SVG-Reihenfolge), Inversion mit skaleninvarianter Singularitätsprüfung
  - `fitAffine`: Ausgleich nach kleinsten Quadraten mit Zentrierung und Pivotierung, meldet RMS- und Maximalfehler
  - Geometrie: Punkt-in-Polygon mit Löchern (Rand = innen), Distanzen, Schnitt- und Enthaltenseinstests, Fläche, Schwerpunkt, Länge, `checkGeometry`
  - Platzierung Bild↔Welt (`rect`, `affine`, `controlPoints`), Pixelumrechnung, Weltgrenzen des Bildes
  - Kamera: Welt↔Bildschirm, `fitCamera` (auch Punkt/Linie), `zoomAt` (Ankerpunkt bleibt fest), `panBy`, `constrainCamera`
  - Gefundener und behobener Fehler: Eine Acht-Schleife wurde wegen Fläche 0 als Fehler statt als Selbstüberschneidung gemeldet
- **ATLAS-004** (`packages/atlas/src/core/model`):
  - Formatdefinitionen in einer kleinen Schema-Beschreibungssprache (`shape.ts`, `formats.ts`) sind die **einzige Quelle**. Daraus entstehen der Core-Validator (ohne Abhängigkeiten) und die JSON-Schemas (`npm run schemas`)
  - Semantische Validierung von Projekt, Karten und Laufzeitzustand mit Diagnosen (Datei, Karte, JSON-Pointer, ID, Hinweis inkl. Tippfehler-Vorschlag)
  - Kanonische Serialisierung: Byte-stabil, unabhängig von Eingabereihenfolge, ohne Rundung
  - Migrationsgerüst (`migrateDocument`) und `readDocument` (parsen → migrieren → prüfen, wirft nie bei schlechten Daten)
  - Präzisierung ADR-0009: IDs außer Karten-IDs sind pro Karte eindeutig. `common.schema.json` entfällt, die Schemas sind generiert und eigenständig
- **ATLAS-005** (`packages/atlas/src/ops`):
  - `applyOperations` mit 22 Operationsarten: atomar, rein (Eingabe unverändert, per Deep-Freeze getestet), Dry-Run, `expectedRevision`
  - Validierung danach: nur **neue** Fehler lehnen ab, bestehende blockieren nicht. `failedIndex` wird der auslösenden Operation zugeordnet
  - Änderungsliste und inverse Operationen. Für jede Operationsart ist getestet, dass Undo die alte Revision exakt wiederherstellt
  - `computeRevision`: inhaltsbasiert (kanonisch, `$schema` ignoriert)
  - `operations.schema.json` generiert, Beispiel `examples/neutral-archipelago/operations/add-lighthouse.ops.json`, Negativfall, Vertragstest Ajv ⇔ Core
  - Gefundener und behobener Fehler: Eine entfernte und per Undo wiederhergestellte Karte hatte eine andere Revision, weil `$schema` mitgehasht wurde
- **ATLAS-006** (`core/random.ts`, `core/selftest*.ts`, `ops/selftest.ts`, `selftest.ts`):
  - `createSeededRandom`: sfc32 exakt nach PractRand (Seeding, 12 verworfene Ausgaben), Seeds als sichere Ganzzahl oder String (FNV-1a über UTF-8), Zustand als vier uint32 speicher- und wiederherstellbar
  - Referenzwerte unabhängig in Python berechnet, FNV-1a gegen veröffentlichte Testvektoren geprüft
  - `randomInt`/`randomFloat`/`randomPick` mit genau einem Zug (Grundlage der Platzierung)
  - Selbsttests für random, geometry, coords, model, ops und `selfTest()` für alle. Deterministisch, ohne Zeitmessung, wirft nie
  - Präzisierungen als Nachträge zu ADR-0010 (Seeding) und ADR-0011 (Form der Selbsttests)
- **ATLAS-007** (`core/model/bundle.ts`, `examples/neutral-archipelago`, `scripts/lib`):
  - Bundle als eigener Dokumenttyp mit Schema: `createBundle` (prüft Projekt, bettet genau die referenzierten Bilder ein, meldet alle fehlenden), `readBundle` (wirft nie), `collectAssetPaths`, Data-URI und base64 ohne Abhängigkeiten
  - Beispielbilder werden aus den Kartendaten erzeugt: Seekarte West/Ost (Inseln = Flächen `land`, Wellen per Seed), Hafenpanorama, PNG-Icon (eigener PNG-Schreiber, byte-stabil unabhängig von der zlib-Version). Visuell geprüft
  - Beispiel ergänzt: Stadtregion mit Hintergrund, Wegpunkt `reef-buoy` mit Icon-Stil, eingechecktes Bundle
  - Tests: Bilder und Bundle aktuell, Bundle liest verlustfrei zurück (gleiche Revision, gleiche Bytes), base64 gleich Node-`Buffer` für alle Längen
  - Nachtrag zu ADR-0009 (Bundle-Regeln)

## Offene Aufgaben
- OD-03 Lizenz (Projektinhaber). Bis dahin keine LICENSE-Datei und keine Veröffentlichung auf npm
- OD-05 Wer baut den Adapter in Gold & Gischt (für v0.8)
- Referenzbilder liefern (`references/README.md`), spätestens für v0.7
- Freigabe Version 0.1: Ein Release (Versionsnummer, Tag, Branch `main`, OD-07) ist Sache des Projektinhabers
- Arbeitspakete ATLAS-008 ff.
- CLI-Kommando `atlas selftest` (entsteht mit dem CLI)

## Bekannte Probleme / Einschränkungen
- TypeScript ist auf 6.0 gepinnt, weil typescript-eslint TS 7 noch nicht unterstützt (Nachtrag ADR-0002).
- Der Pfad „Dokument wurde migriert“ (`migratedFrom`) in `readDocument` ist erst mit Schema-Version 2 testbar. Der Migrationsmechanismus selbst ist mit eingeschleusten Schritten getestet.
- `ATLAS_OBJECT_OVERLAP` (Info-Diagnose) ist dokumentiert, aber bewusst noch nicht umgesetzt.
- Die resvg-Eignung ist ungeprüft (Spike ATLAS-014).
- Der Branch `main` existiert noch nicht (OD-07). Die Feature-Branches sind gestapelt (001 → … → 007) und noch nicht nach `develop` gemergt.

## Architekturentscheidungen
ADR-0001 bis ADR-0012 angenommen (`docs/adr/README.md`). Nachträge: ADR-0002 (TypeScript-Version), ADR-0009 (ID-Bereich pro Karte, generierte Schemas, keine Rundung).

## Testergebnisse (2026-12-17, `npm run ci`, nach ATLAS-007)
- Format, Lint, Typecheck (inkl. DOM-frei), Schema-Prüfung und Build: ✅
- Vitest: 307 Tests ✅, darunter:
  - Eigenschaftstests der Koordinaten (feste Seeds)
  - Vertragstest Core ⇔ Ajv: Beispiele, Negativfälle, 600 Mutationen, Operations-Batches, keine Abweichung
  - Generierte Schemas entsprechen den eingecheckten
  - Undo-Rundreise für jede Operationsart (gleiche Revision)
  - Zufall gegen unabhängige Referenzwerte, `selfTest()` vollständig grün
  - Beispielbilder und Bundle aktuell, Bundle-Rundreise verlustfrei
- Coverage gesamt: Statements 99,0 %, Branches 94,2 %
- Schwellen (aktiv): `core/geometry` 95 %, `core/coords` 95 %, `core/model` 90 % (ist 91,9 % Branches), `ops` 90 % (ist 92,3 % Branches)

## Nächster empfohlener Schritt
**ATLAS-008 Szenenaufbau** (Beginn Version 0.2): `buildScene` erzeugt aus Projekt, Karte und Kamera ein SVG mit Hintergründen, Flächen, Linien, Markern, Labels, Stilen und Raster. Grundlage für MapView (ATLAS-009) und die Vorschau.
