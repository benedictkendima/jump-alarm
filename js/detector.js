import {
  PoseLandmarker,
  FilesetResolver,
  DrawingUtils,
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs";

export { PoseLandmarker, DrawingUtils };

const WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
const MODEL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";

// How far the body must rise (as a fraction of torso length) to count as "in the air"
const JUMP_UP = 0.12;
// Back below this = landed
const JUMP_DOWN = 0.05;
// Ignore double counts closer together than this
const MIN_GAP_MS = 250;
const MIN_VIS = 0.3;

export class JumpDetector {
  constructor() {
    this.landmarker = null;
    this.reset();
  }

  reset() {
    this.baseline = null;
    this.inAir = false;
    this.lastJump = 0;
    this.rise = 0;
  }

  async load() {
    if (this.landmarker) return;
    const vision = await FilesetResolver.forVisionTasks(WASM);
    const opts = (delegate) => ({
      baseOptions: { modelAssetPath: MODEL, delegate },
      runningMode: "VIDEO",
      numPoses: 1,
    });
    try {
      this.landmarker = await PoseLandmarker.createFromOptions(vision, opts("GPU"));
    } catch {
      this.landmarker = await PoseLandmarker.createFromOptions(vision, opts("CPU"));
    }
  }

  // Returns { state: "none" | "hidden" | "ground" | "air", jumped, landmarks, rise }
  detect(video, timestamp) {
    const res = this.landmarker.detectForVideo(video, timestamp);
    const lm = res.landmarks?.[0];
    if (!lm) return { state: "none", jumped: false, rise: 0 };
    return { ...this.update(lm, timestamp), landmarks: lm, rise: this.rise };
  }

  isVisible(points, all) {
    // Some browsers report visibility as 0 for every point; then only check the frame
    const hasVis = all.some((p) => (p.visibility ?? 0) > 0);
    return points.every((p) =>
      p.y > -0.05 && p.y < 1.05 && p.x > -0.05 && p.x < 1.05 &&
      (!hasVis || p.visibility >= MIN_VIS));
  }

  update(lm, now) {
    const [ls, rs, lh, rh] = [lm[11], lm[12], lm[23], lm[24]];
    if (!this.isVisible([ls, rs, lh, rh], lm)) return { state: "hidden", jumped: false };

    const shoulderY = (ls.y + rs.y) / 2;
    const hipY = (lh.y + rh.y) / 2;
    const torso = hipY - shoulderY;
    if (torso < 0.04) return { state: "hidden", jumped: false };

    // Track the middle of the torso: it moves up in a jump, not when you bend or wave
    const bodyY = (shoulderY + hipY) / 2;
    this.baseline ??= bodyY;
    this.rise = (this.baseline - bodyY) / torso; // y grows downward

    if (!this.inAir) {
      if (this.rise > JUMP_UP) this.inAir = true;
      else this.baseline = 0.92 * this.baseline + 0.08 * bodyY; // follow standing position
      return { state: this.inAir ? "air" : "ground", jumped: false };
    }

    if (this.rise < JUMP_DOWN) {
      this.inAir = false;
      if (now - this.lastJump < MIN_GAP_MS) return { state: "ground", jumped: false };
      this.lastJump = now;
      return { state: "ground", jumped: true };
    }
    return { state: "air", jumped: false };
  }
}
