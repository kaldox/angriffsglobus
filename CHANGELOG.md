# Changelog

Alle nennenswerten Änderungen am Angriffsglobus, neueste Version zuerst.
Format nach [Keep a Changelog](https://keepachangelog.com/de/1.1.0/), Versionen nach
[Semantic Versioning](https://semver.org/lang/de/).

| Version | Datum | Das Wichtigste |
|---|---|---|
| [1.0.0](#100--2026-12-24) | 2026-12-24 | Erste öffentliche Version |

## [Unreleased]

## [1.0.0] – 2026-12-24

### Neu
- **3D-Globus** in WebGL 2 ohne Bibliothek: Tag und Nacht nach dem echten Sonnenstand, Nachtlichter,
  Luftschicht, Leuchten, Druckwellen, Säulen für die Angreifer der letzten 48 Stunden.
- **Angriffe mit Herkunft und Ziel** aus dem Sicherheitstacho der Telekom, dazu gemeldete Angreifer von
  blocklist.de und dataplane.org und die aktivsten Scanner von SANS. Wo das Ziel nicht bekannt ist, löst
  sich der Bogen auf.
- **Live und Zeitraffer**, Mitfliegen hinter einem Angriff, flache Karte, Ansicht «Nur Globus» mit
  Rundflug, Ton, «weniger Bewegung», Tastatur und Handy.
- **Himmel** mit Sonne, Mond, Planeten, Milchstrasse, den 139 hellsten Sternen, Nebeln und Galaxien.
- **Listen und Filter**: Länder, Netze, Ziele, Arten, Ports, Web-Pfade, SSH-Namen, Kontinente.
- **Lücken**: erkannte Muster bekannter Angriffe mit CVE, KEV und EPSS, dazu von CIRCL gesammelte
  Sichtungen und die neusten Einträge der CISA.
- **Ransomware und DDoS** als Zahl je Land (Ransomware.live, Cloudflare Radar mit eigenem Token).
- **Eigener Sensor** als freiwilliger Lockvogel, standardmässig nur auf diesem Rechner erreichbar.
- **Fassung zum Vorzeigen** (`FREUNDE=1`) ohne Quellen, die niemand weitergeben darf, und mit gekürzten
  Adressen.
- **Vorführung mit Beispieldaten** (`werkzeug/beispiel.py`), ohne Internet und deutlich angeschrieben.
- **Ortsdaten holen** (`werkzeug/ortsdaten_laden.py`) mit Vergleich der Prüfsumme.
- **Betrieb** mit Docker (nicht root, nur lesbar, ohne Capabilities) oder direkt mit Python (`start.pyw`).

### Sicherheit
- Ohne eigene Einstellung nur auf 127.0.0.1 erreichbar.
- Strenge Content Security Policy, keine Skripte, Schriften oder Bilder von fremden Servern.
- Grund-Image, Pakete und GitHub-Actions mit Prüfsumme bzw. Commit festgeschrieben.

[Unreleased]: https://github.com/kaldox/angriffsglobus/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/kaldox/angriffsglobus/releases/tag/v1.0.0
