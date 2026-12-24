// Leuchten: Das Bild entsteht zuerst mit Überhelligkeit (16-Bit-Gleitkomma). Was heller ist, als ein Bildschirm zeigen kann,
// strahlt in die Umgebung ab, wie bei einer Kamera. Kann der Grafikchip das nicht, malt globus.js direkt auf den Bildschirm.

const STUFEN = 6;          // so oft wird das Bild halbiert: Jede Stufe streut doppelt so weit
const GANZ = `
out vec2 vUv;
void main() { vUv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(vUv * 2. - 1., 0., 1.); }`;

/** Verkleinern mit 13 Proben (nach J. Jimenez). Beim ersten Mal bleibt nur, was heller ist als die Schwelle. */
const KLEINER = [GANZ, `
in vec2 vUv;
out vec4 farbe;
uniform sampler2D uBild;
uniform vec2 uTexel;
uniform float uSchwelle;
vec3 hol(float x, float y) { return min(texture(uBild, vUv + vec2(x, y) * uTexel).rgb, 30.); }
void main() {
  vec3 c = hol(0., 0.) * .125
    + (hol(-1., -1.) + hol(1., -1.) + hol(-1., 1.) + hol(1., 1.)) * .125
    + (hol(0., -2.) + hol(-2., 0.) + hol(2., 0.) + hol(0., 2.)) * .0625
    + (hol(-2., -2.) + hol(2., -2.) + hol(-2., 2.) + hol(2., 2.)) * .03125;
  if (uSchwelle > 0.) {
    float hell = max(c.r, max(c.g, c.b)), knie = clamp(hell - uSchwelle + .35, 0., .7);
    c *= max(knie * knie / 1.4, hell - uSchwelle) / max(hell, 1e-4);
  }
  farbe = vec4(c, 1.);
}`];

const GROESSER = [GANZ, `
in vec2 vUv;
out vec4 farbe;
uniform sampler2D uBild;
uniform vec2 uTexel;
uniform float uGewicht;
vec3 hol(float x, float y) { return texture(uBild, vUv + vec2(x, y) * uTexel).rgb; }
void main() {
  vec3 c = hol(0., 0.) * 4. + (hol(-1., 0.) + hol(1., 0.) + hol(0., -1.) + hol(0., 1.)) * 2.
    + hol(-1., -1.) + hol(1., -1.) + hol(-1., 1.) + hol(1., 1.);
  farbe = vec4(c / 16. * uGewicht, 1.);
}`];

/** Zum Schluss: Bild und Schein zusammen. Bis 0,8 bleiben die Farben genau so, wie sie in der Legende stehen, darüber
 *  laufen sie weich gegen Weiss, ohne den Farbton zu wechseln. */
const FERTIG = [GANZ, `
in vec2 vUv;
out vec4 farbe;
uniform sampler2D uBild, uGlanz;
uniform float uStaerke;
void main() {
  vec3 c = texture(uBild, vUv).rgb + texture(uGlanz, vUv).rgb * uStaerke;
  float m = max(c.r, max(c.g, c.b)), s = m <= .8 ? m : 1. - .2 * exp(-(m - .8) / .2);
  c = mix(c * s / max(m, 1e-4), vec3(s), smoothstep(1.2, 7., m) * .8);
  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.;      // gegen Streifen
  farbe = vec4(c, 1.);
}`];

export class Licht {
  /** Geht das auf diesem Gerät? An einer Probefläche geprüft, bevor der Globus seine eigene einrichtet. */
  static moeglich() {
    const gl = document.createElement('canvas').getContext('webgl2');
    const ja = !!gl?.getExtension('EXT_color_buffer_float');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return ja;
  }

  constructor(gl, bauen) {
    this.gl = gl;
    gl.getExtension('EXT_color_buffer_float');
    this.kleiner = bauen(KLEINER);
    this.groesser = bauen(GROESSER);
    this.fertig = bauen(FERTIG);
    this.leer = gl.createVertexArray();
    this.proben = Math.min(4, gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES)?.[0] || 0);
    this.b = this.h = 0;
  }

  /** Flächen anlegen. glatt: Kanten glätten (kostet am meisten). Gibt false zurück, wenn der Grafikchip nicht mitmacht. */
  groesse(b, h, glatt) {
    const gl = this.gl, n = glatt ? this.proben : 0;
    if (b === this.b && h === this.h && n === this.n) return true;
    this.weg();
    this.b = b; this.h = h; this.n = n;
    const bild = (format, breite, hoehe) => {
      const t = gl.createTexture(), f = gl.createFramebuffer();
      gl.activeTexture(gl.TEXTURE0 + 7);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, format, breite, hoehe);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      return { t, f, b: breite, h: hoehe };
    };
    const puffer = (format, ansatz) => {
      const r = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, r);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, format, b, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, ansatz, gl.RENDERBUFFER, r);
      return r;
    };
    this.bild = bild(gl.RGBA16F, b, h);
    if (n) {                                 // geglättet malen, danach zu einem gewöhnlichen Bild zusammenfassen
      this.malen = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.malen);
      this.puffer = [puffer(gl.RGBA16F, gl.COLOR_ATTACHMENT0), puffer(gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT)];
    } else {
      this.malen = this.bild.f;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.malen);
      this.puffer = [puffer(gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT)];
    }
    let gut = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    this.stufen = [];
    for (let i = 1; i <= STUFEN; i++) this.stufen.push(bild(gl.R11F_G11F_B10F, Math.max(b >> i, 1), Math.max(h >> i, 1)));
    gut &&= gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return gut;
  }

  weg() {
    const gl = this.gl;
    for (const x of [this.bild, ...(this.stufen || [])]) if (x) { gl.deleteTexture(x.t); gl.deleteFramebuffer(x.f); }
    if (this.n) gl.deleteFramebuffer(this.malen);
    for (const r of this.puffer || []) gl.deleteRenderbuffer(r);
    this.bild = this.malen = null;
    this.stufen = this.puffer = [];
    this.b = this.h = 0;
  }

  anfang() { this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, this.malen); }

  ende(staerke) {
    const gl = this.gl;
    if (this.n) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.malen);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.bild.f);
      gl.blitFramebuffer(0, 0, this.b, this.h, 0, 0, this.b, this.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
    }
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.leer);
    gl.activeTexture(gl.TEXTURE0 + 7);
    const malen = (prog, von, nach) => {
      gl.useProgram(prog.p);
      gl.bindFramebuffer(gl.FRAMEBUFFER, nach?.f ?? null);
      gl.viewport(0, 0, nach?.b ?? this.b, nach?.h ?? this.h);
      gl.bindTexture(gl.TEXTURE_2D, von.t);
      gl.uniform1i(prog.u.uBild, 7);
      if (prog.u.uTexel) gl.uniform2f(prog.u.uTexel, 1 / von.b, 1 / von.h);
      return prog.u;
    };
    let von = this.bild;
    this.stufen.forEach((s, i) => {
      gl.uniform1f(malen(this.kleiner, von, s).uSchwelle, i ? 0 : .95);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      von = s;
    });
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = this.stufen.length - 1; i > 0; i--) {
      gl.uniform1f(malen(this.groesser, this.stufen[i], this.stufen[i - 1]).uGewicht, .82);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND);
    const u = malen(this.fertig, this.bild, null);
    gl.activeTexture(gl.TEXTURE0 + 6);
    gl.bindTexture(gl.TEXTURE_2D, this.stufen[0].t);
    gl.uniform1i(u.uGlanz, 6);
    gl.uniform1f(u.uStaerke, staerke);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
