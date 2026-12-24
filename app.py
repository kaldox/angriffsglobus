"""Angriffsglobus – sammelt öffentliche Angriffsdaten und liefert sie an den 3D-Globus (Port 8096).

Der Zustand liegt im Arbeitsspeicher. Mit ABLAGE=<Ordner> wird er auch dort gesichert: Nach einem Neustart ist dann
sofort etwas zu sehen, und die Quellen werden nicht früher als vorgesehen wieder abgefragt. Fällt eine Quelle aus,
bleiben ihre letzten Daten stehen und die Oberfläche zeigt, wie alt sie sind.

  GET /api/lage               alles für den Globus (ändert sich höchstens alle 5 Minuten, ETag)
  GET /api/strom?lauf=&seit=  Angriffe mit echtem Ziel (Telekom, eigener Sensor): nur, was seit Nummer `seit` dazukam
  GET /api/land/CH            Einzelheiten zu einem Land
  GET /healthz                läuft der Dienst? (unabhängig davon, ob die Quellen erreichbar sind)

Freiwillig ein eigener Sensor (sensor.py), den man selbst angreifen darf: SENSOR_PORTS="2222:ssh,2323:telnet,8081:http".
SENSOR_BIND (Standard 127.0.0.1) sagt, wer hinkommt; SENSOR_LAND (Standard CH, dann steht er in der Landesmitte) oder
SENSOR_ORT="Breite,Länge", wo er auf dem Globus steht. SENSOR_LAND ist auch das Heimatland für Cloudflare Radar.

Freiwillig Cloudflare Radar (DDoS auf Webseiten): ein eigener Token mit dem Recht «Account > Radar > Read», entweder in
CLOUDFLARE_TOKEN oder als einzige Zeile in der Datei CLOUDFLARE_TOKEN_DATEI. Ohne Token bleibt dieser Teil aus.

Zum Vorzeigen gibt es die Freunde-Version: FREUNDE=1. Sie lässt weg, was niemand weitergeben darf (dataplane.org,
Ransomware.live), dazu den eigenen Sensor und Cloudflare Radar, auch wenn deren Variablen gesetzt sind; die Token-Datei liest
sie nicht. Adressen verlassen den Server nur gekürzt, Suchmaschinen sollen die Seite auslassen, und in der ABLAGE hat sie
ihren eigenen Stand. Ein Passwort gehört trotzdem davor.
"""
import asyncio
import bisect
import contextlib
import gzip
import hashlib
import ipaddress
import json
import logging
import os
import random
import re
import time
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx
from starlette.applications import Starlette
from starlette.middleware import Middleware
from starlette.responses import PlainTextResponse, Response
from starlette.routing import Route

import quellen as q
import sensor


def an(wert):
    """Schalter FREUNDE. Im Zweifel an: Ein Tippfehler darf aus der Freunde-Version nie die volle machen."""
    return wert.strip().lower() not in ("", "0", "nein", "aus", "no", "off", "false")


BASIS = Path(__file__).parent
STATISCH = BASIS / "static"
GEO_ORDNER = os.environ.get("GEO_ORDNER", "/geo")
KONTAKT = os.environ.get("KONTAKT", "").strip() or "selfhosted"  # freiwillig: steht dann im User-Agent der Abrufe
ABLAGE = os.environ.get("ABLAGE", "")  # freiwillig
ENTWICKLUNG = os.environ.get("ENTWICKLUNG") == "1"  # Dateien bei jeder Anfrage neu lesen
FREUNDE = an(os.environ.get("FREUNDE", ""))
SENSOR_PORTS = os.environ.get("SENSOR_PORTS", "")
SENSOR_BIND = os.environ.get("SENSOR_BIND", "").strip() or "127.0.0.1"
SENSOR_LAND = os.environ.get("SENSOR_LAND", "").strip().upper() or "CH"
SENSOR_ORT = os.environ.get("SENSOR_ORT", "").strip()
HEIMAT = SENSOR_LAND
TOKEN_DATEI = os.environ.get("CLOUDFLARE_TOKEN_DATEI", "").strip()
AGENT = f"angriffsglobus/1.0 ({KONTAKT})"

STUNDE = 3600
LIVE_ALLE = 300
TACHO_ALLE = 25              # so oft fragt auch die Seite der Telekom
ZUSCHAUER = 180              # so lange nach der letzten Anfrage gilt eine Seite als offen
STROM_DAUER = 65 * 60        # so lange bleiben Meldungen mit echtem Ziel im Speicher
STROM_MAX = 20_000
LIVE_ARTEN = ("ssh", "mail", "imap", "apache", "bots")  # ftp und sip kommen fast nie vor: Art dann aus den 48-h-Listen
RASTER = 2  # Orte werden auf 1/2 Grad zusammengefasst (gut 50 km), sonst stehen in Ballungsräumen Dutzende Säulen
EIGENES_NETZ = ("dieser Rechner", "dein Netz")
TAG_FACH = 300               # Tagesverlauf: Durchschnitt je 5 Minuten über 24 Stunden
TAG_FAECHER = 24 * STUNDE // TAG_FACH
RADAR_ZIELE = "locations/target?dateRange=7d&limit=100&mitigationProduct=DDOS&format=json"
RADAR_HERKUNFT = "attacks?location={}&limitDirection=TARGET&limitPerLocation=10&dateRange=7d&mitigationProduct=DDOS&format=json"
ALTE_NAMEN = {name: art for _, name, art in sensor.DIENSTE.values()}  # Stand mit 15 Feldern: "SSH" -> "Fernzugriff"
# Weitere Teile des Stands und ihr Typ. Fehlt einer oder passt er nicht: leer, bei ransomware und radar None.
ZUSATZ = {"katalog": dict, "epss": dict, "epss_gefragt": list, "sichtungen": list, "ransomware": dict, "radar": dict}

log = logging.getLogger("globus")


class KeinToken(Exception):
    """Cloudflare-Token fehlt oder hat nicht die Form eines Tokens. Sein Inhalt steht nie in einer Meldung."""


def radar_token():
    """Token für Cloudflare Radar: None = keiner eingerichtet, False = eingerichtet, aber unbrauchbar.
    Er wird bei jedem Abruf frisch gelesen und nirgends abgelegt, protokolliert oder ausgeliefert."""
    if FREUNDE:  # nicht einmal nachsehen
        return None
    roh = os.environ.get("CLOUDFLARE_TOKEN", "")
    if not roh.strip() and TOKEN_DATEI:
        try:
            roh = Path(TOKEN_DATEI).read_text("utf-8-sig")
        except FileNotFoundError:
            return None
        except (OSError, UnicodeError):
            return False
    token = roh.strip()
    if token[:7].lower() == "bearer ":
        token = token[7:].strip()
    if not token:
        return None
    return token if re.fullmatch(r"[A-Za-z0-9_\-]{20,200}", token) else False


def strom_auffuellen(e):
    """Meldung aus einem älteren Stand (15 Felder) um Art, Lücke und Markierung ergänzen"""
    if len(e) == 15:
        art = str(e[13]).split(",")[0]
        return [*e, ALTE_NAMEN.get(art, art) if e[1] == "s" else art, None, 0]
    return e


class Quelle:
    """Zustand einer Quelle, so wie ihn die Oberfläche anzeigt."""

    def __init__(self, name, alle, adresse=None, gilt=None):
        self.name, self.alle, self.ok, self.fehler = name, alle, None, None
        self.gilt = gilt or alle  # so lange sind ihre Daten frisch, falls der Abruf absichtlich seltener fragt
        self.adresse = adresse  # so beginnen ihre Adressen: Nach einem Fehler gelten deren ETags nicht mehr
        self.ab = 0  # frühestens dann wieder abrufen

    def zustand(self):
        return {"name": self.name, "alle": self.gilt, "ok": self.ok, "fehler": self.fehler}


def fehlertext(e):
    if isinstance(e, KeinToken):
        return "Token fehlt oder ist ungültig"
    if isinstance(e, q.ZuViele):
        return "bremst uns gerade"
    if isinstance(e, (TimeoutError, httpx.TimeoutException)):
        return "antwortet nicht"
    if isinstance(e, httpx.HTTPStatusError):
        return f"Fehler HTTP {e.response.status_code}"
    if isinstance(e, httpx.TransportError):
        return "nicht erreichbar"
    return "liefert unlesbare Daten"


def auswerten(listen, geo):
    """48-Stunden-Listen nach Land, Ort und Netz zusammenzählen. Läuft in einem Thread (ein Durchgang, < 1 s).
    Die Listen von dataplane.org heissen "dp_telnet" und "dp_ssh"."""
    masken = {}
    for name, ips in listen.items():
        bit = q.BIT.get(name.removeprefix("dp_"), 0)
        for ip in ips:
            masken[ip] = masken.get(ip, 0) | bit
    je_24 = Counter(ip.rpartition(".")[0] for ip in masken if ":" not in ip)
    bloecke = {n for n, z in je_24.items() if z >= q.BLOCK_AB}

    # Pauschal gesperrte Netze zählen nicht als Angreifer, stehen aber offen da: Land -> [[Netz, Betreiber, Adressen]]
    gesperrt = {}
    for n in sorted(bloecke):
        ort = geo.ort(n + ".1")
        gesperrt.setdefault(ort[0] if ort else "", []).append([n + ".0/24", geo.netz(n + ".1"), je_24[n]])
    for netze in gesperrt.values():
        netze.sort(key=lambda g: -g[2])

    laender, zellen, netze = {}, {}, Counter()
    gezaehlt = dauernd = 0
    for ip, maske in masken.items():
        if ":" not in ip and ip.rpartition(".")[0] in bloecke:
            continue
        ort = geo.ort(ip)
        if not ort:
            continue
        cc, stadt, lat, lon = ort
        k, netz = q.klasse(maske), geo.netz(ip)
        gezaehlt += 1
        dauernd += bool(maske & q.DAUERND)
        land = laender.setdefault(cc, {"klassen": [0] * 4, "arten": Counter(), "orte": Counter(), "netze": Counter()})
        land["klassen"][k] += 1
        land["arten"].update(a for a, bit in q.BIT.items() if maske & bit)
        land["orte"][stadt] += 1
        land["netze"][netz] += 1
        netze[netz] += 1
        z = zellen.setdefault((round(lat * RASTER), round(lon * RASTER), cc), [0.0, 0.0, Counter(), [0] * 4])
        z[0] += lat
        z[1] += lon
        z[2][stadt] += 1
        z[3][k] += 1

    rang = sorted(laender, key=lambda cc: (-sum(laender[cc]["klassen"]), cc))
    nr = {cc: i for i, cc in enumerate(rang)}
    orte = []
    for (_, _, cc), (slat, slon, namen, klassen) in zellen.items():
        n = sum(klassen)
        orte.append([round(slat / n, 2), round(slon / n, 2), nr[cc], namen.most_common(1)[0][0], *klassen])
    orte.sort(key=lambda o: -sum(o[4:]))
    netze.pop("", None)
    return {
        "masken": masken,
        "details": laender,
        "gesamt": gezaehlt,
        "dauernd": dauernd,
        "bloecke": [len(bloecke), sum(je_24[n] for n in bloecke)],
        "gesperrt": sorted(([cc, len(g), sum(x[2] for x in g)] for cc, g in gesperrt.items()), key=lambda x: -x[2]),
        "gesperrt_netze": gesperrt,
        "laender": [[cc, *laender[cc]["klassen"]] for cc in rang],
        "orte": orte,
        "netze": [list(n) for n in netze.most_common(10)],
    }


def dataplane_live(dataplane, geo, masken, ab):
    """dataplane.org nennt, wann eine Adresse zuletzt angegriffen hat. Die jüngsten werden Meldungen wie die von "live"."""
    fertig = []
    for art, ips in dataplane.items():
        for ip, zeit in ips.items():
            if zeit >= ab and (ort := geo.ort(ip)):
                cc, stadt, lat, lon = ort
                maske = q.BIT[art] | masken.get(ip, 0)
                fertig.append([zeit, lat, lon, cc, stadt, geo.netz(ip), maske, q.klasse(maske), ip])
    return fertig


def alles_auswerten(listen, dataplane, geo, jetzt):
    """blocklist.de und dataplane.org zusammen; von dataplane zählen wie bei blocklist.de nur die letzten 48 Stunden."""
    ab = jetzt - 48 * STUNDE
    a = auswerten({**listen, **{f"dp_{art}": [ip for ip, t in ips.items() if t >= ab] for art, ips in dataplane.items()}}, geo)
    return a, dataplane_live(dataplane, geo, a["masken"], jetzt - 2 * STUNDE)


class Lage:
    def __init__(self, geo, radar=False):
        self.geo = geo
        self.q_live = Quelle("blocklist.de", LIVE_ALLE)
        self.q_tacho = Quelle("Telekom-Sicherheitstacho", TACHO_ALLE)
        self.q_listen = Quelle("blocklist.de, 48 Stunden", STUNDE, "https://lists.blocklist.de/")
        self.q_dataplane = None if FREUNDE else Quelle("dataplane.org", STUNDE, "https://dataplane.org/")
        self.q_sans = Quelle("SANS ISC", STUNDE)
        self.q_kev = Quelle("CISA KEV", 6 * STUNDE, q.CISA)
        self.q_epss = Quelle("FIRST EPSS", STUNDE, gilt=6 * STUNDE)
        self.q_circl = Quelle("CIRCL Vulnerability-Lookup", 6 * STUNDE)
        self.q_ransomware = None if FREUNDE else Quelle("Ransomware.live", 6 * STUNDE)
        self.q_radar = Quelle("Cloudflare Radar", 6 * STUNDE) if radar and not FREUNDE else None
        self.q_epss.ab = time.time() + 120  # nach einem leeren Start erst, wenn KEV und CIRCL da sind: sonst gleich zweimal
        self.quellen = tuple(x for x in (self.q_live, self.q_tacho, self.q_listen, self.q_dataplane, self.q_sans, self.q_kev,
                                         self.q_epss, self.q_circl, self.q_ransomware, self.q_radar) if x)
        self.etags, self.listen, self.dataplane, self.live, self.dp_live, self.sans = {}, {}, {}, [], [], {}
        self.live_bis = self.kev = self.zahlen = self.ransomware = self.radar = None
        self.katalog, self.epss, self.epss_gefragt, self.sichtungen, self.tag = {}, {}, [], [], []
        self.strom, self.nr, self.tacho_ids, self.runde = [], 0, {}, 0
        self.lauf = int(time.time())  # Kennung dieses Laufs. Ändert sie sich, holen die Browser den Strom neu.
        self.gefragt = 0.0  # wann zuletzt eine Seite etwas wollte
        self.sensor = self.sensor_ort = None
        self.auswertung, self.fassung = {"masken": {}, "details": {}}, 0
        self.neu()

    # ----- Abrufe -----

    async def hole_live(self, client):
        """Wer wurde seit dem letzten Abruf gemeldet? Beim Start die ganze letzte Stunde."""
        bis = int(time.time())
        ab = max(self.live_bis or 0, bis - STUNDE)
        alle = q.lies_ips(await q.hole(client, f"{q.BLOCKLIST_NEU}?time={ab}", 2_000_000))
        masken = dict.fromkeys(alle, 0)
        for art in LIVE_ARTEN:
            await asyncio.sleep(0.5)
            for ip in q.lies_ips(await q.hole(client, f"{q.BLOCKLIST_NEU}?time={ab}&service={art}", 2_000_000)):
                masken[ip] = masken.get(ip, 0) | q.BIT[art]
        # blocklist.de nennt keinen genauen Zeitpunkt: gleichmässig über das Abruffenster verteilen, bunt gemischt
        reihe = sorted(masken, key=lambda ip: hashlib.md5(ip.encode()).digest())
        for i, ip in enumerate(reihe):
            ort = self.geo.ort(ip)
            if ort:
                cc, stadt, lat, lon = ort
                maske = masken[ip] or self.auswertung["masken"].get(ip, 0)
                zeit = int(ab + (i + 0.5) / len(reihe) * (bis - ab))
                self.live.append([zeit, lat, lon, cc, stadt, self.geo.netz(ip), maske, q.klasse(maske), ip])
        self.live_bis = bis

    async def hole_tacho(self, client):
        """Neuste Angriffe auf die Sensoren der Telekom, Herkunft und Ziel echt. Ist keine Seite offen, nur alle 5 Minuten."""
        stille = time.time() - self.gefragt > ZUSCHAUER
        if stille and time.time() - (self.q_tacho.ok or 0) < LIVE_ALLE:
            return False
        neu = {}
        for ci in (0, 1):  # 0 = Sensoren der Telekom, 1 = Sensoren von Partnern
            for e in q.lies_tacho(await q.hole(client, f"{q.TACHO}retrieveAlertsJson?ci={ci}", 1_000_000, frist=20)):
                if e["id"] not in self.tacho_ids:
                    neu[e["id"]] = e
        if self.runde % 4 == 0 or stille:  # ändern sich nur langsam; ohne Zuschauer bei jedem Abruf, für den Tagesverlauf
            try:
                self.zahlen = q.lies_tacho_zahlen(await q.hole(client, f"{q.TACHO}retrieveAlertStats?ci=-1", 10_000, frist=20))
                self.tag_merken(self.zahlen["minute"], time.time())
            except (httpx.HTTPError, TimeoutError, ValueError, KeyError, TypeError) as e:
                log.info("Telekom-Gesamtzahlen nicht lesbar (%s: %s)", type(e).__name__, e)
        self.runde += 1
        self.tacho_ids.update(dict.fromkeys(neu))
        for alt in list(self.tacho_ids)[:max(len(self.tacho_ids) - 1000, 0)]:
            del self.tacho_ids[alt]
        jetzt = time.time()
        reihe = sorted(neu.values(), key=lambda e: e["zeit"])
        for i, e in enumerate(reihe):  # gleichmässig bis zum nächsten Abruf verteilt: So fliesst es, statt zu stossen
            self.nr += 1
            (vlat, vlon, vcc), (nlat, nlon, ncc) = e["von"], e["nach"]
            self.strom.append([self.nr, "t", e["zeit"], round(jetzt + i * TACHO_ALLE / len(reihe), 2),
                               vlat, vlon, vcc, "", nlat, nlon, ncc, "", e["klasse"], e["text"], "", e["art"], e["luecke"], 0])
        self.strom_kuerzen()

    def tag_merken(self, minute, jetzt):
        """Angriffe pro Minute laut Telekom, gesammelt in Fächern zu 5 Minuten: [Beginn, Summe, Anzahl Werte]"""
        fach = int(jetzt // TAG_FACH * TAG_FACH)
        if self.tag and self.tag[-1][0] == fach:
            self.tag[-1][1:] = self.tag[-1][1] + minute, self.tag[-1][2] + 1
        elif not self.tag or self.tag[-1][0] < fach:
            self.tag.append([fach, minute, 1])
        while self.tag[0][0] <= fach - 24 * STUNDE:
            self.tag.pop(0)

    def tagesverlauf(self):
        """Durchschnitt je Fach über die 24 Stunden bis zum neusten Fach; None, wo nichts gemessen wurde"""
        if not self.tag:
            return None
        bis, werte = self.tag[-1][0], [None] * TAG_FAECHER
        for fach, summe, anzahl in self.tag:
            i = TAG_FAECHER - 1 - (bis - fach) // TAG_FACH
            if 0 <= i < TAG_FAECHER and anzahl > 0:
                werte[i] = round(summe / anzahl)
        return {"bis": bis, "schritt": TAG_FACH, "werte": werte}

    async def hole_listen(self, client):
        for name in ("all", *q.BLOCKLIST_LISTEN):
            roh = await q.hole(client, q.BLOCKLIST_48H.format(name), 20_000_000, self.etags)
            if roh is not None:
                self.listen[name] = q.lies_ips(roh, 1000 if name == "all" else 0)
            await asyncio.sleep(0.5)
        await self.neu_auswerten()

    async def hole_dataplane(self, client):
        """Telnet- und SSH-Logins auf den Sensoren von dataplane.org: wer, und wann zuletzt. Die Listen reichen 7 Tage zurück."""
        ab = time.time() - 48 * STUNDE
        for art, liste in (("telnet", "telnetlogin"), ("ssh", "sshpwauth")):
            roh = await q.hole(client, q.DATAPLANE.format(liste), 20_000_000, self.etags)
            if roh is not None:
                self.dataplane[art] = {ip: t for ip, t in q.lies_dataplane(roh).items() if t >= ab}
            await asyncio.sleep(0.5)
        await self.neu_auswerten()

    async def neu_auswerten(self):
        """Alles neu zusammenzählen. Laufen zwei Auswertungen gleichzeitig, gilt die zuletzt begonnene."""
        self.fassung += 1
        fassung = self.fassung
        ergebnis = await asyncio.to_thread(alles_auswerten, dict(self.listen), dict(self.dataplane), self.geo, time.time())
        if fassung == self.fassung:
            self.auswertung, self.dp_live = ergebnis

    async def hole_sans(self, client):
        heute = datetime.now(timezone.utc).date()
        gestern = heute - timedelta(days=1)
        roh = await q.hole(client, q.SANS + "sources/attacks/100?json", 2_000_000)
        if json.loads(roh) == []:  # kurz nach Mitternacht (UTC) ist der neue Tag bei SANS noch leer: dann gilt der von gestern
            await asyncio.sleep(2)
            roh = await q.hole(client, q.SANS + f"sources/attacks/100/{gestern}?json", 2_000_000)
        self.sans["scanner"] = self._scanner(roh)

        async def teil(name, adresse, lies, grenze=2_000_000):
            """Was nur die Spalten füllt. Fehlt ein Teil, bleibt dort der alte Stand und die anderen kommen trotzdem. Neu
            gefragt wird erst beim nächsten stündlichen Abruf, öfter möchte SANS nicht gefragt werden. Bremst SANS uns,
            geht das gleich an betreibe() weiter."""
            await asyncio.sleep(2)
            try:
                self.sans[name] = lies(await q.hole(client, adresse, grenze))
                return True
            except (httpx.HTTPError, TimeoutError, ValueError, KeyError, TypeError, AttributeError) as e:
                log.info("SANS: %s nicht lesbar (%s: %s)", name, type(e).__name__, e)
                return False

        # Die Ports des laufenden Tages fehlen bei SANS mitunter noch bis in den Abend: dann gelten die von gestern
        for tag, pfad in ((heute, "topports/records/20?json"), (gestern, f"topports/records/20/{gestern}?json")):
            if await teil("ports", q.SANS + pfad, q.lies_ports):
                self.sans["ports_tag"] = tag.isoformat()
                break
        await teil("verlauf", q.SANS + f"dailysummary/{heute - timedelta(days=30)}/{heute}?json", lambda roh: q.lies_verlauf(roh, heute))
        await teil("warnstufe", q.SANS + "infocon?json", q.lies_warnstufe)
        await teil("trends", q.TRENDS, q.lies_trends, 500_000)  # neu aufgetauchte Pfade und Namen

    def _scanner(self, roh):
        fertig = []
        for s in q.lies_scanner(roh):
            ort = self.geo.ort(s["ip"])
            if ort:
                cc, stadt, lat, lon = ort
                fertig.append([lat, lon, cc, stadt, self.geo.netz(s["ip"]), s["ziele"], s["meldungen"], s["seit"], s["ip"]])
        return fertig

    async def hole_kev(self, client):
        if not self.katalog:  # Stand ohne Nachschlagewerk: ganz holen, nicht «unverändert» hören
            self.etags.pop(q.CISA, None)
        roh = await q.hole(client, q.CISA, 20_000_000, self.etags)
        if roh is not None:
            kev = await asyncio.to_thread(q.lies_kev, roh, datetime.now(timezone.utc).date())
            self.katalog, self.kev = kev.pop("katalog"), kev

    def gesuchte_cves(self):
        """Lücken, die der Globus zeigt: aus der Mustertabelle, die meistgesehenen bei CIRCL, die neusten im KEV-Katalog"""
        alle = [*q.MUSTER_NAMEN, *(s[0] for s in self.sichtungen[:30]), *(e["cve"] for e in (self.kev or {}).get("liste", []))]
        return list(dict.fromkeys(alle))[:100]

    async def hole_epss(self, client):
        """EPSS nur für die Lücken, die der Globus zeigt. Neu gefragt wird, wenn welche dazukommen, sonst alle 6 Stunden
        (FIRST rechnet einmal am Tag neu)."""
        gesucht = self.gesuchte_cves()
        if set(gesucht) <= set(self.epss_gefragt) and time.time() - (self.q_epss.ok or 0) < 6 * STUNDE:
            return False
        self.epss = q.lies_epss(await q.hole(client, q.EPSS.format(",".join(gesucht)), 500_000))
        self.epss_gefragt = gesucht

    async def hole_circl(self, client):
        """Meldungen «ausgenutzt» der letzten 7 Tage, höchstens 2 Seiten: CIRCL bittet, den Bestand nicht abzugrasen."""
        ab = (datetime.now(timezone.utc).date() - timedelta(days=7)).isoformat()
        zeilen = []
        for seite in (1, 2):
            d = json.loads(await q.hole(client, q.CIRCL.format(ab, seite), 10_000_000))
            zeilen += d["data"]
            if int(d["metadata"]["count"]) <= seite * int(d["metadata"]["per_page"]):
                break
            await asyncio.sleep(5)
        self.sichtungen = q.lies_sichtungen(zeilen)

    async def hole_ransomware(self, client):
        """Veröffentlichte Opfer je Land in 30 Tagen. Ransomware.live erlaubt je Adresse einen Abruf pro Minute.
        Aus den Antworten bleiben nur Land und Datum, Namen der Opfer werden nie übernommen."""
        jetzt, paare = time.time(), []
        for i, (jahr, monat) in enumerate(q.ransomware_monate(jetzt)):
            if i:
                await asyncio.sleep(65)
            roh = await q.hole(client, q.RANSOMWARE.format(jahr, monat), 10_000_000)
            paare += await asyncio.to_thread(q.lies_ransomware, roh)
        self.ransomware = q.ransomware_zaehlen(paare, jetzt)

    async def hole_radar(self, client):
        """Cloudflare Radar, DDoS auf Webseiten in 7 Tagen: Anteil je Zielland (Land der Kundschaft von Cloudflare) und
        woher die Angriffe aufs Heimatland kamen. Der Token geht nur in diesen beiden Abrufen mit."""
        token = radar_token()
        if not token:
            raise KeinToken()
        kopf = {"Authorization": f"Bearer {token}"}
        ziele = q.lies_radar(await q.hole(client, q.RADAR + RADAR_ZIELE, 2_000_000, kopf=kopf), "targetCountryAlpha2")
        await asyncio.sleep(2)
        herkunft = q.lies_radar(await q.hole(client, q.RADAR + RADAR_HERKUNFT.format(HEIMAT), 2_000_000, kopf=kopf),
                                "originCountryAlpha2", HEIMAT)
        if not ziele:
            raise ValueError("keine Zielländer")
        self.radar = {"tage": 7, "ziele": ziele, "herkunft": [h[0] for h in herkunft]}

    async def betreibe(self, quelle, abruf, client):
        """Endlosschleife einer Quelle. Nach Fehlern in wachsenden Abständen neu versuchen."""
        nochmal = 60
        if (rest := quelle.ab - time.time()) > 0:  # eben erst neu gestartet
            await asyncio.sleep(min(rest, 6 * STUNDE))
        while True:
            try:
                if await abruf(client) is False:  # gerade nichts zu tun
                    await asyncio.sleep(quelle.alle)
                    continue
                quelle.ok, quelle.fehler, warte, nochmal = int(time.time()), None, quelle.alle, 60
                quelle.ab = quelle.ok + warte
            except Exception as e:  # eine kaputte Quelle darf nie den Dienst anhalten
                quelle.fehler = fehlertext(e)
                warte, nochmal = max(min(nochmal, STUNDE), getattr(e, "warte", 0)), nochmal * 2
                quelle.ab = int(time.time()) + getattr(e, "warte", 0)  # ein Neustart darf es gleich wieder versuchen, ausser wir wurden gebremst
                for url in [u for u in self.etags if quelle.adresse and u.startswith(quelle.adresse)]:
                    del self.etags[url]  # sonst ginge eine unlesbare Antwort beim nächsten Mal als «unverändert» durch
                log.warning("%s: %s (%s: %s), neuer Versuch in %d s", quelle.name, quelle.fehler, type(e).__name__, e, warte)
            if quelle is not self.q_tacho:  # die Telekom erreicht die Seite über /api/strom
                self.neu()
            if quelle not in (self.q_live, self.q_tacho):  # die laufen oft, dafür lohnt sich das Schreiben nicht
                self.sichern()
            await asyncio.sleep(warte + random.uniform(0, min(5, warte / 10)))

    # ----- Eigener Sensor und Strom -----

    def sensor_einrichten(self):
        """Wo der eigene Sensor auf dem Globus steht: SENSOR_ORT, sonst die Mitte von SENSOR_LAND."""
        if SENSOR_ORT:
            breite, _, laenge = SENSOR_ORT.partition(",")
            ort = float(breite), float(laenge)
        else:
            ort = self.geo.mitte(SENSOR_LAND)
        if not ort or not (-90 <= ort[0] <= 90 and -180 <= ort[1] <= 180):
            raise ValueError(f"Wo steht der Sensor? SENSOR_ORT «{SENSOR_ORT}» oder SENSOR_LAND «{SENSOR_LAND}» passt nicht.")
        self.sensor_ort = [round(ort[0], 2), round(ort[1], 2), SENSOR_LAND]

    def sensor_melden(self, ip, port, dienst, text, roh=""):
        """Jemand hat den eigenen Sensor angesprochen: sofort in den Strom, Ziel echt. `roh` (die Anfrage ohne Zugangsdaten)
        dient nur zum Erkennen bekannter Lücken und wird nicht aufbewahrt."""
        klasse, name, art = sensor.DIENSTE[dienst]
        zlat, zlon, zcc = self.sensor_ort
        try:
            adresse = ipaddress.ip_address(ip.split("%")[0])
        except ValueError:
            return
        adresse = getattr(adresse, "ipv4_mapped", None) or adresse
        ort = self.geo.ort(str(adresse)) if adresse.is_global else None
        if ort:
            vcc, vort, vlat, vlon = ort
        elif adresse.is_global:
            vcc, vort, vlat, vlon = "", "Ort unbekannt", zlat, zlon
        else:  # aus dem eigenen Netz: kein Bogen, nur ein Puls am Sensor
            vcc, vort, vlat, vlon = zcc, EIGENES_NETZ[0] if adresse.is_loopback else EIGENES_NETZ[1], zlat, zlon
        # Steht die Adresse in den 48-Stunden-Listen (blocklist.de, dataplane.org)? 2 = laut blocklist.de seit Monaten aktiv
        masken = self.auswertung["masken"]
        flagge = 2 if masken.get(str(adresse), 0) & q.DAUERND else int(str(adresse) in masken)
        jetzt = time.time()
        self.nr += 1
        self.strom.append([self.nr, "s", int(jetzt), round(jetzt, 2), vlat, vlon, vcc, vort, zlat, zlon, zcc, "Dein Sensor",
                           klasse, f"{name}, Port {port}" + (f", {text}" if text else ""), str(adresse),
                           art, q.luecke_erkennen(roh), flagge])
        self.strom_kuerzen()

    def strom_kuerzen(self):
        grenze, zuviel, i = time.time() - STROM_DAUER, len(self.strom) - STROM_MAX, 0
        while i < len(self.strom) and (i < zuviel or self.strom[i][2] < grenze):
            i += 1
        del self.strom[:i]

    def strom_ab(self, lauf, seit):
        """Was eine Seite noch nicht hat. Kennt sie diesen Lauf nicht (Neustart), bekommt sie alles."""
        if lauf != str(self.lauf):
            seit = 0
        i = bisect.bisect_right(self.strom, seit, key=lambda e: e[0])
        d = {"lauf": self.lauf, "nr": self.nr, "jetzt": round(time.time(), 2), "strom": self.strom[i:],
             "zahlen": self.zahlen, "quelle": self.q_tacho.zustand()}
        if not FREUNDE:
            d["sensor"] = {"ort": self.sensor_ort, "ports": self.sensor.offene(),
                           "nur_hier": self.sensor.bind in ("127.0.0.1", "::1", "localhost")} if self.sensor else None
        return d

    # ----- Ablage -----

    @staticmethod
    def stand_datei():
        """Jede Fassung hat ihre eigene Datei: Aus dem Stand der vollen Version soll nichts in die für Freunde geraten."""
        return Path(ABLAGE, "stand-freunde.json" if FREUNDE else "stand.json")

    def sichern(self):
        """Stand ablegen: erst daneben schreiben, dann umbenennen. So bleibt nie eine halbe Datei stehen."""
        if not ABLAGE:
            return
        ziel = self.stand_datei()
        try:
            ziel.parent.mkdir(parents=True, exist_ok=True)
            ziel.with_suffix(".neu").write_text(json.dumps({
                "arten": list(q.BIT), "quellen": {x.name: [x.ok, x.fehler, x.ab] for x in self.quellen}, "etags": self.etags,
                **{k: getattr(self, k) for k in ("listen", "dataplane", "live", "live_bis", "sans", "kev", "strom", "zahlen",
                                                  *ZUSATZ)},
                "tacho_ids": list(self.tacho_ids), "tag": self.tag, **({"freunde": True} if FREUNDE else {}),
            }, ensure_ascii=False, separators=(",", ":")), "utf-8")
            ziel.with_suffix(".neu").replace(ziel)
        except OSError as e:
            log.warning("Stand nicht gesichert: %s", e)

    def wiederherstellen(self):
        """Stand vom letzten Lauf übernehmen. Ist er beschädigt oder von einer anderen Fassung, beginnt der Dienst leer."""
        if not ABLAGE or not self.stand_datei().exists():
            return
        jetzt = time.time()
        try:
            d = json.loads(self.stand_datei().read_text("utf-8"))
            if d["arten"] != list(q.BIT) or d.get("freunde", False) != FREUNDE:  # auch umbenannt kommt der andere nicht herein
                raise ValueError("andere Fassung")
            staende = {x: d["quellen"][x.name] for x in self.quellen if x.name in d["quellen"]}
            if not all(isinstance(s, list) and len(s) == 3 for s in staende.values()):
                raise ValueError("Stand der Quellen unlesbar")
            listen, dataplane = d["listen"], d.get("dataplane") or {}
            auswertung = alles_auswerten(listen, dataplane, self.geo, jetzt) if listen or dataplane else (self.auswertung, [])
            live = (d["live"], d["live_bis"]) if (d["live_bis"] or 0) > jetzt - STUNDE else ([], None)
            strom = [strom_auffuellen(e) for e in d.get("strom") or [] if len(e) in (15, 18) and e[2] >= jetzt - STROM_DAUER]
            rest = d["etags"], listen, dataplane, d["sans"], d["kev"], d.get("zahlen"), dict.fromkeys(d.get("tacho_ids") or [])
            zusatz = {k: d[k] if isinstance(d.get(k), typ) else None if k in ("ransomware", "radar") else typ()
                      for k, typ in ZUSATZ.items()}
            if not all(isinstance(s, list) and len(s) == 5 for s in zusatz["sichtungen"]):
                raise ValueError("Sichtungen unlesbar")
            tag = [t for t in d.get("tag") or [] if len(t) == 3 and all(isinstance(x, (int, float)) for x in t)
                   and jetzt - 24 * STUNDE < t[0] <= jetzt]
        except (OSError, ValueError, KeyError, TypeError, AttributeError, IndexError) as e:
            log.warning("Letzter Stand nicht lesbar, beginne leer (%s: %s)", type(e).__name__, e)
            return
        for x, (ok, fehler, ab) in staende.items():
            x.ok, x.fehler, x.ab = ok, fehler, ab
        (self.auswertung, self.dp_live), (self.live, self.live_bis) = auswertung, live
        self.etags, self.listen, self.dataplane, self.sans, self.kev, self.zahlen, self.tacho_ids = rest
        self.strom, self.nr, self.tag = strom, max((e[0] for e in strom), default=0), sorted(tag)
        for k, wert in zusatz.items():
            setattr(self, k, wert)
        if not self.q_radar:
            self.radar = None  # Token weg: alte Zahlen nicht ewig stehen lassen
        if not self.katalog:
            self.q_kev.ab = 0  # Stand von früher, ohne Nachschlagewerk: KEV gleich holen
        self.neu()

    # ----- Antworten -----

    def neu(self):
        """Antwort für /api/lage einmal fertig bauen; danach geht sie unverändert an alle Browser."""
        grenze = time.time() - STUNDE - LIVE_ALLE
        self.live = [e for e in self.live if e[0] >= grenze]
        live = sorted([*self.live, *(e for e in self.dp_live if e[0] >= grenze)], key=lambda e: e[0])
        if FREUNDE:  # gekürzt sehen Nachbarn gleich aus: Eine Nummer am Schluss sagt der Seite, wer dieselbe Adresse hat
            nummern = {}
            live = [[*e, nummern.setdefault(e[8], len(nummern))] for e in live]
        a = self.auswertung
        self.antwort = als_json({
            "quellen": [x.zustand() for x in self.quellen if x is not self.q_tacho],
            "ortsdaten": self.geo.stand,
            "arten": [art if art != "telnet" or self.q_dataplane else None for art in q.BIT],  # Telnet kennt nur dataplane.org
            "live": live,
            "live_bis": self.live_bis,
            **{k: a.get(k) for k in ("gesamt", "dauernd", "bloecke", "gesperrt", "laender", "orte", "netze")},
            **{k: self.sans.get(k) for k in ("scanner", "ports", "ports_tag", "verlauf", "warnstufe", "trends")},
            "kev": self.kev,
            "cves": self.cve_lexikon(),
            "sichtungen": [[cve, tage, versuche, absender, self.cve_name(cve, name)]
                           for cve, tage, versuche, absender, name in self.sichtungen[:30]],
            "tagesverlauf": self.tagesverlauf(),
            **({} if FREUNDE else {"ransomware": self.ransomware, "radar": self.radar, "heimat": HEIMAT}),
        })

    def cve_name(self, cve, sonst=""):
        """Was betroffen ist: eigene Mustertabelle (deutsch, kurz), sonst KEV-Katalog, sonst `sonst`"""
        return q.MUSTER_NAMEN.get(cve) or (self.katalog.get(cve) or [""])[0] or sonst

    def cve_lexikon(self):
        """Zu jeder Lücke, die der Globus zeigt: [Name, im KEV-Katalog seit (oder ""), für Erpressung genutzt 1/0,
        EPSS, Perzentil]. EPSS und Perzentil sind None, solange FIRST nichts geliefert hat."""
        offseq = {s[0]: s[4] for s in self.sichtungen}
        return {cve: [self.cve_name(cve, offseq.get(cve, "")), *(self.katalog.get(cve) or ["", "", 0])[1:],
                      *(self.epss.get(cve) or [None, None])] for cve in self.gesuchte_cves()}

    def land(self, cc):
        a = self.auswertung
        d = a["details"].get(cc)
        scanner = [s for s in self.sans.get("scanner") or [] if s[2] == cc]
        gesperrt = a.get("gesperrt_netze", {}).get(cc, [])
        stunde = [e for e in self.strom if e[1] == "t" and e[2] >= time.time() - 3600]  # die Seite schreibt «letzte Stunde»
        telekom = [sum(e[6] == cc for e in stunde), sum(e[10] == cc for e in stunde)]
        eigen = sum(e[1] == "s" and e[6] == cc and e[7] not in EIGENES_NETZ for e in self.strom)
        opfer = list((self.ransomware or {}).get("laender", {}))  # meiste zuerst
        ransomware = [self.ransomware["laender"][cc], opfer.index(cc) + 1, len(opfer)] if cc in opfer else None
        ziele = [z[0] for z in (self.radar or {}).get("ziele", [])]
        ddos = [self.radar["ziele"][ziele.index(cc)][1], ziele.index(cc) + 1] if cc in ziele else None
        if not d and not scanner and not gesperrt and not any(telekom) and not eigen and not ransomware and not ddos:
            return None
        d = d or {"klassen": [0] * 4, "arten": Counter(), "orte": Counter(), "netze": Counter()}
        return {"code": cc, "klassen": d["klassen"], "arten": dict(d["arten"].most_common()),
                "orte": [list(o) for o in d["orte"].most_common(9) if o[0]][:8],
                "netze": [list(n) for n in d["netze"].most_common(9) if n[0]][:8],
                "scanner": scanner[:8], "scanner_gesamt": len(scanner),
                "gesperrt": gesperrt[:8], "gesperrt_gesamt": [len(gesperrt), sum(g[2] for g in gesperrt)],
                "telekom": telekom,
                **({} if FREUNDE else {"sensor": eigen, "ransomware": ransomware, "ddos": ddos,
                                       "ddos_herkunft": (self.radar or {}).get("herkunft", []) if cc == HEIMAT else []})}


# ---------- Web ----------

class Datei:
    """Fertige Antwort im Speicher: Inhalt, gepackter Inhalt, Prüfsumme als ETag."""

    def __init__(self, typ, roh):
        self.typ, self.roh = typ, roh
        self.etag = f'"{hashlib.sha256(roh).hexdigest()[:24]}"'
        gz = gzip.compress(roh, 6, mtime=0)
        self.gz = gz if len(gz) < len(roh) * 0.95 else None

    def antwort(self, request):
        kopf = {"ETag": self.etag, "Cache-Control": "no-cache", "Vary": "Accept-Encoding", "Content-Type": self.typ}
        if self.etag in request.headers.get("if-none-match", ""):
            return Response(status_code=304, headers=kopf)
        if self.gz and "gzip" in request.headers.get("accept-encoding", ""):
            return Response(self.gz, headers={**kopf, "Content-Encoding": "gzip"})
        return Response(self.roh, headers=kopf)


def als_json(d):
    """Fertige Antwort aus Daten. In der Freunde-Version ist hier die letzte Kontrolle: Keine Adresse kommt ungekürzt durch,
    auch nicht in Texten, die Angreifer geschickt haben."""
    text = json.dumps(d, ensure_ascii=False, separators=(",", ":"))
    return Datei("application/json", (q.ohne_adressen(text) if FREUNDE else text).encode())


TYPEN = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
         ".json": "application/json", ".bin": "application/octet-stream", ".woff2": "font/woff2", ".svg": "image/svg+xml",
         ".png": "image/png"}


def zuschneiden(text):
    """index.html und app.js enthalten beide Fassungen. Was zwischen <!--voll--> und <!--/voll--> steht (in app.js /*voll*/ und
    /*/voll*/), gibt es nur in der vollen, was in <!--freunde:…--> steht, nur in der für Freunde. Ausgeliefert wird immer nur
    die eine, ohne die Marken."""
    if FREUNDE:
        text = re.sub(r"(<!--|/\*)voll(-->|\*/).*?(<!--|/\*)/voll(-->|\*/)", "", text, flags=re.S)
        return re.sub(r"<!--freunde:(.*?)-->", r"\1", text, flags=re.S)
    return re.sub(r"<!--freunde:.*?-->|(<!--|/\*)/?voll(-->|\*/)", "", text, flags=re.S)


def dateien_laden():
    """Alles beim Start einlesen. Ausgeliefert wird nur, was hier drinsteht – ein Pfad nach draussen ist nicht möglich."""
    fertig = {}
    for p in STATISCH.rglob("*"):
        if p.is_file() and p.suffix in TYPEN:
            roh = p.read_bytes()
            fertig[p.relative_to(STATISCH).as_posix()] = Datei(
                TYPEN[p.suffix], zuschneiden(roh.decode()).encode() if p.suffix in (".html", ".js") else roh)
    if "index.html" in fertig:
        fertig[""] = fertig["index.html"]
    return fertig


class Schutzkopf:
    """Strenge Kopfzeilen für jede Antwort: nur eigene Skripte, keine Verbindung nach aussen, kein Zugriff auf Kamera, Mikrofon
    oder Standort. Die Freunde-Version bittet ausserdem Suchmaschinen, sie auszulassen."""

    KOPF = [(k.encode(), v.encode()) for k, v in {
        "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; "
                                   "font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; "
                                   "frame-ancestors 'self'",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
        "cross-origin-resource-policy": "same-origin",
        "permissions-policy": "camera=(), geolocation=(), microphone=(), payment=(), usb=()",
    }.items()]
    OHNE_SUCHE = (b"x-robots-tag", b"noindex, nofollow")

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        async def senden(m):
            if m["type"] == "http.response.start":
                m = {**m, "headers": [*m["headers"], *self.KOPF, *([self.OHNE_SUCHE] if FREUNDE else [])]}
            await send(m)
        await self.app(scope, receive, senden if scope["type"] == "http" else send)


async def api_lage(request):
    return request.app.state.lage.antwort.antwort(request)


async def api_strom(request):
    lage = request.app.state.lage
    lage.gefragt = time.time()
    seit = request.query_params.get("seit", "")
    return als_json(lage.strom_ab(request.query_params.get("lauf", ""), int(seit) if seit.isdigit() else 0)).antwort(request)


async def api_land(request):
    d = request.app.state.lage.land(request.path_params["cc"].upper())
    if d is None:
        return PlainTextResponse("Zu diesem Land liegt nichts vor.", 404)
    return als_json(d).antwort(request)


async def healthz(request):
    tot = [t.get_name() for t in request.app.state.aufgaben if t.done()]
    return PlainTextResponse("abgestürzt: " + ", ".join(tot) if tot else "ok", 503 if tot else 200)


async def statisch(request):
    dateien = dateien_laden() if ENTWICKLUNG else request.app.state.dateien
    d = dateien.get(request.path_params["pfad"])
    return d.antwort(request) if d else PlainTextResponse("Nicht gefunden.", 404)


@contextlib.asynccontextmanager
async def lebenslauf(app):
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    radar = radar_token()
    if FREUNDE:
        log.info("Freunde-Version: ohne dataplane.org, Ransomware.live, Cloudflare Radar und eigenen Sensor, Adressen gekürzt")
    elif radar is False:  # nur sagen, wo es hakt – nie, was drinsteht
        log.warning("Cloudflare Radar aus: Der Token in CLOUDFLARE_TOKEN bzw. %s hat nicht die erwartete Form "
                    "(eine Zeile, nur Buchstaben, Ziffern, - und _)", TOKEN_DATEI or "CLOUDFLARE_TOKEN_DATEI")
    elif radar is None:
        log.info("Cloudflare Radar aus: kein Token eingerichtet")
    lage = app.state.lage = Lage(q.Geo(GEO_ORDNER, STATISCH / "welt" / "laender.json"), radar=bool(radar))
    del radar
    lage.wiederherstellen()
    app.state.dateien = dateien_laden()
    if not FREUNDE and (ports := sensor.ports_lesen(SENSOR_PORTS)):
        lage.sensor_einrichten()
        lage.sensor = sensor.Sensor(ports, SENSOR_BIND, lage.sensor_melden)
        await lage.sensor.starten()
    grenzen = httpx.Timeout(30, connect=10)
    async with httpx.AsyncClient(headers={"User-Agent": AGENT}, timeout=grenzen, follow_redirects=True) as client:
        app.state.aufgaben = [asyncio.create_task(lage.betreibe(x, abruf, client), name=x.name) for x, abruf in (
            (lage.q_live, lage.hole_live), (lage.q_tacho, lage.hole_tacho), (lage.q_listen, lage.hole_listen),
            (lage.q_dataplane, lage.hole_dataplane), (lage.q_sans, lage.hole_sans), (lage.q_kev, lage.hole_kev),
            (lage.q_epss, lage.hole_epss), (lage.q_circl, lage.hole_circl), (lage.q_ransomware, lage.hole_ransomware),
            (lage.q_radar, lage.hole_radar)) if x]
        try:
            yield
        finally:
            for t in app.state.aufgaben:
                t.cancel()
            await asyncio.gather(*app.state.aufgaben, return_exceptions=True)
            if lage.sensor:
                await lage.sensor.stoppen()
            lage.sichern()


app = Starlette(
    routes=[
        Route("/api/lage", api_lage),
        Route("/api/strom", api_strom),
        Route("/api/land/{cc}", api_land),
        Route("/healthz", healthz),
        Route("/{pfad:path}", statisch),
    ],
    middleware=[Middleware(Schutzkopf)],
    lifespan=lebenslauf,
)
