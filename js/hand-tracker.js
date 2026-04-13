/**
 * hand-tracker.js
 * Initializes MediaPipe Hand Landmarker and processes video frames
 * to detect 21 hand landmarks per hand in real-time.
 */

const MEDIAPIPE_VERSION = "0.10.18";
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

let HandLandmarker;
let FilesetResolver;

export class HandTracker {
  constructor() {
    this.handLandmarker = null;
    this.lastVideoTime = -1;
    this.results = null;
    this.ready = false;
  }

  /**
   * Load the MediaPipe tasks-vision library and create HandLandmarker.
   */
  async init() {
    try {
      const vision = await import(
        `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/+esm`
      );

      HandLandmarker = vision.HandLandmarker;
      FilesetResolver = vision.FilesetResolver;

      const filesetResolver = await FilesetResolver.forVisionTasks(WASM_URL);

      this.handLandmarker = await HandLandmarker.createFromOptions(
        filesetResolver,
        {
          baseOptions: {
            modelAssetPath: MODEL_URL,
            delegate: "GPU",
          },
          runningMode: "VIDEO",
          numHands: 1,
          minHandDetectionConfidence: 0.5,
          minTrackingConfidence: 0.5,
        }
      );

      this.ready = true;
      console.log("✅ HandLandmarker initialized successfully");
      return true;
    } catch (error) {
      console.error("❌ Failed to initialize HandLandmarker:", error);
      throw error;
    }
  }

  /**
   * Detect hands in the current video frame.
   * @param {HTMLVideoElement} videoElement
   * @returns {Object|null} Detection results with landmarks and handedness
   */
  detect(videoElement) {
    if (!this.ready || !this.handLandmarker) return null;
    if (videoElement.currentTime === this.lastVideoTime) return this.results;

    this.lastVideoTime = videoElement.currentTime;

    try {
      this.results = this.handLandmarker.detectForVideo(
        videoElement,
        performance.now()
      );
    } catch (e) {
      // Silently handle detection errors (e.g., video not ready)
      return this.results;
    }

    return this.results;
  }

  /**
   * Get the landmarks for the first detected hand.
   * Each landmark has {x, y, z} normalized coordinates (0-1).
   * @returns {Array|null} Array of 21 landmark objects
   */
  getLandmarks() {
    if (!this.results || this.results.landmarks.length === 0) return null;
    return this.results.landmarks[0];
  }

  /**
   * Get handedness ("Left" or "Right") for the first detected hand.
   * Note: MediaPipe mirrors this — if using a front camera, "Left" means the user's right hand.
   */
  getHandedness() {
    if (
      !this.results ||
      !this.results.handednesses ||
      this.results.handednesses.length === 0
    )
      return null;
    return this.results.handednesses[0][0].categoryName;
  }

  destroy() {
    if (this.handLandmarker) {
      this.handLandmarker.close();
      this.handLandmarker = null;
    }
    this.ready = false;
  }
}
