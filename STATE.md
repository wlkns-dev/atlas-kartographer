# STATE

**Stand:** 2026-12-18 · **Version:** 0.7.0 (Release `v0.7.0` auf `main`, nicht auf npm) · **Letztes Arbeitspaket:** ATLAS-027 abgeschlossen (Version 0.7 veröffentlicht)

## Geografische Karibikgrundlage (2026-12-19)

ATLAS-029: Die geografische Arbeitsgrundlage v0.1 liegt unter [`references/karibik-geografie-v0.1/`](references/karibik-geografie-v0.1/README.md): 1.061 Landpolygone (WGS84), geografische PNG-Vorschau, Quellen mit Prüfsummen und grobe Plausibilitätskontrolle an 21 Inselreferenzen. Umfang: gesamte Karibik einschließlich Golf von Mexiko, Bahamas, Kleinen Antillen und angrenzenden Küsten. Die Referenzdaten bleiben unabhängig erhalten; der restliche Auftrag aus [Issue #2](https://github.com/wlkns-dev/atlas-kartographer/issues/2) bleibt offen. Optionale Hindernisumgehung steht ausschließlich in [Issue #1](https://github.com/wlkns-dev/atlas-kartographer/issues/1) im Backlog.

## Interaktive geografische Vorschau v0.3 (2026-12-19)

Unter [`examples/karibik-geografisch/`](examples/karibik-geografisch/README.md) liegt jetzt ein separates, validiertes Atlas-Projekt samt Bundle und vollständiger Offline-HTML. Es übernimmt alle 1.061 Landpolygone ohne zusätzliche Vereinfachung und ergänzt 22 ungefähre Inselreferenzen, zwei gekennzeichnete fiktive Spielorte, ein echtes Gradnetz, Regionssprünge, Zoom/Pan und Suche. Reproduzierbarer Neubau: `npm run karibik:build`. WGS84-Quellen bleiben erhalten; die EPSG:3395-Projektion ist umkehrbar und dient nicht als geografisches Entfernungsmaß. Cala Azul liegt an Kubas Südküste, Nebelschlucht auf Dominica (vom Projektinhaber bestätigte Regionen; genaue Küstenpunkte illustrative Spielplatzierungen). Die Regionsauswahl nennt die Inseln über dem Winde; Dominica ist suchbar. Aktuelle Einzeldatei: `GG-Karibik-Offline-v0.3.html`. Historische Häfen, Reiseplanung und finales Artwork stehen weiter aus.

## Lokale CLI-Übergabe

Einstieg: [`docs/integration/CLI-UEBERGABE.md`](docs/integration/CLI-UEBERGABE.md). Entwicklung mit Node 24 empfohlen; CI prüft Node 22 und 24. Der geografische Bundle-Vergleich berücksichtigt ausschließlich numerisches V8-Rundungsrauschen bis 1e-8 projizierte km; keine Rundung oder Vereinfachung der produktiven Daten. Nächster Auftrag ist die Vervollständigung der realen Spielorte in Atlas, gefolgt von einem separat beauftragten Adapter im Spiel-Repository.

## Tatsächlicher Projektstand
Die Architektur ist freigegeben (2026-12-17). Das Monorepo-Gerüst mit vollständiger Qualitätskette steht. Implementiert sind Fehler und Logging, die **Geometrie- und Koordinatenschicht** (ATLAS-003), **Datenmodell, Validierung, kanonische Serialisierung und Migrationsgerüst** (ATLAS-004), **Operationen** (ATLAS-005) **reproduzierbarer Zufall und Selbsttests** (ATLAS-006) sowie das **Bundle-Format und das vollständige neutrale Beispiel** (ATLAS-007). Damit ist Version 0.1 (Foundation + Operationen) inhaltlich vollständig. Version 0.2 (Renderer) ist mit **Szenenaufbau** (ATLAS-008), interaktiver **MapView** (ATLAS-009) und **Browser-Build mit Offline-Demo** (ATLAS-010) inhaltlich vollständig. Version 0.3 ist mit der **Atlas-Instanz und dem Laufzeit-Overlay** (ATLAS-011) sowie **Abfragen und Platzierung** (ATLAS-012) inhaltlich vollständig. Version 0.4 hat mit den **Projektdateien** (ATLAS-013), der **PNG-Vorschau** (ATLAS-014), der **CLI** (ATLAS-015) und dem **MCP-Server** (ATLAS-016) im Tools-Paket inhaltlich vollständig. Version 0.5 ist mit **Editor-Grundgerüst** (ATLAS-017), **Editor-Werkzeugen** (ATLAS-018) und **Testmodus mit Validierungsliste** (ATLAS-019) inhaltlich vollständig. Version 0.6 ist mit **Agenten-Skill und durchgehendem Agenten-Workflow** (ATLAS-020) inhaltlich vollständig. Version 0.7 hat mit der **Karibik-Referenz** (ATLAS-021) , der **Stadtansicht Port Royal** (ATLAS-022) dem **Integrationsbeispiel** (ATLAS-023) dem **Handbuch für Mensch und KI** (ATLAS-028) und dem **Steuerbild-Export** (ATLAS-027) fortgeschritten, die Bilder sind bis zur Lieferung der Referenzbilder Platzhalter.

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
| Szenenaufbau (SVG) | ✅ ATLAS-008 |
| MapView (Interaktion) | ✅ ATLAS-009 |
| Distribution und Demo | ✅ ATLAS-010 |
| Runtime (Overlay, Objekt-API) | ✅ ATLAS-011 |
| Abfragen und Platzierung | ✅ ATLAS-012 |
| Projektdateien | ✅ ATLAS-013 |
| PNG-Vorschau | ✅ ATLAS-014 |
| CLI | ✅ ATLAS-015 |
| MCP-Server | ✅ ATLAS-016 |
| Editor-Grundgerüst | ✅ ATLAS-017 |
| Editor-Werkzeuge | ✅ ATLAS-018 |
| Editor-Testmodus | ✅ ATLAS-019 |
| Agenten-Skill & Workflow | ✅ ATLAS-020 |
| Karibik-Referenz | ✅ ATLAS-021 (Kartenbild: Platzhalter) |
| Port-Royal-Stadtansicht | ✅ ATLAS-022 (Panorama: Platzhalter) |
| Integrationsbeispiel | ✅ ATLAS-023 |
| Dokumentation für Mensch und KI | ✅ ATLAS-028 (`docs/handbuch/`, `llms.txt`) |
| Steuerbild-Export | ✅ ATLAS-027 |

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
- **ATLAS-008** (`packages/atlas/src/renderer/scene`):
  - `buildScene` → eigenständiges SVG. Zwei Stufen: `buildSceneModel` (Daten in Bildschirmpixeln, Grundlage für MapView) und `renderSceneSvg`
  - Regionsbilder über Platzierung × Kamera, Gebiete, Linien, Polygone, Marker (Kreis, Quadrat, Raute, Pin, Icon), Beschriftungen mit Halo, Ebenen, Sichtbarkeit, Stilauflösung mit Zuständen, Theme, Raster, Debug-IDs, Diagnoserahmen, Platzhalter für fehlende Bilder, Culling
  - Nur SVG-Attribute, deterministisch, DOM-frei geprüft. Golden-Dateien, XML-Wohlgeformtheit, Sichtprüfung im Browser
  - Gefundene und behobene Fehler: Icon-Pfade liefen nicht durch den Asset-Resolver. Der Hinweis „fehlendes Bild“ lag außerhalb des Sichtbereichs
  - Nachtrag zu ADR-0005 (Eingabe `ProjectState`, Bildschirmkoordinaten statt `vector-effect`)
- **ATLAS-009** (`packages/atlas/src/renderer/view`):
  - `createMapView`: Ziehen, Rad um den Zeiger, Pinch, Tastatur (Tab zu Objekten, Enter, Escape, Pfeile, `+`/`-`, `0`), Hover, Fokus, Auswahl, Aktivierung, Kameraereignisse
  - Geschichtete Zustände (gespeichert → Spielzustände → hover → focus → selected), Teil-Updates nur der betroffenen Knoten mit Fokuserhalt, Größenanpassung, Begrenzung auf die Karte, `fit`, `hitTest`, `setState`, `setMap`, `destroy`
  - DOM-freie Logik (`logic.ts`) in Node getestet (100 %), DOM-Schicht in Chromium (12 Browsertests mit echten Maus-, Rad- und Tastatureingaben und synthetischem Pinch). Sichtprüfung per Screenshot
  - Gefundener und behobener Fehler: Nach einem Teil-Update ging der Tastaturfokus verloren, weil `tabindex` erst nach der Fokus-Wiederherstellung gesetzt wurde
  - Neue Entwicklungsabhängigkeiten: `playwright` 1.63.0 (passend zum vorinstallierten Chromium), `esbuild`. Die CI installiert Chromium
  - Nachtrag zu ADR-0005
- **ATLAS-010** (`packages/atlas/scripts/browser-build.mjs`, `src/browser.ts`, `scripts/lib/demo.mjs`):
  - `dist/atlas.iife.js` und `dist/atlas.iife.min.js` (globales `Atlas`, Renderer unter `Atlas.renderer`), 28 KB gzip bei 60 KB Budget, `dist/manifest.json` mit Größe und SHA-256
  - Build bricht ab bei Budgetüberschreitung, `</script`, dynamischem Import oder Worker. Dieselben Prüfungen laufen als Tests; die IIFE wird zusätzlich ohne DOM in Node ausgewertet (`selfTest` ok)
  - Offline-Demo: `examples/neutral-archipelago/demo.html` (lädt `dist/atlas.iife.js`) und eigenständig `dist/demo/neutral-archipelago.html`. Auswahl mit Details, Detailkarte, Raster, IDs, Flächen, zufälliger Wegpunkt per Operation mit Undo, Ereignisprotokoll. Per `file://` in Chromium geprüft, ohne Fehler
  - Die Demo ist nicht Teil des npm-Pakets. Nachtrag zu ADR-0012
- **ATLAS-011** (`packages/atlas/src/runtime`, `renderer/view/connect.ts`):
  - `createAtlas`: `loadProject`, `loadBundle`, `registerMap`/`unregisterMap` (bei Fehlern wird nichts geladen), Definitionen tief eingefroren und vom Aufrufer entkoppelt
  - Overlay je Karte: dynamische Objekte (validiert wie `RuntimeState`, automatische IDs), Overrides nur für `visible`, `interactive`, `state`, `style` (sonst `ATLAS_OBJECT_STATIC_IMMUTABLE`), Ebenen-Sichtbarkeit. Overrides gleich der Definition werden entfernt
  - Zusammengeführte Sicht `atlas.state()` mit stabilen Instanzen (unveränderte Karten behalten ihre Identität), Regionen-, Gebiets- (`at`, `contains`) und Koordinatenabfragen
  - Synchrone Ereignisse inkl. `"*"`; fehlerhafte Listener werden geloggt, die übrigen laufen weiter. Keine Ereignisse für wirkungslose Änderungen
  - `snapshot` (kanonisch, minimal), `restore` (atomar, Text oder Objekt, verwaiste Overrides als Warnung), `clear`, `expire`
  - `connectAtlas(view, atlas)` hält eine MapView synchron; im Browser mit Beispiel-Laufzeitstand geprüft
  - Nachtrag zu ADR-0008
- **ATLAS-012** (`packages/atlas/src/runtime/query.ts`):
  - `objects.query`: Typ, wirksame Ebene, Region (Feld oder Grenzen), Herkunft, wirksame Sichtbarkeit, Text, räumlich über Kreis, Gebiet, Gebietstyp, Rechteck oder Polygon (`intersects`/`contains`), Sortierung nach ID oder Abstand, Limit
  - `positions.validate` (alle Bedingungen mit Details), `random` und `randomMany` (Rejection Sampling im eingeschränkten Ziehbereich, zwei Züge pro Kandidat, `rejectedBy` je erster verletzter Bedingung, gegenseitiger Mindestabstand, Abbruch nach erster erschöpfter Position)
  - Standardzufall ist `atlas.random`; Prädikate erhalten die MapHandle
  - Tests: Filter- und Randfälle, jede gezogene Position besteht `validate`, Determinismus, genau zwei Züge pro Kandidat, Golden-Datei `__golden__/placement.json`. Kein Raster-Index nötig
- **ATLAS-013** (`packages/tools/src/project`):
  - `openProject`: lädt Projekt und Karten über die Sandbox, scheitert nur an Strukturfehlern, sonst Diagnosen (auch fehlende Assets). `createProject` nur in leeren Verzeichnissen
  - `apply`: Operationen, danach nur geänderte Dateien kanonisch und atomar schreiben (Karten vor Projektdatei), neue und entfernte Kartendateien, Schreibvorgänge serialisiert, Dry-Run und Fehler ohne Dateiänderung (byte-identisch geprüft)
  - Externe Änderungen per Hash erkannt → `ATLAS_REVISION_CONFLICT`, `reload`. Nur-lesen-Modus
  - Sandbox: absolute Pfade, Laufwerke, Backslash, Steuerzeichen, `..` auch prozentkodiert und Symlinks nach außen werden abgelehnt (Testsuite)
  - Asset-Import: Inhalt muss zur Endung passen (PNG, JPEG, WebP, SVG ohne Abhängigkeiten erkannt), Abmessungen, Größenlimit, SVG mit aktivem Inhalt abgelehnt, externe Verweise als Warnung, Überschreibschutz
  - Bundle-Export nur nach `exports/`, Überschreibschutz; Ergebnis entspricht dem eingecheckten Beispiel-Bundle
  - Journal `.atlas/journal.jsonl` für Operationen, Import, Export und Projektanlage
- **ATLAS-014** (`packages/tools/src/preview`, `packages/tools/fonts`):
  - Spike bestätigt resvg (Nachtrag ADR-0006): 1000 px in ~30 ms, 8k in ~1,5 s / ~215 MB, **WebP wird nicht dargestellt** (Warnung, Platzhalter), Abweichung zu Chromium 0,09 % ohne bzw. 0,5 % mit Text
  - `renderPreview`: Ausschnitt, Größe, Raster mit Beschriftung, IDs, Gebiete, Ebenen, Laufzeitstand, nummerierte Diagnosemarken mit Legende, Projektionsparameter; Bilder als Data-URI, SVG eigenständig
  - `previewProject`: Assets über die Sandbox, Ablage `.atlas/previews/<map>-<hash>.png|svg`
  - Mitgelieferte Schriften Inter und JetBrains Mono (OFL), keine Systemschriften → deterministische PNGs
  - Optionaler Browser-Rasterizer über `playwright`; Regressionstest resvg ↔ Chromium
  - Tests: Golden-SVG exakt, Golden-PNG mit Toleranz, Stichproben an projizierten Pixeln, Sichtprüfung
- **ATLAS-015** (`packages/tools/src/cli`, `bin/atlas.js`):
  - Alle Befehle aus `docs/design/CLI.md`, Hilfe je Befehl, strikte Optionsprüfung (unbekannt → Exit 2), Exit-Codes 0/1/2/3/4/70
  - Schreiben nur über Operationen (`cli:<befehl>` im Journal), `--dry-run` ohne Dateiänderung, `--json` mit genau einem Dokument
  - `writeProjectFromBundle` für `import`, `project init --template neutral` und `export --format project`
  - Abweichungen vom Entwurf (`--grid-step`, Exportziel nur unter `exports/`, Zusatzbefehle) in `docs/design/CLI.md`
  - Tests in Temp-Verzeichnissen über `runCli`, Smoke-Test der gebauten CLI in `npm run ci`
- **ATLAS-016** (`packages/tools/src/mcp`, `bin/atlas-mcp.js`, `src/workflows.ts`):
  - 20 Tools mit Annotationen, Resources laut Vertrag, Umschlag `{ ok, revision, dryRun, result, changes, diagnostics }` bzw. Fehler mit Code und Hinweis
  - Eingabeschemas per `z.fromJSONSchema` aus den Formatdefinitionen; Batch bis 500 Operationen, atomar, `failedIndex`
  - Sicherheit: festes Wurzelverzeichnis, Sandbox für alle Pfade, kein Asset-Import von außen, Export nur nach `exports/`, Nur-lesen-Modus ohne schreibende Tools, Journal `mcp:<tool>`
  - Abläufe, die CLI und MCP teilen, liegen in `workflows.ts` (CLI darauf umgestellt)
  - Abweichungen vom Entwurf in `docs/mcp/MCP-VERTRAG.md`
- **ATLAS-017** (`packages/editor`):
  - Layout nach Brief §15, Texte deutsch in `ui/text.ts`, hell und dunkel, schmale Fenster mit Eigenschaften unter der Karte
  - Öffnen: Projektordner (File System Access API), Bundle-Upload, neues Projekt, eingebautes Beispiel; Speichern: nur geänderte Dateien, Konfliktprüfung mit Neu laden/Überschreiben, Speichern unter, Bundle-Download byte-gleich mit `atlas export`
  - Store mit Operationen, Karte, Auswahl und „ungespeichert“; Auswahl zwischen Karte, Listen und Eigenschaften synchron
  - Build mit esbuild statt Vite (Nachtrag ADR-0002): `npm run editor`, `dist/index.html` als einzelne Datei
  - Tests: Node (Laden/Speichern mit Handle-Attrappe, Gleichheit mit `openProject` und CLI-Export), Chromium (Layout, Auswahl, Koordinaten, Zoom, neues Projekt, Speichern in OPFS, Konflikte, Bundle-Download/-Upload, Befunde)
- **ATLAS-018** (`packages/editor`):
  - Werkzeuge: Auswahl mit Eckpunkt-Griffen (ziehen, einfügen, Doppelklick löscht), Verschieben per Drag & Drop, Marker, Linie, Gebiet; Tastenkürzel V/M/P/L/G, Enter/Esc, Entf, Strg+Z/Strg+Y
  - Eingaben werden auf ein zur Kartengröße passendes Raster gerundet (1000 Einheiten → 0,1); Klicks außerhalb der Kartengrenzen werden abgewiesen
  - Eigenschaften bearbeitbar (Objekt, Gebiet, Region, Karte), Punkte als Text, Metadaten als JSON; ungültige Eingaben werden gemeldet und nicht übernommen
  - Undo/Redo über die inversen Operationen aus `applyOperations` (200 Schritte); ein Ziehen ist ein Schritt, die Vorschau läuft auf einer Kopie des Zustands
  - Ebenen, Regionen (optional mit erweiterten Kartengrenzen), neue Karten, Suche und Typfilter, Hintergrundbild einer Region importieren (`assets/<name>`), neue Bilder werden beim Speichern geschrieben
  - Projekte ohne passende Typen bekommen beim ersten Element einen Standardtyp (`marker`, `line`, `shape`, `area`)
  - Fehlerbehebung in der MapView: Gebietsauswahl bleibt bei `setState` erhalten
  - Nicht enthalten (später oder bei Bedarf): Objekttypen und Stile im Editor konfigurieren, Verknüpfungen (`links`) bearbeiten, Karten löschen, Mehrfachauswahl, Einrasten an anderen Objekten
- **ATLAS-019** (`packages/editor`):
  - Testmodus (Taste T) auf eigener Atlas-Instanz (`TestSession`): Testobjekte nur im Laufzeit-Overlay, Kartendefinition gesperrt, Speichern schreibt nur Definitionen (Browsertest prüft die Datei)
  - Bedingungen (Regionen, Gebietstypen in/nicht in, Mindestabstand je Typ) als Platzierungsbedingungen der Laufzeit-API, auf der Karte sichtbar; Zufallspositionen mit Startwert, Ablehnungsgründe; Positionsprüfung per Klick mit Einzelergebnissen
  - Testobjekte verschieben, ein-/ausblenden, entfernen; statische Objekte und Ebenen per Override ein-/ausblenden; Zurücksetzen
  - Validierungsliste mit Sprung zum Befund (auch auf andere Karten)
  - Fehlende Standardebene eines Typs: Testobjekte landen auf der obersten Ebene
- **ATLAS-020** (Agenten):
  - `docs/mcp/SKILL.md`: Einrichtung, Modell, Ablauf in 12 Schritten, Vorschau lesen, sicher schreiben (Dry-Run, `expectedRevision`, Batch), Fehlercodes mit Abhilfe, Rezepte, Regeln
  - Der Skill ist die einzige Quelle von `atlas://guide` (generiert, Test gegen Abweichung und fehlende Tools)
  - `scripts/agent-workflow.mjs`: Brief §19 Schritt 1–11 über einen echten MCP-Client gegen den gebauten `atlas-mcp`, inklusive Fehlversuchen (unbekannter Typ, ungültige Position, Objekt außerhalb) und Korrektur; erzeugt `docs/mcp/TRANSCRIPT.md` und zwei Vorschaubilder, `npm run smoke` prüft die Aktualität
  - Fehlerbehebung im MCP-Server: kein absoluter Pfad in der Meldung „kein Projekt“
- **ATLAS-021** (`examples/karibik`):
  - Zwölf Orte aus `welt18.json` (nur gelesen): Spiel-ID = Objekt-ID, Koordinaten 0–100 unverändert, `metadata.slot`/`gebiet`; Spanish Town als `inland-town`, sonst `port`
  - Landflächen neu gezeichnet (Landpfad des Spiels als Vorlage), so dass Häfen an Küsten liegen; dazu Riffe, Nebelbank, Landweg Port Royal – Spanish Town
  - Laufzeitstand: aktueller Ort, geplante Reise (auf See), Missionsmarker aus `positions.random` mit Startwert
  - Erweiterung `inseln-ost` als Operations-Batch: Karte wächst auf 130 Breite, keine Ortskoordinate ändert sich
  - Platzhalter-Seekarte aus den Landflächen generiert, Bundle mit eingebettetem Bild, `validate --strict` im Smoke-Test
- **ATLAS-022** (`examples/karibik`, Karte `stadt-port-royal`):
  - Raum der Spielszene 0,0,1200,360; neun Gebäude aus `welt18.json` mit Spiel-ID, elf Gebäudetypen als Objekttypen (`metadata.gameType`)
  - Kai und Markt als Flächen, sonst Punkte; Hafenbecken und Hafenstraße als Gebiete; Positionen nach Gebäudetyp, alte feste Plätze in `metadata.heroSlot`
  - Verknüpfung Ort ↔ Stadt (`links`, `parent`), Platzhalter-Panorama aus den Gebäuden, Bundle mit beiden Karten
- **ATLAS-023** (`examples/integration`):
  - Adapter-Vorlage `adapter.js` für das Spiel-Team: aktueller Ort, geplante Reise, Missionsmarker, Stadtansicht, Rückrufe mit Slot und Gebäude-ID, Spielstand
  - Offline-Seite mit Platzhalter-Spiel (committet mit Verweis auf den Build, eingebettet unter `dist/demo/karibik-integration.html`), Einbauanleitung
  - Integrationsvertrag §4 an die tatsächliche API angepasst
- **ATLAS-028** (`docs/handbuch/`, `llms.txt`):
  - Handbuch in sechs Kapiteln: Fähigkeiten und Grenzen, Installation (lokale Pakete über `npm run pack:local`), Bibliothek, CLI, Editor, MCP-Server
  - MCP-Einrichtung für Claude Code, Claude Desktop, Codex, VS Code (Copilot), Gemini CLI und Cursor, geprüft an den Primärquellen der Hersteller (Cursor nicht erreichbar, als ungeprüft markiert)
  - KI-Einstieg `llms.txt`, Skill-Setup erweitert; Beispiele und Konfigurationen sind durch Tests abgesichert
- **ATLAS-027** (Steuerbilder):
  - `buildControlImage` im Renderer (DOM-frei): Maske, Linien, Segmente; beliebige Größe, `fit` `contain`/`cover`/`stretch`; Gebiets- und Objekttypen wählbar, Punkte nie
  - PNG über resvg ohne Kantenglättung (exakte Farben), `worldBounds` und Platzierung für das Zurückführen eines generierten Bildes
  - CLI `atlas control-image`, MCP `atlas_control_image` (Nur-lesen erlaubt, Resource wie Vorschau), Handbuchkapitel 7

## Offene Aufgaben
- OD-03 Lizenz (Projektinhaber). Bis dahin keine LICENSE-Datei und keine Veröffentlichung auf npm
- Referenzbilder liefern (`references/README.md`). Die Karibik-Referenz nutzt bis dahin einen Platzhalter; ATLAS-022 (Stadtansicht) braucht `port-royal.webp` optional
- Arbeitspakete ATLAS-024 (braucht den Einbau im Spiel), ATLAS-025 und ATLAS-026
- Bei Bedarf eines Konsumenten: Darstellung mit unterschiedlichem Maßstab in x und y (gestreckte Karte wie heute im Spiel); bisher bewusst gleicher Maßstab
- Objekttypen und Marker-Stile im Editor konfigurieren (Brief §15) ist noch offen; bisher nur über JSON, CLI oder MCP

## Bekannte Probleme / Einschränkungen
- TypeScript ist auf 6.0 gepinnt, weil typescript-eslint TS 7 noch nicht unterstützt (Nachtrag ADR-0002).
- Der Pfad „Dokument wurde migriert“ (`migratedFrom`) in `readDocument` ist erst mit Schema-Version 2 testbar. Der Migrationsmechanismus selbst ist mit eingeschleusten Schritten getestet.
- `ATLAS_OBJECT_OVERLAP` (Info-Diagnose) ist dokumentiert, aber bewusst noch nicht umgesetzt.
- resvg stellt WebP-Bilder nicht dar (Vorschau zeigt Platzhalter und warnt; im Browser-Renderer und in der MapView funktioniert WebP).
- Releases `v0.6.0` (0.1 bis 0.6) und `v0.7.0` (0.7) liegen auf `main`, `develop` ist auf demselben Stand. Die Tags legt der Projektinhaber an (Tag-Push ist aus der Arbeitsumgebung gesperrt). Entschieden: Den Adapter im Spiel baut das Spiel-Team (OD-05).

## Architekturentscheidungen
ADR-0001 bis ADR-0012 angenommen (`docs/adr/README.md`). Nachträge: ADR-0002 (TypeScript-Version), ADR-0009 (ID-Bereich pro Karte, generierte Schemas, keine Rundung).

## Testergebnisse (2026-12-18, `npm run ci`, nach ATLAS-027)
- Format, Lint, Typecheck (inkl. DOM-frei), Schema-Prüfung und Build: ✅
- Vitest: 679 Tests ✅ (davon 29 mit Chromium), darunter:
  - Eigenschaftstests der Koordinaten (feste Seeds)
  - Vertragstest Core ⇔ Ajv: Beispiele, Negativfälle, 600 Mutationen, Operations-Batches, keine Abweichung
  - Generierte Schemas entsprechen den eingecheckten
  - Undo-Rundreise für jede Operationsart (gleiche Revision)
  - Zufall gegen unabhängige Referenzwerte, `selfTest()` vollständig grün
  - Beispielbilder und Bundle aktuell, Bundle-Rundreise verlustfrei
  - Steuerbilder: Maske pixelgenau gegen Punkt-in-Polygon (auch gestreckt), exakte Segmentfarben, Größen und Ausschnitte, CLI-Optionen und Überschreibschutz, MCP auch im Nur-lesen-Modus, Beispiele aus Kapitel 7 laufen
  - Handbuch: Links gültig, CLI-Rundgang und Node-Beispiel laufen, HTML-Beispiel in Chromium, MCP-Konfigurationen einheitlich
  - Integrationsbeispiel in Chromium: Orte anklicken, Mission auf See und reproduzierbar, Speichern/Laden, Stadtansicht mit Gebäude-ID, keine Netzwerkanfragen
  - Karibik: Spieldaten, Gebäude von Port Royal, Verknüpfung Welt ↔ Stadt, Küstenlage, Route auf See, Missionsmarker reproduzierbar und nicht an Land, Erweiterung ohne Koordinatenänderung
  - Szene: Golden-SVGs, Wohlgeformtheit, Stil-, Ebenen-, Kamera- und Platzierungsregeln
  - MapView in Chromium: Hover, Klick, Ziehen, Rad, Pinch, Tastatur, API, Größenänderung
  - Browser-Build: Budget, Einbettbarkeit, globales `Atlas`; eigenständige Demo im Browser
  - Runtime: Overlay-Regeln, Ereignisse, Snapshot-Rundreise mit dem Beispiel-Laufzeitstand, atomares `restore`, `expire`; MapView folgt dem Overlay im Browser
  - Abfragen und Platzierung: Golden-Datei, Determinismus, Gültigkeit aller gezogenen Positionen
  - Vorschau: Golden-SVG und -PNG, resvg ↔ Chromium unter 1,5 % Pixelabweichung
  - Editor: Laden/Speichern, Geometrie, Operationen, Undo/Redo, Bildimport und Testmodus in Node; Oberfläche, Dateiablauf und alle Werkzeuge mit echten Maus- und Tastatureingaben in Chromium; Bundle-Download byte-gleich mit dem CLI-Export
  - MCP: alle Tools über den SDK-Client (gültig, Schemafehler, fachlicher Fehler, Dry-Run byte-identisch), Batch-Atomarität, Path-Traversal, Resources, STDIO nur JSON-RPC auch bei Debug-Logs, Agentenworkflow Brief §19, Skill = `atlas://guide`; Smoke-Test des gebauten `atlas-mcp` und Beispieltranskript aktuell
  - CLI: alle Befehle, Exit-Codes, `--json`, `--dry-run` byte-identisch, Überschreibschutz, Import/Export-Rundreise, Determinismus von `position random`
  - Projektdateien in Temp-Verzeichnissen: Schreiben, Dry-Run/Fehler byte-identisch, externe Änderungen, Path-Traversal- und Symlink-Suite, Asset-Import, Export gleich Beispiel-Bundle
- Coverage gesamt: Statements 98,2 %, Branches 93,7 %
- Schwellen (aktiv): `core/geometry` 95 %, `core/coords` 95 %, `core/model` 90 % (ist 91,9 % Branches), `ops` 90 % (ist 92,3 % Branches), `renderer/scene` 90 % (ist über 90 % Branches), `renderer/view` 90 % (ist 100 %), `runtime` 90 % (ist 95,6 % Branches in `atlas.ts`, 97,6 % in `query.ts`), `tools/project` 90 %, `tools/preview` 90 % (ist 94,7 % Branches), `tools/cli` 80 % Branches / 90 % Zeilen (ist 83,4 % / 96 % in `commands.ts`), `tools/mcp` 85 % Branches / 90 % Zeilen (ist 91,1 % / 97,1 %), `editor/src` 90 % (ohne `ui/`, das in Chromium läuft)

## Nächster empfohlener Schritt
Version 0.7 ist inhaltlich vollständig (ATLAS-021 bis 023, 027, 028). Release 0.7.0 ist auf `main` (vom Projektinhaber freigegeben). ATLAS-024 folgt, sobald das Spiel-Team den Adapter eingebaut hat; bis dahin ist ATLAS-025 (Konsolidierung) möglich. Offen bleibt die Lizenz (OD-03).
