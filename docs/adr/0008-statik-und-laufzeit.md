# ADR-0008 · Statische Definition und Laufzeit-Overlay getrennt

**Status:** Angenommen (2026-12-17)

**Kontext.** Dynamische Objekte dürfen die statische Kartendefinition nicht unbeabsichtigt verändern. Der Editor-Testmodus darf keine Testobjekte übernehmen. Laufzeitzustände müssen serialisierbar sein, die Spielstandverwaltung bleibt beim Spiel.

**Entscheidung.**
- Eine **Atlas-Instanz** lädt Kartendefinitionen (`MapDefinition`), die danach **unveränderlich** sind (eingefroren im Dev-Modus).
- Pro Karte existiert ein **Laufzeit-Overlay** mit
  - dynamischen Objekten (`origin: "dynamic"`),
  - Overrides für statische Objekte. Erlaubt sind nur Darstellungszustände: `visible`, `interactive`, `state` (z. B. `"current"`, `"highlighted"`) und `style`. Geometrie und Typ statischer Objekte können zur Laufzeit **nicht** verändert werden.
- Abfragen liefern die **zusammengeführte Sicht** (Definition + Overlay).
- `atlas.runtime.snapshot()` serialisiert **nur das Overlay** (`RuntimeState`, eigenes Schema). `restore()` stellt es wieder her und prüft dabei die Verweise gegen die geladenen Definitionen.
- Der Editor bearbeitet Definitionen über Operationen (ADR-0007). Der Testmodus nutzt ein eigenes Overlay, das beim Verlassen verworfen wird.
- Möchte ein Spiel ein dynamisches Objekt dauerhaft übernehmen, muss es ausdrücklich `promote` (Operation `object.create` auf die Definition) aufrufen. Das ist nur in den Tools und im Editor erlaubt.

**Konsequenzen.** Der Spielstand von Gold & Gischt speichert `RuntimeState` als JSON-Teilbaum. Eine Kartendefinition kann ausgetauscht werden (neue Atlas-Version, neues Artwork), ohne Spielstände zu brechen. Verwaiste Overrides werden beim Wiederherstellen als Warnung gemeldet.

## Nachtrag (2026-12-17, ATLAS-011)
- Die Instanz friert Definitionen standardmäßig immer ein (`freeze: false` schaltet das ab); eine Unterscheidung „Dev-Modus“ gibt es in der Bibliothek nicht.
- Overrides, die dem Definitionswert entsprechen, werden entfernt. Damit enthält der Snapshot nur echte Abweichungen.
- `restore()` ist atomar: Bei Fehlern bleibt das Overlay unverändert. Verwaiste Overrides werden gemeldet und verworfen.
- Zusätzliches Ereignis `runtime:cleared` und Platzhalter `"*"`, damit Ansichten jede Änderung mitbekommen. `connectAtlas` (Renderer) nutzt das.
- `registerMap` meldet Verweise auf noch nicht registrierte Karten (Links, `parent`) als Warnung, damit Karten mit gegenseitigen Verweisen einzeln registriert werden können.
- `atlas.selfTest()` umfasst Core und Runtime; das Gesamt-`selfTest()` zusätzlich Ops (Runtime darf Ops nicht importieren).
