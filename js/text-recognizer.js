/**
 * text-recognizer.js
 * 
 * Handwriting recognition with three approaches (in priority order):
 *  1. Google Input Tools — Google's handwriting recognition using stroke data
 *     (x, y, time arrays). Extremely accurate for handwritten characters.
 *  2. Chrome Handwriting Recognition API — native browser API (Chromium only)
 *  3. Tesseract.js — fallback OCR (worst for handwriting, last resort)
 */

export class TextRecognizer {
  constructor() {
    this.method = null;
    this.recognizer = null;      // Chrome native API recognizer
    this.tesseractWorker = null;
    this.ready = false;
    this.initializing = false;
  }

  /**
   * Initialize the recognizer.
   * Tries Google Input Tools first (always available), then native API, then Tesseract.
   */
  async init() {
    if (this.initializing) return;
    this.initializing = true;

    // Method 1: Google Input Tools (stroke-based, works everywhere)
    // We test it with a simple request to make sure it's reachable
    try {
      const testResult = await this._callGoogleInputTools([[[100, 200], [100, 200], [0, 50]]]);
      if (testResult !== null) {
        this.method = "google";
        this.ready = true;
        this.initializing = false;
        console.log("✅ Using Google Input Tools (stroke-based recognition)");
        return;
      }
    } catch (e) {
      console.warn("⚠️ Google Input Tools not reachable:", e.message);
    }

    // Method 2: Chrome Handwriting Recognition API
    if ("createHandwritingRecognizer" in navigator) {
      try {
        this.recognizer = await navigator.createHandwritingRecognizer({
          languages: ["en"],
        });
        this.method = "native";
        this.ready = true;
        this.initializing = false;
        console.log("✅ Using native Handwriting Recognition API");
        return;
      } catch (e) {
        console.warn("⚠️ Native Handwriting API failed:", e);
      }
    }

    // Method 3: Tesseract.js (fallback)
    try {
      console.log("⏳ Loading Tesseract.js (fallback)...");
      const Tesseract = await import(
        "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.esm.min.js"
      );
      const createWorker = Tesseract.createWorker || (Tesseract.default && Tesseract.default.createWorker);
      if (!createWorker) throw new Error("createWorker not found");
      this.tesseractWorker = await createWorker("eng");
      await this.tesseractWorker.setParameters({
        tessedit_pageseg_mode: "10", // Single character mode
      });
      this.method = "tesseract";
      this.ready = true;
      console.log("✅ Using Tesseract.js (OCR fallback)");
    } catch (e) {
      console.error("❌ Failed to initialize any text recognizer:", e);
    }

    this.initializing = false;
  }

  /**
   * Recognize text from strokes.
   * @param {Array} strokes - From DrawingCanvas.getStrokes()
   * @param {string} imageDataUrl - Canvas export for Tesseract fallback 
   * @returns {Promise<{text: string, confidence: number, method: string, alternatives: string[]}>}
   */
  async recognize(strokes, imageDataUrl) {
    if (!this.ready) {
      return { text: "", confidence: 0, method: "none", alternatives: [] };
    }

    if (this.method === "google") {
      return this._recognizeGoogle(strokes);
    } else if (this.method === "native") {
      return this._recognizeNative(strokes);
    } else {
      return this._recognizeTesseract(imageDataUrl);
    }
  }

  // ── Google Input Tools ────────────────────────────────

  /**
   * Call Google Input Tools with stroke data.
   * Stroke format: array of [ [x1,x2,...], [y1,y2,...], [t1,t2,...] ]
   */
  async _callGoogleInputTools(ink) {
    const url = "https://inputtools.google.com/request?itc=en-t-i0-handwrit&app=demopage";

    const payload = {
      app_version: 0.4,
      api_level: "537.36",
      device: navigator.userAgent,
      input_type: 0,
      options: "enable_pre_space",
      requests: [{
        writing_guide: {
        writing_area_width: 300,
          writing_area_height: 300,
        },
        ink: ink,
        language: "en",
      }],
    };

    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();

    // Response format: ["SUCCESS", [["", ["word1", "word2", ...], ...]]]
    if (data && data[0] === "SUCCESS" && data[1] && data[1][0] && data[1][0][1]) {
      return data[1][0][1]; // Array of suggestions
    }

    return null;
  }

  /**
   * Convert our stroke format to Google Input Tools ink format.
   * Our format: [ { points: [{x, y, t}, ...] } , ...]
   * Google format: [ [[x1,x2,...], [y1,y2,...], [t1,t2,...]], ... ]
   *
   * Key: We normalize coordinates to fit within a compact writing box.
   * Air-drawn letters can span 400+ pixels on a large canvas, but the
   * recognizer expects letter-sized ink (~200-300px writing area).
   */
  _strokesToInk(strokes) {
    // First pass: find bounding box of all points
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const startTime = strokes[0]?.points[0]?.t || Date.now();

    for (const stroke of strokes) {
      if (!stroke.points || stroke.points.length < 2) continue;
      for (const point of stroke.points) {
        minX = Math.min(minX, point.x);
        minY = Math.min(minY, point.y);
        maxX = Math.max(maxX, point.x);
        maxY = Math.max(maxY, point.y);
      }
    }

    // Compute scale to fit within a 300x300 writing guide with padding
    const TARGET_SIZE = 300;
    const PADDING = 30;
    const usable = TARGET_SIZE - 2 * PADDING;

    const rawWidth = maxX - minX || 1;
    const rawHeight = maxY - minY || 1;
    const scale = Math.min(usable / rawWidth, usable / rawHeight);

    // Center within the target area
    const scaledWidth = rawWidth * scale;
    const scaledHeight = rawHeight * scale;
    const offsetX = PADDING + (usable - scaledWidth) / 2;
    const offsetY = PADDING + (usable - scaledHeight) / 2;

    // Second pass: generate normalized ink
    const ink = [];
    for (const stroke of strokes) {
      if (!stroke.points || stroke.points.length < 2) continue;
      const xs = [];
      const ys = [];
      const ts = [];

      for (const point of stroke.points) {
        xs.push(Math.round((point.x - minX) * scale + offsetX));
        ys.push(Math.round((point.y - minY) * scale + offsetY));
        ts.push(Math.round(point.t - startTime));
      }

      ink.push([xs, ys, ts]);
    }

    return ink;
  }

  async _recognizeGoogle(strokes) {
    if (!strokes || strokes.length === 0) {
      return { text: "", confidence: 0, method: "google", alternatives: [] };
    }

    try {
      const ink = this._strokesToInk(strokes);
      if (ink.length === 0) {
        return { text: "", confidence: 0, method: "google", alternatives: [] };
      }

      // Debug: log the normalized ink being sent
      console.log(`📝 Recognizing ${strokes.length} stroke(s), ${ink.length} ink trace(s)`);
      for (let i = 0; i < ink.length; i++) {
        console.log(`  Stroke ${i}: ${ink[i][0].length} points, x:[${ink[i][0][0]}..${ink[i][0][ink[i][0].length-1]}], y:[${ink[i][1][0]}..${ink[i][1][ink[i][1].length-1]}]`);
      }

      const suggestions = await this._callGoogleInputTools(ink);
      console.log("📬 Google suggestions:", suggestions);

      if (suggestions && suggestions.length > 0) {
        return {
          text: suggestions[0],
          confidence: 0.95,
          method: "google",
          alternatives: suggestions.slice(1, 5),
        };
      }

      return { text: "", confidence: 0, method: "google", alternatives: [] };
    } catch (e) {
      console.error("Google Input Tools error:", e);
      return { text: "", confidence: 0, method: "google", alternatives: [] };
    }
  }

  // ── Chrome Native API ─────────────────────────────────

  async _recognizeNative(strokes) {
    if (!this.recognizer || strokes.length === 0) {
      return { text: "", confidence: 0, method: "native", alternatives: [] };
    }

    try {
      const drawing = this.recognizer.startDrawing({
        recognitionType: "text",
        inputType: "mouse",
      });

      for (const stroke of strokes) {
        const hwStroke = new HandwritingStroke();
        for (const point of stroke.points) {
          hwStroke.addPoint({ x: point.x, y: point.y, t: point.t });
        }
        drawing.addStroke(hwStroke);
      }

      const predictions = await drawing.getPrediction();
      drawing.clear();

      if (predictions && predictions.length > 0) {
        return {
          text: predictions[0].text,
          confidence: 1.0,
          method: "native",
          alternatives: predictions.slice(1, 5).map(p => p.text),
        };
      }

      return { text: "", confidence: 0, method: "native", alternatives: [] };
    } catch (e) {
      console.error("Native recognition error:", e);
      return { text: "", confidence: 0, method: "native", alternatives: [] };
    }
  }

  // ── Tesseract.js ──────────────────────────────────────

  async _recognizeTesseract(imageDataUrl) {
    if (!this.tesseractWorker || !imageDataUrl) {
      return { text: "", confidence: 0, method: "tesseract", alternatives: [] };
    }

    try {
      const result = await this.tesseractWorker.recognize(imageDataUrl);
      const text = result.data.text.trim();
      const confidence = result.data.confidence / 100;
      return { text, confidence, method: "tesseract", alternatives: [] };
    } catch (e) {
      console.error("Tesseract recognition error:", e);
      return { text: "", confidence: 0, method: "tesseract", alternatives: [] };
    }
  }

  // ── Utility ───────────────────────────────────────────

  getMethodName() {
    if (this.method === "google") return "Google Handwriting";
    if (this.method === "native") return "Handwriting API";
    if (this.method === "tesseract") return "Tesseract OCR";
    return "None";
  }

  async destroy() {
    if (this.tesseractWorker) await this.tesseractWorker.terminate();
    if (this.recognizer) this.recognizer = null;
    this.ready = false;
  }
}
