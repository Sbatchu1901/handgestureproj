/**
 * drawing-canvas.js
 * Manages the drawing canvas — renders smooth lines from tracked points,
 * records stroke data for handwriting recognition, and supports undo/clear/erase.
 */

export class DrawingCanvas {
  /**
   * @param {HTMLCanvasElement} canvas - The canvas element to draw on
   */
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");

    // Drawing state
    this.isDrawing = false;
    this.strokes = []; // Array of strokes, each stroke is array of {x, y, t}
    this.currentStroke = null;

    // Style
    this.penColor = "#00f5ff"; // Cyan neon
    this.penWidth = 4;
    this.eraserRadius = 30;

    // For smooth Bézier rendering
    this.lastPoint = null;

    // Off-screen buffer for persistent strokes
    this.bufferCanvas = document.createElement("canvas");
    this.bufferCtx = this.bufferCanvas.getContext("2d");
  }

  /**
   * Resize canvas to match its display size.
   */
  resize(width, height) {
    this.canvas.width = width;
    this.canvas.height = height;
    this.bufferCanvas.width = width;
    this.bufferCanvas.height = height;
    this._redrawAll();
  }

  /**
   * Start a new stroke at the given position.
   * @param {number} x - X position in pixels
   * @param {number} y - Y position in pixels
   */
  startStroke(x, y) {
    if (this.isDrawing) return;
    this.isDrawing = true;
    this.currentStroke = [{ x, y, t: Date.now() }];
    this.lastPoint = { x, y };
  }

  /**
   * Continue the current stroke to a new position.
   * @param {number} x - X position in pixels
   * @param {number} y - Y position in pixels
   */
  continueStroke(x, y) {
    if (!this.isDrawing || !this.currentStroke) return;

    const point = { x, y, t: Date.now() };
    this.currentStroke.push(point);

    // Draw the segment on the buffer canvas
    this._drawSegment(this.bufferCtx, this.lastPoint, point);
    this.lastPoint = point;
  }

  /**
   * End the current stroke and save it.
   */
  endStroke() {
    if (!this.isDrawing || !this.currentStroke) return;
    this.isDrawing = false;

    if (this.currentStroke.length > 1) {
      this.strokes.push({
        points: this.currentStroke,
        color: this.penColor,
        width: this.penWidth,
      });
    }
    this.currentStroke = null;
    this.lastPoint = null;
  }

  /**
   * Erase content near the given position.
   * @param {number} x - Erase center X
   * @param {number} y - Erase center Y
   */
  erase(x, y) {
    // Use destination-out composite to erase
    this.bufferCtx.save();
    this.bufferCtx.globalCompositeOperation = "destination-out";
    this.bufferCtx.beginPath();
    this.bufferCtx.arc(x, y, this.eraserRadius, 0, Math.PI * 2);
    this.bufferCtx.fill();
    this.bufferCtx.restore();

    // Also remove points from strokes that are near the eraser
    this.strokes = this.strokes.filter((stroke) => {
      const remainingPoints = stroke.points.filter((p) => {
        const dx = p.x - x;
        const dy = p.y - y;
        return Math.sqrt(dx * dx + dy * dy) > this.eraserRadius;
      });
      return remainingPoints.length > 1;
    });
  }

  /**
   * Undo the last stroke.
   */
  undo() {
    if (this.strokes.length === 0) return;
    this.strokes.pop();
    this._redrawAll();
  }

  /**
   * Clear the entire canvas.
   */
  clear() {
    this.strokes = [];
    this.currentStroke = null;
    this.isDrawing = false;
    this.lastPoint = null;
    this.bufferCtx.clearRect(
      0,
      0,
      this.bufferCanvas.width,
      this.bufferCanvas.height
    );
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  /**
   * Render the buffer to the visible canvas.
   * Call this each frame.
   */
  render() {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.ctx.drawImage(this.bufferCanvas, 0, 0);
  }

  /**
   * Draw a cursor indicator at the given position.
   * @param {number} x
   * @param {number} y
   * @param {string} mode - "draw", "erase", or "move"
   */
  drawCursor(x, y, mode) {
    this.ctx.save();
    if (mode === "erase") {
      // Eraser circle
      this.ctx.strokeStyle = "rgba(255, 100, 100, 0.8)";
      this.ctx.lineWidth = 2;
      this.ctx.setLineDash([5, 5]);
      this.ctx.beginPath();
      this.ctx.arc(x, y, this.eraserRadius, 0, Math.PI * 2);
      this.ctx.stroke();
    } else if (mode === "move") {
      // Move/reposition crosshair — shows pen is up
      this.ctx.strokeStyle = "rgba(255, 210, 80, 0.7)";
      this.ctx.lineWidth = 1.5;
      this.ctx.setLineDash([4, 4]);
      // Outer ring
      this.ctx.beginPath();
      this.ctx.arc(x, y, 14, 0, Math.PI * 2);
      this.ctx.stroke();
      // Crosshair lines
      this.ctx.setLineDash([]);
      this.ctx.beginPath();
      this.ctx.moveTo(x - 20, y); this.ctx.lineTo(x - 8, y);
      this.ctx.moveTo(x + 8, y); this.ctx.lineTo(x + 20, y);
      this.ctx.moveTo(x, y - 20); this.ctx.lineTo(x, y - 8);
      this.ctx.moveTo(x, y + 8); this.ctx.lineTo(x, y + 20);
      this.ctx.stroke();
      // Center dot
      this.ctx.fillStyle = "rgba(255, 210, 80, 0.6)";
      this.ctx.beginPath();
      this.ctx.arc(x, y, 3, 0, Math.PI * 2);
      this.ctx.fill();
    } else {
      // Pen dot (draw mode)
      this.ctx.fillStyle = this.penColor;
      this.ctx.shadowColor = this.penColor;
      this.ctx.shadowBlur = 12;
      this.ctx.beginPath();
      this.ctx.arc(x, y, this.penWidth + 2, 0, Math.PI * 2);
      this.ctx.fill();
    }
    this.ctx.restore();
  }

  /**
   * Set pen color.
   * @param {string} color - CSS color value
   */
  setColor(color) {
    this.penColor = color;
  }

  /**
   * Set pen width.
   * @param {number} width
   */
  setWidth(width) {
    this.penWidth = width;
  }

  /**
   * Get all strokes for recognition.
   * @returns {Array} Array of stroke objects with points
   */
  getStrokes() {
    return this.strokes;
  }

  /**
   * Export the drawing as a white-background image for OCR fallback.
   * @returns {string} Data URL of the canvas image
   */
  exportForOCR() {
    const exportCanvas = document.createElement("canvas");
    exportCanvas.width = this.canvas.width;
    exportCanvas.height = this.canvas.height;
    const ctx = exportCanvas.getContext("2d");

    // White background
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);

    // Redraw strokes in black for max contrast
    for (const stroke of this.strokes) {
      if (stroke.points.length < 2) continue;
      ctx.strokeStyle = "#000000";
      ctx.lineWidth = stroke.width + 2;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
      for (let i = 1; i < stroke.points.length; i++) {
        const prev = stroke.points[i - 1];
        const curr = stroke.points[i];
        const midX = (prev.x + curr.x) / 2;
        const midY = (prev.y + curr.y) / 2;
        ctx.quadraticCurveTo(prev.x, prev.y, midX, midY);
      }
      const last = stroke.points[stroke.points.length - 1];
      ctx.lineTo(last.x, last.y);
      ctx.stroke();
    }

    return exportCanvas.toDataURL("image/png");
  }

  // ─── Private ────────────────────────────────────────────────

  /**
   * Draw a smooth segment between two points.
   */
  _drawSegment(ctx, from, to) {
    ctx.strokeStyle = this.penColor;
    ctx.lineWidth = this.penWidth;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.shadowColor = this.penColor;
    ctx.shadowBlur = 8;

    ctx.beginPath();
    ctx.moveTo(from.x, from.y);

    // Quadratic curve through midpoint for smoothness
    const midX = (from.x + to.x) / 2;
    const midY = (from.y + to.y) / 2;
    ctx.quadraticCurveTo(from.x, from.y, midX, midY);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();

    ctx.shadowBlur = 0;
  }

  /**
   * Redraw all saved strokes onto the buffer canvas.
   */
  _redrawAll() {
    this.bufferCtx.clearRect(
      0,
      0,
      this.bufferCanvas.width,
      this.bufferCanvas.height
    );

    for (const stroke of this.strokes) {
      if (stroke.points.length < 2) continue;

      this.bufferCtx.strokeStyle = stroke.color;
      this.bufferCtx.lineWidth = stroke.width;
      this.bufferCtx.lineCap = "round";
      this.bufferCtx.lineJoin = "round";
      this.bufferCtx.shadowColor = stroke.color;
      this.bufferCtx.shadowBlur = 8;

      this.bufferCtx.beginPath();
      this.bufferCtx.moveTo(stroke.points[0].x, stroke.points[0].y);

      for (let i = 1; i < stroke.points.length; i++) {
        const prev = stroke.points[i - 1];
        const curr = stroke.points[i];
        const midX = (prev.x + curr.x) / 2;
        const midY = (prev.y + curr.y) / 2;
        this.bufferCtx.quadraticCurveTo(prev.x, prev.y, midX, midY);
      }

      const last = stroke.points[stroke.points.length - 1];
      this.bufferCtx.lineTo(last.x, last.y);
      this.bufferCtx.stroke();

      this.bufferCtx.shadowBlur = 0;
    }
  }
}
