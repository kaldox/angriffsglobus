// Was am Himmel steht: Sonne, Mond und Planeten, die hellsten Sterne, einige Nebel und Galaxien. Alles wird hier gerechnet
// oder steht in den Tabellen, nichts davon wird geladen.
// Achsen am Himmel (J2000): x zum Frühlingspunkt, z zum Himmelsnordpol. Rektaszension = Länge am Himmel, Deklination = Breite.

const GRAD = Math.PI / 180, STUNDE = 15 * GRAD, AE = 149597870.7;      // AE: Abstand Erde–Sonne in Kilometern
const SCHIEFE = 23.4393 * GRAD;      // so schräg steht die Erdachse zur Bahn

const skalar = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const kreuz = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normiert = a => { const l = Math.hypot(...a); return a.map(v => v / l); };
const misch = (a, b, s) => a + (b - a) * s;
/** Richtung am Himmel zu Rektaszension und Deklination, im Bogenmass */
export const sternort = (ra, dek) => [Math.cos(dek) * Math.cos(ra), Math.cos(dek) * Math.sin(ra), Math.sin(dek)];
const zumAequator = ([x, y, z]) => [x, y * Math.cos(SCHIEFE) - z * Math.sin(SCHIEFE), y * Math.sin(SCHIEFE) + z * Math.cos(SCHIEFE)];

// ---------- Erde und Sonne ----------

/** Wie weit sich die Erde gegenüber den Sternen gedreht hat, im Bogenmass */
export const sternzeit = ms => (18.697374558 + 24.06570982441908 * (ms / 864e5 - 10957.5)) * STUNDE % (2 * Math.PI);

/** Richtung am Himmel zu einer Richtung ab Erdmitte, in den Achsen des Globus. s: Sternzeit */
export const amHimmel = (e, s) => { const c = Math.cos(s), i = Math.sin(s); return [e[1] * c - e[0] * i, e[2], e[0] * c + e[1] * i]; };

/** Wo die Sonne steht. Für die Tag-Nacht-Grenze genau genug (Fehler unter einem halben Grad). */
function sonneAmHimmel(ms) {
  const t = ms / 864e5 - 10957.5, g = (357.529 + .98560028 * t) * GRAD;
  const l = (280.459 + .98564736 * t + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * GRAD;
  return zumAequator([Math.cos(l), Math.sin(l), 0]);
}
export const sonne = ms => amHimmel(sonneAmHimmel(ms), sternzeit(ms));

// ---------- Mond und Planeten ----------

// Bahnen der Planeten nach JPL, Näherung für 1800 bis 2050: Halbachse (AE), Exzentrizität, Neigung, mittlere Länge und um wie viel sie
// in 100 Jahren wächst, Länge des sonnennächsten Punkts, Länge des Knotens (alles in Grad)
const ERDE = [1.00000261, .01671123, 0, 100.46457166, 35999.37244981, 102.93768193, 0];
const BAHNEN = {
  Merkur: [.38709927, .20563593, 7.00497902, 252.2503235, 149472.67411175, 77.45779628, 48.33076593],
  Venus: [.72333566, .00677672, 3.39467605, 181.9790995, 58517.81538729, 131.60246718, 76.67984255],
  Mars: [1.52371034, .0933941, 1.84969142, -4.55343205, 19140.30268499, -23.94362959, 49.55953891],
  Jupiter: [5.202887, .04838624, 1.30439695, 34.39644051, 3034.74612775, 14.72847983, 100.47390909],
  Saturn: [9.53667594, .05386179, 2.48599187, 49.95424423, 1222.49362201, 92.59887831, 113.66242448],
  Uranus: [19.18916464, .04725744, .77263783, 313.23810451, 428.48202785, 170.9542763, 74.01692503],
  Neptun: [30.06992276, .00859048, 1.77004347, -55.12002969, 218.45945325, 44.96476227, 131.78422574],
};
// So stehen sie im Bild. gross: Radius als Anteil der halben Bildhöhe. hoch: wie viele Grad über oder unter der Blickmitte.
// achse: Neigung im Bild und zum Betrachter hin, in Grad. art: siehe KOERPER in shader.js
const IM_BILD = {
  Merkur: { art: 0, gross: .021, hoch: 4, achse: [2, 0] }, Venus: { art: 1, gross: .036, hoch: -6, achse: [3, 0] },
  Mond: { art: 2, gross: .062, hoch: 8, achse: [0, 0] }, Mars: { art: 3, gross: .032, hoch: 7, achse: [25, 12] },
  Jupiter: { art: 4, gross: .078, hoch: -6, achse: [7, 3] }, Saturn: { art: 5, gross: .054, hoch: 7, achse: [-21, 19] },
  Uranus: { art: 6, gross: .036, hoch: -7, achse: [82, 20] }, Neptun: { art: 7, gross: .034, hoch: -4, achse: [28, 15] },
};

/** Ort auf der Bahn, von der Sonne aus. t: Jahrhunderte seit dem Jahr 2000 */
function bahnort([a, e, neigung, laenge, tempo, naechster, knoten], t) {
  const m = (laenge + tempo * t - naechster) * GRAD, w = (naechster - knoten) * GRAD, o = knoten * GRAD, i = neigung * GRAD;
  let x = m + e * Math.sin(m);
  for (let n = 0; n < 6; n++) x -= (x - e * Math.sin(x) - m) / (1 - e * Math.cos(x));      // Keplers Gleichung
  const p = a * (Math.cos(x) - e), q = a * Math.sqrt(1 - e * e) * Math.sin(x);
  const u = Math.cos(w) * p - Math.sin(w) * q, v = Math.sin(w) * p + Math.cos(w) * q;
  return zumAequator([Math.cos(o) * u - Math.sin(o) * Math.cos(i) * v, Math.sin(o) * u + Math.cos(o) * Math.cos(i) * v, Math.sin(i) * v]);
}

/** Der Mond, von der Erde aus: Richtung und Entfernung (Fehler unter einem halben Grad und unter 1000 km) */
function mondort(t) {
  const d = t * 36525, sin = x => Math.sin(x * GRAD), cos = x => Math.cos(x * GRAD);
  const m = 134.963 + 13.064993 * d, s = 357.529 + .98560028 * d, e = 297.85 + 12.190749 * d, f = 93.272 + 13.22935 * d;
  const l = 218.316 + 13.176396 * d + 6.289 * sin(m) + 1.274 * sin(2 * e - m) + .658 * sin(2 * e) + .214 * sin(2 * m) - .186 * sin(s) - .114 * sin(2 * f);
  const b = 5.128 * sin(f) + .281 * sin(m + f) + .278 * sin(m - f) + .173 * sin(2 * e - f);
  const km = 385001 - 20905 * cos(m) - 3699 * cos(2 * e - m) - 2956 * cos(2 * e);
  return zumAequator([cos(b) * cos(l), cos(b) * sin(l), sin(b)]).map(v => v * km / AE);
}

/** Mond und Planeten zur Zeit ms. ra, dek: wo sie wirklich stehen. km: Entfernung. licht: woher sie beleuchtet sind (rechts, Norden,
 *  zu uns hin). platz: Rektaszension, wo sie auf dem Globus stehen. Die Reihenfolge stimmt, aber sie sind gleichmässig verteilt:
 *  Am wirklichen Ort stünden oft mehrere fast übereinander, und dazwischen wäre lange nichts. */
export function planeten(ms) {
  const t = (ms / 864e5 - 10957.5) / 36525, erde = bahnort(ERDE, t), sonnwaerts = sonneAmHimmel(ms);
  const orte = Object.entries(BAHNEN).map(([name, bahn]) => { const p = bahnort(bahn, t); return [name, p.map((v, i) => v - erde[i]), p.map(v => -v)]; });
  const alle = [['Mond', mondort(t), sonnwaerts], ...orte].map(([name, p, zurSonne]) => {
    const r = normiert(p), rechts = normiert(kreuz(r, [0, 0, 1])), s = normiert(zurSonne);
    const { achse: [quer, hin], ...bild } = IM_BILD[name], q = quer * GRAD, h = hin * GRAD;
    return { name, ...bild, pol: [-Math.sin(q) * Math.cos(h), Math.cos(q) * Math.cos(h), Math.sin(h)], km: Math.hypot(...p) * AE,
      ra: Math.atan2(r[1], r[0]), dek: Math.asin(r[2]), licht: [skalar(s, rechts), skalar(s, kreuz(rechts, r)), -skalar(s, r)] };
  }).sort((a, b) => a.ra - b.ra);
  const schritt = 2 * Math.PI / alle.length, summe = f => alle.reduce((s, p, i) => s + f(p.ra - i * schritt), 0);
  const start = Math.atan2(summe(Math.sin), summe(Math.cos));      // so rücken alle zusammen möglichst wenig
  alle.forEach((p, i) => { p.platz = start + i * schritt; });
  return alle;
}

// ---------- Sterne ----------

// Achsen der Milchstrasse am Himmel: zu ihrer Mitte, quer dazu, zu ihrem Nordpol
export const MILCH = [[-.0548755604, -.8734370902, -.4838350155], [.4941094279, -.44482963, .7469822445], [-.867666149, -.1980763734, .4559837762]];

// Die hellsten Sterne: Rektaszension (Stunden), Deklination (Grad), Helligkeit (kleiner = heller), Farbe (B−V, grösser = röter)
const HELLE = `6.752 -16.72 -1.46 0,6.399 -52.7 -.72 .15,14.66 -60.83 -.27 .71,14.261 19.18 -.05 1.23,18.616 38.78 .03 0,5.278 46 .08 .8,
5.242 -8.2 .12 -.03,7.655 5.22 .38 .42,1.629 -57.24 .46 -.16,5.92 7.41 .5 1.85,14.064 -60.37 .61 -.23,19.846 8.87 .77 .22,12.443 -63.1 .77 -.24,
4.599 16.51 .85 1.54,16.49 -26.43 .96 1.83,13.42 -11.16 1.04 -.23,7.755 28.03 1.14 1,22.961 -29.62 1.16 .09,20.69 45.28 1.25 .09,12.795 -59.69 1.25 -.23,
10.139 11.97 1.35 -.11,6.977 -28.97 1.5 -.21,7.577 31.89 1.58 .03,12.519 -57.11 1.63 1.59,17.56 -37.1 1.63 -.22,5.419 6.35 1.64 -.22,5.438 28.61 1.65 -.13,
9.22 -69.72 1.68 0,5.604 -1.2 1.7 -.19,22.137 -46.96 1.74 -.13,5.679 -1.94 1.77 -.21,12.9 55.96 1.77 -.02,8.159 -47.34 1.78 -.22,3.405 49.86 1.8 .48,
11.062 61.75 1.79 1.07,7.14 -26.39 1.84 .68,18.403 -34.38 1.85 -.03,13.792 49.31 1.86 -.19,8.375 -59.51 1.86 1.28,17.622 -43 1.87 .4,5.992 44.95 1.9 .03,
16.811 -69.03 1.92 1.44,6.629 16.4 1.93 0,20.427 -56.74 1.94 -.2,8.745 -54.71 1.96 .04,6.378 -17.96 1.98 -.23,9.46 -8.66 1.98 1.44,2.53 89.26 2.02 .6,
2.12 23.46 2 1.15,.726 -17.99 2.02 1.02,18.921 -26.3 2.02 -.22,13.399 54.93 2.04 .02,14.111 -36.37 2.06 1.01,1.162 35.62 2.05 1.58,.14 29.09 2.06 -.11,
17.582 12.56 2.07 .15,14.845 74.16 2.08 1.47,5.796 -9.67 2.09 -.17,10.333 19.84 2.08 1.15,11.818 14.57 2.11 .09,3.136 40.96 2.12 -.05,22.711 -46.88 2.15 1.6,
12.692 -48.96 2.17 -.01,9.285 -59.28 2.21 .18,9.133 -43.43 2.21 1.66,15.578 26.71 2.23 -.02,5.533 -.3 2.23 -.22,20.371 40.26 2.23 .68,.675 56.54 2.23 1.17,
17.943 51.49 2.23 1.52,8.06 -40 2.25 -.26,2.065 42.33 2.26 1.37,.153 59.15 2.27 .34,16.836 -34.29 2.29 1.15,14.699 -47.39 2.3 -.2,13.665 -53.47 2.3 -.22,
14.592 -42.16 2.31 -.19,16.006 -22.62 2.32 -.12,11.031 56.38 2.37 -.02,14.75 27.07 2.37 .97,.438 -42.31 2.39 1.09,21.736 9.88 2.39 1.53,17.708 -39.03 2.41 -.22,
23.063 28.08 2.42 1.67,11.897 53.69 2.44 0,7.402 -29.3 2.45 -.08,20.77 33.97 2.46 1.03,.945 60.72 2.47 -.15,23.079 15.21 2.49 -.04,9.369 -55.01 2.5 -.18,
13.926 -47.29 2.55 -.22,5.545 -17.82 2.58 .21,19.043 -29.88 2.59 .08,12.139 -50.72 2.6 -.12,15.283 -9.38 2.61 -.11,16.091 -19.81 2.62 -.07,5.661 -34.07 2.64 -.12,
1.43 60.24 2.68 .13,14.976 -43.13 2.68 -.22,10.78 -49.42 2.69 .9,18.35 -29.83 2.7 1.38,7.286 -37.1 2.7 1.62,14.848 -16.04 2.75 .15,13.343 -36.71 2.75 .04,
10.716 -64.39 2.76 -.22,12.252 -58.75 2.8 -.23,.429 -77.25 2.8 .62,18.466 -25.42 2.81 1.04,8.126 -24.3 2.81 .43,16.598 -28.22 2.82 -.25,.221 15.18 2.83 -.23,
17.422 -55.53 2.85 1.46,15.919 -63.43 2.85 .29,1.98 -61.57 2.86 .28,22.308 -60.26 2.86 1.39,19.75 45.13 2.87 -.03,3.791 24.11 2.87 -.09,2.971 -40.3 2.88 .14,
15.315 -68.68 2.89 0,15.981 -26.11 2.89 -.19,16.353 -25.59 2.89 .13,17.531 -49.88 2.95 -.17,18.097 -30.42 2.99 1,5.627 21.14 3 -.19,19.512 27.96 3.08 1.13,
18.761 -26.99 3.17 -.11,5.586 9.93 3.3 -.18,12.257 57.03 3.31 .08,19.116 -27.67 3.32 1.19,1.907 63.67 3.37 -.15,4.478 15.87 3.4 .18,4.477 19.18 3.53 1.01,
3.819 24.05 3.63 -.08,4.33 15.63 3.65 .99,3.748 24.11 3.7 -.11,4.382 17.54 3.76 .98,3.764 24.37 3.87 -.07,3.772 23.95 4.18 -.06,3.754 24.47 4.3 -.11`;

/** Die hellsten Sterne stehen richtig. Der schwache Rest ist Zierde: Echt ist an ihm nur, dass er entlang der Milchstrasse dichter
 *  ist. Immer derselbe Himmel. Je Stern: Richtung, Farbe, Helligkeit */
export function sterneBauen(anzahl) {
  let s = 20261222;
  const wuerfel = () => {
    s = s + 0x6D2B79F5 | 0;
    let t = Math.imul(s ^ s >>> 15, 1 | s);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
  const helle = HELLE.split(',').map(z => z.trim().split(' ').map(Number)), aus = new Float32Array(anzahl * 7);
  const stern = (i, r, w, hell) => aus.set([...r, misch(1, .70, w), misch(.80, .84, w), misch(.62, 1, w), hell], i * 7);
  helle.forEach(([ra, dek, m, bv], i) => stern(i, sternort(ra * STUNDE, dek * GRAD), Math.min(Math.max(.86 - bv * .55, 0), 1), .78 * 10 ** (-.15 * m)));
  for (let i = helle.length; i < anzahl; i++) {
    const l = 2 * Math.PI * wuerfel(), glocke = Math.sqrt(-2 * Math.log(1 - wuerfel())) * Math.cos(2 * Math.PI * wuerfel());
    const b = i % 5 < 3 ? glocke * .17 : Math.asin(2 * wuerfel() - 1), c = Math.cos(b);
    const g = [c * Math.cos(l), c * Math.sin(l), Math.sin(b)], w = wuerfel();
    stern(i, [0, 1, 2].map(j => g[0] * MILCH[0][j] + g[1] * MILCH[1][j] + g[2] * MILCH[2][j]), w, .3 * wuerfel() ** 5);
  }
  return aus;
}

// ---------- Nebel und Galaxien ----------

/** Am richtigen Ort. gross: Radius in Grad, die kleinen etwas vergrössert. form: Länge zu Breite. lage: Drehung gegen Norden, in Grad */
export const NEBEL = [
  ['Andromeda', 'Galaxie, 2.5 Mio. Lichtjahre entfernt', .712, 41.27, 2.6, 3.1, 55, 0, [.80, .86, 1]],
  ['Grosse Magellansche Wolke', 'Nachbargalaxie, 163\'000 Lichtjahre entfernt', 5.392, -69.76, 4.6, 1.3, -25, 1, [.78, .86, 1]],
  ['Kleine Magellansche Wolke', 'Nachbargalaxie, 200\'000 Lichtjahre entfernt', .877, -72.8, 2.6, 1.6, 45, 1, [.76, .86, 1]],
  ['Orionnebel', 'Hier entstehen Sterne, 1\'300 Lichtjahre entfernt', 5.588, -5.39, 1.5, 1, 20, 2, [1, .50, .62]],
  ['Carinanebel', 'Hier entstehen Sterne, 8\'500 Lichtjahre entfernt', 10.75, -59.87, 1.9, 1.1, 60, 2, [1, .46, .50]],
  ['Lagunennebel', 'Hier entstehen Sterne, 4\'000 Lichtjahre entfernt', 18.06, -24.38, 1.3, 1.4, 0, 2, [1, .48, .54]],
  ['Nordamerikanebel', 'Leuchtendes Gas, 2\'600 Lichtjahre entfernt', 20.98, 44.5, 1.8, 1, 0, 2, [1, .40, .44]],
  ['Plejaden', 'Siebengestirn, junge Sterne in 440 Lichtjahren', 3.783, 24.11, 1.4, 1, 0, 3, [.42, .62, 1]],
  ['Omega Centauri', 'Kugelsternhaufen, 10 Millionen Sterne in 17\'000 Lichtjahren', 13.446, -47.48, .8, 1.05, 0, 4, [1, .88, .70]],
].map(([name, text, ra, dek, gross, form, lage, art, ton]) => ({ name, text, r: sternort(ra * STUNDE, dek * GRAD), gross: gross * GRAD, form, lage: lage * GRAD, art, ton }));
