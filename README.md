# Geochron

Statische Web-App (kein Build-Schritt), läuft direkt auf GitHub Pages.

- `index.html` – 2D-Karte (Canvas), Zeitsteuerung, Sonne, Mond, Analemma
- `globe3d.js` – 3D-Ansicht (Erde, Sonne, Mond, Bahnen)
- `vendor/` – Three.js r147 (MIT) und OrbitControls
- `map.jpg` – Natural Earth (Public Domain)

Lokal testen (die 3D-Ansicht braucht http, nicht file://):
`python3 -m http.server` und http://localhost:8000 öffnen.
