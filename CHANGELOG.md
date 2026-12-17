# Changelog

Format nach [Keep a Changelog](https://keepachangelog.com/de/1.1.0/), Versionierung nach [SemVer](https://semver.org/lang/de/).

## [Unreleased]

### Changed
- Schemas sind jetzt generiert und eigenständig, `schemas/common.schema.json` entfällt. Beispiel-JSON ist kanonisch formatiert (ADR-0009, Nachtrag).

### Added
- ATLAS-011: Atlas-Instanz `createAtlas` mit Laufzeit-Overlay (ADR-0008): Laden von Projekten, Bundles und einzelnen Karten, unveränderliche Definitionen, dynamische Objekte (`create`, `upsert`, `update`, `move`, `remove`, automatische IDs), Darstellungs-Overrides für statische Objekte und Ebenen, zusammengeführte Sicht (`state()`, `view()`), Regionen-, Gebiets- und Koordinatenabfragen, synchrone Modellereignisse, `runtime.snapshot`/`restore`/`clear`/`expire`. `validateDynamicObject` im Core. Renderer: `connectAtlas(view, atlas)`. Runtime-Selbsttest.
- ATLAS-010: Browser-Build `dist/atlas.iife.js` und `dist/atlas.iife.min.js` (globales `Atlas`, Renderer unter `Atlas.renderer`, 28 KB gzip) mit `dist/manifest.json` (Größe, SHA-256). Größenbudget und Einbettbarkeit werden im Build und in Tests geprüft. Offline-Demo `examples/neutral-archipelago/demo.html` und eigenständige Fassung `dist/demo/neutral-archipelago.html` (Auswahl, Detailkarte, Raster, IDs, Operation mit Undo).
- ATLAS-009: `createMapView` mit Kamera (Ziehen, Rad um den Zeiger, Pinch, Tastatur), Hover, Fokus, Auswahl, Aktivierung und Kameraereignissen, geschichteten Zuständen (`setObjectStates`), Teil-Updates mit Fokuserhalt, Größenanpassung, `fit` auf Karte, Region, Objekte oder Gebiete, `hitTest`, `setState`/`setMap`/`destroy`. Browsertests mit Playwright (Chromium) in der CI.

### Changed
- Szene: `options.states` nimmt pro Objekt eine Liste von Zuständen an, die nach dem gespeicherten Zustand angewendet werden (vorher ersetzte ein Zustand den gespeicherten).
- ATLAS-008: Szenenaufbau `buildScene` (eigenständiges SVG, deterministisch, nur SVG-Attribute) mit Szenenmodell `buildSceneModel`: Regionsbilder über Platzierung und Kamera, Gebiete, Linien, Polygone, Marker (Kreis, Quadrat, Raute, Pin, Icon), Beschriftungen mit Halo, Ebenen und Sichtbarkeit, Stilauflösung mit Zuständen, Theme, Raster, Debug-IDs, Diagnoserahmen, Platzhalter für fehlende Bilder, Culling. Golden-Dateien und Wohlgeformtheitsprüfung.
- ATLAS-007: Bundle-Format (`*.bundle.json`, `bundle.schema.json`) mit `createBundle`, `readBundle`, `collectAssetPaths` und Data-URI-Hilfen (eigene base64-Implementierung, keine Abhängigkeiten). Neutrales Beispiel vervollständigt: aus den Kartendaten erzeugte Bilder (Seekarte West/Ost, Hafenpanorama, PNG-Icon), Stadtregion mit Hintergrund, Wegpunkt mit Icon-Stil und eingechecktes Beispiel-Bundle.
- ATLAS-006: Reproduzierbarer Zufall `createSeededRandom` (sfc32 nach PractRand, Seeds als Zahl oder String, Zustand speicher- und wiederherstellbar), Hilfsfunktionen `randomInt`, `randomFloat`, `randomPick`, `fnv1a32`. Selbsttests je Modul und `selfTest()` für alle, mit festen Referenzwerten.
- ATLAS-005: Operationen als einziger Schreibweg: `applyOperations` (atomar, rein, Dry-Run, Validierung danach mit Zuordnung zur auslösenden Operation, optimistisches Sperren über `expectedRevision`), Änderungsliste, inverse Operationen für Undo, inhaltsbasierte Revision (`computeRevision`), `validateOperation`/`validateOperationBatch`, generiertes `schemas/operations.schema.json` und Beispiel-Batch `*.ops.json`. Neuer Fehlercode `ATLAS_VALIDATION_FAILED`.
- ATLAS-001: Projektauftrag gesichert, Analyse von Gold & Gischt, Architektur (ADR-0001 bis ADR-0012), API-, MCP- und CLI-Entwurf, Datenmodell und Koordinatenkonzept, JSON-Schemas (Schema-Version 1, Entwurf), neutrales Beispielprojekt, Integrationsvertrag, Roadmap mit Arbeitspaketen, Teststrategie und Quality Gates, Risiken und offene Entscheidungen.
- Schema-Prüfung (`npm run check`) und CI-Workflow.
- ATLAS-002: npm-Workspace mit `atlas-kartographer`, `atlas-kartographer-tools` und `atlas-kartographer-editor` (Platzhalter). TypeScript (strict) mit eigener DOM-freier Prüfung für Core, Runtime und Ops, ESLint mit Regeln für Modulgrenzen und Determinismus, Prettier, Vitest mit v8-Coverage, Architektur- und Konsistenztests, CI über `npm run ci`.
- ATLAS-004: Datenmodell (Typen), Formatdefinitionen als einzige Quelle für Core-Validator **und** generierte JSON-Schemas (`npm run schemas`), semantische Validierung von Projekt, Karten und Laufzeitzustand mit Diagnosen und Tippfehler-Hinweisen, kanonische Serialisierung (Byte-stabil), Migrationsgerüst, `readDocument`. Vertragstest: Ajv und Core urteilen gleich (inkl. 600 Mutationen).
- ATLAS-003: Geometrie (Vektoren, Rechtecke, affine Matrizen, Punkt-in-Polygon mit Löchern, Distanzen, Schnitt- und Enthaltenseinstests, Fläche, Schwerpunkt, `checkGeometry`), Bild↔Welt-Platzierung (`rect`, `affine`, `controlPoints` mit Ausgleichsrechnung) und Kamera (Welt↔Bildschirm, Fit, Zoom um Punkt, Verschieben, Begrenzung). Neuer Fehlercode `ATLAS_ARGUMENT_INVALID`.
- `AtlasError` mit Fehlercode-Katalog, austauschbarer `Logger` (standardmäßig stumm), JSON-Lines-Logger für stderr in den Tools.
