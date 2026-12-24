"""Baut die Lichter für die Nachtseite des Globus (läuft nur bei Bedarf auf dem PC, nicht im Container).

Kein Satellitenbild: Hell ist, wo laut DB-IP viele Internet-Adressen stehen. Das folgt Städten und Wohlstand recht
genau, und es braucht keinen Download, weil die Ortsdaten ohnehin da sind. Grosse Blöcke zählen höchstens wie ein /16,
sonst leuchtete jeder Firmensitz mit einem riesigen Block wie eine Millionenstadt.

Eingabe:  dbip-city-ipv4.mmdb (DB-IP Lite, CC BY 4.0)
Ausgabe:  static/welt/lichter.png   4096 x 2048, 8 Bit Grau, equirektangulär (oben Norden, links 180° West)

Aufruf:   python lichter_bauen.py <dbip-city-ipv4.mmdb> <Zielordner>      (braucht nur maxminddb, rund eine Minute)
"""
import math
import struct
import sys
import zlib
from collections import defaultdict
from pathlib import Path

import maxminddb

BREITE, HOEHE = 4096, 2048
DECKEL = 65536    # Adressen je Block höchstens
OBEN = 0.9995     # dieser Anteil der hellen Pixel bleibt unter Weiss
STEIL = 1.8       # > 1: kleine Orte dunkler, Städte heben sich ab
WEICH = 1.0       # Unschärfe in Pixeln: runde Lichtpunkte statt Kacheln


def sammeln(datei):
    summe = defaultdict(float)
    with maxminddb.open_database(datei) as db:
        for netz, e in db:
            lat, lon = e.get("latitude"), e.get("longitude")
            if lat is None or lon is None:
                continue
            x = min(int((float(lon) + 180) / 360 * BREITE), BREITE - 1)
            y = min(max(int((90 - float(lat)) / 180 * HOEHE), 0), HOEHE - 1)
            summe[y * BREITE + x] += min(netz.num_addresses, DECKEL)
    return summe


def obere(werte):
    werte = sorted(werte)
    return werte[int(len(werte) * OBEN)]


def weichzeichnen(hell):
    """Gauss, getrennt waagrecht (über die Datumsgrenze hinweg) und senkrecht. Nur wo Licht ist, der Rest bleibt 0."""
    r = math.ceil(2 * WEICH)
    k = [math.exp(-d * d / (2 * WEICH * WEICH)) for d in range(-r, r + 1)]
    k = [(d, w / sum(k)) for d, w in zip(range(-r, r + 1), k)]
    waag = defaultdict(float)
    for i, v in hell.items():
        y, x = divmod(i, BREITE)
        for d, w in k:
            waag[y * BREITE + (x + d) % BREITE] += v * w
    fertig = defaultdict(float)
    for i, v in waag.items():
        y, x = divmod(i, BREITE)
        for d, w in k:
            fertig[min(max(y + d, 0), HOEHE - 1) * BREITE + x] += v * w
    return fertig


def png(pfad, pixel):
    """8 Bit Grau. Jede Zeile mit dem Filter «Sub»: Dunkle Flächen und weiche Übergänge packen so viel kleiner."""
    zeilen = []
    for y in range(HOEHE):
        z = pixel[y * BREITE:(y + 1) * BREITE]
        zeilen.append(b"\1" + bytes(z[:1]) + bytes((a - b) & 255 for a, b in zip(z[1:], z)))
    teil = lambda art, daten: struct.pack(">I", len(daten)) + art + daten + struct.pack(">I", zlib.crc32(art + daten))
    pfad.write_bytes(b"\x89PNG\r\n\x1a\n" + teil(b"IHDR", struct.pack(">IIBBBBB", BREITE, HOEHE, 8, 0, 0, 0, 0))
                     + teil(b"IDAT", zlib.compress(b"".join(zeilen), 9)) + teil(b"IEND", b""))


def main(datei, ziel):
    summe = sammeln(datei)
    oben = math.log1p(obere(summe.values()))
    hell = {i: min(math.log1p(v) / oben, 1) ** STEIL for i, v in summe.items()}   # Logarithmus vor dem Weichzeichnen
    weich = weichzeichnen(hell)
    faktor = 1 / obere(v for v in weich.values() if v > 1 / 512)
    pixel = bytearray(BREITE * HOEHE)
    for i, v in weich.items():
        pixel[i] = min(round(255 * v * faktor), 255)
    pfad = Path(ziel, "lichter.png")
    png(pfad, pixel)
    print(f"{pfad}: {pfad.stat().st_size // 1024} KB, {len(summe)} Orte, {sum(1 for p in pixel if p)} Pixel mit Licht")


if __name__ == "__main__":
    main(*sys.argv[1:3])
