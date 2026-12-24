"""Holt die Ortsdaten, die der Angriffsglobus braucht: welcher Ort und welches Netz zu einer IP-Adresse gehören.

Es sind drei Dateien aus DB-IP Lite (https://db-ip.com, CC BY 4.0), zusammen rund 76 MB, in der Form von ip-location-db
(https://github.com/sapics/ip-location-db). DB-IP erneuert sie jeden Monat. Jede Datei wird mit der Prüfsumme verglichen, die GitHub
dazu nennt, und erst dann eingesetzt. Danach fragt der Globus für Orte nie mehr nach aussen.

Aufruf im Hauptordner:   python werkzeug/ortsdaten_laden.py            holt, was fehlt oder veraltet ist
                         python werkzeug/ortsdaten_laden.py --pruefen  sagt nur, ob es etwas Neues gibt
Läuft der Globus schon, danach neu starten: Er liest die Dateien nur beim Start. Braucht nur Python, keine weiteren Pakete.
"""
import hashlib
import json
import re
import sys
import urllib.request
from pathlib import Path

VEROEFFENTLICHUNG = "https://api.github.com/repos/sapics/ip-location-db/releases/tags/latest"
DATEIEN = ("dbip-city-ipv4.mmdb", "dbip-country-ipv6.mmdb", "dbip-asn.mmdb")      # wie ORTSDATEN in quellen.py
ZIEL = Path(__file__).resolve().parent.parent / "ortsdaten"
GRENZE = 200_000_000                                                              # Bytes, mehr ist keine dieser Dateien
STUECK = 1 << 20


def oeffnen(adresse):
    if not adresse.startswith("https://"):
        raise ValueError(f"keine sichere Adresse: {adresse}")
    return urllib.request.urlopen(urllib.request.Request(adresse, headers={"User-Agent": "angriffsglobus/1.0 (selfhosted)"}), timeout=60)


def angebot():
    """{Name: (Adresse, Prüfsumme)} der drei Dateien, wie GitHub sie gerade anbietet"""
    with oeffnen(VEROEFFENTLICHUNG) as antwort:
        anhaenge = json.loads(antwort.read(5_000_000))["assets"]
    fertig = {}
    for a in anhaenge:
        summe = re.fullmatch(r"sha256:([0-9a-f]{64})", a.get("digest") or "")
        if a["name"] in DATEIEN and summe:
            fertig[a["name"]] = a["browser_download_url"], summe[1]
    if fehlt := set(DATEIEN) - set(fertig):
        raise ValueError(f"nicht im Angebot oder ohne Prüfsumme: {', '.join(sorted(fehlt))}")
    return fertig


def pruefsumme(pfad):
    if not pfad.is_file():
        return None
    h = hashlib.sha256()
    with pfad.open("rb") as f:
        while teil := f.read(STUECK):
            h.update(teil)
    return h.hexdigest()


def holen(adresse, summe, ziel):
    """Erst daneben schreiben und prüfen, dann umbenennen. So steht unter dem richtigen Namen nie eine halbe oder fremde Datei."""
    neu = ziel.with_suffix(".neu")
    h, n = hashlib.sha256(), 0
    try:
        with oeffnen(adresse) as antwort, neu.open("wb") as f:
            while teil := antwort.read(STUECK):
                n += len(teil)
                if n > GRENZE:
                    raise ValueError("Datei viel grösser als erwartet")
                h.update(teil)
                f.write(teil)
        if h.hexdigest() != summe:
            raise ValueError("Prüfsumme stimmt nicht")
        neu.replace(ziel)
    finally:
        neu.unlink(missing_ok=True)
    return n


def main(argumente, ordner=ZIEL):
    if set(argumente) - {"--pruefen"}:
        print(__doc__)
        return 2
    try:
        ordner.mkdir(parents=True, exist_ok=True)
        veraltet = 0
        for name, (adresse, summe) in sorted(angebot().items()):
            if pruefsumme(ordner / name) == summe:
                print(f"{name}: aktuell")
            elif argumente:
                veraltet += 1
                print(f"{name}: {'es gibt eine neuere Fassung' if (ordner / name).exists() else 'fehlt'}")
            else:
                print(f"{name}: wird geholt …", flush=True)
                print(f"{name}: fertig, {holen(adresse, summe, ordner / name) / 1e6:.0f} MB, Prüfsumme stimmt")
        return 1 if veraltet else 0
    except (OSError, ValueError, KeyError, TypeError) as e:
        print(f"Das ging nicht: {e}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
