# ADR-0005 · Renderer: reine SVG-Szene plus DOM-Interaktionsschicht

**Status:** Angenommen (2026-12-17)

**Kontext.** Die Vorschau muss „die tatsächliche Renderer-Darstellung verwenden“ und headless funktionieren. Spiele brauchen Interaktion (Maus, Touch, Tastatur) und dürfen ihre Gestaltung selbst bestimmen.

**Entscheidung.** Der Renderer besteht aus zwei Schichten:
1. **Szenenaufbau (`buildScene`)**: Eine reine Funktion `(Kartenzustand, Kamera, Stil, Optionen) → SVG-Dokument als String`. Sie hat keinen DOM-Zugriff, läuft in Node und im Browser und erzeugt alle sichtbaren Elemente: Hintergrundbilder, Flächen, Linien, Marker und Beschriftungen. Die Gestaltung erfolgt **ausschließlich über SVG-Attribute bzw. Inline-Styles, nicht über externe CSS-Regeln**. Nur so sieht die rasterisierte Vorschau gleich aus.
2. **Interaktionsschicht (`createMapView`)**: Sie mountet die Szene in einen Container, aktualisiert sie inkrementell (nach Objekt-ID adressierte `<g>`-Knoten), verarbeitet Pointer-, Wheel- und Tastaturereignisse und verwaltet Kamera, Hover, Fokus und Auswahl. Sie emittiert typisierte Ereignisse.

Marker und Beschriftungen werden in **Bildschirmgröße** gezeichnet: Sie skalieren nicht mit dem Zoom, ihre Position folgt aber der Welt. Barrierefreiheit: interaktive Objekte erhalten `role="button"`, `tabindex` und `aria-label`. Die Tastaturnavigation läuft über die Objektliste.

**Konsequenzen.** Vorschau, Editor und Spiel nutzen denselben Szenenaufbau. CSS kann über Klassen zusätzlich wirken (z. B. Animationen im Spiel), erscheint dann aber nicht in der Vorschau. Das wird dokumentiert. Bis zu einigen tausend Objekten ist SVG ausreichend. Darüber hinaus ist eine Canvas-Variante ein späterer, eigener ADR.

**Nachtrag 2026-12-17 (ATLAS-008).**
- `buildScene` erhält den Definitionszustand (`ProjectState`) statt einer Atlas-Instanz, weil die Runtime erst mit Version 0.3 kommt (OD-02). Das Laufzeit-Overlay wird später als zusätzliche Eingabe ergänzt.
- Der Szenenaufbau hat zwei Stufen: `buildSceneModel` (Daten in Bildschirmpixeln: Formen, aufgelöste Stile, Begrenzungsrahmen, Beschriftungspunkte) und `renderSceneSvg`. MapView nutzt das Modell für Treffertests und inkrementelle Updates.
- Alle Koordinaten werden in Bildschirmpixel umgerechnet, nur Regionsbilder erhalten eine `transform`-Matrix (Bildpixel → Bildschirm). So bleiben Linienbreiten und Markergrößen ohne `vector-effect` konstant, was auch Rasterisierer ohne dessen Unterstützung korrekt darstellen.
- Beschriftungen erhalten einen Halo als zweites `<text>` mit Kontur statt `paint-order`, aus demselben Grund.
- Der Szenenaufbau (`renderer/scene`) wird wie Core ohne DOM-Lib geprüft.

**Nachtrag 2026-12-17 (ATLAS-009).**
- `createMapView` erhält wie `buildScene` den `ProjectState`; neue Definitionen kommen über `view.setState` (später über Modellereignisse der Runtime).
- Barrierefreiheit: Die Karte ist ein Element mit `role="application"`, `aria-roledescription="map"` und eigenem Tab-Stopp. Jedes interaktive Objekt ist per Tab erreichbar (`tabindex="0"`, Reihenfolge = Zeichenreihenfolge). Der zunächst erwogene „roving tabindex“ wurde verworfen, weil er ohne zusätzliche Tasten nicht zwischen Objekten wechseln kann.
- Zustände sind geschichtet statt exklusiv: gespeicherter Zustand, Spielzustände, `hover`, `focus`, `selected`. So verdeckt z. B. ein Hover nicht den Spielzustand „current“. Dafür nimmt die Szene pro Objekt eine Liste von Zuständen an.
- Zustandsänderungen ersetzen nur betroffene Knoten. Vor der Wiederherstellung des Fokus muss `tabindex` gesetzt sein, sonst nimmt ein `<g>` keinen Fokus an (in den Browsertests gefunden).
- Standardmäßig bleibt die Ansicht auf der Karte (`constrain: "bounds"`) und der kleinste Zoom zeigt die ganze Karte.
- Browsertests laufen mit Playwright gegen Chromium. Der Renderer wird dafür mit esbuild im Speicher gebündelt.
