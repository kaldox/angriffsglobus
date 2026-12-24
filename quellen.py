"""Quellen des Angriffsglobus: Adressen, Abruf mit Grenzen, Auswertung der Antworten, Ortsdaten.

Alle Quellen sind öffentlich. Ein Konto braucht nur Cloudflare Radar, und das ist freiwillig.
Regeln, an die sich die Abrufe halten:
  blocklist.de      Antworten zwischenspeichern, Quelle nennen
  Telekom           Sicherheitstacho: nicht öfter als die eigene Seite (alle 25 s), Quelle nennen. Nutzungsbedingungen
                    nennt die Seite keine: privat zeigen, vor einer öffentlichen Seite bei der Telekom nachfragen.
  dataplane.org     nur nichtkommerziell und nicht weitergeben: Der Globus darf damit nicht öffentlich erreichbar sein.
                    Höchstens stündlich (so oft erneuert dataplane die Listen), mit ETag.
  SANS ISC          eigener User-Agent, höchstens stündlich, bei HTTP 429 mindestens 5 Minuten warten, CC BY-NC-SA 4.0
  CISA KEV          gemeinfrei
  FIRST EPSS        frei und ohne Konto, Quelle nennen. Gedacht zum Nachschlagen, nicht zum Abgrasen: nur die Lücken,
                    die der Globus zeigt (höchstens 100 in einem Abruf), neu höchstens alle 6 Stunden.
  CIRCL             Vulnerability-Lookup: ohne Konto höchstens 20 Abfragen je Minute, den Bestand nicht abgrasen. Eine
                    Lizenz nennt CIRCL nicht: privat zeigen, Quelle nennen. Hier ein Abruf alle 6 Stunden.
  Ransomware.live   API v2: nur persönlich und nichtkommerziell, mit sichtbarem «Source: Ransomware.live» und Link, je
                    Adresse höchstens ein Abruf pro Minute, nichts weitergeben. Behalten werden nur Land und Datum der
                    Opfer, nie Namen oder Beschreibungen.
  Cloudflare Radar  CC BY-NC 4.0. Nur mit eigenem Token (eigenes Konto, Recht «Radar: Read»). Der Token geht nur an
                    api.cloudflare.com und steht nie im Stand, im Protokoll oder in einer Antwort.
  DB-IP Lite        CC BY 4.0, Link "IP Geolocation by DB-IP" in der Oberfläche
Die Freunde-Version (FREUNDE=1, app.py) kommt ohne dataplane.org, Ransomware.live und Cloudflare Radar aus. Was «privat zeigen»
heisst, gilt auch für sie: hinter ein Passwort, nicht für die Öffentlichkeit.
"""
import asyncio
import html
import ipaddress
import json
import re
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import unquote

import maxminddb

BLOCKLIST_NEU = "https://api.blocklist.de/getlast.php"
BLOCKLIST_48H = "https://lists.blocklist.de/lists/{}.txt"
TACHO = "https://api.sicherheitstacho.eu/alert/"
DATAPLANE = "https://dataplane.org/{}.txt"
SANS = "https://isc.sans.edu/api/"
TRENDS = "https://isc.sans.edu/feeds/trends.json"
CISA = "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json"
EPSS = "https://api.first.org/data/v1/epss?cve={}"
CIRCL = "https://vulnerability.circl.lu/api/sighting/?type=exploited&date_from={}&per_page=1000&page={}"
RANSOMWARE = "https://api.ransomware.live/v2/victims/{}/{:02d}"
RADAR = "https://api.cloudflare.com/client/v4/radar/attacks/layer7/top/"
CVE = re.compile(r"CVE-\d{4}-\d{4,7}")

# Angriffsart -> Klasse auf dem Globus (0 Login, 1 E-Mail, 2 Webseiten; 3 = ohne Angabe).
# Die Namen sind die Listen von blocklist.de, dazu "telnet" von dataplane.org (dessen SSH-Liste zählt als "ssh").
ARTEN = {"ssh": 0, "telnet": 0, "ftp": 0, "sip": 0, "mail": 1, "imap": 1, "apache": 2, "bots": 2, "bruteforcelogin": 2}
BIT = {art: 1 << i for i, art in enumerate(ARTEN)}
DAUERND = 1 << len(ARTEN)  # Liste "strongips": seit über 2 Monaten aktiv und mehr als 5000 Angriffe
BIT["strongips"] = DAUERND
BLOCKLIST_LISTEN = [art for art in BIT if art != "telnet"]
_KLASSENMASKE = [sum(BIT[a] for a, k in ARTEN.items() if k == n) for n in range(3)]

# Sicherheitstacho: Art des angegriffenen Sensors -> Klasse und Name
TACHO_ARTEN = {
    "Remote Administration": (0, "Fernzugriff"), "VoIP": (0, "Telefonie (SIP)"), "File Transfer": (0, "Dateiübertragung"),
    "VPN": (0, "VPN"), "Database": (0, "Datenbank"), "Email": (1, "E-Mail"), "Web": (2, "Webseite"),
    "File Sharing": (3, "Dateifreigabe"), "Industrial Control": (3, "Industrieanlage"), "Network Service": (3, "Netzwerkdienst"),
    "Printing": (3, "Drucker"), "Chat": (3, "Chat"),
}

# So viele der 256 Adressen eines /24-Netzes gelistet = pauschal gesperrter Block, keine einzelnen Angreifer.
# Am 2026-12-17 waren das 32 Netze mit 8066 Adressen, 30 % der ganzen Liste.
BLOCK_AB = 200

# Woran man in einer Anfrage den Angriff auf eine bekannte Lücke erkennt: (Muster, CVE, was betroffen ist).
# Passt ein Muster, ist das ein starker Hinweis, kein Beweis: Ob das Ziel überhaupt verwundbar war und ob der Angriff
# gelang, weiss niemand. Ohne CVE: typische Suche nach Zugangsdaten oder Logins. Die erste passende Zeile gilt.
# Die CVE-Nummern sind am 2026-12-19 mit dem KEV-Katalog abgeglichen; nicht darin: 2017-17215, 2019-12725, 2016-20016.
MUSTER = [(re.compile(m, re.I), cve, name) for m, cve, name in (
    (r"/SDK/webLanguage", "CVE-2021-36260", "Hikvision-Kameras"),
    (r"/cgi-bin/luci/;stok=/locale", "CVE-2023-1389", "TP-Link Archer AX21"),
    (r"/GponForm/diag_Form", "CVE-2018-10562", "GPON-Router von Dasan"),
    (r"/eval-stdin\.php", "CVE-2017-9841", "PHPUnit"),
    (r"invokefunction&function=", "CVE-2018-20062", "ThinkPHP"),
    (r"/actuator/gateway/routes", "CVE-2022-22947", "Spring Cloud Gateway"),
    (r"%%32%65", "CVE-2021-42013", "Apache HTTP Server"),
    (r"\.%2e/", "CVE-2021-41773", "Apache HTTP Server"),
    (r"/remote/fgt_lang\?lang=/\.\.", "CVE-2018-13379", "FortiOS SSL-VPN"),
    (r"/dana-na/\.\./", "CVE-2019-11510", "Pulse Connect Secure"),
    (r"/vpns?/\.\./vpns/|/vpns/portal/scripts/", "CVE-2019-19781", "Citrix ADC"),
    (r"/oauth/idp/\.well-known/openid-configuration", "CVE-2023-4966", "Citrix NetScaler (Citrix Bleed)"),
    (r"/p/u/doAuthentication\.do", "CVE-2025-5777", "Citrix NetScaler (Citrix Bleed 2)"),
    (r"/mgmt/tm/util/bash", "CVE-2022-1388", "F5 BIG-IP"),
    (r"/tmui/login\.jsp/\.\.;", "CVE-2020-5902", "F5 BIG-IP"),
    (r"/api/v1/totp/user-backup-code/\.\.", "CVE-2023-46805", "Ivanti Connect Secure"),
    (r"/cgi-bin/nas_sharing\.cgi", "CVE-2024-3273", "D-Link-NAS"),
    (r"/ztp/cgi-bin/handler", "CVE-2022-30525", "Zyxel-Firewalls"),
    (r"/cgi-bin/mainfunction\.cgi", "CVE-2020-8515", "DrayTek Vigor"),
    (r"/cgi-bin/ViewLog\.asp", "CVE-2017-18368", "Zyxel P660HN"),
    (r"/cgi-bin/config\.exp", "CVE-2019-1653", "Cisco RV320/RV325"),
    (r"/ctrlt/DeviceUpgrade_1", "CVE-2017-17215", "Huawei HG532"),
    (r"/(picdesc|wanipcn)\.xml", "CVE-2014-8361", "Router mit Realtek-SDK"),
    (r"/cgi-bin/kerbynet", "CVE-2019-12725", "Zeroshell"),
    (r"(^|\s)/shell\?", "CVE-2016-20016", "MVPower-Videorekorder"),
    (r"/wls-wsat/CoordinatorPortType", "CVE-2017-10271", "Oracle WebLogic"),
    (r"%252e%252e%252fconsole\.portal", "CVE-2020-14882", "Oracle WebLogic"),
    (r"/_ignition/execute-solution", "CVE-2021-3129", "Laravel"),
    (r"autodiscover\.json\?@", "CVE-2021-34473", "Microsoft Exchange (ProxyShell)"),
    (r"opensymphony\.webwork\.ServletActionContext", "CVE-2022-26134", "Atlassian Confluence"),
    (r"%\{\(#_='multipart/form-data'\)", "CVE-2017-5638", "Apache Struts"),
    (r"\$\{jndi:", "CVE-2021-44228", "Log4j (Log4Shell)"),
    (r"\?%ad[ds](\+|%20| )", "CVE-2024-4577", "PHP-CGI unter Windows"),
    (r"\?-d(\+|%20| )allow_url_include", "CVE-2012-1823", "PHP-CGI"),
    (r"/api/index\.php/v1/config/application\?public=true", "CVE-2023-23752", "Joomla"),
    (r"/cgi-bin/;", "CVE-2016-6277", "NETGEAR-Router"),
    (r"/\.env\b", None, "sucht Zugangsdaten (.env)"),
    (r"/\.git/", None, "sucht Quellcode (.git)"),
    (r"/\.aws/|/wp-config\.php", None, "sucht Zugangsdaten"),
    (r"/(wp-login|xmlrpc)\.php", None, "WordPress-Login"),
    (r"/boaform/admin/formLogin", None, "Login auf Router (Boa)"),
    (r"/HNAP1", None, "sucht D-Link-Router"),
    (r"/manager/html", None, "Tomcat-Login"),
    (r"/phpmyadmin", None, "sucht phpMyAdmin"),
    (r"/sysmgmt/2015/bmc/info", None, "sucht Dell iDRAC"),
    (r"/CGI/Java/Serviceability", None, "sucht Cisco-Telefone"),
)]
MUSTER_NAMEN = {cve: name for _, cve, name in MUSTER if cve}


def luecke_erkennen(text):
    """[CVE oder None, was betroffen ist] zur ersten passenden Zeile in MUSTER, sonst None.
    Geprüft wird die Anfrage so, wie sie kam, und einmal entschlüsselt (%XX): Angreifer verpacken gern."""
    if not isinstance(text, str) or not text:
        return None
    roh = text[:4096]
    varianten = (roh, unquote(roh, errors="replace"))
    for muster, cve, name in MUSTER:
        if any(muster.search(t) for t in varianten):
            return [cve, name]
    return None


def druckbar(text, laenge):
    """Nur druckbare ASCII-Zeichen, Leerraum zusammengefasst, gekürzt. Was Angreifer schicken, ist nie vertrauenswürdig."""
    text = re.sub(r"\s+", " ", re.sub(r"[^\x20-\x7e]+", " ", str(text))).strip()
    return text[:laenge] + ("…" if len(text) > laenge else "")


# Adressen in einem Text, Punkt und Doppelpunkt auch verschlüsselt (%2e, %3a). IPv6: nur 2000::/3, mehr ist nicht vergeben.
ADRESSE_V4 = re.compile(r"((?:\d{1,3}(?:\.|%2e)){3})\d+(?:/24(?!\d))?", re.I)
ADRESSE_V6 = re.compile(r"([23][0-9a-f]{3}(?::|%3a)[0-9a-f]{0,4})(?:(?::|%3a)[0-9a-f]{0,4})+", re.I)


def ohne_adressen(text):
    """Kürzt jede Adresse in einem Text: 203.0.113.7 und das Netz 203.0.113.0/24 werden 203.0.113.x, 2a02:1210:4e5f::1 wird
    2a02:1210:…  Lieber eine Versionsnummer zu viel gekürzt als eine Adresse zu wenig."""
    return ADRESSE_V6.sub(r"\1:…", ADRESSE_V4.sub(r"\1x", text))


def klasse(maske):
    """Jede IP zählt genau einmal. Bei mehreren Arten gewinnt die speziellere: Login vor Web vor E-Mail."""
    for k in (0, 2, 1):
        if maske & _KLASSENMASKE[k]:
            return k
    return 3


class ZuViele(Exception):
    """Die Quelle bremst uns (HTTP 429/503)."""

    def __init__(self, warte):
        super().__init__(f"gebremst, {warte} s warten")
        self.warte = warte


async def hole(client, url, grenze, etags=None, frist=90, kopf=None):
    """GET mit Grössen- und Zeitlimit. None = seit dem letzten Abruf unverändert (304). `kopf`: zusätzliche Kopfzeilen nur
    für diesen Abruf (der Token für Cloudflare darf nie an eine andere Quelle gehen)."""
    kopf = {**(kopf or {}), **({"If-None-Match": etags[url]} if etags and url in etags else {})}
    async with asyncio.timeout(frist), client.stream("GET", url, headers=kopf) as r:
        if r.status_code == 304:
            return None
        if r.status_code in (429, 503):
            wann = r.headers.get("retry-after", "")
            raise ZuViele(min(max(int(wann) if wann.isdigit() else 0, 300), 6 * 3600))
        r.raise_for_status()
        teile, n = [], 0
        async for teil in r.aiter_bytes():
            n += len(teil)
            if n > grenze:
                raise ValueError(f"Antwort grösser als {grenze} Bytes")
            teile.append(teil)
        if etags is not None and "etag" in r.headers:
            etags[url] = r.headers["etag"]
    return b"".join(teile)


# ---------- Antworten lesen ----------

def lies_ips(roh, mindestens=0):
    """Eine IP je Zeile. HTML-Fehlerseiten und private Adressen fallen weg; kommt zu wenig an, ist es ein Fehler."""
    gut = {}
    worte = roh.decode("utf-8", "replace").split()
    for wort in worte:
        try:
            ip = ipaddress.ip_address(wort)
        except ValueError:
            continue
        if ip.is_global:
            gut[str(ip)] = None
    if len(gut) < mindestens or (worte and not gut):
        raise ValueError(f"nur {len(gut)} gültige IPs")
    return list(gut)


def lies_dataplane(roh, mindestens=100):
    """dataplane.org: «ASN | Netz | IP | zuletzt gesehen (UTC) | Kategorie» je Zeile. Ergibt {IP: Zeitpunkt}."""
    fertig = {}
    for zeile in roh.decode("utf-8", "replace").splitlines():
        teile = [t.strip() for t in zeile.split("|")]
        if zeile.startswith("#") or len(teile) != 5:
            continue
        try:
            ip = ipaddress.ip_address(teile[2])
            zeit = int(datetime.strptime(teile[3], "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc).timestamp())
        except ValueError:
            continue
        if ip.is_global:
            fertig[str(ip)] = max(fertig.get(str(ip), 0), zeit)
    if len(fertig) < mindestens:
        raise ValueError(f"nur {len(fertig)} Einträge")
    return fertig


def tacho_text(art, anfrage):
    """Kurzer Text zu einer Telekom-Meldung. Benutzernamen und Passwörter bleiben weg: Dort stehen auch echte E-Mail-Adressen."""
    anfrage = (anfrage or "").strip()
    if m := re.fullmatch(r"Attack on (\d{1,5})/(tcp|udp)", anfrage):
        return f"{art}, Port {m[1]}/{m[2]}"
    if "Password:" in anfrage or "Username:" in anfrage:
        return f"{art}, Login versucht"
    if anfrage.startswith("/") and re.fullmatch(r"[\x21-\x7e]{1,300}", anfrage):
        return f"{art}, {anfrage[:32]}{'…' if len(anfrage) > 32 else ''}"
    return art


def lies_tacho(roh):
    """Sicherheitstacho der Telekom: die neusten Angriffe auf ihre Sensoren, Herkunft und Ziel als Koordinaten.
    Unbekannte Länder stehen dort als "Unknown" mit den Koordinaten von Bonn – solche Meldungen fallen weg."""
    meldungen = json.loads(roh)["alerts"]
    if not isinstance(meldungen, list):
        raise ValueError("keine Meldungsliste")
    fertig = []
    for e in meldungen:
        try:
            von, nach = (float(e["sourceLat"]), float(e["sourceLng"])), (float(e["destLat"]), float(e["destLng"]))
            wann = datetime.fromisoformat(e["dateCreated"])
            vcc, ncc, kennung = e["country"], e["targetCountry"], str(e["id"])[:64]
        except (KeyError, TypeError, ValueError):
            continue
        if not (isinstance(vcc, str) and isinstance(ncc, str) and re.fullmatch(r"[A-Z]{2}", vcc) and re.fullmatch(r"[A-Z]{2}", ncc)):
            continue
        if not all(-90 <= b <= 90 and -180 <= l <= 180 for b, l in (von, nach)):
            continue
        klasse, art = TACHO_ARTEN.get(e.get("analyzerType"), (3, "ohne Einordnung"))
        anfrage = e.get("requestString") if isinstance(e.get("requestString"), str) else ""
        fertig.append({"id": kennung, "zeit": int((wann if wann.tzinfo else wann.replace(tzinfo=timezone.utc)).timestamp()),
                       "von": [round(von[0], 2), round(von[1], 2), vcc], "nach": [round(nach[0], 2), round(nach[1], 2), ncc],
                       "klasse": klasse, "art": art, "text": tacho_text(art, anfrage), "luecke": luecke_erkennen(anfrage)})
    return fertig


def lies_tacho_zahlen(roh):
    """Wie viele Angriffe die Sensoren der Telekom weltweit gezählt haben."""
    d = json.loads(roh)
    zahlen = {name: int(d[f"AlertsLast{feld}"]) for name, feld in (("minute", "Minute"), ("stunde", "Hour"), ("tag", "24Hours"))}
    if min(zahlen.values()) < 0:
        raise ValueError("negative Zahl")
    return zahlen


def lies_scanner(roh):
    """SANS sources/attacks: IPs, die am meisten Sensoren abgeklopft haben."""
    fertig = []
    for e in json.loads(roh):
        ip = ipaddress.ip_address(e["ip"])  # topips füllt mit Nullen auf, sources nicht – beides prüfen
        if ip.is_global:
            fertig.append({"ip": str(ip), "ziele": int(e["attacks"]), "meldungen": int(e["count"]),
                           "seit": date.fromisoformat(e["firstseen"]).isoformat()})
    if not fertig:
        raise ValueError("keine Scanner")
    return fertig


def lies_ports(roh):
    """SANS topports: Objekt mit den Schlüsseln "0", "1", … und dazwischen Metadaten."""
    posten = [e for e in json.loads(roh).values() if isinstance(e, dict) and "targetport" in e]
    if not posten:
        raise ValueError("keine Ports")
    posten.sort(key=lambda e: int(e["rank"]))
    return [[int(e["targetport"]), int(e["records"]), int(e["sources"]), int(e["targets"])] for e in posten]


def lies_verlauf(roh, heute):
    """SANS dailysummary: gemeldete Verbindungsversuche je Tag. Der laufende Tag ist unvollständig und fällt weg."""
    tage = [[e["date"], int(e["records"])] for e in json.loads(roh) if date.fromisoformat(e["date"]) < heute]
    if not tage:
        raise ValueError("kein Verlauf")
    return sorted(tage)


def lies_warnstufe(roh):
    stufe = json.loads(roh)["status"].lower()
    if stufe not in ("green", "yellow", "orange", "red"):
        raise ValueError("unbekannte Warnstufe")
    return stufe


def lies_kev(roh, heute, anzahl=20):
    """CISA-Katalog der nachweislich ausgenutzten Lücken: Eckzahlen, die neusten Einträge und zum Nachschlagen alle,
    "katalog": {CVE: [Hersteller und Produkt, seit, für Erpressung genutzt (1/0)]}. Das Nachschlagewerk bleibt auf dem Server."""
    alle = [e for e in json.loads(roh)["vulnerabilities"] if CVE.fullmatch(e["cveID"])]
    if len(alle) < 100:
        raise ValueError("KEV-Katalog unvollständig")
    alle.sort(key=lambda e: (e["dateAdded"], e["cveID"]), reverse=True)
    ab = (heute - timedelta(days=30)).isoformat()

    def name(e):
        hersteller, produkt = e["vendorProject"].strip(), e["product"].strip()
        return produkt if produkt.startswith(hersteller) else f"{hersteller} {produkt}"
    return {
        "gesamt": len(alle),
        "neu30": sum(e["dateAdded"] >= ab for e in alle),
        "liste": [{"cve": e["cveID"], "hersteller": e["vendorProject"].strip(), "produkt": e["product"].strip(),
                   "name": e["vulnerabilityName"].strip(), "seit": e["dateAdded"],
                   "ransomware": e.get("knownRansomwareCampaignUse") == "Known"} for e in alle[:anzahl]],
        "katalog": {e["cveID"]: [druckbar(name(e), 60), e["dateAdded"], int(e.get("knownRansomwareCampaignUse") == "Known")]
                    for e in alle},
    }


def lies_epss(roh):
    """FIRST EPSS: Wahrscheinlichkeit, dass eine Lücke in den nächsten 30 Tagen ausgenutzt wird, und wie viele Lücken
    darunter liegen (Perzentil). Ergibt {CVE: [EPSS, Perzentil]}, beides zwischen 0 und 1."""
    d = json.loads(roh)
    if d.get("status") != "OK" or not isinstance(d.get("data"), list):
        raise ValueError("keine EPSS-Daten")
    fertig = {}
    for e in d["data"]:
        try:
            cve, wert, perzentil = str(e["cve"]).upper(), float(e["epss"]), float(e["percentile"])
        except (KeyError, TypeError, ValueError):
            continue
        if CVE.fullmatch(cve) and 0 <= wert <= 1 and 0 <= perzentil <= 1:
            fertig[cve] = [round(wert, 4), round(perzentil, 4)]
    return fertig


def lies_sichtungen(zeilen):
    """CIRCL Vulnerability-Lookup, Meldungen «ausgenutzt» der letzten 7 Tage, je Lücke zusammengefasst. Es zählen nur
    Honeypots: Shadowserver (eine Meldung je Lücke und Tag) und OffSeq Mirage (Versuche und Absender über 7 Tage).
    Kataloge und Berichte aus Blogs oder Telegram stehen auch dort, sind aber keine eigene Beobachtung.
    Ergibt [[CVE, Tage bei Shadowserver, Versuche, Absender, Name bei OffSeq]]: zuerst die mit gezählten Versuchen (meiste
    zuerst), dann nach Tagen. Shadowserver sieht oft Dutzende Lücken an jedem Tag, die Zahl der Versuche trennt besser."""
    if not zeilen:
        raise ValueError("keine Meldungen")
    je = {}
    for z in zeilen:
        if not isinstance(z, dict) or z.get("type") != "exploited":
            continue
        cve, quelle = str(z.get("vulnerability") or "").upper(), str(z.get("source") or "")
        if not CVE.fullmatch(cve):
            continue
        e = je.setdefault(cve, [set(), 0, 0, ""])
        if "Shadowserver" in quelle and "honeypot" in quelle:
            tag = re.search(r"\((\d{4}-\d{2}-\d{2})\)", quelle)
            e[0].add(tag[1] if tag else str(z.get("creation_timestamp"))[:10])
        elif quelle.startswith("OffSeq Mirage") and not e[1]:  # die neuste Meldung kommt zuerst, sie gilt
            inhalt = str(z.get("content") or "")
            if m := re.search(r"Attempts: (\d+), distinct source IPs: (\d+)", inhalt):
                name = druckbar(html.unescape(inhalt.split("\n")[0]), 60)
                e[1:] = int(m[1]), int(m[2]), "" if re.search(r"alerts? for \d{4}-", name) else name
    fertig = [[cve, len(t), v, a, n] for cve, (t, v, a, n) in je.items() if t or v]
    fertig.sort(key=lambda x: (-x[2], -x[1], x[0]))
    return fertig[:60]


def lies_trends(roh):
    """SANS trends: Web-Pfade und SSH-Namen, die in den Fallen von SANS neu aufgetaucht sind, mit Anzahl Meldungen.
    Pfade kommen oft in Dutzenden Varianten mit Zufallsteil: zusammengefasst zu [Pfad, Meldungen, Varianten]."""
    d = json.loads(roh)
    pfade, namen = {}, Counter()
    for e in d.get("urls") or []:
        try:
            kurz, anzahl = pfad_kuerzen(e[0]), int(e[2])
        except (TypeError, ValueError, IndexError):
            continue
        if kurz:
            p = pfade.setdefault(kurz, [kurz, 0, 0])
            p[1:] = p[1] + anzahl, p[2] + 1
    for e in d.get("ssh") or []:
        try:
            name, anzahl = druckbar(e[0], 32), int(e[2])
        except (TypeError, ValueError, IndexError):
            continue
        if name:
            namen[name] += anzahl
    if not pfade and not namen:
        raise ValueError("keine Trends")
    stand = re.match(r"\d{4}-\d{2}-\d{2}", str(d.get("updated", "")))  # ohne Zeitzone: nur der Tag ist sicher
    return {"stand": stand[0] if stand else "", "pfade": sorted(pfade.values(), key=lambda p: -p[1])[:10],
            "ssh": [list(n) for n in namen.most_common(10)]}


def pfad_kuerzen(pfad, laenge=60):
    """Lesbare Kurzform eines angefragten Pfads: entschlüsselt, nur druckbar, Zufallsteile (lange Hex-Folgen) als «…»."""
    text = re.sub(r"(?=[0-9a-f]*\d)[0-9a-f]{6,}", "…", druckbar(unquote(str(pfad), errors="replace"), 4096), flags=re.I)
    return text[:laenge] + ("…" if len(text) > laenge else "")


def lies_ransomware(roh):
    """ransomware.live, Opfer eines Monats: Übernommen werden nur (Land, Zeitpunkt der Veröffentlichung).
    Namen und Beschreibungen der Opfer bleiben in der Antwort und werden mit ihr verworfen. Land "" = unbekannt."""
    liste = json.loads(roh)
    if not isinstance(liste, list):
        raise ValueError("keine Liste")
    fertig = []
    for e in liste:
        try:
            wann = datetime.fromisoformat(e["discovered"])
        except (KeyError, TypeError, ValueError):
            continue
        land = e.get("country")
        fertig.append((land if isinstance(land, str) and re.fullmatch(r"[A-Z]{2}", land) else "",
                       (wann if wann.tzinfo else wann.replace(tzinfo=timezone.utc)).timestamp()))
    return fertig


def ransomware_monate(jetzt, tage=30):
    """(Jahr, Monat) aller Monate, die die letzten `tage` Tage berühren, ältester zuerst"""
    tag = datetime.fromtimestamp(jetzt - tage * 86400, timezone.utc).date().replace(day=1)
    bis, monate = datetime.fromtimestamp(jetzt, timezone.utc).date(), []
    while tag <= bis:
        monate.append((tag.year, tag.month))
        tag = (tag + timedelta(days=32)).replace(day=1)
    return monate


def ransomware_zaehlen(paare, jetzt, tage=30):
    """Veröffentlichte Opfer je Land in den letzten `tage` Tagen, meiste zuerst."""
    laender = Counter(land for land, wann in paare if jetzt - tage * 86400 <= wann <= jetzt + 86400)
    if not laender:
        raise ValueError("keine Opfer im Zeitraum")
    ohne = laender.pop("", 0)
    return {"tage": tage, "gesamt": sum(laender.values()) + ohne, "ohne_land": ohne, "laender": dict(laender.most_common())}


def lies_radar(roh, feld, ziel=None):
    """Cloudflare Radar, Angriffe auf Webseiten: [[Land, Anteil in Prozent]] aus result.top_0. feld ist
    "targetCountryAlpha2" (Zielländer) oder "originCountryAlpha2" (Herkunft, mit `ziel` nur Angriffe auf dieses Land)."""
    d = json.loads(roh)
    if d.get("success") is not True:
        raise ValueError("Cloudflare meldet einen Fehler")
    fertig = []
    for z in d["result"]["top_0"]:
        try:
            land, wert = z.get(feld), float(z["value"])
        except (AttributeError, KeyError, TypeError, ValueError):
            continue
        if isinstance(land, str) and re.fullmatch(r"[A-Z]{2}", land) and 0 <= wert <= 100 \
                and (ziel is None or z.get("targetCountryAlpha2") == ziel):
            fertig.append([land, round(wert, 3)])
    return fertig


# ---------- Ortsdaten ----------

# Die Ortsdatenbank schreibt alles englisch und ohne Akzente. Bekannte Städte sollen heissen wie im Deutschen.
STAEDTE = {(land, paar.split("=")[0]): paar.split("=")[1] for land, paare in {
    "CH": "Zurich=Zürich, Geneva=Genf, Lucerne=Luzern, Neuchatel=Neuenburg, Fribourg=Freiburg, Bienne=Biel, Koniz=Köniz, Dubendorf=Dübendorf, "
          "Wadenswil=Wädenswil, Bulach=Bülach, Munchenstein=Münchenstein",
    "DE": "Munich=München, Dusseldorf=Düsseldorf, Nuremberg=Nürnberg, Cologne=Köln, Hanover=Hannover, Monchengladbach=Mönchengladbach, "
          "Munster=Münster, Hamelin=Hameln, Gottingen=Göttingen, Wurzburg=Würzburg, Saarbrucken=Saarbrücken, Osnabruck=Osnabrück, Lubeck=Lübeck, "
          "Brunswick=Braunschweig, Tubingen=Tübingen, Furth=Fürth, Gutersloh=Gütersloh, Luneburg=Lüneburg, Ludenscheid=Lüdenscheid, Kothen=Köthen",
    "AT": "Vienna=Wien, Kitzbuhel=Kitzbühel", "IT": "Rome=Rom, Milan=Mailand, Venice=Venedig, Naples=Neapel, Florence=Florenz, Genoa=Genua, Bolzano=Bozen",
    "FR": "Strasbourg=Strassburg, Nice=Nizza", "BE": "Brussels=Brüssel, Antwerp=Antwerpen, Ghent=Gent, Bruges=Brügge", "NL": "The Hague=Den Haag",
    "LU": "Luxembourg=Luxemburg", "DK": "Copenhagen=Kopenhagen", "SE": "Gothenburg=Göteborg, Malmo=Malmö", "PT": "Lisbon=Lissabon", "ES": "Seville=Sevilla",
    "PL": "Warsaw=Warschau, Krakow=Krakau, Wroclaw=Breslau, Gdansk=Danzig", "CZ": "Prague=Prag, Brno=Brünn", "RO": "Bucharest=Bukarest",
    "RS": "Belgrade=Belgrad", "GR": "Athens=Athen", "UA": "Kyiv=Kiew, Lviv=Lwiw, Kharkiv=Charkiw, Odesa=Odessa",
    "RU": "Moscow=Moskau, St Petersburg=Sankt Petersburg, Yekaterinburg=Jekaterinburg, Novosibirsk=Nowosibirsk, Voronezh=Woronesch, Kazan=Kasan, "
          "Chelyabinsk=Tscheljabinsk, Nizhniy Novgorod=Nischni Nowgorod, Krasnoyarsk=Krasnojarsk, Vladivostok=Wladiwostok, Khabarovsk=Chabarowsk",
    "EG": "Cairo=Kairo", "DZ": "Algiers=Algier", "LY": "Tripoli=Tripolis", "ET": "Addis Ababa=Addis Abeba", "SD": "Khartoum=Khartum",
    "IQ": "Baghdad=Bagdad", "IR": "Tehran=Teheran", "SY": "Damascus=Damaskus", "SA": "Riyadh=Riad, Jeddah=Dschidda, Mecca=Mekka",
    "KW": "Kuwait City=Kuwait-Stadt", "AM": "Yerevan=Jerewan", "GE": "Tbilisi=Tiflis", "UZ": "Tashkent=Taschkent", "KG": "Bishkek=Bischkek",
    "TJ": "Dushanbe=Duschanbe", "IN": "New Delhi=Neu-Delhi", "CN": "Beijing=Peking", "HK": "Hong Kong=Hongkong", "MO": "Macao=Macau", "TW": "Taipei=Taipeh",
    "JP": "Tokyo=Tokio", "SG": "Singapore=Singapur", "VN": "Ho Chi Minh City=Ho-Chi-Minh-Stadt", "MX": "Mexico City=Mexiko-Stadt", "CU": "Havana=Havanna",
    "GT": "Guatemala City=Guatemala-Stadt", "PA": "Panama City=Panama-Stadt", "CO": "Bogota=Bogotá, Medellin=Medellín", "PY": "Asuncion=Asunción",
    "BR": "Sao Paulo=São Paulo, Brasilia=Brasília, Belem=Belém, Goiania=Goiânia, Florianopolis=Florianópolis, Sao Jose do Rio Preto=São José do Rio Preto",
    "US": "Washington D.C.=Washington",
}.items() for paar in paare.split(", ")}


ORTSDATEN = ("dbip-city-ipv4.mmdb", "dbip-country-ipv6.mmdb", "dbip-asn.mmdb")


class Geo:
    """Ort und Netz zu einer IP aus lokalen Dateien – keine Angreifer-IP verlässt dafür den Container."""

    def __init__(self, ordner, laender_json):
        dateien = [Path(ordner, name) for name in ORTSDATEN]
        if fehlt := [p.name for p in dateien if not p.is_file()]:
            raise FileNotFoundError(f"Im Ordner {ordner} fehlen Ortsdaten: {', '.join(fehlt)}. "
                                    "So kommen sie dorthin: python werkzeug/ortsdaten_laden.py")
        self._v4, self._v6, self._netz = (maxminddb.open_database(p) for p in dateien)
        self.stand = self._v4.metadata().build_epoch
        self._mitte = {e[0]: (e[2], e[1]) for e in json.loads(Path(laender_json).read_text("utf-8")) if e}

    def ort(self, ip):
        """(Land, Ort, Breite, Länge) oder None. IPv6 (unter 2 %) nur auf das Land genau: spart 67 MB im Image."""
        if ":" in ip:
            land = (self._v6.get(ip) or {}).get("country_code")
            return (land, "", *self._mitte[land]) if land in self._mitte else None
        e = self._v4.get(ip)
        if not e or e.get("latitude") is None or not re.fullmatch(r"[A-Z]{2}", e.get("country_code") or ""):
            return None
        stadt = re.sub(r"\s*\(.*$", "", e.get("city") or "")[:60]  # "London (City of London)" -> "London"
        stadt = STAEDTE.get((e["country_code"], stadt)) or (stadt.removesuffix("-si") if e["country_code"] == "KR" else stadt)
        return e["country_code"], stadt, round(float(e["latitude"]), 2), round(float(e["longitude"]), 2)

    def netz(self, ip):
        return ((self._netz.get(ip) or {}).get("autonomous_system_organization") or "")[:60]

    def mitte(self, land):
        """(Breite, Länge) der Landesmitte oder None"""
        return self._mitte.get(land)
