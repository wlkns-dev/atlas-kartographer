# ADR-0005 · Renderer: reine SVG-Szene plus DOM-Interaktionsschicht

**Status:** Angenommen (2026-12-17)

**Kontext.** Die Vorschau muss „die tatsächliche Renderer-Darstellung verwenden“ und headless funktionieren. Spiele brauchen Interaktion (Maus, Touch, Tastatur) und dürfen ihre Gestaltung selbst bestimmen.

**Entscheidung.** Der Renderer besteht aus zwei Schichten:
1. **Szenenaufbau (`buildScene`)**: Eine reine Funktion `(Kartenzustand, Kamera, Stil, Optionen) → SVG-Dokument als String`. Sie hat keinen DOM-Zugriff, läuft in Node und im Browser und erzeugt alle sichtbaren Elemente: Hintergrundbilder, Flächen, Linien, Marker und Beschriftungen. Die Gestaltung erfolgt **ausschließlich über SVG-Attribute bzw. Inline-Styles, nicht über externe CSS-Regeln**. Nur so sieht die rasterisierte Vorschau gleich aus.
2. **Interaktionsschicht (`createMapView`)**: Sie mountet die Szene in einen Container, aktualisiert sie inkrementell (nach Objekt-ID adressierte `<g>`-Knoten), verarbeitet Pointer-, Wheel- und Tastaturereignisse und verwaltet Kamera, Hover, Fokus und Auswahl. Sie emittiert typisierte Ereignisse.

Marker und Beschriftungen werden in **Bildschirmgröße** gezeichnet: Sie skalieren nicht mit dem Zoom, ihre Position folgt aber der Welt. Barrierefreiheit: interaktive Objekte erhalten `role="button"`, `tabindex` und `aria-label`. Die Tastaturnavigation läuft über die Objektliste.

**Konsequenzen.** Vorschau, Editor und Spiel nutzen denselben Szenenaufbau. CSS kann über Klassen zusätzlich wirken (z. B. Animationen im Spiel), erscheint dann aber nicht in der Vorschau. Das wird dokumentiert. Bis zu einigen tausend Objekten ist SVG ausreichend. Darüber hinaus ist eine Canvas-Variante ein späterer, eigener ADR.
