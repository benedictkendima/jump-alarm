// The one and only alarm sound
const ALARM_FILE = new URL("../sounds/wake-up-clip.mp3", import.meta.url).href;

export class SoundPlayer {
  constructor() {
    this.ctx = null;
    this.buffer = null;
    this.source = null;
    this.timer = null;
  }

  ensureCtx() {
    if (this.ctx) return;
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
  }

  // Must be called from a tap/click so the browser allows sound later
  unlock() {
    this.ensureCtx();
    this.ctx.resume();
  }

  async load() {
    if (this.buffer) return;
    this.ensureCtx();
    const res = await fetch(ALARM_FILE);
    this.buffer = await this.ctx.decodeAudioData(await res.arrayBuffer());
  }

  play() {
    this.stop();
    this.unlock();

    if (this.buffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.buffer;
      src.loop = true;
      src.connect(this.ctx.destination);
      src.start();
      this.source = src;
      return;
    }

    // Backup beep in case the clip failed to load
    const beep = () => {
      const t = this.ctx.currentTime;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = "square";
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.3, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      o.connect(g).connect(this.ctx.destination);
      o.start(t);
      o.stop(t + 0.3);
      this.timer = setTimeout(beep, 600);
    };
    beep();
  }

  stop() {
    clearTimeout(this.timer);
    this.timer = null;
    try { this.source?.stop(); } catch {}
    this.source = null;
  }
}
