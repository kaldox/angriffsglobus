"""Eigener Sensor: Lockvogel-Ports, die nur so tun, als liefe dort ein Dienst. Jede Verbindung erscheint sofort auf dem Globus.

Er führt nichts aus und gibt nichts preis: Er schickt eine Begrüssung, liest höchstens ein paar hundert Bytes und legt auf.
Passwörter speichert er nicht. Festgehalten werden die Adresse des Gegenübers, der Port und je nach Dienst das Programm
(SSH), der Benutzername (Telnet) oder der aufgerufene Pfad (Web). Eine Web-Anfrage wird ausserdem, ohne Zugangsdaten und
Cookies, mit der Mustertabelle bekannter Lücken verglichen; aufbewahrt wird nur das Ergebnis.

  SENSOR_PORTS   z. B. "2222:ssh,2323:telnet,8081:http" (leer = kein Sensor)
  SENSOR_BIND    Adresse, auf der er lauscht. Standard 127.0.0.1: nur dieser Rechner kommt hin.
"""
import asyncio
import logging
import re
import time

log = logging.getLogger("globus")

# Klasse auf dem Globus, Name, Art wie bei der Telekom
DIENSTE = {"ssh": (0, "SSH", "Fernzugriff"), "telnet": (0, "Telnet", "Fernzugriff"), "http": (2, "Web", "Webseite")}
VERSCHWIEGEN = re.compile(rb"(proxy-)?authorization:|cookie:", re.I)  # Kopfzeilen mit Zugangsdaten
GLEICHZEITIG = 64  # mehr offene Verbindungen nimmt er nicht an
JE_MINUTE = 30     # so viele Meldungen je Adresse und Minute, darüber nur noch zählen
FRIST = 15         # Sekunden, dann legt er auf


def ports_lesen(text):
    """"2222:ssh,2323:telnet" -> {2222: "ssh", 2323: "telnet"}"""
    fertig = {}
    for teil in filter(None, (t.strip() for t in (text or "").split(","))):
        port, _, dienst = teil.partition(":")
        if not port.isdigit() or not 0 < int(port) < 65536 or dienst not in DIENSTE:
            raise ValueError(f"SENSOR_PORTS: «{teil}» verstehe ich nicht (Beispiel: 2222:ssh,2323:telnet,8081:http)")
        fertig[int(port)] = dienst
    return fertig


def ohne_steuerung(roh):
    """Telnet-Verhandlung (IAC ...) entfernen, die Programme vor die erste Eingabe setzen."""
    roh = re.sub(rb"\xff\xfa.*?\xff\xf0", b"", roh, flags=re.S)
    return re.sub(rb"\xff[\xfb-\xfe].|\xff[\xf0-\xfa\xff]", b"", roh, flags=re.S)


def lesbar(roh, laenge):
    """Nur druckbare ASCII-Zeichen, gekürzt. Was ein Gegenüber schickt, ist nie vertrauenswürdig."""
    text = re.sub(r"[^\x20-\x7e]", "", roh.decode("latin-1")).strip()
    return text[:laenge] + ("…" if len(text) > laenge else "")


class Leser:
    """Liest vom Gegenüber, ohne zu viel Gelesenes wegzuwerfen: Skripte schicken Name und Passwort oft in einem Stück."""

    def __init__(self, r):
        self.r, self.rest = r, b""

    async def read(self, n):
        if self.rest:
            teil, self.rest = self.rest[:n], self.rest[n:]
            return teil
        return await self.r.read(n)

    async def zeile(self, hoechstens=256):
        """Bis zum Zeilenende, ohne Telnet-Steuerzeichen, nie mehr als `hoechstens` Bytes."""
        while len(self.rest) < hoechstens and not re.search(rb"[\r\n]", ohne_steuerung(self.rest)):
            teil = await self.r.read(hoechstens - len(self.rest))
            if not teil:
                break
            self.rest += teil
        teile = re.split(rb"\r\n?|\n", ohne_steuerung(self.rest), maxsplit=1)
        self.rest = teile[1].lstrip(b"\0") if len(teile) > 1 else b""
        return teile[0]


class Sensor:
    def __init__(self, ports, bind, melden):
        self.ports, self.bind, self.melden = ports, bind, melden  # melden(ip, port, dienst, text, roh)
        self.server, self.offen, self.zuletzt, self.verworfen = [], 0, {}, 0

    async def starten(self):
        for port, dienst in self.ports.items():
            try:
                self.server.append(await asyncio.start_server(
                    lambda r, w, p=port, d=dienst: self.gespraech(r, w, p, d), self.bind, port, limit=1024))
                log.info("Sensor lauscht auf %s:%d (%s)", self.bind, port, dienst)
            except OSError as e:
                log.warning("Sensor: Port %d geht nicht (%s)", port, e)

    def offene(self):
        """[(Port, Dienst)] der Ports, die wirklich lauschen"""
        return [(srv.sockets[0].getsockname()[1], d) for srv, d in zip(self.server, self.ports.values()) if srv.sockets]

    async def stoppen(self):
        for srv in self.server:
            srv.close()
            getattr(srv, "close_clients", lambda: None)()  # ab Python 3.13: offene Gespräche nicht abwarten

    def darf(self, ip):
        """Bremse: höchstens JE_MINUTE Meldungen je Adresse und Minute, sonst füllt ein einziger Scanner alles."""
        jetzt = time.monotonic()
        zeiten = [t for t in self.zuletzt.get(ip, ()) if jetzt - t < 60]
        if len(self.zuletzt) > 5000:
            self.zuletzt = {k: v for k, v in self.zuletzt.items() if v and jetzt - v[-1] < 60}
        self.zuletzt[ip] = zeiten
        if len(zeiten) >= JE_MINUTE:
            return False
        zeiten.append(jetzt)
        return True

    async def gespraech(self, r, w, port, dienst):
        ip = (w.get_extra_info("peername") or ("?",))[0]
        if self.offen >= GLEICHZEITIG or not self.darf(ip):
            self.verworfen += 1
            w.close()
            return
        self.offen += 1
        text, roh = "", ""
        try:
            async with asyncio.timeout(FRIST):
                text, roh = await getattr(self, dienst)(Leser(r), w)
        except (TimeoutError, OSError, ValueError, asyncio.IncompleteReadError, asyncio.LimitOverrunError):
            pass  # aufgelegt, zu lang oder zu langsam: gemeldet wird trotzdem
        finally:
            self.offen -= 1
            w.close()
        self.melden(ip, port, dienst, text, roh)

    # Jeder Dienst ergibt (Text für die Meldung, Anfrage zum Erkennen bekannter Lücken). Die Anfrage enthält nie
    # Passwörter oder Cookies und wird nach dem Erkennen verworfen.

    @staticmethod
    async def ssh(r, w):
        w.write(b"SSH-2.0-OpenSSH_9.2p1 Debian-2+deb12u3\r\n")
        await w.drain()
        z = await r.zeile()
        programm = lesbar(z[8:], 32) if z.startswith(b"SSH-2.0-") else ""
        return (f"Programm {programm}" if programm else ""), ""

    @staticmethod
    async def telnet(r, w):
        w.write(b"\r\nDebian GNU/Linux 12\r\nlogin: ")
        await w.drain()
        name = lesbar(await r.zeile(), 24)
        if not name:
            return "", ""
        w.write(b"Password: ")
        await w.drain()
        await r.zeile()  # das Passwort: gelesen, aber nirgends festgehalten
        await asyncio.sleep(1)
        w.write(b"\r\nLogin incorrect\r\n")
        await w.drain()
        return f"Login als «{name}» versucht", ""

    @staticmethod
    async def http(r, w):
        kopf = b""
        while not re.search(rb"\r?\n\r?\n", kopf) and len(kopf) < 4096:
            teil = await r.read(4096 - len(kopf))
            if not teil:
                break
            kopf += teil
        anfrage = re.match(rb"([A-Z]{3,7}) (\S{1,2000}) HTTP/1\.[01]\r?\n", kopf)
        w.write(b'HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Basic realm="Router"\r\nContent-Type: text/plain\r\n'
                b"Content-Length: 15\r\nConnection: close\r\n\r\nLogin required\n")
        await w.drain()
        if not anfrage:
            return ("keine gültige Anfrage" if kopf else ""), ""
        login = re.search(rb"\nauthorization:", kopf, re.I) is not None
        zeilen = re.split(rb"\r?\n", re.split(rb"\r?\n\r?\n", kopf, maxsplit=1)[0])  # nur der Kopf, ohne Inhalt
        roh = "\n".join(z.decode("latin-1") for z in zeilen if not VERSCHWIEGEN.match(z))
        return f"{lesbar(anfrage[1], 7)} {lesbar(anfrage[2], 32)}" + (", Login versucht" if login else ""), roh
