export const SOUNDS = {
  classic: { name: "Classic", icon: "⏰" },
  siren:   { name: "Siren",   icon: "🚨" },
  digital: { name: "Digital", icon: "📟" },
  chime:   { name: "Chime",   icon: "🎐" },
  custom:  { name: "My sound", icon: "🎵" },
};

export class SoundPlayer {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.timer = null;
    this.source = null;
    this.customBuffer = null;
    this.volume = 0.7;
  }

  ensureCtx() {
    if (this.ctx) return;
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(this.ctx.destination);
  }

  // Must be called from a tap/click so the browser allows sound later
  unlock() {
    this.ensureCtx();
    this.ctx.resume();
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  async setCustom(file) {
    this.ensureCtx();
    const data = await file.arrayBuffer();
    this.customBuffer = await this.ctx.decodeAudioData(data);
  }

  hasCustom() {
    return !!this.customBuffer;
  }

  tone(freq, start, dur, type = "square", gain = 0.3, endFreq = null) {
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, start);
    if (endFreq) o.frequency.linearRampToValueAtTime(endFreq, start + dur);
    g.gain.setValueAtTime(gain, start);
    g.gain.exponentialRampToValueAtTime(0.001, start + dur);
    o.connect(g).connect(this.master);
    o.start(start);
    o.stop(start + dur);
  }

  // Plays one round of a pattern, returns ms until the next round
  pattern(name) {
    const t = this.ctx.currentTime;
    switch (name) {
      case "siren":
        this.tone(600, t, 0.6, "sawtooth", 0.2, 1200);
        this.tone(1200, t + 0.6, 0.6, "sawtooth", 0.2, 600);
        return 1200;
      case "digital":
        for (let i = 0; i < 4; i++) this.tone(1400, t + i * 0.09, 0.05, "triangle", 0.35);
        return 800;
      case "chime":
        [523.25, 659.25, 783.99].forEach((f, i) => this.tone(f, t + i * 0.25, 0.8, "sine", 0.4));
        return 1500;
      default: // classic
        this.tone(880, t, 0.12);
        this.tone(880, t + 0.18, 0.12);
        return 700;
    }
  }

  play(name) {
    this.stop();
    this.unlock();

    if (name === "custom" && this.customBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.customBuffer;
      src.loop = true;
      src.connect(this.master);
      src.start();
      this.source = src;
      return;
    }

    const run = () => {
      const ms = this.pattern(name);
      this.timer = setTimeout(run, ms);
    };
    run();
  }

  stop() {
    clearTimeout(this.timer);
    this.timer = null;
    try { this.source?.stop(); } catch {}
    this.source = null;
  }
}
