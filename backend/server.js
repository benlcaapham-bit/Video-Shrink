'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');

const { detectCapabilities } = require('./services/encoders');
const { probeVideo } = require('./services/probe');
const { PRESETS, calculatePlan } = require('./services/calculator');
const {
  getLanIps,
  getPrimaryLanIp,
  generateQrDataUrl,
  generateQrSvg,
  openNativeFileDialog,
  openFolderAndSelect,
  openFolder,
} = require('./services/windows');
const { CompressionManager } = require('./services/compressor');
const { ReceiverService } = require('./services/receiver');
const { SocialDownloaderService } = require('./services/downloader');

const PORT = Number(process.env.PORT) || 8787;
const HOST = process.env.HOST || '0.0.0.0';

const ROOT_DIR = path.resolve(__dirname, '..');
const FRONTEND_DIR = path.join(ROOT_DIR, 'frontend');
const UPLOADS_DIR = path.join(__dirname, 'uploads');
const OUTPUTS_DIR = path.join(__dirname, 'outputs');
const RECEIVED_DIR = path.join(__dirname, 'received');
const DOWNLOADS_DIR = path.join(__dirname, 'downloads');
const CONFIG_DIR = path.join(__dirname, 'config');
const BIN_DIR = path.join(__dirname, 'bin');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(OUTPUTS_DIR, { recursive: true });
fs.mkdirSync(RECEIVED_DIR, { recursive: true });
fs.mkdirSync(DOWNLOADS_DIR, { recursive: true });
fs.mkdirSync(CONFIG_DIR, { recursive: true });

const manager = new CompressionManager({
  uploadsDir: UPLOADS_DIR,
  outputsDir: OUTPUTS_DIR,
  port: PORT,
});

const receiver = new ReceiverService({
  receivedDir: RECEIVED_DIR,
});

const downloader = new SocialDownloaderService({
  downloadsDir: DOWNLOADS_DIR,
  binDir: BIN_DIR,
  configDir: CONFIG_DIR,
  port: PORT,
});

const app = express();

app.use(express.json({ limit: '2mb' }));

function sendError(res, status, code, message) {
  return res.status(status).json({
    error: {
      code: code || 'INTERNAL_ERROR',
      message: message || 'Đã xảy ra lỗi không xác định.',
    },
  });
}

function handleRouteError(res, err) {
  const status = err && Number.isInteger(err.status) ? err.status : 500;
  const code = (err && err.code) || 'INTERNAL_ERROR';
  const message = (err && err.message) || 'Đã xảy ra lỗi máy chủ nội bộ.';
  return sendError(res, status, code, message);
}

function sanitizeFileName(rawName) {
  let decoded = rawName || 'video.mp4';
  try {
    decoded = decodeURIComponent(decoded);
  } catch (_) {}
  const base = path.basename(decoded).replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').trim();
  return base || 'video.mp4';
}

function buildContentDisposition(filename) {
  const asciiFallback = filename.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
  const encoded = encodeURIComponent(filename);
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

// Health check
app.get('/api/health', async (_req, res) => {
  try {
    const caps = await detectCapabilities();
    const lanIp = getPrimaryLanIp();
    return res.json({
      ok: true,
      status: 'ok',
      port: PORT,
      lanIp,
      recommendedEncoder: caps.recommendedEncoder,
    });
  } catch (err) {
    return handleRouteError(res, err);
  }
});

// 1. System Info & Capabilities
app.get('/api/system', async (_req, res) => {
  try {
    const caps = await detectCapabilities();
    const lanIps = getLanIps();
    const lanIp = lanIps[0] || '127.0.0.1';
    return res.json({
      port: PORT,
      lanIp,
      lanIps,
      baseUrl: `http://${lanIp}:${PORT}`,
      ffmpegVersion: caps.ffmpegVersion,
      recommendedEncoder: caps.recommendedEncoder,
      encoders: caps.encoders,
      presets: PRESETS,
    });
  } catch (err) {
    return handleRouteError(res, err);
  }
});

// 2. Native Windows Zero-Copy File Picker
app.post('/api/pick-file', async (_req, res) => {
  try {
    const selectedPath = await openNativeFileDialog();
    if (!selectedPath) {
      return res.json({ cancelled: true, file: null });
    }
    const file = await probeVideo(selectedPath, 'local');
    return res.json({ cancelled: false, file });
  } catch (err) {
    return handleRouteError(res, err);
  }
});

// 2b. Probe Local File Path
app.post('/api/probe', async (req, res) => {
  try {
    const filePath = req.body && req.body.path;
    const file = await probeVideo(filePath, 'local');
    return res.json({ file });
  } catch (err) {
    return handleRouteError(res, err);
  }
});

// 2c. Drag-and-Drop Streaming Upload Fallback
app.post('/api/upload', (req, res) => {
  const rawName = req.headers['x-file-name'];
  const safeName = sanitizeFileName(rawName);
  const uniqueName = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}_${safeName}`;
  const destPath = path.join(UPLOADS_DIR, uniqueName);

  const writeStream = fs.createWriteStream(destPath);
  let aborted = false;

  const cleanup = () => {
    try {
      if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
    } catch (_) {}
  };

  req.on('aborted', () => {
    aborted = true;
    writeStream.destroy();
    cleanup();
  });

  writeStream.on('error', (err) => {
    if (aborted) return;
    cleanup();
    if (!res.headersSent) {
      sendError(res, 500, 'UPLOAD_FAILED', `Không thể lưu tệp tải lên: ${err.message}`);
    }
  });

  writeStream.on('finish', async () => {
    if (aborted) return;
    try {
      const file = await probeVideo(destPath, 'uploaded');
      return res.json({ file });
    } catch (err) {
      cleanup();
      return handleRouteError(res, err);
    }
  });

  req.pipe(writeStream);
});

// 3. Bitrate & Output Estimation
app.post('/api/estimate', async (req, res) => {
  try {
    const { path: filePath, presetId, targetSizeMb, autoScale, maxHeight } = req.body || {};
    const fileInfo = await probeVideo(filePath, 'local');
    const plan = calculatePlan(fileInfo, {
      presetId,
      targetSizeMb,
      autoScale,
      maxHeight,
    });

    return res.json({
      targetSizeMb: plan.targetSizeMb,
      estimatedSizeMb: plan.estimatedSizeMb,
      videoBitrateKbps: plan.videoBitrateKbps,
      audioBitrateKbps: plan.audioBitrateKbps,
      targetWidth: plan.targetWidth,
      targetHeight: plan.targetHeight,
      targetFps: plan.targetFps,
      willDownscale: plan.willDownscale,
      alreadySmaller: plan.alreadySmaller,
      note: plan.note,
    });
  } catch (err) {
    return handleRouteError(res, err);
  }
});

// 4. Start Compression Job
app.post('/api/compress', async (req, res) => {
  try {
    await detectCapabilities();
    const {
      path: filePath,
      presetId,
      targetSizeMb,
      encoder,
      autoScale,
      maxHeight,
      twoPass,
    } = req.body || {};

    const sourceType = manager.isUploadedPath(filePath || '') ? 'uploaded' : 'local';
    const fileInfo = await probeVideo(filePath, sourceType);

    const job = manager.startJob(fileInfo, {
      presetId,
      targetSizeMb,
      encoder,
      autoScale,
      maxHeight,
      twoPass,
    });

    return res.status(202).json({ job });
  } catch (err) {
    return handleRouteError(res, err);
  }
});

// 4b. List Recent Jobs
app.get('/api/jobs', (_req, res) => {
  return res.json({ jobs: manager.listJobs() });
});

// 4c. Get Single Job
app.get('/api/jobs/:jobId', (req, res) => {
  const job = manager.getJob(req.params.jobId);
  if (!job) {
    return sendError(res, 404, 'JOB_NOT_FOUND', 'Không tìm thấy tác vụ nén này.');
  }
  return res.json({ job });
});

// 4d. SSE Real-Time Progress Stream
app.get('/api/jobs/:jobId/events', (req, res) => {
  const record = manager.getRecord(req.params.jobId);
  if (!record) {
    return sendError(res, 404, 'JOB_NOT_FOUND', 'Không tìm thấy tác vụ nén này.');
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  const sendEvent = (eventName, payload) => {
    res.write(`event: ${eventName}\n`);
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  const { job, emitter } = record;
  const isTerminal =
    job.status === 'completed' || job.status === 'cancelled' || job.status === 'failed';

  if (isTerminal) {
    sendEvent('done', job);
    return res.end();
  }

  // Send immediate snapshot
  sendEvent('progress', job);

  const onProgress = (updatedJob) => {
    sendEvent('progress', updatedJob);
  };

  const onDone = (finalJob) => {
    sendEvent('done', finalJob);
    cleanup();
    res.end();
  };

  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch (_) {}
  }, 15000);

  const cleanup = () => {
    clearInterval(heartbeat);
    emitter.off('progress', onProgress);
    emitter.off('done', onDone);
  };

  emitter.on('progress', onProgress);
  emitter.on('done', onDone);

  req.on('close', cleanup);
});

// 4e. Cancel Active Job
app.post('/api/jobs/:jobId/cancel', async (req, res) => {
  try {
    const job = await manager.cancelJob(req.params.jobId);
    if (!job) {
      return sendError(res, 404, 'JOB_NOT_FOUND', 'Không tìm thấy tác vụ nén này.');
    }
    return res.json({ job });
  } catch (err) {
    return handleRouteError(res, err);
  }
});

// 5. Range-Supporting Streaming Download
function handleDownload(req, res) {
  const job = manager.getJob(req.params.jobId);
  if (!job) {
    return sendError(res, 404, 'JOB_NOT_FOUND', 'Không tìm thấy tác vụ nén này.');
  }
  if (job.status !== 'completed') {
    return sendError(res, 409, 'JOB_NOT_READY', 'Video chưa nén xong để tải xuống.');
  }
  if (!job.outputPath || !fs.existsSync(job.outputPath)) {
    return sendError(res, 404, 'FILE_NOT_FOUND', 'Tệp video đã nén không còn tồn tại trên đĩa.');
  }

  res.setHeader('Content-Type', 'video/mp4');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Disposition', buildContentDisposition(job.outputName));

  return res.sendFile(job.outputPath, (err) => {
    if (err && !res.headersSent) {
      return sendError(res, 500, 'INTERNAL_ERROR', 'Không thể truyền tệp video xuống thiết bị.');
    }
  });
}

app.get('/api/jobs/:jobId/download', handleDownload);
app.get('/api/download/:jobId', handleDownload);

// 5b. QR Code helper endpoint (PNG data URL JSON or SVG)
app.get('/api/jobs/:jobId/qr', async (req, res) => {
  try {
    const job = manager.getJob(req.params.jobId);
    if (!job) {
      return sendError(res, 404, 'JOB_NOT_FOUND', 'Không tìm thấy tác vụ nén này.');
    }
    if (job.status !== 'completed' || !job.downloadUrl) {
      return sendError(res, 409, 'JOB_NOT_READY', 'Mã QR chỉ khả dụng sau khi nén xong.');
    }

    if (req.query.format === 'svg') {
      const svg = await generateQrSvg(job.downloadUrl);
      res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
      return res.send(svg);
    }

    const qrDataUrl = job.qrDataUrl || (await generateQrDataUrl(job.downloadUrl));
    return res.json({
      downloadUrl: job.downloadUrl,
      qrDataUrl,
    });
  } catch (err) {
    return handleRouteError(res, err);
  }
});

// 5c. Open Output Folder in Windows Explorer
app.post('/api/jobs/:jobId/open-folder', async (req, res) => {
  try {
    const job = manager.getJob(req.params.jobId);
    if (!job) {
      return sendError(res, 404, 'JOB_NOT_FOUND', 'Không tìm thấy tác vụ nén này.');
    }
    if (!job.outputPath || !fs.existsSync(job.outputPath)) {
      return sendError(res, 404, 'FILE_NOT_FOUND', 'Không tìm thấy tệp đầu ra trên máy tính.');
    }
    await openFolderAndSelect(job.outputPath);
    return res.json({ ok: true, outputPath: job.outputPath });
  } catch (err) {
    return handleRouteError(res, err);
  }
});

// ============================================================================
// 6. Phone -> PC Fast Transfer (Chuyển ảnh & video từ điện thoại lên máy tính)
// ============================================================================

// 6a. Mobile Upload Page (no-store so phones always load the latest version on refresh)
app.get('/receive', (_req, res) => {
  const phoneHtmlPath = path.join(FRONTEND_DIR, 'phone.html');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  return res.sendFile(phoneHtmlPath, { cacheControl: false }, (err) => {
    if (err && !res.headersSent) {
      return sendError(res, 404, 'FILE_NOT_FOUND', 'Không tìm thấy trang tải lên cho điện thoại.');
    }
  });
});

// 6b. Receive Info (LAN URL + QR Data URL + Save Directory)
app.get('/api/receive/info', async (_req, res) => {
  try {
    const lanIp = getPrimaryLanIp();
    const receiveUrl = `http://${lanIp}:${PORT}/receive`;
    const qrDataUrl = await generateQrDataUrl(receiveUrl);
    return res.json({
      ok: true,
      lanIp,
      port: PORT,
      receiveUrl,
      qrDataUrl,
      saveDir: RECEIVED_DIR,
    });
  } catch (err) {
    return handleRouteError(res, err);
  }
});

// 6c. Raw Binary Streaming Upload (Zero RAM buffering, atomic .part -> final rename)
app.post('/api/receive/upload', (req, res) => {
  const rawName = req.headers['x-file-name'];
  const headerMime = req.headers['x-file-mime'] || req.headers['content-type'];
  const { originalName, finalName, finalPath, partPath } = receiver.prepareUpload(rawName);

  const writeStream = fs.createWriteStream(partPath);
  let aborted = false;
  let finished = false;
  let cleaned = false;

  const cleanupPart = () => {
    if (cleaned) return;
    cleaned = true;
    receiver.releaseReservation(finalName);
    try {
      if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
    } catch (_) {}
  };

  const handleAbort = () => {
    if (finished || aborted) return;
    aborted = true;
    writeStream.destroy();
    cleanupPart();
  };

  req.on('aborted', handleAbort);
  req.on('close', () => {
    if (!req.complete && !finished) {
      handleAbort();
    }
  });
  req.on('error', () => {
    handleAbort();
  });

  writeStream.on('error', (err) => {
    if (aborted) return;
    aborted = true;
    cleanupPart();
    if (!res.headersSent) {
      sendError(res, 500, 'UPLOAD_FAILED', `Không thể lưu tệp từ điện thoại: ${err.message}`);
    }
  });

  writeStream.on('finish', async () => {
    if (aborted) return;
    finished = true;
    try {
      await fs.promises.rename(partPath, finalPath);
      const file = receiver.registerUploadedFile({
        finalName,
        originalName,
        finalPath,
        headerMime,
      });
      receiver.releaseReservation(finalName);
      return res.status(201).json({ ok: true, file });
    } catch (err) {
      cleanupPart();
      if (!res.headersSent) {
        return handleRouteError(res, err);
      }
    }
  });

  req.pipe(writeStream);
});

// 6d. List Received Files (newest first)
app.get('/api/receive/files', (_req, res) => {
  try {
    return res.json({
      ok: true,
      saveDir: RECEIVED_DIR,
      files: receiver.listFiles(),
    });
  } catch (err) {
    return handleRouteError(res, err);
  }
});

// 6e. SSE Real-Time Received Files Stream
app.get('/api/receive/events', (req, res) => {
  receiver.addSseClient(req, res);
});

// 6f. Stream Received File with Content-Type and HTTP Range Support
app.get('/api/receive/files/:id/raw', (req, res) => {
  const file = receiver.getFile(req.params.id);
  if (!file) {
    return sendError(res, 404, 'FILE_NOT_FOUND', 'Không tìm thấy tệp đã nhận.');
  }

  res.setHeader('Content-Type', file.mimeType || 'application/octet-stream');
  res.setHeader('Accept-Ranges', 'bytes');
  if (req.query.download === '1' || req.query.download === 'true') {
    res.setHeader('Content-Disposition', buildContentDisposition(file.name));
  }

  return res.sendFile(file.path, (err) => {
    if (err && !res.headersSent) {
      return sendError(res, 500, 'INTERNAL_ERROR', 'Không thể đọc tệp đã nhận.');
    }
  });
});

// 6g. Open Windows Explorer Selecting a Received File
app.post('/api/receive/files/:id/open-folder', async (req, res) => {
  try {
    const file = receiver.getFile(req.params.id);
    if (!file) {
      return sendError(res, 404, 'FILE_NOT_FOUND', 'Không tìm thấy tệp đã nhận.');
    }
    await openFolderAndSelect(file.path);
    return res.json({ ok: true, path: file.path });
  } catch (err) {
    return handleRouteError(res, err);
  }
});

// 6h. Open backend/received/ Folder in Windows Explorer
app.post('/api/receive/open-folder', async (_req, res) => {
  try {
    fs.mkdirSync(RECEIVED_DIR, { recursive: true });
    await openFolder(RECEIVED_DIR);
    return res.json({ ok: true, saveDir: RECEIVED_DIR });
  } catch (err) {
    return handleRouteError(res, err);
  }
});

// 6i. Delete Received File
app.delete('/api/receive/files/:id', (req, res) => {
  try {
    const deleted = receiver.deleteFile(req.params.id);
    if (!deleted) {
      return sendError(res, 404, 'FILE_NOT_FOUND', 'Không tìm thấy tệp đã nhận.');
    }
    return res.json({ ok: true });
  } catch (err) {
    return handleRouteError(res, err);
  }
});

// ============================================================================
// 7. Social Video Downloader (Facebook, TikTok, Threads, YouTube)
// ============================================================================

// 7a. Downloader Status & Capabilities
app.get('/api/social/status', async (_req, res) => {
  try {
    const status = await downloader.getStatus();
    return res.json(status);
  } catch (err) {
    return handleRouteError(res, err);
  }
});

// 7a-2. Social Auth Settings (Optional yt-dlp cookies)
app.get('/api/social/auth', (_req, res) => {
  try {
    const authState = downloader.getAuthState();
    return res.json({ ok: true, ...authState });
  } catch (err) {
    return handleRouteError(res, err);
  }
});

app.post('/api/social/auth', (req, res) => {
  try {
    const authState = downloader.setAuthConfig(req.body || {});
    return res.json({ ok: true, ...authState });
  } catch (err) {
    return handleRouteError(res, err);
  }
});

app.post(
  '/api/social/auth/cookies-file',
  express.text({ type: '*/*', limit: '5mb' }),
  (req, res) => {
    try {
      const rawText = typeof req.body === 'string' ? req.body : '';
      const authState = downloader.saveCookiesFile(rawText);
      return res.json({ ok: true, ...authState });
    } catch (err) {
      return handleRouteError(res, err);
    }
  }
);

app.delete('/api/social/auth/cookies-file', (_req, res) => {
  try {
    const authState = downloader.deleteCookiesFile();
    return res.json({ ok: true, ...authState });
  } catch (err) {
    return handleRouteError(res, err);
  }
});

// 7b. Start Social Video Download Job
app.post('/api/social/download', async (req, res) => {
  try {
    const { url, quality } = req.body || {};
    const job = await downloader.startDownload({ url, quality });
    return res.status(201).json({ ok: true, job });
  } catch (err) {
    return handleRouteError(res, err);
  }
});

// 7c. List Social Download Jobs
app.get('/api/social/jobs', (_req, res) => {
  try {
    return res.json({ ok: true, jobs: downloader.listJobs() });
  } catch (err) {
    return handleRouteError(res, err);
  }
});

// 7d. SSE Real-Time Social Downloader Events
app.get('/api/social/events', async (req, res) => {
  try {
    await downloader.warmQrCodes();
  } catch (_) {}
  downloader.addSseClient(req, res);
});

// 7e. Cancel Active Social Download Job
app.post('/api/social/jobs/:id/cancel', async (req, res) => {
  try {
    const job = await downloader.cancelJob(req.params.id);
    if (!job) {
      return sendError(res, 404, 'JOB_NOT_FOUND', 'Không tìm thấy tác vụ tải video này.');
    }
    return res.json({ ok: true, job });
  } catch (err) {
    return handleRouteError(res, err);
  }
});

// 7f. List Downloaded Social Video Files
app.get('/api/social/files', async (_req, res) => {
  try {
    downloader.scanFiles();
    await downloader.warmQrCodes();
    return res.json({
      ok: true,
      saveDir: DOWNLOADS_DIR,
      files: downloader.listFiles(),
    });
  } catch (err) {
    return handleRouteError(res, err);
  }
});

// 7g. Stream Downloaded Social Video (Content-Type: video/mp4, attachment, HTTP Range 206)
app.get('/api/social/files/:id/download', (req, res) => {
  const file = downloader.getFile(req.params.id);
  if (!file) {
    return sendError(res, 404, 'FILE_NOT_FOUND', 'Không tìm thấy video đã tải.');
  }

  res.setHeader('Content-Type', 'video/mp4');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Disposition', buildContentDisposition(file.name));

  return res.sendFile(file.path, (err) => {
    if (err && !res.headersSent) {
      return sendError(res, 500, 'INTERNAL_ERROR', 'Không thể truyền tệp video xuống thiết bị.');
    }
  });
});

// 7h. QR Code for Downloaded Social Video (LAN Download URL)
app.get('/api/social/files/:id/qr', async (req, res) => {
  try {
    const file = downloader.getFile(req.params.id);
    if (!file) {
      return sendError(res, 404, 'FILE_NOT_FOUND', 'Không tìm thấy video đã tải.');
    }
    const qrDataUrl = await downloader.ensureQrDataUrl(file);
    return res.json({
      ok: true,
      lanDownloadUrl: file.lanDownloadUrl,
      qrDataUrl,
    });
  } catch (err) {
    return handleRouteError(res, err);
  }
});

// 7i. Open Windows Explorer Selecting a Downloaded Social Video
app.post('/api/social/files/:id/open-folder', async (req, res) => {
  try {
    const file = downloader.getFile(req.params.id);
    if (!file) {
      return sendError(res, 404, 'FILE_NOT_FOUND', 'Không tìm thấy video đã tải.');
    }
    await openFolderAndSelect(file.path);
    return res.json({ ok: true, path: file.path });
  } catch (err) {
    return handleRouteError(res, err);
  }
});

// 7j. Open backend/downloads/ Folder in Windows Explorer
app.post('/api/social/open-folder', async (_req, res) => {
  try {
    fs.mkdirSync(DOWNLOADS_DIR, { recursive: true });
    await openFolder(DOWNLOADS_DIR);
    return res.json({ ok: true, saveDir: DOWNLOADS_DIR });
  } catch (err) {
    return handleRouteError(res, err);
  }
});

// 7k. Delete Downloaded Social Video + Sidecar Meta
app.delete('/api/social/files/:id', (req, res) => {
  try {
    const deleted = downloader.deleteFile(req.params.id);
    if (!deleted) {
      return sendError(res, 404, 'FILE_NOT_FOUND', 'Không tìm thấy video đã tải.');
    }
    return res.json({ ok: true });
  } catch (err) {
    return handleRouteError(res, err);
  }
});

// Unknown API routes -> JSON 404
app.use('/api', (_req, res) => {
  return sendError(res, 404, 'INVALID_INPUT', 'API endpoint không tồn tại.');
});

// Serve static frontend (prevent stale mobile cache for phone.html / phone.js / phone.css)
app.use(
  express.static(FRONTEND_DIR, {
    setHeaders(res, filePath) {
      const base = path.basename(filePath).toLowerCase();
      if (base === 'phone.html' || base === 'phone.js' || base === 'phone.css') {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
      }
    },
  })
);

// Error-handling middleware (e.g., malformed JSON)
app.use((err, _req, res, _next) => {
  if (err && err.type === 'entity.parse.failed') {
    return sendError(res, 400, 'INVALID_INPUT', 'Dữ liệu JSON gửi lên không hợp lệ.');
  }
  return handleRouteError(res, err);
});

async function startServer() {
  const caps = await detectCapabilities();
  const ytdlp = await downloader.detectYtDlp();
  await downloader.warmQrCodes();
  const lanIp = getPrimaryLanIp();

  const server = app.listen(PORT, HOST, () => {
    console.log('');
    console.log('====================================================');
    console.log('  Video Shrink Server is running!');
    console.log(`  Local:    http://localhost:${PORT}`);
    console.log(`  LAN/WiFi: http://${lanIp}:${PORT}`);
    console.log(`  Receive:  http://${lanIp}:${PORT}/receive`);
    console.log(`  FFmpeg:   ${caps.ffmpegVersion}`);
    console.log(`  yt-dlp:   ${ytdlp.ytdlpAvailable ? ytdlp.ytdlpVersion : 'not found'}`);
    console.log(`  Encoder:  ${caps.recommendedEncoder} (available: ${caps.encoders.map((e) => e.id).join(', ')})`);
    console.log('====================================================');
    console.log('');
  });

  // Disable request timeout for large drag-and-drop uploads / long downloads
  server.requestTimeout = 0;
  server.headersTimeout = 0;
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error('Failed to start Video Shrink server:', err);
    process.exit(1);
  });
}

module.exports = { app, startServer };
