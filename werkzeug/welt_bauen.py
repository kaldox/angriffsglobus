"""Baut die Weltkarte für den Globus (läuft nur bei Bedarf auf dem PC, nicht im Container).

Eingabe:  countries-50m.json (npm world-atlas, Natural Earth) und codes.json (npm i18n-iso-countries)
Ausgabe:  static/welt/raster.bin    Länder-Raster 4096x2048, lauflängenkodiert: (Index, Länge-1) je 1 Byte
          static/welt/linien.bin    Küsten und Grenzen als Int16-Koordinaten (Grad x 180)
          static/welt/laender.json  je Raster-Index: Ländercode, Mittelpunkt, Ausdehnung in Grad

Aufruf:   python welt_bauen.py <countries-50m.json> <codes.json> <Zielordner>      (braucht Pillow)
"""
import json
import math
import struct
import sys
from pathlib import Path

from PIL import Image, ImageDraw

BREITE, HOEHE = 4096, 2048
TOLERANZ = 0.06  # Grad – Punkte, die weniger abweichen, fallen bei den Linien weg
OHNE_CODE = {"Kosovo": "XK", "N. Cyprus": "CY", "Somaliland": "SO", "Siachen Glacier": "IN",
             "Indian Ocean Ter.": "AU", "Ashmore and Cartier Is.": "AU"}


def boegen_lesen(topo):
    (sx, sy), (tx, ty) = topo["transform"]["scale"], topo["transform"]["translate"]
    fertig = []
    for bogen in topo["arcs"]:
        x = y = 0
        punkte = []
        for dx, dy in bogen:
            x, y = x + dx, y + dy
            punkte.append((x * sx + tx, y * sy + ty))
        fertig.append(punkte)
    return fertig


def ring(nummern, boegen):
    punkte = []
    for n in nummern:
        teil = boegen[n] if n >= 0 else boegen[~n][::-1]
        punkte += teil[1:] if punkte else teil
    return punkte


def abwickeln(punkte):
    """Sprünge über den 180. Längengrad auflösen: die Längengrade laufen danach stetig weiter (auch über 180 hinaus)."""
    fertig, versatz = [punkte[0]], 0
    for (x0, _), (x1, y1) in zip(punkte, punkte[1:]):
        versatz += -360 if x1 - x0 > 180 else 360 if x1 - x0 < -180 else 0
        fertig.append((x1 + versatz, y1))
    return fertig


def flaechig(nummern, boegen):
    """Ring als zeichenbares Vieleck. Umrundet er einen Pol (Antarktis), wird er über den Pol geschlossen."""
    p = abwickeln(ring(nummern, boegen))
    if abs(p[-1][0] - p[0][0]) > 180:
        pol = 90 if p[0][1] > 0 else -90
        p += [(p[-1][0], pol), (p[0][0], pol)]
    return p


def vereinfachen(p, tol):
    """Douglas-Peucker ohne Rekursion."""
    if len(p) < 3:
        return p
    behalten = [False] * len(p)
    behalten[0] = behalten[-1] = True
    stapel = [(0, len(p) - 1)]
    while stapel:
        a, b = stapel.pop()
        (ax, ay), (bx, by) = p[a], p[b]
        k = math.cos(math.radians((ay + by) / 2))
        dx, dy = (bx - ax) * k, by - ay
        laenge = math.hypot(dx, dy)
        weit, wo = 0.0, -1
        for i in range(a + 1, b):
            ex, ey = (p[i][0] - ax) * k, p[i][1] - ay
            d = abs(ex * dy - ey * dx) / laenge if laenge > 1e-9 else math.hypot(ex, ey)
            if d > weit:
                weit, wo = d, i
        if weit > tol:
            behalten[wo] = True
            stapel += [(a, wo), (wo, b)]
    return [q for q, ja in zip(p, behalten) if ja]


def flaeche_mitte(p):
    a = cx = cy = 0.0
    for (x0, y0), (x1, y1) in zip(p, p[1:] + p[:1]):
        k = x0 * y1 - x1 * y0
        a, cx, cy = a + k, cx + (x0 + x1) * k, cy + (y0 + y1) * k
    if abs(a) < 1e-9:
        return 0.0, p[0]
    mitte = (cx / (3 * a), cy / (3 * a))
    return abs(a / 2) * math.cos(math.radians(mitte[1])), mitte


def main(quelle, codes, ziel):
    topo = json.loads(Path(quelle).read_text(encoding="utf-8"))
    iso = {zahl: a2 for a2, _, zahl, _ in json.loads(Path(codes).read_text(encoding="utf-8"))}
    boegen = boegen_lesen(topo)
    ziel = Path(ziel)
    ziel.mkdir(parents=True, exist_ok=True)

    def px(p, versatz):
        return [((x + versatz + 180) / 360 * BREITE, (90 - y) / 180 * HOEHE) for x, y in p]

    nummer, laender, benutzt = {}, [None], [set() for _ in boegen]
    raster = Image.new("L", (BREITE, HOEHE), 0)
    # grosse Länder zuerst, damit kleine (Vatikan, Lesotho …) darüber liegen und im Raster sichtbar bleiben
    posten = []
    for land in topo["objects"]["countries"]["geometries"]:
        name = land["properties"]["name"]
        code = iso.get(str(land.get("id", "")).zfill(3)) or OHNE_CODE.get(name)
        if not code:
            print("ohne Code übersprungen:", name)
            continue
        vielecke = land["arcs"] if land["type"] == "MultiPolygon" else [land["arcs"]]
        ringe = [[flaechig(r, boegen) for r in v] for v in vielecke]
        # die Antarktis hat als Aussenring nur die Linie am Südpol und die Küste als "Loch" – Pollinien weglassen
        ringe = [[r for r in v if min(abs(y) for _, y in r) < 89.9] for v in ringe]
        for v in vielecke:
            for r in v:
                for n in r:
                    benutzt[n if n >= 0 else ~n].add(code)
        gross = max((flaeche_mitte(v[0]) + (v[0],) for v in ringe), key=lambda t: t[0])
        posten.append((sum(flaeche_mitte(v[0])[0] for v in ringe), code, ringe, gross))
    for _, code, ringe, (_, mitte, rand) in sorted(posten, key=lambda t: -t[0]):
        if code not in nummer:
            nummer[code] = len(laender)
            k = math.cos(math.radians(mitte[1]))
            weite = max(math.hypot((x - mitte[0]) * k, y - mitte[1]) for x, y in rand)
            laender.append([code, round((mitte[0] + 180) % 360 - 180, 2), round(mitte[1], 2), round(weite, 1)])
        for v in ringe:
            maske = Image.new("1", (BREITE, HOEHE), 0)
            stift = ImageDraw.Draw(maske)
            for versatz in (-360, 0, 360):  # was über den Kartenrand ragt, erscheint auf der anderen Seite
                stift.polygon(px(v[0], versatz), fill=1, outline=1)
                for loch in v[1:]:
                    stift.polygon(px(loch, versatz), fill=0)
            raster.paste(nummer[code], mask=maske)
    assert len(laender) <= 256, "mehr als 255 Länder passen nicht in ein Byte"

    roh, lauf = raster.tobytes(), bytearray()
    i = 0
    while i < len(roh):
        wert, n = roh[i], 1
        while n < 256 and i + n < len(roh) and roh[i + n] == wert:
            n += 1
        lauf += bytes((wert, n - 1))
        i += n
    (ziel / "raster.bin").write_bytes(lauf)

    linien = []
    for punkte, wer in zip(boegen, benutzt):
        if not wer:
            continue
        # die künstlichen Schnittkanten am 180. Längengrad und am Südpol nicht zeichnen
        teile, akt = [], []
        for p in punkte:
            rand = abs(p[0]) > 179.99 or p[1] < -89.9
            if rand and akt and (abs(akt[-1][0]) > 179.99 or akt[-1][1] < -89.9):
                if len(akt) > 1:
                    teile.append(akt)
                akt = [p]
            else:
                akt.append(p)
        if len(akt) > 1:
            teile.append(akt)
        for t in teile:
            t = vereinfachen(abwickeln(t), TOLERANZ)
            if len(t) == 2 and math.dist(*t) < 0.02:
                continue
            linien.append((1 if len(wer) > 1 else 0, [((x + 180) % 360 - 180, y) for x, y in t]))
    kopf = struct.pack("<II", len(linien), sum(len(t) for _, t in linien))
    laengen = struct.pack(f"<{len(linien)}H", *(len(t) | (art << 15) for art, t in linien))
    if len(laengen) % 4:
        laengen += b"\0\0"
    koord = b"".join(struct.pack("<hh", round(x * 180), round(y * 180)) for _, t in linien for x, y in t)
    (ziel / "linien.bin").write_bytes(kopf + laengen + koord)
    (ziel / "laender.json").write_text(json.dumps(laender, separators=(",", ":")), encoding="utf-8")
    print(len(laender) - 1, "Länder,", len(linien), "Linien,", sum(len(t) for _, t in linien), "Punkte")
    for f in ("raster.bin", "linien.bin", "laender.json"):
        print(" ", f, (ziel / f).stat().st_size, "Bytes")


if __name__ == "__main__":
    main(*sys.argv[1:4])
