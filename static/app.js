// Angriffsglobus: Daten holen, Listen füllen, Meldungen auf dem Globus abspielen.
/*voll*/// Die Marken voll und /voll: Was dazwischen steht, lässt der Server in der Freunde-Version weg (app.py, zuschneiden)./*/voll*/
import { Globus, richtung, weltLaden } from './globus.js';
import { Ton } from './ton.js';

const $ = id => document.getElementById(id);
const zahl = n => new Intl.NumberFormat('de-CH').format(n);
const uhrzeit = s => new Date(s * 1000).toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' });
const datum = t => new Date(t + 'T12:00:00').toLocaleDateString('de-CH', { day: 'numeric', month: 'short' });
const summe = a => a.reduce((x, y) => x + y, 0);
const prozent = x => x <= 0 ? '0\u00a0%' : x < .005 ? '< 1\u00a0%' : x > .995 && x < 1 ? '> 99\u00a0%' : `${Math.round(x * 100)}\u00a0%`;
const anteil = (n, von) => von ? prozent(n / von) : '';
const dezimal = x => x > 0 && x < .005 ? `< ${(.01).toLocaleString('de-CH')}`      // Prozentzahlen: kleine Anteile nie als «0»
  : x.toLocaleString('de-CH', { maximumFractionDigits: x < 1 ? 2 : x < 10 ? 1 : 0 });
const epssText = x => `EPSS ${x < .01 ? '< 1' : x > .995 ? '> 99' : Math.round(x * 100)}\u00a0%`;     // nie «100 %»: es bleibt eine Schätzung

const KLASSEN = [   // Farben wie --k0 bis --k3 in style.css
  { name: 'Login, Fernzugriff', was: 'SSH, /*voll*/Telnet, /*/voll*/FTP, Telefonie, Datenbanken', farbe: '#338ced' },
  { name: 'E-Mail', was: 'Mailserver, Postfach-Login', farbe: '#e76624' },
  { name: 'Webseiten', was: 'Webserver, Spam-Bots, Web-Login', farbe: '#00a888' },
  { name: 'Portscans und andere', was: '', farbe: '#8c9aa5' },
];
// Von speziell nach allgemein: die erste zutreffende Art steht in der Meldung
const ARTEN = { ssh: 'SSH-Login', /*voll*/telnet: 'Telnet-Login (Router, Kameras)', /*/voll*/ftp: 'FTP-Login', sip: 'Telefonie (SIP)', bruteforcelogin: 'Web-Login', bots: 'Spam-Bot', apache: 'Webserver',
  imap: 'Postfach-Login', mail: 'Mailserver', strongips: 'Wiederholungstäter' };
const WIEDER = 'Wiederholungstäter: laut blocklist.de seit über zwei Monaten aktiv, mit über 5000 gemeldeten Angriffen';
const PORTS = { 0: 'ohne Portangabe', 21: 'FTP', 22: 'SSH', 23: 'Telnet: Router, Kameras', 25: 'SMTP: Mailserver', 53: 'DNS', 80: 'HTTP: Webseiten',
  81: 'Kameras, Web-Oberflächen', 110: 'POP3: Postfächer', 111: 'RPC', 123: 'NTP: Zeitserver', 135: 'Windows-RPC', 137: 'NetBIOS: Windows-Namen',
  139: 'Windows-Freigaben', 143: 'IMAP: Postfächer', 161: 'SNMP: Netzwerkgeräte', 389: 'LDAP', 443: 'HTTPS: Webseiten', 445: 'SMB: Windows-Freigaben',
  465: 'SMTP: Mailserver', 500: 'IPsec-VPN', 502: 'Modbus: Industrieanlagen', 554: 'RTSP: Kameras', 587: 'SMTP: Mailserver', 993: 'IMAP: Postfächer',
  1080: 'SOCKS-Proxy', 1194: 'OpenVPN', 1433: 'MS SQL Server', 1521: 'Oracle', 1723: 'PPTP-VPN', 1883: 'MQTT: Smart Home', 1900: 'UPnP',
  2222: 'SSH, Ausweichport', 2323: 'Telnet, Ausweichport', 2375: 'Docker ohne Schutz', 3000: 'Web-Apps, Grafana', 3128: 'Proxy', 3306: 'MySQL',
  3389: 'RDP: Windows-Fernzugriff', 4500: 'IPsec-VPN', 5000: 'NAS, Web-Oberflächen', 5060: 'SIP: Telefonie', 5432: 'PostgreSQL', 5555: 'ADB: Android-Geräte',
  5900: 'VNC: Fernzugriff', 5985: 'Windows-Fernwartung', 6379: 'Redis', 6443: 'Kubernetes', 6881: 'BitTorrent', 7547: 'TR-069: Router-Fernwartung',
  7680: 'Windows-Update-Verteilung', 8000: 'Web-Oberflächen', 8080: 'Web-Oberflächen, Proxys', 8081: 'Web-Oberflächen', 8088: 'Web-Oberflächen',
  8291: 'MikroTik-Router', 8443: 'Web-Oberflächen (HTTPS)', 8545: 'Ethereum-Knoten', 8728: 'MikroTik-Router', 8888: 'Web-Oberflächen, Jupyter',
  9000: 'Portainer, PHP', 9200: 'Elasticsearch', 9443: 'Portainer, VPN', 10000: 'Webmin', 11211: 'Memcached', 27017: 'MongoDB', 37777: 'Dahua-Kameras',
  51413: 'BitTorrent', 52869: 'Router (UPnP)' };
const KURZ = { US: 'USA', GB: 'Grossbritannien', HK: 'Hongkong', MO: 'Macau', AE: 'Arabische Emirate', CD: 'DR Kongo', PS: 'Palästina' };
const regionen = new Intl.DisplayNames(['de-CH', 'de'], { type: 'region' });
const landName = cc => { try { return KURZ[cc] || regionen.of(cc) || cc; } catch { return cc; } };
const ortName = (stadt, cc, ohne = '') => !stadt ? landName(cc) + ohne : stadt === landName(cc) ? stadt : `${stadt}, ${landName(cc)}`;

// Kontinente, eingeteilt wie bei der UNO: Russland zählt zu Europa, die Türkei, Zypern und der Kaukasus zu Asien, Mittelamerika und
// die Karibik zu Nordamerika. blick: Breite, Länge, Abstand der Kamera (1 = der ganze Globus im Bild)
const KONTINENTE = {
  eu: { name: 'Europa', blick: [52, 17, .46], laender: 'AD AL AT AX BA BE BG BY CH CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV '
    + 'MC MD ME MK MT NL NO PL PT RO RS RU SE SI SJ SK SM UA VA XK' },
  as: { name: 'Asien', blick: [32, 88, .86], laender: 'AE AF AM AZ BD BH BN BT CN CY GE HK ID IL IN IQ IR JO JP KG KH KP KR KW KZ LA LB LK MM MN MO MV MY '
    + 'NP OM PH PK PS QA SA SG SY TH TJ TL TM TR TW UZ VN YE' },
  af: { name: 'Afrika', blick: [2, 18, .74], laender: 'AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EG EH ER ET GA GH GM GN GQ GW IO KE KM LR LS LY MA MG ML '
    + 'MR MU MW MZ NA NE NG RE RW SC SD SH SL SN SO SS ST SZ TD TF TG TN TZ UG YT ZA ZM ZW' },
  na: { name: 'Nordamerika', blick: [41, -96, .76], laender: 'AG AI AW BB BL BM BQ BS BZ CA CR CU CW DM DO GD GL GP GT HN HT JM KN KY LC MF MQ MS MX NI PA '
    + 'PM PR SV SX TC TT US VC VG VI' },
  sa: { name: 'Südamerika', blick: [-20, -60, .74], laender: 'AR BO BR BV CL CO EC FK GF GS GY PE PY SR UY VE' },
  oz: { name: 'Ozeanien', blick: [-22, 146, .74], laender: 'AS AU CC CK CX FJ FM GU HM KI MH MP NC NF NR NU NZ PF PG PN PW SB TK TO TV UM VU WF WS' },
};
const kontinentVon = Object.fromEntries(Object.entries(KONTINENTE).flatMap(([k, { laender }]) => laender.split(' ').map(cc => [cc, k])));

// Symbolische Ziele: grosse Internetknoten
const KNOTEN = [[50.1, 8.7], [52.4, 4.9], [51.5, -.1], [48.9, 2.4], [40.7, -74], [39, -77.5], [37.3, -121.9], [41.9, -87.6], [1.35, 103.8],
  [35.7, 139.7], [22.3, 114.2], [-23.5, -46.6], [-33.9, 151.2], [19.1, 72.9], [-26.2, 28], [25.2, 55.3]].map(([a, b]) => richtung(a, b));

const VERZUG = 390;                  // Live läuft so viele Sekunden hinterher: Abruf alle 5 Minuten plus Reserve
const STROM_VERZUG = 2.5;            // Telekom: Der Server verteilt jeden Abruf auf die folgenden 25 Sekunden
const RAFFER = 80;                   // eine Stunde in 45 Sekunden
const JE_SEKUNDE = 80;               // Zeitraffer: höchstens so viele Bögen je Sekunde, darüber eine zufällige Auswahl
const FLUG = { live: 5.5, raffer: 3.2 };   // Sekunden je Bogen. Live gemächlicher, dazu längere Schweife: mehr gleichzeitig zu sehen
/*voll*/const LOKAL = ['dieser Rechner', 'dein Netz'];   // so nennt der Server Besuch auf dem Sensor aus dem eigenen Netz/*/voll*/
const EIGEN = 'CH';                  // dieses Land steht immer in der Rangliste
// Von hier kommen die Daten. Ohne Name und Passwort, falls jemand die Seite als https://name:passwort@… öffnet: Damit weigert sich fetch
const HIER = location.origin + location.pathname.replace(/[^/]*$/, '');

const ruhigSystem = matchMedia('(prefers-reduced-motion: reduce)');
let skala = 1;                       // wie viel grösser als 14 px die Schrift gerade ist
const breit = matchMedia('(min-width: 1100px) and (min-height: 560px)');
const merken = (k, v) => { try { v === undefined || localStorage.setItem('globus-' + k, v); return localStorage.getItem('globus-' + k); } catch { return null; } };

let globus = null, welt = null, daten = null, etag = null, versatz = 0;
let modus = merken('modus') === 'live' ? 'live' : 'raffer';
let pause = false, kopf = null, spur = [], scanner = [], letzterTick = 0, naechsterScan = 0;
let strom = [], stromLauf = '', stromNr = 0, stromInfo = null, stromKopf = null;   // Angriffe mit echtem Ziel
let aktiv = [true, true, true, true], wahl = null, artWahl = null;   // artWahl: nur diese Art mit echtem Ziel zeigen
let kontinent = null;                                                // nur dieser Kontinent. Ein gewähltes Land geht vor
let nurGlobus = false, stillZeit = 0;                                // Nur Globus: ohne Spalten, die Knöpfe verschwinden in Ruhe
const gemerkt = (k, erlaubt) => erlaubt.includes(merken(k)) ? merken(k) : erlaubt[0];
let reiter = gemerkt('rang', ['land', 'netz', 'ziele', 'arten']), portReiter = gemerkt('ports', ['ports', 'pfade', 'ssh']);
let lueckenReiter = gemerkt('luecken', ['erkannt', 'ausgenutzt', 'neu']);
let orte = [], rangVon = {}, indexVon = {}, namen = [], tippZeit = 0, tickerZeilen = 8, portZeilen = 8, kevZeilen = 5;
let auffrischen = 0, tvPunkte = [], tippVerlauf = false;
let erreichbar = true, statusText = '', offenSeit = performance.now();      // offenSeit: Seit dann ist die Seite ohne Unterbruch zu sehen
let karteAn = merken('karte') === '1', tonAn = merken('ton') === '1';
let ruhig = merken('ruhig') ? merken('ruhig') === '1' : ruhigSystem.matches;      // weniger Bewegung: der eigene Schalter, sonst wie im System
const ton = new Ton();

const jetzt = () => Date.now() / 1000 + versatz;
/** Uhrzeit, und wenn es nicht heute war, auch der Tag */
const zeitpunkt = s => (new Date(s * 1000).toDateString() === new Date(jetzt() * 1000).toDateString() ? ''
  : new Date(s * 1000).toLocaleDateString('de-CH', { day: 'numeric', month: 'short' }) + ', ') + uhrzeit(s);

/** Element bauen: el('li.name', {title: 'x'}, 'Text', kind) – Texte immer als Text, nie als HTML */
function el(was, eigenschaften = {}, ...kinder) {
  const [name, ...klassen] = was.split('.');
  const e = document.createElement(name);
  if (klassen.length) e.className = klassen.join(' ');
  for (const [k, v] of Object.entries(eigenschaften)) k in e ? e[k] = v : e.setAttribute(k, v);
  e.append(...kinder.filter(k => k !== null && k !== undefined));
  return e;
}

function symbol(name, klasse = '') {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  u.setAttribute('href', '#' + name);
  s.setAttribute('aria-hidden', 'true');
  if (klasse) s.setAttribute('class', klasse);
  s.append(u);
  return s;
}

// ---------- Daten ----------

async function laden() {
  let warte = 60;
  try {
    const a = await fetch(HIER + 'api/lage');
    if (!a.ok) throw new Error(a.status);
    const t = Date.parse(a.headers.get('date'));
    versatz = Math.abs(t - Date.now()) > 5000 ? (t - Date.now()) / 1000 : 0;   // falsch gehende Uhr am Bildschirm ausgleichen
    if (a.headers.get('etag') !== etag) {
      const neu = await a.json();
      etag = a.headers.get('etag');
      uebernehmen(neu);
    }
    if (!daten.orte || !daten.live_bis || !daten.scanner || !daten.kev) warte = 3;
    else if (performance.now() < 40000) warte = 6;      // ein eben gestarteter Server holt seine Daten noch
    erreichbar = true;
  } catch (e) {
    console.warn('Abruf fehlgeschlagen:', e);
    warte = 15;
    erreichbar = false;
  }
  status();
  setTimeout(laden, warte * 1000);
}

/** Angriffe mit echtem Ziel (Telekom, eigener Sensor) alle 2 Sekunden. Ist die Seite verdeckt, fragt sie nicht:
 *  Dann holt auch der Server die Telekom-Daten nur noch alle 5 Minuten. */
async function stromLaden() {
  if (document.hidden) { setTimeout(stromLaden, 3000); return; }
  let warte = 2;
  try {
    const a = await fetch(`${HIER}api/strom?lauf=${stromLauf}&seit=${stromNr}`);
    if (!a.ok) throw new Error(a.status);
    const d = await a.json();
    if (String(d.lauf) !== stromLauf) { strom = []; stromLauf = String(d.lauf); stromKopf = null; }   // Server neu gestartet
    for (const [nr, quelle, zeit, spiel, vlat, vlon, vcc, vort, nlat, nlon, ncc, nort, klasse, text, ip, art, luecke, flagge] of d.strom) {
      const e = { nr, quelle, zeit, spiel, vlat, vlon, vcc, vort, nlat, nlon, ncc, nort, klasse, text, ip, art, luecke, flagge };
      strom.push(e);
      if (quelle === 's' && modus === 'live' && !pause && jetzt() - spiel < 30) meldenStrom(e);   // der eigene Sensor: sofort
    }
    stromNr = d.nr;
    if (strom.length && strom[0].zeit < jetzt() - 3900) strom = strom.filter(e => e.zeit >= jetzt() - 3900);
    /*voll*/const sensorVorher = JSON.stringify(stromInfo?.sensor);/*/voll*/
    stromInfo = d;
    /*voll*/if (JSON.stringify(d.sensor) !== sensorVorher) { sensorZeigen(); if (daten) namenBauen(); }/*/voll*/
    $('welt').textContent = d.zahlen ? `${zahl(d.zahlen.minute)} Angriffe pro Minute zählen die Sensoren der Telekom und ihrer Partner` : '';
    ton.stimmung(d.zahlen ? d.zahlen.minute / Math.max(...tvPunkte.map(p => p.v), d.zahlen.minute, 1) : 0);
    heimatZeigen();
    if (daten) status();
    if (daten && performance.now() - auffrischen > 10000) {      // was aus dem Strom gezählt wird: alle 10 Sekunden neu
      auffrischen = performance.now();
      if (!wahl && (reiter === 'ziele' || reiter === 'arten')) rangZeigen();
      if (lueckenReiter === 'erkannt') lueckenZeigen();
    }
  } catch (e) {
    console.warn('Strom nicht abrufbar:', e);
    warte = 10;
  }
  setTimeout(stromLaden, warte * 1000);
}

/*voll*/
/** Erklärung zum eigenen Sensor: Befehle zum Ausprobieren, nur für die Ports, die wirklich lauschen */
function sensorZeigen() {
  const s = stromInfo?.sensor;
  $('info-sensor').hidden = $('legendesensor').hidden = !s?.ports.length;
  if (!s) return;
  const host = location.hostname.includes(':') ? `[${location.hostname}]` : location.hostname;
  const befehl = { ssh: p => `ssh -p ${p} test@${host}`, telnet: p => `curl telnet://${host}:${p}`, http: p => `curl http://${host}:${p}/admin` };
  $('sensor-befehle').replaceChildren(...s.ports.map(([p, d]) => el('li', {}, el('code', {}, befehl[d](p)))));
  $('sensor-wo').textContent = s.nur_hier
    ? 'Er lauscht nur auf dem Rechner, auf dem der Globus läuft. Damit ihn Fremde erreichen, müsste er im Router freigegeben werden; das ist bewusst nicht eingerichtet.'
    : 'Er ist auch von anderen Geräten aus erreichbar.';
}
/*/voll*/

function uebernehmen(neu) {
  const alteOrte = daten?.orte, erstes = !daten?.live_bis || !daten.ports || !daten.kev;
  daten = neu;
  // wer: Woran man dieselbe Adresse wiedererkennt. Kommen die Adressen gekürzt, schickt der Server dafür eine Nummer mit
  spur = (neu.live || []).map(([zeit, lat, lon, cc, stadt, netz, maske, klasse, ip, wer = ip]) => ({ zeit, lat, lon, cc, stadt, netz, maske, klasse, ip, wer }));
  scanner = (neu.scanner || []).map(([lat, lon, cc, stadt, netz, ziele, meldungen, seit, ip]) => ({ lat, lon, cc, stadt, netz, ziele, meldungen, seit, ip }));
  rangVon = Object.fromEntries((neu.laender || []).map((l, i) => [l[0], i]));
  const hervor = wahl || rundflug?.cc;          // die Säulen kennen ihr Land nur als Platz, und die Plätze können sich verschieben
  if (globus && hervor) globus.landWaehlen(indexVon[hervor], rangVon[hervor]);
  if (JSON.stringify(alteOrte) !== JSON.stringify(neu.orte)) {
    orte = (neu.orte || []).map(([lat, lon, land, name, ...k]) => ({ lat, lon, land, name, k, ort: richtung(lat, lon) }));
    saeulen();
  }
  $('gesamt').firstElementChild.textContent = neu.gesamt ? zahl(neu.gesamt) : '–';
  const stunde = new Set(spur.filter(e => e.zeit > neu.live_bis - 3600).map(e => e.wer)).size;
  $('stunde').textContent = stunde ? `${zahl(stunde)} in der letzten Stunde gemeldet` : 'Daten werden geladen …';
  /*voll*/$('fuss-radar').hidden = !neu.radar;/*/voll*/
  const kopfVorher = $('kopf').offsetHeight;
  tagesverlaufZeigen();
  artenZeigen();
  rangZeigen();
  portsZeigen();
  lueckenZeigen();
  quellenZeigen();
  namenBauen();
  heimatZeigen();
  if (wahl) landZeigen(wahl);
  if (erstes || $('kopf').offsetHeight !== kopfVorher) platz();    // Tagesverlauf neu da: links weniger Platz
}

const gefiltert = k => k.map((n, i) => aktiv[i] ? n : 0);
const imKontinent = cc => !kontinent || kontinentVon[cc] === kontinent;
const dabei = cc => wahl ? cc === wahl : imKontinent(cc);
/** Gehört die Meldung zum gewählten Land oder Kontinent? Es zählt die Herkunft, und wo das Ziel echt ist, auch das Ziel. */
const betrifft = e => e.quelle ? dabei(e.vcc) || dabei(e.ncc) : dabei(e.cc);

function saeulen() {
  if (!globus || !orte.length) return;
  globus.saeulenSetzen(orte.map(o => {
    const k = gefiltert(o.k);
    return { id: o.lat + ' ' + o.lon, ort: o.ort, wert: imKontinent(daten.laender[o.land][0]) ? summe(k) : 0, klasse: k.indexOf(Math.max(...k)), land: o.land };
  }));
}

// ---------- Listen ----------

function artenZeigen() {
  const laender = (daten.laender || []).filter(l => imKontinent(l[0])), zahlen = [0, 1, 2, 3].map(i => summe(laender.map(l => l[i + 1])));
  const was = [KLASSEN[0].was, KLASSEN[1].was, KLASSEN[2].was, !scanner.length ? 'ohne nähere Angabe'
    : kontinent ? `dazu ${scanner.filter(s => imKontinent(s.cc)).length || 'keiner'} der ${scanner.length} aktivsten laut SANS`
      : `dazu die ${scanner.length} aktivsten Scanner laut SANS`];
  $('arten').replaceChildren(...KLASSEN.map((k, i) => {
    const b = el('button', { type: 'button', 'aria-pressed': aktiv[i], title: aktiv[i] ? 'Ausblenden' : 'Einblenden' },
      el('i.k' + i), el('b', {}, k.name), el('span.zahl', {}, daten.laender ? zahl(zahlen[i]) : '–'), el('span.was', {}, was[i]));
    b.onclick = () => {
      aktiv[i] = !aktiv[i];
      if (!aktiv.some(Boolean)) aktiv = [true, true, true, true];
      const nr = [...$('arten').children].indexOf(b);
      artenZeigen(); rangZeigen(); saeulen(); namenBauen(); tickerFuellen(); heimatZeigen();
      if (wahl) landZeigen(wahl);
      $('arten').children[nr].focus();
    };
    return b;
  }));
  farbenZeigen();
}

/** Nur Globus: Die Spalte mit den Arten fehlt, darum stehen die Farben unten. Ausgeblendete Arten durchgestrichen. */
function farbenZeigen() {
  $('farben').replaceChildren(...KLASSEN.map((k, i) => el(aktiv[i] ? 'li' : 'li.aus', {}, el('i.k' + i), k.name,
    aktiv[i] ? null : el('span.nur-vorlesen', {}, ', ausgeblendet'))));
}

function balken(teile, groesste) {
  return el('span.balken', {}, ...teile.map(([klasse, n]) => {
    if (!n) return null;
    const s = el('span.k' + klasse);
    s.style.width = `${n / groesste * 100}%`;
    return s;
  }));
}

function rangliste() {
  return (daten?.laender || []).filter(l => imKontinent(l[0])).map(l => ({ cc: l[0], k: gefiltert(l.slice(1)) })).map(l => ({ ...l, n: summe(l.k) }))
    .filter(l => l.n).sort((a, b) => b.n - a.n);
}

const wiederMarke = text => el('span.wieder', { title: WIEDER }, symbol('i-wieder'), text);

/** Angriffe mit echtem Ziel aus dem Strom, über dieselbe Zeit wie oben rechts. Ziele: nur die Telekom, deren Ziel ist
 *  immer einer ihrer Sensoren. Arten: auch der eigene Sensor. */
function echteZiele(nurTelekom) {
  const s = spanne() || 3600, ab = jetzt() - s;
  return { s, liste: strom.filter(e => e.zeit >= ab && (!nurTelekom || e.quelle === 't') && aktiv[e.klasse]) };
}

function rangZeigen() {
  const ziel = $('rangliste'), fokus = ziel.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  ziel.className = 'balkenliste mit-anteil' + (reiter === 'arten' && artWahl ? ' gefiltert' : '');
  const hinweis = (...teile) => $('rang-hinweis').replaceChildren(...teile);
  const hoch = 20.3 * skala + 19;
  const passen = (extra = 0) => breit.matches      // breit: so viele Zeilen, wie Platz haben
    ? Math.min(Math.max(Math.floor(($('links').clientHeight - ziel.offsetTop - 28 - extra) / hoch), 3), 20) : 10;
  const laender = (alle, gesamt) => {             // Länder oder Ziele: Balken nach Angriffsart, das eigene Land immer dabei
    const eigen = alle.findIndex(l => l.cc === EIGEN), anzahl = passen(eigen > 5 ? hoch + 14 : 0);
    const zeile = (l, platz, klasse = '') => {
      const b = el('button', { type: 'button', 'data-key': l.cc }, el('span.name', {}, klasse ? el('span.platz', {}, platz + 1 + '.') : null, landName(l.cc)),
        el('span.zahl', {}, zahl(l.n)), el('span.anteil', {}, anteil(l.n, gesamt)), balken(l.k.map((n, i) => [i, n]), alle[0].n));
      b.onclick = () => waehlen(l.cc);
      return el('li' + klasse, {}, b);
    };
    return [...alle.slice(0, anzahl).map((l, i) => zeile(l, i)), ...(eigen >= anzahl ? [zeile(alle[eigen], eigen, '.eigen')] : [])];
  };
  const leer = text => [el('li.klein', {}, strom.length ? text : 'Daten werden geladen …')], wo = KONTINENTE[kontinent]?.name;
  let zeilen;
  if (reiter === 'netz') {
    const n = daten.netze || [];
    hinweis(`Angreifer der letzten 48 Stunden, nach Netz${wo ? '. Nur weltweit, je Kontinent gibt es diese Zahlen nicht' : ''}`);
    zeilen = n.map(([name, z]) => el('li', {}, el('div', {},
      el('span.name', { title: name }, name), el('span.zahl', {}, zahl(z)), el('span.anteil', {}, anteil(z, daten.gesamt)), balken([[3, z]], n[0][1]))));
  } else if (reiter === 'ziele') {
    const { s, liste } = echteZiele(true), hier = liste.filter(e => imKontinent(e.ncc)), je = {};
    for (const e of hier) (je[e.ncc] ||= [0, 0, 0, 0])[e.klasse]++;
    const alle = Object.entries(je).map(([cc, k]) => ({ cc, k, n: summe(k) })).sort((a, b) => b.n - a.n);
    hinweis(`Wo ${wo ? `in ${wo} ` : ''}die angegriffenen Sensoren der Telekom stehen, ${spanneText(s)}`);
    zeilen = alle.length ? laender(alle, hier.length) : leer(liste.length ? `Keine Angriffe auf Ziele in ${wo}` : 'Keine Angriffe in den eingeblendeten Arten');
  } else if (reiter === 'arten') {
    const { s, liste: alles } = echteZiele(false), liste = alles.filter(betrifft), je = new Map();
    for (const e of liste) { const x = je.get(e.art) || { n: 0, k: e.klasse }; x.n++; je.set(e.art, x); }
    const alle = [...je].sort((a, b) => b[1].n - a[1].n);
    hinweis(`Angriffe mit echtem Ziel${wo ? ` von und auf ${wo}` : ''}, ${spanneText(s)}. Klick zeigt nur diese Art.`);
    zeilen = alle.length ? alle.slice(0, passen()).map(([art, { n, k }]) => {
      const b = el('button', { type: 'button', 'data-key': art, 'aria-pressed': artWahl === art },
        el('span.name', {}, el('i.k' + k), art), el('span.zahl', {}, zahl(n)), el('span.anteil', {}, anteil(n, liste.length)), balken([[k, n]], alle[0][1].n));
      b.onclick = () => artSetzen(art);
      return el('li', {}, b);
    }) : leer(alles.length ? `Keine Angriffe von oder auf ${wo}` : 'Keine Angriffe in den eingeblendeten Arten');
  } else {
    const alle = rangliste(), hier = summe(alle.map(l => l.n));
    if (wo) hinweis(`${zahl(hier)} Angreifer in 48 Stunden, ${anteil(hier, summe((daten.laender || []).map(l => summe(gefiltert(l.slice(1))))))} von allen`);
    else hinweis('Angreifer der letzten 48 Stunden', ...(daten.dauernd ? [', davon ', wiederMarke(`${zahl(daten.dauernd)} Wiederholungstäter`)] : []));
    zeilen = alle.length || !daten.laender ? laender(alle, hier) : [el('li.klein', {}, `Keine Angreifer${wo ? ` aus ${wo}` : ''} in den eingeblendeten Arten`)];
  }
  ziel.replaceChildren(...zeilen);
  if (fokus) ziel.querySelector(`[data-key="${CSS.escape(fokus)}"]`)?.focus();
}

/** Nur eine Art mit echtem Ziel zeigen, oder wieder alle */
function artSetzen(art) {
  artWahl = art === artWahl ? null : art;
  globus?.boegenLeeren();
  platz();          // die Überschrift über den Meldungen kann eine Zeile länger werden
}

/** Breit: Ports und Lücken bekommen so viele Zeilen, wie unter «Schweiz» und den Meldungen Platz haben */
function rechtsEinpassen() {
  const h = innerHeight / skala, r = $('rechts');
  portZeilen = !breit.matches || h >= 1000 ? 8 : h >= 820 ? 6 : 5;
  kevZeilen = !breit.matches || h >= 1150 ? 5 : h >= 820 ? 3 : 2;
  portsZeigen(); lueckenZeigen();
  while (breit.matches && r.scrollHeight > r.clientHeight + 1) {       // zu wenig Platz: erst Ports, dann Lücken kürzen
    if (portZeilen > 3 && portZeilen >= kevZeilen + 3) portZeilen--;
    else if (kevZeilen > 1) kevZeilen--;
    else if (portZeilen > 2) portZeilen--;
    else break;                                                       // noch kleiner: die Spalte rollt
    portsZeigen(); lueckenZeigen();
  }
}

/** Ports, die SANS heute am häufigsten sieht (fehlt der Tag noch: die von gestern), oder was dort heute neu oder auffällig häufig ist */
function portsZeigen() {
  const liste = $('portliste'), t = daten.trends;
  liste.className = 'balkenliste';
  liste.style.minHeight = breit.matches ? `${portZeilen * (20.3 * skala + 19)}px` : '';    // breit: gleich hoch, welcher Reiter auch offen ist
  if (portReiter === 'ports') {
    const p = (daten.ports || []).slice(0, portZeilen), tag = daten.ports_tag;
    const alt = tag && tag !== new Date(jetzt() * 1000).toISOString().slice(0, 10);    // SANS zählt Tage in UTC
    liste.replaceChildren(...(p.length ? p.map(([port, n, quellen]) => el('li', {}, el('div', { title: `${zahl(quellen)} Absender ${alt ? `am ${datum(tag)}` : 'heute'}` },
      el('span.name', {}, el('span.port', {}, String(port)), PORTS[port] || 'kein bekannter Dienst'), el('span.zahl', {}, zahl(n)), balken([[3, n]], p[0][1]))))
      : [el('li.klein', {}, 'SANS liefert gerade keine Portliste.')]));
    const v = daten.verlauf;
    let text = p.length && alt ? `Ports vom ${datum(tag)}, für heute liefert SANS noch keine. ` : '';
    if (v?.length > 7) {
      const letzter = v.at(-1), schnitt = summe(v.map(t => t[1])) / v.length, ab = Math.round((letzter[1] / schnitt - 1) * 100);
      text += `Am ${datum(letzter[0])} zählten die Sensoren von SANS ${(letzter[1] / 1e6).toLocaleString('de-CH', { maximumFractionDigits: 1 })} Mio. Zugriffe, `
        + (Math.abs(ab) < 2 ? 'so viele wie üblich.' : `${Math.abs(ab)} % ${ab > 0 ? 'über' : 'unter'} dem Monatsschnitt.`);
    }
    $('verlauf').textContent = text;
    return;
  }
  const p = (t?.[portReiter] || []).slice(0, portZeilen);
  liste.replaceChildren(...(p.length ? p.map(([name, n, varianten]) => el('li', {}, el('div', { title: varianten > 1 ? `${name}\n${varianten} Varianten` : name },
    el('span.name', {}, name), el('span.zahl', {}, zahl(n)), balken([[3, n]], p[0][1]))))
    : [el('li.klein', {}, t ? 'SANS meldet heute nichts dazu.' : 'Noch nicht geladen.')]));
  const stand = t?.stand ? `, Stand ${datum(t.stand)}` : '';
  $('verlauf').textContent = portReiter === 'pfade' ? `Aufgerufene Pfade, laut SANS heute neu oder auffällig häufig${stand}.`
    : `Namen aus SSH-Zugriffen, etwa Benutzer oder Dateien, laut SANS heute neu oder auffällig häufig${stand}.`;
}

/** Lücken: hier erkannt (aus den Anfragen an die Sensoren), von Lockvögeln gesehen (CIRCL), neu im KEV-Katalog (CISA) */
function lueckenZeigen() {
  const liste = $('kevliste'), c = daten.cves || {};
  liste.style.minHeight = breit.matches ? `${kevZeilen * (40.6 * skala + 8)}px` : '';
  const nvd = cve => 'https://nvd.nist.gov/vuln/detail/' + encodeURIComponent(cve);
  const mehr = (cve, ...vorne) => [...vorne, c[cve]?.[3] != null ? epssText(c[cve][3]) : null].filter(Boolean).join(' · ');
  const kev = cve => c[cve]?.[1] ? 'KEV' : null;
  const zeile = (href, name, rechts, cve, zusatz, titel) => el('li', {}, el('a', { href, target: '_blank', rel: 'noopener noreferrer', title: titel },
    el('span.name', {}, name), el('span.seit', {}, rechts), el('span.cve', {}, cve), zusatz ? el('span.mehr', {}, zusatz) : null));
  let zeilen = [], fuss = '';
  if (lueckenReiter === 'erkannt') {
    const s = spanne() || 3600, ab = jetzt() - s, je = new Map();
    for (const e of strom) {
      if (e.zeit < ab || !e.luecke?.[0]) continue;
      const x = je.get(e.luecke[0]) || { n: 0, name: e.luecke[1], zuletzt: 0 };
      x.n++; x.zuletzt = Math.max(x.zuletzt, e.zeit);
      je.set(e.luecke[0], x);
    }
    zeilen = [...je].sort((a, b) => b[1].n - a[1].n || b[1].zuletzt - a[1].zuletzt).map(([cve, x]) => zeile(nvd(cve), x.name, `${zahl(x.n)}×`, cve,
      mehr(cve, kev(cve)), `${x.name}, ${cve}: ${x.n}× erkannt, zuletzt um ${uhrzeit(x.zuletzt)}`));
    if (!zeilen.length) zeilen = [el('li.klein', {}, strom.length ? `Keine bekannte Lücke erkannt, ${spanneText(s)}.` : 'Daten werden geladen …')];
    fuss = `Muster in den Anfragen an die Sensoren, ${spanneText(s)}. Es passt zur Lücke, ein Beweis ist es nicht.`;
  } else if (lueckenReiter === 'ausgenutzt') {
    zeilen = (daten.sichtungen || []).map(([cve, tage, versuche, absender, name]) => zeile('https://vulnerability.circl.lu/vuln/' + encodeURIComponent(cve),
      name || cve, versuche ? `${zahl(versuche)} Versuche` : `${tage} von 7 Tagen`, name ? cve : '', mehr(cve, kev(cve)),
      versuche ? `${zahl(versuche)} Versuche von ${zahl(absender)} Adressen (OffSeq)` : `An ${tage} der letzten 7 Tage gesehen (Shadowserver)`));
    if (!zeilen.length) zeilen = [el('li.klein', {}, 'Noch nicht geladen.')];
    fuss = 'Von Lockvogel-Servern gesehen, letzte 7 Tage, gesammelt von CIRCL: Versuche laut OffSeq, Tage laut Shadowserver.';
  } else {
    if (!daten.kev) return;
    zeilen = daten.kev.liste.map(k => zeile(nvd(k.cve), k.produkt.startsWith(k.hersteller) ? k.produkt : `${k.hersteller} ${k.produkt}`, datum(k.seit),
      k.cve, mehr(k.cve, k.ransomware ? 'für Erpressung genutzt' : null), k.name));
    fuss = `${zahl(daten.kev.neu30)} neue in 30 Tagen, ${zahl(daten.kev.gesamt)} insgesamt (CISA)`;
  }
  liste.replaceChildren(...zeilen.slice(0, kevZeilen));
  $('kevzahl').textContent = fuss;
}

const alleQuellen = () => stromInfo?.quelle ? [daten.quellen[0], stromInfo.quelle, ...daten.quellen.slice(1)] : daten.quellen;

/** Länger ohne neue Daten, als zwei Abrufe dauern: Dann stimmt etwas nicht, auch wenn kein Fehler gemeldet ist. Die Telekom
 *  fragt der Server nur, solange jemand zuschaut. Bei ihr zählt darum erst die Zeit, seit die Seite zu sehen ist. */
function veraltet(q) {
  const alt = jetzt() - q.ok, offen = (performance.now() - offenSeit) / 1000;
  return !!q.ok && (q === stromInfo?.quelle ? Math.min(alt, offen) : alt) > q.alle * 2 + 120;
}

function quellenZeigen() {
  const fertig = alleQuellen().map(q => {
    const alt = veraltet(q);
    const text = q.fehler ? `${q.fehler}${q.ok ? `, Daten von ${zeitpunkt(q.ok)}` : ''}` : q.ok ? `${alt ? 'veraltet, ' : ''}Stand ${zeitpunkt(q.ok)}` : 'lädt …';
    return { name: q.name, text, gut: !q.fehler && !alt };
  });
  $('quellen').replaceChildren(...fertig.map(q => el('li', {}, symbol(q.gut ? 'i-ok' : 'i-achtung', q.gut ? 's-gut' : 's-warnung'),
    el('span', {}, q.name), el('span.stand', {}, q.text))),
    el('li', {}, symbol('i-ok', 's-gut'), el('span', {}, 'DB-IP Lite (Orte)'), el('span.stand', {}, 'Stand ' + new Date(daten.ortsdaten * 1000).toLocaleDateString('de-CH', { month: 'long', year: 'numeric' }))));
  const [netze, adressen] = daten.bloecke || [0, 0], g = daten.gesperrt || [];
  const laender = g.slice(0, 6).map(([cc, , n]) => `${landName(cc || 'XX')} ${zahl(n)}`).join(', ') + (g.length > 6 ? ' …' : '');
  $('info-bloecke').replaceChildren(...(netze ? [el('b', {}, 'Nicht mitgezählt: '),
    `${zahl(netze)} Netze mit ${zahl(adressen)} Adressen, in denen fast jede Adresse gemeldet ist (${laender}). `
    + 'Dahinter steht meist ein einziger Betreiber, der ganze Bereiche angreifen lässt oder pauschal gesperrt wird. Als Tausende '
    + 'einzelne Angreifer würden sie die Rangliste verzerren. Welche Netze es sind, steht beim jeweiligen Land.'] : []));
}

const STUFEN = { green: ['grün, nichts Aussergewöhnliches', 'i-ok', 's-gut'], yellow: ['gelb, erhöhte Aufmerksamkeit', 'i-achtung', 's-warnung'],
  orange: ['orange, grössere Störungen', 'i-achtung', 's-ernst'], red: ['rot, weite Teile des Internets gestört', 'i-achtung', 's-kritisch'] };

/** Die Zeile ganz unten: Zuerst steht dort, was nicht stimmt. Ist alles in Ordnung, die Warnstufe von SANS */
function status() {
  let bild = 'i-achtung', farbe = 's-warnung', text = '', viele = false;
  if (!erreichbar) text = 'Der Server des Globus antwortet nicht. Neuer Versuch läuft.';
  else {
    const alle = alleQuellen(), schlecht = alle.filter(q => q.fehler || veraltet(q)), staende = schlecht.map(q => q.ok).filter(Boolean);
    viele = schlecht.length > 2;      // etwa ohne Internet: nicht alle aufzählen, das wären viele Zeilen
    if (viele) text = `${schlecht.length} von ${alle.length} Quellen liefern gerade nichts Neues${staende.length ? `, die ältesten Daten sind von ${zeitpunkt(Math.min(...staende))}` : ''}.`;
    else if (schlecht.length) text = schlecht.map(q => q.fehler ? `${q.name} ${q.fehler}${q.ok ? `, Daten von ${zeitpunkt(q.ok)}` : ''}.`
      : `${q.name} liefert seit ${zeitpunkt(q.ok)} nichts Neues.`).join(' ');
    else if (STUFEN[daten.warnstufe]) [text, bild, farbe] = STUFEN[daten.warnstufe];
    if (!schlecht.length && text) text = `Warnstufe von SANS: ${text}`;
  }
  if (text === statusText) return;      // unverändert: nicht noch einmal vorlesen lassen, und der Knopf behält den Fokus
  statusText = text;
  const mehr = viele ? el('button.text', { type: 'button' }, 'Welche?') : null;
  if (mehr) mehr.onclick = () => { $('hilfe').click(); $('quellen').scrollIntoView({ block: 'center' }); };
  $('lagestatus').replaceChildren(...(text ? [symbol(bild, farbe), el('span', {}, text, mehr ? ' ' : null, mehr)] : []));
}

// ---------- Eigenes Land im Blick ----------

/** Wie weit die Meldungen mit echtem Ziel lückenlos zurückreichen, höchstens eine Stunde. Die Telekom liefert keine
 *  Vergangenheit: Nach einem Kaltstart zählt der Globus erst ab dann, und das soll die Überschrift auch sagen. */
function spanne() {
  // Nur die Telekom zählt: Ihre Zeitstempel hinken rund 2 Minuten nach, die des eigenen Sensors nicht.
  // Ohne offene Seite fragt der Server nur alle 5 Minuten nach; solche Stichproben gelten als Lücke.
  const t = jetzt(), z = strom.filter(e => e.quelle === 't').map(e => e.zeit).sort((a, b) => a - b);
  let i = z.length - 1;
  if (i < 0) return 0;
  while (i > 0 && z[i - 1] >= t - 3600 && z[i] - z[i - 1] < 120) i--;
  return Math.min(3600, t - z[i]);
}
const spanneText = s => s >= 3540 ? 'letzte Stunde' : `letzte ${Math.max(2, Math.round(s / 60))} Minuten`;
const telekomSeit = s => { const ab = jetzt() - s; return strom.filter(e => e.quelle === 't' && e.zeit >= ab); };

/** Angriffe auf Ziele im eigenen Land und von dort aus, höchstens aus der letzten Stunde */
function heimatZeigen() {
  const s = spanne() || 3600, ab = jetzt() - s, telekom = telekomSeit(s);
  const auf = telekom.filter(e => e.ncc === EIGEN), von = telekom.filter(e => e.vcc === EIGEN);
  const gemeldet = daten?.live_bis ? new Set(spur.filter(e => e.cc === EIGEN && e.zeit > daten.live_bis - s).map(e => e.wer)).size : null;
  $('heimat-spanne').textContent = spanneText(s);
  const zeilen = [['Angriffe auf Ziele hier', strom.length ? zahl(auf.length) : '–'], ['Angriffe von hier aus', strom.length ? zahl(von.length) : '–'],
    ['Gemeldete Angreifer von hier', gemeldet === null ? '–' : zahl(gemeldet)]];
  /*voll*/
  if (stromInfo?.sensor?.ports.length) zeilen.push(['Versuche auf deinen Sensor', zahl(strom.filter(e => e.quelle === 's' && e.zeit >= ab).length)]);
  const rw = daten?.ransomware, dd = daten?.radar;      // andere Zeiträume, darum steht er in der Zeile
  if (rw) {
    const platz = Object.keys(rw.laender).indexOf(EIGEN) + 1;
    zeilen.push(['Ransomware-Opfer, 30 Tage', platz ? `${zahl(rw.laender[EIGEN])} · Platz ${platz}` : '0',
      'Firmen und Organisationen von hier, die in den letzten 30 Tagen auf den Seiten von Erpresser-Gruppen als Opfer aufgetaucht sind. Source: Ransomware.live']);
  }
  if (dd) {
    const i = dd.ziele.findIndex(z => z[0] === EIGEN);
    zeilen.push(['DDoS-Anteil weltweit, 7 Tage', i < 0 ? '–' : `${dezimal(dd.ziele[i][1])}\u00a0% · Platz ${i + 1}`,
      'Anteil an den Angriffen auf Webseiten, die Cloudflare als DDoS abgewehrt hat, nach Rechnungsland der Webseite. Quelle: Cloudflare Radar']);
  }
  /*/voll*/
  const vorher = $('heimat-zahlen').children.length;
  $('heimat-zahlen').replaceChildren(...zeilen.map(([name, n, titel]) => el('li', titel ? { title: titel } : {}, el('span', {}, name), el('span', {}, n))));
  const zaehlen = (liste, wovon) => Object.entries(liste.reduce((m, e) => { m[wovon(e)] = (m[wovon(e)] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]);
  const woher = zaehlen(auf, e => e.vcc).slice(0, 3).map(([cc, n]) => `${landName(cc)} ${zahl(n)}`).join(', ');
  $('heimat-mehr').textContent = !strom.length ? '' : auf.length
    ? `Herkunft: ${woher}. Am häufigsten: ${zaehlen(auf, e => e.text.split(',')[0])[0][0]}.` : 'Bisher kein Angriff auf Ziele hier.';
  const zurueck = wahl === EIGEN;
  const alleHier = KONTINENTE[kontinent]?.name || 'Alle Länder';
  $('heimat-zeigen').lastElementChild.textContent = zurueck ? alleHier : 'Zeigen';
  $('heimat-zeigen').setAttribute('aria-label', zurueck ? `Zurück: ${alleHier}` : `${landName(EIGEN)} auf dem Globus zeigen`);
  if (vorher && vorher !== zeilen.length) platz();      // eine Zeile mehr oder weniger: rechte Spalte neu einteilen
}

// ---------- Tagesverlauf ----------

/** Angriffe pro Minute laut Telekom über 24 Stunden: eine Linie, unten null, wo nichts gemessen wurde, bleibt sie offen.
 *  Jeder Wert steht bei seiner Uhrzeit; was älter als 24 Stunden ist, fällt links heraus. */
function tagesverlaufZeigen() {
  const t = daten.tagesverlauf, anfang = jetzt() - 86400, B = 288, H = 40;
  tvPunkte = [];
  (t?.werte || []).forEach((v, i, alle) => {
    const ab = t.bis - (alle.length - 1 - i) * t.schritt;
    if (v !== null && ab + t.schritt > anfang) tvPunkte.push({ ab, v, i });
  });
  $('tagesverlauf').hidden = !tvPunkte.length;
  if (!tvPunkte.length) return;
  const max = Math.max(...tvPunkte.map(p => p.v), 1), f = x => x.toFixed(1);
  for (const p of tvPunkte) { p.x = Math.max(0, (p.ab + t.schritt / 2 - anfang) / 86400 * B); p.y = H - 1.5 - p.v / max * (H - 4); }
  $('tv-linie').setAttribute('d', tvPunkte.map((p, j) => {
    const vorher = tvPunkte[j - 1], nachher = tvPunkte[j + 1];
    if (vorher && p.i - vorher.i === 1) return `L${f(p.x)} ${f(p.y)}`;
    return nachher && nachher.i - p.i === 1 ? `M${f(p.x)} ${f(p.y)}` : `M${f(p.x - .6)} ${f(p.y)}h1.2`;    // einzelner Wert: kurzer Strich
  }).join(''));
  const erster = tvPunkte[0], letzter = tvPunkte.at(-1), spaeter = erster.ab > anfang + 900;     // Server lief noch keine 24 Stunden
  $('tv-spitze').textContent = `Spitze ${zahl(max)}${spaeter ? `, ab ${uhrzeit(erster.ab)}` : ' pro Minute'}`;
  $('tv-bild').setAttribute('aria-label', `Angriffe pro Minute laut Telekom, letzte 24 Stunden`
    + `${spaeter ? `, gemessen ab ${uhrzeit(erster.ab)} Uhr` : ''}: höchstens ${zahl(max)}, zuletzt ${zahl(letzter.v)}.`);
}

function tagesverlaufTipp(e) {
  if (!tvPunkte.length) return;
  const r = $('tv-bild').getBoundingClientRect(), x = (e.clientX - r.left) / r.width * 288;
  const p = tvPunkte.reduce((a, b) => Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a);
  if (Math.abs(p.x - x) > 4) { tagesverlaufTippWeg(); return; }
  tippVerlauf = true;
  if (globus) globus.markeZeiger = 0;
  $('tv-zeiger').setAttribute('d', `M${p.x.toFixed(1)} 0V40`);
  $('tv-zeiger').removeAttribute('hidden');
  const tipp = $('tipp');
  tipp.replaceChildren(el('b', {}, `${uhrzeit(p.ab)} bis ${uhrzeit(p.ab + 300)} Uhr`), el('span', {}, `im Schnitt ${zahl(p.v)} Angriffe pro Minute`));
  tipp.hidden = false;
  const b = tipp.offsetWidth, h = tipp.offsetHeight;
  const tx = Math.min(e.clientX + 14, innerWidth - b - 8), ty = r.bottom + 8 + h > innerHeight ? r.top - h - 8 : r.bottom + 8;
  tipp.style.transform = `translate(${Math.round(tx)}px, ${Math.round(ty)}px)`;
}

function tagesverlaufTippWeg() {
  if (!tippVerlauf) return;
  tippVerlauf = false;
  $('tv-zeiger').setAttribute('hidden', '');
  $('tipp').hidden = true;
}

// ---------- Kontinent ----------

/** Nur noch einen Kontinent zeigen: Säulen, Bögen, Meldungen, Ranglisten und Namen. null = wieder die ganze Welt */
function kontinentSetzen(neu, fliegen = true) {
  rundflugEnde(false);
  abwaehlen(false);
  kontinent = neu;
  const name = KONTINENTE[neu]?.name;
  $('kontinent').value = neu || '';
  $('kontinentkurz').hidden = !neu;
  if (neu) $('kontinentkurz').replaceChildren(`Nur ${name}`, el('span.nur-vorlesen', {}, ', Filter aufheben'), symbol('i-zu'));
  $('land-zu').lastChild.textContent = name || 'Alle Länder';
  if (globus) {
    gruppeZeigen();
    globus.boegenLeeren();
    if (fliegen) neu ? heimfliegen() : globus.fliegeZu(globus.lat * .6 + 10, globus.lon);
  }
  if (!daten) return;
  artenZeigen();
  saeulen();
  namenBauen();
  heimatZeigen();
  platz();          // Ranglisten und Meldungen neu, und ihre Überschriften können eine Zeile länger werden
}

const gruppeZeigen = () => globus.gruppeWaehlen(welt.laender.flatMap((l, i) => kontinent && l && imKontinent(l[0]) ? [i] : []));

/** Wohin die Kamera nach Rundflug und Mitflug zurückkehrt: zum gewählten Kontinent, sonst nach Hause */
function heimfliegen(gemach) {
  const h = welt.laender[indexVon[EIGEN]], [lat, lon, weit] = KONTINENTE[kontinent]?.blick || (h ? [h[2], h[1], 1] : []);
  if (lat !== undefined) globus.fliegeZu(lat, lon, 1 + (globus.passend - 1) * weit, gemach);
}

// ---------- Einzelnes Land ----------

function waehlen(cc) {
  if (!imKontinent(cc)) kontinentSetzen(null, false);      // etwa auf dem Globus daneben geklickt
  wahl = cc;
  if (globus) {
    globus.landWaehlen(indexVon[cc], rangVon[cc]);
    const l = welt.laender[indexVon[cc]], eigene = orte.filter(o => o.land === rangVon[cc]);
    const lat = l ? l[2] : eigene[0]?.lat, lon = l ? l[1] : eigene[0]?.lon;
    if (lat !== undefined) globus.fliegeZu(lat, lon, Math.min(Math.max(1 + (l ? l[3] : 1) * .098, 1.55), globus.passend));
  }
  $('rang').hidden = true;
  $('land').hidden = false;
  $('links').scrollTop = 0;
  namenBauen();
  landZeigen(cc);
  tickerFuellen();
  heimatZeigen();
}

function abwaehlen(fliegen = true) {
  if (!wahl) return;
  wahl = null;
  $('rang').hidden = false;
  $('land').hidden = $('landkurz').hidden = true;
  if (globus) {
    globus.landWaehlen(0);
    if (fliegen) kontinent ? heimfliegen() : globus.fliegeZu(globus.lat * .6 + 10, globus.lon);
  }
  namenBauen();
  rangZeigen();
  tickerFuellen();
  heimatZeigen();
}

async function landZeigen(cc) {
  $('land-name').textContent = landName(cc);
  const alle = rangliste(), platz = alle.findIndex(l => l.cc === cc);
  $('land-zahl').textContent = platz < 0 ? (rangVon[cc] === undefined ? 'In den letzten 48 Stunden nichts gemeldet' : 'Nichts in den eingeblendeten Angriffsarten')
    : `${zahl(alle[platz].n)} Angreifer, Platz ${platz + 1} von ${alle.length}${kontinent ? ` in ${KONTINENTE[kontinent].name}` : ''}`;
  $('landkurz').replaceChildren(`${landName(cc)}, ${platz < 0 ? 'nichts gemeldet' : zahl(alle[platz].n) + ' Angreifer'}. `, el('span', {}, 'Einzelheiten'));
  $('landkurz').hidden = false;
  let d = null;
  try {
    const a = await fetch(HIER + 'api/land/' + encodeURIComponent(cc));
    if (a.ok) d = await a.json();
  } catch { /* die Kopfzeile bleibt stehen */ }
  if (wahl !== cc) return;
  // Mit echtem Ziel: aus denselben Meldungen und über dieselbe Zeit gezählt wie oben rechts
  const s = spanne() || 3600, tk = telekomSeit(s), telekom = [tk.filter(e => e.vcc === cc).length, tk.filter(e => e.ncc === cc).length];
  const n = breit.matches ? Math.min(Math.max(Math.floor((innerHeight / skala - 690) / 73), 3), 8) : 6;
  const paare = (titel, liste) => liste.length ? [el('h3', {}, titel),
    el('ul.paare', {}, ...liste.slice(0, n).map(([name, z]) => el('li', {}, el('span', { title: name }, name), el('span', {}, zahl(z)))))] : [];
  $('land-mehr').replaceChildren(...(d ? [
    ...paare('Gemeldet wegen (mehreres möglich)', Object.entries(d.arten).map(([a, z]) => [ARTEN[a] || a, z])),
    ...paare('Netze', d.netze),
    ...paare('Orte', d.orte),
    ...(d.scanner_gesamt ? [el('p.klein', {}, `${d.scanner_gesamt} der 100 grössten Scanner sitzen hier, der aktivste seit ${new Date(d.scanner[0][7]).toLocaleDateString('de-CH', { month: 'long', year: 'numeric' })}.`)] : []),
    ...(telekom.some(Boolean) ? paare(`Sensoren der Telekom, ${spanneText(s)}`, [['Angriffe von hier', telekom[0]], ['Angriffe auf Ziele hier', telekom[1]]]) : []),
    /*voll*/
    ...(d.sensor ? [el('p.klein', {}, `${zahl(d.sensor)} ${d.sensor === 1 ? 'Versuch' : 'Versuche'} auf deinen Sensor kamen von hier.`)] : []),
    ...(d.ransomware || d.ddos ? [el('h3', {}, 'Selbst Ziel'),
      ...(d.ransomware ? [el('p.klein', {}, `In den letzten 30 Tagen nannten Erpresser-Gruppen ${zahl(d.ransomware[0])} `
        + `${d.ransomware[0] === 1 ? 'Firma oder Organisation' : 'Firmen und Organisationen'} von hier als ihre Opfer, Platz ${d.ransomware[1]} `
        + `von ${d.ransomware[2]} Ländern. Source: Ransomware.live`)] : []),
      ...(d.ddos ? [el('p.klein', {}, `${dezimal(d.ddos[0])}\u00a0% der DDoS-Angriffe auf Webseiten, die Cloudflare in 7 Tagen abgewehrt hat, `
        + `trafen Webseiten von hier, Platz ${d.ddos[1]}.${d.ddos_herkunft?.length ? ` Die meisten kamen aus: ${d.ddos_herkunft.map(landName).join(', ')}.` : ''} Quelle: Cloudflare Radar`)] : [])] : []),
    /*/voll*/
    ...(d.gesperrt_gesamt[0] ? [
      el('h3', {}, `Nicht mitgezählt: ${zahl(d.gesperrt_gesamt[0])} ${d.gesperrt_gesamt[0] === 1 ? 'Netz' : 'Netze'} mit ${zahl(d.gesperrt_gesamt[1])} Adressen`),
      el('ul.paare', {}, ...d.gesperrt.map(([netz, name, z]) => el('li', {}, el('span', { title: [netz, name].filter(Boolean).join(', ') }, [netz, name].filter(Boolean).join(' ')), el('span', {}, zahl(z))))),
      el('p.klein', {}, 'Fast jede Adresse dieser Netze ist gemeldet. Sie zählen darum nicht als einzelne Angreifer.')] : []),
  ] : []));
}

// ---------- Wiedergabe ----------

function ziel(von) {
  const gut = KNOTEN.filter(k => { const w = Math.acos(Math.min(Math.max(von[0] * k[0] + von[1] * k[1] + von[2] * k[2], -1), 1)); return w > .45 && w < 2.5; });
  return gut[Math.floor(Math.random() * gut.length)];
}

/** Ziel unbekannt (gemeldete Adressen): Herkunft echt, Ziel ein grosser Internetknoten */
function melden(e) {
  if (!aktiv[e.klasse] || !betrifft(e) || artWahl) return;
  const von = richtung(e.lat, e.lon);
  globus?.feuern(von, ziel(von), e.klasse, FLUG[modus]);
  if (performance.now() - letzterTick > 650) tickern(e);
}

/** Schweiz oder eigener Sensor: Darum geht es hier, das fällt nie der Auswahl zum Opfer */
const wichtig = e => e.quelle === 's' || e.ncc === EIGEN;

/** Was der Globus beim Einschlag wissen muss: welches Land aufleuchtet und ob es ein grosser ist. Kommen mehrere wichtige
 *  Angriffe miteinander, bekommt nur der erste die grosse Druckwelle, sonst sähe man vor lauter Ringen nichts. */
let grosserAb = 0;
function einschlagArt(e, immer = false) {
  const gross = wichtig(e) && (immer || globus.uhr >= grosserAb || globus.uhr < grosserAb - 60);
  if (gross) grosserAb = globus.uhr + 1.6;
  return { land: indexVon[e.ncc] || 0, besonders: gross ? 1 : 0, daten: e };
}

/** Ziel echt (Telekom, eigener Sensor): Bogen bis zum Ziel, dort ein Einschlag */
function meldenStrom(e) {
  if (!aktiv[e.klasse] || !betrifft(e) || (artWahl && e.art !== artWahl)) return;
  const eigen = e.quelle === 's', vorOrt = e.vlat === e.nlat && e.vlon === e.nlon;   // aus dem eigenen Netz: nur ein Puls
  globus?.feuern(richtung(e.vlat, e.vlon), richtung(e.nlat, e.nlon), e.klasse, vorOrt ? .5 : FLUG[modus], 1, 1, einschlagArt(e));
  if (eigen || performance.now() - letzterTick > (wichtig(e) ? 200 : 650)) tickern(e);
}

/** Erkannte Lücke: «passt zu CVE-…, Name · KEV · EPSS 94 %», ohne CVE nur, wonach gesucht wurde */
function lueckeText([cve, name]) {
  if (!cve) return name;
  const c = daten?.cves?.[cve];
  return [`passt zu ${cve}, ${name || c?.[0] || 'unbekannt'}`, c?.[1] ? 'KEV' : null, c?.[3] != null ? epssText(c[3]) : null].filter(Boolean).join(' · ');
}

/** Eine neue Meldung für die Liste. Wer mit der Maus darauf zielt oder mit der Tastatur darin ist, bekommt eine stehende
 *  Liste, sonst liefe sie vor dem Klick weg. Was er verpasst, kommt danach. */
let tickerRuhe = 0, tickerVerpasst = false;
function tickern(e) {
  letzterTick = performance.now();
  if (letzterTick < tickerRuhe || $('ticker').querySelector(':focus-visible')) tickerVerpasst = true;
  else if (tickerVerpasst) tickerFuellen();
  else tickerZeile(e);
}

function tickerZeile(e) {
  let b;
  const kurz = ip => ip.length > 21 ? ip.slice(0, 20) + '…' : ip;
  if (e.quelle === 't') {
    const was = e.luecke ? `${e.art}: ${lueckeText(e.luecke)}` : e.text;
    b = el('button', { type: 'button', title: e.luecke ? `${e.text}\n${was}` : e.text }, el('i.k' + e.klasse),
      el('span.wo', {}, `${landName(e.vcc)} → ${landName(e.ncc)}`), el('span.ip', {}, 'Telekom'), el('span.was', {}, was));
    b.onclick = () => { waehlen(e.vcc); globus?.fliegeZu(e.vlat, e.vlon, 1.9); };
  /*voll*/
  } else if (e.quelle === 's') {
    const von = !e.vcc || LOKAL.includes(e.vort) ? e.vort : ortName(e.vort, e.vcc);
    const was = e.luecke ? `${e.text.split(', ').slice(0, 2).join(', ')}: ${lueckeText(e.luecke)}` : e.text;
    const marke = e.flagge === 2 ? wiederMarke('Wiederholungstäter')
      : e.flagge === 1 ? el('span.wieder', { title: 'Diese Adresse kennen auch blocklist.de oder dataplane.org' }, 'schon gemeldet') : null;
    b = el('button.sensor', { type: 'button', title: e.luecke ? `${e.text}\n${was}` : e.text }, el('i.k' + e.klasse),
      el('span.wo', {}, `${von} → Dein Sensor`), el('span.ip', {}, kurz(e.ip)), el('span.was', {}, marke, marke ? ' · ' : null, was));
    b.onclick = () => globus?.fliegeZu(e.nlat, e.nlon, 1.9);
  /*/voll*/
  } else {
    const bit = a => 1 << daten.arten.indexOf(a), wieder = e.maske & bit('strongips');
    const art = Object.keys(ARTEN).find(a => a !== 'strongips' && e.maske & bit(a));
    const was = [ARTEN[art] || 'Art nicht angegeben', e.netz].filter(Boolean).join(', ');
    b = el('button', { type: 'button', title: wieder ? `${was}\n${WIEDER}` : was }, el('i.k' + e.klasse), el('span.wo', {}, ortName(e.stadt, e.cc)),
      el('span.ip', {}, kurz(e.ip)), el('span.was', {}, wieder ? wiederMarke('Wiederholungstäter') : null, wieder ? ' · ' : null, was));
    b.onclick = () => { waehlen(e.cc); globus?.fliegeZu(e.lat, e.lon, 1.9); };
  }
  const liste = $('ticker');
  liste.querySelector('.klein')?.remove();
  let mit = null;
  if (e.quelle === 't' && globus && weite(e) >= NAH) {
    mit = el('button.knopf.klein-knopf.mit', { type: 'button', title: 'Mitfliegen', 'aria-label': `Mitfliegen: ${landName(e.vcc)} nach ${landName(e.ncc)}` }, symbol('i-mitflug'));
    mit.onclick = () => mitfliegen(e);
  }
  liste.prepend(el(mit ? 'li.fliegbar' : 'li', {}, b, mit));
  while (liste.children.length > tickerZeilen) liste.lastChild.remove();
}

function tickerFuellen() {
  const wo = wahl ? landName(wahl) : KONTINENTE[kontinent]?.name;
  const titel = wo ? `Gemeldet: ${wo}` : modus === 'live' ? 'Gerade gemeldet' : 'Gemeldet in der letzten Stunde (Auswahl)';
  $('meldungen-titel').textContent = artWahl ? `${titel}${wo ? ',' : ':'} nur ${artWahl}` : titel;
  $('art-weg').hidden = $('artkurz').hidden = !artWahl;
  $('art-weg').setAttribute('aria-label', `Filter «${artWahl}» aufheben, wieder alle Arten zeigen`);
  if (artWahl) $('artkurz').replaceChildren(`Nur ${artWahl}`, el('span.nur-vorlesen', {}, ', Filter aufheben'), symbol('i-zu'));
  tickerVerpasst = false;
  $('ticker').replaceChildren();
  if (!daten) return;
  const live = modus === 'live', bis = live ? jetzt() - VERZUG : kopf ?? (daten.live_bis || 0) - 3600, bisStrom = live ? jetzt() - STROM_VERZUG : bis;
  const passt = e => aktiv[e.klasse] && betrifft(e) && (!artWahl || e.art === artWahl);
  const wann = e => !live ? e.zeit : e.quelle ? e.spiel : e.zeit + VERZUG - STROM_VERZUG;     // wann die Meldung zu sehen war
  const auswahl = [...spur.filter(e => e.zeit <= bis && passt(e)).slice(-tickerZeilen),
    ...strom.filter(e => (live ? e.spiel : e.zeit) <= bisStrom && passt(e)).slice(-tickerZeilen)].sort((a, b) => wann(a) - wann(b));
  auswahl.slice(-tickerZeilen).forEach(tickerZeile);
  const zu = artWahl ? ` zu «${artWahl}»` : '';
  if ((spur.length || strom.length) && !spur.some(passt) && !strom.some(passt)) $('ticker').append(el('li.klein', {}, `In der letzten Stunde nichts${zu} gemeldet`));
  else if (!auswahl.length && (spur.length || strom.length)) $('ticker').append(el('li.klein', {}, `Bis hierher noch nichts${zu}, gleich kommt mehr`));
  letzterTick = 0;
}

function spielen(dt) {
  if (pause || (!spur.length && !strom.length)) return;
  if (modus === 'live') {
    const bis = jetzt() - VERZUG, bisStrom = jetzt() - STROM_VERZUG;
    if (kopf === null || bis < kopf || bis - kopf > 20) kopf = bis - .1;     // nach einer Unterbrechung nicht alles auf einmal
    if (stromKopf === null || bisStrom < stromKopf || bisStrom - stromKopf > 20) stromKopf = bisStrom - .1;
    for (const e of spur) if (e.zeit > kopf && e.zeit <= bis) melden(e);
    for (let i = strom.length - 1; i >= 0 && strom[i].spiel > stromKopf - 60; i--) {      // neuste zuerst, ältere sind längst gespielt
      const e = strom[i];
      if (e.quelle === 't' && e.spiel > stromKopf && e.spiel <= bisStrom) meldenStrom(e);
    }
    kopf = bis;
    stromKopf = bisStrom;
    return;
  }
  const ende = daten?.live_bis || Math.floor(jetzt());
  if (kopf === null || kopf < ende - 3600 || kopf > ende + 2 * RAFFER) kopf = ende - 3600;      // am Ende zwei Sekunden ausklingen lassen
  const bis = kopf + dt * RAFFER, faellig = [];
  for (const e of spur) if (e.zeit > kopf && e.zeit <= bis) faellig.push(e);
  for (const e of strom) if (e.zeit > kopf && e.zeit <= bis) faellig.push(e);
  const anteil = JE_SEKUNDE * dt / Math.max(faellig.length, 1);      // zu viele auf einmal: eine zufällige Auswahl
  for (const e of faellig) if (Math.random() < anteil || wichtig(e)) e.quelle ? meldenStrom(e) : melden(e);
  kopf = bis;
}

function scannen(t) {
  if (pause || !scanner.length || !aktiv[3] || artWahl || t < naechsterScan) return;
  naechsterScan = t + 500 + Math.random() * 900;
  const auswahl = scanner.filter(s => dabei(s.cc));
  let los = Math.random() * summe(auswahl.map(s => s.ziele));
  const s = auswahl.find(x => (los -= x.ziele) <= 0);
  if (!s) return;
  const von = richtung(s.lat, s.lon);
  globus.feuern(von, ziel(von), 3, 4.4, .25);
}

function zeitleiste() {
  if (!daten?.live_bis) return;
  const ende = daten.live_bis;
  if (modus === 'raffer') {
    const stelle = Math.min(kopf ?? ende - 3600, ende);
    $('t-von').textContent = uhrzeit(stelle);
    $('t-bis').textContent = uhrzeit(ende);
    if (!$('zeit').matches(':active')) $('zeit').value = stelle - ende + 3600;
    $('zeit').setAttribute('aria-valuetext', uhrzeit(stelle));
  }
  if (nurGlobus) moduskurzZeigen();
}

/** Nur Globus: Die Knöpfe verschwinden, darum steht oben links, was gerade läuft. Ein Zeitraffer soll nie als live durchgehen. */
function moduskurzZeigen() {
  const t = $('t-von').textContent;
  const text = (modus === 'live' ? 'Live, 2 bis 7 Minuten verzögert' : 'Zeitraffer der letzten Stunde' + (t ? `: ${t}` : '')) + (pause ? ', angehalten' : '');
  if ($('moduskurz').textContent !== text) $('moduskurz').textContent = text;
}

function modusSetzen(neu) {
  modus = neu;
  merken('modus', neu);
  kopf = stromKopf = null;
  globus?.boegenLeeren();
  if (globus) globus.lebhaft = neu === 'live';
  $('m-live').setAttribute('aria-pressed', neu === 'live');
  $('m-raffer').setAttribute('aria-pressed', neu === 'raffer');
  $('strecke').hidden = neu === 'live';
  $('verzug').hidden = neu !== 'live';
  $('verzug').textContent = 'Verzug: Telekom rund 2, blocklist.de rund 7 Minuten';
  tickerFuellen();
}

function pausieren(an = !pause) {
  pause = an;
  if (globus) globus.laeuft = !an;
  $('pause').setAttribute('aria-pressed', an);
  $('pause').setAttribute('aria-label', an ? 'Weiter' : 'Anhalten');
  $('pause').title = (an ? 'Weiter' : 'Anhalten') + ' (Leertaste)';
  $('pause').replaceChildren(symbol(an ? 'i-weiter' : 'i-pause'));
}

function drehenSetzen(an) {
  if (globus) { globus.drehen = an; globus.ruheAb = 0; }
  $('drehen').setAttribute('aria-pressed', an);
  $('drehen').replaceChildren(symbol(an ? 'i-drehen' : 'i-drehaus'));
  merken('drehen', an ? '1' : '0');
}

function saeulenSetzen(an) {
  if (globus) globus.saeulenAn = an;
  $('saeulen').setAttribute('aria-pressed', an);
  $('saeulen').replaceChildren(symbol(an ? 'i-saeulen' : 'i-saeulenaus'));
  merken('saeulen', an ? '1' : '0');
}

/** Flache Karte: Der Globus rollt sich auf. sofort: beim Laden, ohne Film */
function karteSetzen(an, sofort) {
  karteAn = an;
  merken('karte', an ? '1' : '0');
  if (wahl && !sofort) abwaehlen();
  mitflugEnde();
  rundflugEnde(false);
  globus?.karte(an, sofort);
  $('karte').setAttribute('aria-pressed', an);
  $('karte').setAttribute('aria-label', an ? 'Wieder als Globus zeigen' : 'Flache Karte');
  $('karte').title = (an ? 'Wieder als Globus zeigen' : 'Flache Karte') + ' (W)';
  $('karte').replaceChildren(symbol(an ? 'i-kugel' : 'i-karte'));
  $('drehen').disabled = an || ruhig;          // die Karte dreht sich nicht
}

/** Weniger Bewegung: Die Kamera springt statt zu fliegen, nichts dreht sich, nichts blitzt auf, kein Mitfliegen */
function ruhigSetzen(an) {
  ruhig = an;
  document.body.classList.toggle('ruhig', an);
  $('ruhig').setAttribute('aria-pressed', an);
  $('ruhig').replaceChildren(symbol(an ? 'i-ruhig' : 'i-bewegt'));
  const wegen = 'geht nicht mit «weniger Bewegung» (B)';
  $('mitfliegen').disabled = an;
  $('mitfliegen').title = an ? `Mitfliegen ${wegen}` : 'Mit einem Angriff mitfliegen (M)';
  $('drehen').disabled = an || karteAn;
  $('drehen').title = an ? `Drehen ${wegen}` : 'Drehung ein/aus (D)';
  if (!globus) return;
  globus.ruhig = an;
  if (an) { mitflugEnde(); rundflugEnde(true); }
}

function tonSetzen(an) {
  tonAn = an;
  merken('ton', an ? '1' : '0');
  if (an) ton.an(); else ton.aus();
  $('ton').setAttribute('aria-pressed', an);
  $('ton').replaceChildren(symbol(an ? 'i-ton' : 'i-tonaus'));
}

/** Nur den Globus zeigen. Das steht in der Adresse statt im Speicher des Browsers: So übersteht es ein Neuladen,
 *  gilt aber nur in diesem Fenster. Ein zweites Fenster mit allen Spalten bleibt, wie es ist. */
function nurGlobusSetzen(an) {
  nurGlobus = an;
  document.body.classList.toggle('nur-globus', an);
  $('nurglobus').setAttribute('aria-pressed', an);
  if (new URLSearchParams(location.search).has('nur-globus') !== an)
    history.replaceState(history.state, '', (an ? '?nur-globus' : location.pathname) + location.hash);
  if (an) rundflugAb = performance.now() + RUNDFLUG.ruhe; else rundflugEnde(false);
  moduskurzZeigen();
  geweckt();
  platz();
}

/** Nur Globus: Ruht die Maus drei Sekunden, verschwinden die Knöpfe. Jede Bewegung und jede Taste holt sie zurück. */
function geweckt() {
  document.body.classList.remove('still');
  clearTimeout(stillZeit);
  if (nurGlobus) stillZeit = setTimeout(() => document.body.classList.add('still'), 3000);
}

/** Jemand ist da: Knöpfe zurück, der Rundflug wartet. Eine gemeldete Bewegung ohne Ortswechsel zählt nicht. */
function bedient(e) {
  if (e.type === 'pointermove') {
    const ort = `${e.screenX} ${e.screenY}`;
    if (ort === zeigerOrt) return;
    zeigerOrt = ort;
  }
  geweckt();
  if (tonAn && !ton.laeuft && e.type !== 'pointermove' && e.type !== 'wheel') ton.an();      // war vor dem Neuladen an: Jetzt darf er wieder
  rundflugAb = Math.max(rundflugAb, performance.now() + RUNDFLUG.ruhe);
  if (e.key === 'Escape') return;                     // Esc beendet einen Halt selbst, mit Rückflug
  rundflugEnde(false);
  if (mitflug?.selbst) mitflugEnde();                 // von allein gestartet: Wer sich rührt, übernimmt
}

// ---------- Rundflug ----------

/** Nur Globus, für einen Bildschirm ohne Zuschauer: Alle drei Minuten fliegt die Kamera zu einem Land, aus dem gerade
 *  viele Angriffe mit echtem Ziel kommen, und nach 20 Sekunden zurück nach Hause. Zur Abwechslung reihum unter den drei
 *  aktivsten. Gezählt wird wie bei den Bögen: nur eingeblendete Arten. Wer sich rührt, hat danach eine Minute Ruhe.
 *  Ohne Drehung, angehalten, mit gewähltem Land oder mit «weniger Bewegung» im System fliegt sie nicht. */
const RUNDFLUG = { ruhe: 60e3, takt: 180e3, halt: 20e3 };      // Millisekunden
let rundflug = null, rundflugAb = 0, rundflugZuletzt = [], zeigerOrt = '', rundflugNr = 0;

function rundflugPruefen(t) {
  if (rundflug) { if (t >= rundflug.bis) rundflugEnde(true); return; }
  if (t < rundflugAb) return;
  rundflugAb = t + 15e3;          // gerade nichts zu zeigen oder nicht erlaubt: bald wieder schauen
  if (!nurGlobus || !globus.drehen || globus.ruhig || !globus.laeuft || globus.zeiger.size || wahl || document.hidden || $('info').open || mitflug) return;
  const s = spanne(), ab = jetzt() - s, je = {};
  if (s < 120) return;            // noch zu wenig gesehen, um ein Land vorn zu nennen
  if (++rundflugNr % 2 === 0 && mitfliegen(null, true)) { rundflugAb = t + RUNDFLUG.takt; return; }
  for (const e of strom) if (e.zeit >= ab && indexVon[e.vcc] && imKontinent(e.vcc) && aktiv[e.klasse] && (!artWahl || e.art === artWahl)) je[e.vcc] = (je[e.vcc] || 0) + 1;
  const liste = Object.entries(je).sort((a, b) => b[1] - a[1]);
  const vorn = liste.filter(([cc, n]) => cc !== EIGEN && n >= 3).slice(0, 3);
  const [cc, n] = vorn.find(([cc]) => !rundflugZuletzt.includes(cc)) || vorn[0] || [];
  if (!cc) return;
  const l = welt.laender[indexVon[cc]], nah = Math.min(Math.max(1 + l[3] * .098, 1.55), globus.passend);
  globus.landWaehlen(indexVon[cc], rangVon[cc]);
  globus.fliegeZu(l[2], l[1], (nah + globus.passend) / 2, 2.2);     // weniger nah als beim Wählen: Die Bögen bleiben im Bild
  globus.ruheAb = Infinity;       // während des Halts nicht weiterdrehen, auch über Ländern ohne Säulen
  rundflug = { cc, bis: t + RUNDFLUG.halt };
  rundflugAb = t + RUNDFLUG.takt;
  rundflugZuletzt = [cc, ...rundflugZuletzt].slice(0, 2);
  $('rundflug').replaceChildren(el('b', {}, `Rundflug: ${landName(cc)}`),
    el('span', {}, `Platz ${liste.findIndex(x => x[0] === cc) + 1} der Herkunftsländer, ${zahl(n)} Angriffe, ${spanneText(s)}`));
  $('rundflug').hidden = false;
}

/** Halt beenden. heim: zurück zum Anfang. Sonst bleibt die Kamera, wo sie ist, weil gerade jemand übernimmt. */
function rundflugEnde(heim) {
  if (!rundflug) return;
  rundflug = null;
  $('rundflug').hidden = true;
  globus.landWaehlen(0);
  if (heim) heimfliegen(2.2);
  else globus.ruheAb = globus.uhrEcht + 8;
}

// ---------- Mitfliegen ----------

/** Hinter einem echten Angriff der letzten Stunde herfliegen, vom Start bis zum Einschlag. Es ist eine Wiederholung in
 *  Zeitlupe, darum steht die Uhrzeit dabei. */
const NAH = .1, FERN = 2.9;           // Flugweite im Bogenmass: unter 640 km sieht man nichts, fast rund um die Erde ist die Richtung beliebig
let mitflug = null, mitflugZuletzt = [], mitflugNr = 0;
const weite = e => {
  const a = richtung(e.vlat, e.vlon), b = richtung(e.nlat, e.nlon);
  return Math.acos(Math.min(Math.max(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1), 1));
};

/** Ein guter Kandidat: jedes zweite Mal in die Schweiz, sonst reihum andere Strecken. Gezählt wird je Strecke, nicht je
 *  Angriff, sonst käme fast immer dieselbe. */
function mitflugWaehlen() {
  const ab = jetzt() - 3600, je = new Map();
  for (const e of strom) {
    if (e.quelle !== 't' || e.zeit < ab || !aktiv[e.klasse] || (artWahl && e.art !== artWahl) || !betrifft(e)) continue;
    const w = weite(e);
    if (w >= NAH && w <= FERN) je.set(`${e.vcc} ${e.ncc}`, e);         // die neuste Meldung je Strecke
  }
  const alle = [...je], neu = alle.filter(([s]) => !mitflugZuletzt.includes(s)), hierher = neu.filter(([, e]) => e.ncc === EIGEN);
  const liste = mitflugNr % 2 === 0 && hierher.length ? hierher : neu.length ? neu : alle;
  return liste.sort(() => Math.random() - .5).map(([, e]) => e);
}

/** e: ein bestimmter Angriff, sonst sucht der Globus einen aus. selbst: vom Rundflug gestartet */
function mitfliegen(e, selbst = false) {
  if (!globus || globus.ruhig) return false;
  if (mitflug) { mitflugEnde(); return false; }
  rundflugEnde(false);
  const los = e => globus.mitfliegen(richtung(e.vlat, e.vlon), richtung(e.nlat, e.nlon), e.klasse, einschlagArt(e, true), mitflugFertig);
  const e1 = (e ? [e] : mitflugWaehlen()).find(los);     // über den Rand der flachen Karte geht es nicht: nächster
  if (!e1) {
    if (!selbst) mitflugHinweis(e ? 'Diese Strecke führt über den Kartenrand. Auf dem Globus geht es.' : 'Noch kein passender Angriff da. Die Telekom liefert laufend neue, probier es gleich nochmal.');
    return false;
  }
  if (pause) pausieren(false);
  mitflug = { e: e1, selbst };
  mitflugNr++;
  mitflugZuletzt = [`${e1.vcc} ${e1.ncc}`, ...mitflugZuletzt].slice(0, 6);
  $('mf-weg').replaceChildren(el('i.k' + e1.klasse), `${landName(e1.vcc)} → ${landName(e1.ncc)}`);
  $('mf-was').textContent = `${e1.luecke ? `${e1.art}: ${lueckeText(e1.luecke)}` : e1.text}. Gemessen um ${uhrzeit(e1.zeit)} von der Telekom`;
  $('mf-rest').textContent = '';
  $('mitflug').hidden = false;
  document.body.classList.add('fliegt');
  namenBauen();
  return true;
}

function mitflugHinweis(text) {
  $('mf-weg').textContent = text;
  $('mf-was').textContent = $('mf-rest').textContent = '';
  $('mitflug').hidden = false;
  setTimeout(() => { if (!mitflug) $('mitflug').hidden = true; }, 4500);
}

const mitflugEnde = () => { if (mitflug) globus?.rittEnde(); };

function mitflugFertig() {
  mitflug = null;
  $('mitflug').hidden = true;
  document.body.classList.remove('fliegt');
  namenBauen();
  ton.fahrtwind(0);
  if (nurGlobus && !karteAn || kontinent && !wahl) heimfliegen(2.2);
}

function mitflugZeigen() {
  if (!mitflug || !globus.ritt) return;
  const r = globus.ritt, km = Math.round(globus.rest / 50) * 50;
  const text = r.start === null ? `${zahl(km)} km bis zum Ziel` : km > 0 ? `noch ${zahl(km)} km` : 'Einschlag';
  if ($('mf-rest').textContent !== text) $('mf-rest').textContent = text;
  ton.fahrtwind(r.start !== null && km > 0 ? 1 : 0);
}

// ---------- Einschläge ----------

const SCHILD_AB = 46;          // so weit neben und über dem Einschlag hängt das Schild. Dieselbe Zahl steht in style.css
let schilder = [], schildAb = 0;

/** Ein Angriff mit echtem Ziel ist angekommen: Ton, und bei den wichtigen ein Schild */
function eingeschlagen({ klasse, nach, besonders, daten: e }) {
  if (!e) return;
  if (tonAn) {
    const p = globus.projiziere(nach);
    ton.einschlag({ klasse, laenge: e.nlon, seite: p.x / globus.b * 2 - 1, nah: p.vorn ? 1 : .15, besonders });
  }
  // Schilder nur für die Schweiz, den eigenen Sensor und erkannte Lücken, und im Zeitraffer nicht öfter, als man lesen kann
  if (!(besonders || e.luecke?.[0]) || mitflug) return;
  const t = performance.now(), ort = `${e.nlat} ${e.nlon}`, alt = schilder.find(s => s.ort === ort);
  if (e.quelle !== 's' && t < schildAb) return;
  schildAb = t + 1500;
  if (alt) schildWeg(alt); else if (schilder.length >= 4) schildWeg(schilder[0]);
  const wer = /*voll*/!e.vcc || LOKAL.includes(e.vort) ? e.vort : /*/voll*/landName(e.vcc);
  const s = { ort, n: nach, bis: t + 4200, e: el('div.schild', {}, el('b', {}, el('i.k' + klasse), `${wer} → ${/*voll*/e.quelle === 's' ? 'Dein Sensor' : /*/voll*/landName(e.ncc)}`),
    el('span', {}, e.luecke ? lueckeText(e.luecke).split(' · ')[0] : e.art)) };
  $('schilder').append(s.e);
  s.b = s.e.offsetWidth; s.h = s.e.offsetHeight;
  schilder.push(s);
}

function schildWeg(s) {
  schilder = schilder.filter(x => x !== s);
  s.e.remove();
}

function schilderSetzen() {
  const t = performance.now(), offen = [];
  for (const s of [...schilder].reverse()) {      // das neuste zuerst: Ein älteres am selben Platz verschwindet
    if (t > s.bis) { schildWeg(s); continue; }
    const p = globus.projiziere(s.n, 1.004), rechts = p.x + SCHILD_AB + 10 + s.b < globus.b - (globus.frei?.rechts || 0);
    const oben = !rechts && p.x - SCHILD_AB - s.b < 4;      // auf dem Handy ist auf keiner Seite Platz: gerade darüber
    s.x = rechts ? p.x + SCHILD_AB : oben ? Math.max(Math.min(p.x - s.b / 2, globus.b - s.b - 4), 4) : p.x - SCHILD_AB - s.b;
    s.y = p.y - SCHILD_AB - s.h;
    s.an = p.vorn && !offen.some(q => s.x < q.x + q.b + 6 && s.x + s.b + 6 > q.x && s.y < q.y + q.h + 6 && s.y + s.h + 6 > q.y);
    if (s.an) offen.push(s);
    s.e.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px)`;
    s.e.classList.toggle('links', !rechts && !oben);
    s.e.classList.toggle('oben', oben);
    if (oben) s.e.style.setProperty('--stiel', `${(p.x - s.x).toFixed(1)}px`);
    s.e.style.opacity = s.an ? Math.min((s.bis - t) / 600, 1) : 0;
  }
}

// ---------- Zähler ----------

let gezaehlt = 0, gezaehltAb = 0;

/** Angriffe auf die Sensoren der Telekom, seit die Seite offen ist: aus den gemessenen Minutenzahlen hochgerechnet */
function zaehlen() {
  const t = Date.now(), minute = stromInfo?.zahlen?.minute;
  if (minute && gezaehltAb) gezaehlt += minute / 60000 * (t - gezaehltAb);
  gezaehltAb = t;
  const vorher = $('zaehler').hidden, weg = !minute && !gezaehlt;
  for (const id of ['zaehler', 'mitzaehler']) {
    $(id).hidden = weg;
    $(id).firstElementChild.textContent = zahl(Math.floor(gezaehlt));
  }
  if (vorher !== weg) platz();        // links eine Zeile mehr
}

// ---------- Namen und Tipps auf dem Globus ----------

function namenBauen() {
  if (!welt) return;
  if (mitflug) {     // unterwegs zählen nur Start und Ziel, dahinter die grössten Länder
    const e = mitflug.e, zwei = [{ text: ortName(e.nort, e.ncc), o: richtung(e.nlat, e.nlon) }, { text: ortName(e.vort, e.vcc), o: richtung(e.vlat, e.vlon) }];
    namen = [...zwei, ...laenderNamen().filter(l => l.cc !== e.vcc && l.cc !== e.ncc)];
  } else if (wahl) {        // im gewählten Land die grössten Orte, sonst die grössten Länder
    const hier = orte.filter(o => o.land === rangVon[wahl] && o.name).map(o => ({ o: o.ort, text: o.name, n: summe(gefiltert(o.k)) }));
    namen = hier.filter(o => o.n).sort((a, b) => b.n - a.n).slice(0, 12);
    if (!namen.length && indexVon[wahl]) namen = [{ text: landName(wahl), o: richtung(welt.laender[indexVon[wahl]][2], welt.laender[indexVon[wahl]][1]) }];
  } else namen = laenderNamen();
  /*voll*/
  const s = stromInfo?.sensor?.ort;
  if (s) namen.unshift({ text: 'Dein Sensor', o: richtung(s[0], s[1]), sensor: true });      // zuerst: hat Vorrang vor Ländernamen
  /*/voll*/
  namen.forEach(n => { n.e = el(n.sensor ? 'span.sensor' : 'span', {}, n.text); });
  $('namen').replaceChildren(...namen.map(n => n.e));
  namen.forEach(n => { n.b = n.e.offsetWidth; });
}

const laenderNamen = () => rangliste().slice(0, 9).filter(l => indexVon[l.cc])
  .map(l => ({ cc: l.cc, text: landName(l.cc), o: richtung(welt.laender[indexVon[l.cc]][2], welt.laender[indexVon[l.cc]][1]) }));

function namenSetzen() {
  const belegt = [], [links, rechts] = globus.frei ? [globus.frei.links + 10, globus.b - globus.frei.rechts - 10] : [4, globus.b - 4], hoch = 18 * skala;
  if (nurGlobus || !breit.matches) {          // Text in der Ecke nicht zudecken. Mit Spalten ist die Ecke aus.
    const ecke = $('ecke').getBoundingClientRect(), bild = $('globus').getBoundingClientRect();
    if (ecke.width && ecke.height) belegt.push({ x: ecke.left - bild.left, y: ecke.top - bild.top, b: ecke.width, h: ecke.height });
  }
  for (const s of schilder) if (s.an) belegt.push(s);
  const t = performance.now(), dicht = globus.ritt?.nah >= 1, unterwegs = globus.ritt && !dicht;
  for (const n of namen) {
    const p = globus.projiziere(n.o, 1.004), x = p.x - n.b / 2, y = p.y + 4;
    let gut = !unterwegs && p.vorn && p.sicht > (dicht ? .06 : .3) && x > links && x + n.b < rechts;
    if (gut && belegt.some(q => x < q.x + q.b + 8 && x + n.b + 8 > q.x && y < q.y + (q.h || hoch) && y + hoch > q.y)) gut = false;
    if (gut) belegt.push({ x, y, b: n.b });
    if (n.an !== gut) { n.an = gut; n.seit = t; n.e.style.opacity = gut ? 1 : 0; }
    if (gut || t - n.seit < 300) n.e.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;      // auch während er verblasst
  }
}

/** Mond oder Planet: Wie weit weg ist er gerade, und wie viel davon ist beleuchtet? */
function himmelText({ name, km, licht }) {
  const weit = name === 'Mond' ? `${zahl(Math.round(km / 1000) * 1000)} km` : `${zahl(Math.round(km / 1e6))} Millionen km`, voll = Math.round(50 + 50 * licht[2]);
  return `Gerade ${weit} entfernt${voll < 98 || name === 'Mond' ? `, zu ${voll} % beleuchtet` : ''}`;
}

function tippZeigen(maus) {
  if (mitflug) maus = null;
  const t = performance.now();
  if (t - tippZeit < 50 || tippVerlauf) return;      // der Tipp gehört gerade dem Tagesverlauf
  tippZeit = t;
  const tipp = $('tipp');
  let name = null, k = null, unten = null, himmlisch = false;
  if (maus) {
    const i = globus.saeuleBei(maus.x, maus.y), p = globus.treffer(maus.x, maus.y);
    const cc = p?.land ? welt.laender[p.land][0] : null;
    if (i >= 0) {
      const o = orte[i];
      name = ortName(o.name, daten.laender[o.land][0], ', Ort unbekannt');
      k = gefiltert(o.k);
      globus.markeZeiger = 0;
    } else if (cc && cc !== 'AQ') {
      name = landName(cc);
      k = rangVon[cc] === undefined ? null : gefiltert(daten.laender[rangVon[cc]].slice(1));
      unten = k && summe(k) ? 'Anklicken für Einzelheiten' : 'Nichts gemeldet';
      globus.markeZeiger = p.land;
    } else {
      globus.markeZeiger = 0;
      const h = p ? null : globus.himmelBei(maus.x, maus.y);
      if (h) { name = h.name; unten = h.text || himmelText(h); himmlisch = true; }
    }
  } else globus.markeZeiger = 0;
  $('globus').classList.toggle('trifft', !!name && !himmlisch);
  tipp.hidden = !name;
  if (!name) return;
  tipp.replaceChildren(el('b', {}, name), k && summe(k) ? el('ul', {}, ...k.map((n, i) => n ? el('li', {}, el('i.k' + i), el('span', {}, KLASSEN[i].name), el('span', {}, zahl(n))) : null).filter(Boolean)) : '',
    unten ? el('span.klein', {}, unten) : '');
  const r = $('globus').getBoundingClientRect(), b = tipp.offsetWidth, h = tipp.offsetHeight;
  const x = Math.min(r.left + maus.x + 16, innerWidth - b - 8), y = r.top + maus.y + 18 + h > innerHeight ? r.top + maus.y - h - 12 : r.top + maus.y + 18;
  tipp.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}

// ---------- Bedienung ----------

function knoepfe() {
  $('m-live').onclick = () => modusSetzen('live');
  $('m-raffer').onclick = () => modusSetzen('raffer');
  $('pause').onclick = () => pausieren();
  $('drehen').onclick = () => drehenSetzen(!globus?.drehen);
  $('saeulen').onclick = () => saeulenSetzen($('saeulen').getAttribute('aria-pressed') !== 'true');
  $('nurglobus').onclick = () => nurGlobusSetzen(!nurGlobus);
  $('karte').onclick = () => karteSetzen(!karteAn);
  $('mitfliegen').onclick = () => mitfliegen();
  $('ton').onclick = () => tonSetzen(!tonAn);
  // Gemerkt wird nur, was vom System abweicht. Sonst folgt der Globus ihm weiter
  $('ruhig').onclick = () => { ruhigSetzen(!ruhig); merken('ruhig', ruhig === ruhigSystem.matches ? '' : ruhig ? '1' : '0'); };
  ruhigSystem.onchange = () => { if (!merken('ruhig')) ruhigSetzen(ruhigSystem.matches); };
  for (const art of ['pointermove', 'pointerdown', 'keydown', 'wheel']) addEventListener(art, bedient, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    offenSeit = performance.now();
    rundflugAb = Math.max(rundflugAb, offenSeit + RUNDFLUG.ruhe);
  });
  $('heimat-zeigen').onclick = () => wahl === EIGEN ? abwaehlen() : waehlen(EIGEN);
  $('voll').onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.();
  $('hilfe').onclick = () => { if (daten) quellenZeigen(); $('info').showModal(); };
  $('info-zu').onclick = () => $('info').close();
  $('info').onclick = e => { if (e.target === $('info')) $('info').close(); };
  $('landkurz').onclick = e => {
    if (nurGlobus) {                // Nur Globus: Die Einzelheiten stehen in der Spalte, darum kommen die Spalten zurück
      nurGlobusSetzen(false);
      if (breit.matches) { if (!e.detail) $('land-zu').focus(); return; }      // detail 0: per Tastatur ausgelöst
    }
    $('land').scrollIntoView({ behavior: ruhig ? 'auto' : 'smooth' });
  };
  $('artkurz').onclick = e => { artSetzen(null); if (!e.detail) (wahl ? $('landkurz') : $('globus')).focus(); };
  $('land-zu').onclick = () => { abwaehlen(); $('r-' + reiter).focus(); };
  const erdteile = $('kontinent');
  erdteile.append(el('option', { value: '' }, 'Weltweit'), ...Object.entries(KONTINENTE).map(([k, { name }]) => el('option', { value: k }, name)));
  let mitMaus = false;
  erdteile.onpointerdown = () => { mitMaus = true; };
  erdteile.onkeydown = () => { mitMaus = false; };
  erdteile.onchange = () => {
    kontinentSetzen(erdteile.value || null);
    if (mitMaus) erdteile.blur();      // sonst landen die Tasten des Globus (W, L, S …) weiter in der Auswahl
  };
  $('kontinentkurz').onclick = e => { kontinentSetzen(null); if (!e.detail) $('globus').focus(); };
  const reiterGruppe = (knoepfe, setzen, offen) => {
    const markieren = was => knoepfe.forEach(([id, w]) => $(id).setAttribute('aria-pressed', w === was));
    for (const [id, was] of knoepfe) $(id).onclick = () => { markieren(was); setzen(was); };
    markieren(offen);
  };
  reiterGruppe([['r-land', 'land'], ['r-netz', 'netz'], ['r-ziele', 'ziele'], ['r-arten', 'arten']],
    was => { reiter = was; merken('rang', was); if (daten) rangZeigen(); }, reiter);
  reiterGruppe([['p-ports', 'ports'], ['p-pfade', 'pfade'], ['p-ssh', 'ssh']],
    was => { portReiter = was; merken('ports', was); if (daten) portsZeigen(); }, portReiter);
  reiterGruppe([['l-erkannt', 'erkannt'], ['l-ausgenutzt', 'ausgenutzt'], ['l-neu', 'neu']],
    was => { lueckenReiter = was; merken('luecken', was); if (daten) lueckenZeigen(); }, lueckenReiter);
  $('art-weg').onclick = () => {          // der Knopf verschwindet: Fokus zurück zur Art in der Liste, sonst zum Reiter
    const war = artWahl;
    artSetzen(null);
    (reiter === 'arten' && $('rangliste').querySelector(`[data-key="${CSS.escape(war)}"]`) || $('r-' + reiter)).focus();
  };
  const ruhen = () => { tickerRuhe = performance.now() + 8e3; };      // höchstens so lange nach der letzten Bewegung: Die Maus kann liegen bleiben
  const weiter = () => { tickerRuhe = 0; if (tickerVerpasst) tickerFuellen(); };
  $('ticker').addEventListener('pointermove', ruhen);
  $('ticker').addEventListener('pointerdown', ruhen);
  $('ticker').addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') weiter(); });
  $('ticker').addEventListener('focusout', e => { if (!$('ticker').contains(e.relatedTarget)) weiter(); });
  $('tv-bild').addEventListener('pointermove', tagesverlaufTipp);
  $('tv-bild').addEventListener('pointerleave', tagesverlaufTippWeg);
  $('zeit').oninput = () => { if (daten?.live_bis) { kopf = daten.live_bis - 3600 + Number($('zeit').value); globus?.boegenLeeren(); } };
  if (!document.documentElement.requestFullscreen) $('voll').hidden = true;

  addEventListener('keydown', e => {
    if ($('info').open || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest?.('select') && e.key !== 'Escape') return;      // Buchstaben und Pfeile gehören dort der Auswahl
    const feld = e.target.closest?.('input'), knopf = e.target.closest?.('button, a');
    const dreh = { ArrowLeft: [-70, 0], ArrowRight: [70, 0], ArrowUp: [0, 45], ArrowDown: [0, -45] }[e.key];
    if (dreh && !feld && (breit.matches || nurGlobus || e.target === $('globus'))) { globus?.schieben(...dreh); e.preventDefault(); }
    else if (e.key === ' ' && !knopf && !feld) { pausieren(); e.preventDefault(); }
    else if (e.key === '+' || e.key === '=') globus?.zoomen(.78);
    else if (e.key === '-') globus?.zoomen(1.28);
    else if (e.key === 'Escape') { if (mitflug) mitflugEnde(); else if (rundflug) rundflugEnde(true); else if (wahl) abwaehlen(); else if (artWahl) artSetzen(null);
      else if (kontinent) kontinentSetzen(null); else if (nurGlobus) nurGlobusSetzen(false); }
    else if (e.key === '?') $('hilfe').click();
    else if (/^[lzdfskwmtb]$/i.test(e.key)) $({ b: 'ruhig', l: 'm-live', z: 'm-raffer', d: 'drehen', f: 'voll', s: 'saeulen', k: 'nurglobus', w: 'karte', m: 'mitfliegen',
      t: 'ton' }[e.key.toLowerCase()]).click();
  });
}

/** Listen und Globus an die Fenstergrösse anpassen */
function platz() {
  skala = parseFloat(getComputedStyle(document.documentElement).fontSize) / 14;
  if (daten) { rangZeigen(); rechtsEinpassen(); }
  tickerZeilen = breit.matches ? Math.min(Math.max(Math.floor($('ticker').clientHeight / (37.7 * skala + 7.8)), 3), 14) : 8;
  if (daten) tickerFuellen();
  if (!globus) return;
  const spalten = getComputedStyle(document.querySelector('main')).gridTemplateColumns.split(' ').map(parseFloat);
  const unten = $('steuerung').offsetHeight + $('fuss').offsetHeight;     // Nur Globus: auch mit verschwundenen Knöpfen, sonst springt die Kugel
  globus.frei = nurGlobus ? { links: 0, rechts: 0, oben: 0, unten } : breit.matches ? { links: spalten[0], rechts: spalten[2], oben: 0, unten } : null;
  globus.groesse();
}

async function start() {
  nurGlobusSetzen(new URLSearchParams(location.search).has('nur-globus'));    // zuerst: sonst blitzen die Spalten kurz auf
  farbenZeigen();
  $('heimat-name').textContent = landName(EIGEN);
  knoepfe();
  ruhigSetzen(ruhig);
  modusSetzen(modus);
  laden();
  stromLaden();
  try {
    welt = await weltLaden(HIER + 'welt/');
    welt.laender.forEach((l, i) => { if (l) indexVon[l[0]] = i; });
    const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255), heim = welt.laender[indexVon[EIGEN]];
    globus = new Globus($('globus'), welt, { farben: KLASSEN.map(k => rgb(k.farbe)), grund: rgb('#0a1016'), start: heim ? [heim[2], heim[1]] : undefined,
      heimat: indexVon[EIGEN], ruhig, einfach: new URLSearchParams(location.search).has('einfach') });
    globus.lebhaft = modus === 'live';
  } catch (e) {
    console.error(e);
    globus = null;
    $('globus').hidden = true;
    $('kein3d').hidden = false;
  }
  if (globus) {
    globus.beiEinschlag = eingeschlagen;
    globus.laeuft = !pause;
    drehenSetzen(merken('drehen') !== '0');
    globus.beiKlick = (p, art) => {
      const i = globus.saeuleBei(p.x, p.y, art === 'mouse' ? 9 : 18), t = globus.treffer(p.x, p.y);
      const cc = i >= 0 ? daten.laender[orte[i].land][0] : t?.land ? welt.laender[t.land][0] : null;
      if (cc && cc !== 'AQ' && daten) waehlen(cc); else abwaehlen();
    };
    globus.beiBewegung = maus => { if (daten) { namenSetzen(); tippZeigen(maus); schilderSetzen(); mitflugZeigen(); } };
    document.fonts?.ready.then(() => { if (daten) namenBauen(); });
    if (daten) { saeulen(); namenBauen(); }
    if (kontinent) { gruppeZeigen(); heimfliegen(); }      // schon gewählt, während die Karte noch lud
  }
  saeulenSetzen(merken('saeulen') !== '0');
  $('ton').setAttribute('aria-pressed', tonAn);
  $('ton').replaceChildren(symbol(tonAn ? 'i-ton' : 'i-tonaus'));
  document.addEventListener('visibilitychange', () => { if (tonAn && ton.ctx) document.hidden ? ton.aus() : ton.an(); });
  platz();
  if (karteAn) karteSetzen(true, true);
  addEventListener('resize', platz);
  document.fonts?.ready.then(platz);
  let unten = 0;      // eine Warnung mehr oder weniger in der Fusszeile: die Kugel neu einpassen, sonst rückt sie an die Knöpfe
  const fussMass = new ResizeObserver(() => {
    const h = $('steuerung').offsetHeight + $('fuss').offsetHeight;
    if (h !== unten) { unten = h; platz(); }
  });
  fussMass.observe($('steuerung'));
  fussMass.observe($('fuss'));
  let vorher = performance.now(), leiste = 0, voraus = 0;
  const schritt = t => {
    const dt = Math.min((t - vorher) / 1000, .1);      // wie im Globus: Sonst drängen sich nach einer Pause alle Bögen auf einmal
    vorher = t;
    if (daten) {
      spielen(dt);
      if (globus) { scannen(t); rundflugPruefen(t); }
      if (t - leiste > 200) { leiste = t; zeitleiste(); zaehlen(); }
    }
    globus?.zeichnen(t);
  };
  const bild = t => {
    requestAnimationFrame(bild);
    if (t + voraus - vorher >= 12) schritt(t + voraus);      // schnelle Bildschirme nicht mit 144 Bildern füttern
  };
  requestAnimationFrame(bild);
  // Für Tests in der Konsole. 'rundflug': nächster Halt gleich, sofern erlaubt. 'vor', Sekunden: so weit vorspulen
  window.globusPruefen = (befehl, wert) => {
    if (befehl === 'rundflug') rundflugAb = 0;
    if (befehl === 'vor') for (let i = 0; i < wert * 40; i++) {
      if (globus) globus.lahm = -1e3;          // vorgespulte Bilder sagen nichts über das Tempo
      voraus += 25;
      schritt(Math.max(performance.now() + voraus, vorher + 25));
    }
    return { globus, modus, kopf, spur: spur.length, strom: strom.length, orte: orte.length, pause, wahl, saeulenAn: globus?.saeulenAn,
      lebhaft: globus?.lebhaft, lat: globus?.lat, lon: globus?.lon, karte: karteAn, mitflug: mitflug && `${mitflug.e.vcc} ${mitflug.e.ncc}`,
      rundflug: rundflug?.cc ?? null, rundflugIn: Math.round((rundflugAb - performance.now()) / 1000), kontinent };
  };
}

start();
