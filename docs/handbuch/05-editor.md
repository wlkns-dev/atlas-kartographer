# 5. Editor

Der Editor ist eine Browseranwendung zum Zeichnen und Prüfen von Karten. Er ist eine einzelne HTML-Datei, läuft offline und braucht keinen Server. Er schreibt dieselben Dateien wie Kommandozeile und MCP-Server, alle drei lassen sich abwechselnd benutzen. Die vollständige Beschreibung steht in [docs/design/EDITOR.md](../design/EDITOR.md).

## Starten

```bash
npm run build
```

Danach `packages/editor/dist/index.html` im Browser öffnen. Während der Entwicklung startet `npm run editor` einen lokalen Server unter http://127.0.0.1:5180/.

**Ordner öffnen und speichern** geht in Chromium-Browsern (Chrome, Edge). Andere Browser arbeiten mit „Bundle öffnen“ und „Bundle herunterladen“ (eine JSON-Datei mit dem ganzen Projekt).

## Ein typischer Ablauf

1. **Projekt öffnen** (Strg+O) oder „Neu“. „Beispiel“ lädt das neutrale Beispielprojekt.
2. **Region mit Hintergrundbild:** „+ Region“, dann „Bild importieren …“. Das Bild wird über die Region gespannt.
3. **Zeichnen:** Marker (P) für Orte, Linie (L) für Routen, Gebiet (G) für Land, Riffe, Zonen. Der Typ neuer Elemente wird neben den Werkzeugen gewählt.
4. **Bearbeiten:** Auswahl (V), Eckpunkte ziehen, Eigenschaften rechts (Name, Typ, Ebene, Zustand, Metadaten, Koordinaten). Strg+Z macht jeden Schritt rückgängig.
5. **Testmodus (T):** zufällige Positionen mit Bedingungen ausprobieren (in Gebiet, nicht in Gebiet, Mindestabstand), die Bedingungen sind auf der Karte sichtbar. Ein Klick in die Karte prüft eine Position Bedingung für Bedingung. Die Kartendefinition bleibt dabei unverändert.
6. **Prüfen:** die Statuszeile zeigt die Validierung, ein Klick öffnet die Liste der Befunde mit Sprung zur Stelle.
7. **Speichern** (Strg+S): nur geänderte Dateien, kanonisch. Wurde eine Datei inzwischen von außen geändert, meldet der Editor einen Konflikt statt sie zu überschreiben.

## Was der Editor noch nicht kann

Objekttypen und Stile konfigurieren, Verknüpfungen zwischen Karten bearbeiten, Karten löschen, Mehrfachauswahl, Einrasten an anderen Objekten. Das geht bis dahin über die Kommandozeile oder den MCP-Server.
