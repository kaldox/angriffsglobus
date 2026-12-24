# Angriffsglobus

**🇩🇪 Deutsch** · [🇬🇧 English](README.en.md)

[![CI](https://github.com/kaldox/angriffsglobus/actions/workflows/ci.yml/badge.svg)](https://github.com/kaldox/angriffsglobus/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE) ![Python](https://img.shields.io/badge/Python-3.11%2B-blue) [![Version](https://img.shields.io/badge/version-1.0.0-informational)](CHANGELOG.md)

**Ein 3D-Globus im Browser, der echte Cyberangriffe aus öffentlichen Quellen zeigt: woher sie kommen, wohin sie gehen und worauf sie zielen. Selbst gehostet, mit Blick auf die Schweiz.**

![Der Globus mit Flugbahnen, links die Angreifer nach Art und Land, rechts die Schweiz, die Meldungen und die Ports](docs/globus.jpg)

*Alle Bilder hier zeigen erfundene Beispieldaten, keine echten Adressen. Dieselbe Vorführung kannst du [selbst starten](#erst-einmal-ansehen), ohne Konto und ohne Abfrage einer Quelle.*

Der Angriffsglobus läuft auf einem Raspberry Pi oder jedem anderen Rechner und beantwortet Fragen wie:

- Woher kommen die Angriffe der letzten Stunde, und welche davon treffen die Schweiz?
- Welche Dienste und welche bekannten Lücken sind gerade das Ziel?
- Was davon ist gemessen, und was ist nur Darstellung?

---

## Warum es das gibt

Angriffskarten gibt es viele. Oft sehen sie gut aus, sagen aber nicht, was daran gemessen ist und was Dekoration. Hier ist es bei allem klar:

| Was du siehst | Was daran echt ist |
|---|---|
| **Bogen mit Einschlag** | Herkunft **und** Ziel. Gemessen von den Lockvogel-Servern (Honeypots) der Telekom und ihrer Partner, rund zwei Minuten alt |
| **Bogen, der sich auflöst** | Nur die Herkunft. Jemand hat die Adresse gemeldet, wen sie angegriffen hat, steht nicht dabei. Der Bogen löst sich darum unterwegs auf |
| **Grauer Bogen** | Die Herkunft eines der 100 aktivsten Scanner laut SANS. Wann er startet, ist zufällig gewählt |
| **Säule** | So viele Angreifer-Adressen wurden dort in den letzten 48 Stunden gemeldet (Höhe gedämpft) |
| **Tag, Nacht, Mondphase, Sterne** | Aus Datum und Uhrzeit gerechnet. Planeten sind zu gross gezeichnet und gleichmässig verteilt, sonst sähe man fast nie einen |

Und immer gilt: **Herkunft heisst nicht Täter.** Hinter einer Adresse steckt oft ein gekapertes Gerät oder ein gemieteter Server.

---

## Funktionen

- **3D-Globus in reinem WebGL 2**, ohne Bibliothek – Tag und Nacht nach dem echten Sonnenstand, Lichter auf der Nachtseite, Luftschicht, Leuchten, Druckwellen
- **Live oder Zeitraffer** – jede Meldung im echten Takt, oder die letzte Stunde in 45 Sekunden
- **Mitfliegen** – hinter einem Angriff her, vom Start bis zum Einschlag
- **Flache Karte** – der Globus rollt sich auf und zeigt alle Länder auf einmal
- **Himmel** – Sonne, Mond, Planeten, Milchstrasse, die 139 hellsten Sterne, Nebel und Galaxien
- **Schweiz im Blick** – Angriffe auf Ziele hier und von hier aus, ihre Herkunft, Ransomware-Fälle und DDoS-Anteil als Zahl
- **Erkannte Lücken** – vergleicht Anfragen an die Sensoren mit den Mustern bekannter Angriffe und nennt CVE, KEV-Eintrag und EPSS-Wert
- **Listen und Filter** – Länder, Netze, Ziele, Arten, Ports, Web-Pfade und SSH-Namen; ein Klick auf ein Land zeigt die Einzelheiten, die Auswahl nach Kontinent oder Art gilt für alles
- **Ton** – jeder Einschlag klingt, die Tonhöhe folgt dem Ort. Alles berechnet, ohne Klangdateien
- **Nur Globus** – Ansicht für einen zweiten Bildschirm oder den Fernseher, mit Rundflug zu den aktivsten Ländern
- **Weniger Bewegung**, vollständige Tastaturbedienung und eine eigene Aufteilung fürs Handy
- **Eigener Sensor** (freiwillig) – ein Lockvogel, den du selbst angreifen kannst: Jeder Versuch erscheint sofort
- **Hält Ausfälle aus** – fällt eine Quelle aus, bleiben ihre letzten Daten stehen, und unten steht, wie alt sie sind
- **Sparsam** – ein Prozess, rund 85 MB Arbeitsspeicher auf einem Raspberry Pi. Jede Quelle wird nur einmal abgefragt, egal wie viele Seiten offen sind

---

## Screenshots

| Mitfliegen bis zum Einschlag | Ein Land im Einzelnen |
|:---:|:---:|
| ![Blick hinter einem Angriff her auf die Schweiz, mit Druckwellen](docs/mitflug.jpg) | ![Deutschland herangezoomt, links Angriffsarten, Netze und Orte](docs/land.jpg) |
| **Nur Globus, mit Planeten** | **Flache Karte** |
| ![Der Globus vor Milchstrasse, Mars und Neptun](docs/himmel.jpg) | ![Die Erde als flache Karte mit Tag- und Nachtseite](docs/karte.jpg) |

Auf dem Handy stehen Globus und Listen untereinander:

![Drei Ausschnitte der Handy-Ansicht](docs/handy.jpg)

---

## Anforderungen

- Docker mit Compose **oder** Python 3.11+
- Raspberry Pi 4 oder neuer, oder ein beliebiger PC oder Server
- Rund 80 MB Platz für die Ortsdaten
- Ein Browser mit WebGL 2 (jeder aktuelle Chrome, Edge, Firefox oder Safari). Ohne funktionieren die Listen trotzdem

---

## Erst einmal ansehen

Die Vorführung mit Beispieldaten braucht nur Python. Sie fragt keine Quelle ab, und auf der Seite steht oben und unten, dass alles erfunden ist.

```bash
git clone https://github.com/kaldox/angriffsglobus.git
cd angriffsglobus

python3 -m venv .venv
source .venv/bin/activate              # Windows (PowerShell): .venv\Scripts\Activate.ps1
pip install --require-hashes -r requirements.txt

python werkzeug/beispiel.py
```

Dann `http://127.0.0.1:8096` öffnen.

---

## Installation

### Mit Docker

```bash
git clone https://github.com/kaldox/angriffsglobus.git
cd angriffsglobus

# Einmal: Ortsdaten holen (rund 76 MB, jede Datei wird mit ihrer Prüfsumme verglichen)
python3 werkzeug/ortsdaten_laden.py

# Freiwillig: Einstellungen anpassen
cp .env.example .env

docker compose up -d --build
```

Dann `http://127.0.0.1:8096` öffnen. Die ersten Angriffe erscheinen nach wenigen Sekunden, die übrigen Listen kurz danach.

Der Container läuft als Benutzer 1000:1000. Ihm muss der Ordner `stand/` gehören. Hast du eine andere Nummer (`id -u`, `id -g`), trage sie in `.env` ein.

### Ohne Docker

Umgebung und Pakete wie [oben](#erst-einmal-ansehen), dann:

```bash
python werkzeug/ortsdaten_laden.py
python start.pyw
```

Der Globus öffnet sich im Browser und ist nur von diesem Rechner aus erreichbar. War fünf Minuten lang keine Seite mehr offen, beendet er sich selbst. Unter Windows reicht danach ein Doppelklick auf eine Verknüpfung zu `.venv\Scripts\pythonw.exe start.pyw`.

### Aktualisieren

```bash
git pull
python3 werkzeug/ortsdaten_laden.py    # DB-IP erneuert die Ortsdaten jeden Monat
docker compose up -d --build --force-recreate
```

---

## Konfiguration

Alles ist freiwillig. Mit Docker stehen die Einstellungen in `.env` (Vorlage: [`.env.example`](.env.example)):

| Variable | Standard | Bedeutung |
|---|---|---|
| `GLOBUS_BIND` | `127.0.0.1` | Wer die Seite öffnen kann. Fürs Heimnetz die Adresse des Rechners im Netz eintragen |
| `GLOBUS_PORT` | `8096` | Port der Seite |
| `GLOBUS_UID`, `GLOBUS_GID` | `1000` | Benutzer, unter dem der Container läuft |
| `KONTAKT` | leer | Steht im User-Agent jeder Abfrage, damit eine Quelle dich erreichen kann. Leer = `selfhosted` |
| `FREUNDE` | leer | `1` = [Fassung zum Vorzeigen](#fassung-zum-vorzeigen) |

Ohne Docker gelten dieselben Namen als Umgebungsvariablen (ohne `GLOBUS_BIND`, `GLOBUS_UID` und `GLOBUS_GID`). Alle weiteren sind am Anfang von [`app.py`](app.py) und [`sensor.py`](sensor.py) beschrieben.

> **Nie offen ins Internet stellen.** Die Seite hat absichtlich keine Anmeldung, und mehrere Quellen erlauben nur die private Anzeige (siehe [Datenquellen](#datenquellen)). Für den Zugriff von unterwegs eignet sich ein VPN, oder ein Reverse-Proxy mit HTTPS und Passwort davor.

### Hinter einem Reverse-Proxy (freiwillig)

Läuft dein Proxy selbst in Docker, etwa der Nginx Proxy Manager, braucht der Globus keinen offenen Port. Er kommt stattdessen in das Netz des Proxys, mit einer eigenen Datei `docker-compose.override.yml`:

```yaml
services:
  angriffsglobus:
    ports: !reset []
    networks: [proxy]

networks:
  proxy:
    external: true
    name: npm_default          # so heisst das Netz bei dir: docker network ls
```

Im Proxy zeigt der Eintrag dann auf `http://angriffsglobus:8096`. WebSockets braucht die Seite nicht.

### Cloudflare Radar (freiwillig)

Zeigt, welcher Anteil der DDoS-Angriffe auf Webseiten, die Cloudflare abgewehrt hat, ein Land traf. Dafür braucht es ein eigenes, kostenloses Cloudflare-Konto und einen Token mit nur dem Recht **Account › Radar › Read**. Er kommt als einzige Zeile in `geheim/cloudflare-token.txt`:

```bash
nano geheim/cloudflare-token.txt
chmod 600 geheim/cloudflare-token.txt
```

Der Ordner `geheim/` ist git-ignoriert und wird nur lesbar in den Container eingehängt. Der Token geht ausschliesslich an `api.cloudflare.com` und steht nie im Protokoll, im gespeicherten Stand oder in einer Antwort.

### Eigener Sensor (freiwillig)

Ein Lockvogel, der so tut, als liefe dort ein Server. Er führt nichts aus, merkt sich nie ein Passwort und legt nach ein paar Sekunden auf. Ohne weitere Einstellung kommt nur dieser Rechner hin:

```bash
SENSOR_PORTS="2222:ssh,2323:telnet,8081:http" python start.pyw
```

```powershell
$env:SENSOR_PORTS = "2222:ssh,2323:telnet,8081:http"; python start.pyw
```

Dann ausprobieren, zum Beispiel mit `curl http://127.0.0.1:8081/.env`: Der Versuch erscheint sofort auf dem Globus, samt dem Hinweis, was die Anfrage gesucht hat. Weitere Befehle stehen auf der Seite unter **ⓘ**. Greif damit nur deinen eigenen Sensor an.

Mit Docker gehört der Sensor in eine eigene Datei `docker-compose.override.yml`:

```yaml
services:
  angriffsglobus:
    environment:
      SENSOR_PORTS: "2222:ssh,2323:telnet,8081:http"
      SENSOR_BIND: "0.0.0.0"          # nur im Container; wer hinkommt, bestimmen die Zeilen unter «ports»
    ports:
      - "127.0.0.1:2222:2222"
      - "127.0.0.1:2323:2323"
      - "127.0.0.1:8081:8081"
```

### Fassung zum Vorzeigen

Mit `FREUNDE=1` lässt der Globus weg, was niemand weitergeben darf (dataplane.org, Ransomware.live), dazu den eigenen Sensor und Cloudflare Radar. Internet-Adressen verlassen den Server nur gekürzt, und Suchmaschinen werden gebeten, die Seite auszulassen. Ein Passwort gehört trotzdem davor.

---

## Datenquellen

Alle Quellen sind öffentlich, ein Konto braucht nur Cloudflare Radar. Der Globus fragt sie höchstens so oft ab, wie sie es vorsehen, und nennt sie auf der Seite.

| Quelle | Liefert | Abfrage | Bedingungen |
|---|---|---|---|
| [Sicherheitstacho der Telekom](https://www.sicherheitstacho.eu/) | Angriffe mit Herkunft und Ziel, Angriffe pro Minute | alle 25 s, ohne offene Seite alle 5 min | keine genannt: nur privat zeigen |
| [blocklist.de](https://www.blocklist.de/) | gemeldete Angreifer der letzten Stunde und der letzten 48 h | alle 5 min, 48-h-Listen stündlich | zwischenspeichern, Quelle nennen |
| [dataplane.org](https://dataplane.org/) | Telnet- und SSH-Logins auf Lockvogel-Server | stündlich | nur nichtkommerziell, nicht weitergeben |
| [SANS ISC](https://isc.sans.edu/) | aktivste Scanner, Ports, Warnstufe, Web-Pfade, SSH-Namen | stündlich | CC BY-NC-SA 4.0 |
| [CISA KEV](https://www.cisa.gov/known-exploited-vulnerabilities-catalog) | Katalog ausgenutzter Lücken | alle 6 h | gemeinfrei |
| [FIRST EPSS](https://www.first.org/epss/) | wie wahrscheinlich eine Lücke bald ausgenutzt wird | alle 6 h | frei, Quelle nennen |
| [CIRCL Vulnerability-Lookup](https://vulnerability.circl.lu/) | Lücken, die Lockvogel-Server in den letzten 7 Tagen angegriffen sahen | alle 6 h | keine Lizenz genannt: nur privat zeigen |
| [Ransomware.live](https://www.ransomware.live/) | Zahl der Fälle je Land, 30 Tage. Nie Namen | alle 6 h | nur persönlich und nichtkommerziell |
| [Cloudflare Radar](https://radar.cloudflare.com/) (freiwillig) | DDoS-Anteil je Land, 7 Tage | alle 6 h | CC BY-NC 4.0, eigener Token |
| [DB-IP Lite](https://db-ip.com) | Ort und Netz zu einer Adresse | liegt lokal, neu mit `ortsdaten_laden.py` | CC BY 4.0 |

Stand der Bedingungen: Dezember 2026. Sie gelten auch für dich als Betreiber, und die MIT-Lizenz dieses Repos ändert daran nichts. Im Repo selbst liegen keine Daten dieser Quellen ausser den Nachtlichtern, die aus DB-IP Lite berechnet sind.

---

## Bedienung

Ziehen dreht, das Mausrad zoomt, ein Klick auf ein Land zeigt die Einzelheiten. **ⓘ** erklärt alles, was zu sehen ist.

| Taste | Wirkung | Taste | Wirkung |
|---|---|---|---|
| Leertaste | anhalten | `M` | mitfliegen |
| Pfeiltasten | drehen | `T` | Ton |
| `+` `−` | Zoom | `K` | nur Globus |
| `L` `Z` | Live, Zeitraffer | `F` | Vollbild |
| `D` | Drehung und Rundflug | `B` | weniger Bewegung |
| `S` | Säulen | `W` | flache Karte |
| `Esc` | einen Schritt zurück | `?` | Erklärung |

Endet die Adresse auf `?nur-globus`, startet die Seite gleich in der grossen Ansicht, zum Beispiel auf einem Bildschirm ohne Tastatur.

---

## Architektur

```
app.py                  # Webserver, Abfragetakt, Auswertung, Zustand im Speicher
quellen.py              # Quellen: Adressen, Bedingungen, Prüfen und Auswerten der Antworten, Ortsdaten
sensor.py               # freiwilliger Lockvogel
start.pyw               # Start ohne Docker
static/
├── index.html          # Seite und Erklärungen
├── app.js              # Listen, Filter, Bedienung, Meldungen abspielen
├── globus.js           # Kugel, Karte, Kamera, Bögen, Säulen
├── shader.js           # Programme für den Grafikchip (GLSL)
├── licht.js            # Leuchten (16-Bit-Gleitkomma)
├── himmel.js           # Sonne, Mond, Planeten, Sterne, Nebel
├── ton.js              # berechnete Klänge
├── welt/               # Länder, Grenzen, Nachtlichter
└── schrift/            # B612
werkzeug/
├── ortsdaten_laden.py  # holt die Ortsdaten und prüft sie
├── beispiel.py         # Vorführung mit erfundenen Daten
├── welt_bauen.py       # baut die Weltkarte
└── lichter_bauen.py    # baut die Nachtlichter
tests/                  # alle Quellen nachgestellt, kein Test geht ins Netz
```

Der Zustand liegt im Arbeitsspeicher und wird in `stand/` gesichert, damit nach einem Neustart sofort etwas zu sehen ist. Eine Datenbank gibt es nicht.

| Adresse | Liefert |
|---|---|
| `GET /api/lage` | alles für den Globus, ändert sich höchstens alle 5 Minuten (ETag) |
| `GET /api/strom?lauf=&seit=` | Angriffe mit echtem Ziel, nur was seit Nummer `seit` dazukam |
| `GET /api/land/CH` | Einzelheiten zu einem Land |
| `GET /healthz` | läuft der Dienst? (unabhängig davon, ob die Quellen erreichbar sind) |

---

## Sicherheit und Datenschutz

- **Nur dieser Rechner:** Ohne eigene Einstellung lauscht die Seite auf 127.0.0.1.
- **Container mit so wenig Rechten wie möglich:** nicht root, Dateisystem nur lesbar, keine Capabilities, `no-new-privileges`, Speicher und Prozesse begrenzt.
- **Festgeschriebene Bausteine:** Das Grund-Image und alle Pakete stehen mit Prüfsumme im Repo, die Actions der CI mit ihrem Commit. Dependabot meldet neue Fassungen und bekannte Lücken, CodeQL prüft den Code.
- **Der Browser lädt nichts von fremden Servern:** Eine strenge Content Security Policy verhindert es. Es gibt keine Cookies und keine Statistik, nur deine Ansicht merkt sich der Browser lokal.
- **Fremdem Text wird nie vertraut:** Antworten der Quellen haben eine Grössengrenze, werden geprüft und immer als Text eingesetzt, nie als HTML. Passwörter aus Angriffen zeigt und speichert der Globus nie.
- **Keine Angreifer-Adresse geht an Dritte:** Orte und Netze werden lokal nachgeschlagen. Der User-Agent enthält nichts Persönliches, ausser du trägst `KONTAKT` ein.
- **Keine Opfernamen:** Von Ransomware.live bleiben nur Land und Datum, alles andere wird sofort verworfen.

IP-Adressen können Personendaten sein. Das ist ein weiterer Grund, die Seite privat zu halten.

Eine Schwachstelle gefunden? Bitte [privat melden](SECURITY.md).

---

## Tests

```bash
pip install --require-hashes -r requirements-test.txt
python -m pytest -q
```

Kein Test fragt eine echte Quelle ab. Die CI prüft zusätzlich die Seite in einem echten Browser und startet den Container abgeschottet, ohne Netz.

---

## Grenzen

- Die Oberfläche ist deutsch, und die Schweiz als Mittelpunkt ist fest eingebaut (`EIGEN` in `static/app.js`).
- Lockvogel-Server messen dort, wo sie stehen. Viele Angriffe auf ein Land heissen darum vor allem: Dort stehen viele Sensoren.
- «Passt zu CVE-…» ist ein starker Hinweis, kein Beweis. Ob das Ziel verwundbar war und ob der Angriff gelang, weiss niemand.
- Die Telekom liefert keine Vergangenheit. Der Tagesverlauf und die letzte Stunde füllen sich, während der Server läuft.

---

## Mitmachen

Issues und Pull Requests willkommen, siehe [CONTRIBUTING.md](CONTRIBUTING.md) – besonders:

- Übersetzungen der Oberfläche (aktuell Deutsch)
- Ein anderes Heimatland als Einstellung
- Weitere Muster für bekannte Lücken (`MUSTER` in `quellen.py`)

---

## Lizenz

Code: MIT — siehe [LICENSE](LICENSE). Karten, Nachtlichter und Schrift stammen von anderen und haben eigene Lizenzen, siehe [THIRD-PARTY.md](THIRD-PARTY.md). Die angezeigten Daten gehören den [Quellen](#datenquellen).

---

## Haftungsausschluss

Der Angriffsglobus ist ein Hobby-Projekt zum Anschauen und Verstehen. Er ist kein Warnsystem, kein Beweismittel und keine Grundlage, um Adressen zu sperren oder jemanden zu beschuldigen. Er steht in keiner Verbindung zur Deutschen Telekom, zu SANS, Cloudflare oder einer der anderen Quellen. Er zeigt nur, was sie veröffentlichen, und führt selbst weder Scans noch Angriffe aus.
