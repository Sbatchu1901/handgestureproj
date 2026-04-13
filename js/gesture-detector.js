/**
 * gesture-detector.js
 * Analyzes 21 hand landmarks to determine the user's gesture.
 *
 * Redesigned for letter-by-letter writing:
 *  - DRAW:    Index finger only up → pen down, draw
 *  - MOVE:    Peace sign (index + middle) → pen up, reposition hand
 *  - CONFIRM: Thumbs up (thumb up, others curled) → submit for recognition
 *  - ERASE:   Open palm (all fingers up) → erase
 *  - IDLE:    Fist (all curled) → do nothing
 *
 * Landmark indices (MediaPipe):
 *   0: WRIST
 *   1-4: THUMB (CMC, MCP, IP, TIP)
 *   5-8: INDEX (MCP, PIP, DIP, TIP)
 *   9-12: MIDDLE (MCP, PIP, DIP, TIP)
 *   13-16: RING (MCP, PIP, DIP, TIP)
 *   17-20: PINKY (MCP, PIP, DIP, TIP)
 */

export const Gesture = {
  NONE: "none",
  DRAW: "draw",      // ☝️ Index only → pen down
  MOVE: "move",      // ✌️ Peace sign → pen up, reposition
  CONFIRM: "confirm", // 👍 Thumbs up → recognize text
  ERASE: "erase",    // 🖐️ Open palm → erase
  IDLE: "idle",      // ✊ Fist → do nothing
};

// Landmark indices
const WRIST = 0;
const THUMB_TIP = 4;
const THUMB_IP = 3;
const THUMB_MCP = 2;
const INDEX_TIP = 8;
const INDEX_DIP = 7;
const INDEX_PIP = 6;
const INDEX_MCP = 5;
const MIDDLE_TIP = 12;
const MIDDLE_DIP = 11;
const MIDDLE_PIP = 10;
const MIDDLE_MCP = 9;
const RING_TIP = 16;
const RING_DIP = 15;
const RING_PIP = 14;
const PINKY_TIP = 20;
const PINKY_DIP = 19;
const PINKY_PIP = 18;

// Smoothing — higher = more responsive (less lag), lower = smoother (more lag)
const SMOOTHING_FACTOR = 0.45;

export class GestureDetector {
  constructor() {
    this.smoothedX = null;
    this.smoothedY = null;
    this.previousGesture = Gesture.NONE;
    this.gestureFrameCount = 0;
    this._lastStableGesture = Gesture.NONE;
    this._lastDrawTime = 0; // timestamp of last DRAW frame

    // Per-gesture stability thresholds (in frames, ~30fps)
    // Higher = needs to be held longer before activating
    this._thresholds = {
      [Gesture.DRAW]:    3,   // ~100ms — fast, responsive drawing
      [Gesture.MOVE]:    5,   // ~170ms — moderate for pen lift
      [Gesture.CONFIRM]: 20,  // ~670ms — MUST hold thumbs up deliberately
      [Gesture.ERASE]:   6,   // ~200ms — moderate for erasing
      [Gesture.IDLE]:    4,   // ~130ms — quick idle detection
      [Gesture.NONE]:    3,
    };

    // Minimum pause after drawing before CONFIRM can trigger (ms)
    this._confirmCooldownMs = 500;
  }

  /**
   * Check if a finger is extended by comparing tip position to PIP joint.
   */
  _isFingerExtended(landmarks, tipIdx, pipIdx) {
    return landmarks[tipIdx].y < landmarks[pipIdx].y;
  }

  /**
   * Check if thumb is extended (uses x-axis since thumb moves laterally).
   */
  _isThumbExtended(landmarks) {
    const thumbTip = landmarks[THUMB_TIP];
    const thumbIP = landmarks[THUMB_IP];
    const wrist = landmarks[WRIST];
    const indexMCP = landmarks[INDEX_MCP];

    const palmCenterX = (wrist.x + indexMCP.x) / 2;

    const tipDist = Math.abs(thumbTip.x - palmCenterX);
    const ipDist = Math.abs(thumbIP.x - palmCenterX);

    return tipDist > ipDist;
  }

  /**
   * Check if thumb is pointing upward (for thumbs-up gesture).
   * Thumb tip should be significantly above thumb MCP, and thumb should be extended.
   */
  _isThumbUp(landmarks) {
    const thumbTip = landmarks[THUMB_TIP];
    const thumbMCP = landmarks[THUMB_MCP];

    // Thumb tip is well above thumb MCP (pointing up)
    const thumbPointingUp = thumbTip.y < thumbMCP.y - 0.05;
    // Thumb is extended
    const thumbExtended = this._isThumbExtended(landmarks);

    return thumbPointingUp && thumbExtended;
  }

  /**
   * Classify the current gesture from landmarks.
   * @param {Array} landmarks - 21 hand landmarks
   * @returns {{ gesture: string, position: {x, y}, rawPosition: {x, y}, fingers: Object }}
   */
  detect(landmarks) {
    if (!landmarks || landmarks.length < 21) {
      return { gesture: Gesture.NONE, position: null, rawPosition: null, fingers: null };
    }

    // Check which fingers are extended
    const thumbExtended = this._isThumbExtended(landmarks);
    const thumbUp = this._isThumbUp(landmarks);
    const indexExtended = this._isFingerExtended(landmarks, INDEX_TIP, INDEX_PIP);
    const middleExtended = this._isFingerExtended(landmarks, MIDDLE_TIP, MIDDLE_PIP);
    const ringExtended = this._isFingerExtended(landmarks, RING_TIP, RING_PIP);
    const pinkyExtended = this._isFingerExtended(landmarks, PINKY_TIP, PINKY_PIP);

    const extendedCount = [
      thumbExtended, indexExtended, middleExtended, ringExtended, pinkyExtended,
    ].filter(Boolean).length;

    let rawGesture;

    if (extendedCount >= 4) {
      // All/most fingers open → erase
      rawGesture = Gesture.ERASE;
    } else if (thumbUp && !indexExtended && !middleExtended && !ringExtended && !pinkyExtended) {
      // Only thumb up, all others curled → confirm / recognize
      rawGesture = Gesture.CONFIRM;
    } else if (indexExtended && middleExtended && !ringExtended && !pinkyExtended) {
      // Peace sign (index + middle) → move / reposition (pen up)
      rawGesture = Gesture.MOVE;
    } else if (indexExtended && !middleExtended && !ringExtended && !pinkyExtended) {
      // Only index finger → draw
      rawGesture = Gesture.DRAW;
    } else {
      // Fist or anything else → idle
      rawGesture = Gesture.IDLE;
    }

    // Track when drawing last happened
    if (rawGesture === Gesture.DRAW) {
      this._lastDrawTime = Date.now();
    }

    // Gesture stability — require N consistent frames before changing
    if (rawGesture === this.previousGesture) {
      this.gestureFrameCount++;
    } else {
      this.gestureFrameCount = 1;
      this.previousGesture = rawGesture;
    }

    // Get the per-gesture threshold
    const threshold = this._thresholds[rawGesture] || 3;

    let stableGesture;

    if (this.gestureFrameCount >= threshold) {
      // Extra guard for CONFIRM: must have a pause since last draw
      if (rawGesture === Gesture.CONFIRM) {
        const timeSinceDraw = Date.now() - this._lastDrawTime;
        if (timeSinceDraw < this._confirmCooldownMs) {
          // Too soon after drawing — treat as IDLE instead
          stableGesture = this._lastStableGesture || Gesture.IDLE;
        } else {
          stableGesture = rawGesture;
          this._lastStableGesture = rawGesture;
        }
      } else {
        stableGesture = rawGesture;
        this._lastStableGesture = rawGesture;
      }
    } else {
      stableGesture = this._lastStableGesture || Gesture.NONE;
    }

    // Get the index fingertip position (used for drawing & erasing)
    const rawX = landmarks[INDEX_TIP].x;
    const rawY = landmarks[INDEX_TIP].y;

    // Apply exponential moving average smoothing
    if (this.smoothedX === null) {
      this.smoothedX = rawX;
      this.smoothedY = rawY;
    } else {
      this.smoothedX = SMOOTHING_FACTOR * rawX + (1 - SMOOTHING_FACTOR) * this.smoothedX;
      this.smoothedY = SMOOTHING_FACTOR * rawY + (1 - SMOOTHING_FACTOR) * this.smoothedY;
    }

    return {
      gesture: stableGesture,
      position: { x: this.smoothedX, y: this.smoothedY },
      rawPosition: { x: rawX, y: rawY },
      fingers: {
        thumb: thumbExtended,
        index: indexExtended,
        middle: middleExtended,
        ring: ringExtended,
        pinky: pinkyExtended,
      },
    };
  }

  /**
   * Reset smoothing (e.g., when hand is lost).
   */
  reset() {
    this.smoothedX = null;
    this.smoothedY = null;
    this.previousGesture = Gesture.NONE;
    this.gestureFrameCount = 0;
    this._lastStableGesture = Gesture.NONE;
    this._lastDrawTime = 0;
  }
}
