# Datenmodell

Grundlage: ADR-0008, ADR-0009. Maschinenlesbar: `schemas/*.schema.json`. Beispiel: `examples/neutral-archipelago/`.

## Übersicht

```
Project (atlas.project.json)
├─ objectTypes[]   id, name, geometry[], defaultLayer?, style?
├─ areaTypes[]     id, name, style?
├─ styles{}        benannte Stile
└─ maps[]          { id, file } → MapDefinition

MapDefinition (maps/<id>.map.json)
├─ id, name, description, schemaVersion, metadata
├─ bounds          Weltgrenzen (informativ)
├─ parent?         { map, object }   Hierarchie
├─ regions[]       id, name, bounds, background? { asset, width, height, placement }
├─ layers[]        id, name, order, visible
├─ objects[]       statische MapObjects
└─ areas[]         Gebiete

RuntimeState (vom Spiel gespeichert)
└─ maps{ <mapId>: { objects[] (dynamisch), overrides{ <objectId>: {visible, interactive, state, style} } } }
```

## MapObject

| Feld | Typ | Pflicht | Bedeutung |
|---|---|---|---|
| `id` | string | ja | stabil, eindeutig in der Karte |
| `type` | string | ja | Verweis auf `objectTypes[].id` |
| `name` | string | ja | Anzeigename, Standardbeschriftung |
| `geometry` | Point / LineString / Polygon | ja | Weltkoordinaten |
| `layer` | string | nein | Standard: `objectType.defaultLayer`, sonst die erste Ebene |
| `region` | string | nein | explizite Regionszuordnung. Ohne Angabe wird sie räumlich berechnet |
| `label` | string \| null | nein | eigene Beschriftung, `null` = keine |
| `style` | string \| Style | nein | benannter Stil oder Overrides |
| `visible` | boolean | nein (true) | Sichtbarkeit |
| `interactive` | boolean | nein (true) | löst Ereignisse aus, fokussierbar |
| `state` | string | nein | freier Darstellungszustand (z. B. `current`), stilisierbar |
| `origin` | `"static"` \| `"dynamic"` | abgeleitet | Herkunft. Wird nicht gespeichert, sondern ergibt sich aus dem Ort der Speicherung |
| `lifecycle` | `{ createdAt?, expiresAt? }` | nein | Zeit in Konsumenteneinheit |
| `links` | `[{ rel, map?, object?, area? }]` | nein | Referenzen (z. B. Detailkarte) |
| `metadata` | object | nein | frei, z. B. `{ "gameId": "ort_port_royal" }` |

Routen sind `LineString`-Objekte eines vom Projekt definierten Typs (z. B. `route`). Atlas kennt **keinen** eingebauten Routentyp.

## Area (Gebiet)

`id`, `type` (→ `areaTypes`), `name`, `geometry` (`Polygon`), `visible` (Standard false = nur Logik), `style`, `metadata`.
Gebiete dürfen überlappen. Abfragen liefern alle Treffer. Eine Priorität gibt es nicht: Die Bedeutung legt der Konsument fest.

Gebiete und Objekte sind getrennt: Gebiete sind **räumliche Regeln** (Abfragen, Platzierung), Objekte sind **darstellbare und interaktive Dinge**. Eine Fläche, die angeklickt werden soll (z. B. ein Gebäudegrundriss), ist ein Polygon-Objekt.

## Style

```
{ marker: { shape: circle|square|diamond|pin|icon, size, fill, stroke, strokeWidth, icon? },
  line:   { stroke, width, dash?, opacity?, cap?, join? },
  fill:   { color, opacity? },
  label:  { show: always|hover|never, font?, size?, weight?, color?, halo?, offset? },
  states: { hover?: Style, selected?: Style, focus?: Style, <state>?: Style } }
```

Auflösungsreihenfolge (später überschreibt früher): Renderer-Standard → `project.styles[objectType.style]` → `objectType.style` (inline) → `object.style` → Laufzeit-Override → Zustandsstil (`states[state]`, dann hover/focus/selected).
Icons sind Asset-Pfade (SVG/PNG) oder, zur Laufzeit, vom Konsumenten übergebene Data-URIs.

## Validierungsregeln (Auszug)

| Code | Ebene | Regel |
|---|---|---|
| `ATLAS_SCHEMA_INVALID` | error | Verstoß gegen das JSON-Schema |
| `ATLAS_ID_DUPLICATE` | error | doppelte ID gleicher Art (Karten projektweit, sonst pro Karte) |
| `ATLAS_REF_UNKNOWN` | error | unbekannter Typ, unbekannte Ebene, Region oder Karte |
| `ATLAS_GEOMETRY_TYPE_NOT_ALLOWED` | error | Geometrie passt nicht zum `objectType.geometry` |
| `ATLAS_GEOMETRY_INVALID` | error | Polygon nicht geschlossen, < 3 Punkte, NaN/Infinity, Selbstüberschneidung (warning) |
| `ATLAS_ASSET_MISSING` | error | Asset-Datei fehlt (nur Tools mit Dateisystem) |
| `ATLAS_ASSET_PATH_INVALID` | error | absoluter Pfad, `..`, Backslash |
| `ATLAS_REGION_PLACEMENT_SINGULAR` | error | Platzierung nicht invertierbar |
| `ATLAS_OBJECT_OUT_OF_BOUNDS` | warning | Objekt außerhalb `map.bounds` |
| `ATLAS_MAP_UNREFERENCED` | warning | Karte geladen, aber nicht im Projekt gelistet |
| `ATLAS_REF_ORPHANED` | warning | Laufzeit-Override für unbekanntes statisches Objekt oder unbekannte Ebene |

Geplant, noch nicht umgesetzt: `ATLAS_OBJECT_OVERLAP` (info, Punktmarker näher als ein konfigurierbarer Abstand). Er kommt mit der Vorschau-Diagnose (ATLAS-014), falls sich ein Bedarf zeigt.
| `ATLAS_SCHEMA_VERSION_UNSUPPORTED` | error | zu neue Version, Migration nicht möglich |
