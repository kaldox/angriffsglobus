# Security Policy

> English version below · [Deutsche Version](#sicherheitsrichtlinie)

## Reporting a Vulnerability

Found a security issue in **Angriffsglobus itself** (not in one of the attacks
it shows)? Please report it privately, not as a public issue:

1. Go to the [Security tab](https://github.com/kaldox/angriffsglobus/security) of this repository
2. Click **"Report a vulnerability"** to open a private GitHub Security Advisory
3. Describe the issue: what it is, how to reproduce it, and its impact

You'll get an acknowledgement and, once a fix is ready, credit in the advisory
(unless you'd rather stay anonymous).

## Scope

**In scope** – vulnerabilities in the project's own code, e.g.:
- The optional Cloudflare token ending up in a log, a stored file or a response
- Text from a data source or from an attacker that runs as code in the browser,
  or gets past the Content Security Policy
- Reading files outside `static/` through the web server
- A manipulated answer from a data source that crashes the server or fills its
  memory
- The optional sensor (`sensor.py`) executing input, storing passwords, or
  being usable to attack others
- The friends edition (`FREUNDE=1`) handing out full addresses or data that it
  promises to leave out

**Out of scope:**
- Running the page openly on the internet – it has no login on purpose and
  several data sources only allow private display
- Wrong or outdated entries in the data sources – please report those there
- Vulnerabilities in third-party components (Python, Starlette, Docker) –
  please report those upstream
- Attacks the globe *shows* – that's the tool doing its job

Please test only against your own installation, never against the data sources
or the addresses shown.

## Supported Versions

Only the latest release is supported with security fixes. Always update to the
newest version.

## Response

Angriffsglobus is a hobby project maintained in spare time – no guaranteed
response time or SLA, but security reports get priority over features and
regular bugs.

---

## Sicherheitsrichtlinie

## Eine Schwachstelle melden

Eine Sicherheitslücke im **Angriffsglobus selbst** gefunden (nicht in einem der
Angriffe, die er zeigt)? Bitte privat melden, nicht als öffentliches Issue:

1. Zum [Security-Tab](https://github.com/kaldox/angriffsglobus/security) dieses Repos gehen
2. **"Report a vulnerability"** klicken – öffnet einen privaten GitHub Security Advisory
3. Beschreiben: was ist das Problem, wie reproduziert man es, welche Auswirkung hat es

Du bekommst eine Rückmeldung und, sobald ein Fix bereitsteht, eine Nennung im
Advisory (auf Wunsch auch anonym).

## Umfang

**Relevant** – Schwachstellen im eigenen Code, z. B.:
- Der freiwillige Cloudflare-Token landet in einem Protokoll, einer
  gespeicherten Datei oder einer Antwort
- Text aus einer Datenquelle oder von einem Angreifer wird im Browser als Code
  ausgeführt oder umgeht die Content Security Policy
- Über den Webserver lassen sich Dateien ausserhalb von `static/` lesen
- Eine manipulierte Antwort einer Datenquelle bringt den Server zum Absturz
  oder füllt seinen Speicher
- Der freiwillige Sensor (`sensor.py`) führt Eingaben aus, speichert Passwörter
  oder lässt sich für Angriffe auf andere benutzen
- Die Fassung für Freunde (`FREUNDE=1`) gibt volle Adressen heraus oder Daten,
  die sie weglassen soll

**Nicht relevant:**
- Die Seite offen im Internet betreiben – sie hat absichtlich keine Anmeldung,
  und mehrere Datenquellen erlauben nur die private Anzeige
- Falsche oder veraltete Einträge in den Datenquellen – bitte dort melden
- Schwachstellen in Drittkomponenten (Python, Starlette, Docker) – bitte dort
  melden
- Angriffe, die der Globus *zeigt* – das ist der Zweck des Tools

Bitte nur gegen die eigene Installation testen, nie gegen die Datenquellen oder
die gezeigten Adressen.

## Unterstützte Versionen

Nur die jeweils aktuellste Version bekommt Sicherheits-Fixes. Immer auf die
neueste Version aktualisieren.

## Reaktionszeit

Der Angriffsglobus ist ein Hobby-Projekt, gepflegt in der Freizeit – keine
garantierte Reaktionszeit oder SLA, aber Sicherheitsmeldungen haben Vorrang.
