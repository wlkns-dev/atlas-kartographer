# STATE

**Stand:** 2026-12-17 · **Version:** 0.1.0-alpha.0 (unveröffentlicht) · **Letztes Arbeitspaket:** ATLAS-003 abgeschlossen

## Tatsächlicher Projektstand
Die Architektur ist freigegeben (2026-12-17). Das Monorepo-Gerüst mit vollständiger Qualitätskette steht. Implementiert sind Fehler und Logging sowie die komplette **Geometrie- und Koordinatenschicht** (ATLAS-003). Kartenmodell, Validierung, Operationen, Runtime, Renderer, CLI, MCP und Editor fehlen noch.

| Bereich | Stand |
|---|---|
| Architektur, Verträge, Schemas (Entwurf) | ✅ freigegeben |
| Workspace, Lint, Format, Typecheck, Tests, CI | ✅ ATLAS-002 |
| Fehler und Logging (aus ATLAS-006 vorgezogen) | ✅ |
| Geometrie und Koordinaten | ✅ ATLAS-003 |
| Modell, Validierung, Serialisierung | ⏳ ATLAS-004 (nächster Schritt) |
| Operationen, Zufall, Selbsttest | ⏳ ATLAS-005/006 |
| Renderer, Runtime, Tools, Editor | ⏳ ab ATLAS-008 |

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

## Offene Aufgaben
- OD-03 Lizenz (Projektinhaber). Bis dahin keine LICENSE-Datei und keine Veröffentlichung auf npm
- OD-05 Wer baut den Adapter in Gold & Gischt (für v0.8)
- Referenzbilder liefern (`references/README.md`), spätestens für v0.7
- Arbeitspakete ATLAS-003 ff.

## Bekannte Probleme / Einschränkungen
- TypeScript ist auf 6.0 gepinnt, weil typescript-eslint TS 7 noch nicht unterstützt (Nachtrag ADR-0002).
- Die Schemas sind ein Entwurf. Semantische Regeln folgen mit dem Core-Validator (ATLAS-004). `operations.schema.json` fehlt noch (ATLAS-005).
- Die resvg-Eignung ist ungeprüft (Spike ATLAS-014).
- Der Branch `main` existiert noch nicht (OD-07). Die Feature-Branches sind gestapelt (001 → 002 → 003) und noch nicht nach `develop` gemergt.

## Architekturentscheidungen
ADR-0001 bis ADR-0012 angenommen (`docs/adr/README.md`), dazu ein Nachtrag zu ADR-0002 (TypeScript-Version).

## Testergebnisse (2026-12-17, `npm run ci`, nach ATLAS-003)
- Format, Lint, Typecheck (inkl. DOM-frei) und Build: ✅
- Schemas: 4 Beispieldateien gültig, 6 Negativfälle abgelehnt ✅
- Vitest: 110 Tests in 10 Dateien ✅ (inkl. Eigenschaftstests mit festen Seeds: 500 Matrix-Inversionen, 300 Platzierungen, 500 Kamera-Roundtrips, 300 Zoom-Anker)
- Coverage gesamt: Statements 99,8 %, Branches 98,3 %
- `core/geometry`: Branches 99,5 %, `core/coords`: über der 95-%-Schwelle (Schwellen in CI aktiv)

## Nächster empfohlener Schritt
**ATLAS-004 Modell, Validierung, Serialisierung**: TypeScript-Typen für Projekt, Karte, Objekt und Gebiet passend zu den Schemas, Core-Validator mit Diagnosen (Schema-Regeln ohne Ajv, Verweise, eindeutige IDs, `checkGeometry`, Platzierungen), kanonisches JSON, Migrationsgerüst und Vertragstests gegen die JSON-Schemas (gleiche Fixtures, gleiche Urteile).
