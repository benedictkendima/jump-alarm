import { JumpDetector, DrawingUtils, PoseLandmarker } from "./detector.js";
import { SoundPlayer, SOUNDS } from "./sounds.js";
import { loadSettings, saveSettings, saveFile, loadFile } from "./storage.js";

const $ = (id) => document.getElementById(id);
const show = (name) => ["home", "ring", "done"].forEach((s) => ($(s).hidden = s !== name));

const settings = loadSettings({ sound: "classic", volume: 0.7, jumps: 10, sensitivity: "normal" });
const sound = new SoundPlayer();
const detector = new JumpDetector();

let alarmAt = null, wakeLock = null, stream = null, rafId = null, vibrateTimer = null;
let jumps = 0, ringStart = 0, ringing = false, previewing = false;

const persist = () => saveSettings(settings);

/* ---------- Sound settings ---------- */
function renderSounds() {
  $("soundGrid").innerHTML = Object.entries(SOUNDS)
    .map(([key, s]) =>
      `<button data-value="${key}" class="${settings.sound === key ? "active" : ""}">
         <span>${s.icon}</span>${s.name}
       </button>`)
    .join("");
}

function showCustomName(name) {
  $("customName").textContent = name ? `Your sound: ${name}` : "";
}

$("soundGrid").onclick = (e) => {
  const btn = e.target.closest("button");
  if (!btn) return;
  if (btn.dataset.value === "custom" && !sound.hasCustom()) return $("soundFile").click();
  settings.sound = btn.dataset.value;
  persist();
  renderSounds();
  if (previewing) sound.play(settings.sound);
};

$("soundFile").onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    await sound.setCustom(file);
  } catch {
    return alert("Couldn't read that audio file. Try an MP3 or WAV.");
  }
  await saveFile("customSound", file);
  settings.sound = "custom";
  persist();
  renderSounds();
  showCustomName(file.name);
};

$("volume").value = settings.volume;
sound.setVolume(settings.volume);
$("volume").oninput = (e) => {
  settings.volume = Number(e.target.value);
  sound.setVolume(settings.volume);
  persist();
};

function stopPreview() {
  sound.stop();
  previewing = false;
  $("previewBtn").textContent = "▶ Preview";
}

$("previewBtn").onclick = () => {
  if (previewing) return stopPreview();
  sound.play(settings.sound);
  previewing = true;
  $("previewBtn").textContent = "■ Stop";
};

/* ---------- Challenge settings ---------- */
function bindChips(id, key, parse = (v) => v, onChange) {
  const box = $(id);
  const paint = () =>
    box.querySelectorAll("button").forEach((b) =>
      b.classList.toggle("active", String(settings[key]) === b.dataset.value));
  box.onclick = (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    settings[key] = parse(btn.dataset.value);
    persist();
    paint();
    onChange?.();
  };
  paint();
}

bindChips("jumpChips", "jumps", Number);
bindChips("sensChips", "sensitivity", (v) => v, () => detector.setSensitivity(settings.sensitivity));
detector.setSensitivity(settings.sensitivity);

/* ---------- Permissions + model (on a tap) ---------- */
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
    $("loading").textContent = "Loading jump detector…";
    await detector.load();
    $("loading").textContent = "";
  } catch {
    $("loading").textContent = "Couldn't load the detector. Check your internet.";
    return false;
  }
  return true;
}

document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState === "visible" && (alarmAt || ringing)) {
    try { wakeLock = await navigator.wakeLock?.request("screen"); } catch {}
  }
});

/* ---------- Clock + alarm ---------- */
function tick() {
  const now = new Date();
  $("clock").textContent = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (!alarmAt) return;

  const ms = alarmAt - now;
  if (ms <= 0) {
    alarmAt = null;
    $("statusCard").hidden = true;
    startRinging();
    return;
  }
  const mins = Math.ceil(ms / 60000);
  $("statusIn").textContent = `in ${Math.floor(mins / 60)}h ${mins % 60}m`;
}
setInterval(tick, 1000);
tick();

$("setBtn").onclick = async () => {
  const v = $("time").value;
  if (!v) return alert("Pick a wake-up time first");
  if (!(await prepare())) return;

  const [h, m] = v.split(":").map(Number);
  const t = new Date();
  t.setHours(h, m, 0, 0);
  if (t <= new Date()) t.setDate(t.getDate() + 1);

  alarmAt = t;
  $("statusTime").textContent = t.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  $("statusCard").hidden = false;
  tick();
};

$("testBtn").onclick = async () => {
  if (await prepare()) startRinging();
};

$("cancelBtn").onclick = () => {
  alarmAt = null;
  $("statusCard").hidden = true;
};

$("homeBtn").onclick = () => show("home");

/* ---------- Ringing ---------- */
function updateCount() {
  $("count").textContent = jumps;
  $("bar").style.width = `${(jumps / settings.jumps) * 100}%`;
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
  stopPreview();
  jumps = 0;
  ringStart = Date.now();
  detector.reset();

  $("needed").textContent = settings.jumps;
  updateCount();
  show("ring");
  document.body.classList.add("ringing");

  sound.play(settings.sound);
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
        if (jumps >= settings.jumps) return finish();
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
  $("doneText").textContent = `${settings.jumps} jumps in ${secs}s. Good morning!`;
  show("done");
}

/* ---------- Start up ---------- */
renderSounds();
(async () => {
  const file = await loadFile("customSound");
  if (file) {
    try {
      await sound.setCustom(file);
      showCustomName(file.name);
    } catch {}
  } else if (settings.sound === "custom") {
    settings.sound = "classic";
    persist();
  }
  renderSounds();
})();
