# STATE

**Stand:** 2026-12-17 · **Version:** 0.1.0-alpha.0 (unveröffentlicht) · **Arbeitspaket:** ATLAS-001 abgeschlossen, **Checkpoint: wartet auf Freigabe**

## Tatsächlicher Projektstand
Architektur und Verträge sind dokumentiert. **Es gibt noch keinen Produktcode** (keine Bibliothek, kein Renderer, kein Editor, keine CLI, kein MCP). Vorhanden und geprüft sind die JSON-Schemas (Entwurf), das neutrale Beispielprojekt und die Schema-Prüfung in der CI.

## Abgeschlossen (ATLAS-001)
- Brief gesichert: `docs/PROJECT-BRIEF.md`
- Referenzbilder geprüft: **keine vorhanden** (`references/README.md`)
- Gold & Gischt analysiert (nur lesend): `docs/integration/GOLD-GISCHT-ANALYSE.md`
- Architektur: `ARCHITECTURE.md`, ADR-0001 bis ADR-0012 (alle *Vorgeschlagen*)
- Entwürfe: `API.md`, `docs/design/{KOORDINATEN,DATENMODELL,CLI,VORSCHAU}.md`, `docs/mcp/MCP-VERTRAG.md`
- Schemas: `schemas/{common,project,map,runtime-state}.schema.json` + Negativfälle
- Beispiel: `examples/neutral-archipelago`
- Integrationsvertrag: `docs/integration/INTEGRATIONSVERTRAG.md`
- Plan: `ROADMAP.md` (ATLAS-002 bis ATLAS-026), `docs/testing/{TESTSTRATEGIE,QUALITY-GATES}.md`
- Risiken und offene Entscheidungen: `docs/RISIKEN-UND-ENTSCHEIDUNGEN.md`

## Offene Aufgaben
- Freigabe der Architektur und des Integrationsvertrags durch den Projektinhaber
- Entscheidungen OD-01 bis OD-08
- Referenzbilder liefern
- Ab Freigabe: ATLAS-002 und folgende

## Bekannte Probleme / Einschränkungen
- Die Schemas sind ein Entwurf. Semantische Regeln (Verweise, geschlossene Ringe, eindeutige IDs) prüft erst der Core-Validator (ATLAS-004).
- `operations.schema.json` fehlt noch (ATLAS-005).
- Die resvg-Eignung (WebP, Schriften) ist ungeprüft (Spike ATLAS-014).
- Der Branch `main` existiert noch nicht (OD-07).

## Architekturentscheidungen
ADR-0001 bis ADR-0012, Status *Vorgeschlagen*, siehe `docs/adr/README.md`.

## Testergebnisse
`npm run check` (2026-12-17): 4 Beispieldateien gültig, 6 Negativfälle korrekt abgelehnt. Coverage: nicht anwendbar (kein Produktcode).

## Nächster empfohlener Schritt
Architektur freigeben (insbesondere OD-01 Godot, OD-02 Reihenfolge, OD-03 Lizenz), danach **ATLAS-002 Monorepo-Gerüst** sowie ATLAS-003 und ATLAS-004 (Geometrie, Koordinaten, Modell, Validierung).
