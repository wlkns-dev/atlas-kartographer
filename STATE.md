# STATE

**Stand:** 2026-12-17 · **Version:** 0.1.0-alpha.0 (unveröffentlicht) · **Letztes Arbeitspaket:** ATLAS-002 abgeschlossen

## Tatsächlicher Projektstand
Die Architektur ist freigegeben (2026-12-17). Das Monorepo-Gerüst mit vollständiger Qualitätskette steht. Implementiert sind bisher **nur** `AtlasError` mit dem Fehlercode-Katalog und das Logging (Core: `Logger`, `createLogger`, `childLogger`; Tools: `createJsonLinesLogger`). Kartenmodell, Koordinaten, Validierung, Runtime, Renderer, CLI, MCP und Editor fehlen noch.

| Bereich | Stand |
|---|---|
| Architektur, Verträge, Schemas (Entwurf) | ✅ freigegeben |
| Workspace, Lint, Format, Typecheck, Tests, CI | ✅ ATLAS-002 |
| Fehler und Logging (aus ATLAS-006 vorgezogen) | ✅ |
| Geometrie und Koordinaten | ⏳ ATLAS-003 (nächster Schritt) |
| Modell, Validierung, Serialisierung | ⏳ ATLAS-004 |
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

## Offene Aufgaben
- OD-03 Lizenz (Projektinhaber). Bis dahin keine LICENSE-Datei und keine Veröffentlichung auf npm
- OD-05 Wer baut den Adapter in Gold & Gischt (für v0.8)
- Referenzbilder liefern (`references/README.md`), spätestens für v0.7
- Arbeitspakete ATLAS-003 ff.

## Bekannte Probleme / Einschränkungen
- TypeScript ist auf 6.0 gepinnt, weil typescript-eslint TS 7 noch nicht unterstützt (Nachtrag ADR-0002).
- Die Schemas sind ein Entwurf. Semantische Regeln folgen mit dem Core-Validator (ATLAS-004). `operations.schema.json` fehlt noch (ATLAS-005).
- Die resvg-Eignung ist ungeprüft (Spike ATLAS-014).
- Der Branch `main` existiert noch nicht (OD-07). Die Feature-Branches sind gestapelt: `feature/atlas-002-monorepo` baut auf `feature/atlas-001-architecture` auf.

## Architekturentscheidungen
ADR-0001 bis ADR-0012 angenommen (`docs/adr/README.md`), dazu ein Nachtrag zu ADR-0002 (TypeScript-Version).

## Testergebnisse (2026-12-17, `npm run ci`)
- Format, Lint, Typecheck (inkl. DOM-frei) und Build: ✅
- Schemas: 4 Beispieldateien gültig, 6 Negativfälle abgelehnt ✅
- Vitest: 37 Tests in 5 Dateien ✅
- Coverage (nur `errors`, `logger`): Statements 98,1 %, Branches 88,6 %, Lines 100 %

## Nächster empfohlener Schritt
**ATLAS-003 Geometrie & Koordinaten**: Vec2/Rect/Affine, Punkt-in-Polygon (mit Löchern), Distanzen, Schnitttests, Bild↔Welt (rect, affine, Passpunkte mit Ausgleichsrechnung), Kamera-Mathematik (Fit, Zoom um Punkt), mit Eigenschaftstests und 95 % Branch-Coverage. Danach folgt ATLAS-004.
