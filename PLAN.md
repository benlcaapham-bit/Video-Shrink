# Video Shrink — Architecture & Implementation Plan

## 1. Goal
Build a fast, easy-to-use Windows desktop web application (**Video Shrink**) that compresses large video files (`> 3 GB`) down to under `500 MB` (or platform-specific limits for **Zalo**, **Telegram**, **Messenger**, or custom MB) and enables instant transfer to a smartphone over local Wi-Fi via a one-scan QR code.

---

## 2. Local Windows Environment Findings
Verified on the target machine:
- **FFmpeg**: `C:\ffmpeg\bin\ffmpeg.exe` — `9.0.2-essentials_build-www.gyan.dev` (on `PATH`)
- **FFprobe**: `C:\ffmpeg\bin\ffprobe.exe` (on `PATH`)
- **GPU**: `Intel(R) UHD Graphics 630` (Driver `27.20.100.9664`)
- **Hardware Encoders**:
  - `h264_qsv` (Intel Quick Sync Video): **Verified working** via runtime `lavfi` test encode.
  - `h264_nvenc`: Compiled in FFmpeg, **not available** at runtime (no NVIDIA GPU).
  - `h264_amf`: Compiled in FFmpeg, **not available** at runtime (no AMD GPU).
  - `libx264`: **Verified available** (reliable CPU fallback).
- **Node.js**: `v26.13.1` (`C:\Program Files\nodejs\node.exe`), **npm**: `11.20.0`
- **Python**: `3.15.2` default (`pip` not on PATH directly; `python -m pip` exists; FastAPI/Uvicorn not installed; Python 3.15 has limited prebuilt wheels).

---

## 3. Chosen Stack
- **Backend**: **Node.js (v26+)** + **Express** + **qrcode**
  - Zero native compilation / wheel issues on Windows.
  - Fast async `child_process.spawn` for `ffmpeg`, `ffprobe`, and PowerShell native Windows dialogs.
  - Native streaming file downloads with HTTP Range support (`Accept-Ranges: bytes`) for fast, resumable phone transfers.
  - Single-origin server bound to `0.0.0.0:8787` serving both `/api/*` and static `frontend/` files.
- **Frontend**: **Vanilla HTML5 + Modern CSS3 + Modular ES6 JavaScript** (zero build step)
  - Served directly by the Node backend on `http://localhost:8787` and `http://<LAN_IP>:8787`.
  - Vietnamese UI with dark/light theme toggle, responsive layout, real-time SSE progress updates, and instant QR phone transfer.
- **Launcher**: `start.bat` at project root
  - Auto-installs `backend/node_modules` on first run, starts the server on port `8787`, and opens `http://localhost:8787` in the default browser.

---

## 4. Folder Layout & Strict File Ownership
To allow parallel swarm workers to build `backend/` and `frontend/` without collisions:

```text
C:\Users\THL\.gemini\antigravity\scratch\video-shrink\
├── PLAN.md                      # [Owned by: architect] Architecture & design spec
├── API_CONTRACT.md              # [Owned by: architect] Exact REST + SSE contract
├── start.bat                    # [Owned by: backend]   One-click Windows launcher
├── .gitignore                   # [Owned by: backend]   Ignore node_modules, uploads, outputs
├── backend/                     # [Owned by: backend]
│   ├── package.json             #   Dependencies: express, qrcode
│   ├── server.js                #   Express app, 0.0.0.0:8787, static frontend, routes
│   ├── services/
│   │   ├── encoders.js          #   Runtime GPU encoder probing (NVENC -> QSV -> AMF -> libx264)
│   │   ├── probe.js             #   ffprobe metadata parser
│   │   ├── calculator.js        #   Target-size bitrate & smart downscaling engine
│   │   ├── compressor.js        #   FFmpeg job runner, -progress parsing, SSE emitter, cancel, fallback
│   │   └── windows.js           #   PowerShell OpenFileDialog, Explorer /select, LAN IP & QR helper
│   ├── uploads/                 #   Runtime temp folder for drag-and-drop fallback
│   └── outputs/                 #   Runtime output folder (when source is uploaded)
└── frontend/                    # [Owned by: frontend]
    ├── index.html               #   Vietnamese UI shell (dark/light theme)
    ├── styles.css               #   Modern responsive styling
    └── app.js                   #   API client, SSE progress, presets, QR & history UI
```

**Ownership Rules**:
- **Backend worker** edits ONLY `backend/*`, `start.bat`, and `.gitignore`.
- **Frontend worker** edits ONLY `frontend/*`.
- Both workers strictly conform to `API_CONTRACT.md`.

---

## 5. Core Technical Design

### 5.1 Zero-Copy Local File Selection + Drag-and-Drop Fallback
- **Primary path (Zero-Copy)**: User clicks **"Chọn video từ máy (Không cần tải lên)"** → Frontend calls `POST /api/pick-file` → Backend launches `powershell.exe -NoProfile -STA` invoking `System.Windows.Forms.OpenFileDialog` (brought to foreground with topmost form owner) → Returns the local Windows path immediately and probes it via `ffprobe`. Zero bytes are copied, so selecting a 10 GB file is instantaneous.
- **Alternative path 1 (Paste path)**: User can paste a local file path directly → `POST /api/probe`.
- **Alternative path 2 (Drag-and-Drop upload)**: User drags a file onto the dropzone → Frontend streams raw bytes to `POST /api/upload` (`Content-Type: application/octet-stream`, `X-File-Name: <encoded>`) with upload progress bar → Backend pipes directly to `backend/uploads/<id>_<name>` without buffering in RAM, then probes it.

### 5.2 Runtime Hardware Encoder Detection & Auto-Fallback
- On server startup, `encoders.js` tests encoders in priority order using a fast 1-second `lavfi` test encode (`ffmpeg -hide_banner -f lavfi -i testsrc=duration=1:size=320x240:rate=25 -c:v <enc> -f null -` with a 6s timeout):
  1. `h264_nvenc` (NVIDIA GPU)
  2. `h264_qsv` (Intel Quick Sync — works on this machine's Intel UHD 630)
  3. `h264_amf` (AMD GPU)
  4. `libx264` (CPU — always available fallback)
- User can choose `"auto"` (recommended, picks best working GPU encoder) or explicitly pick any available encoder.
- **Runtime Fallback**: If a hardware encoder fails immediately (non-zero exit before completing 2% of duration), `compressor.js` automatically retries the job using `libx264` and sets a Vietnamese `warning` message on the job state.

### 5.3 Target-Size Bitrate & Smart Downscaling Math
Guaranteed under-target sizing using a **94% safety margin** (`SAFETY_FACTOR = 0.94`) to absorb MP4 muxing overhead and rate-control variance:

1. **Presets**:
   | Preset ID | Vietnamese Label | Target Size (MB) | Description |
   | :--- | :--- | :---: | :--- |
   | `standard_500` | `< 500 MB (Chuẩn)` | `485` | Nén video lớn xuống dưới 500 MB, cân bằng nét & tốc độ |
   | `zalo_100` | `Zalo Nhanh (≤ 100 MB)` | `95` | Gửi video/file Zalo nhanh, nhẹ |
   | `zalo_500` | `Zalo File (≤ 500 MB)` | `480` | Gửi dạng File trên Zalo giữ độ nét cao |
   | `telegram_500` | `Telegram (≤ 500 MB)` | `480` | Tối ưu cho Telegram, phát mượt trên điện thoại |
   | `messenger_25` | `Messenger (≤ 25 MB)` | `23.5` | Nén gọn để gửi trực tiếp qua Facebook Messenger |
   | `custom` | `Tùy chỉnh (MB)` | User (`5`–`4096`) | Tự chọn dung lượng mong muốn |

2. **Bitrate Calculation**:
   - `usableBytes = targetSizeMb * 1024 * 1024 * 0.94`
   - `totalKbps = (usableBytes * 8) / durationSec / 1000`
   - **Audio Bitrate** (`audioKbps`):
     - `0` if input has no audio stream
     - `128` if `totalKbps >= 1500`
     - `96` if `totalKbps >= 600`
     - `64` otherwise
   - **Video Bitrate**: `videoKbps = Math.max(150, Math.floor(totalKbps - audioKbps))`
   - **No-bloat guard**: If source file is already smaller than `targetSizeMb` AND source bitrate is lower than calculated `videoKbps`, cap `videoKbps` to source video bitrate (and surface a helpful note in `/api/estimate`).

3. **Smart Auto-Downscaling (`autoScale: true` by default)**:
   To prevent macroblocking when compressing 4K/1080p down to low bitrates:
   - `videoKbps < 500` → max height `480p`, max FPS `24`
   - `videoKbps < 1200` → max height `720p`, max FPS `30`
   - `videoKbps < 3500` → max height `1080p`, max FPS `30`
   - `videoKbps >= 3500` → keep original height (or user-selected cap), max FPS `60`
   - Never upscale above source height or source FPS.
   - FFmpeg video filter: `scale=-2:'min(ih,TARGET_H)'` (ensures width is divisible by 2 for H.264).

4. **FFmpeg Encoding Flags**:
   - Universal mobile compatibility: `-pix_fmt yuv420p -movflags +faststart -c:a aac -b:a <audioKbps>k -ac 2`
   - Constrained ABR rate control: `-b:v <videoKbps>k -maxrate <Math.round(videoKbps * 1.15)>k -bufsize <Math.round(videoKbps * 2)>k`
   - Hardware encoders (`h264_nvenc`, `h264_qsv`, `h264_amf`): single-pass constrained ABR (fast; avoids QSV/AMF 2-pass limitations).
   - CPU (`libx264`): uses `-preset veryfast` by default; supports optional `twoPass: true` (runs pass 1 to `NUL` then pass 2 to output MP4, mapping progress `0–50%` for pass 1 and `50–100%` for pass 2).

### 5.4 Real-Time Progress & Cancellation
- FFmpeg runs with `-progress pipe:1 -nostats -loglevel error`.
- Backend parses `out_time_us`, `speed`, `total_size`, `progress` from stdout in real time, computing:
  - `percent` (`0`–`100`)
  - `speed` (e.g. `4.2x`)
  - `etaSeconds`
  - `currentSizeBytes` and `estimatedOutputBytes`
- Streamed to frontend via **SSE** (`GET /api/jobs/:jobId/events`) and also queryable via `GET /api/jobs/:jobId`.
- Cancel (`POST /api/jobs/:jobId/cancel`) terminates the FFmpeg process cleanly and removes the incomplete output file.

### 5.5 Fast Phone Transfer (LAN + QR Code)
- Server binds to `0.0.0.0:8787`.
- `windows.js` enumerates active IPv4 LAN addresses (preferring physical Wi-Fi/Ethernet `192.168.x.x` / `10.x.x.x` over virtual adapters).
- When a job finishes, the backend exposes:
  - `downloadUrl`: `http://<LAN_IP>:8787/api/jobs/<jobId>/download`
  - `qrDataUrl`: base64 PNG QR code encoding `downloadUrl`
  - `outputPath`: local Windows path
- Download endpoint sets `Content-Disposition: attachment; filename="..."`, `Content-Type: video/mp4`, and supports HTTP Range requests (`express` `res.download` / `res.sendFile`).
- "Mở thư mục" calls `POST /api/jobs/:jobId/open-folder` → runs `explorer.exe /select,"<outputPath>"`.

---

## 6. Verification Plan
1. Start backend (`node backend/server.js`) and verify `GET /api/system` reports `h264_qsv` and `libx264`, LAN IP, and presets.
2. Generate a synthetic test video (e.g., 1080p 30fps, 15s) via `ffmpeg`, probe it via `POST /api/probe`, estimate via `POST /api/estimate`, and compress via `POST /api/compress` targeting `5 MB`.
3. Verify SSE progress stream emits progress events and completes with `outputSizeBytes < 5 MB` and valid playable MP4 (`ffprobe` check).
4. Verify `GET /api/jobs/:jobId/download` returns HTTP 200 with `video/mp4` and matching byte size, and QR data URL is non-empty.
5. Verify frontend loads cleanly at `http://localhost:8787` with zero console errors.
