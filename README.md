# ✋ GestureDraw AI

**Draw letters in the air with hand gestures — AI converts your writing to text in real-time.**

A web-based application that uses your webcam and AI-powered hand tracking (MediaPipe) to let you write letters by moving your hand in the air. Each letter is recognized using Google's handwriting recognition and accumulated into words.

![GestureDraw AI](https://img.shields.io/badge/AI-Hand%20Tracking-00f5ff?style=for-the-badge) ![Status](https://img.shields.io/badge/Status-Working-00e676?style=for-the-badge)

## ✨ Features

- **Real-time hand tracking** — MediaPipe Hands detects 21 hand landmarks at 30fps
- **5 intuitive gestures** for a natural writing experience
- **Google handwriting recognition** — stroke-based recognition for high accuracy
- **Letter-by-letter writing** — build words one character at a time
- **Alternative suggestions** — clickable chips to correct misrecognized letters
- **Interactive tutorial** — animated onboarding teaches all gestures on first visit
- **Premium dark UI** — glassmorphism, neon accents, smooth animations

## 🤟 Gesture Controls

| Gesture | Action | Description |
|---------|--------|-------------|
| ☝️ Index Finger | **Draw** | Pen down — trace letters in the air |
| ✌️ Peace Sign | **Lift Pen** | Reposition hand without drawing |
| 👍 Thumbs Up | **Recognize** | Submit letter → AI recognizes → adds to text |
| 🖐️ Open Palm | **Erase** | Wipe away drawn content |
| ✊ Fist | **Pause** | Do nothing — take a break |

## 🚀 Getting Started

### Prerequisites
- A modern browser (Chrome or Edge recommended)
- A webcam

### Run Locally

```bash
# Clone the repo
git clone https://github.com/YOUR_USERNAME/gesture-draw-ai.git
cd gesture-draw-ai

# Start a local server (Python)
python -m http.server 3000

# Or use Node.js
npx serve -p 3000
```

Open **http://localhost:3000** in Chrome/Edge.

> **Note:** Must be served via `localhost` or HTTPS for webcam access.

## 🏗️ Tech Stack

- **MediaPipe Hands** — Real-time hand landmark detection
- **Google Input Tools** — Stroke-based handwriting recognition
- **HTML5 Canvas** — Drawing and rendering
- **Vanilla JS** — No frameworks, pure ES modules
- **CSS3** — Custom properties, animations, glassmorphism

## 📁 Project Structure

```
gesture-draw/
├── index.html          # Main HTML with tutorial overlay
├── style.css           # All styles (dark theme, animations)
├── js/
│   ├── app.js          # Main loop & UI orchestration
│   ├── hand-tracker.js # MediaPipe model management
│   ├── gesture-detector.js  # 5-gesture classification
│   ├── drawing-canvas.js    # Stroke recording & rendering
│   └── text-recognizer.js   # Google handwriting recognition
└── README.md
```

## 📝 How It Works

1. **Hand Tracking** — MediaPipe detects 21 landmarks on your hand via webcam
2. **Gesture Classification** — Finger positions determine which of 5 gestures you're making
3. **Stroke Recording** — Index finger movements are recorded as (x, y, time) coordinates
4. **Normalization** — Strokes are scaled to a standard 300×300 writing box
5. **Recognition** — Normalized strokes are sent to Google's handwriting API
6. **Text Assembly** — Recognized characters accumulate in the text display

## 📄 License

MIT License — feel free to use, modify, and share.
