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
} = require('./services/windows');
const { CompressionManager } = require('./services/compressor');

const PORT = Number(process.env.PORT) || 8787;
const HOST = process.env.HOST || '0.0.0.0';

const ROOT_DIR = path.resolve(__dirname, '..');
const FRONTEND_DIR = path.join(ROOT_DIR, 'frontend');
const UPLOADS_DIR = path.join(__dirname, 'uploads');
const OUTPUTS_DIR = path.join(__dirname, 'outputs');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(OUTPUTS_DIR, { recursive: true });

const manager = new CompressionManager({
  uploadsDir: UPLOADS_DIR,
  outputsDir: OUTPUTS_DIR,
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

// Unknown API routes -> JSON 404
app.use('/api', (_req, res) => {
  return sendError(res, 404, 'INVALID_INPUT', 'API endpoint không tồn tại.');
});

// Serve static frontend
app.use(express.static(FRONTEND_DIR));

// Error-handling middleware (e.g., malformed JSON)
app.use((err, _req, res, _next) => {
  if (err && err.type === 'entity.parse.failed') {
    return sendError(res, 400, 'INVALID_INPUT', 'Dữ liệu JSON gửi lên không hợp lệ.');
  }
  return handleRouteError(res, err);
});

async function startServer() {
  const caps = await detectCapabilities();
  const lanIp = getPrimaryLanIp();

  const server = app.listen(PORT, HOST, () => {
    console.log('');
    console.log('====================================================');
    console.log('  Video Shrink Server is running!');
    console.log(`  Local:    http://localhost:${PORT}`);
    console.log(`  LAN/WiFi: http://${lanIp}:${PORT}`);
    console.log(`  FFmpeg:   ${caps.ffmpegVersion}`);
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
