# Atlas – Öffentliche API (Entwurf v0)

Status: **freigegebener Entwurf (2026-12-17)**. Die Implementierung erfolgt schrittweise, und der Stand je Funktion steht in STATE.md. Die Signaturen sind der Vertrag, gegen den ab v0.1 Vertragstests geschrieben werden.
Grundlagen: ADR-0003 bis ADR-0011. Datenformate: `docs/design/DATENMODELL.md`, `schemas/`.

## Einstiegspunkte

| Import | Umgebung | Inhalt |
|---|---|---|
| `atlas-kartographer` | überall | `createAtlas`, Typen, Geometrie, Koordinaten, Validierung, Operationen, Zufall, Fehler |
| `atlas-kartographer/renderer` | Szene: überall, View: Browser | `buildScene`, `createMapView`, Stiltypen |
| `window.Atlas` (IIFE, `dist/atlas.iife[.min].js`) | Browser, auch ohne npm | Bibliothek wie `atlas-kartographer`, Renderer unter `Atlas.renderer` |
| `atlas-kartographer-tools` | Node | `openProject`, `createProject` (ATLAS-013), `renderPreview`, `previewProject` (ATLAS-014), `createAtlasMcpServer`, CLI |

## Atlas-Instanz (implementiert in ATLAS-011)

```ts
const atlas = createAtlas({
  random?: RandomSource,          // Standard: createSeededRandom(0)
  logger?: Logger | null,         // Standard: silent
  freeze?: boolean,               // Standard: true (Definitionen und gelieferte Objekte tief eingefroren)
});

// Projekt / Karten registrieren. Bei Fehlern wird nichts geladen, die Diagnosen kommen zurück.
atlas.loadProject(project: ProjectDefinition, maps: MapDefinition[]): Diagnostic[]   // ersetzt alles, verwirft Overlays
atlas.loadBundle(bundle: AtlasBundle | string): Diagnostic[]
atlas.registerMap(map: MapDefinition): Diagnostic[]   // wirft ATLAS_ID_DUPLICATE; Verweise auf noch nicht
                                                      // registrierte Karten (links, parent) sind hier Warnungen
atlas.unregisterMap(mapId: string): void              // verwirft auch das Overlay der Karte
atlas.listMaps(): MapSummary[]                        // { id, name, bounds, regions, layers, areas, staticObjects, dynamicObjects }
atlas.hasMap(mapId): boolean
atlas.map(mapId: string): MapHandle                   // wirft ATLAS_MAP_UNKNOWN
atlas.types: { objects: ObjectTypeDefinition[], areas: AreaTypeDefinition[] }
atlas.random: RandomSource

atlas.on(event | "*", listener): Unsubscribe          // Modellereignisse, siehe unten
atlas.runtime: RuntimeApi
atlas.state(): ProjectState                           // zusammengeführte Sicht für Szene und MapView (gecacht)
atlas.exportProject(): { project: ProjectDefinition, maps: MapDefinition[] }   // nur Definitionen, kanonisch
atlas.selfTest(): SelfTestReport                      // core + runtime
```

Ohne `loadProject` (nur `registerMap`) entfallen projektabhängige Prüfungen (Typen, Stile).

## MapHandle

```ts
interface MapHandle {
  readonly id: string;
  definition(): Readonly<MapDefinition>;               // ohne Overlay
  view(): Readonly<MapDefinition>;                     // Definition + Overlay (gleiche Instanz bis zur nächsten Änderung)

  regions: {
    list(): Region[];  get(id): Region | undefined;
    at(point: Vec2): Region[];                         // Regionen, deren Bounds den Punkt enthalten
  };
  layers: {
    list(): Layer[];
    setVisible(layerId, visible): void;                // Laufzeit-Override
  };
  objects: {
    get(id): MapObject | undefined;                    // zusammengeführte Sicht
    list(f?: { origin?: 'static' | 'dynamic' | 'any' }): MapObject[];
    origin(id): 'static' | 'dynamic' | undefined;
    query(q?: ObjectQuery): MapObject[];               // ATLAS-012
    create(input: ObjectInput): MapObject;             // dynamisch (Overlay); ohne id: `<type>-<n>`
    upsert(input: ObjectInput): MapObject;             // dynamisch, ersetzt gleiche ID
    update(id, patch: ObjectPatch): MapObject;         // dynamisch: alles, statisch: nur Darstellungszustand
    move(id, to: Vec2 | Geometry): MapObject;          // nur dynamisch, sonst ATLAS_OBJECT_STATIC_IMMUTABLE;
                                                       // Vec2 verschiebt Linien/Polygone mit ihrem Bounding-Box-Mittelpunkt
    remove(id): void;                                  // nur dynamisch
    setVisible(id, visible): void;
    setInteractive(id, interactive): void;
    setState(id, state: string | null): void;
  };
  areas: {
    list(filter?: { types?: string[] }): Area[];
    get(id): Area | undefined;
    at(point: Vec2, filter?): Area[];                  // alle überlappenden Gebiete
    contains(areaId, point): boolean;
  };
  coords: {
    imageToWorld(regionId, uv: Vec2): Vec2;
    worldToImage(regionId, p: Vec2): Vec2;
    pixelToWorld(regionId, px: Vec2): Vec2;            // Bildpixel des Regionsbildes
    worldToPixel(regionId, p: Vec2): Vec2;
  };
  positions: {                                         // ATLAS-012, Zufall: options.random oder atlas.random
    validate(p: Vec2, c: PlacementConstraints): PositionCheck;
    random(c: PlacementConstraints, o?: { random?: RandomSource; maxAttempts?: number }): PlacementResult;
    randomMany(n, c, o?): PlacementResult[];           // berücksichtigt gegenseitigen Mindestabstand
  };
}
```

### ObjectQuery (implementiert in ATLAS-012)

```ts
{ types?: string[]; layers?: string[]; regions?: string[];
  origin?: 'static' | 'dynamic' | 'any';               // Standard any
  visible?: boolean;
  within?: { circle: { center: Vec2; radius: number } }
         | { area: string } | { areaType: string } | { bbox: Rect } | { polygon: Vec2[] };
  text?: string;                                       // Name/ID enthält (case-insensitive)
  sort?: 'id' | 'distance';                            // distance nur mit circle
  limit?: number; }
```
Linien und Polygone zählen als „innerhalb“, wenn **irgendein Teil** den Bereich schneidet. Wahlweise gilt `mode: 'intersects' | 'contains'`.

Festlegungen:
- Abgefragt wird die zusammengeführte Sicht (Definition + Overlay). Ergebnis nach `id` sortiert, bei `distance` nach Abstand zum Kreismittelpunkt, Gleichstand nach `id`.
- `layers` prüft die wirksame Ebene (`layer`, sonst `defaultLayer` des Typs). `visible` heißt: Objekt sichtbar **und** seine Ebene sichtbar.
- `regions` prüft `object.region`, wenn gesetzt, sonst ob die Geometrie die Regionsgrenzen berührt.
- Rand zählt als innen. `polygon` darf offen oder geschlossen angegeben werden.
- Ungültige Eingaben → `ATLAS_ARGUMENT_INVALID`, unbekannte Gebiete, Gebietstypen oder Regionen → `ATLAS_REF_UNKNOWN`.

### PlacementConstraints (implementiert in ATLAS-012)

```ts
{ bounds?: Rect;                                       // Standard: map.bounds
  regions?: string[];
  inAreas?: string[];  inAreaTypes?: string[];         // ODER-verknüpft innerhalb, UND zwischen Feldern
  notInAreas?: string[]; notInAreaTypes?: string[];
  minDistanceToObjects?: { distance: number; types?: string[]; origin?: 'static'|'dynamic'|'any' };
  minDistanceTo?: { point: Vec2; distance: number }[];
  maxDistanceTo?: { point: Vec2; distance: number }[];
  predicate?: (p: Vec2, map: MapHandle) => boolean;    // nur API, nicht CLI/MCP
}
PositionCheck   = { valid: boolean; checks: { constraint: string; ok: boolean; detail?: unknown }[] }
PlacementResult = { ok: true; position: Vec2; attempts: number }
                | { ok: false; error: 'ATLAS_PLACEMENT_EXHAUSTED'; attempts: number; rejectedBy: Record<string, number> }
```
Algorithmus: Rejection Sampling im Schnitt aus Bounds, Regionen und den Bounding-Boxen von `inAreas`/`maxDistanceTo`. Zwei Zufallszüge pro Kandidat, deterministisch (ADR-0010).

Festlegungen:
- Prüfreihenfolge (zugleich Schlüssel von `rejectedBy` und `checks`): `bounds`, `regions`, `inAreas`, `inAreaTypes`, `notInAreas`, `notInAreaTypes`, `minDistanceTo`, `maxDistanceTo`, `minDistanceToObjects`, `minSpacing`, `predicate` (`PLACEMENT_CONSTRAINTS`). Gezählt wird pro Kandidat die erste verletzte Bedingung.
- `bounds` wird immer auf die Kartengrenzen beschnitten; auch `inAreaTypes` begrenzt den Ziehbereich. Ist er leer: `{ ok: false, attempts: 0, rejectedBy: { samplingArea: 1 } }`.
- `validate` prüft alle Bedingungen ohne Abbruch; `detail` nennt z. B. das getroffene Gebiet, den Restabstand oder das zu nahe Objekt.
- `minDistanceToObjects` misst zur Geometrie (Linien, Polygone mit Innenfläche = 0) aller passenden Objekte der zusammengeführten Sicht, unabhängig von der Sichtbarkeit.
- Optionen: `{ random?, maxAttempts? = 1000 }`. `randomMany(n, c, { minSpacing? })`: Mindestabstand der neuen Positionen untereinander, Standard `minDistanceToObjects.distance` oder 0. Bricht nach der ersten erschöpften Position ab; diese ist dann der letzte Eintrag.
- `predicate(p, map)` erhält die MapHandle; nur `true` gilt als erfüllt.
- Die reinen Funktionen `queryObjects`, `validatePosition`, `randomPosition`, `randomPositions` (über einem `QueryContext`) sind für Tools und MCP exportiert. Ein Raster-Index ist noch nicht nötig (Messung bei Bedarf).

## Laufzeit (`atlas.runtime`)

```ts
snapshot(): RuntimeState                               // nur Overlay, kanonisch; Karten ohne Overlay fehlen
restore(state: RuntimeState | string): Diagnostic[]    // ersetzt Overlay vollständig, migriert ältere Stände;
                                                       // bei Fehlern unverändert, verwaiste Overrides = Warnung und verworfen
clear(mapId?): void
expire(now: number): string[]                          // entfernt Objekte mit expiresAt <= now, liefert IDs (je Karte sortiert)
```

Regeln des Overlays (ADR-0008):
- Dynamische Objekte werden wie im `RuntimeState` validiert (Typ, Geometrieart, Ebene, Region, Stil, Verweise). Fehler → `ATLAS_VALIDATION_FAILED` mit `details.diagnostics`, Warnungen (z. B. außerhalb der Karte) werden geloggt.
- Statische Objekte: nur `visible`, `interactive`, `state`, `style` (`OVERRIDABLE_PROPERTIES`), sonst `ATLAS_OBJECT_STATIC_IMMUTABLE`. Ein Override, der dem Definitionswert entspricht (mit Standard `visible`/`interactive` = true, `state` = null), wird entfernt; der Snapshot bleibt minimal.
- `update(id, { key: undefined })` entfernt die Eigenschaft eines dynamischen Objekts bzw. den Override.
- Ebenen-Sichtbarkeit (`layers.setVisible`) wird ebenso als Override gespeichert.

## Renderer-Anbindung

```ts
const view = renderer.createMapView(el, atlas.state(), { map: "archipelago" });
const stop = renderer.connectAtlas(view, atlas);       // setState(atlas.state()) nach jedem Modellereignis
```

## Modellereignisse

`object:created | object:updated | object:removed | object:expired | layer:visibility | map:registered | map:unregistered | runtime:restored | runtime:cleared`, dazu `"*"` für alle.
Payload `{ type, map?, id?, object?, previous?, visible? }`. Änderungen ohne Wirkung lösen kein Ereignis aus. Die Ereignisse werden **synchron** nach der Änderung ausgelöst. Wirft ein Listener, wird der Fehler geloggt und die Weitergabe an die übrigen Listener nicht abgebrochen.

## Operationen (implementiert in ATLAS-005)

Einziger Schreibweg für Definitionen (ADR-0007). Rein: Die Eingabe wird nie verändert, der neue Zustand ist ein neues Objekt.

```ts
applyOperations(state: ProjectState, ops: Operation[], o?: {
  dryRun?: boolean;                 // nur zurückgegeben; Persistenz entscheidet der Aufrufer
  validate?: 'errors' | 'none';     // Standard 'errors'
  expectedRevision?: string;        // optimistisches Sperren → ATLAS_REVISION_CONFLICT
}): OperationResult

// Operation (Feld `op`):
//   project.update {set}
//   objectType.upsert {value} | objectType.remove {id}
//   areaType.upsert {value}   | areaType.remove {id}
//   style.upsert {id, value}  | style.remove {id}
//   map.create {value, file?} | map.update {map, set} | map.remove {map}
//   region.create {map, value, extendBounds?} | region.update {map, id, set} | region.remove {map, id}
//   layer.* | object.* | area.*  (create {map, value} | update {map, id, set} | remove {map, id})
// Patch `set`: Schlüssel setzen, `null` entfernt den Schlüssel, `id` ist nicht änderbar.

OperationResult =
  | { ok: true; dryRun; state; changes: Change[]; inverse: Operation[]; diagnostics; revision; previousRevision }
  | { ok: false; dryRun; error: AtlasErrorJson; failedIndex?: number; diagnostics }

computeRevision(state): string          // "r-" + 14 Hex-Zeichen, inhaltsbasiert ($schema, Reihenfolge egal)
validateOperation(value, path?): Diagnostic[]
validateOperationBatch(value): Diagnostic[]   // Dokument { operations: [...] }, Datei *.ops.json
generateOperationsSchema(), OPERATIONS_SCHEMA_FILE
```

Regeln:
- **Atomar:** Schlägt eine Operation fehl, wird nichts übernommen. `failedIndex` nennt die Operation.
- **Validierung danach:** Neue Fehler im Ergebnis lehnen den Batch ab (`ATLAS_VALIDATION_FAILED`, die neuen Fehler stehen in `diagnostics`). Bereits vorhandene Fehler blockieren nicht, damit kaputte Projekte schrittweise reparierbar sind. `failedIndex` zeigt auf die Operation, die die betroffene Entität, sonst das Projekt, sonst die Karte zuletzt berührt hat.
- **Undo:** `inverse` auf `state` angewendet stellt den vorherigen Inhalt her (gleiche Revision).
- **Leere Änderungen** (Patch ohne Wirkung, identisches Upsert) erzeugen keine `changes` und kein `inverse`.
- `map.create` ergänzt leere Listen, eine Ebene `default` und den Eintrag in `project.maps` (Standarddatei `maps/<id>.map.json`).
- `region.create` erweitert `map.bounds` auf die Regionsgrenzen, außer bei `extendBounds: false`.

## Validierung, Import und Export

```ts
validateProject(state: ProjectState, o?: { assets?: AssetResolver }): Diagnostic[]
validateRuntimeState(state, atlas): Diagnostic[]
serialize(def): string                                 // kanonisches JSON (ADR-0009)
migrate(json: unknown): { value; from: number; to: number; diagnostics }
```

### Bundle (implementiert in ATLAS-007)

```ts
createBundle(state, o?: { embedAssets?: (path) => Uint8Array | undefined; validate?: boolean }): AtlasBundle
// wirft ATLAS_VALIDATION_FAILED (Projekt hat Fehler) und ATLAS_ASSET_MISSING (details.missing: alle fehlenden Pfade)
readBundle(text | value, o?: { file? }):
  | { ok: true; bundle; state: ProjectState; assets: Record<path, dataUri>; diagnostics }
  | { ok: false; diagnostics }                       // nur bei kaputtem JSON oder falscher Struktur, wirft nie
collectAssetPaths(state): string[]                   // Hintergründe und Icons, sortiert
toDataUri(path, bytes) · fromDataUri(uri) · encodeBase64 · decodeBase64 · mediaTypeOf(path)

AtlasBundle = { $schema?; schemaVersion: 1; format: "atlas-bundle";
                project; maps: MapDefinition[]; assets?: Record<path, "data:image/...;base64,..."> }
```
Kanonisch schreiben mit `serializeDocument("bundle", bundle)`. Schema: `schemas/bundle.schema.json`. Unterstützte Bildtypen: svg, png, webp, jpg/jpeg, gif.

## Projektdateien (`atlas-kartographer-tools`, implementiert in ATLAS-013)

```ts
createProject(dir, { id, name, description?, clock?, journal? }): Promise<string>
// nur in leerem Verzeichnis (versteckte Einträge wie .git erlaubt), sonst ATLAS_WRITE_WOULD_OVERWRITE

openProject(dir, { logger?, clock?, readOnly?, journal? = true }):
  Promise<{ ok: true; project: ProjectDirectory; diagnostics } | { ok: false; diagnostics }>
// scheitert nur an fehlender/kaputter Projektdatei, kaputten oder fehlenden Kartendateien, Pfaden außerhalb;
// fehlende Assets u. Ä. sind Diagnosen

interface ProjectDirectory {
  root; sandbox; readOnly;
  state(): ProjectState; revision(): string; diagnostics(): Diagnostic[];
  externalChanges(): Promise<string[]>;             // Dateien, die seit Laden/Schreiben extern geändert wurden
  reload(): Promise<Diagnostic[]>;                  // bei Fehler bleibt der alte Stand
  apply(ops, { dryRun?, expectedRevision?, validate?, tool? }): Promise<OperationResult & { files: string[] }>;
  importAsset({ from, to? = "assets/<name>", allowExternal?, overwrite?, maxBytes? = 50 MB, dryRun?, tool? }): Promise<ImportedAsset>;
  exportBundle({ file: "exports/*.json", embedAssets?, overwrite?, dryRun?, tool? }): Promise<ExportResult>;
}
```

Regeln:
- **Schreiben** nur über Operationen. Geschrieben werden nur geänderte Dateien, kanonisch, je Datei atomar (temporäre Datei, `fsync`, `rename`), Kartendateien vor `atlas.project.json`. Neue Karten erhalten `maps/<id>.map.json`, entfernte Karten verlieren ihre Datei. Schreibvorgänge einer Instanz laufen nacheinander.
- **Externe Änderungen:** Vor dem Schreiben wird der Hash jeder betroffenen Datei mit dem Stand beim Laden verglichen. Abweichung → `ATLAS_REVISION_CONFLICT`, nichts wird geschrieben; `reload()` und erneut anwenden.
- **Sandbox** (`checkRelativePath`, `createSandbox`): nur projektrelative Pfade mit `/`. Abgelehnt (`ATLAS_PATH_OUTSIDE_PROJECT`): leer, absolut, Laufwerksbuchstaben, Backslash, Steuerzeichen/NUL, `.`/`..`-Segmente auch prozentkodiert, Symlinks, die aus dem Projekt führen. Das gilt auch für Kartendateien und Assets aus `atlas.project.json`.
- **Asset-Import:** Ziel unter `assets/`, Typen png, jpg/jpeg, webp, svg. Der Inhalt muss zur Endung passen (`ATLAS_ASSET_PATH_INVALID`); Abmessungen werden gelesen. SVG mit Skripten, Event-Handlern, `javascript:` oder `foreignObject` wird abgelehnt, externe Verweise erscheinen als Warnung. Quelle nur im Projekt; `allowExternal` ist für die CLI gedacht, nie für MCP. Bestehende Ziele mit anderem Inhalt brauchen `overwrite`.
- **Export:** nur nach `exports/*.json`. Bestehende Dateien mit anderem Inhalt brauchen `overwrite` (`ATLAS_WRITE_WOULD_OVERWRITE`), gleicher Inhalt wird nicht neu geschrieben.
- **Journal:** `.atlas/journal.jsonl`, eine Zeile je Schreibvorgang `{ time, tool, action, operations?, revisionBefore?, revisionAfter?, files }` (`readJournal` überspringt eine abgerissene letzte Zeile).
- **Nur lesen:** `readOnly` lehnt Schreibvorgänge mit `ATLAS_ARGUMENT_INVALID` ab; Dry-Runs bleiben erlaubt.
- Atomar ist jede einzelne Datei, nicht ein Satz mehrerer Dateien: Bricht der Prozess zwischen zwei Dateien ab, meldet das nächste Öffnen die Unstimmigkeit als Diagnose.

## Vorschau (`atlas-kartographer-tools`, implementiert in ATLAS-014)

```ts
renderPreview(state: ProjectState, options: PreviewOptions, assets?: (path) => Uint8Array | undefined): Promise<PreviewResult>
previewProject(project: ProjectDirectory, options: PreviewOptions & { save?: boolean = true }): Promise<PreviewResult & { file? }>
// speichert unter .atlas/previews/<map>-<hash12>.png|svg (auch im Nur-lesen-Modus: Zwischenspeicher, keine Projektdaten)

PreviewOptions = {
  map; view?: "map" | { region } | { objects: id[] } | { areas: id[] } | Rect;
  width?; height?;                  // 1…8192, Standard 1024 auf der langen Seite, Seitenverhältnis aus dem Ausschnitt
  padding? = 16; layers?; areas? = false; backgrounds? = true;
  grid?: boolean | number;          // true: 1-2-5-Schrittweite (~100 px), mit Achsenbeschriftung
  ids?; diagnostics?: boolean | Diagnostic[];   // true: validateProject; nummerierte Markierungen + Legende
  runtimeState?; states?; theme?;
  format? = "png" | "svg"; renderer? = "resvg" | "browser"; fonts?: string[];
}
PreviewResult = { map; width; height; camera; gridStep?;
                  projection: { worldToPixel: Affine; pixelToWorld: Affine };   // Vorschaupixel ↔ Welt
                  svg; png?: Uint8Array; legend: { n; id; severity; codes }[]; warnings: string[] }
niceGridStep(zoom, targetPx?) · previewSize(bounds, o) · rasterizeResvg(svg, fonts?) · rasterizeBrowser(svg, w, h)
BUNDLED_FONTS · MAX_PREVIEW_SIZE = 8192 · DEFAULT_PREVIEW_SIZE = 1024
```
- Die Szene ist `buildSceneModel`/`renderSceneSvg` des Renderers; die Vorschau ergänzt nur Rasterbeschriftung, Diagnosemarken und Legende.
- Bilder werden als Data-URI eingebettet. Fehlende Bilder ergeben einen Platzhalter und eine Warnung. WebP stellt resvg nicht dar (Warnung; `renderer: "browser"` kann es).
- resvg lädt keine Systemschriften, sondern Inter und JetBrains Mono aus `packages/tools/fonts` (OFL). Gleiche Eingaben ergeben ein byte-identisches SVG und ein pixelgleiches PNG.
- `renderer: "browser"` braucht das optionale Paket `playwright`, sonst `ATLAS_ARGUMENT_INVALID`.
- Fehler: `ATLAS_MAP_UNKNOWN`, `ATLAS_REF_UNKNOWN`/`ATLAS_OBJECT_UNKNOWN` (Ausschnitt), `ATLAS_ARGUMENT_INVALID` (Optionen), `ATLAS_VALIDATION_FAILED` (Laufzeitstand nicht anwendbar).

## Steuerbilder (implementiert in ATLAS-027)

```ts
// atlas-kartographer/renderer, DOM-frei
buildControlImage(state: ProjectState, options: ControlImageOptions): ControlImage
controlProjection(section: Rect, { width?, height?, fit? }): { width; height; fit; worldToPixel: Affine }
ControlImageOptions = {
  map; kind? = "mask" | "lines" | "segments"; view?: FitTarget;   // Ausschnitt wie bei der Vorschau
  width?; height?;                  // 1…8192; ohne Angabe 1024 auf der langen Seite, eine Seite: die andere folgt
  fit? = "contain" | "cover" | "stretch";   // nur wenn beide Seiten gegeben sind
  areaTypes?: string[];             // Standard: alle Gebietstypen der Karte (Projektreihenfolge), spätere oben
  objectTypes?: string[];           // Standard: keine; Flächen und Linien, nie Punkte
  lineWidth? = 2; invert? = false; antialias?;   // antialias Standard: nur bei "lines"
  colors?: Record<type, "#rrggbb">; background? = "#000000";   // nur "segments"
}
ControlImage = { map; kind; width; height; fit; section: Rect; worldBounds: Rect;
                 placement: { type: "rect"; bounds: Rect };
                 projection: { worldToPixel; pixelToWorld }; background;
                 legend: { type; source: "area" | "object"; color; count }[]; svg; warnings }
CONTROL_KINDS · CONTROL_FITS · CONTROL_PALETTE · MAX_CONTROL_SIZE = 8192 · DEFAULT_CONTROL_SIZE = 1024

// atlas-kartographer-tools
renderControlImage(state, options & { format? = "png" | "svg" }): Promise<ControlImage & { png? }>
controlImageProject(project, options & { save? = true }): Promise<… & { file? }>   // .atlas/previews/<map>-<kind>-<hash12>.png
```
- Nur die Kartendefinition, kein Laufzeitzustand. Gebiete werden unabhängig von `visible` gezeichnet.
- Ohne Kantenglättung (`shape-rendering="crispEdges"`) enthält das PNG genau Vorder- und Hintergrundfarbe bzw. die Segmentfarben.
- `worldBounds` ist auf 1e-9 gerundet. Ein daraus erzeugtes Bild wird mit `placement: { type: "affine", matrix: [w, 0, 0, h, x, y] }` Hintergrund einer Region.
- Fehler: `ATLAS_MAP_UNKNOWN`, `ATLAS_REF_UNKNOWN` (Typ nicht im Projekt, Ausschnittsziel unbekannt), `ATLAS_OBJECT_UNKNOWN`, `ATLAS_ARGUMENT_INVALID` (Optionen). Typen ohne Formen auf der Karte und ausgelassene Punktobjekte ergeben Warnungen.

## CLI (`atlas-kartographer-tools`, implementiert in ATLAS-015)

Befehle, Optionen und Exit-Codes: `docs/design/CLI.md`. Programmatisch:

| Export | Beschreibung |
|---|---|
| `runCli(argv, io)` | führt einen Aufruf aus, `io = { stdout, stderr, cwd, stdin?, clock? }`; liefert den Exit-Code, wirft nie |
| `EXIT`, `exitCodeOf(error)` | Exit-Codes `{ ok: 0, validation: 1, usage: 2, domain: 3, io: 4, internal: 70 }` und Zuordnung von Fehlern |
| `COMMANDS`, `helpText()` | Befehlstabelle (Name, Kurzbeschreibung, Syntax, Optionen) und Gesamthilfe |
| `writeProjectFromBundle(dir, bundle, { overwrite?, dryRun?, tool?, clock?, journal? })` | schreibt ein Bundle als Projektverzeichnis (Sandbox, nur geänderte Dateien, Journal `project.import`); `ATLAS_WRITE_WOULD_OVERWRITE` bei nicht leerem Ziel ohne `overwrite` |

## MCP-Server (`atlas-kartographer-tools`, implementiert in ATLAS-016)

Tools, Resources, Ergebnisformat und Sicherheit: `docs/mcp/MCP-VERTRAG.md`. Programmatisch:

| Export | Beschreibung |
|---|---|
| `createAtlasMcpServer({ root, readOnly?, logger?, clock? })` | `{ server, session, tools }`: `McpServer` (offizielles SDK) für ein Projektverzeichnis, ohne Transport |
| `runMcpServer(argv, io)` | startet `atlas-mcp` über STDIO; Exit-Code nur bei Aufruffehlern (2) oder Startfehlern (4) |
| `TOOLS`, `MAX_BATCH_OPERATIONS`, `MAX_STORED_PREVIEWS` | Tooltabelle (Name, Beschreibung, zod-Eingabe, Annotationen) und Grenzen (500 Operationen, 20 Vorschauen) |
| `AGENT_GUIDE` | Text von `atlas://guide` |
| `inspectProject`, `initProject`, `exportProjectCopy`, `assetSize`, `atlasFor` | gemeinsame Abläufe von CLI und MCP (`workflows.ts`) |

## Renderer

```ts
// Szene (implementiert in ATLAS-008), DOM-frei
buildScene(input: SceneInput): string                 // eigenständiges SVG-Dokument
buildSceneModel(input: SceneInput): SceneModel        // dieselbe Szene als Daten in Bildschirmpixeln
renderSceneSvg(model): string
SceneInput = { state: ProjectState; map: string; viewport: { width; height };
               camera?: Camera;                       // Standard: Karte eingepasst
               theme?: SceneTheme;                    // createTheme({ ... }) überschreibt DEFAULT_THEME
               options?: SceneOptions }
SceneOptions = { layers?: string[]; showAreas?; showBackgrounds?; grid?: number /* Welteinheiten */;
                 showIds?; states?: Record<id, string>; diagnostics?: Diagnostic[];
                 assets?: (path) => href | undefined; cull? /* Standard true */; idPrefix? /* "atlas" */ }
```
Regeln der Szene:
- **Zeichenreihenfolge:** Hintergrund, Regionsbilder, Raster, Gebiete, Objekte nach Ebenen-`order` (je Ebene Polygone, dann Linien, dann Punkte), Diagnoserahmen, Beschriftungen, Debug-IDs. Objekte ohne auflösbare Ebene liegen unter allen Ebenen.
- **Stil:** Theme ← Typstil ← Objektstil ← Zustands-Overlays (`states[state]` erst des Typs, dann des Objekts). Der Zustand kommt aus `options.states[id]`, sonst aus `object.state`.
- **Beschriftung:** `show: "hover"` (Standard) erscheint nur in den Zuständen `hover`, `focus`, `selected`. `label: null` blendet sie aus, ein String ersetzt den Namen.
- **Assets:** `assets` liefert die href (URL oder Data-URI). Fehlt ein Hintergrund, erscheint ein Platzhalter mit Hinweis, ein fehlendes Icon wird zum Kreis.
- **Nur SVG-Attribute, keine CSS-Regeln.** Klassen (`atlas-object`, `atlas-type-<typ>`, `atlas-state-<zustand>`) und `data-atlas-*`-Attribute stehen für eigenes CSS und für Tests bereit. Interaktive Objekte haben `role="button"` und `aria-label`.
- Ausgabe ist deterministisch (Zahlen auf 2 Nachkommastellen), Elemente außerhalb des Sichtbereichs werden weggelassen.
- Hinweis: Ein SVG, das der Browser per `<img>` lädt, lädt keine externen Bilder nach. Für solche Fälle Data-URIs verwenden (siehe Bundle).

```ts
// MapView (implementiert in ATLAS-009), nur Browser
const view = createMapView(container: HTMLElement, state: ProjectState, {
  map: string;
  camera?: Camera;                                     // Standard: ganze Karte
  minZoom?; maxZoom?;                                  // Standard: ganze Karte … 16-fach
  constrain?: 'bounds' | 'none';                       // Standard 'bounds': Ansicht bleibt auf der Karte
  interaction?: { pan?; zoom?; keyboard?; select? };   // alle Standard true
  theme?: SceneTheme; assets?: (path) => href | undefined;
  scene?: { layers?; showAreas?; showBackgrounds?; grid?; showIds?; diagnostics? };
  idPrefix?: string;
});
view.on('hover' | 'focus' | 'select' | 'activate' | 'camera', listener): Unsubscribe
//   hover {id|null} · focus {id|null} · select {id|null, previous} · activate {id, via: 'pointer'|'keyboard'} · camera {camera}
view.getCamera() · view.setCamera(c) · view.centerOn(p, zoom?) · view.zoomTo(z, anchor?) · view.reset()
view.fit(target?: 'map' | Rect | { region } | { objects: id[] } | { areas: id[] }, { padding? = 24 })
view.screenToWorld(p) · view.worldToScreen(p) · view.hitTest(p, tolerance?)
view.select(id | null) · view.getSelection()
view.setObjectStates(id, ['current'] | null)           // Spielzustände, vor den Interaktionszuständen
view.setState(projectState) · view.setMap(id) · view.setTheme(t) · view.setSceneOptions(o)
view.getModel() · view.refresh() · view.destroy()
```
Bedienung:
- **Maus/Stift:** Ziehen verschiebt (ab 4 px, dann keine Auswahl), Klick wählt aus und löst `activate` aus, Klick ins Leere hebt die Auswahl auf, Rad zoomt um den Zeiger.
- **Touch:** Ein Finger verschiebt, zwei Finger zoomen und verschieben (Pinch).
- **Tastatur:** Tab erreicht die Karte und dann jedes interaktive Objekt (Reihenfolge = Zeichenreihenfolge). Enter/Leertaste aktivieren, Escape hebt die Auswahl auf, Pfeiltasten verschieben, `+`/`-` zoomen, `0` setzt zurück.
- **Zustände:** Auf ein Objekt wirken nacheinander der gespeicherte Zustand, die Spielzustände (`setObjectStates`), dann `hover`, `focus`, `selected`. Jeder Zustand kann im Stil ein Overlay haben.
- **Aktualisierung:** Kamera-, Daten- und Optionsänderungen zeichnen die Szene neu. Zustandsänderungen ersetzen nur die betroffenen Objektknoten und die Beschriftungsgruppe. Der Tastaturfokus bleibt dabei erhalten.
- Ereignisse ändern keine Daten. Was eine Aktivierung bedeutet, entscheidet der Konsument. Programmatische Aufrufe (`select`, `setCamera` …) lösen dieselben Ereignisse aus, wenn sich etwas ändert.

DOM-freie Bausteine (auch in Node nutzbar): `composeStates`, `fitTargetBounds`, `zoomLimits`, `limitCamera`, `wheelZoomFactor`, `pinchCamera`, `keyAction`, `hitTest`.

## Geometrie und Koordinaten (implementiert in ATLAS-003)

Reine Funktionen aus `atlas-kartographer`, ohne Zustand. Sie bilden die Grundlage für `MapHandle.coords`, Abfragen und Platzierung.

```ts
type Vec2 = readonly [number, number];
interface Rect { x; y; width; height }
type Affine = readonly [a, b, c, d, e, f];        // x' = a·x + c·y + e, y' = b·x + d·y + f

// Vektoren/Rechtecke
add · sub · scale · dot · cross · length · distance · lerp · vecEquals · isFiniteVec
isValidRect · rectCenter · rectContains · rectsIntersect · rectIntersection · rectUnion · rectExpand · boundsOfPoints

// Affine
applyAffine · applyAffineVector · multiplyAffine · invertAffine · determinant · isSingular
affineFromRect · affineRectToRect · fitAffine(points: {from, to}[]) → { matrix, rmsError, maxError }

// Geometrie (Point | LineString | Polygon)
pointInPolygon · classifyPointInRing · distanceToGeometry · distanceToSegment
segmentsIntersect · segmentsCrossProperly
geometryIntersectsPolygon · geometryWithinPolygon · geometryIntersectsRect · geometryIntersectsCircle
boundsOfGeometry · polygonArea · ringSignedArea · ringCentroid · lineLength · rectToPolygon
checkGeometry(g) → GeometryIssue[]   // NON_FINITE_COORDINATE, TOO_FEW_POSITIONS, RING_NOT_CLOSED, RING_ZERO_AREA, RING_SELF_INTERSECTION

// Bild ↔ Welt
placementToAffine(placement) → { matrix, fit? }
createImageTransform({ width, height, placement }) → { imageToWorld, worldToImage, pixelToWorld, worldToPixel, worldBounds, matrix, inverse, fit }
isInsideImage(uv)

// Welt ↔ Bildschirm
worldToScreen · screenToWorld · cameraToAffine · visibleWorldRect
fitCamera(bounds, viewport, { padding?, minZoom?, maxZoom?, pointZoom? })
zoomAt(camera, viewport, screenPoint, factor, limits?) · panBy(camera, delta) · constrainCamera(camera, viewport, bounds, margin?) · clampZoom
```

**Semantik:** Ränder zählen als innen (Außenring und Lochränder). Die Toleranz `epsilon` ist absolut in Welteinheiten (Standard 1e-9). Nicht geschlossene Ringe werden in Prädikaten implizit geschlossen und erst von `checkGeometry` gemeldet. `geometryIntersects*` bedeutet „irgendein Teil liegt im Bereich“, `geometryWithinPolygon` bedeutet „vollständig im Bereich“. Ungültige Kamera- oder Bildparameter werfen `ATLAS_ARGUMENT_INVALID`, nicht invertierbare Platzierungen `ATLAS_REGION_PLACEMENT_SINGULAR`.

## Modell, Validierung, Serialisierung (implementiert in ATLAS-004)

```ts
// Typen: ProjectDefinition, MapDefinition, Region, Layer, MapObject, Area, Style, StyleRef, Link, Lifecycle,
//        ProjectState { project, maps }, RuntimeState, MapRuntimeState, ObjectOverride
type DocumentKind = "project" | "map" | "runtimeState";

readDocument(kind, textOrJson, { file? }) → { ok: true, value, migratedFrom?, diagnostics: [] } | { ok: false, diagnostics }
validateDocument(kind, value) → Diagnostic[]                 // nur Struktur
validateProject(state: ProjectState, { assetExists? }) → Diagnostic[]   // Struktur + Semantik aller Karten
validateMap(map, { project?, maps?, file?, assetExists? }) → Diagnostic[]
validateRuntimeState(state, projectState) → Diagnostic[]
hasErrors(diagnostics) · countBySeverity(diagnostics)

serializeDocument(kind, value) → string                      // kanonisch, Git-freundlich
canonicalize(kind, value) · printJson(value)
migrateDocument(kind, json, registry?, target?) → { value, from, to }
generateJsonSchemas() → { "project.schema.json": …, "map.schema.json": …, "runtime-state.schema.json": … }
```

`Diagnostic = { severity, code, message, path (JSON Pointer), file?, map?, id?, hint? }`. Hinweise (`hint`) schlagen bei Tippfehlern den nächstliegenden bekannten Namen vor („Did you mean 'settlement'?“).
Semantische Prüfungen: eindeutige IDs (Karten projektweit, alles andere pro Karte), bekannte Typen, Ebenen, Regionen, Stile, Links und Elternkarten, erlaubte Geometrietypen je Objekttyp, Geometriefehler (`checkGeometry`), invertierbare Platzierungen, vorhandene Assets (optional über `assetExists`), Objekte außerhalb der Kartengrenzen (Warnung). Laufzeitzustände: bekannte Karten, keine ID-Kollision mit statischen Objekten, verwaiste Overrides (Warnung).

## Zufall, Logging, Fehler

```ts
interface RandomSource { next(): number }                 // [0, 1)
createSeededRandom(seed: number | string): SeededRandom   // sfc32; next(), nextUint32(), getState(), setState()
// seed: nicht-negative sichere Ganzzahl oder String (FNV-1a über UTF-8); Details: ADR-0010, Nachtrag
type RandomState = [a, b, c, counter]                     // vier uint32, JSON-fähig
randomInt(src, min, max)      // beide Grenzen inklusiv, ein Zug
randomFloat(src, min, max)    // [min, max), ein Zug
randomPick(src, items)        // ein Zug
fnv1a32(text): number

selfTest(): SelfTestReport    // alle Module; auch einzeln: randomSelfTest, geometrySelfTest, coordsSelfTest, modelSelfTest, opsSelfTest
SelfTestReport = { ok: boolean; checks: { module; name; ok; message? }[] }
runSelfTest(module, { name: () => boolean | string | void }), mergeSelfTestReports(reports)
interface Logger { debug; info; warn; error }             // (msg: string, ctx?: object) => void
class AtlasError extends Error { code: AtlasErrorCode; details?: object }
```

## Fehlercode-Katalog

`ATLAS_ARGUMENT_INVALID`, `ATLAS_SCHEMA_INVALID`, `ATLAS_SCHEMA_VERSION_UNSUPPORTED`, `ATLAS_ID_INVALID`, `ATLAS_ID_DUPLICATE`, `ATLAS_REF_UNKNOWN`, `ATLAS_MAP_UNKNOWN`, `ATLAS_OBJECT_UNKNOWN`, `ATLAS_OBJECT_STATIC_IMMUTABLE`, `ATLAS_GEOMETRY_INVALID`, `ATLAS_GEOMETRY_TYPE_NOT_ALLOWED`, `ATLAS_REGION_PLACEMENT_SINGULAR`, `ATLAS_PLACEMENT_EXHAUSTED`, `ATLAS_REVISION_CONFLICT`, `ATLAS_VALIDATION_FAILED`, `ATLAS_ASSET_MISSING`, `ATLAS_ASSET_PATH_INVALID`, `ATLAS_PATH_OUTSIDE_PROJECT`, `ATLAS_WRITE_WOULD_OVERWRITE`, `ATLAS_INTERNAL`.

Nur als Diagnose (nie geworfen): `ATLAS_OBJECT_OUT_OF_BOUNDS` (Warnung), `ATLAS_MAP_UNREFERENCED` (Warnung), `ATLAS_REF_ORPHANED` (Warnung).
