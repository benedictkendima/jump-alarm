import { JumpDetector, DrawingUtils, PoseLandmarker } from "./detector.js";
import { SoundPlayer } from "./sounds.js";
import { loadSettings, saveSettings } from "./storage.js";

const JUMPS_NEEDED = 10;
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const $ = (id) => document.getElementById(id);
const show = (name) => ["home", "ring", "done"].forEach((s) => ($(s).hidden = s !== name));

const settings = loadSettings({ time: "07:00", days: [] });
const sound = new SoundPlayer();
const detector = new JumpDetector();

let alarmAt = null, wakeLock = null, stream = null, rafId = null, vibrateTimer = null;
let jumps = 0, ringStart = 0, ringing = false;

const persist = () => saveSettings(settings);

/* ---------- Repeat days ---------- */
function paintDays() {
  document.querySelectorAll("#days button").forEach((b) =>
    b.classList.toggle("active", settings.days.includes(Number(b.dataset.day))));
}

$("days").onclick = (e) => {
  const btn = e.target.closest("button");
  if (!btn) return;
  const d = Number(btn.dataset.day);
  settings.days = settings.days.includes(d)
    ? settings.days.filter((x) => x !== d)
    : [...settings.days, d];
  persist();
  paintDays();
  if (alarmAt) scheduleNext();
};

$("time").value = settings.time;
$("time").onchange = () => { settings.time = $("time").value; persist(); };

// Next ring time: today/tomorrow if no days picked, else the next picked day
function nextAlarm(time, days) {
  const [h, m] = time.split(":").map(Number);
  const now = new Date();
  for (let i = 0; i < 8; i++) {
    const t = new Date(now);
    t.setDate(now.getDate() + i);
    t.setHours(h, m, 0, 0);
    if (t > now && (days.length === 0 || days.includes(t.getDay()))) return t;
  }
  return null;
}

function scheduleNext() {
  alarmAt = nextAlarm(settings.time, settings.days);
  tick();
}

function renderStatus() {
  const el = $("statusText");
  if (!alarmAt) {
    el.textContent = "No alarm set";
    el.classList.remove("on");
    return;
  }
  const mins = Math.ceil((alarmAt - new Date()) / 60000);
  const time = alarmAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const repeat = settings.days.length ? " · repeats" : "";
  el.textContent = `Rings ${DAY_NAMES[alarmAt.getDay()]} ${time} · in ${Math.floor(mins / 60)}h ${mins % 60}m${repeat}`;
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
    alarmAt = settings.days.length ? nextAlarm(settings.time, settings.days) : null;
    startRinging();
  }
  renderStatus();
}
setInterval(tick, 1000);

$("setBtn").onclick = async () => {
  settings.time = $("time").value;
  if (!settings.time) return alert("Pick a wake-up time first");
  persist();
  if (!(await prepare())) return;
  scheduleNext();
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
    if (video.readyState >= 2 && video.currentTime !== lastTime) {
      lastTime = video.currentTime;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;

      const { state, jumped, landmarks } = detector.detect(video, performance.now());

      if (landmarks) {
        drawer.drawConnectors(landmarks, PoseLandmarker.POSE_CONNECTIONS, { color: "#ff7a1a", lineWidth: 4 });
        drawer.drawLandmarks(landmarks, { color: "#ffffff", radius: 3 });
      }
      $("hint").textContent = HINTS[state];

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
paintDays();
renderStatus();
sound.load().catch(() => {});
