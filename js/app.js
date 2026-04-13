/**
 * app.js
 * Main application orchestrator.
 * 
 * Redesigned for letter-by-letter writing flow:
 *   ☝️ Index finger  → Draw stroke
 *   ✌️ Peace sign    → Lift pen, reposition hand (between letters/strokes)
 *   👍 Thumbs up     → Submit drawing for text recognition
 *   🖐️ Open palm     → Erase
 *   ✊ Fist          → Idle / do nothing
 */

import { HandTracker } from "./hand-tracker.js";
import { GestureDetector, Gesture } from "./gesture-detector.js";
import { DrawingCanvas } from "./drawing-canvas.js";
import { TextRecognizer } from "./text-recognizer.js";

class App {
  constructor() {
    // Modules
    this.handTracker = new HandTracker();
    this.gestureDetector = new GestureDetector();
    this.drawingCanvas = null;
    this.textRecognizer = new TextRecognizer();

    // DOM elements
    this.video = document.getElementById("webcam");
    this.overlayCanvas = document.getElementById("overlay-canvas");
    this.drawCanvas = document.getElementById("draw-canvas");
    this.statusBadge = document.getElementById("status-badge");
    this.statusText = document.getElementById("status-text");
    this.statusIcon = document.getElementById("status-icon");
    this.recognizedText = document.getElementById("recognized-text");
    this.recognizeBtn = document.getElementById("recognize-btn");
    this.clearBtn = document.getElementById("clear-btn");
    this.undoBtn = document.getElementById("undo-btn");
    this.clearTextBtn = document.getElementById("clear-text-btn");
    this.colorSwatches = document.querySelectorAll(".color-swatch");
    this.colorPicker = document.getElementById("color-picker");
    this.penSizeSlider = document.getElementById("pen-size");
    this.penSizeValue = document.getElementById("pen-size-value");
    this.loadingOverlay = document.getElementById("loading-overlay");
    this.loadingStatus = document.getElementById("loading-status");
    this.methodBadge = document.getElementById("method-badge");
    this.confidenceBar = document.getElementById("confidence-bar");
    this.confidenceValue = document.getElementById("confidence-value");
    this.gestureGuide = document.getElementById("gesture-guide");
    this.toggleGuide = document.getElementById("toggle-guide");
    this.handSkeleton = document.getElementById("hand-skeleton");
    this.skeletonCtx = this.handSkeleton.getContext("2d");
    this.gestureOverlay = document.getElementById("gesture-overlay");
    this.gestureOverlayIcon = document.getElementById("gesture-overlay-icon");
    this.gestureOverlayText = document.getElementById("gesture-overlay-text");
    this.builtText = document.getElementById("built-text");
    this.letterCount = document.getElementById("letter-count");

    // State
    this.isRunning = false;
    this.previousGesture = Gesture.NONE;
    this.lastRecognizedText = "";
    this.fullText = ""; // Accumulated text from all recognitions
    this.isRecognizing = false;
    this.confirmCooldown = false; // Prevents rapid-fire confirms
    this.gestureOverlayTimeout = null;
  }

  /**
   * Initialize all systems and start the main loop.
   */
  async start() {
    try {
      this.loadingOverlay.classList.add("active");
      this._setLoadingStatus("Requesting camera access...");

      await this._startWebcam();
      this._setLoadingStatus("Loading hand tracking AI model...");

      await this.handTracker.init();
      this._setLoadingStatus("Initializing text recognition...");

      await this.textRecognizer.init();

      this.drawingCanvas = new DrawingCanvas(this.drawCanvas);
      // Larger default pen for comfortable air-writing
      this.drawingCanvas.setWidth(6);
      this._resizeCanvases();

      if (this.methodBadge) {
        this.methodBadge.textContent = this.textRecognizer.getMethodName();
      }

      this.loadingOverlay.classList.remove("active");

      // Show tutorial on first visit
      if (!localStorage.getItem("gesturedraw_tutorial_seen")) {
        this._showTutorial();
      } else {
        this.isRunning = true;
        this._loop();
      }

      console.log("🚀 App started successfully!");
    } catch (error) {
      console.error("Failed to start app:", error);
      this._showError(error.message);
    }
  }

  // ─── Private ────────────────────────────────────────

  async _startWebcam() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" },
        audio: false,
      });
      this.video.srcObject = stream;
      return new Promise((resolve) => {
        this.video.onloadedmetadata = () => { this.video.play(); resolve(); };
      });
    } catch (error) {
      throw new Error("Camera access denied. Please allow camera access and reload the page.");
    }
  }

  _resizeCanvases() {
    const container = document.getElementById("canvas-container");
    const width = container.clientWidth;
    const height = container.clientHeight;

    this.video.width = width;
    this.video.height = height;
    this.overlayCanvas.width = width;
    this.overlayCanvas.height = height;
    this.drawCanvas.width = width;
    this.drawCanvas.height = height;
    this.handSkeleton.width = width;
    this.handSkeleton.height = height;

    if (this.drawingCanvas) {
      this.drawingCanvas.resize(width, height);
    }
  }

  /**
   * Main render loop.
   */
  _loop() {
    if (!this.isRunning) return;

    const results = this.handTracker.detect(this.video);
    const landmarks = this.handTracker.getLandmarks();

    // Clear skeleton overlay
    this.skeletonCtx.clearRect(0, 0, this.handSkeleton.width, this.handSkeleton.height);

    if (landmarks) {
      this._drawHandSkeleton(landmarks);

      const { gesture, position } = this.gestureDetector.detect(landmarks);

      // Convert normalized coords to canvas pixels (mirrored)
      const canvasWidth = this.drawCanvas.width;
      const canvasHeight = this.drawCanvas.height;
      const px = (1 - position.x) * canvasWidth;
      const py = position.y * canvasHeight;

      this._updateStatus(gesture);

      // ── Handle gesture actions ──
      switch (gesture) {
        case Gesture.DRAW:
          // Pen down — draw at fingertip
          if (this.previousGesture !== Gesture.DRAW) {
            this.drawingCanvas.startStroke(px, py);
          } else {
            this.drawingCanvas.continueStroke(px, py);
          }
          break;

        case Gesture.MOVE:
          // Pen up — end any active stroke, show reposition cursor
          if (this.previousGesture === Gesture.DRAW) {
            this.drawingCanvas.endStroke();
          }
          break;

        case Gesture.CONFIRM:
          // Thumbs up — auto-recognize the drawing
          if (this.previousGesture === Gesture.DRAW) {
            this.drawingCanvas.endStroke();
          }
          if (!this.isRecognizing && !this.confirmCooldown) {
            this._showGestureOverlay("👍", "Recognizing...");
            this._recognizeText();
            // Cooldown to prevent rapid-fire (3s between recognitions)
            this.confirmCooldown = true;
            setTimeout(() => { this.confirmCooldown = false; }, 3000);
          }
          break;

        case Gesture.ERASE:
          // Open palm — erase near fingertip
          if (this.previousGesture === Gesture.DRAW) {
            this.drawingCanvas.endStroke();
          }
          this.drawingCanvas.erase(px, py);
          break;

        case Gesture.IDLE:
          // Fist — end any stroke, do nothing
          if (this.previousGesture === Gesture.DRAW) {
            this.drawingCanvas.endStroke();
          }
          break;

        default:
          if (this.previousGesture === Gesture.DRAW) {
            this.drawingCanvas.endStroke();
          }
      }

      // Render canvas
      this.drawingCanvas.render();

      // Draw cursor based on mode
      if (gesture === Gesture.DRAW) {
        this.drawingCanvas.drawCursor(px, py, "draw");
      } else if (gesture === Gesture.MOVE) {
        this.drawingCanvas.drawCursor(px, py, "move");
      } else if (gesture === Gesture.ERASE) {
        this.drawingCanvas.drawCursor(px, py, "erase");
      }

      this.previousGesture = gesture;
    } else {
      // No hand detected
      if (this.previousGesture === Gesture.DRAW) {
        this.drawingCanvas.endStroke();
      }
      this.gestureDetector.reset();
      this.previousGesture = Gesture.NONE;
      this._updateStatus(Gesture.NONE);
      this.drawingCanvas.render();
    }

    requestAnimationFrame(() => this._loop());
  }

  /**
   * Draw the hand skeleton on the overlay.
   */
  _drawHandSkeleton(landmarks) {
    const ctx = this.skeletonCtx;
    const w = this.handSkeleton.width;
    const h = this.handSkeleton.height;

    const connections = [
      [0,1],[1,2],[2,3],[3,4],
      [0,5],[5,6],[6,7],[7,8],
      [0,9],[9,10],[10,11],[11,12],
      [0,13],[13,14],[14,15],[15,16],
      [0,17],[17,18],[18,19],[19,20],
      [5,9],[9,13],[13,17],
    ];

    ctx.strokeStyle = "rgba(0, 245, 255, 0.4)";
    ctx.lineWidth = 2;
    for (const [i, j] of connections) {
      ctx.beginPath();
      ctx.moveTo((1 - landmarks[i].x) * w, landmarks[i].y * h);
      ctx.lineTo((1 - landmarks[j].x) * w, landmarks[j].y * h);
      ctx.stroke();
    }

    for (let i = 0; i < landmarks.length; i++) {
      const x = (1 - landmarks[i].x) * w;
      const y = landmarks[i].y * h;
      ctx.fillStyle = i === 8 ? "rgba(255, 100, 200, 0.9)" : "rgba(0, 245, 255, 0.6)";
      ctx.beginPath();
      ctx.arc(x, y, i === 8 ? 6 : 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /**
   * Update the status badge.
   */
  _updateStatus(gesture) {
    let icon, text, className;

    switch (gesture) {
      case Gesture.DRAW:
        icon = "✏️"; text = "Drawing"; className = "drawing";
        break;
      case Gesture.MOVE:
        icon = "✌️"; text = "Repositioning"; className = "moving";
        break;
      case Gesture.CONFIRM:
        icon = "👍"; text = "Recognizing"; className = "confirming";
        break;
      case Gesture.ERASE:
        icon = "🧹"; text = "Erasing"; className = "erasing";
        break;
      case Gesture.IDLE:
        icon = "✊"; text = "Idle"; className = "idle";
        break;
      default:
        icon = "👋"; text = "Show Hand"; className = "none";
    }

    this.statusIcon.textContent = icon;
    this.statusText.textContent = text;
    this.statusBadge.className = "status-badge " + className;
  }

  /**
   * Show a large gesture feedback overlay in the center of the canvas.
   */
  _showGestureOverlay(icon, text) {
    if (!this.gestureOverlay) return;
    this.gestureOverlayIcon.textContent = icon;
    this.gestureOverlayText.textContent = text;
    this.gestureOverlay.classList.add("active");

    clearTimeout(this.gestureOverlayTimeout);
    this.gestureOverlayTimeout = setTimeout(() => {
      this.gestureOverlay.classList.remove("active");
    }, 1500);
  }

  /**
   * Recognize the drawn text and append to the built-up word.
   */
  async _recognizeText() {
    if (!this.textRecognizer.ready || this.isRecognizing) return;

    const strokes = this.drawingCanvas.getStrokes();
    if (strokes.length === 0) {
      this._showGestureOverlay("❌", "Nothing drawn!");
      return;
    }

    this.isRecognizing = true;

    // Show loading state on button
    this.recognizeBtn.disabled = true;
    this.recognizeBtn.innerHTML = `
      <svg class="spinner" viewBox="0 0 24 24" width="18" height="18">
        <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="3" stroke-dasharray="30 70" />
      </svg>
      Recognizing...
    `;

    const imageDataUrl = this.drawingCanvas.exportForOCR();
    const result = await this.textRecognizer.recognize(strokes, imageDataUrl);

    // Restore button
    this.recognizeBtn.disabled = false;
    this.recognizeBtn.innerHTML = `
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M12 20h9M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>
      </svg>
      Recognize Text
    `;

    if (result.text) {
      const recognized = result.text.trim();
      // Append to the built-up text
      this.fullText += recognized;
      this._updateBuiltText();

      // Show last recognized chunk
      this._showRecognizedText(recognized);

      // Show alternative suggestions
      this._showAlternatives(result.alternatives || [], recognized);

      // Update confidence
      if (this.confidenceBar) {
        const pct = Math.round(result.confidence * 100);
        this.confidenceBar.style.width = pct + "%";
        this.confidenceValue.textContent = pct + "%";
      }

      // Clear canvas for the next letter
      this.drawingCanvas.clear();

      this._showGestureOverlay("✅", `"${recognized}"`);
    } else {
      this._showGestureOverlay("❓", "Couldn't recognize");
      this._showRecognizedText("Try writing more clearly");
      this._showAlternatives([], "");
    }

    this.isRecognizing = false;
  }

  /**
   * Show alternative suggestions as clickable chips.
   * Clicking one replaces the last recognized text with the chosen alternative.
   */
  _showAlternatives(alternatives, currentChoice) {
    const container = document.getElementById("alternatives-container");
    if (!container) return;

    container.innerHTML = "";

    if (!alternatives || alternatives.length === 0) {
      container.style.display = "none";
      return;
    }

    container.style.display = "flex";

    // Label
    const label = document.createElement("span");
    label.className = "alt-label";
    label.textContent = "Did you mean:";
    container.appendChild(label);

    for (const alt of alternatives) {
      const chip = document.createElement("button");
      chip.className = "alt-chip";
      chip.textContent = alt;
      chip.title = `Use "${alt}" instead`;
      chip.addEventListener("click", () => {
        // Replace the last recognized text with this alternative
        if (this.fullText.endsWith(currentChoice)) {
          this.fullText = this.fullText.slice(0, -currentChoice.length) + alt;
        } else {
          this.fullText += alt;
        }
        this._updateBuiltText();
        this._showRecognizedText(alt);
        this._showGestureOverlay("✅", `"${alt}"`);
        // Update the current choice for further replacements
        currentChoice = alt;
      });
      container.appendChild(chip);
    }
  }

  /**
   * Update the built-up text display.
   */
  _updateBuiltText() {
    if (this.builtText) {
      this.builtText.textContent = this.fullText || "—";
      // Letter count
      if (this.letterCount) {
        this.letterCount.textContent = this.fullText.length + " chars";
      }
    }
  }

  /**
   * Show recognized text with typewriter animation.
   */
  _showRecognizedText(text) {
    this.recognizedText.textContent = "";
    this.recognizedText.classList.add("typing");

    let i = 0;
    const typeInterval = setInterval(() => {
      if (i < text.length) {
        this.recognizedText.textContent += text[i];
        i++;
      } else {
        clearInterval(typeInterval);
        this.recognizedText.classList.remove("typing");
      }
    }, 30);
  }

  /**
   * Bind UI event handlers.
   */
  _bindEvents() {
    // Recognize button
    this.recognizeBtn.addEventListener("click", () => this._recognizeText());

    // Clear canvas button
    this.clearBtn.addEventListener("click", () => {
      if (this.drawingCanvas) {
        this.drawingCanvas.clear();
      }
    });

    // Undo button
    this.undoBtn.addEventListener("click", () => {
      if (this.drawingCanvas) this.drawingCanvas.undo();
    });

    // Clear text button — clears the accumulated text
    if (this.clearTextBtn) {
      this.clearTextBtn.addEventListener("click", () => {
        this.fullText = "";
        this._updateBuiltText();
        this.recognizedText.textContent = 'Draw a letter, then 👍 thumbs up to recognize';
        if (this.confidenceBar) {
          this.confidenceBar.style.width = "0%";
          this.confidenceValue.textContent = "0%";
        }
      });
    }

    // Color swatches
    this.colorSwatches.forEach((swatch) => {
      swatch.addEventListener("click", () => {
        document.querySelector(".color-swatch.active")?.classList.remove("active");
        swatch.classList.add("active");
        if (this.drawingCanvas) this.drawingCanvas.setColor(swatch.dataset.color);
      });
    });

    // Color picker
    if (this.colorPicker) {
      this.colorPicker.addEventListener("input", (e) => {
        if (this.drawingCanvas) this.drawingCanvas.setColor(e.target.value);
        document.querySelector(".color-swatch.active")?.classList.remove("active");
      });
    }

    // Pen size slider
    if (this.penSizeSlider) {
      this.penSizeSlider.addEventListener("input", (e) => {
        const size = parseInt(e.target.value);
        if (this.drawingCanvas) this.drawingCanvas.setWidth(size);
        if (this.penSizeValue) this.penSizeValue.textContent = size + "px";
      });
    }

    // Toggle gesture guide
    if (this.toggleGuide) {
      this.toggleGuide.addEventListener("click", () => {
        this.gestureGuide.classList.toggle("hidden");
        this.toggleGuide.textContent = this.gestureGuide.classList.contains("hidden")
          ? "Show Guide" : "Hide Guide";
      });
    }

    // Window resize
    window.addEventListener("resize", () => this._resizeCanvases());

    // Keyboard shortcuts
    document.addEventListener("keydown", (e) => {
      if (e.ctrlKey && e.key === "z") { e.preventDefault(); if (this.drawingCanvas) this.drawingCanvas.undo(); }
      if (e.key === "Delete") { e.preventDefault(); if (this.drawingCanvas) this.drawingCanvas.clear(); }
      if (e.key === "Enter") { e.preventDefault(); this._recognizeText(); }
      if (e.key === "Backspace" && !e.ctrlKey) {
        // Remove last character from built text
        e.preventDefault();
        if (this.fullText.length > 0) {
          this.fullText = this.fullText.slice(0, -1);
          this._updateBuiltText();
        }
      }
    });
  }

  _setLoadingStatus(text) {
    if (this.loadingStatus) this.loadingStatus.textContent = text;
  }

  _showError(message) {
    this.loadingOverlay.classList.add("active");
    this.loadingOverlay.innerHTML = `
      <div class="loading-content error-content">
        <div class="error-icon">⚠️</div>
        <h2>Something went wrong</h2>
        <p>${message}</p>
        <button onclick="location.reload()" class="btn btn-primary" style="margin-top: 1rem;">Retry</button>
      </div>
    `;
  }

  // ─── Tutorial ──────────────────────────────────

  _showTutorial() {
    const overlay = document.getElementById("tutorial-overlay");
    if (!overlay) { this.isRunning = true; this._loop(); return; }

    overlay.classList.add("active");
    this._tutorialSlide = 0;
    this._tutorialTotal = 5;

    const nextBtn = document.getElementById("tutorial-next");
    const skipBtn = document.getElementById("tutorial-skip");

    const closeTutorial = () => {
      overlay.classList.remove("active");
      localStorage.setItem("gesturedraw_tutorial_seen", "1");
      this.isRunning = true;
      this._loop();
    };

    const goToSlide = (index) => {
      const slides = document.querySelectorAll(".tutorial-slide");
      const dots = document.querySelectorAll(".tutorial-dots .dot");

      slides.forEach((s, i) => {
        s.classList.remove("active", "exit-left");
        if (i < index) s.classList.add("exit-left");
        if (i === index) s.classList.add("active");
      });

      dots.forEach((d, i) => {
        d.classList.toggle("active", i === index);
      });

      this._tutorialSlide = index;

      // Update button text on last slide
      if (index === this._tutorialTotal - 1) {
        nextBtn.textContent = "Start Drawing! 🚀";
      } else {
        nextBtn.textContent = "Next →";
      }
    };

    nextBtn.addEventListener("click", () => {
      if (this._tutorialSlide < this._tutorialTotal - 1) {
        goToSlide(this._tutorialSlide + 1);
      } else {
        closeTutorial();
      }
    });

    skipBtn.addEventListener("click", closeTutorial);
  }
}

// ─── Boot ────────────────────────────────────────

window.addEventListener("DOMContentLoaded", () => {
  const app = new App();
  app._bindEvents();
  app.start();
});
