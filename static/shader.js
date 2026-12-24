// Die Programme für den Grafikchip (GLSL ES 3.00), je [Eckpunkte, Bildpunkte]. globus.js baut und füttert sie.
// Farben über 1 sind gewollt: licht.js macht daraus Leuchten.

export const RB = 4096, RH = 2048;   // Länder-Raster (siehe werkzeug/welt_bauen.py)
export const FUNKEN = 14;            // Funken je Einschlag
const WEG = 'vec4(2., 2., 2., 1.)';  // ausserhalb des Bildes: nicht zeichnen

// ---------- Gemeinsame Teile ----------

/** Von der Kugel zur flachen Karte: Die Kugel wird aufgerollt. uK ist ihre Krümmung, 1 = Kugel, 0 = Ebene. Dazwischen
 *  ist sie ein Stück einer grösseren Kugel. Flach ergibt das die Miller-Projektion: Europa behält etwa seine Form.
 *  Dieselbe Rechnung steht in globus.js (rollen), sonst lägen Namen und Klicks daneben. */
const ROLLEN = `
const float PI = 3.14159265359;
uniform mat4 uVP;
uniform float uK;
uniform vec3 uVorn0, uOst0;      // Mitte der Karte: nach aussen und nach Osten
float laengeVon(vec3 n) { return atan(dot(n, uOst0), dot(n, uVorn0)); }
float nahe(float l, float bezug) { return bezug + mod(l - bezug + PI, 2. * PI) - PI; }      // ohne Sprung am Kartenrand
// sin(x)/x. Der Sinus im Grafikchip ist bei kleinen Winkeln grob; auf der fast flachen Karte zittern sonst alle Bahnen.
float sinx(float x) { float q = x * x; return q < .02 ? 1. - q / 6. + q * q / 120. : sin(x) / x; }
vec3 rollen(float l, float b, float h) {
  b = mix(1.25 * asinh(tan(.8 * b)), b, uK);
  float u = b * uK, v = l * uK, cu = cos(u), hu = b * sinx(u * .5), hv = l * sinx(v * .5), r = 1. + h * uK;
  return uOst0 * (cu * l * sinx(v) * r) + vec3(0., b * sinx(u) * r, 0.) + uVorn0 * (1. - .5 * uK * (hu * hu + cu * hv * hv) + h * cu * cos(v));
}
/** Punkt in Richtung n, Höhe h. l = Länge ab Kartenmitte, stetig weitergezählt ab bezug; auf der Kugel ohne Bedeutung */
vec3 ort(vec3 n, float h, float bezug, out float l) {
  if (uK > .9999) { l = 0.; return n * (1. + h); }
  l = nahe(laengeVon(n), bezug);
  return rollen(l, asin(clamp(n.y, -1., 1.)), h);
}
float bezugVon(vec3 n) { return uK > .9999 ? 0. : laengeVon(n); }`;

/** Was über den Kartenrand hinausragt, fällt weg */
const RAND = `
const float KANTE = 3.14159265359;
in float vRand;
`;
const AMRAND = 'if (abs(vRand) > KANTE) discard;';

const BAND = `
uniform vec2 uPixel;  // halbe Bildgrösse in Gerätepixeln
// Strecke a-b als Band fester Pixelbreite. ecke.x läuft entlang, ecke.y quer; kappe verlängert über die Enden.
vec4 band(vec4 a, vec4 b, vec2 ecke, float breite, float kappe, out vec2 lokal, out float lang) {
  vec2 pa = a.xy / a.w * uPixel, r = b.xy / b.w * uPixel - pa;
  lang = length(r);
  r = lang > .01 ? r / lang : vec2(0., 1.);
  float ende = step(.5, ecke.x);
  vec4 p = mix(a, b, ende);
  float vor = mix(-kappe, kappe, ende);
  p.xy += (r * vor + vec2(-r.y, r.x) * ecke.y * breite) / uPixel * p.w;
  lokal = vec2(mix(-kappe, lang + kappe, ende), ecke.y * breite);
  return p;
}`;

const BAHN = `
// Bahn eines Angriffs: Grosskreis von a nach b mit Scheitel in der Mitte. Auf der flachen Karte höher, sonst sähe man sie kaum.
vec3 kreis(vec3 a, vec3 b, float w, float t) { return w < .002 ? a : normalize(sin((1. - t) * w) * a + sin(t * w) * b); }
float scheitel(float w, float t) { return .004 + (.05 + .115 * w) * 4. * t * (1. - t) * mix(1.7, 1., uK); }`;

const ZUFALL = `
float zufall(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }`;

/** Luft: einmal gestreutes Sonnenlicht nach Rayleigh (blau, am Rand der Nacht rot) und etwas Dunst nach Mie. Die Schicht
 *  ist rund sechsmal so dick wie in echt, sonst wäre sie hier zwei Pixel dünn. */
const LUFT = `
const float OBEN = 1.055;        // obere Grenze der Luft, in Erdradien
const float HALB = .0056;        // auf dieser Höhe ist sie noch halb so dicht
const vec3 BLAU = vec3(.053, .124, .305);
const float STAUB = .021;
// Wie viel Luft liegt zwischen einem Punkt (Höhe h in Halbwertshöhen) und der Sonne (Höhenwinkel, Sinus c)? Senkrecht = 1.
// Näherung der Chapman-Funktion nach C. Schüler, GPU Pro 3
float luftmasse(float h, float c) {
  const float X = 1. / HALB;
  float w = sqrt(X + h);
  if (c >= 0.) return w / (w * c + 1.) * exp2(-h);
  float s = sqrt(1. - c * c) * (X + h);
  return 2. * sqrt(s) * exp2(min(X - s, 40.)) - w / (1. - w * c) * exp2(-h);
}
vec3 luft(vec3 auge, vec3 v, float bis, vec3 sonne, out vec3 durch) {
  durch = vec3(1.);
  float b = dot(auge, v), q = b * b - dot(auge, auge) + OBEN * OBEN;
  if (q <= 0.) return vec3(0.);
  float w = sqrt(q), von = max(-b - w, 0.), schritt = (min(-b + w, bis) - von) / 10.;
  if (schritt <= 0.) return vec3(0.);
  float dicht = 0.;
  vec3 summe = vec3(0.), dicke = BLAU + STAUB;
  for (int i = 0; i < 10; i++) {
    vec3 p = auge + v * (von + (float(i) + .5) * schritt);
    float a = length(p), h = max(a - 1., 0.) / HALB, hier = exp2(-h) * schritt / (HALB * 1.4427);
    summe += hier * exp(-dicke * (dicht + hier * .5 + luftmasse(h, dot(p, sonne) / a)));
    dicht += hier;
  }
  durch = exp(-dicke * dicht);
  float mu = dot(v, sonne);
  return summe * (BLAU * .0597 * (1. + mu * mu) + STAUB * .0796 * .4224 / pow(1.5776 - 1.52 * mu, 1.5)) * 7.5;
}`;

/** Was die Luft am Rand der Erde aus dem macht, was dahinter leuchtet. v: Blickrichtung */
const HINTER_LUFT = `
uniform vec3 uAuge, uSonne;
uniform float uLuft, uEinfach;
${LUFT}
vec3 hinterLuft(vec3 c, vec3 v) {
  vec3 p = uAuge - v * min(dot(uAuge, v), 0.);
  float nahe = length(p);      // so nah kommt der Sehstrahl der Erdmitte
  if (uLuft <= .001 || nahe <= .97 || nahe >= 1.4) return c;
  float hoehe = max(nahe - 1., 0.), tag = smoothstep(-.3, .35, dot(p / nahe, uSonne));
  vec3 l = vec3(.10, .22, .32) * exp(-hoehe * 13.) * (.42 + .4 * tag);      // weiter Schein, wie bisher, nur schwächer
  if (uEinfach < .5) {
    vec3 durch;
    l = l * .8 + luft(uAuge, v, 1e3, uSonne, durch);
    l += vec3(.030, .075, .050) * exp(-pow((hoehe - .021) / .0045, 2.)) * (1. - tag);      // Nachthimmelsleuchten
    c *= mix(vec3(1.), durch, uLuft);
  }
  return c + l * uLuft;
}`;

/** Wolkiges Rauschen in drei Dimensionen, zwischen 0 und 1 */
const RAUSCHEN = `
float ecke(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float rauschen(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(mix(ecke(i), ecke(i + vec3(1., 0., 0.)), f.x), mix(ecke(i + vec3(0., 1., 0.)), ecke(i + vec3(1., 1., 0.)), f.x), f.y),
    mix(mix(ecke(i + vec3(0., 0., 1.)), ecke(i + vec3(1., 0., 1.)), f.x), mix(ecke(i + vec3(0., 1., 1.)), ecke(i + vec3(1., 1., 1.)), f.x), f.y), f.z);
}
float wolken(vec3 p, int stufen) {
  float s = 0., a = .5, summe = 0.;
  for (int i = 0; i < stufen; i++) { s += a * rauschen(p); summe += a; a *= .55; p = p * 2.07 + 17.3; }
  return s / summe;
}`;

// ---------- Himmel ----------

/** Milchstrasse, einmal beim Start gemalt: Länge und Breite in ihren eigenen Koordinaten, die Mitte in der Bildmitte.
 *  Lage, Breite und die hellere Mitte stimmen ungefähr, Wolken und Staub sind Zierde. Rot: Helligkeit (Wurzel), grün: Wärme */
export const MILCH_HOEHE = .65;      // so viel Bogenmass zeigt das Bild nach oben und nach unten
export const MILCHSTRASSE = [`
out vec2 vUv;
void main() { vUv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(vUv * 2. - 1., 0., 1.); }`, `
in vec2 vUv;
out vec4 farbe;
${ZUFALL}${RAUSCHEN}
void main() {
  float l = (vUv.x - .5) * 6.2831853, b = (vUv.y - .5) * ${2 * MILCH_HOEHE};
  vec3 v = vec3(cos(b) * cos(l), cos(b) * sin(l), sin(b));
  float w1 = wolken(v * 5., 4), w2 = wolken(v * 5. + 40., 4), mitte = exp(-l * l * 1.1);
  float quer = b + (w1 - .5) * .16, breite = .085 + .085 * mitte;
  float band = exp(-quer * quer / (2. * breite * breite));
  float sterne = smoothstep(.28, .78, wolken(v * 13. + vec3(w1, w2, 0.) * 2.5, 7));
  float fein = wolken(v * 90. + 5., 4);
  float ader = 1. - abs(2. * wolken(v * 8. + vec3(w2, w1, w1) * 3. + 9., 7) - 1.);      // Staub liegt in Adern vor der Mitte
  float staub = smoothstep(.70, .97, ader) * exp(-pow((quer - .012) / .062, 2.));
  float hell = band * (.10 + .90 * sterne) * (.55 + .9 * fein) * (1. - .88 * staub) * (.42 + .95 * mitte);
  farbe = vec4(sqrt(clamp(hell, 0., 1.)) + (zufall(gl_FragCoord.xy) - .5) / 200., clamp(.12 + .75 * mitte * band + .5 * staub, 0., 1.), 0., 1.);
}`];

export const HIMMEL = [`
in vec2 aEcke;
uniform vec3 uRechts, uOben, uVorn;
out vec3 vStrahl;
void main() { vStrahl = uRechts * aEcke.x + uOben * aEcke.y + uVorn; gl_Position = vec4(aEcke, 0., 1.); }`, `
in vec3 vStrahl;
out vec4 farbe;
uniform vec3 uGrund, uPol, uKern;      // uPol, uKern: Pol und Mitte der Milchstrasse
uniform sampler2D uMilch;
${HINTER_LUFT}${ZUFALL}
void main() {
  vec3 v = normalize(vStrahl), c = uGrund;
  if (uEinfach < .5) {
    float quer = asin(clamp(dot(v, uPol), -1., 1.));
    vec2 m = textureLod(uMilch, vec2(atan(dot(v, cross(uPol, uKern)), dot(v, uKern)) / 6.2831853 + .5, quer / ${2 * MILCH_HOEHE} + .5), 0.).rg;
    c += mix(vec3(.62, .78, 1.), vec3(1., .80, .60), m.g) * m.r * m.r * .21 * (1. - smoothstep(.5, .64, abs(quer)));
    float zurSonne = dot(v, uSonne);
    c += vec3(1., .93, .82) * (smoothstep(.99997, .99999, zurSonne) * 60. + pow(max(zurSonne, 0.), 3000.) * 1.6 + pow(max(zurSonne, 0.), 260.) * .12);
  }
  c = hinterLuft(c, v) + (zufall(gl_FragCoord.xy) - .5) / 255.;      // etwas Zufall gegen Streifen
  farbe = vec4(max(c, 0.), 1.);
}`];

/** Sterne sitzen am Himmel fest und wandern mit der Sternzeit, wie draussen */
export const STERNE = [`
in vec3 aStern;       // Richtung am Himmel (Rektaszension, Deklination)
in vec4 aLicht;       // Farbe, Helligkeit
uniform mat4 uVP;
uniform vec2 uDrehung;      // Kosinus und Sinus der Sternzeit
uniform float uDichte;
out vec4 vLicht;
void main() {
  vec2 h = vec2(aStern.x * uDrehung.x + aStern.y * uDrehung.y, aStern.y * uDrehung.x - aStern.x * uDrehung.y);
  gl_Position = uVP * vec4(h.y, aStern.z, h.x, 0.);
  gl_Position.z = 0.;
  gl_PointSize = (1.9 + 3. * aLicht.w + 5. * max(aLicht.w - .3, 0.)) * uDichte;      // die hellsten deutlich grösser: So erkennt man die Sternbilder
  vLicht = aLicht;
}`, `
in vec4 vLicht;
out vec4 farbe;
void main() {
  float r = length(gl_PointCoord - .5) * 2.;
  farbe = vec4(vLicht.rgb * exp(-r * r * 4.5) * (1. - smoothstep(.8, 1., r)) * (.15 + 2.2 * vLicht.w), 0.);
}`];

/** Nebel, Galaxien und Sternhaufen: schwache Flecken, fest am Himmel wie die Sterne */
export const NEBELFLECK = [`
in vec2 aEcke;
uniform mat4 uVP;
uniform vec2 uDrehung;
uniform vec3 uOrt, uForm;      // Richtung am Himmel; Radius, Länge zu Breite, Drehung
out vec2 vP;
void main() {
  vec3 ost = normalize(vec3(-uOrt.y, uOrt.x, 0.)), nord = cross(uOrt, ost);
  float c = cos(uForm.z), s = sin(uForm.z);
  vP = aEcke;
  vec2 q = vec2(aEcke.x * c - aEcke.y * s, aEcke.x * s + aEcke.y * c) * uForm.x;
  vec3 p = uOrt + ost * q.x + nord * q.y;
  gl_Position = uVP * vec4(p.y * uDrehung.x - p.x * uDrehung.y, p.z, p.x * uDrehung.x + p.y * uDrehung.y, 0.);
  gl_Position.z = 0.;
}`, `
in vec2 vP;
out vec4 farbe;
uniform int uArt;      // 0 Spiralgalaxie, 1 Zwerggalaxie, 2 leuchtendes Gas, 3 offener Haufen, 4 Kugelhaufen
uniform vec3 uTon, uForm, uOrt;
uniform float uSicht;
${RAUSCHEN}
float sternchen(vec2 p) {      // in jeder Zelle ein Stern, irgendwo darin
  float s = 0.;
  for (int i = 0; i < 9; i++) {
    vec2 z = floor(p) + vec2(i % 3 - 1, i / 3 - 1), o = z + vec2(ecke(vec3(z, 1.7)), ecke(vec3(z, 5.3))) - p;
    s += exp(-dot(o, o) * 9.) * ecke(vec3(z, 9.1));
  }
  return s;
}
void main() {
  float ende = 1. - smoothstep(.62, 1., length(vP));
  if (ende <= 0.) discard;
  vec2 p = vec2(vP.x, vP.y * uForm.y);
  float r = length(p);
  // Zwei Wolkenmuster für alle Arten: Jede weitere Stelle, die Rauschen braucht, verlängert das Übersetzen merklich
  vec3 ort = vec3(vP * 2.2, dot(uOrt, vec3(13., 7., 29.))), c;
  float grob = wolken(ort * (uArt == 1 ? 5. : uArt == 0 ? 2. : 1.3) + 3., 3);
  float fein = wolken(uArt == 3 ? vec3(vP.x * 2.2 + vP.y, (vP.y - vP.x * .3) * 7., 4.) + grob : uArt == 2 ? ort * 1.6 + grob * 2.4 : ort * (uArt == 1 ? 1.7 : 6.), 4);
  if (uArt == 0) {
    float arm = .5 + .5 * sin(2. * atan(p.y, p.x) + 19. * sqrt(r) + 2.6 * grob), staub = smoothstep(.12, .24, r) * smoothstep(.30, .85, arm) * .78;
    vec2 m32 = vP - vec2(.10, -.20), m110 = vP - vec2(-.24, .22);
    c = vec3(1., .86, .66) * (1.1 * exp(-r * r * 220.) + .50 * exp(-r * 8.) + .27 * exp(-dot(m32, m32) * 1400.) + .15 * exp(-dot(m110, m110) * 500.))
      + uTon * .60 * exp(-r * 2.7) * (1. - staub) * (.6 + .8 * fein);
  } else if (uArt == 1) {
    vec2 q = p * vec2(1.6, 3.6);
    c = uTon * (.20 * exp(-r * r * 5.) * smoothstep(.22, .75, fein + .25 * exp(-r * 4.)) + .20 * exp(-dot(q, q) * 1.8) * (.55 + .8 * fein))
      + vec3(1., .45, .55) * smoothstep(.66, .84, grob) * exp(-r * r * 4.) * .22;      // darin leuchtet Gas, wie im Tarantelnebel
  } else if (uArt == 2) {
    float dichte = smoothstep(.30, .78, fein) * exp(-r * r * 3.4) * (1. - .75 * smoothstep(.50, .74, grob));
    c = mix(uTon, vec3(.60, .70, 1.), smoothstep(.15, .75, r) * .5) * dichte * .84 + vec3(1., .88, .86) * .46 * exp(-r * r * 60.);
  } else if (uArt == 3) c = uTon * exp(-r * r * 4.5) * (.10 + .32 * smoothstep(.3, .8, fein));
  else c = uTon * (.62 * exp(-r * r * 22.) + (.10 + 1.3 * sternchen(vP * 13.)) * exp(-r * r * 7.) * .62);
  farbe = vec4(c * ende * uSicht, 0.);
}`];

// Die dunklen Ebenen des Mondes, von Auge als «Mann im Mond» zu sehen: Breite, Länge und Radius in Grad
const MONDMEERE = [[33, -16, 18], [28, 17.5, 11], [9, 30, 13], [17, 59, 7.5], [-4, 51, 11], [-15, 35, 5.5], [24, -57, 15], [4, -47, 16], [-24, -38.6, 6.5],
  [-21, -16.6, 11], [-9, -24, 10], [57, -22, 6], [57, 4, 7], [55, 28, 6], [13, 3.6, 4], [6, -1, 5]];
const glsl = z => z.toFixed(4);
const aufKugel = (b, l) => { const g = Math.PI / 180; return [Math.cos(b * g) * Math.sin(l * g), Math.sin(b * g), Math.cos(b * g) * Math.cos(l * g)]; };

/** Mond und Planeten: je eine kleine Kachel, darauf eine gerechnete Kugel. Aussehen vereinfacht, Beleuchtung echt. */
export const KOERPER = [`
in vec2 aEcke;
uniform vec4 uOrt;      // Mitte und halbe Grösse der Kachel im Bild
uniform float uRand;    // so viel grösser als die Kugel ist die Kachel
uniform vec2 uNord;     // wohin im Bild Norden zeigt
uniform vec3 uRechts, uOben, uVorn;
out vec2 vP;
out vec3 vStrahl;
void main() {
  vec2 o = uOrt.xy + aEcke * uOrt.zw, p = aEcke * uRand;
  vP = vec2(p.x * uNord.y - p.y * uNord.x, dot(p, uNord));
  vStrahl = uRechts * o.x + uOben * o.y + uVorn;
  gl_Position = vec4(o, 0., 1.);
}`, `
in vec2 vP;           // 1 = Rand der Kugel, Norden oben
in vec3 vStrahl;
out vec4 farbe;
uniform int uArt;     // 0 Merkur, 1 Venus, 2 Mond, 3 Mars, 4 Jupiter, 5 Saturn, 6 Uranus, 7 Neptun
uniform vec3 uLicht, uAchse;      // zur Sonne, zum Nordpol: rechts, oben, zu uns hin
uniform float uDreh, uPunkt, uSicht;
${HINTER_LUFT}${RAUSCHEN}
const vec4 MEERE[${MONDMEERE.length}] = vec4[${MONDMEERE.length}](${MONDMEERE.map(([b, l, r]) => `vec4(${[...aufKugel(b, l), r * Math.PI / 180].map(glsl)})`)});
float streifen(float b, float von, float bis, float rand) { return smoothstep(von - rand, von + rand, b) * (1. - smoothstep(bis - rand, bis + rand, b)); }
float strahlen(vec3 q, vec3 k, float weit) {      // junger Krater mit hellen Strahlen
  vec3 s = normalize(vec3(-k.z, 0., k.x));
  float d = sqrt(max(2. - 2. * dot(q, k), 0.)) / weit, w = atan(dot(q, cross(k, s)), dot(q, s));
  return exp(-d * d * 83.) + .5 * exp(-d * 2.2) * smoothstep(.1, .95, sin(w * 7. + 3. * sin(w * 2. + k.x * 9.)));
}
/** Muster der Oberfläche: Rauschen in vier Lagen. art: Feinheit entlang der Breitengrade, quer dazu, Versatz. Was kleiner als ein
 *  Bildpunkt würde, fällt weg, sonst flimmerte es. Jede weitere Stelle, die Rauschen braucht, verlängert das Übersetzen merklich. */
float muster(vec3 q, vec3 art) {
  vec3 p = q * art.xyx + art.z;
  float fein = art.x * .25 + art.y * .75, s = 0., summe = .001, a = .5;
  for (int i = 0; i < 4; i++) {
    float w = a * clamp(2. - 3. * fein * uPunkt, 0., 1.);
    s += w * (rauschen(p) - .5);
    summe += w;
    a *= .55; fein *= 2.07; p = p * 2.07 + 17.3;
  }
  return s / summe * min(summe * 4., 1.);
}
const vec3 GROB[8] = vec3[8](vec3(4.2, 4.2, 0.), vec3(1.3, 4.2, 2.), vec3(4.2, 4.2, 0.), vec3(4.2, 4.2, 0.), vec3(5., 26., 0.), vec3(2., 18., 0.), vec3(1.), vec3(3., 14., 0.));
const vec3 FEIN[8] = vec3[8](vec3(15., 15., 5.), vec3(1.), vec3(15., 15., 5.), vec3(2.1, 2.1, 7.3), vec3(1.), vec3(1.), vec3(1.), vec3(2.2, 17., 3.));
/** Farbe der Oberfläche. q: Ort darauf, y zum Nordpol, z zu uns */
vec3 boden(vec3 q) {
  float grob = muster(vec3(q.x, uArt == 1 ? q.y - q.x * q.x * .33 : q.y, q.z), GROB[uArt]), fein = muster(q, FEIN[uArt]);      // -0.5 bis 0.5
  float b = degrees(asin(clamp(q.y, -1., 1.))), u = b + (uArt == 5 ? 1.5 : 5.) * grob;      // Breite, und dieselbe verwirbelt
  if (uArt == 0) return vec3(.70, .66, .61) * (.83 + .62 * grob + .55 * fein);
  if (uArt == 1) return mix(vec3(.88, .74, .50), vec3(1., .95, .82), smoothstep(-.22, .22, grob));
  if (uArt == 2) {
    float meer = 0.;
    for (int i = 0; i < ${MONDMEERE.length}; i++) {
      float d = (2. - 2. * dot(q, MEERE[i].xyz)) / (MEERE[i].w * MEERE[i].w);
      meer += exp(-1.1 * d * sqrt(max(d, 0.)));      // nahe Meere fliessen zusammen
    }
    meer = smoothstep(.26, .62, meer + grob * .55 + fein * .25);
    return vec3(1., .97, .92) * (.84 + .34 * fein + .16 * grob - meer * (.36 + .22 * grob)
      + .30 * strahlen(q, vec3(${aufKugel(-43, -11).map(glsl)}), .85) + .22 * strahlen(q, vec3(${aufKugel(9.6, -20).map(glsl)}), .35));      // Tycho und Kopernikus
  }
  if (uArt == 3) {
    vec3 c = mix(vec3(.93, .56, .32), vec3(.80, .42, .23), grob + .5);
    c = mix(c, vec3(.42, .25, .18), smoothstep(-.03, .13, fein) * smoothstep(48., 18., abs(b + 8.)) * .8);
    return mix(c, vec3(.97, .95, .93), max(smoothstep(74., 79., b + 7. * grob), smoothstep(79., 83., 7. * grob - b)));      // Eis an den Polen
  }
  if (uArt == 5) return mix(vec3(.96, .86, .64), vec3(.76, .61, .41), .55 * streifen(u, 10., 24., 4.) + .35 * streifen(u, -26., -12., 4.) + .30 * streifen(u, 38., 46., 4.)
    + .6 * smoothstep(58., 80., abs(u)));
  if (uArt == 6) return mix(vec3(.58, .82, .88), vec3(.80, .95, .96), smoothstep(20., 75., b));
  // Jupiter und Neptun haben beide einen grossen Wirbelsturm
  float jupiter = uArt == 4 ? 1. : 0., sturm = length(vec2(degrees(atan(q.x, q.z)) - mix(-14., 17., jupiter), (b + 21.5) * 1.75)) / 10.5;
  if (uArt == 4) {
    float dunkel = .95 * streifen(u, 7., 17., 1.6) + .9 * streifen(u, -20., -8., 1.6) + .45 * streifen(u, 25., 30., 1.8) + .42 * streifen(u, -38., -31., 2.) + .5 * smoothstep(40., 64., abs(u));
    vec3 c = mix(vec3(.97, .90, .78), vec3(.66, .43, .28), clamp(dunkel * (.72 + 1.1 * grob), 0., 1.)) * (.93 + .28 * grob);
    c = mix(c, vec3(.98, .92, .82), (1. - smoothstep(1., 1.45, sturm)) * .75);
    return mix(c, vec3(.76, .42, .29), 1. - smoothstep(.72, 1.02, sturm));      // der Grosse Rote Fleck
  }
  vec3 c = mix(vec3(.30, .50, .92), vec3(.20, .36, .78), .8 * streifen(u, -34., -12., 5.) + .6 * streifen(u, 18., 34., 6.));
  c = mix(c, vec3(.13, .24, .58), (1. - smoothstep(.6, 1.1, sturm)) * .8);
  return mix(c, vec3(.92, .96, 1.), .5 * smoothstep(.16, .34, fein) * streifen(b, -52., 40., 8.));
}
/** Saturns Ringe: so dicht stehen sie im Abstand r (Radius des Planeten = 1). w: Unschärfe, etwa ein Bildpunkt */
float ring(float r, float w) {
  float genau = smoothstep(.05, .015, w), rillen = .80 + .22 * sin(r * 61.) * sin(r * 143.) * genau;
  float d = .16 * streifen(r, 1.26, 1.525, .03 + w) + rillen * streifen(r, 1.525, 1.95, w) + .62 * streifen(r, 2.025, 2.27, w);
  return clamp(d * (1. - .75 * genau * streifen(r, 2.205, 2.225, w)), 0., 1.);
}
void main() {
  float r = length(vP), rund = 1. - smoothstep(1. - uPunkt, 1. + uPunkt, r);
  vec3 c = vec3(0.);
  float deckt = rund;
  if (r < 1. + uPunkt) {
    vec2 innen = vP * min(1., .975 / r);      // sonst bekämen sie eine dunkle Haarlinie rundherum
    vec3 n = vec3(innen, sqrt(1. - dot(innen, innen))), ost = normalize(cross(uAchse, vec3(0., 0., 1.)));
    vec3 q = vec3(dot(n, ost), dot(n, uAchse), dot(n, cross(ost, uAchse)));
    q.xz = vec2(q.x * cos(uDreh) - q.z * sin(uDreh), q.x * sin(uDreh) + q.z * cos(uDreh));
    // Helligkeit nach Minnaert: Staub wirft das Licht zurück, darum ist der Vollmond bis zum Rand hell. Dichte Lufthüllen werden zum Rand hin dunkler.
    float l = dot(n, uLicht), k = uArt == 2 || uArt == 0 ? .52 : uArt < 4 ? .68 : .78, tag = min(pow(max(l, 0.), k) * pow(max(n.z, .02), k - 1.), 1.06);
    if (uArt == 5) {
      float t = -dot(n, uAchse) / dot(uLicht, uAchse);
      if (t > 0.) tag *= 1. - .72 * ring(length(n + uLicht * t), .02 + uPunkt);      // Schatten der Ringe
    }
    c = (boden(q) * (tag + (uArt == 2 ? .045 : .012)) + vec3(.047, .076, .103)) * rund;      // Die Nachtseite hebt sich kaum vom Himmel ab. Beim Mond leuchtet die Erde sie etwas aus
  }
  if (uArt == 5) {
    float z = -dot(vP, uAchse.xy) / uAchse.z;
    vec3 p = vec3(vP, z);
    float weit = length(p), dicht = ring(weit, max(fwidth(weit) * .7, .008)) * .96, d = dot(p, uLicht);
    float schatten = d < 0. ? smoothstep(.96, 1.04, length(p - uLicht * d)) : 1.;
    vec3 hell = mix(vec3(.80, .70, .54), vec3(.97, .89, .74), smoothstep(1.5, 1.8, weit)) * (.86 * schatten + .02);
    if (z < 0.) dicht *= 1. - rund;      // hinter dem Planeten durch
    c = mix(c, hell, dicht);
    deckt = mix(deckt, 1., dicht);
  }
  vec3 hof = (uArt == 1 ? vec3(1., .92, .76) : uArt == 6 ? vec3(.5, .8, .9) : uArt == 7 ? vec3(.3, .5, 1.) : vec3(.7)) * .10 * exp((1. - max(r, 1.)) * 9.)
    * smoothstep(1.6, 1.3, r) * smoothstep(-.5, .6, dot(vP / max(r, .1), uLicht.xy) + uLicht.z);
  farbe = vec4(hinterLuft(c / max(deckt, .001) * .82, normalize(vStrahl)) * deckt + hof * (1. - deckt), deckt) * uSicht;
}`];

// ---------- Erde ----------

/** Mehrere Länder zusammen, etwa ein Kontinent: ein Bit je Land */
const GRUPPE = `
uniform uint uGruppe[8];
uniform float uGruppeGrad;
bool dabei(int nr) { return nr > 0 && (uGruppe[nr >> 5] >> uint(nr & 31) & 1u) == 1u; }`;

export const KUGEL = [`
in vec2 aOrt;         // Länge ab Kartenmitte und Breite, im Bogenmass
out vec3 vN, vP, vF;  // Richtung auf der Erde, Punkt im Raum, wohin die Fläche dort zeigt
out vec2 vLage;
${ROLLEN}
void main() {
  float cb = cos(aOrt.y);
  vN = cb * (sin(aOrt.x) * uOst0 + cos(aOrt.x) * uVorn0) + vec3(0., sin(aOrt.y), 0.);
  vP = vF = vN;
  if (uK <= .9999) {
    vP = rollen(aOrt.x, aOrt.y, 0.);
    float u = mix(1.25 * asinh(tan(.8 * aOrt.y)), aOrt.y, uK) * uK, v = aOrt.x * uK;
    vF = cos(u) * (sin(v) * uOst0 + cos(v) * uVorn0) + vec3(0., sin(u), 0.);
  }
  vLage = aOrt;
  gl_Position = uVP * vec4(vP, 1.);
}`, `
in vec3 vN, vP, vF;
in vec2 vLage;
out vec4 farbe;
uniform sampler2D uLand, uLichter, uHitze;
uniform usampler2D uIndex;
uniform vec3 uAuge, uSonne;
uniform float uLichtAn, uK, uEinfach;
uniform ivec2 uMarke;       // ausgewähltes und überfahrenes Land
uniform vec2 uMarkeGrad;
${LUFT}${ZUFALL}${GRUPPE}
int landBei(ivec2 q) { return int(texelFetch(uIndex, ivec2(q.x & ${RB - 1}, clamp(q.y, 0, ${RH - 1})), 0).r); }
// Das Raster hat Punkte von rund 10 km. Damit man aus der Nähe weder Treppen noch Kästchen sieht, wird über 4 x 4 davon geglättet.
vec4 kubisch(float f) {
  float g = 1. - f;
  return vec4(g * g * g, 4. - 6. * f * f + 3. * f * f * f, 4. - 6. * g * g + 3. * g * g * g, f * f * f) / 6.;
}
// Dasselbe für das Bild der Landflächen in einer Verkleinerungsstufe: Vier geschickt gesetzte Abfragen ersetzen sechzehn
float landWeich(vec2 uv, int stufe) {
  vec2 g = vec2(textureSize(uLand, stufe)), p = uv * g - .5, f = fract(p), m = floor(p) + .5;
  vec4 x = kubisch(f.x), y = kubisch(f.y);
  vec2 a = vec2(x.x + x.y, y.x + y.y), b = 1. - a;
  vec2 q0 = (m - 1. + vec2(x.y, y.y) / a) / g, q1 = (m + 1. + vec2(x.w, y.w) / b) / g;
  float s = float(stufe);
  return a.y * (a.x * textureLod(uLand, q0, s).r + b.x * textureLod(uLand, vec2(q1.x, q0.y), s).r)
    + b.y * (a.x * textureLod(uLand, vec2(q0.x, q1.y), s).r + b.x * textureLod(uLand, q1, s).r);
}
// Gehört der Punkt zum Land nr? -1 = zu einem Land der Gruppe
float gleich(vec2 uv, int nr) {
  vec2 p = uv * vec2(${RB}., ${RH}.) - .5, f = fract(p);
  ivec2 i = ivec2(floor(p));
  vec4 wx = kubisch(f.x), wy = kubisch(f.y);
  float s = 0.;
  for (int k = 0; k < 16; k++) {
    ivec2 o = ivec2(k & 3, k >> 2);
    int hier = landBei(i + o - 1);
    if (nr < 0 ? dabei(hier) : hier == nr) s += wx[o.x] * wy[o.y];
  }
  return smoothstep(.34, .58, s);
}
// Getroffene Länder leuchten in der Farbe des Angriffs auf. Von weitem genügt das Mittel aus vier Rasterpunkten.
vec3 hitze(vec2 uv, bool nah) {
  vec2 p = uv * vec2(${RB}., ${RH}.) - .5, f = fract(p);
  ivec2 i = ivec2(floor(p));
  vec3 s = vec3(0.);
  if (nah) {
    vec4 wx = kubisch(f.x), wy = kubisch(f.y);
    for (int k = 0; k < 16; k++) {
      ivec2 o = ivec2(k & 3, k >> 2);
      int nr = landBei(i + o - 1);
      if (nr > 0) s += texelFetch(uHitze, ivec2(nr, 0), 0).rgb * wx[o.x] * wy[o.y];
    }
    return s;
  }
  for (int k = 0; k < 4; k++) {
    ivec2 o = ivec2(k & 1, k >> 1);
    vec2 g = mix(1. - f, f, vec2(o));
    int nr = landBei(i + o);
    if (nr > 0) s += texelFetch(uHitze, ivec2(nr, 0), 0).rgb * g.x * g.y;
  }
  return s;
}
vec3 wuerfel(vec2 p) { vec3 q = fract(p.xyx * vec3(.1031, .1030, .0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yzz) * q.zyx); }
// Je Feld ein Lichtpunkt an zufälliger Stelle. Er brennt, wenn es dort hell genug ist. schmal: So viel enger liegen die Längengrade
float punkte(vec2 q, float licht, float schmal) {
  vec2 i = floor(q), f = fract(q);
  float s = 0., dicht = pow(min(licht, 1.), .62) * 1.15;
  for (int k = 0; k < 9; k++) {
    vec2 o = vec2(k % 3, k / 3) - 1.;
    vec3 z = wuerfel(i + o);
    vec2 d = (o + z.xy - f) * vec2(schmal, 1.);
    s += exp(-dot(d, d) * 13.) * smoothstep(z.z - .08, z.z + .12, dicht);
  }
  return s;
}
void main() {
  // Flach: Die Pole zieht die Karte ins Endlose, darum endet sie bei 85 Grad Nord und 60 Grad Süd
  float flach = 1. - smoothstep(.3, .95, uK);
  if (vLage.y < mix(-1.6, -1.047, flach) || vLage.y > mix(1.6, 1.4835, flach)) discard;

  // Die Kugel besteht aus flachen Kacheln und liegt darum bis zu 2 km zu tief. Aus der Nähe sähe man das: Also genau rechnen,
  // wo der Blick auf die runde Kugel trifft.
  vec3 n = normalize(vN), ort = vP;
  if (uK > .9999) {
    vec3 hin = normalize(vP - uAuge);
    float b = dot(uAuge, hin);
    n = ort = normalize(uAuge + hin * (-b - sqrt(max(b * b - dot(uAuge, uAuge) + 1., 0.))));
  }
  vec2 uv = vec2(atan(n.x, n.z) / 6.2831853 + .5, .5 - asin(clamp(n.y, -1., 1.)) / 3.1415927);
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  dx.x -= round(dx.x);      // Naht am 180. Längengrad
  dy.x -= round(dy.x);
  float fein = max(length(dx) * 2., length(dy)) * ${RH}.;      // Rasterpunkte je Bildpunkt
  float land = textureGrad(uLand, uv, dx, dy).r;
  if (fein < 1.) {      // Aus der Nähe: An der Küste enthält das Bild den Abstand zu ihr, .5 ist genau die Linie
    float scharf = smoothstep(.5 - .25 * fein, .5 + .25 * fein, textureLod(uLand, uv, 0.).r);
    land = mix(scharf, land, smoothstep(.5, 1., fein));
  }

  // Tag und Nacht: dazwischen ein schmaler Dämmerungsstreifen, rund 4 Grad zu beiden Seiten, damit man die Grenze sieht.
  // Die Tagseite wird nur so hell, dass die Bögen noch einen Kontrast von 3 zu 1 zum Land haben.
  float hoehe = dot(n, uSonne), tag = smoothstep(-.08, .06, hoehe), sonnig = tag * (.74 + .34 * max(hoehe, 0.));
  vec3 meer = mix(vec3(.026, .048, .070), vec3(.050, .118, .170), sonnig);
  vec3 erde = mix(vec3(.082, .122, .150), vec3(.186, .250, .272), sonnig);

  // Nah an der Küste ist das Meer heller und das Land kräftiger: Das hebt die Umrisse heraus
  float weit = uEinfach < .5 ? landWeich(uv, 5) : textureLod(uLand, uv, 5.).r, eng = uEinfach < .5 ? landWeich(uv, 3) : textureLod(uLand, uv, 3.).r;
  meer += mix(vec3(.008, .018, .024), vec3(.014, .052, .062), tag) * smoothstep(.02, .55, weit);
  erde *= mix(1.22, .94, smoothstep(.55, 1., eng));

  vec2 netz = uv * vec2(24., 12.);
  vec2 ab = abs(fract(netz - .5) - .5) / max((abs(dx) + abs(dy)) * vec2(24., 12.), vec2(1e-6));
  float gitter = (1. - min(min(ab.x, ab.y), 1.)) * (1. - smoothstep(.80, .92, abs(n.y)));
  meer += vec3(.026, .042, .052) * gitter * (.5 + .5 * tag);

  vec3 blick = normalize(uAuge - ort), c = mix(meer, erde, land);

  // Die Sonne spiegelt sich im Meer
  if (uEinfach < .5 && uK > .5) {
    float glanz = max(dot(n, normalize(blick + uSonne)), 0.);
    c += vec3(1., .86, .66) * (pow(glanz, 220.) * .55 + pow(glanz, 34.) * .10) * (1. - land) * tag * smoothstep(.5, 1., uK);
  }
  c *= mix(vec3(1.), vec3(1.42, 1.02, .74), exp(-pow((hoehe - .015) / .055, 2.)) * .55);      // Dämmerung: warmes Licht

  // Nachtseite: Lichter, wo viele Internet-Adressen stehen. Blasses Warmweiss, damit sie nie wie die orangen E-Mail-Angriffe aussehen.
  float fern = smoothstep(1.5, 6., fein);
  float licht = textureGrad(uLichter, uv, dx * .6, dy * .6).r * uLichtAn, nacht = 1. - smoothstep(-.10, .02, hoehe);
  float hell = licht * mix(.55, 1.25, fern) + licht * licht * licht * 1.15;      // von weitem mittelt sich viel weg: ausgleichen
  // Aus der Nähe reicht das Bild nicht mehr, die Lichter wären weiche Flecken. Darum zerfallen sie in Punkte: wenige, wo
  // es dunkel ist, viele, wo es hell ist, in jeder Entfernung etwa gleich fein. Wo genau ein Punkt sitzt, ist Zierde.
  if (uEinfach < .5 && fein < .34 && licht > .004) {
    vec2 q = uv * vec2(${RB}., ${RH}.);
    float stufe = max(log2(.17 / fein), 0.), f = exp2(floor(stufe)), schmal = sqrt(max(1. - n.y * n.y, .01));
    float p = mix(punkte(q * f, licht, schmal), punkte(q * f * 2., licht, schmal), fract(stufe));
    hell = mix(hell, p * (.20 + 1.05 * licht) + licht * .07 + licht * licht * licht * .30, smoothstep(.34, .17, fein));
  }
  c += vec3(1., .86, .66) * hell * nacht;

  c += hitze(uv, uEinfach < .5 && fein < .6) * (.20 + .45 * smoothstep(1., .5, eng)) * mix(.3, 1., land);      // am Rand des Landes kräftiger
  if (uGruppeGrad > .01) c = mix(c, vec3(.36, .52, .62), gleich(uv, -1) * land * .13 * uGruppeGrad);
  if (uMarke.x > 0) c = mix(c, vec3(.36, .52, .62), gleich(uv, uMarke.x) * land * .24 * uMarkeGrad.x);
  if (uMarke.y > 0) c = mix(c, vec3(.36, .52, .62), gleich(uv, uMarke.y) * land * .20 * uMarkeGrad.y);

  float schraeg = 1. - max(dot(normalize(vF), blick), 0.), rund = smoothstep(.35, 1., uK);
  if (uEinfach < .5) {
    if (uK > .9) {
      vec3 durch, l = luft(uAuge, -blick, length(uAuge - ort), uSonne, durch);
      float an = smoothstep(.9, 1., uK);
      c = c * mix(vec3(1.), durch, an) + l * an;
    }
    c += vec3(.10, .24, .36) * pow(schraeg, 3.4) * (.75 + .10 * tag) * rund;
  } else c += vec3(.20, .42, .58) * pow(schraeg, 3.2) * (.35 + .65 * tag) * rund;

  // Flach: ein feiner heller Rahmen
  if (flach > 0.) {
    vec2 r = vec2(3.14159 - abs(vLage.x), min(vLage.y + 1.047, 1.4835 - vLage.y)), px = max(fwidth(vLage), vec2(1e-5));
    c += vec3(.16, .34, .46) * (1. - smoothstep(1., 2.4, min(r.x / px.x, r.y / px.y))) * flach;
  }
  c += (zufall(gl_FragCoord.xy) - .5) / 255.;      // gegen Streifen
  farbe = vec4(c, 1.);
}`];

/** Küsten und Grenzen. Das eigene, das gewählte und das überfahrene Land bekommen einen leuchtenden Umriss. */
export const LINIEN = [`
in vec2 aEcke;
in vec3 aA, aB, aArt;      // aArt: 1 = Grenze (sonst Küste), Land auf der einen und auf der anderen Seite
uniform vec3 uAuge, uSonne, uUmriss, uUmrissGrad;
uniform float uDichte;
out float vDeckung, vQuer, vBreite, vRand, vHell;
${ROLLEN}${BAND}${GRUPPE}
void main() {
  vec2 lokal; float lang, la, lb, bezug = bezugVon(aA);
  vHell = 0.;
  for (int i = 0; i < 3; i++) if (uUmriss[i] > 0. && (aArt.y == uUmriss[i] || aArt.z == uUmriss[i])) vHell = max(vHell, uUmrissGrad[i]);
  if (uGruppeGrad > .01 && dabei(int(aArt.y)) != dabei(int(aArt.z))) vHell = max(vHell, uGruppeGrad);      // nur ihr äusserer Rand
  vBreite = ((aArt.x > .5 ? .55 : .75) + vHell * .9) * uDichte + .7;
  float h = uK > .9999 || uK < .0001 ? 0. : .0012 + .0006 * vHell;      // genau auf dem Boden, nur beim Auf- und Zurollen knapp darüber
  vec4 a = uVP * vec4(ort(aA, h, bezug, la), 1.), b = uVP * vec4(ort(aB, h, bezug, lb), 1.);
  gl_Position = band(a, b, aEcke, vBreite, vHell > .01 ? vBreite * .5 : 0., lokal, lang);
  vQuer = lokal.y;
  vec3 p = mix(aA, aB, aEcke.x);
  vRand = asin(clamp(p.y, -1., 1.)) < mix(-1.6, -1.047, 1. - smoothstep(.3, .95, uK)) ? 9. : mix(la, lb, aEcke.x);      // Antarktis: nur auf der Kugel
  float sicht = uK > .9999 ? dot(p, normalize(uAuge - p)) : 1., tag = smoothstep(-.08, .06, dot(p, uSonne));
  vDeckung = ((aArt.x > .5 ? .34 : .72) * mix(.5, 1., tag) + vHell) * smoothstep(.02, .3, sicht);
}`, `
${RAND}
in float vDeckung, vQuer, vBreite, vHell;
out vec4 farbe;
void main() {
  ${AMRAND}
  float a = min(vDeckung, 1.) * (1. - smoothstep(vBreite - 1.2, vBreite, abs(vQuer)));
  farbe = vec4(mix(vec3(.44, .60, .69), vec3(1.02, 1.10, 1.16), min(vHell, 1.)) * a * (1. + .7 * max(vHell - 1., 0.)), a);
}`];

export const SAEULEN = [`
in vec2 aEcke;
in vec3 aOrt;
in vec4 aWert;     // Höhe alt, Höhe neu, Klasse alt, Klasse neu
in float aLand;
uniform float uMisch, uWachsen, uBreite, uLandwahl;
uniform vec3 uFarben[4];
out vec2 vLokal;
out float vLang, vBreite, vDeckung, vRand;
out vec3 vFarbe;
${ROLLEN}${BAND}
void main() {
  float h = mix(aWert.x, aWert.y, uMisch) * uWachsen * mix(1.5, 1., uK), bezug = bezugVon(aOrt), l;
  vBreite = uBreite;
  vec4 p = band(uVP * vec4(ort(aOrt, .001, bezug, l), 1.), uVP * vec4(ort(aOrt, .001 + h, bezug, l), 1.), aEcke, uBreite, uBreite, vLokal, vLang);
  vRand = l;
  vFarbe = mix(uFarben[int(aWert.z)], uFarben[int(aWert.w)], uMisch);
  vDeckung = uLandwahl < 0. || uLandwahl == aLand ? 1. : .11;
  gl_Position = h < .0003 ? ${WEG} : p;
}`, `
${RAND}
in vec2 vLokal;
in float vLang, vBreite, vDeckung;
in vec3 vFarbe;
out vec4 farbe;
void main() {
  ${AMRAND}
  float ab = length(vec2(vLokal.x - clamp(vLokal.x, 0., vLang), vLokal.y));
  float hoch = vLang > 2. ? clamp(vLokal.x / vLang, 0., 1.) : 1.;
  float a = (1. - smoothstep(vBreite - 1.1, vBreite, ab)) * mix(.16, .80, pow(hoch, .8)) * vDeckung;
  vec3 c = mix(vFarbe, vec3(1.), .18 * smoothstep(.82, 1., hoch)) * (1. + .3 * smoothstep(.70, 1., hoch));
  farbe = vec4(c * a, a);
}`];

// ---------- Angriffe ----------

/** Puls dort, wo ein Angriff startet */
export const PUNKTE = [`
in vec2 aEcke;
in vec3 aA, aB;
in vec4 aInfo;     // Start, Flugdauer, Klasse, Stärke
in vec2 aEcht;     // 1 = Ziel echt; Licht: 1 = fliegt allein, gegen 0 = einer von vielen am selben Ort
uniform float uZeit, uWeltPixel, uNachgluehen;
uniform vec3 uFarben[4];
out vec2 vEcke;
out float vAlter, vStaerke, vRand, vLicht;
out vec3 vFarbe;
${ROLLEN}
void main() {
  vAlter = uZeit - aInfo.x;
  vLicht = aEcht.y;
  vec3 t = normalize(cross(vec3(0., 1., 0.), aA)), b = cross(aA, t);
  vEcke = aEcke;
  vFarbe = uFarben[int(aInfo.z)];
  vStaerke = aInfo.w;
  float g = 17. * uWeltPixel * mix(.7, 1., min(aInfo.w, 1.)), l;
  vec3 p = ort(normalize(aA + (t * aEcke.x + b * aEcke.y) * g), .0025, bezugVon(aA), l);
  vRand = l;
  gl_Position = aInfo.y <= 0. || vAlter < 0. || vAlter > uNachgluehen ? ${WEG} : uVP * vec4(p, 1.);
}`, `
${RAND}
in vec2 vEcke;
in float vAlter, vStaerke, vLicht;
in vec3 vFarbe;
out vec4 farbe;
uniform float uNachgluehen, uRuhig;
void main() {
  ${AMRAND}
  float r = length(vEcke), g = min(vAlter / 1.5, 1.);
  float ring = uRuhig > .5 ? 0. : (1. - g) * (1. - smoothstep(.0, .13, abs(r - .12 - g * .8))) * vLicht;
  float punkt = (1. - smoothstep(.08, .19, r)) * (1. - smoothstep(uNachgluehen * .3, uNachgluehen, vAlter));
  float start = uRuhig > .5 ? 0. : exp(-vAlter * 5.) * exp(-r * r * 26.) * 3. * vLicht * vLicht;      // Mündungsfeuer
  float a = min(max(ring * .9, punkt), 1.) * mix(.55, 1., min(vStaerke, 1.));
  if (a + start < .004) discard;
  farbe = vec4(mix(vFarbe, vec3(1.), punkt * .45 * exp(-vAlter * .8)) * (a * (1. + .5 * punkt) + start * vStaerke), a);
}`];

// Ziel echt: durchgezogen bis zum Einschlag. Ziel unbekannt: Ab der Mitte löst sich die Bahn in Striche auf.
// Hinter dem Schweif glimmt die Bahn nach (uNach), wie auf einem lange belichteten Foto.
export const BOEGEN = [`
in vec2 aEcke;
in vec3 aA, aB;
in vec4 aInfo;
in vec2 aEcht;
uniform vec2 uPixel;
uniform float uZeit, uBreite, uDicke, uRuhig, uSpur, uNach, uKopie;      // uDicke: wirkliche Dicke, zählt nur aus der Nähe
uniform vec3 uFarben[4];
out vec2 vEcke;
out float vT, vAlter, vRaster, vStaerke, vEcht, vRand, vNah, vLicht;
out vec3 vFarbe;
${ROLLEN}${BAHN}
void main() {
  float w = acos(clamp(dot(aA, aB), -1., 1.)), spur = (aEcht.x > .5 ? .55 : .45) * uSpur, l0, l1;
  vAlter = (uZeit - aInfo.x) / max(aInfo.y, .01);
  float kopf = uRuhig > .5 ? 1. : clamp(vAlter, 0., 1.);
  vT = kopf * aEcke.x;
  vEcke = aEcke;
  vRaster = w * 34.;
  vFarbe = uFarben[int(aInfo.z)];
  vStaerke = aInfo.w;
  vEcht = aEcht.x; vLicht = aEcht.y;
  // Auf der flachen Karte verlässt eine Bahn das Bild am einen Rand und kommt am anderen wieder: Dafür die Kopie
  float bezug = bezugVon(aA), schub = 0.;
  bool weg = aInfo.y <= 0. || w < .002 || vAlter <= 0. || vAlter >= 1. + max(spur, uNach);
  if (uKopie > .5) {
    float ende = nahe(laengeVon(aB), bezug);
    weg = weg || abs(ende) <= PI;
    schub = -sign(ende) * 2. * PI;
  }
  vec3 n0 = kreis(aA, aB, w, vT), n1 = kreis(aA, aB, w, vT + .004), p0, p1;
  float h0 = scheitel(w, vT), h1 = scheitel(w, vT + .004);
  if (uK > .9999) { p0 = n0 * (1. + h0); p1 = n1 * (1. + h1); vRand = 0.; }
  else {
    l0 = nahe(laengeVon(n0), bezug) + schub; l1 = nahe(laengeVon(n1), bezug) + schub;
    p0 = rollen(l0, asin(clamp(n0.y, -1., 1.)), h0); p1 = rollen(l1, asin(clamp(n1.y, -1., 1.)), h1);
    vRand = l0;
  }
  vec4 a = uVP * vec4(p0, 1.), b = uVP * vec4(p1, 1.);
  vec2 r = b.xy / b.w * uPixel - a.xy / a.w * uPixel;
  float l = length(r), frisch = 1. - smoothstep(0., spur, vAlter - vT);
  r = l > 1e-4 ? r / l : vec2(1., 0.);
  float breite = max(uBreite, min(uDicke / max(a.w, .02), uPixel.y * .06)) * mix(.6, 1., aInfo.w) * mix(.7, 1., aEcht.y) * (uRuhig > .5 ? 1. : mix(.5, 1., frisch));
  vNah = uDicke > 0. ? smoothstep(.02, .16, a.w) : 1.;      // beim Mitfliegen: dicht vor der Kamera durchsichtig
  a.xy += vec2(-r.y, r.x) * aEcke.y * breite / uPixel * a.w;
  gl_Position = weg ? ${WEG} : a;
}`, `
${RAND}
in vec2 vEcke;
in float vT, vAlter, vRaster, vStaerke, vEcht, vNah, vLicht;
in vec3 vFarbe;
out vec4 farbe;
uniform float uRuhig, uSpur, uNach, uNachHell;
void main() {
  ${AMRAND}
  float q = vEcke.y * vEcke.y, kern = exp(-q * 20.), schein = exp(-q * 3.) * (1. - q);
  float spur = (vEcht > .5 ? .55 : .45) * uSpur, seit = vAlter - vT;      // seit: wann der Kopf hier durch kam, in Flugdauern
  float schweif = pow(clamp(1. - seit / spur, 0., 1.), 1.5), heiss = pow(schweif, 9.);
  if (uRuhig > .5) { schweif = .5; heiss = 0.; }      // ohne Bewegung: Die ganze Bahn blendet ein und wieder aus
  float glimmen = uNachHell * exp(-seit * 2.2 / max(uNach, .01)) * (1. - smoothstep(uNach * .6, 1. + uNach, vAlter));
  float hell = uRuhig > .5 ? sin(3.1415927 * clamp(vAlter / (1. + spur), 0., 1.)) * .7 : schweif * (1. + 2.6 * heiss) + glimmen;
  float striche = 1. - smoothstep(.22, .36, abs(fract(vT * vRaster) - .5));
  float linie = vEcht > .5 ? 1. : mix(1., striche, smoothstep(.46, .56, vT)) * (1. - smoothstep(.62, 1., vT));
  float a = min(kern + schein * .42 * schweif, 1.) * hell * linie * mix(.42, 1., vStaerke) * vNah * vLicht;
  if (a < .003) discard;
  // Kaum Deckung, fast nur Licht: Wo sich Bögen kreuzen, wird es heller statt matschig
  farbe = vec4(mix(vFarbe, vec3(1.), kern * .55 * heiss * min(vStaerke, 1.)) * a, min(a, 1.) * .22);
}`];

/** Der glühende Kopf eines Angriffs */
export const KOEPFE = [`
in vec2 aEcke;
in vec3 aA, aB;
in vec4 aInfo;
in vec2 aEcht;
uniform vec2 uPixel;
uniform float uZeit, uGroesse, uDicke, uKopie;
uniform vec3 uFarben[4];
out vec2 vEcke;
out float vHell, vRand;
out vec3 vFarbe;
${ROLLEN}${BAHN}
void main() {
  float w = acos(clamp(dot(aA, aB), -1., 1.)), t = (uZeit - aInfo.x) / max(aInfo.y, .01), bezug = bezugVon(aA), schub = 0.;
  bool weg = aInfo.y <= 0. || w < .002 || t <= 0. || t >= 1.;
  t = clamp(t, 0., 1.);
  if (uKopie > .5) {
    float ende = nahe(laengeVon(aB), bezug);
    weg = weg || abs(ende) <= PI;
    schub = -sign(ende) * 2. * PI;
  }
  vec3 n = kreis(aA, aB, w, t), p = n * (1. + scheitel(w, t));
  vRand = 0.;
  if (uK <= .9999) { vRand = nahe(laengeVon(n), bezug) + schub; p = rollen(vRand, asin(clamp(n.y, -1., 1.)), scheitel(w, t)); }
  vEcke = aEcke;
  vFarbe = uFarben[int(aInfo.z)];
  vHell = aInfo.w * mix(.3, 1., aEcht.y) * smoothstep(0., .04, t) * (aEcht.x > .5 ? 1. : 1. - smoothstep(.55, .95, t));
  vec4 q = uVP * vec4(p, 1.);
  q.xy += aEcke * max(uGroesse, min(uDicke / max(q.w, .02), uPixel.y * .12)) * mix(.5, 1., aInfo.w) * mix(.55, 1., aEcht.y) / uPixel * q.w;
  gl_Position = weg || vHell < .02 ? ${WEG} : q;
}`, `
${RAND}
in vec2 vEcke;
in float vHell;
in vec3 vFarbe;
out vec4 farbe;
void main() {
  ${AMRAND}
  float r = dot(vEcke, vEcke), kern = exp(-r * 34.), hof = exp(-r * 6.) * (1. - r);
  if (r > 1.) discard;
  farbe = vec4((mix(vFarbe, vec3(1.), .72) * kern * 4.2 + vFarbe * hof * .62) * vHell, 0.);
}`];

/** Einschlag: Lichtblitz und Druckwellen, die der Erdkrümmung folgen */
export const WELLEN = [`
in vec2 aEcke;
in vec3 aB, aA;
in vec4 aInfo;     // Zeitpunkt, Klasse, Stärke, besonders (Schweiz, eigener Sensor)
uniform float uZeit, uNachgluehen, uNahe;
uniform vec3 uFarben[4];
out vec2 vEcke;
out float vAlter, vStaerke, vBesonders, vRand;
out vec3 vFarbe;
${ROLLEN}
void main() {
  vAlter = uZeit - aInfo.x;
  vStaerke = aInfo.z; vBesonders = aInfo.w;
  vFarbe = uFarben[int(aInfo.y)];
  vEcke = aEcke;
  vec3 t = normalize(cross(vec3(0., 1., 0.), aB)), b = cross(aB, t);
  float weite = mix(.105, .26, vBesonders) * uNahe, l;
  vec3 p = ort(normalize(aB + (t * aEcke.x + b * aEcke.y) * weite), .0022, bezugVon(aB), l);
  vRand = l;
  gl_Position = aInfo.z <= 0. || vAlter < 0. || vAlter > uNachgluehen ? ${WEG} : uVP * vec4(p, 1.);
}`, `
${RAND}
in vec2 vEcke;
in float vAlter, vStaerke, vBesonders;
in vec3 vFarbe;
out vec4 farbe;
uniform float uNachgluehen, uRuhig;
float welle(float r, float alter, float tempo, float dauer) {
  if (alter < 0. || alter > dauer) return 0.;
  float front = 1. - exp(-alter * tempo), rest = 1. - alter / dauer;
  float d = r - front * .94;
  return (exp(-d * d * 2600.) + .34 * exp(min(d, 0.) * 11.) * step(d, 0.)) * rest * rest;
}
void main() {
  ${AMRAND}
  float r = length(vEcke);
  if (r > 1.) discard;
  float klein = mix(1., 2.4, vBesonders), q = r * klein;      // Blitz und Punkt bleiben auch beim grossen Einschlag gleich gross
  float blitz = exp(-vAlter * 7.) * mix(exp(-q * q * 900.) * 4. + exp(-q * q * 60.) * .5, exp(-q * q * 700.) * 11. + exp(-q * q * 46.) * 1.5, vBesonders);
  float boden = exp(-vAlter * 1.9) * exp(-q * q * 13.) * mix(.14, .42, vBesonders);
  float punkt = exp(-q * q * 1500.) * (1. - smoothstep(uNachgluehen * .35, uNachgluehen, vAlter)) * mix(.8, 1.5, vBesonders);
  float ringe = welle(r, vAlter, 2.5, 1.5) + .5 * welle(r, vAlter - .16, 1.9, 1.8);
  if (vBesonders > .5) ringe += .8 * welle(r, vAlter - .42, 1.5, 2.6) + .6 * welle(r, vAlter - .84, 1.3, 2.8);
  if (uRuhig > .5) { blitz = 0.; ringe = 0.; }
  float a = (blitz + boden + punkt + ringe * mix(.55, 1.25, vBesonders)) * vStaerke;
  if (a < .003) discard;
  farbe = vec4(mix(vFarbe, vec3(1.), clamp(blitz * .14 + ringe * .22 + punkt * .3, 0., .85)) * a, 0.);
}`];

/** Funken fliegen in Flugrichtung weiter und fallen zurück */
export const SPRITZER = [`
in vec2 aEcke;
in vec3 aB, aA;
in vec4 aInfo;
uniform float uZeit, uBreite, uNahe;
uniform vec3 uFarben[4];
out vec2 vLokal;
out float vLang, vBreite, vHell, vRand;
out vec3 vFarbe;
${ROLLEN}${BAND}${ZUFALL}
void main() {
  float nr = float(gl_InstanceID % ${FUNKEN}), alter = uZeit - aInfo.x;
  float z1 = zufall(vec2(nr, aInfo.x)), z2 = zufall(vec2(nr + 31., aInfo.x)), z3 = zufall(vec2(nr + 77., aInfo.x + 3.));
  float leben = .35 + .75 * z1, wucht = aInfo.z * mix(1., 1.7, aInfo.w) * uNahe;
  vec3 vor = aB * dot(aA, aB) - aA;      // so flog der Angriff zuletzt
  vor = length(vor) > .001 ? normalize(vor) : normalize(cross(vec3(0., 1., 0.), aB));
  vec3 quer = cross(aB, vor);
  float seite = z2 * 2. - 1., winkel = seite * abs(seite) * PI;
  vec3 r = vor * cos(winkel) + quer * sin(winkel);
  float weit = (.022 + .085 * z3) * wucht, hoch = (.05 + .11 * z1) * wucht, l;
  float t1 = max(alter, 0.), t0 = max(alter - .07, 0.), bezug = bezugVon(aB);
  vec3 a = ort(normalize(aB + r * weit * t0), max(hoch * t0 * (1. - t0 / leben), 0.) + .002, bezug, l);
  vec3 b = ort(normalize(aB + r * weit * t1), max(hoch * t1 * (1. - t1 / leben), 0.) + .002, bezug, l);
  vRand = l;
  vBreite = uBreite;
  float rest = 1. - alter / leben;
  vHell = 3.4 * rest * rest * aInfo.z;
  vFarbe = mix(uFarben[int(aInfo.y)], vec3(1.), .55 * rest);
  vec4 p = band(uVP * vec4(a, 1.), uVP * vec4(b, 1.), aEcke, uBreite, uBreite, vLokal, vLang);
  gl_Position = aInfo.z <= 0. || alter < 0. || alter > leben ? ${WEG} : p;
}`, `
${RAND}
in vec2 vLokal;
in float vLang, vBreite, vHell;
in vec3 vFarbe;
out vec4 farbe;
void main() {
  ${AMRAND}
  float ab = length(vec2(vLokal.x - clamp(vLokal.x, 0., vLang), vLokal.y));
  float a = (1. - smoothstep(vBreite - 1.2, vBreite, ab)) * mix(.15, 1., clamp(vLokal.x / max(vLang, 1.), 0., 1.));
  farbe = vec4(vFarbe * a * vHell, 0.);
}`];

/** Lichtsäule über besonderen Zielen: Schweiz und eigener Sensor */
export const STRAHLEN = [`
in vec2 aEcke;
in vec3 aB, aA;
in vec4 aInfo;
uniform float uZeit, uBreite, uNahe;
uniform vec3 uFarben[4];
out vec2 vLokal;
out float vLang, vAlter, vBreite, vRand;
out vec3 vFarbe;
${ROLLEN}${BAND}
void main() {
  vAlter = uZeit - aInfo.x;
  float l, bezug = bezugVon(aB), hoch = .42 * uNahe * (1. - exp(-max(vAlter, 0.) * 9.));
  vBreite = uBreite;
  vec4 p = band(uVP * vec4(ort(aB, .001, bezug, l), 1.), uVP * vec4(ort(aB, .001 + hoch, bezug, l), 1.), aEcke, uBreite, 0., vLokal, vLang);
  vRand = l;
  vFarbe = uFarben[int(aInfo.y)];
  gl_Position = aInfo.z <= 0. || aInfo.w < .5 || vAlter < 0. || vAlter > 2.6 ? ${WEG} : p;
}`, `
${RAND}
in vec2 vLokal;
in float vLang, vAlter, vBreite;
in vec3 vFarbe;
out vec4 farbe;
void main() {
  ${AMRAND}
  float q = vLokal.y / vBreite, hoch = clamp(vLokal.x / max(vLang, 1.), 0., 1.);
  float a = (exp(-q * q * 60.) * 2.6 + exp(-q * q * 7.) * .42 * (1. - q * q)) * pow(1. - hoch, 1.6) * exp(-vAlter * 1.7);
  farbe = vec4(mix(vFarbe, vec3(1.), .55 * exp(-q * q * 60.)) * a, 0.);
}`];
