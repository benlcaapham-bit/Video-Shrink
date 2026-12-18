# Video Shrink — API Contract

Base URL: `http://localhost:8787` (also bound on `http://<LAN_IP>:8787`)
All JSON requests and responses use `Content-Type: application/json; charset=utf-8` unless noted otherwise.

---

## Error Format
All non-2xx responses return:
```json
{
  "error": {
    "code": "INVALID_FILE",
    "message": "Không tìm thấy tệp video tại đường dẫn đã chọn."
  }
}
```
Common error codes: `INVALID_INPUT`, `FILE_NOT_FOUND`, `UNSUPPORTED_FILE`, `DIALOG_CANCELLED`, `JOB_NOT_FOUND`, `JOB_NOT_READY`, `UPLOAD_FAILED`, `INTERNAL_ERROR`.

---

## 1. System Info & Capabilities
### `GET /api/system`
Returns detected encoders, LAN transfer URL base, and available compression presets.

**Response `200 OK`**:
```json
{
  "port": 8787,
  "lanIp": "192.168.1.15",
  "lanIps": ["192.168.1.15"],
  "baseUrl": "http://192.168.1.15:8787",
  "ffmpegVersion": "9.0.2-essentials_build-www.gyan.dev",
  "recommendedEncoder": "h264_qsv",
  "encoders": [
    { "id": "h264_qsv", "label": "Intel Quick Sync (GPU)", "type": "gpu", "available": true },
    { "id": "libx264", "label": "CPU (x264 - Tương thích tối đa)", "type": "cpu", "available": true }
  ],
  "presets": [
    {
      "id": "standard_500",
      "label": "< 500 MB (Chuẩn)",
      "description": "Nén video lớn xuống dưới 500 MB, giữ chất lượng tốt",
      "targetSizeMb": 485,
      "badge": "Phổ biến"
    },
    {
      "id": "zalo_100",
      "label": "Zalo Nhanh (≤ 100 MB)",
      "description": "Gửi nhanh trên Zalo, tối ưu dung lượng nhẹ",
      "targetSizeMb": 95,
      "badge": "Zalo"
    },
    {
      "id": "zalo_500",
      "label": "Zalo File (≤ 500 MB)",
      "description": "Gửi dạng File trên Zalo, giữ độ nét cao",
      "targetSizeMb": 480,
      "badge": "Zalo HD"
    },
    {
      "id": "telegram_500",
      "label": "Telegram (≤ 500 MB)",
      "description": "Phát mượt trên Telegram & điện thoại",
      "targetSizeMb": 480,
      "badge": "Telegram"
    },
    {
      "id": "messenger_25",
      "label": "Messenger (≤ 25 MB)",
      "description": "Nén gọn để gửi trực tiếp qua Facebook Messenger",
      "targetSizeMb": 23.5,
      "badge": "Messenger"
    },
    {
      "id": "custom",
      "label": "Tùy chỉnh (MB)",
      "description": "Tự nhập dung lượng đầu ra mong muốn",
      "targetSizeMb": null,
      "badge": "Tùy chọn"
    }
  ]
}
```

---

## 2. File Selection & Probing

### `POST /api/pick-file`
Opens the native Windows File Explorer picker (`OpenFileDialog`) on the host PC (zero-copy — no file upload). Probes the selected file automatically.

**Request**: Empty JSON body `{}` (or no body).

**Response `200 OK`** (file selected):
```json
{
  "cancelled": false,
  "file": {
    "path": "D:\\Videos\\vacation_4k.mp4",
    "name": "vacation_4k.mp4",
    "sizeBytes": 3650722201,
    "sizeMb": 3481.6,
    "durationSec": 725.4,
    "width": 3840,
    "height": 2160,
    "fps": 30,
    "videoCodec": "h264",
    "videoBitrateKbps": 40100,
    "hasAudio": true,
    "audioCodec": "aac",
    "audioBitrateKbps": 192,
    "sourceType": "local"
  }
}
```
**Response `200 OK`** (user closed dialog without selecting):
```json
{
  "cancelled": true,
  "file": null
}
```

---

### `POST /api/probe`
Probes an existing local file path (used when user pastes a path).

**Request**:
```json
{
  "path": "D:\\Videos\\vacation_4k.mp4"
}
```
**Response `200 OK`**:
```json
{
  "file": {
    "path": "D:\\Videos\\vacation_4k.mp4",
    "name": "vacation_4k.mp4",
    "sizeBytes": 3650722201,
    "sizeMb": 3481.6,
    "durationSec": 725.4,
    "width": 3840,
    "height": 2160,
    "fps": 30,
    "videoCodec": "h264",
    "videoBitrateKbps": 40100,
    "hasAudio": true,
    "audioCodec": "aac",
    "audioBitrateKbps": 192,
    "sourceType": "local"
  }
}
```

---

### `POST /api/upload`
Fallback drag-and-drop upload. Streams raw binary body directly to `backend/uploads/` on disk (no RAM buffering).

**Headers**:
- `Content-Type: application/octet-stream`
- `X-File-Name: <encodeURIComponent(file.name)>`

**Response `200 OK`**: Same shape as `POST /api/probe`, with `"sourceType": "uploaded"`.

---

## 3. Bitrate & Output Estimation

### `POST /api/estimate`
Calculates exact target bitrate, resolution, FPS, and warnings before starting compression.

**Request**:
```json
{
  "path": "D:\\Videos\\vacation_4k.mp4",
  "presetId": "standard_500",
  "targetSizeMb": 485,
  "autoScale": true,
  "maxHeight": null
}
```
- `targetSizeMb`: Optional if `presetId` is a built-in preset; required when `presetId === "custom"` (range `5`–`4096`).
- `autoScale`: Boolean (default `true`). Automatically downscales resolution/FPS if bitrate is too low for source resolution.
- `maxHeight`: Optional explicit cap (`2160`, `1080`, `720`, `480`, or `null` for auto).

**Response `200 OK`**:
```json
{
  "targetSizeMb": 485,
  "estimatedSizeMb": 455.9,
  "videoBitrateKbps": 5020,
  "audioBitrateKbps": 128,
  "targetWidth": 1920,
  "targetHeight": 1080,
  "targetFps": 30,
  "willDownscale": true,
  "alreadySmaller": false,
  "note": "Tự động giảm từ 2160p xuống 1080p để giữ hình ảnh sắc nét ở mức dung lượng mục tiêu."
}
```

---

## 4. Compression Jobs

### `POST /api/compress`
Starts an asynchronous FFmpeg compression job.

**Request**:
```json
{
  "path": "D:\\Videos\\vacation_4k.mp4",
  "presetId": "standard_500",
  "targetSizeMb": 485,
  "encoder": "auto",
  "autoScale": true,
  "maxHeight": null,
  "twoPass": false
}
```
- `encoder`: `"auto"` | `"h264_nvenc"` | `"h264_qsv"` | `"h264_amf"` | `"libx264"`
- `twoPass`: Boolean (default `false`). Only used when `encoder` resolves to `libx264`.

**Response `202 Accepted`**:
```json
{
  "job": {
    "id": "job_1734512345_a1b2",
    "status": "running",
    "inputPath": "D:\\Videos\\vacation_4k.mp4",
    "inputName": "vacation_4k.mp4",
    "inputSizeBytes": 3650722201,
    "outputPath": "D:\\Videos\\vacation_4k_shrunk_485MB.mp4",
    "outputName": "vacation_4k_shrunk_485MB.mp4",
    "presetId": "standard_500",
    "targetSizeMb": 485,
    "encoderRequested": "auto",
    "encoderUsed": "h264_qsv",
    "twoPass": false,
    "pass": 1,
    "totalPasses": 1,
    "plan": {
      "videoBitrateKbps": 5020,
      "audioBitrateKbps": 128,
      "targetHeight": 1080,
      "targetFps": 30
    },
    "progress": {
      "percent": 0,
      "speed": 0,
      "speedText": "0.0x",
      "etaSeconds": null,
      "elapsedSeconds": 0,
      "currentSizeBytes": 0,
      "estimatedOutputBytes": 478000000
    },
    "outputSizeBytes": null,
    "outputSizeMb": null,
    "compressionRatio": null,
    "downloadUrl": null,
    "localDownloadUrl": null,
    "qrDataUrl": null,
    "warning": null,
    "error": null,
    "createdAt": "2026-12-18T09:15:00.000Z",
    "finishedAt": null
  }
}
```

---

### `GET /api/jobs`
Returns the list of recent jobs (newest first, up to 20) for the history section.

**Response `200 OK`**:
```json
{
  "jobs": [ /* array of Job objects */ ]
}
```

---

### `GET /api/jobs/:jobId`
Returns the latest snapshot of a single job.

**Response `200 OK`**:
```json
{
  "job": { /* Job object */ }
}
```

Job `status` values: `"queued"` | `"running"` | `"completed"` | `"cancelled"` | `"failed"`.

When `status === "completed"`, the following fields are populated:
- `outputSizeBytes`: actual file size in bytes
- `outputSizeMb`: rounded to 2 decimals
- `compressionRatio`: percentage saved (e.g. `86.9` meaning 86.9% smaller)
- `downloadUrl`: `"http://<LAN_IP>:8787/api/jobs/<jobId>/download"`
- `localDownloadUrl`: `"/api/jobs/<jobId>/download"`
- `qrDataUrl`: `"data:image/png;base64,..."` (QR code for `downloadUrl`)
- `finishedAt`: ISO timestamp

---

### `GET /api/jobs/:jobId/events` (Server-Sent Events)
Streams real-time job updates until the job reaches a terminal state (`completed`, `cancelled`, `failed`).

**Headers**:
- `Content-Type: text/event-stream`
- `Cache-Control: no-cache`
- `Connection: keep-alive`

**Events**:
- `event: progress` — `data: <JSON Job object>` (emitted ~2–4 times per second while running)
- `event: done` — `data: <JSON Job object>` (emitted once on `completed`, `cancelled`, or `failed`, then stream closes)

Example frame:
```text
event: progress
data: {"id":"job_1734512345_a1b2","status":"running","progress":{"percent":42.5,"speed":3.8,"speedText":"3.8x","etaSeconds":110,"elapsedSeconds":81,"currentSizeBytes":201326592,"estimatedOutputBytes":473709628},...}

```

---

### `POST /api/jobs/:jobId/cancel`
Cancels an active compression job, kills FFmpeg, and deletes the partial output file.

**Response `200 OK`**:
```json
{
  "job": { /* updated Job object with status: "cancelled" */ }
}
```

---

## 5. Phone Transfer & Windows Actions

### `GET /api/jobs/:jobId/download`
Downloads the completed compressed MP4 file.
- Supports HTTP `Range` requests (`Accept-Ranges: bytes`) for fast/resumable mobile downloads.
- Sets `Content-Disposition: attachment; filename="<outputName>"` and `Content-Type: video/mp4`.
- Returns `404` if job does not exist or `409` (`JOB_NOT_READY`) if not completed.

---

### `POST /api/jobs/:jobId/open-folder`
Opens Windows File Explorer with the compressed output file highlighted (`explorer.exe /select,"<outputPath>"`).

**Response `200 OK`**:
```json
{
  "ok": true,
  "outputPath": "D:\\Videos\\vacation_4k_shrunk_485MB.mp4"
}
```
