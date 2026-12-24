// 3D-Globus in WebGL 2, ohne Bibliothek.
// Welt: Einheitskugel, Norden = +y, Nullmeridian = +z, Osten = +x. Die Kugel steht still, die Kamera kreist.
// Flache Karte: Die Kugel wird aufgerollt. Ihre Krümmung k geht von 1 (Kugel) auf 0 (Ebene), dazwischen ist sie ein Stück
// einer grösseren Kugel. Alles, was auf der Erde liegt, rechnet mit derselben Formel, hier und im Grafikchip (rollen).
import { amHimmel, MILCH, NEBEL, planeten, sonne, sterneBauen, sternort, sternzeit } from './himmel.js';
import { Licht } from './licht.js';
import { BOEGEN, FUNKEN, HIMMEL, KOEPFE, KOERPER, KUGEL, LINIEN, MILCHSTRASSE, NEBELFLECK, PUNKTE, RB, RH, SAEULEN, SPRITZER, STERNE, STRAHLEN, WELLEN } from './shader.js';

const GRAD = Math.PI / 180;
const TAN = Math.tan(13 * GRAD);     // halber Bildwinkel senkrecht
const TAN_FLUG = Math.tan(31 * GRAD);  // beim Mitfliegen: Weitwinkel, sonst spürt man das Tempo nicht
const NEIGUNG = 48 * GRAD;           // so flach schaut die Kamera aus nächster Nähe, sonst sähe man Säulen nur von oben
const NEIGUNG_KARTE = 33 * GRAD;     // die flache Karte liegt da wie auf einem Tisch: So stehen Bögen und Säulen auf
const MITTE = 11;                    // Kartenmitte 11 Grad Ost: Der Rand läuft durch die Beringstrasse und zerschneidet kein Land
const MAX_BOGEN = 2048, MAX_EINSCHLAG = 512;      // Ringpuffer
const BOGEN_WERTE = 12, EINSCHLAG_WERTE = 10, SAEULE_WERTE = 8, STRECKE_WERTE = 9;
const SCHRITTE = 48;                 // Unterteilung eines Bogens
const ZUG = .3;                      // Mond und Planeten ziehen langsamer vorbei als die Sterne, sonst sähe man meist keinen
const ANFLUG = 2.8, HALT = 3.4, ABFLUG = 2.6;      // Mitfliegen: Sekunden bis zum Start, am Ziel und zurück
// Güte der Darstellung, von schön nach schnell: höchstens so viele Bildpunkte je Pixel, Stufe. Stufe 2 = alles, 1 = ohne
// Kantenglättung, 0 = einfach, ohne Leuchten
const GUETE = [[2, 2], [1.5, 2], [1, 2], [1, 1], [.75, 1], [1, 0]];

export function richtung(lat, lon) {
  const b = lat * GRAD, l = lon * GRAD, c = Math.cos(b);
  return [c * Math.sin(l), Math.sin(b), c * Math.cos(l)];
}

const skalar = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const kreuz = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normiert = a => { const l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l]; };
const grenzen = (x, a, b) => Math.min(Math.max(x, a), b);
const weich = x => x * x * (3 - 2 * x);
const misch = (a, b, s) => a + (b - a) * s;
const winkel = (a, b) => Math.acos(grenzen(skalar(a, b), -1, 1));
const rund = l => ((l + 180) % 360 + 360) % 360 - 180;      // Längengrad auf -180 bis 180
const sinx = x => Math.abs(x) < 1e-6 ? 1 : Math.sin(x) / x;
const miller = b => 1.25 * Math.asinh(Math.tan(.8 * b)), millerZurueck = y => 1.25 * Math.atan(Math.sinh(.8 * y));
const SUED = miller(-60 * GRAD), NORD = miller(85 * GRAD);      // so weit reicht die flache Karte
const VORN0 = richtung(0, MITTE), OST0 = richtung(0, MITTE + 90);

/** Punkt auf dem Grosskreis von a nach b, auch davor (t < 0) */
function kreis(a, b, w, t) {
  if (w < .002) return a;
  const p = Math.sin((1 - t) * w), q = Math.sin(t * w);
  return normiert([p * a[0] + q * b[0], p * a[1] + q * b[1], p * a[2] + q * b[2]]);
}

function mal(a, b) {
  const r = new Float32Array(16);
  for (let s = 0; s < 4; s++) for (let z = 0; z < 4; z++)
    r[s * 4 + z] = a[z] * b[s * 4] + a[4 + z] * b[s * 4 + 1] + a[8 + z] * b[s * 4 + 2] + a[12 + z] * b[s * 4 + 3];
  return r;
}

// ---------- Weltdaten ----------

// In den Kartendaten Teil von Frankreich und den Niederlanden, in den Angriffsdaten für sich, und auf einem anderen Kontinent:
// Kürzel, wozu es auf der Karte gehört, Breite, Länge und halbe Grösse in Grad
const UEBERSEE = [['GF', 'FR', 4, -53, 2], ['GP', 'FR', 16.2, -61.5, .5], ['MQ', 'FR', 14.7, -61, .4], ['RE', 'FR', -21.1, 55.5, .5],
  ['YT', 'FR', -12.8, 45.1, .4], ['BQ', 'NL', 12.2, -68.3, .4]];

export async function weltLaden(basis) {
  // Lichter der Nachtseite (werkzeug/lichter_bauen.py). Fehlen sie, bleibt die Nacht eben dunkel.
  const lichter = fetch(basis + 'lichter.png').then(r => r.ok ? r.blob() : null)
    .then(b => b && createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })).catch(() => null);
  const [raster, kuesten, laender] = await Promise.all([
    fetch(basis + 'raster.bin').then(r => r.arrayBuffer()),
    fetch(basis + 'linien.bin').then(r => r.arrayBuffer()),
    fetch(basis + 'laender.json').then(r => r.json()),
  ]);
  const lauf = new Uint8Array(raster), feld = new Uint8Array(RB * RH);
  for (let i = 0, p = 0; i < lauf.length; i += 2) {
    feld.fill(lauf[i], p, p + lauf[i + 1] + 1);
    p += lauf[i + 1] + 1;
  }
  for (const [cc, von, lat, lon, halb] of UEBERSEE) {
    const alt = laender.findIndex(l => l?.[0] === von), nr = laender.push([cc, lon, lat, halb]) - 1;
    const [x0, x1] = [lon - halb, lon + halb].map(l => Math.floor((l + 180) / 360 * RB)), [z0, z1] = [lat + halb, lat - halb].map(b => Math.floor((90 - b) / 180 * RH));
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (feld[z * RB + x] === alt) feld[z * RB + x] = nr;
  }
  const linien = linienLesen(kuesten);
  for (const linie of linien) seitenFinden(linie, feld);
  return { raster: feld, land: landBauen(linien, feld), strecken: streckenBauen(linien), laender, lichter: await lichter };
}

/** Küsten und Grenzen: art 0 = Küste, 1 = Grenze. p: Länge und Breite in Grad hintereinander, ohne Sprung am 180. Längengrad */
function linienLesen(puffer) {
  const kopf = new DataView(puffer), n = kopf.getUint32(0, true), punkte = kopf.getUint32(4, true);
  const laengen = new Uint16Array(puffer, 8, n), k = new Int16Array(puffer, 8 + 2 * n + (2 * n) % 4, 2 * punkte), aus = [];
  for (let l = 0, q = 0; l < n; l++) {
    const p = new Float64Array(2 * (laengen[l] & 0x7fff));
    for (let i = 0; i < p.length; i += 2, q += 2) {
      p[i] = k[q] / 180;
      p[i + 1] = k[q + 1] / 180;
      if (i) p[i] -= 360 * Math.round((p[i] - p[i - 2]) / 360);
    }
    aus.push({ art: laengen[l] >> 15, p });
  }
  return aus;
}

const landBei = (feld, spalte, zeile) => feld[Math.min(Math.max(zeile, 0), RH - 1) * RB + ((spalte % RB) + RB) % RB];

/** Jede Linie trennt über ihre ganze Länge dieselben zwei Flächen. laender: welche Länder das sind, bei einer Küste eines und
 *  das Meer (0). land: Bei einer Küste liegt es links (1), rechts (-1) oder unklar (0). platt: Insel, die nur noch ein Strich ist.
 *  Das Raster weiss es, liegt stellenweise aber 10 km daneben. Darum stimmt die ganze Linie ab, was näher liegt, zählt mehr. */
function seitenFinden(linie, feld) {
  const { art, p } = linie, stimmen = [new Map(), new Map()], von = (seite, nr) => stimmen[seite].get(nr) || 0;
  let flaeche = 0;
  for (let i = 2; i < p.length; i += 2) {
    const c = Math.max(Math.cos((p[i - 1] + p[i + 1]) / 2 * GRAD), .02), dx = (p[i] - p[i - 2]) * c, dy = p[i + 1] - p[i - 1], l = Math.hypot(dx, dy);
    if (!l) continue;
    flaeche += (p[i - 2] - p[0]) * (p[i + 1] - p[1]) - (p[i] - p[0]) * (p[i - 1] - p[1]);
    for (let teile = Math.ceil(l / .3), s = .5; s < teile; s++) for (const weit of [0, .1, .2, .3]) for (const seite of [0, 1]) {
      const v = (seite ? -weit : weit) / l, lon = p[i - 2] + (dx * s / teile - dy * v) / c, lat = p[i - 1] + dy * s / teile + dx * v;
      const nr = landBei(feld, Math.floor((lon + 180) / 360 * RB), Math.floor((90 - lat) / 180 * RH));
      stimmen[seite].set(nr, von(seite, nr) + l / teile / (weit + .05));
    }
  }
  const alle = [...new Set([...stimmen[0].keys(), ...stimmen[1].keys()])].filter(Boolean).sort((a, b) => von(0, b) + von(1, b) - von(0, a) - von(1, a));
  linie.laender = [alle[0] || 0, 0];
  if (art) {
    let beste = 0;
    for (const a of alle) for (const b of alle) if (a !== b && von(0, a) + von(1, b) > beste) { beste = von(0, a) + von(1, b); linie.laender = [a, b]; }
    return;
  }
  const n = p.length, zu = Math.abs(p[0] - p[n - 2]) < 1e-9 && p[1] === p[n - 1], meer = von(1, 0) - von(0, 0);
  linie.platt = zu && Math.abs(flaeche) < 1e-9;
  linie.land = linie.platt ? 0 : zu ? Math.sign(flaeche) : Math.abs(meer) > .04 * (von(0, 0) + von(1, 0)) ? Math.sign(meer) : 0;      // Inseln: innen
}

/** Alle Linien in kurze Stücke geteilt, lange schnitten sonst durch die Kugel. Dank der Länder kann ein einzelner Umriss leuchten. */
function streckenBauen(linien) {
  const aus = [];
  for (const { art, p, laender } of linien) for (let i = 2; i < p.length; i += 2) {
    const [lon0, lat0, lon1, lat1] = p.subarray(i - 2, i + 2);
    const teile = Math.ceil(Math.max(Math.abs(lon1 - lon0) * Math.cos(lat0 * GRAD), Math.abs(lat1 - lat0)) / 1.5) || 1;
    let a = richtung(lat0, lon0);
    for (let s = 1; s <= teile; s++) {
      const b = richtung(lat0 + (lat1 - lat0) * s / teile, lon0 + (lon1 - lon0) * s / teile);
      aus.push(...a, ...b, art, ...laender);
      a = b;
    }
  }
  return new Float32Array(aus);
}

/** Bild der Landflächen: 255 = Land, 0 = Meer, dazwischen der genaue Abstand zur Küstenlinie. Die Punkte des Rasters sind
 *  rund 10 km gross, der Rand liegt damit trotzdem in jeder Vergrösserung scharf auf dem Umriss. */
function landBauen(linien, feld) {
  const WEIT = 1.5, FERN = 32767, FEIN = 2e4;      // so viele Rasterpunkte reicht der Abstand, gespeichert in Zwanzigtausendsteln
  const DICK = .65;      // halbe Breite der Inseln, die nur ein Strich sind. Schmaler gingen sie zwischen den Rasterpunkten verloren
  const nah = new Int16Array(RB * RH).fill(FERN);
  // Erst die richtigen Flächen, dann die Strich-Inseln: Die kommen nur dazu und nehmen dem Festland daneben nichts weg
  for (const { p, land, platt } of linien.filter(l => l.land || l.platt).sort((a, b) => a.platt - b.platt)) {
    const n = p.length / 2 - 1;
    const x = i => (p[2 * i] + 180) / 360 * RB - .5, y = i => (90 - p[2 * i + 1]) / 180 * RH - .5;      // Mitte eines Rasterpunkts = ganze Zahl
    const zu = p[1] === p[2 * n + 1] && Math.abs(p[0] - p[2 * n]) < 1e-9;
    // Senkrechte auf jedes Stück. An einem Knick zählt die Mitte zwischen beiden, sonst stimmte dort die Seite nicht immer
    const senk = [];
    for (let i = 0; i < n; i++) {
      const c = Math.cos((p[2 * i + 1] + p[2 * i + 3]) / 2 * GRAD), dx = (x(i + 1) - x(i)) * c, dy = y(i + 1) - y(i), l = Math.hypot(dx, dy) || 1;
      senk.push([dy / l, -dx / l]);      // zeigt nach links
    }
    for (let i = 0; i < n; i++) {
      const x0 = x(i), y0 = y(i), dx = x(i + 1) - x0, dy = y(i + 1) - y0, davor = senk[i ? i - 1 : zu ? n - 1 : 0], danach = senk[i < n - 1 ? i + 1 : zu ? 0 : i];
      for (let z = Math.max(Math.ceil(Math.min(y0, y0 + dy) - WEIT), 0); z <= Math.min(Math.max(y0, y0 + dy) + WEIT, RH - 1); z++) {
        const c = Math.max(Math.cos((90 - (z + .5) / RH * 180) * GRAD), .02), ex = dx * c, l = ex * ex + dy * dy;
        if (!l) continue;
        for (let s = Math.ceil(Math.min(x0, x0 + dx) - WEIT / c); s <= Math.max(x0, x0 + dx) + WEIT / c; s++) {
          const px = (s - x0) * c, py = z - y0, t = grenzen((px * ex + py * dy) / l, 0, 1), ax = px - t * ex, ay = py - t * dy;
          const d = Math.hypot(ax, ay), o = z * RB + ((s % RB) + RB) % RB;
          if (d >= WEIT) continue;
          if (platt) {
            const innen = Math.round((DICK - d) * FEIN);
            if (nah[o] === FERN || nah[o] < innen) nah[o] = innen;
          } else if (d * FEIN < Math.abs(nah[o])) {
            const q = senk[i], nachbar = t === 0 ? davor : t === 1 ? danach : q;
            nah[o] = Math.round(d * FEIN) * (ax * (q[0] + nachbar[0]) + ay * (q[1] + nachbar[1]) >= 0 ? land : -land);
          }
        }
      }
    }
  }
  const aus = new Uint8Array(RB * RH);
  for (let i = 0; i < aus.length; i++) aus[i] = nah[i] === FERN ? feld[i] ? 255 : 0 : Math.round(127.5 + nah[i] / FEIN / WEIT * 127.5);
  return aus;
}

// ---------- Globus ----------

export class Globus {
  /** einfach: gleich mit der schnellsten Darstellung beginnen und dabei bleiben */
  constructor(flaeche, welt, { farben, grund, start = [36, 12], heimat = 0, karte = false, einfach = false, ruhig = false }) {
    this.flaeche = flaeche;
    this.welt = welt;
    this.farben = new Float32Array(farben.flat());
    this.grund = grund;
    this.heimat = heimat;
    this.start = start;
    this.ruhig = ruhig;
    this.k = this.zielK = karte ? 0 : 1;  // Krümmung
    this.rolle = null;                    // läuft das Auf- oder Zurollen?
    // Beginn: von weit draussen heranfliegen
    [this.lat, this.lon] = ruhig || karte ? start : [start[0] * .35, rund(start[1] - 85)];
    this.lebhaft = false;                 // Live: Bögen und Einschläge bleiben länger stehen
    this.saeulenAn = true;
    this.abstand = this.zielAbstand = 6;
    this.vLat = this.vLon = 0;
    this.flug = this.ritt = null;
    this.drehen = true; this.laeuft = true;
    this.ruheAb = 0;                      // ab wann die Eigendrehung wieder darf
    this.uhr = 0; this.uhrEcht = 0; this.letzte = 0;
    this.naechster = this.naechsterEinschlag = 0;
    this.bogen = new Float32Array(MAX_BOGEN * BOGEN_WERTE);
    this.einschlaege = new Float32Array(MAX_EINSCHLAG * EINSCHLAG_WERTE);
    this.unterwegs = [];                  // Angriffe mit echtem Ziel, die noch fliegen
    this.betrieb = new Map();             // Ort: wie viele gerade von dort oder dorthin fliegen
    this.hitze = new Float32Array(1024);  // je Land: wie stark es gerade leuchtet (rot, grün, blau)
    this.puls = 0;                        // Umriss des eigenen Landes nach einem Treffer
    this.saeulen = new Float32Array(0);
    this.misch = 1; this.wachsen = 0;
    this.gruppe = new Uint32Array(8); this.zielGruppe = this.gradGruppe = 0;      // mehrere Länder zusammen: ein Bit je Land
    this.landwahl = -1; this.markeLand = 0; this.markeZeiger = 0; this.gradWahl = 0; this.gradZeiger = 0;
    this.lahm = 0; this.messungen = [];
    this.geduld = 60; this.hinaufAb = this.hinaufSeit = 0;      // Sekunden bis zum nächsten Versuch, wieder schöner zu zeichnen
    this.zeiger = new Map(); this.maus = null;
    this.planeten = []; this.planetenZeit = -Infinity; this.koerper = [];      // koerper: was davon gerade im Bild steht
    this.beiKlick = this.beiBewegung = this.beiEinschlag = () => {};
    this.kannLeuchten = Licht.moeglich();
    this.guete = this.beste = einfach || !this.kannLeuchten ? GUETE.length - 1 : 0;
    this.aufbauen();
    flaeche.addEventListener('webglcontextlost', e => { e.preventDefault(); this.verloren = true; });
    flaeche.addEventListener('webglcontextrestored', () => { this.verloren = false; this.aufbauen(); this.groesse(); });
    this.bedienung();
    new ResizeObserver(() => this.groesse()).observe(flaeche);
    this.groesse();
  }

  // ----- Grafikspeicher füllen (auch nach einem verlorenen Kontext) -----

  aufbauen() {
    const gl = this.gl = this.flaeche.getContext('webgl2', { antialias: !this.kannLeuchten, alpha: false });
    if (!gl) throw new Error('WebGL 2 fehlt');
    const starten = ([vs, fs]) => {
      const p = gl.createProgram();
      for (const [art, text] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
        const s = gl.createShader(art);
        gl.shaderSource(s, '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp usampler2D;\n' + text);
        gl.compileShader(s);
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      return p;
    };
    // Erst alle in Auftrag geben, dann abholen: So übersetzt der Grafiktreiber sie gleichzeitig, das spart beim ersten Start zwei Drittel der Zeit
    const himmel = this.beste < GUETE.length - 1;      // die einfache Darstellung kommt ohne Milchstrasse, Nebel und Planeten aus
    const unterwegs = new Map([...(himmel ? [MILCHSTRASSE, KOERPER, NEBELFLECK] : []), KUGEL, HIMMEL, STERNE, LINIEN, SAEULEN, PUNKTE, BOEGEN, KOEPFE, WELLEN, SPRITZER, STRAHLEN]
      .map(prog => [prog, starten(prog)]));
    const bauen = prog => {
      const p = unterwegs.get(prog) || starten(prog);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error([...gl.getAttachedShaders(p).map(s => gl.getShaderInfoLog(s)), gl.getProgramInfoLog(p)].join('\n'));
      const u = {};
      for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) {
        const name = gl.getActiveUniform(p, i).name.replace('[0]', '');
        u[name] = gl.getUniformLocation(p, name);
      }
      return { p, u };
    };
    const puffer = (daten, art = gl.STATIC_DRAW) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, daten, art);
      return b;
    };
    /** teile: [Puffer, Werte je Eintrag, für so viele Instanzen (0 = je Eckpunkt), {Name: [Anzahl, Versatz]}] */
    const feld = (prog, ...teile) => {
      const v = gl.createVertexArray();
      gl.bindVertexArray(v);
      for (const [b, schritt, instanzen, namen] of teile) {
        gl.bindBuffer(gl.ARRAY_BUFFER, b);
        for (const [name, [anzahl, versatz]] of Object.entries(namen)) {
          const o = gl.getAttribLocation(prog.p, name);
          if (o < 0) continue;
          gl.enableVertexAttribArray(o);
          gl.vertexAttribPointer(o, anzahl, gl.FLOAT, false, schritt * 4, versatz * 4);
          gl.vertexAttribDivisor(o, instanzen);
        }
      }
      return v;
    };
    /** Netz aus b x h Kacheln: Eckpunkte in den Puffer der Reihenfolge des gerade gebundenen Felds */
    const reihenfolge = (b, h) => {
      const ecken = [];
      for (let z = 0; z < h; z++) for (let s = 0; s < b; s++) {
        const a = z * (b + 1) + s, c = a + b + 1;
        ecken.push(a, c, a + 1, a + 1, c, c + 1);
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(ecken), gl.STATIC_DRAW);
      return ecken.length;
    };
    const netz = (b, h, punkt) => {
      const orte = [];
      for (let z = 0; z <= h; z++) for (let s = 0; s <= b; s++) orte.push(...punkt(s / b, z / h));
      return puffer(new Float32Array(orte));
    };

    // Kugel
    this.kugel = bauen(KUGEL);
    this.kugel.v = feld(this.kugel, [netz(160, 96, (x, y) => [(x * 2 - 1) * Math.PI, (.5 - y) * Math.PI]), 2, 0, { aOrt: [2, 0] }]);
    this.kugel.n = reihenfolge(160, 96);

    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const bild = (einheit, innen, format, daten, weichzeichnen) => {
      gl.activeTexture(gl.TEXTURE0 + einheit);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texImage2D(gl.TEXTURE_2D, 0, innen, RB, RH, 0, format, gl.UNSIGNED_BYTE, daten);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, weichzeichnen ? gl.LINEAR : gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, weichzeichnen ? gl.LINEAR_MIPMAP_LINEAR : gl.NEAREST);
      if (weichzeichnen) {
        gl.generateMipmap(gl.TEXTURE_2D);
        const x = gl.getExtension('EXT_texture_filter_anisotropic');
        if (x) gl.texParameterf(gl.TEXTURE_2D, x.TEXTURE_MAX_ANISOTROPY_EXT, 8);
      }
    };
    bild(0, gl.R8, gl.RED, this.welt.land, true);
    bild(1, gl.R8UI, gl.RED_INTEGER, this.welt.raster, false);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    if (this.welt.lichter?.width > gl.getParameter(gl.MAX_TEXTURE_SIZE)) this.welt.lichter = null;      // zu gross für ältere Geräte: ohne Lichter
    if (this.welt.lichter) gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, this.welt.lichter);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array(1));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, 256, 1);
    for (const f of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, f, gl.NEAREST);

    // Alles Übrige sind Bänder und Kacheln, je Eintrag einmal gezeichnet (Instanzen)
    const band = puffer(new Float32Array([0, -1, 0, 1, 1, -1, 1, 1]));
    const kachel = puffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));
    const lang = [];
    for (let i = 0; i <= SCHRITTE; i++) lang.push(i / SCHRITTE, -1, i / SCHRITTE, 1);
    const ecke = { aEcke: [2, 0] };

    this.himmel = bauen(HIMMEL);
    this.himmel.v = feld(this.himmel, [kachel, 2, 0, ecke]);
    this.sterne = bauen(STERNE);
    this.sterne.n = 14000;
    this.sterne.v = feld(this.sterne, [puffer(sterneBauen(this.sterne.n)), 7, 0, { aStern: [3, 0], aLicht: [4, 3] }]);
    this.linien = bauen(LINIEN);
    this.linien.v = feld(this.linien, [band, 2, 0, ecke],
      [puffer(this.welt.strecken), STRECKE_WERTE, 1, { aA: [3, 0], aB: [3, 3], aArt: [3, 6] }]);
    this.linien.n = this.welt.strecken.length / STRECKE_WERTE;
    this.pSaeulen = puffer(this.saeulen, gl.DYNAMIC_DRAW);
    this.saeule = bauen(SAEULEN);
    this.saeule.v = feld(this.saeule, [band, 2, 0, ecke],
      [this.pSaeulen, SAEULE_WERTE, 1, { aOrt: [3, 0], aWert: [4, 3], aLand: [1, 7] }]);
    this.pBogen = puffer(this.bogen, gl.DYNAMIC_DRAW);
    const jeBogen = [this.pBogen, BOGEN_WERTE, 1, { aA: [3, 0], aB: [3, 3], aInfo: [4, 6], aEcht: [2, 10] }];
    this.punkte = bauen(PUNKTE);
    this.punkte.v = feld(this.punkte, [kachel, 2, 0, ecke], jeBogen);
    this.boegen = bauen(BOEGEN);
    this.boegen.v = feld(this.boegen, [puffer(new Float32Array(lang)), 2, 0, ecke], jeBogen);
    this.koepfe = bauen(KOEPFE);
    this.koepfe.v = feld(this.koepfe, [kachel, 2, 0, ecke], jeBogen);
    this.pEinschlag = puffer(this.einschlaege, gl.DYNAMIC_DRAW);
    const jeEinschlag = n => [this.pEinschlag, EINSCHLAG_WERTE, n, { aB: [3, 0], aA: [3, 3], aInfo: [4, 6] }];
    this.wellen = bauen(WELLEN);
    this.wellen.v = feld(this.wellen, [netz(12, 12, (x, y) => [x * 2 - 1, y * 2 - 1]), 2, 0, ecke], jeEinschlag(1));
    this.wellen.n = reihenfolge(12, 12);
    this.spritzer = bauen(SPRITZER);
    this.spritzer.v = feld(this.spritzer, [band, 2, 0, ecke], jeEinschlag(FUNKEN));
    this.strahlen = bauen(STRAHLEN);
    this.strahlen.v = feld(this.strahlen, [band, 2, 0, ecke], jeEinschlag(1));
    gl.bindVertexArray(null);
    this.licht = this.kannLeuchten ? new Licht(gl, bauen) : null;
    this.milchstrasse(himmel ? bauen(MILCHSTRASSE) : null);
    if (himmel) for (const [name, prog] of [['nebel', NEBELFLECK], ['planet', KOERPER]]) {
      this[name] = bauen(prog);
      this[name].v = feld(this[name], [kachel, 2, 0, ecke]);
    }
    gl.bindVertexArray(null);
  }

  /** Die Milchstrasse einmal malen und als Himmelsbild behalten. Ohne Programm (einfache Darstellung) bleibt es leer. */
  milchstrasse(prog) {
    const gl = this.gl, b = prog ? 4096 : 1, h = prog ? 848 : 1;
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG8, b, h);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]])
      gl.texParameteri(gl.TEXTURE_2D, k, v);
    if (!prog) return;
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, gl.getParameter(gl.TEXTURE_BINDING_2D), 0);
    gl.viewport(0, 0, b, h);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(prog.p);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(f);
    gl.deleteProgram(prog.p);
  }

  // ----- Daten -----

  /** orte: [{id, ort: Richtung, wert, klasse, land}] – Säulen mit bekannter id wachsen sanft auf den neuen Wert */
  saeulenSetzen(orte) {
    const alt = this.saeulen, stellen = this.stellen || new Map();
    const hoechst = Math.log1p(orte.reduce((m, o) => Math.max(m, o.wert), 1));
    const neu = new Float32Array(orte.length * SAEULE_WERTE), m = weich(this.misch);
    orte.forEach((o, i) => {
      const p = i * SAEULE_WERTE, h = o.wert ? .006 + .105 * (Math.log1p(o.wert) / hoechst) ** 1.6 : 0;
      const a = stellen.get(o.id), vorher = a === undefined ? 0 : alt[a + 3] + (alt[a + 4] - alt[a + 3]) * m;
      neu.set([...o.ort, vorher, h, vorher > 0 ? alt[a + 6] : o.klasse, o.klasse, o.land], p);
    });
    this.stellen = new Map(orte.map((o, i) => [o.id, i * SAEULE_WERTE]));
    this.saeulen = neu;
    this.misch = 0;
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.pSaeulen);
    this.gl.bufferData(this.gl.ARRAY_BUFFER, neu, this.gl.DYNAMIC_DRAW);
  }

  /** echt = das Ziel ist bekannt (Sensor der Telekom oder eigener): durchgezogen bis zum Einschlag. Dann dazu: land (Nummer
   *  des getroffenen Landes), besonders (grosser Einschlag) und daten, die beim Einschlag an beiEinschlag gehen. */
  feuern(von, nach, klasse, dauer, staerke = 1, echt = 0, { land = 0, besonders = 0, daten = null } = {}) {
    // Viele am selben Ort: Jeder einzelne wird schwächer, sonst wäre dort nur noch ein weisser Fleck. Die besonderen nicht.
    const start = this.andrang(von, dauer), ziel = echt ? this.andrang(nach, dauer) : 1;
    const licht = besonders ? 1 : 1 / Math.sqrt(1 + (Math.max(start, ziel) - 1) / 10);
    this.bogen.set([...von, ...nach, this.uhr, dauer, klasse, staerke, echt, licht], this.naechster * BOGEN_WERTE);
    this.naechster = (this.naechster + 1) % MAX_BOGEN;
    this.neueBoegen = true;          // einmal je Bild hochladen, nicht je Bogen
    if (!echt) return;
    const zeit = this.uhr + dauer;
    if (!besonders) staerke /= 1 + (ziel - 1) / 6;
    this.einschlaege.set([...nach, ...von, zeit, klasse, staerke, besonders], this.naechsterEinschlag * EINSCHLAG_WERTE);
    this.naechsterEinschlag = (this.naechsterEinschlag + 1) % MAX_EINSCHLAG;
    this.unterwegs.push({ zeit, land, klasse, staerke, besonders, nach, daten });
  }

  /** Wie viele Angriffe fliegen gerade von oder zu diesem Ort? Geschätzt: klingt mit der Flugdauer ab. */
  andrang(ort, dauer) {
    const k = ort.map(x => x.toFixed(3)).join(' '), alt = this.betrieb.get(k);
    const n = (alt ? alt.n * Math.exp((alt.zeit - this.uhr) / dauer) : 0) + 1;
    this.betrieb.set(k, { n, zeit: this.uhr });
    return n;
  }

  boegenLeeren() {
    this.betrieb.clear();
    this.bogen.fill(0);
    this.einschlaege.fill(0);
    this.unterwegs = [];
    this.neueBoegen = true;
  }

  /** Wer ist angekommen? Das getroffene Land leuchtet auf, in der Farbe der Angriffsart. */
  ankommen(dt) {
    const rest = Math.exp(-dt * 1.5);
    for (let i = 0; i < 1024; i++) this.hitze[i] = this.hitze[i] > .002 ? this.hitze[i] * rest : 0;
    this.puls *= Math.exp(-dt * 1.3);
    if (!this.unterwegs.some(e => e.zeit <= this.uhr)) return;
    const da = this.unterwegs.filter(e => e.zeit <= this.uhr);
    this.unterwegs = this.unterwegs.filter(e => e.zeit > this.uhr);
    for (const e of da) {
      const wucht = this.ruhig ? 0 : (e.besonders ? .85 : .30) * e.staerke;      // «weniger Bewegung» heisst auch: kein Aufblitzen
      if (e.land) for (let j = 0; j < 3; j++) this.hitze[e.land * 4 + j] += this.farben[e.klasse * 3 + j] * wucht;
      if (wucht && e.land && e.land === this.heimat) this.puls = Math.min(this.puls + 1, 1.6);
      this.beiEinschlag(e);
    }
  }

  landWaehlen(index, rang) {
    if (index > 0) this.markeLand = index;
    this.zielWahl = index > 0 ? 1 : 0;
    this.landwahl = rang ?? -1;
  }

  /** Mehrere Länder zusammen hervorheben, etwa einen Kontinent. nummern wie im Raster, leer = keine */
  gruppeWaehlen(nummern) {
    this.zielGruppe = nummern.length ? 1 : 0;
    if (!nummern.length) return;          // die alten bleiben stehen, bis sie verblasst sind
    this.gruppe.fill(0);
    for (const n of nummern) this.gruppe[n >> 5] |= 1 << (n & 31);
  }

  // ----- Kugel und flache Karte -----

  /** Punkt im Raum zu Länge ab Kartenmitte und Breite (Bogenmass). Dieselbe Rechnung wie rollen in shader.js */
  rollen(l, b, h = 0) {
    const k = this.k, y0 = misch(miller(b), b, k), u = y0 * k, v = l * k, cu = Math.cos(u), r = 1 + h * k;
    const x = cu * l * sinx(v) * r, y = y0 * sinx(u) * r;
    const z = 1 - .5 * k * ((y0 * sinx(u / 2)) ** 2 + cu * (l * sinx(v / 2)) ** 2) + h * cu * Math.cos(v);
    return [OST0[0] * x + VORN0[0] * z, y, OST0[2] * x + VORN0[2] * z];
  }

  /** Punkt im Raum zu einer Richtung auf der Erde */
  stelle(n, h = 0) {
    if (this.k > .9999) return n.map(x => x * (1 + h));
    return this.rollen(Math.atan2(skalar(n, OST0), skalar(n, VORN0)), Math.asin(grenzen(n[1], -1, 1)), h);
  }

  /** Punkt auf dem Boden und die Achsen dort: nach aussen, nach Osten, nach Norden */
  rahmen(lat, lon) {
    if (this.k > .9999) {
      const n = richtung(lat, lon), x = normiert(kreuz([0, 1, 0], n));
      return { p: n, n, x, y: kreuz(n, x) };
    }
    const l = rund(lon - MITTE) * GRAD, b = lat * GRAD, u = misch(miller(b), b, this.k) * this.k, v = l * this.k, cu = Math.cos(u);
    const n = [0, 1, 2].map(i => cu * (Math.sin(v) * OST0[i] + Math.cos(v) * VORN0[i]) + (i === 1 ? Math.sin(u) : 0));
    const x = OST0.map((o, i) => o * Math.cos(v) - VORN0[i] * Math.sin(v));
    return { p: this.rollen(l, b), n, x, y: kreuz(n, x) };
  }

  /** Zwischen Kugel und flacher Karte wechseln. sofort: ohne Film */
  karte(an, sofort = false) {
    this.zielK = an ? 0 : 1;
    this.rittEnde();
    this.vLat = this.vLon = 0;
    const ziel = an ? [this.karteLat, MITTE, this.passendKarte] : [...this.start, this.passendKugel];
    if (sofort || this.ruhig) {
      this.k = this.zielK;
      this.rolle = this.flug = null;
      [this.lat, this.lon, this.abstand] = ziel;
      this.zielAbstand = this.abstand;
      return;
    }
    this.rolle = { von: this.k, t: 0 };
    this.fliegeZu(...ziel);
    this.flug.dauer = 2.6;
    this.flug.bogen = 0;
  }

  // ----- Kamera -----

  get stufe() { return GUETE[this.guete][1]; }

  /** Abstand, bei dem die Kugel oder die Karte den freien Platz füllt */
  get passend() { return misch(this.passendKarte, this.passendKugel, this.k); }

  groesse() {
    const b = this.flaeche.clientWidth, h = this.flaeche.clientHeight;
    if (!b || !h) return;
    this.dichte = this.dichteBei(this.guete);
    this.b = b; this.h = h;
    const klein = Math.min(b, h);          // auf dem Handy feinere Striche, auf einem grossen Bildschirm kräftigere
    this.strich = klein < 620 ? Math.max(klein / 620, .62) : grenzen(klein / 1200, 1, 1.7);
    this.flaeche.width = Math.round(b * this.dichte);
    this.flaeche.height = Math.round(h * this.dichte);
    if (this.licht) {
      if (this.stufe < 1) this.licht.weg();
      else if (!this.licht.groesse(this.flaeche.width, this.flaeche.height, this.stufe > 1)) { this.licht.weg(); this.licht = null; this.guete = this.beste = GUETE.length - 1; }
    }
    const vorher = this.passendKugel && this.passend, frei = this.frei || { links: 0, rechts: 0, oben: 0, unten: 0 };
    const breite = b - frei.links - frei.rechts, hoehe = h - frei.oben - frei.unten;
    this.passendKugel = Math.sqrt(1 + (h / 2 / TAN / Math.max(Math.min(breite, hoehe) * .44, 60)) ** 2);
    this.freiX = Math.max(breite / b, .2);
    this.freiY = Math.max(hoehe / h, .2);
    this.karteEinpassen();
    this.mitteX = (frei.links - frei.rechts) / 2;
    this.mitteY = (frei.oben - frei.unten) / 2;
    if (!vorher) {
      this.zielAbstand = this.passend;
      this.abstand = this.passend * (this.ruhig || this.k < 1 ? 1 : 3);
      if (this.k < 1) this.lat = this.karteLat;
      else if (!this.ruhig) { this.fliegeZu(...this.start, this.passend); this.flug.dauer = 3.8; this.flug.bogen = 0; this.ruheAb = 6; }
    } else if (vorher !== this.passend) {
      const f = (this.passend - 1) / (vorher - 1), neu = a => 1 + (a - 1) * f;
      this.zielAbstand = neu(this.zielAbstand);
      this.abstand = neu(this.abstand);
      if (this.flug) { this.flug.a0 = neu(this.flug.a0); this.flug.a1 = neu(this.flug.a1); }
    }
    this.kamera();
  }

  /** Wie weit weg und wohin muss die Kamera schauen, damit die ganze flache Karte mitten im freien Platz liegt? Sie liegt
   *  schräg: Der Süden ist näher und darum breiter. */
  karteEinpassen() {
    const s = Math.sin(NEIGUNG_KARTE), c = Math.cos(NEIGUNG_KARTE), tx = TAN * this.b / this.h * this.freiX * .985, ty = TAN * this.freiY * .9;
    let schief = Infinity;
    for (let y = SUED; y < NORD; y += .01) {
      const d = Math.max(Math.PI / tx + (y - SUED) * s, (NORD - y) * (c / ty - s), (y - SUED) * (c / ty + s));
      const oben = (NORD - y) * c / (d + (NORD - y) * s), unten = (y - SUED) * c / (d - (y - SUED) * s);
      if (Math.abs(oben - unten) < schief) { schief = Math.abs(oben - unten); this.karteY = y; this.passendKarte = 1 + d; }
    }
    this.karteLat = millerZurueck(this.karteY) / GRAD;
  }

  /** Flache Karte: nicht über den Rand hinaus schieben */
  festhalten() {
    const d = this.abstand - 1, s = Math.sin(this.neigung), c = Math.cos(this.neigung), t = TAN * this.freiY;
    const seite = Math.max(Math.PI - d * TAN * this.b / this.h * this.freiX * .92, 0) / GRAD;
    const unten = SUED + t * d / (c + t * s) * .9, oben = NORD - t * d / (c - t * s) * .9;
    this.lon = MITTE + grenzen(rund(this.lon - MITTE), -seite, seite);
    this.lat = millerZurueck(unten < oben ? grenzen(miller(this.lat * GRAD), unten, oben) : this.karteY) / GRAD;
  }

  /** Die Kamera kreist um die Kugel oder schwebt über der Karte. Je näher, desto mehr rückt sie nach Süden und schaut schräg. */
  umlauf() {
    const d = this.abstand, { p, x, y: nord, n } = this.rahmen(this.lat, this.lon);
    const schraeg = NEIGUNG * weich(grenzen((5 - d) / 3.4, 0, 1));
    const w = this.neigung = misch(Math.max(NEIGUNG_KARTE, schraeg), schraeg, this.k);
    this.mass = grenzen(.3 + .28 * (d - 1), .4, 1);          // aus der Nähe alle Säulen gleichmässig kürzer
    const z = n.map((v, i) => v * Math.cos(w) - nord[i] * Math.sin(w));
    return { auge: p.map((v, i) => v + z[i] * (d - 1)), ziel: p, x, y: kreuz(z, x), z };
  }

  /** Mitfliegen: knapp hinter und über dem Kopf des Angriffs, Blick nach vorn. Die Kamera schwenkt dabei von der einen
   *  Seite der Bahn auf die andere und legt sich in die Kurve. */
  verfolger() {
    const r = this.ritt, seit = r.start === null ? 0 : (this.uhr - r.start) / r.dauer, t = grenzen(seit, 0, 1);
    const nachher = Math.max(seit - 1, 0) * r.dauer / HALT;      // nach dem Einschlag langsam weiter
    const scheitel = x => .004 + (.05 + .115 * r.w) * 4 * x * (1 - x) * misch(1.7, 1, this.k);
    const hinten = t - (.19 - .05 * weich(Math.min(nachher, 1))) / r.w, vorn = Math.min(t + .05 / r.w, 1);
    const schwenk = r.seite * (Math.cos(Math.PI * t) - nachher * .7), lage = r.seite * Math.sin(Math.PI * t);
    const ort = normiert(kreis(r.von, r.nach, r.w, hinten).map((v, i) => v + r.quer[i] * schwenk * .062));
    const auge = this.stelle(ort, scheitel(grenzen(hinten, 0, 1)) + .052);
    const ziel = this.stelle(kreis(r.von, r.nach, r.w, vorn), Math.max(scheitel(vorn) - .035, 0));
    const aussen = this.k > .9999 ? ort : normiert(this.stelle(ort, 1).map((v, i) => v - this.stelle(ort)[i]));
    const oben = aussen.map((v, i) => v - r.quer[i] * lage * .16);
    const z = normiert(auge.map((v, i) => v - ziel[i])), x = normiert(kreuz(oben, z));
    return { auge, ziel, x, y: kreuz(z, x), z };
  }

  kamera() {
    let k = this.umlauf(), nah = Math.max(this.abstand - 1.6 - 1.3 * (1 - this.k), .04), fern = this.abstand + 1.3 + 3.4 * (1 - this.k);
    this.tan = TAN;
    if (this.ritt) {
      const r = this.verfolger(), s = weich(this.ritt.nah), dreh = (a, b) => kreis(a, b, winkel(a, b), s);
      // Um die Kugel herum statt mitten hindurch. Über der flachen Karte geht es geradeaus. Der Blick wandert über den
      // Boden mit, so bleibt die Erde immer im Bild.
      const weg = (a, b) => {
        const l0 = Math.hypot(...a), l1 = Math.hypot(...b);
        return this.k > .5 ? dreh(a.map(v => v / l0), b.map(v => v / l1)).map(v => v * misch(l0, l1, s)) : a.map((v, i) => misch(v, b[i], s));
      };
      const auge = weg(k.auge, r.auge), ziel = weg(k.ziel, r.ziel);
      const z = normiert(auge.map((v, i) => v - ziel[i])), x = normiert(kreuz(dreh(k.y, r.y), z));
      k = { auge, x, y: kreuz(z, x), z };
      this.tan = misch(TAN, TAN_FLUG, s);
      nah = misch(nah, .012, Math.min(s * 3, 1));
      fern = Math.max(fern, 8);
    }
    const { auge, x, y, z } = k, f = 1 / this.tan, s = this.b / this.h;
    const sicht = [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -skalar(x, auge), -skalar(y, auge), -skalar(z, auge), 1];
    // Bildmitte verschieben, damit die Kugel im freien Bereich zwischen den Spalten sitzt
    const mx = -2 * this.mitteX / this.b, my = 2 * this.mitteY / this.h;
    const bild = [f / s, 0, 0, 0, 0, f, 0, 0, mx, my, (fern + nah) / (nah - fern), -1, 0, 0, 2 * fern * nah / (nah - fern), 0];
    this.vp = mal(bild, sicht);
    this.auge = auge; this.hoehe = skalar(auge, auge) - 1; this.x = x; this.y = y; this.z = z; this.mx = mx; this.my = my;
  }

  /** Mond und Planeten im Bild: Mitte (-1 bis 1), Radius (1 = halbe Bildhöhe), wohin Norden zeigt, wie gut zu sehen. Rund um den Globus stehen sie wie auf
   *  einem Ring hinter der Erde. Beim Mitfliegen schaut man zum Horizont: Dort stehen sie fest am Himmel. */
  koerperSuchen(ms, stern) {
    if (Math.abs(ms - this.planetenZeit) > 6e5) { this.planeten = planeten(ms); this.planetenZeit = ms; }
    const ritt = this.ritt ? weich(grenzen(this.ritt.nah, 0, 1)) : 0, sicht = grenzen((this.k - .8) / .2, 0, 1) * Math.abs(1 - 2 * ritt), seite = this.b / this.h;
    const [zx, zy, zz] = this.z, laenge = Math.atan2(-zx, -zz) / GRAD, hoch = Math.asin(grenzen(-zy, -1, 1)) / GRAD, { links = 0, rechts = 0 } = this.frei || {};
    this.koerper = [];
    if (sicht > .01) for (const p of this.planeten) {
      let x, y, nord = [0, 1], r = p.gross * TAN / this.tan;
      if (ritt < .5) {
        x = Math.tan(-ZUG * rund((p.platz - stern) / GRAD - laenge) * GRAD);
        y = Math.tan((p.hoch - .06 * (hoch + 47)) * GRAD);
      } else {
        const o = amHimmel(sternort(p.platz, p.dek), stern), tief = -skalar(o, this.z);
        if (tief < .1) continue;
        x = skalar(o, this.x) / tief; y = skalar(o, this.y) / tief;
        const n = [this.x[1] + x * zy, this.y[1] + y * zy], l = Math.hypot(...n) || 1;
        nord = n.map(v => v / l);
        r *= 1.7;
      }
      x = x / this.tan / seite - this.mx; y = y / this.tan - this.my;
      const rand = p.name === 'Saturn' ? 2.35 : 1.6, mitte = (x + 1) / 2 * this.b, weit = r * this.h / 2 * (rand > 2 ? 2.2 : 1);
      // Unter den Spalten verschwinden sie, sonst stünden sie hinter der Schrift
      const platz = Math.min(links ? mitte - links : Infinity, rechts ? this.b - rechts - mitte : Infinity), klar = sicht * grenzen(platz / weit / 1.2 + .17, 0, 1);
      if (klar > .01 && Math.abs(x) < 1 + r * rand / seite && Math.abs(y) < 1 + r * rand) this.koerper.push({ p, x, y, r, rand, nord, sicht: klar });
    }
  }

  /** Was steht am Himmel unter dem Bildpunkt? Mond, Planet oder Nebel aus himmel.js */
  himmelBei(px, py) {
    if (this.stufe < 1) return null;
    const x = px / this.b * 2 - 1, y = 1 - py / this.h * 2, seite = this.b / this.h;
    const k = this.koerper.find(k => k.sicht > .5 && Math.hypot((x - k.x) * seite, y - k.y) < Math.max(k.r * (k.rand > 2 ? 1.7 : 1.1), 24 / this.h));
    if (k) return k.p;
    const stern = sternzeit(Date.now()), sx = this.tan * seite;
    const v = normiert([0, 1, 2].map(i => this.x[i] * (x + this.mx) * sx + this.y[i] * (y + this.my) * this.tan - this.z[i]));
    return NEBEL.find(n => winkel(v, amHimmel(n.r, stern)) < n.gross * .55) || null;
  }

  /** Bildpunkt (CSS-Pixel) zu einer Richtung. vorn = im Blickfeld und nicht von der Kugel verdeckt. */
  projiziere(o, r = 1) {
    const p = this.stelle(o, r - 1), m = this.vp;
    const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
    const x = (m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w, y = (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w;
    const punkt = { x: (x + 1) / 2 * this.b, y: (1 - y) / 2 * this.h, vorn: w > 0, sicht: 1 };
    if (this.k < .9999) {
      punkt.vorn &&= this.k < .3 && o[1] > -.866 && o[1] < .9962;
      return punkt;
    }
    const v = [p[0] - this.auge[0], p[1] - this.auge[1], p[2] - this.auge[2]];
    const a = skalar(v, v), b = skalar(this.auge, v), disk = b * b - a * this.hoehe;
    punkt.vorn &&= disk <= 0 || (-b - Math.sqrt(disk)) / a > .998;
    punkt.sicht = -skalar(o, v) / Math.sqrt(a);
    return punkt;
  }

  /** Was liegt unter dem Bildpunkt? */
  treffer(px, py) {
    const nx = (px / this.b * 2 - 1 + this.mx) * this.tan * this.b / this.h, ny = (1 - py / this.h * 2 + this.my) * this.tan;
    const v = [0, 1, 2].map(i => this.x[i] * nx + this.y[i] * ny - this.z[i]);
    let lat, lon;
    if (this.k > .9999) {
      const a = skalar(v, v), b = skalar(this.auge, v), disk = b * b - a * this.hoehe;
      if (disk < 0) return null;
      const t = (-b - Math.sqrt(disk)) / a, p = this.auge.map((x, i) => x + t * v[i]);
      lat = Math.asin(grenzen(p[1], -1, 1)) / GRAD; lon = Math.atan2(p[0], p[2]) / GRAD;
    } else {
      const t = (1 - skalar(this.auge, VORN0)) / skalar(v, VORN0);
      if (this.k > .001 || !(t > 0)) return null;
      const p = this.auge.map((x, i) => x + t * v[i]), l = skalar(p, OST0);
      if (Math.abs(l) > Math.PI || p[1] < SUED || p[1] > NORD) return null;
      lat = millerZurueck(p[1]) / GRAD; lon = rund(l / GRAD + MITTE);
    }
    const spalte = Math.min(Math.floor((lon + 180) / 360 * RB), RB - 1), zeile = Math.min(Math.floor((90 - lat) / 180 * RH), RH - 1);
    return { lat, lon, land: this.welt.raster[zeile * RB + spalte] };
  }

  /** Nächste Säule im Umkreis von `weite` Pixeln, sonst -1 */
  saeuleBei(px, py, weite = 9) {
    if (!this.saeulenAn || this.ritt) return -1;
    let beste = -1, nah = weite;
    const hoch = this.mass * misch(1.5, 1, this.k);
    for (let i = 0, p = 0; p < this.saeulen.length; i++, p += SAEULE_WERTE) {
      if (!this.saeulen[p + 4]) continue;
      const o = [this.saeulen[p], this.saeulen[p + 1], this.saeulen[p + 2]];
      if (this.k > .9999 && skalar(o, this.auge) < 1) continue;      // hinter dem Horizont
      const a = this.projiziere(o), b = this.projiziere(o, 1 + this.saeulen[p + 4] * hoch);
      const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy;
      const t = l ? grenzen(((px - a.x) * dx + (py - a.y) * dy) / l, 0, 1) : 0;
      const ab = Math.hypot(px - a.x - t * dx, py - a.y - t * dy);
      if (ab < nah) { nah = ab; beste = i; }
    }
    return beste;
  }

  /** gemach: Faktor für die Flugdauer, grösser ist ruhiger */
  fliegeZu(lat, lon, abstand, gemach = 1) {
    // Auf der flachen Karte nie über den Rand hinweg, sonst auf dem kürzeren Weg
    const dLon = this.zielK < 1 && this.k < 1 ? rund(lon - MITTE) - rund(this.lon - MITTE) : rund(lon - this.lon);
    this.vLat = this.vLon = this.tempo = 0;          // sonst gleitet die Kamera nach der Landung mit der alten Drehung weiter
    const weg = Math.hypot(dLon * Math.cos(lat * GRAD), lat - this.lat);
    this.flug = { lat0: this.lat, lon0: this.lon, dLat: grenzen(lat, -80, 80) - this.lat, dLon, a0: this.abstand, a1: abstand ?? this.passend,
      t: 0, dauer: (.7 + weg / 130) * gemach, bogen: Math.min(weg / 180, .5) };
    this.zielAbstand = this.flug.a1;
    this.ruheAb = this.uhrEcht + 12;
  }

  zoomen(faktor) {
    if (this.ritt) { this.rittEnde(); return; }
    this.flug = null;
    this.zielAbstand = 1 + grenzen((this.zielAbstand - 1) * faktor, .22, (this.passend - 1) * (this.k < .5 ? 1.04 : 1.5));
    this.ruheAb = this.uhrEcht + 8;
  }

  schieben(dLon, dLat) {
    if (this.ritt) { this.rittEnde(); return; }
    this.flug = null;
    this.vLon = dLon; this.vLat = dLat;
    this.ruheAb = this.uhrEcht + 8;
  }

  bedienung() {
    const f = this.flaeche, ort = e => { const r = f.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const abstandZweier = () => { const [a, b] = [...this.zeiger.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    f.addEventListener('pointerdown', e => {
      if (e.button) return;
      f.setPointerCapture(e.pointerId);
      this.zeiger.set(e.pointerId, ort(e));
      if (this.zeiger.size === 1) { this.weg = 0; this.vLat = this.vLon = 0; if (!this.rolle) this.flug = null; }
      if (this.zeiger.size === 2) { this.griff = abstandZweier(); this.weg = 99; }
      if (this.ritt) { this.rittEnde(); this.weg = 99; }      // wer beim Mitfliegen klickt, will aussteigen und kein Land wählen
      this.maus = null;
      f.classList.add('greift');
    });
    f.addEventListener('pointermove', e => {
      const alt = this.zeiger.get(e.pointerId), neu = ort(e);
      if (!alt) {
        if (e.pointerType === 'mouse') { this.maus = neu; this.ruheAb = Math.max(this.ruheAb, this.uhrEcht + 3); }   // wer zeigt, will lesen
        return;
      }
      this.zeiger.set(e.pointerId, neu);
      if (this.zeiger.size === 2) {
        const g = abstandZweier();
        this.zoomen(this.griff / Math.max(g, 1));
        this.griff = g;
        return;
      }
      const dx = neu.x - alt.x, dy = neu.y - alt.y;
      this.weg += Math.abs(dx) + Math.abs(dy);
      if (this.weg < 5 || this.ritt || this.rolle) return;
      const jePixel = 2 * TAN * (this.abstand - 1) / this.h / GRAD;      // Grad auf der Kugel je Pixel
      let dLon, dLat = dy * jePixel / Math.cos(this.neigung);
      if (this.k < .5) {
        dLon = -dx * jePixel;
        dLat = millerZurueck(miller(this.lat * GRAD) + dLat * GRAD) / GRAD - this.lat;
      } else dLon = -dx * jePixel / Math.max(Math.cos(this.lat * GRAD), .25);
      this.lon += dLon;
      this.lat = grenzen(this.lat + dLat, -85, 85);
      const jetzt = performance.now(), dt = Math.max(jetzt - (this.griffZeit || 0), 4) / 1000;
      this.vLon = .6 * this.vLon + .4 * grenzen(dLon / dt, -240, 240);
      this.vLat = .6 * this.vLat + .4 * grenzen(dLat / dt, -160, 160);
      this.griffZeit = jetzt;
      this.ruheAb = this.uhrEcht + 8;
    });
    const los = e => {
      if (!this.zeiger.delete(e.pointerId)) return;
      if (!this.zeiger.size) f.classList.remove('greift');
      if (performance.now() - (this.griffZeit || 0) > 80 || this.ruhig) this.vLat = this.vLon = 0;
      if (e.type === 'pointerup' && this.weg < 5) this.beiKlick(ort(e), e.pointerType);
    };
    f.addEventListener('pointerup', los);
    f.addEventListener('pointercancel', los);
    f.addEventListener('pointerleave', () => { this.maus = null; });
    f.addEventListener('wheel', e => {
      e.preventDefault();
      this.zoomen(Math.exp(grenzen(e.deltaY * (e.deltaMode ? 33 : 1), -240, 240) * .0016));
    }, { passive: false });
  }

  bewegen(dt) {
    if (this.rolle) {
      this.rolle.t = this.ruhig ? 1 : Math.min(this.rolle.t + dt / 2.6, 1);
      this.k = misch(this.rolle.von, this.zielK, weich(weich(this.rolle.t)));
      if (this.rolle.t === 1) { this.k = this.zielK; this.rolle = null; }
    }
    if (this.flug) {
      const f = this.flug;
      f.t = this.ruhig ? 1 : Math.min(f.t + dt / f.dauer, 1);
      const s = weich(f.t);
      this.lat = f.lat0 + f.dLat * s;
      this.lon = f.lon0 + f.dLon * s;
      this.abstand = f.a0 + (f.a1 - f.a0) * s + Math.sin(Math.PI * s) * f.bogen;
      if (f.t === 1) this.flug = null;
    } else {
      this.abstand += (this.zielAbstand - this.abstand) * (1 - Math.exp(-dt * 9));
      if (!this.zeiger.size) {
        this.lon += this.vLon * dt;
        this.lat = grenzen(this.lat + this.vLat * dt, -85, 85);
        const bremse = Math.exp(-dt * 3.2);
        this.vLon *= bremse; this.vLat *= bremse;
        const ruhe = this.drehen && !this.ruhig && this.laeuft && this.landwahl < 0 && !this.zielGruppe && this.uhrEcht > this.ruheAb && !this.ritt && this.k === 1;
        this.tempo = (this.tempo || 0) + ((ruhe ? 1.6 : 0) - (this.tempo || 0)) * Math.min(dt * 1.2, 1);
        this.lon += this.tempo * dt;
      }
      if (this.k < .01) this.festhalten();
    }
    this.lon = rund(this.lon);
    if (this.ritt) this.reiten(dt);
  }

  // ----- Mitfliegen -----

  /** Mit einem Angriff mitfliegen: hinter den Start, los, bis zum Einschlag, dann zurück in den Umlauf. art: wie bei feuern */
  mitfliegen(von, nach, klasse, art, fertig) {
    const w = winkel(von, nach);
    if (w < .05 || this.rolle) return false;
    if (this.k < 1) {                     // flache Karte: nicht über den Rand hinaus, dort ginge es nicht weiter
      const l = n => Math.atan2(skalar(n, OST0), skalar(n, VORN0));
      if (Math.abs(l(von) + rund((l(nach) - l(von)) / GRAD) * GRAD) > Math.PI) return false;
    }
    this.flug = null;
    this.vLat = this.vLon = 0;
    this.ritt = { von, nach, w, klasse, art, fertig, quer: normiert(kreuz(von, nach)), seite: Math.random() < .5 ? -1 : 1, dauer: 4.6 + 2.7 * w,
      zeit: 0, nah: 0, start: null, umgesetzt: false, aus: false };
    return true;
  }

  /** Aussteigen: Die Kamera kehrt zügig in den Umlauf zurück, der Angriff fliegt allein weiter. */
  rittEnde() { if (this.ritt) this.ritt.aus = true; }

  /** Wie weit es bis zum Einschlag noch ist, in Kilometern (nur für die Anzeige) */
  get rest() {
    const r = this.ritt;
    return r ? 6371 * r.w * (r.start === null ? 1 : 1 - grenzen((this.uhr - r.start) / r.dauer, 0, 1)) : 0;
  }

  reiten(dt) {
    const r = this.ritt, ende = ANFLUG * .85 + r.dauer + HALT;
    if (this.laeuft) r.zeit += dt;
    if (r.start === null && !r.aus && r.zeit >= ANFLUG * .85) {
      r.start = this.uhr;
      this.feuern(r.von, r.nach, r.klasse, r.dauer, 1.6, 1, r.art);
    }
    if (r.aus) r.nah -= this.ruhig ? 1 : dt / 1.2;
    else r.nah = Math.min(r.zeit / ANFLUG, 1) - Math.max(r.zeit - ende, 0) / ABFLUG;
    if (r.nah >= 1 && !r.umgesetzt) {      // ungesehen: Der Umlauf wartet schon über dem Ziel
      r.umgesetzt = true;
      this.lat = Math.asin(grenzen(r.nach[1], -1, 1)) / GRAD;
      this.lon = Math.atan2(r.nach[0], r.nach[2]) / GRAD;
      this.abstand = this.zielAbstand = this.passend;
    }
    this.ruheAb = this.uhrEcht + 6;
    if (r.nah > 0 || r.zeit < .1) return;
    this.ritt = null;
    r.fertig?.();
  }

  // ----- Zeichnen -----

  dichteBei(guete) { return Math.min(window.devicePixelRatio || 1, GUETE[guete][0]); }

  /** Bilder kommen langsam? Erst nachmessen, ob es am Zeichnen liegt: Ein verdecktes Fenster bekommt auch weniger Bilder,
   *  und neben einem Spiel wartet der Globus, egal wie einfach er zeichnet. Liegt es an ihm, wird er Schritt für Schritt
   *  einfacher, statt zu ruckeln. Nach einer Minute versucht er es wieder schöner. Klappt das nicht, dauert es bis zum
   *  nächsten Versuch jedes Mal doppelt so lang. */
  messen(roh, beginn) {
    this.lahm = roh > .021 && roh < .5 ? this.lahm + 1 : Math.max(this.lahm - 1, 0);
    const hinauf = this.lahm < 30 && this.guete > this.beste && this.uhrEcht > this.hinaufAb;
    if (!hinauf && this.lahm < 30 || this.uhrEcht < 5 || document.hidden) return;
    const gl = this.gl, wert = new Uint8Array(4), warten = () => { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, wert); return performance.now(); };
    const fertig = warten();                                         // wartet, bis das Bild fertig ist
    this.messungen.push(fertig - beginn - (warten() - fertig));      // ohne die Zeit, die das Warten allein schon braucht
    if (this.messungen.length < 8) return;
    const mitte = this.messungen.sort((a, b) => a - b)[4];
    this.messungen = [];
    this.lahm = -600;      // danach zehn Sekunden Ruhe
    const richtung = hinauf ? mitte < 6 ? -1 : 0 : mitte > 14 ? 1 : 0;
    if (richtung > 0 && this.hinaufSeit && this.uhrEcht - this.hinaufSeit < 60) this.geduld = Math.min(this.geduld * 2, 3600);
    if (hinauf || richtung) this.hinaufAb = this.uhrEcht + this.geduld;
    if (!richtung) return;
    // Überspringen, was auf diesem Bildschirm gleich aussähe
    const gleich = (a, b) => this.dichteBei(a) === this.dichteBei(b) && GUETE[a][1] === GUETE[b][1];
    let neu = this.guete + richtung;
    while (GUETE[neu] && gleich(neu, this.guete)) neu += richtung;
    while (neu > this.beste && GUETE[neu] && gleich(neu - 1, neu)) neu--;
    if (!GUETE[neu]) return;
    if (richtung < 0) this.hinaufSeit = this.uhrEcht;
    this.guete = neu;
    this.lahm = 0;
    this.groesse();
  }

  zeichnen(jetzt) {
    if (this.verloren || !this.b) return;
    const beginn = performance.now(), roh = (jetzt - this.letzte) / 1000, dt = grenzen(roh, 0, .1);
    this.letzte = jetzt;
    this.uhrEcht += dt;
    if (this.laeuft) this.uhr += dt;
    if (this.uhr > 2000) {                // Gleitkommazahlen im Grafikchip bleiben nur bei kleinen Werten genau
      for (let i = 6; i < this.bogen.length; i += BOGEN_WERTE) this.bogen[i] -= 2000;
      for (let i = 6; i < this.einschlaege.length; i += EINSCHLAG_WERTE) this.einschlaege[i] -= 2000;
      for (const e of this.unterwegs) e.zeit -= 2000;
      this.betrieb.clear();
      if (this.ritt?.start != null) this.ritt.start -= 2000;
      this.uhr -= 2000;
      this.neueBoegen = true;
    }
    this.misch = this.ruhig ? 1 : Math.min(this.misch + dt / .8, 1);
    if (this.saeulen.length) this.wachsen = this.ruhig ? 1 : Math.min(this.wachsen + dt / 1.6, 1);
    const zu = Math.min(dt * 8, 1);
    this.gradWahl += ((this.zielWahl || 0) - this.gradWahl) * zu;
    this.gradZeiger += ((this.markeZeiger ? 1 : 0) - this.gradZeiger) * zu;
    this.gradGruppe += ((this.zielGruppe && !this.zielWahl ? 1 : 0) - this.gradGruppe) * zu;      // ein einzelnes Land geht vor
    this.bewegen(dt);
    this.ankommen(this.laeuft ? dt : 0);
    this.kamera();

    const gl = this.gl, px = this.dichte, strich = px * this.strich, ms = Date.now(), licht = sonne(ms), stern = sternzeit(ms), leuchten = this.licht && this.stufe > 0;
    const halb = [this.flaeche.width / 2, this.flaeche.height / 2], einfach = this.stufe > 0 ? 0 : 1;
    if (leuchten) this.licht.anfang();
    gl.viewport(0, 0, this.flaeche.width, this.flaeche.height);
    gl.clearColor(...this.grund, 1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    /** Programm wählen und setzen, was alle brauchen. Was ein Programm nicht kennt, übergeht WebGL von selbst. */
    const nimm = p => {
      gl.useProgram(p.p);
      gl.bindVertexArray(p.v);
      gl.uniformMatrix4fv(p.u.uVP, false, this.vp);
      gl.uniform1f(p.u.uK, this.k);
      gl.uniform3fv(p.u.uVorn0, VORN0);
      gl.uniform3fv(p.u.uOst0, OST0);
      gl.uniform2fv(p.u.uPixel, halb);
      gl.uniform3fv(p.u.uAuge, this.auge);
      gl.uniform3fv(p.u.uSonne, licht);
      gl.uniform1f(p.u.uZeit, this.uhr);
      gl.uniform1f(p.u.uRuhig, this.ruhig ? 1 : 0);
      gl.uniform1f(p.u.uEinfach, einfach);
      if (p.u.uFarben) gl.uniform3fv(p.u.uFarben, this.farben);
      return p.u;
    };
    let u;

    // Himmel hinter der Kugel
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    const sx = this.tan * this.b / this.h, blick = u => {      // woraus die Shader zu jedem Bildpunkt die Blickrichtung rechnen
      gl.uniform3fv(u.uRechts, this.x.map(v => v * sx));
      gl.uniform3fv(u.uOben, this.y.map(v => v * this.tan));
      gl.uniform3fv(u.uVorn, [0, 1, 2].map(i => this.x[i] * this.mx * sx + this.y[i] * this.my * this.tan - this.z[i]));
      gl.uniform1f(u.uLuft, grenzen((this.k - .8) / .2, 0, 1));
    };
    u = nimm(this.himmel);
    blick(u);
    gl.uniform3fv(u.uGrund, this.grund);
    gl.uniform3fv(u.uKern, amHimmel(MILCH[0], stern));
    gl.uniform3fv(u.uPol, amHimmel(MILCH[2], stern));
    gl.uniform1i(u.uMilch, 4);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (!einfach) {
      u = nimm(this.sterne);
      gl.uniform2f(u.uDrehung, Math.cos(stern), Math.sin(stern));
      gl.uniform1f(u.uDichte, Math.max(strich, px));
      gl.drawArrays(gl.POINTS, 0, this.sterne.n);
      u = nimm(this.nebel);
      gl.uniform2f(u.uDrehung, Math.cos(stern), Math.sin(stern));
      gl.uniform1f(u.uSicht, 1);
      for (const n of NEBEL) {
        gl.uniform1i(u.uArt, n.art);
        gl.uniform3fv(u.uOrt, n.r);
        gl.uniform3f(u.uForm, n.gross, n.form, n.lage);
        gl.uniform3fv(u.uTon, n.ton);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      this.koerperSuchen(ms, stern);
      u = nimm(this.planet);
      blick(u);
      for (const { p, x, y, r, rand, nord, sicht } of this.koerper) {
        gl.uniform1i(u.uArt, p.art);
        gl.uniform4f(u.uOrt, x, y, r * rand * this.h / this.b, r * rand);
        gl.uniform1f(u.uRand, rand);
        gl.uniform2fv(u.uNord, nord);
        gl.uniform3fv(u.uLicht, p.licht);
        gl.uniform3fv(u.uAchse, p.pol);
        gl.uniform1f(u.uDreh, p.name === 'Mond' ? 0 : x);      // beim Drehen des Globus zeigen sie eine etwas andere Seite. Der Mond nie
        gl.uniform1f(u.uPunkt, .8 / (r * halb[1]));
        gl.uniform1f(u.uSicht, sicht);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }

    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    this.glutHochladen();
    u = nimm(this.kugel);
    ['uLand', 'uIndex', 'uLichter', 'uHitze'].forEach((name, i) => gl.uniform1i(u[name], i));
    gl.uniform1f(u.uLichtAn, this.welt.lichter ? 1 : 0);
    gl.uniform2i(u.uMarke, this.markeLand, this.markeZeiger);
    gl.uniform2f(u.uMarkeGrad, this.gradWahl, this.gradZeiger);
    gl.uniform1uiv(u.uGruppe, this.gruppe);
    gl.uniform1f(u.uGruppeGrad, this.gradGruppe);
    gl.drawElements(gl.TRIANGLES, this.kugel.n, gl.UNSIGNED_SHORT, 0);

    gl.depthMask(false);
    gl.enable(gl.BLEND);
    u = nimm(this.linien);
    gl.uniform1f(u.uDichte, px);
    gl.uniform3f(u.uUmriss, this.heimat, this.markeLand, this.markeZeiger);
    gl.uniform3f(u.uUmrissGrad, .34 + .95 * this.puls, .75 * this.gradWahl, .45 * this.gradZeiger);
    gl.uniform1uiv(u.uGruppe, this.gruppe);
    gl.uniform1f(u.uGruppeGrad, .5 * this.gradGruppe);
    if (this.k > .9999 || this.k < .0001) gl.disable(gl.DEPTH_TEST);      // die Linien liegen genau auf dem Boden. Was hinten liegt, lässt der Shader weg
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.linien.n);
    gl.enable(gl.DEPTH_TEST);

    if (this.neueBoegen) {
      this.neueBoegen = false;
      for (const [puffer, werte] of [[this.pBogen, this.bogen], [this.pEinschlag, this.einschlaege]]) {
        gl.bindBuffer(gl.ARRAY_BUFFER, puffer);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, werte);
      }
    }
    // Aus der Nähe kleinere Einschläge, sonst verdecken sie ganze Länder. Beim Mitfliegen fest.
    const fern = (this.abstand - 1) / (this.passend - 1), ritt = this.ritt ? weich(grenzen(this.ritt.nah, 0, 1)) : 0;
    const nahe = misch(grenzen(fern, .16, 1) ** .75 * misch(1.7, 1, this.k), .62, ritt);
    u = nimm(this.wellen);
    gl.uniform1f(u.uNahe, nahe);
    gl.uniform1f(u.uNachgluehen, this.lebhaft ? 8 : 4);
    gl.drawElementsInstanced(gl.TRIANGLES, this.wellen.n, gl.UNSIGNED_SHORT, 0, MAX_EINSCHLAG);

    if (this.saeulenAn) {
      u = nimm(this.saeule);
      gl.uniform1f(u.uMisch, weich(this.misch));
      gl.uniform1f(u.uWachsen, (1 - (1 - this.wachsen) ** 3) * this.mass);
      gl.uniform1f(u.uBreite, (.62 + .34 * Math.sqrt(grenzen(1 / fern, .8, 4))) * strich + .4);
      gl.uniform1f(u.uLandwahl, this.landwahl);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.saeulen.length / SAEULE_WERTE);
    }

    u = nimm(this.punkte);
    gl.uniform1f(u.uWeltPixel, misch(2 * TAN * (this.abstand - .8) / this.h * this.strich, .0006, ritt));
    gl.uniform1f(u.uNachgluehen, this.lebhaft ? 20 : 9);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, MAX_BOGEN);

    u = nimm(this.strahlen);
    gl.uniform1f(u.uBreite, 22 * strich);
    gl.uniform1f(u.uNahe, nahe);
    if (!this.ruhig) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, MAX_EINSCHLAG);

    const nahPixel = ritt * halb[1] / this.tan;      // beim Mitfliegen sind nahe Bahnen dick und ferne dünn, sonst überall gleich
    // Flache Karte: zweimal, damit Bahnen über den Rand auf der anderen Seite wieder auftauchen
    for (let kopie = 0; kopie < (this.k > .9999 ? 1 : 2); kopie++) {
      u = nimm(this.boegen);
      gl.uniform1f(u.uKopie, kopie);
      gl.uniform1f(u.uBreite, misch(4.4, 2.4, ritt) * strich);
      gl.uniform1f(u.uDicke, .0017 * nahPixel);
      gl.uniform1f(u.uSpur, this.lebhaft ? 1.5 : 1);
      gl.uniform1f(u.uNach, this.ruhig ? 0 : this.lebhaft ? 5 : 2.2);
      gl.uniform1f(u.uNachHell, this.lebhaft ? .30 : .20);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (SCHRITTE + 1) * 2, MAX_BOGEN);
      if (this.ruhig) continue;
      u = nimm(this.koepfe);
      gl.uniform1f(u.uKopie, kopie);
      gl.uniform1f(u.uGroesse, misch(9, 5, ritt) * strich);
      gl.uniform1f(u.uDicke, .0088 * nahPixel);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, MAX_BOGEN);
    }
    if (!this.ruhig) {
      u = nimm(this.spritzer);
      gl.uniform1f(u.uBreite, 1.1 * strich + .5);
      gl.uniform1f(u.uNahe, nahe);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, MAX_EINSCHLAG * FUNKEN);
    }
    if (leuchten) this.licht.ende(.62);
    gl.bindVertexArray(null);
    this.messen(roh, beginn);
    this.beiBewegung(this.maus);
  }

  /** Viele Treffer kurz nacheinander sättigen, sonst wäre Deutschland nur noch ein weisser Fleck */
  glutHochladen() {
    const gl = this.gl, aus = this.glut ||= new Float32Array(1024);
    for (let i = 0; i < 1024; i += 4) {
      const m = Math.max(this.hitze[i], this.hitze[i + 1], this.hitze[i + 2]), f = m > 0 ? (1 - Math.exp(-m)) / m : 0;
      aus[i] = this.hitze[i] * f; aus[i + 1] = this.hitze[i + 1] * f; aus[i + 2] = this.hitze[i + 2] * f;
    }
    gl.activeTexture(gl.TEXTURE3);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RGBA, gl.FLOAT, aus);
  }
}
