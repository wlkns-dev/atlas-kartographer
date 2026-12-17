# ADR-0007 · Operationen als einzige Schreibschnittstelle

**Status:** Angenommen (2026-12-17)

**Kontext.** Editor (Undo/Redo), CLI, MCP (Dry-Run, Batch, Änderungsnachweis) und Spiele verändern Karten. Fachlogik darf nicht mehrfach implementiert werden. Fehlgeschlagene Operationen dürfen keinen halbfertigen Zustand hinterlassen.

**Entscheidung.**
- Jede schreibende Änderung an einer Kartendefinition ist eine serialisierbare **Operation** (`{ op: "object.create", map, data }` usw.).
- Die Operationen werden von **einer** Funktion `applyOperations(project, ops, { dryRun })` ausgeführt. Sie arbeitet auf einer Kopie (Copy-on-Write), validiert danach und liefert entweder **alle** Änderungen oder **keine** (atomar).
- Das Ergebnis enthält den neuen Projektzustand, eine Änderungsliste (`changes`: Art, ID, vorher/nachher), Diagnosen und die neue `revision` (Hash). Es enthält außerdem die **inversen Operationen** für Undo.
- Die komfortable Objekt-API (`map.objects.create(...)`) ist eine dünne Hülle um dieselben Operationen.
- CLI-Befehle und MCP-Tools übersetzen ihre Eingaben in Operationen. Sie enthalten selbst keine Fachlogik.

**Konsequenzen.**
- Batch, Dry-Run, Undo/Redo und das Änderungsjournal ergeben sich aus der Operation selbst und müssen nicht pro Schnittstelle gebaut werden.
- Die Laufzeitänderungen von Spielen (dynamische Objekte) laufen über dieselbe Objekt-API, betreffen aber nur das Laufzeit-Overlay (ADR-0008). Für sie ist kein Copy-on-Write nötig: Einzeloperationen sind dort atomar, und die Performance bleibt im Spiel ausreichend.
