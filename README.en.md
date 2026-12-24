# Angriffsglobus

[🇩🇪 Deutsch](README.md) · **🇬🇧 English**

[![CI](https://github.com/kaldox/angriffsglobus/actions/workflows/ci.yml/badge.svg)](https://github.com/kaldox/angriffsglobus/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE) ![Python](https://img.shields.io/badge/Python-3.11%2B-blue) [![Version](https://img.shields.io/badge/version-1.0.0-informational)](CHANGELOG.md)

**A 3D globe in your browser that shows real cyber attacks from public sources: where they come from, where they go and what they are after. Self-hosted, with a focus on Switzerland.**

![The globe with attack paths, on the left the attackers by type and country, on the right Switzerland, the reports and the ports](docs/globus.jpg)

*All pictures here show invented sample data, no real addresses. You can [run the same demo yourself](#take-a-look-first), without an account and without contacting any source.*

Angriffsglobus («attack globe») runs on a Raspberry Pi or any other computer and answers questions like:

- Where do the attacks of the last hour come from, and which of them hit Switzerland?
- Which services and which known vulnerabilities are being targeted right now?
- What of this is measured, and what is just presentation?

> **Note:** The interface is in German. Translations are [very welcome](CONTRIBUTING.md).

---

## Why it exists

There are plenty of attack maps. They often look great but don't say what is measured and what is decoration. Here it is clear for everything:

| What you see | What is real about it |
|---|---|
| **Arc with an impact** | Origin **and** target. Measured by the decoy servers (honeypots) of Deutsche Telekom and its partners, about two minutes old |
| **Arc that dissolves** | Only the origin. Someone reported the address, but not whom it attacked. That is why the arc dissolves on its way |
| **Grey arc** | The origin of one of the 100 most active scanners according to SANS. When it starts is chosen at random |
| **Column** | That many attacker addresses were reported there in the last 48 hours (height dampened) |
| **Day, night, moon phase, stars** | Calculated from date and time. Planets are drawn too large and spread evenly, otherwise you would hardly ever see one |

And always: **origin does not mean culprit.** Behind an address there is often a hijacked device or a rented server.

---

## Features

- **3D globe in plain WebGL 2**, no library – day and night from the real position of the sun, lights on the night side, atmosphere, glow, shock waves
- **Live or time lapse** – every report at its real pace, or the last hour in 45 seconds
- **Fly along** – follow an attack from launch to impact
- **Flat map** – the globe unrolls and shows all countries at once
- **Sky** – sun, moon, planets, Milky Way, the 139 brightest stars, nebulae and galaxies
- **Switzerland in focus** – attacks on targets here and from here, their origin, ransomware cases and DDoS share as numbers
- **Recognised vulnerabilities** – compares requests to the sensors with the patterns of known attacks and names CVE, KEV entry and EPSS score
- **Lists and filters** – countries, networks, targets, types, ports, web paths and SSH names; clicking a country shows its details, the filter by continent or type applies to everything
- **Sound** – every impact can be heard, the pitch follows the location. Everything is synthesised, there are no audio files
- **Globe only** – a view for a second screen or the TV, with a tour of the most active countries
- **Reduced motion**, full keyboard control and a separate layout for phones
- **Your own sensor** (optional) – a decoy you can attack yourself: every attempt shows up immediately
- **Survives outages** – if a source fails, its last data stays, and the page says how old it is
- **Lightweight** – a single process, about 85 MB of memory on a Raspberry Pi. Every source is queried only once, no matter how many pages are open

---

## Screenshots

| Flying along until impact | One country in detail |
|:---:|:---:|
| ![View from behind an attack onto Switzerland, with shock waves](docs/mitflug.jpg) | ![Germany zoomed in, on the left attack types, networks and places](docs/land.jpg) |
| **Globe only, with planets** | **Flat map** |
| ![The globe in front of the Milky Way, Mars and Neptune](docs/himmel.jpg) | ![The earth as a flat map with day and night side](docs/karte.jpg) |

On a phone, the globe and the lists are stacked:

![Three sections of the phone view](docs/handy.jpg)

---

## Requirements

- Docker with Compose **or** Python 3.11+
- Raspberry Pi 4 or newer, or any PC or server
- About 80 MB of space for the geolocation data
- A browser with WebGL 2 (any current Chrome, Edge, Firefox or Safari). Without it, the lists still work

---

## Take a look first

The demo with sample data only needs Python. It contacts no source, and the page says at the top and bottom that everything is invented.

```bash
git clone https://github.com/kaldox/angriffsglobus.git
cd angriffsglobus

python3 -m venv .venv
source .venv/bin/activate              # Windows (PowerShell): .venv\Scripts\Activate.ps1
pip install --require-hashes -r requirements.txt

python werkzeug/beispiel.py
```

Then open `http://127.0.0.1:8096`.

---

## Installation

### With Docker

```bash
git clone https://github.com/kaldox/angriffsglobus.git
cd angriffsglobus

# Once: get the geolocation data (about 76 MB, every file is compared with its checksum)
python3 werkzeug/ortsdaten_laden.py

# Optional: adjust the settings
cp .env.example .env

docker compose up -d --build
```

Then open `http://127.0.0.1:8096`. The first attacks appear after a few seconds, the other lists shortly afterwards.

The container runs as user 1000:1000, which has to own the folder `stand/`. If your numbers differ (`id -u`, `id -g`), enter them in `.env`.

### Without Docker

Environment and packages as [above](#take-a-look-first), then:

```bash
python werkzeug/ortsdaten_laden.py
python start.pyw
```

The globe opens in your browser and can only be reached from this computer. If no page has been open for five minutes, it shuts itself down. On Windows, a shortcut to `.venv\Scripts\pythonw.exe start.pyw` is enough from then on.

### Updating

```bash
git pull
python3 werkzeug/ortsdaten_laden.py    # DB-IP renews the geolocation data every month
docker compose up -d --build --force-recreate
```

---

## Configuration

Everything is optional. With Docker, the settings are in `.env` (template: [`.env.example`](.env.example)):

| Variable | Default | Meaning |
|---|---|---|
| `GLOBUS_BIND` | `127.0.0.1` | Who can open the page. For your home network, enter the computer's address in that network |
| `GLOBUS_PORT` | `8096` | Port of the page |
| `GLOBUS_UID`, `GLOBUS_GID` | `1000` | User the container runs as |
| `KONTAKT` | empty | Contact, sent in the user agent of every request so that a source can reach you. Empty = `selfhosted` |
| `FREUNDE` | empty | `1` = [edition for showing around](#edition-for-showing-around) |

Without Docker, the same names work as environment variables (except `GLOBUS_BIND`, `GLOBUS_UID` and `GLOBUS_GID`). All others are described at the top of [`app.py`](app.py) and [`sensor.py`](sensor.py).

> **Never expose it to the internet.** The page has no login on purpose, and several sources only allow private display (see [Data sources](#data-sources)). For access on the go, use a VPN, or put a reverse proxy with HTTPS and a password in front of it.

### Behind a reverse proxy (optional)

If your proxy runs in Docker itself, such as Nginx Proxy Manager, the globe needs no open port. Instead it joins the network of the proxy, with a separate file `docker-compose.override.yml`:

```yaml
services:
  angriffsglobus:
    ports: !reset []
    networks: [proxy]

networks:
  proxy:
    external: true
    name: npm_default          # the name on your machine: docker network ls
```

The entry in the proxy then points to `http://angriffsglobus:8096`. The page does not need WebSockets.

### Cloudflare Radar (optional)

Shows which share of the DDoS attacks on websites mitigated by Cloudflare hit a country. It needs your own free Cloudflare account and a token with only the permission **Account › Radar › Read**. Put it as the only line into `geheim/cloudflare-token.txt`:

```bash
nano geheim/cloudflare-token.txt
chmod 600 geheim/cloudflare-token.txt
```

The folder `geheim/` («secret») is git-ignored and mounted read-only into the container. The token is only ever sent to `api.cloudflare.com` and never appears in the log, the stored state or a response.

### Your own sensor (optional)

A decoy that pretends to be a server. It executes nothing, never remembers a password and hangs up after a few seconds. Without further settings only this computer can reach it:

```bash
SENSOR_PORTS="2222:ssh,2323:telnet,8081:http" python start.pyw
```

```powershell
$env:SENSOR_PORTS = "2222:ssh,2323:telnet,8081:http"; python start.pyw
```

Then try it, for example with `curl http://127.0.0.1:8081/.env`: the attempt appears on the globe immediately, along with a note on what the request was looking for. More commands are on the page behind **ⓘ**. Only attack your own sensor with them.

With Docker, the sensor goes into a separate file `docker-compose.override.yml`:

```yaml
services:
  angriffsglobus:
    environment:
      SENSOR_PORTS: "2222:ssh,2323:telnet,8081:http"
      SENSOR_BIND: "0.0.0.0"          # inside the container only; the lines under "ports" decide who gets there
    ports:
      - "127.0.0.1:2222:2222"
      - "127.0.0.1:2323:2323"
      - "127.0.0.1:8081:8081"
```

### Edition for showing around

With `FREUNDE=1` («friends») the globe leaves out what nobody may pass on (dataplane.org, Ransomware.live), as well as your own sensor and Cloudflare Radar. IP addresses only leave the server shortened, and search engines are asked to skip the page. It still belongs behind a password.

---

## Data sources

All sources are public, only Cloudflare Radar needs an account. The globe queries them no more often than they intend and names them on the page.

| Source | Provides | Queried | Terms |
|---|---|---|---|
| [Telekom Sicherheitstacho](https://www.sicherheitstacho.eu/) | attacks with origin and target, attacks per minute | every 25 s, without an open page every 5 min | none stated: private display only |
| [blocklist.de](https://www.blocklist.de/) | reported attackers of the last hour and the last 48 h | every 5 min, 48 h lists hourly | cache, name the source |
| [dataplane.org](https://dataplane.org/) | Telnet and SSH logins on decoy servers | hourly | non-commercial only, no redistribution |
| [SANS ISC](https://isc.sans.edu/) | most active scanners, ports, alert level, web paths, SSH names | hourly | CC BY-NC-SA 4.0 |
| [CISA KEV](https://www.cisa.gov/known-exploited-vulnerabilities-catalog) | catalogue of exploited vulnerabilities | every 6 h | public domain |
| [FIRST EPSS](https://www.first.org/epss/) | how likely a vulnerability is to be exploited soon | every 6 h | free, name the source |
| [CIRCL Vulnerability-Lookup](https://vulnerability.circl.lu/) | vulnerabilities that decoy servers saw attacked in the last 7 days | every 6 h | no licence stated: private display only |
| [Ransomware.live](https://www.ransomware.live/) | number of cases per country, 30 days. Never names | every 6 h | personal and non-commercial only |
| [Cloudflare Radar](https://radar.cloudflare.com/) (optional) | DDoS share per country, 7 days | every 6 h | CC BY-NC 4.0, your own token |
| [DB-IP Lite](https://db-ip.com) | place and network of an address | stored locally, renewed with `ortsdaten_laden.py` | CC BY 4.0 |

Terms as of December 2026. They also apply to you as the operator, and the MIT license of this repository does not change that. The repository itself contains no data from these sources except the night lights, which are computed from DB-IP Lite.

---

## Controls

Drag to rotate, use the mouse wheel to zoom, click a country for its details. **ⓘ** explains everything you see.

| Key | Effect | Key | Effect |
|---|---|---|---|
| Space | pause | `M` | fly along |
| Arrow keys | rotate | `T` | sound |
| `+` `−` | zoom | `K` | globe only |
| `L` `Z` | live, time lapse | `F` | full screen |
| `D` | rotation and tour | `B` | reduced motion |
| `S` | columns | `W` | flat map |
| `Esc` | one step back | `?` | explanation |

If the address ends with `?nur-globus`, the page starts in the large view right away, for example on a screen without a keyboard.

---

## Architecture

```
app.py                  # web server, query schedule, evaluation, state in memory
quellen.py              # sources: addresses, terms, checking and evaluating answers, geolocation
sensor.py               # optional decoy
start.pyw               # start without Docker
static/
├── index.html          # page and explanations
├── app.js              # lists, filters, controls, playback of the reports
├── globus.js           # sphere, map, camera, arcs, columns
├── shader.js           # programs for the graphics chip (GLSL)
├── licht.js            # glow (16-bit floating point)
├── himmel.js           # sun, moon, planets, stars, nebulae
├── ton.js              # synthesised sounds
├── welt/               # countries, borders, night lights
└── schrift/            # B612 font
werkzeug/
├── ortsdaten_laden.py  # downloads and verifies the geolocation data
├── beispiel.py         # demo with invented data
├── welt_bauen.py       # builds the world map
└── lichter_bauen.py    # builds the night lights
tests/                  # all sources simulated, no test goes online
```

The state lives in memory and is saved to `stand/`, so there is something to see right after a restart. There is no database.

| Address | Returns |
|---|---|
| `GET /api/lage` | everything for the globe, changes at most every 5 minutes (ETag) |
| `GET /api/strom?lauf=&seit=` | attacks with a real target, only what is new since number `seit` |
| `GET /api/land/CH` | details about a country |
| `GET /healthz` | is the service running? (regardless of whether the sources can be reached) |

---

## Security and privacy

- **This computer only:** without further settings the page listens on 127.0.0.1.
- **Container with as few rights as possible:** not root, read-only file system, no capabilities, `no-new-privileges`, limited memory and processes.
- **Pinned building blocks:** the base image and all packages are pinned with checksums, the CI actions with their commit. Dependabot reports new versions and known vulnerabilities, CodeQL checks the code.
- **The browser loads nothing from other servers:** a strict Content Security Policy prevents it. There are no cookies and no analytics, the browser only remembers your view settings locally.
- **Text from outside is never trusted:** answers from the sources have a size limit, are checked and always inserted as text, never as HTML. The globe never shows or stores passwords from attacks.
- **No attacker address is passed to third parties:** places and networks are looked up locally. The user agent contains nothing personal unless you set `KONTAKT`.
- **No victim names:** of the data from Ransomware.live, only country and date are kept, everything else is discarded immediately.

IP addresses can be personal data. That is one more reason to keep the page private.

Found a vulnerability? Please [report it privately](SECURITY.md).

---

## Tests

```bash
pip install --require-hashes -r requirements-test.txt
python -m pytest -q
```

No test queries a real source. The CI also opens the page in a real browser and starts the container sealed off, without a network.

---

## Limits

- The interface is German, and Switzerland as the centre is built in (`EIGEN` in `static/app.js`).
- Decoy servers measure where they are located. Many attacks on a country therefore mostly mean: there are many sensors.
- «Passt zu CVE-…» (matches CVE-…) is a strong hint, not proof. Nobody knows whether the target was vulnerable or the attack succeeded.
- Telekom does not provide past data. The daily curve and the last hour fill up while the server is running.

---

## Contributing

Issues and pull requests are welcome, see [CONTRIBUTING.md](CONTRIBUTING.md) – especially:

- Translations of the interface (currently German)
- A different home country as a setting
- More patterns for known vulnerabilities (`MUSTER` in `quellen.py`)

---

## License

Code: MIT — see [LICENSE](LICENSE). Maps, night lights and font come from others and have their own licenses, see [THIRD-PARTY.md](THIRD-PARTY.md). The displayed data belongs to the [sources](#data-sources).

---

## Disclaimer

Angriffsglobus is a hobby project for watching and understanding. It is not a warning system, not evidence, and no basis for blocking addresses or accusing anyone. It is not affiliated with Deutsche Telekom, SANS, Cloudflare or any of the other sources. It only shows what they publish and performs neither scans nor attacks itself.
