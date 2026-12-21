import { JumpDetector, DrawingUtils, PoseLandmarker } from "./detector.js";
import { SoundPlayer } from "./sounds.js";
import { loadSettings, saveSettings } from "./storage.js";

const JUMPS_NEEDED = 10;

const $ = (id) => document.getElementById(id);
const show = (name) => ["home", "ring", "done"].forEach((s) => ($(s).hidden = s !== name));

const settings = loadSettings({ time: "06:30" });
const sound = new SoundPlayer();
const detector = new JumpDetector();

let alarmAt = null, wakeLock = null, stream = null, rafId = null, vibrateTimer = null;
let jumps = 0, ringStart = 0, ringing = false;

const persist = () => saveSettings(settings);

/* ---------- Scroll-wheel time picker ---------- */
const ITEM_H = 44;

function buildWheel(el, values) {
  el.innerHTML =
    `<div class="spacer"></div>` +
    values.map((v) => `<div class="item">${v}</div>`).join("") +
    `<div class="spacer"></div>`;
  const items = [...el.querySelectorAll(".item")];
  const index = () => Math.min(values.length - 1, Math.max(0, Math.round(el.scrollTop / ITEM_H)));
  const paint = () => {
    const i = index();
    items.forEach((it, k) => it.classList.toggle("selected", k === i));
  };

  let t;
  el.addEventListener("scroll", () => {
    paint();
    clearTimeout(t);
    t = setTimeout(saveTime, 150);
  });
  items.forEach((it, k) => (it.onclick = () => el.scrollTo({ top: k * ITEM_H, behavior: "smooth" })));

  return {
    get: () => values[index()],
    set: (v) => { el.scrollTop = Math.max(0, values.indexOf(v)) * ITEM_H; paint(); },
  };
}

const hours = buildWheel($("hourWheel"), Array.from({ length: 12 }, (_, i) => String(i + 1)));
const minutes = buildWheel($("minWheel"), Array.from({ length: 60 }, (_, i) => String(i).padStart(2, "0")));
const ampm = buildWheel($("ampmWheel"), ["AM", "PM"]);

// "HH:MM" (24h) <-> wheels
function readWheels() {
  const h12 = Number(hours.get());
  const h = (h12 % 12) + (ampm.get() === "PM" ? 12 : 0);
  return `${String(h).padStart(2, "0")}:${minutes.get()}`;
}

function setWheels(time) {
  const [h, m] = time.split(":").map(Number);
  hours.set(String(h % 12 || 12));
  minutes.set(String(m).padStart(2, "0"));
  ampm.set(h >= 12 ? "PM" : "AM");
}

function saveTime() {
  settings.time = readWheels();
  persist();
}

// Next ring time: today if still ahead, else tomorrow
function nextAlarm(time) {
  const [h, m] = time.split(":").map(Number);
  const t = new Date();
  t.setHours(h, m, 0, 0);
  if (t <= new Date()) t.setDate(t.getDate() + 1);
  return t;
}

function renderStatus() {
  const el = $("statusText");
  if (!alarmAt) {
    el.textContent = "No alarm set";
    el.classList.remove("on");
    return;
  }
  const mins = Math.ceil((alarmAt - new Date()) / 60000);
  const time = alarmAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  el.textContent = `Alarm set for ${time} · in ${Math.floor(mins / 60)}h ${mins % 60}m`;
  el.classList.add("on");
}

/* ---------- Permissions, sound and model (on a tap) ---------- */
async function prepare() {
  sound.unlock();
  try { wakeLock = await navigator.wakeLock?.request("screen"); } catch {}

  try {
    const s = await navigator.mediaDevices.getUserMedia({ video: true });
    s.getTracks().forEach((t) => t.stop());
  } catch {
    alert("Camera access is needed to count your jumps.");
    return false;
  }

  try {
    $("loading").textContent = "Getting ready…";
    await Promise.all([detector.load(), sound.load()]);
    $("loading").textContent = "";
  } catch {
    $("loading").textContent = "Couldn't load. Check your internet.";
    return false;
  }
  return true;
}

document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState === "visible" && (alarmAt || ringing)) {
    try { wakeLock = await navigator.wakeLock?.request("screen"); } catch {}
  }
});

// Warn before leaving the page while the alarm is ringing
window.addEventListener("beforeunload", (e) => {
  if (ringing) {
    e.preventDefault();
    e.returnValue = "";
  }
});

/* ---------- Alarm timer ---------- */
function tick() {
  if (alarmAt && alarmAt - new Date() <= 0) {
    alarmAt = null;
    startRinging();
  }
  renderStatus();
}
setInterval(tick, 1000);

$("setBtn").onclick = async () => {
  saveTime();
  if (!(await prepare())) return;
  alarmAt = nextAlarm(settings.time);
  renderStatus();
};

$("cancelBtn").onclick = () => {
  alarmAt = null;
  renderStatus();
};

$("homeBtn").onclick = () => show("home");

/* ---------- Ringing: only jumping stops it ---------- */
function updateCount() {
  $("count").textContent = jumps;
  $("bar").style.width = `${(jumps / JUMPS_NEEDED) * 100}%`;
}

// Open the page with ?debug to see what the detector reads
const DEBUG = new URLSearchParams(location.search).has("debug");
let frames = [];
function fps() {
  const now = performance.now();
  frames.push(now);
  frames = frames.filter((t) => now - t < 1000);
  return frames.length;
}

const HINTS = {
  none: "Get in front of the camera",
  hidden: "Step back — show shoulders to hips",
  ground: "JUMP!",
  air: "In the air! 🦘",
};

async function startRinging() {
  if (ringing) return;
  ringing = true;
  jumps = 0;
  ringStart = Date.now();
  detector.reset();

  $("needed").textContent = JUMPS_NEEDED;
  updateCount();
  show("ring");
  document.body.classList.add("ringing");

  sound.play();
  vibrateTimer = setInterval(() => navigator.vibrate?.(300), 800);

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false,
    });
  } catch {
    $("hint").textContent = "Camera blocked — allow it to stop the alarm";
    return;
  }

  const video = $("video");
  video.srcObject = stream;
  await video.play();
  await detector.load();

  const canvas = $("canvas");
  const ctx = canvas.getContext("2d");
  const drawer = new DrawingUtils(ctx);
  let lastTime = -1;

  const loop = () => {
    if (!ringing) return;
    // Some phones don't advance currentTime on live camera video, so don't rely on it
    const ts = performance.now();
    if (video.readyState >= 2 && video.videoWidth && ts > lastTime) {
      lastTime = ts;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;

      const { state, jumped, landmarks, rise } = detector.detect(video, ts);

      if (landmarks) {
        drawer.drawConnectors(landmarks, PoseLandmarker.POSE_CONNECTIONS, { color: "#ff7a1a", lineWidth: 4 });
        drawer.drawLandmarks(landmarks, { color: "#ffffff", radius: 3 });
      }
      $("hint").textContent = DEBUG
        ? `${state} · rise ${rise.toFixed(2)} · ${fps()} fps`
        : HINTS[state];

      if (jumped) {
        jumps++;
        updateCount();
        navigator.vibrate?.(60);
        if (jumps >= JUMPS_NEEDED) return finish();
      }
    }
    rafId = requestAnimationFrame(loop);
  };
  loop();
}

function finish() {
  ringing = false;
  sound.stop();
  clearInterval(vibrateTimer);
  cancelAnimationFrame(rafId);
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  document.body.classList.remove("ringing");

  const secs = Math.round((Date.now() - ringStart) / 1000);
  $("doneText").textContent = `${JUMPS_NEEDED} jumps in ${secs}s. Good morning!`;
  show("done");
}

/* ---------- Start up ---------- */
setWheels(settings.time);
renderStatus();
sound.load().catch(() => {});
