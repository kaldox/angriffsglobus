"""Der Angriffsglobus mit Beispieldaten, zum Ausprobieren und für die Bilder in der Anleitung.

Nichts davon ist echt, und nichts wird abgefragt: kein Internet, keine Ortsdaten, kein Konto. Die Adressen stammen aus 198.18.0.0/15,
einem Bereich nur für Messungen, der niemandem gehört (RFC 2544). Netze und Zahlen sind erfunden. Damit das nie jemand für echte
Angriffe hält, steht auf der Seite oben und unten «Beispieldaten».

Aufruf im Hauptordner:   python werkzeug/beispiel.py [Port]      (Standard 8096, nur von diesem Rechner aus erreichbar)
Mit FREUNDE=1 zeigt es die Fassung zum Vorzeigen.
"""
import asyncio
import contextlib
import math
import random
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import uvicorn
from starlette.applications import Starlette
from starlette.middleware import Middleware

import app as globus
import quellen as q

# Land: Ort, Breite, Länge, wie viele Angreifer von dort kommen (Gewicht)
ORTE = """CH: Zürich 47.37 8.54 1, Genf 46.20 6.14 .5, Bern 46.95 7.45 .3, Lausanne 46.52 6.63 .3
DE: Frankfurt 50.11 8.68 8, Berlin 52.52 13.40 4, Nürnberg 49.45 11.08 4, Falkenstein 50.48 12.37 4, München 48.14 11.58 2, Hamburg 53.55 9.99 2
NL: Amsterdam 52.37 4.90 12, Rotterdam 51.92 4.48 2
FR: Paris 48.86 2.35 6, Roubaix 50.69 3.17 4, Strassburg 48.57 7.75 3, Marseille 43.30 5.37 2
GB: London 51.51 -0.13 8, Manchester 53.48 -2.24 2
IE: Dublin 53.35 -6.26 2
BE: Brüssel 50.85 4.35 1
AT: Wien 48.21 16.37 2
IT: Mailand 45.46 9.19 3, Rom 41.90 12.50 2
ES: Madrid 40.42 -3.70 3, Barcelona 41.39 2.17 1
PT: Lissabon 38.72 -9.14 1
PL: Warschau 52.23 21.01 3
CZ: Prag 50.08 14.44 2
HU: Budapest 47.50 19.04 1
RO: Bukarest 44.43 26.10 4
BG: Sofia 42.70 23.32 4
GR: Athen 37.98 23.73 1
UA: Kiew 50.45 30.52 2, Charkiw 49.99 36.23 1
RU: Moskau 55.76 37.62 9, Sankt Petersburg 59.94 30.31 3, Nowosibirsk 55.03 82.92 2, Jekaterinburg 56.84 60.61 1, Chabarowsk 48.48 135.08 1
LT: Vilnius 54.69 25.28 1
LV: Riga 56.95 24.11 1
FI: Helsinki 60.17 24.94 2
SE: Stockholm 59.33 18.07 2
NO: Oslo 59.91 10.75 1
DK: Kopenhagen 55.68 12.57 1
IS: Reykjavik 64.15 -21.94 1
TR: Istanbul 41.01 28.98 4, Ankara 39.93 32.86 1
US: Ashburn 39.04 -77.49 14, New York 40.71 -74.01 8, Santa Clara 37.35 -121.96 10, Los Angeles 34.05 -118.24 5, Chicago 41.88 -87.63 5, Dallas 32.78 -96.80 6, Atlanta 33.75 -84.39 3, Miami 25.76 -80.19 3, Seattle 47.61 -122.33 4, Phoenix 33.45 -112.07 2, Denver 39.74 -104.99 1, Kansas City 39.10 -94.58 2
CA: Toronto 43.65 -79.38 4, Montreal 45.50 -73.57 3, Vancouver 49.28 -123.12 1
MX: Mexiko-Stadt 19.43 -99.13 3, Monterrey 25.69 -100.32 1
GT: Guatemala-Stadt 14.63 -90.51 1
CU: Havanna 23.11 -82.37 1
CO: Bogotá 4.71 -74.07 3, Medellín 6.25 -75.56 1
VE: Caracas 10.48 -66.90 1
EC: Quito -0.18 -78.47 1
PE: Lima -12.05 -77.04 2
BR: São Paulo -23.55 -46.63 8, Rio de Janeiro -22.91 -43.17 3, Fortaleza -3.73 -38.53 2, Brasília -15.79 -47.88 1, Manaus -3.12 -60.02 1
AR: Buenos Aires -34.60 -58.38 4, Córdoba -31.42 -64.18 1
CL: Santiago -33.45 -70.67 2
UY: Montevideo -34.90 -56.16 1
MA: Casablanca 33.57 -7.59 1
DZ: Algier 36.75 3.06 1
TN: Tunis 36.81 10.18 1
EG: Kairo 30.04 31.24 3
SN: Dakar 14.72 -17.47 1
GH: Accra 5.60 -0.19 1
NG: Lagos 6.52 3.38 2
KE: Nairobi -1.29 36.82 2
ET: Addis Abeba 9.03 38.74 1
TZ: Daressalam -6.79 39.21 1
AO: Luanda -8.84 13.23 1
ZA: Johannesburg -26.20 28.05 3, Kapstadt -33.92 18.42 1
SA: Riad 24.71 46.68 2
AE: Dubai 25.20 55.27 2
IQ: Bagdad 33.31 44.37 2
IR: Teheran 35.69 51.39 4
IL: Tel Aviv 32.07 34.78 2
KZ: Almaty 43.24 76.89 1
UZ: Taschkent 41.30 69.24 1
PK: Karatschi 24.86 67.00 3, Lahore 31.55 74.34 1
IN: Mumbai 19.08 72.88 7, Bengaluru 12.97 77.59 4, Neu-Delhi 28.61 77.21 4, Chennai 13.08 80.27 2, Hyderabad 17.39 78.49 2
BD: Dhaka 23.81 90.41 3
LK: Colombo 6.93 79.85 1
TH: Bangkok 13.76 100.50 3
VN: Hanoi 21.03 105.85 4, Ho-Chi-Minh-Stadt 10.82 106.63 4
KH: Phnom Penh 11.56 104.93 1
MY: Kuala Lumpur 3.14 101.69 2
SG: Singapur 1.35 103.82 10
ID: Jakarta -6.21 106.85 6, Surabaya -7.26 112.75 1
PH: Manila 14.60 120.98 2
HK: Hongkong 22.32 114.17 7
CN: Peking 39.90 116.41 7, Shanghai 31.23 121.47 7, Shenzhen 22.54 114.06 5, Guangzhou 23.13 113.26 4, Hangzhou 30.27 120.16 6, Chengdu 30.57 104.07 2, Zhengzhou 34.75 113.63 2, Nanjing 32.06 118.80 2
TW: Taipeh 25.03 121.57 4
KR: Seoul 37.57 126.98 7, Busan 35.18 129.08 1
JP: Tokio 35.68 139.65 5, Osaka 34.69 135.50 2
MN: Ulan-Bator 47.89 106.91 1
AU: Sydney -33.87 151.21 2, Melbourne -37.81 144.96 1, Perth -31.95 115.86 1
NZ: Auckland -36.85 174.76 1"""
ORTE = [(land, *name) for land, orte in (z.split(": ") for z in ORTE.split("\n")) for name in
        ((o.rsplit(" ", 3)[0], *map(float, o.rsplit(" ", 3)[1:])) for o in orte.split(", "))]
NETZE = ["Beispiel Hosting", "Muster Cloud", "Example Telecom", "Fantasie Rechenzentrum", "Probe Glasfaser", "Muster Kabelnetz",
         "Example Datacenter", "Testnetz Mobil", "Beispiel Breitband", "Muster Server"]
# Wo die Lockvogel-Server stehen (Gewicht) und was sie melden: Art wie beim Sicherheitstacho, Anfrage, Gewicht
SENSOREN = {"DE": 30, "US": 14, "CH": 9, "GB": 6, "FR": 5, "NL": 5, "SG": 6, "JP": 5, "IN": 4, "BR": 4, "AU": 3, "ZA": 3, "CA": 3, "ES": 2,
            "IT": 2, "PL": 2, "KR": 2, "AE": 1, "AT": 2, "SE": 1}
ANFRAGEN = [("Remote Administration", "Username: x Password: x", 30), ("Remote Administration", "Attack on 22/tcp", 10),
            ("Remote Administration", "Attack on 23/tcp", 6), ("VoIP", "Attack on 5060/udp", 7), ("Database", "Attack on 3306/tcp", 4),
            ("Database", "Attack on 6379/tcp", 3), ("File Sharing", "Attack on 445/tcp", 14), ("Email", "Attack on 25/tcp", 5),
            ("Network Service", "Attack on 1900/udp", 4), ("Industrial Control", "Attack on 502/tcp", 1), ("Web", "/", 3),
            ("Web", "/.env", 5), ("Web", "/.git/config", 2), ("Web", "/wp-login.php", 4), ("Web", "/SDK/webLanguage", 3),
            ("Web", "/cgi-bin/luci/;stok=/locale", 3), ("Web", "/GponForm/diag_Form", 2), ("Web", "/actuator/gateway/routes", 2),
            ("Web", "/ctrlt/DeviceUpgrade_1", 1), ("Web", "/boaform/admin/formLogin", 3), ("Web", "/manager/html", 1)]
W = random.Random(7)          # fester Anfang: jedes Mal dasselbe Bild
FACH = 25                     # Sekunden, wie beim echten Abruf der Telekom


class GeoBeispiel:
    """Ersetzt die Ortsdaten: Jedes der 512 Netze zu 256 Adressen in 198.18.0.0/15 steht an einem der Orte oben."""

    def __init__(self):
        self.stand = int(time.time())
        gewicht = [o[4] for o in ORTE]
        self.block = [*ORTE, *W.choices(ORTE, gewicht, k=512 - len(ORTE))]
        W.shuffle(self.block)
        self.name = [W.choice(NETZE) for _ in self.block]
        self._mitte = {o[0]: (o[2], o[3]) for o in reversed(ORTE)}

    @staticmethod
    def nummer(ip):
        _, b, c, _ = map(int, ip.split("."))
        return (b - 18) * 256 + c

    def ort(self, ip):
        return self.block[self.nummer(ip)][:4]

    def netz(self, ip):
        return self.name[self.nummer(ip)]

    def mitte(self, land):
        return self._mitte.get(land)


def adressen():
    """Rund 40 000 Angreifer: je Netz verschieden viele, drei Netze sind fast voll (die zählt der Globus nicht mit)"""
    fertig = []
    for n in range(512):
        anzahl = 240 if n in (77, 210, 402) else min(max(round(W.lognormvariate(4.2, .7)), 4), 180)
        fertig += [f"198.{18 + n // 256}.{n % 256}.{x}" for x in W.sample(range(1, 255), anzahl)]
    return fertig


def angriff(geo, zeit):
    """Eine Meldung wie vom Sicherheitstacho: von einem der Orte auf einen Sensor in einem anderen Land"""
    von = W.choices(ORTE, [o[4] for o in ORTE])[0]
    land = W.choices(list(SENSOREN), SENSOREN.values())[0]
    ziel = W.choice([o for o in ORTE if o[0] == land])
    art, anfrage, _ = W.choices(ANFRAGEN, [a[2] for a in ANFRAGEN])[0]
    klasse, name = q.TACHO_ARTEN[art]
    return [int(zeit), von[2], von[3], von[0], ziel[2], ziel[3], ziel[0], klasse, q.tacho_text(name, anfrage), name, q.luecke_erkennen(anfrage)]


def strom_dazu(lage, zeiten, ab):
    """Angriffe mit echtem Ziel anhängen. Gezeigt werden sie ab der Zeit `ab`, gleichmässig verteilt, wie beim echten Abruf."""
    for i, zeit in enumerate(sorted(zeiten)):
        wann, vlat, vlon, vcc, nlat, nlon, ncc, klasse, text, name, luecke = angriff(lage.geo, zeit)
        lage.nr += 1
        lage.strom.append([lage.nr, "t", wann, round(ab + i * FACH / len(zeiten), 2) if ab else wann + 120, vlat, vlon, vcc, "",
                           nlat, nlon, ncc, "", klasse, text, "", name, luecke, 0])
    lage.strom_kuerzen()


def minutenzahl(zeit):
    """Angriffe pro Minute übers Jahr: eine Tageswelle mit etwas Unruhe"""
    return round(41_000 + 9_000 * math.sin(zeit / 86400 * 2 * math.pi) + 5_000 * math.sin(zeit / 7100) + W.uniform(-1800, 1800))


def gemeldet(lage, ips, masken, ab, bis, anzahl):
    """Meldungen wie von blocklist.de: Herkunft bekannt, Ziel nicht"""
    for ip in W.sample(ips, anzahl):
        land, stadt, lat, lon = lage.geo.ort(ip)
        lage.live.append([int(W.uniform(ab, bis)), lat, lon, land, stadt, lage.geo.netz(ip), masken[ip], q.klasse(masken[ip]), ip])


def fuellen(lage):
    """Alles, was sonst die Quellen liefern"""
    jetzt, heute = time.time(), datetime.now(timezone.utc).date()
    ips = adressen()
    arten = {"ssh": 40, "mail": 20, "apache": 12, "bots": 9, "imap": 8, "bruteforcelogin": 5, "ftp": 3, "sip": 2}
    lage.listen = {"all": ips, **{a: [] for a in q.BLOCKLIST_LISTEN}}
    for ip in ips:
        if W.random() < .93:                      # der Rest bleibt ohne Angabe
            lage.listen[W.choices(list(arten), arten.values())[0]].append(ip)
    lage.listen["strongips"] = W.sample(ips, 260)
    if not globus.FREUNDE:
        lage.dataplane = {"telnet": {ip: int(jetzt - W.uniform(0, 47 * 3600)) for ip in W.sample(ips, 5200)}, "ssh": {}}
    lage.auswertung, lage.dp_live = globus.alles_auswerten(lage.listen, lage.dataplane, lage.geo, jetzt)

    lage.live_bis = int(jetzt)
    gemeldet(lage, ips, lage.auswertung["masken"], jetzt - 3600, jetzt, 1500)
    strom_dazu(lage, [jetzt - 120 - W.uniform(0, 3500) for _ in range(2600)], None)
    fach = int(jetzt // globus.TAG_FACH * globus.TAG_FACH)
    lage.tag = [[z, minutenzahl(z), 1] for z in range(fach - 24 * 3600 + globus.TAG_FACH, fach + 1, globus.TAG_FACH)]
    lage.zahlen = {"minute": minutenzahl(jetzt), "stunde": 2_500_000, "tag": 60_000_000}

    lage.sans = {
        "scanner": [[lat, lon, land, stadt, W.choice(NETZE), W.randint(90, 420), W.randint(20_000, 900_000),
                     (heute - timedelta(days=W.randint(3, 400))).isoformat(), f"198.18.{W.randint(0, 255)}.{W.randint(1, 254)}"]
                    for land, stadt, lat, lon, _ in W.choices(ORTE, [o[4] for o in ORTE], k=100)],
        "ports": [[port, round(980_000 / (i + 1) ** .8), round(41_000 / (i + 1) ** .5), 500] for i, port in
                  enumerate((23, 22, 80, 443, 445, 3389, 8080, 5060, 8443, 6379, 2222, 8728, 5555, 3306, 1433, 81))],
        "ports_tag": heute.isoformat(),
        "verlauf": [[(heute - timedelta(days=t)).isoformat(), round(W.uniform(11e6, 16e6))] for t in range(30, 0, -1)],
        "warnstufe": "green",
        "trends": {"stand": heute.isoformat(), "pfade": [[p, 900 // (i + 1), 1 + 3 * (i == 2)] for i, p in enumerate(
                       ("/.env", "/wp-login.php", "/login/…", "/.git/config", "/manager/html", "/robots.txt", "/admin", "/phpinfo.php"))],
                   "ssh": [[n, 700 // (i + 1)] for i, n in enumerate(("root", "admin", "test", "ubuntu", "guest", "backup", "oracle", "pi"))]},
    }
    bekannt = list(q.MUSTER_NAMEN)
    neu = [(f"CVE-2099-{10_001 + i}", "Beispiel", p) for i, p in enumerate(("VPN-Gateway", "Mailserver", "Router X1", "Kamera 4K", "Webshop"))]
    lage.kev = {"gesamt": 1600, "neu30": 21, "liste": [
        {"cve": cve, "hersteller": h, "produkt": p, "name": f"{h} {p}: erfundene Lücke", "seit": (heute - timedelta(days=1 + 2 * i)).isoformat(),
         "ransomware": i == 1} for i, (cve, h, p) in enumerate(neu)]}
    lage.katalog = {cve: [q.MUSTER_NAMEN[cve], "2022-01-10", 0] for cve in bekannt[:24]}
    lage.epss = {cve: [round(W.uniform(.35, .97), 4), .99] for cve in [*bekannt, *(n[0] for n in neu)]}
    lage.sichtungen = [[cve, W.randint(3, 7), 900 // (i + 1), 160 // (i + 1) + 2, ""] for i, cve in enumerate(W.sample(bekannt, 12))]
    if not globus.FREUNDE:
        opfer = dict(zip(("US", "DE", "GB", "CA", "FR", "IT", "BR", "AU", "ES", "IN", "CH", "NL", "JP", "MX", "PL", "AT"),
                         (310, 44, 38, 35, 29, 27, 24, 19, 17, 15, 11, 10, 8, 7, 5, 3)))
        lage.ransomware = {"tage": 30, "gesamt": sum(opfer.values()) + 60, "ohne_land": 20, "laender": opfer}
        lage.radar = {"tage": 7, "ziele": [[land, round(24 / (i + 1), 2)] for i, land in enumerate(
            ("US", "CN", "DE", "BR", "HK", "VN", "GB", "SG", "FR", "CA", "TR", "CH", "NL", "IN", "PL"))], "herkunft": ["ID", "SG", "NL"]}
    for quelle in lage.quellen:
        quelle.name, quelle.ok = f"Beispiel statt {quelle.name}", int(jetzt)
    lage.neu()
    return ips


async def weiter(lage, ips):
    """Hält die Vorführung am Laufen, im selben Takt wie echt"""
    runde = 0
    while True:
        jetzt = time.time()
        strom_dazu(lage, [jetzt - 120 + W.uniform(0, FACH) for _ in range(W.randint(12, 26))], jetzt)
        lage.zahlen["minute"], lage.q_tacho.ok = minutenzahl(jetzt), int(jetzt)
        lage.tag_merken(lage.zahlen["minute"], jetzt)
        if runde and runde % (globus.LIVE_ALLE // FACH) == 0:
            gemeldet(lage, ips, lage.auswertung["masken"], jetzt - globus.LIVE_ALLE, jetzt, 125)
            lage.live_bis = int(jetzt)
            for quelle in lage.quellen:
                quelle.ok = int(jetzt)
            lage.neu()
        runde += 1
        await asyncio.sleep(FACH)


def anschreiben(dateien):
    """Oben und unten auf der Seite steht, dass alles erfunden ist. Passt die Seite nicht mehr dazu, startet die Vorführung nicht."""
    seite = dateien["index.html"].roh.decode()
    for alt, neu in (("<title>Angriffsglobus</title>", "<title>Angriffsglobus, Beispieldaten</title>"),
                     ("<h1>Angriffsglobus</h1>", "<h1>Angriffsglobus <mark>Beispieldaten</mark></h1>"),
                     ("<span>Daten: <a", "<span><mark>Beispieldaten</mark> Alles hier ist erfunden. Echte Daten kämen von: <a")):
        if seite.count(alt) != 1:
            raise RuntimeError(f"In index.html fehlt die Stelle für den Hinweis «Beispieldaten»: {alt}")
        seite = seite.replace(alt, neu)
    dateien["index.html"] = dateien[""] = globus.Datei(globus.TYPEN[".html"], seite.encode())
    return dateien


@contextlib.asynccontextmanager
async def lebenslauf(app):
    globus.ENTWICKLUNG = False                    # sonst käme die Seite ohne den Hinweis
    app.state.dateien = anschreiben(globus.dateien_laden())
    lage = app.state.lage = globus.Lage(GeoBeispiel(), radar=True)
    ips = fuellen(lage)
    aufgabe = asyncio.create_task(weiter(lage, ips), name="Beispiel")
    app.state.aufgaben = [aufgabe]
    try:
        yield
    finally:
        aufgabe.cancel()
        await asyncio.gather(aufgabe, return_exceptions=True)


app = Starlette(routes=globus.app.routes, middleware=[Middleware(globus.Schutzkopf)], lifespan=lebenslauf)


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8096
    print(f"Beispieldaten, alles erfunden: http://127.0.0.1:{port}/      (beenden mit Strg+C)", flush=True)
    uvicorn.run(app, host="127.0.0.1", port=port, access_log=False, server_header=False, log_level="warning")
