import {
  PoseLandmarker,
  FilesetResolver,
  DrawingUtils,
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs";

export { PoseLandmarker, DrawingUtils };

const WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
const MODEL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";

// How high the hips must rise (as a fraction of torso length) to count as a jump
export const SENSITIVITY = { easy: 0.15, normal: 0.2, hard: 0.28 };
const MIN_VIS = 0.5;

export class JumpDetector {
  constructor() {
    this.landmarker = null;
    this.setSensitivity("normal");
    this.reset();
  }

  setSensitivity(level) {
    this.up = SENSITIVITY[level] ?? SENSITIVITY.normal;
    this.down = this.up * 0.4;
  }

  reset() {
    this.baseline = null;
    this.inAir = false;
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

  // Returns { state: "none" | "hidden" | "ground" | "air", jumped, landmarks }
  detect(video, timestamp) {
    const res = this.landmarker.detectForVideo(video, timestamp);
    const lm = res.landmarks?.[0];
    if (!lm) return { state: "none", jumped: false };
    return { ...this.update(lm), landmarks: lm };
  }

  update(lm) {
    const [ls, rs, lh, rh] = [lm[11], lm[12], lm[23], lm[24]];
    if ([ls, rs, lh, rh].some((p) => (p.visibility ?? 1) < MIN_VIS)) {
      return { state: "hidden", jumped: false };
    }

    const hipY = (lh.y + rh.y) / 2;
    const torso = hipY - (ls.y + rs.y) / 2;
    if (torso < 0.05) return { state: "hidden", jumped: false };

    this.baseline ??= hipY;
    const rise = (this.baseline - hipY) / torso; // y grows downward

    if (!this.inAir) {
      if (rise > this.up) this.inAir = true;
      else this.baseline = 0.9 * this.baseline + 0.1 * hipY; // follow standing position
      return { state: this.inAir ? "air" : "ground", jumped: false };
    }

    if (rise < this.down) {
      this.inAir = false;
      return { state: "ground", jumped: true };
    }
    return { state: "air", jumped: false };
  }
}
