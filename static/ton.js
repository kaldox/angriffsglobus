// Ton: Jeder Einschlag klingt. Alles wird hier berechnet, Klangdateien gibt es keine.
// Man hört, was man sieht: Klangfarbe = Angriffsart, Tonhöhe = Ort (Westen tief, Osten hoch), links und rechts wie im Bild.
// Es klingen nur Angriffe mit echtem Ziel. Wo das Ziel unbekannt ist, gibt es auch nichts, was einschlagen könnte.

const LEITER = [0, 3, 5, 7, 10];     // Moll-Pentatonik: Darin klingt nichts schief, egal was zusammentrifft
const GRUNDTON = 110;                // A
const JE_SEKUNDE = 11;               // mehr Töne auf einmal wären nur noch Lärm
const LAUT = .5;

export class Ton {
  constructor() { this.ctx = null; this.vorrat = JE_SEKUNDE; this.zuletzt = 0; }

  get laeuft() { return this.ctx?.state === 'running'; }

  /** Einschalten. Browser erlauben Ton erst, wenn jemand geklickt oder eine Taste gedrückt hat. */
  async an() {
    if (!this.ctx) this.aufbauen();
    clearTimeout(this.schlaf);
    await this.ctx.resume();
    this.gleiten(this.summe.gain, LAUT, .6);
  }

  aus() {
    if (!this.ctx) return;
    this.gleiten(this.summe.gain, 0, .25);
    clearTimeout(this.schlaf);
    this.schlaf = setTimeout(() => this.ctx.suspend(), 900);
  }

  gleiten(regler, ziel, traege) { regler.setTargetAtTime(ziel, this.ctx.currentTime, traege); }

  aufbauen() {
    const c = this.ctx = new AudioContext();
    const presse = new DynamicsCompressorNode(c, { threshold: -16, ratio: 5, attack: .004, release: .25 });
    this.summe = new GainNode(c, { gain: 0 });
    this.summe.connect(presse).connect(c.destination);

    // Rauschen: Rohstoff für Druckwelle, Wind und Nachhall
    this.rauschen = c.createBuffer(1, c.sampleRate * 3, c.sampleRate);
    const r = this.rauschen.getChannelData(0);
    for (let i = 0; i < r.length; i++) r[i] = Math.random() * 2 - 1;
    const raum = c.createBuffer(2, c.sampleRate * 3.4, c.sampleRate);
    for (let k = 0; k < 2; k++) {
      const d = raum.getChannelData(k);
      let weich = 0;
      for (let i = 0; i < d.length; i++) {      // je später, desto dumpfer
        const t = i / d.length;
        weich += (Math.random() * 2 - 1 - weich) * (.75 - .6 * t);
        d[i] = weich * (1 - t) ** 3.2;
      }
    }
    this.hall = new ConvolverNode(c, { buffer: raum });
    this.hall.connect(new GainNode(c, { gain: .55 })).connect(this.summe);

    // Grundrauschen der Welt: zwei tiefe, leicht verstimmte Töne. Je mehr Angriffe pro Minute, desto offener klingen sie.
    this.dumpf = new BiquadFilterNode(c, { type: 'lowpass', frequency: 170, Q: .8 });
    this.dumpf.connect(new GainNode(c, { gain: .022 })).connect(this.summe);
    for (const [f, art] of [[GRUNDTON / 2, 'sawtooth'], [GRUNDTON / 2 * 1.004, 'sawtooth'], [GRUNDTON * .75, 'triangle']]) {
      const o = new OscillatorNode(c, { type: art, frequency: f });
      o.connect(this.dumpf);
      o.start();
    }
    const atem = new OscillatorNode(c, { frequency: .07 }), tiefe = new GainNode(c, { gain: 45 });
    atem.connect(tiefe).connect(this.dumpf.frequency);
    atem.start();

    // Fahrtwind beim Mitfliegen
    this.windton = new BiquadFilterNode(c, { type: 'bandpass', frequency: 300, Q: .9 });
    this.wind = new GainNode(c, { gain: 0 });
    const luft = new AudioBufferSourceNode(c, { buffer: this.rauschen, loop: true });
    luft.connect(this.windton).connect(this.wind).connect(this.summe);
    luft.start();
  }

  /** x: 0 = ruhig, 1 = so viele Angriffe wie zur Spitze des Tages */
  stimmung(x) { if (this.laeuft) this.gleiten(this.dumpf.frequency, 120 + 260 * Math.min(Math.max(x, 0), 1), 2); }

  /** x: 0 = steht, 1 = volle Fahrt */
  fahrtwind(x) {
    if (!this.laeuft) return;
    this.gleiten(this.wind.gain, .24 * x, .25);
    this.gleiten(this.windton.frequency, 220 + 620 * x, .4);
  }

  /** Ein Ton mit Hüllkurve: sofort da, klingt aus */
  stimme(ziel, frequenz, laut, dauer, art = 'sine') {
    const c = this.ctx, t = c.currentTime, o = new OscillatorNode(c, { type: art, frequency: frequenz }), g = new GainNode(c, { gain: 0 });
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(laut, t + .004);
    g.gain.exponentialRampToValueAtTime(1e-4, t + dauer);
    o.connect(g).connect(ziel);
    o.start(t);
    o.stop(t + dauer + .05);
    return o;
  }

  /** klasse wie auf dem Globus, laenge: Längengrad des Ziels, seite: -1 links bis 1 rechts, nah: 0 bis 1, besonders: Schweiz oder eigener Sensor */
  einschlag({ klasse, laenge, seite, nah, besonders }) {
    if (!this.laeuft) return;
    const c = this.ctx, t = c.currentTime;
    this.vorrat = Math.min(this.vorrat + (t - this.zuletzt) * JE_SEKUNDE, JE_SEKUNDE / 2);
    this.zuletzt = t;
    if (this.vorrat < 1 && !besonders) return;
    this.vorrat = Math.max(this.vorrat - 1, 0);

    const stufe = Math.round((laenge + 180) / 360 * 14);      // drei Oktaven rund um die Erde
    const f = GRUNDTON * 2 ** (Math.floor(stufe / 5) + LEITER[stufe % 5] / 12), laut = .15 + .27 * nah;
    const ort = new StereoPannerNode(c, { pan: Math.min(Math.max(seite, -1), 1) * .8 });
    ort.connect(this.summe);
    ort.connect(this.hall);
    if (klasse === 0) {                                       // Login: gezupft
      const klang = this.stimme(ort, f, laut * 1.2, .55, 'triangle'), g = new GainNode(c, { gain: f * 1.6 });
      g.gain.exponentialRampToValueAtTime(1, t + .12);
      const m = new OscillatorNode(c, { frequency: f * 2 });
      m.connect(g).connect(klang.frequency);
      m.start(t);
      m.stop(t + .6);
    } else if (klasse === 1) {                                // E-Mail: Holz
      this.stimme(ort, f, laut * 1.5, .4);
      this.stimme(ort, f * 3.9, laut * .5, .09);
    } else if (klasse === 2) {                                // Webseiten: Glas
      this.stimme(ort, f * 2, laut * .8, 1.3);
      this.stimme(ort, f * 5.52, laut * .28, .6);
    } else this.stoss(ort, f * 5, laut * 3, .11);             // Portscans und andere: ein Klopfen
    if (!besonders) return;
    const bums = this.stimme(ort, 118, 1, 1.3);               // Schweiz, eigener Sensor: Das spürt man
    bums.frequency.exponentialRampToValueAtTime(36, t + .32);
    this.stoss(ort, 240, .7, .45);
    this.stimme(ort, f * 3, laut * .7, 2.6);
    this.stimme(ort, f * 4.5, laut * .35, 2.2);
  }

  stoss(ziel, frequenz, laut, dauer) {
    const c = this.ctx, t = c.currentTime, q = new AudioBufferSourceNode(c, { buffer: this.rauschen });
    const g = new GainNode(c, { gain: laut });
    g.gain.exponentialRampToValueAtTime(1e-4, t + dauer);
    q.connect(new BiquadFilterNode(c, { type: 'bandpass', frequency: frequenz, Q: .7 })).connect(g).connect(ziel);
    q.start(t, Math.random() * 2);
    q.stop(t + dauer + .05);
  }
}
