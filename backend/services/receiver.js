'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MIME_BY_EXT = {
  // Images
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
  '.ico': 'image/x-icon',
  '.dng': 'image/x-adobe-dng',

  // Videos
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.m4v': 'video/x-m4v',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.3gp': 'video/3gpp',
  '.3g2': 'video/3gpp2',
  '.ts': 'video/mp2t',
  '.mts': 'video/mp2t',
  '.m2ts': 'video/mp2t',
  '.flv': 'video/x-flv',
  '.wmv': 'video/x-ms-wmv',
  '.mpeg': 'video/mpeg',
  '.mpg': 'video/mpeg',

  // Audio
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',

  // Documents & Archives
  '.pdf': 'application/pdf',
  '.zip': 'application/zip',
  '.rar': 'application/vnd.rar',
  '.7z': 'application/x-7z-compressed',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
};

const WINDOWS_RESERVED_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;

function makeStableId(fileName) {
  return crypto
    .createHash('sha1')
    .update(String(fileName).toLowerCase())
    .digest('hex')
    .slice(0, 12);
}

function sanitizeReceivedFileName(rawName) {
  let decoded = typeof rawName === 'string' ? rawName : '';
  try {
    decoded = decodeURIComponent(decoded);
  } catch (_) {}

  let base = path.basename(decoded).replace(/[<>:"/\\|?*\x00-\x1F]/g, '_');
  base = base.replace(/[\s.]+$/g, '').trim();

  if (!base || base === '.gitkeep' || base.toLowerCase().endsWith('.part')) {
    base = `file_${Date.now()}`;
  }

  if (WINDOWS_RESERVED_RE.test(base)) {
    base = `_${base}`;
  }

  if (base.length > 180) {
    const ext = path.extname(base).slice(0, 20);
    const stem = path.basename(base, ext).slice(0, 180 - ext.length);
    base = `${stem}${ext}`;
  }

  return base;
}

function detectMimeType(fileName, headerMime) {
  const cleanHeader =
    typeof headerMime === 'string'
      ? headerMime.split(';')[0].trim().toLowerCase()
      : '';

  if (
    cleanHeader &&
    cleanHeader !== 'application/octet-stream' &&
    /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(cleanHeader)
  ) {
    return cleanHeader;
  }

  const ext = path.extname(fileName || '').toLowerCase();
  if (ext && MIME_BY_EXT[ext]) {
    return MIME_BY_EXT[ext];
  }

  return 'application/octet-stream';
}

function detectKind(mimeType, fileName) {
  const mime = String(mimeType || '').toLowerCase();
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';

  const ext = path.extname(fileName || '').toLowerCase();
  const extMime = MIME_BY_EXT[ext] || '';
  if (extMime.startsWith('image/')) return 'image';
  if (extMime.startsWith('video/')) return 'video';

  return 'other';
}

class ReceiverService {
  constructor({ receivedDir }) {
    this.receivedDir = path.resolve(receivedDir);
    fs.mkdirSync(this.receivedDir, { recursive: true });

    this.files = new Map();
    this.reservedNames = new Set();
    this.clients = new Set();

    this.scan();
  }

  scan() {
    fs.mkdirSync(this.receivedDir, { recursive: true });
    const entries = fs.readdirSync(this.receivedDir);
    const seenIds = new Set();

    for (const entry of entries) {
      if (entry === '.gitkeep' || entry.toLowerCase().endsWith('.part')) {
        continue;
      }

      const fullPath = path.join(this.receivedDir, entry);
      let stat;
      try {
        stat = fs.statSync(fullPath);
      } catch (_) {
        continue;
      }
      if (!stat.isFile()) continue;

      const id = makeStableId(entry);
      seenIds.add(id);

      const existing = this.files.get(id);
      const mimeType =
        (existing && existing.mimeType) || detectMimeType(entry, null);
      const kind = detectKind(mimeType, entry);
      const receivedAt =
        (existing && existing.receivedAt) ||
        new Date(stat.birthtimeMs || stat.mtimeMs || Date.now()).toISOString();

      this.files.set(id, {
        id,
        name: entry,
        originalName: (existing && existing.originalName) || entry,
        path: fullPath,
        sizeBytes: stat.size,
        mimeType,
        kind,
        receivedAt,
        previewUrl: `/api/receive/files/${id}/raw`,
      });
    }

    for (const id of Array.from(this.files.keys())) {
      if (!seenIds.has(id)) {
        this.files.delete(id);
      }
    }
  }

  prepareUpload(rawName) {
    const originalName = sanitizeReceivedFileName(rawName);
    const ext = path.extname(originalName);
    const stem = path.basename(originalName, ext);

    let candidate = originalName;
    let counter = 1;
    while (
      this.reservedNames.has(candidate.toLowerCase()) ||
      fs.existsSync(path.join(this.receivedDir, candidate))
    ) {
      candidate = `${stem} (${counter})${ext}`;
      counter += 1;
    }

    this.reservedNames.add(candidate.toLowerCase());

    const finalPath = path.join(this.receivedDir, candidate);
    const partToken = crypto.randomBytes(4).toString('hex');
    const partPath = path.join(this.receivedDir, `.${candidate}.${partToken}.part`);

    return {
      originalName,
      finalName: candidate,
      finalPath,
      partPath,
    };
  }

  releaseReservation(finalName) {
    if (finalName) {
      this.reservedNames.delete(String(finalName).toLowerCase());
    }
  }

  registerUploadedFile({ finalName, originalName, finalPath, headerMime }) {
    const stat = fs.statSync(finalPath);
    const id = makeStableId(finalName);
    const mimeType = detectMimeType(finalName, headerMime);
    const kind = detectKind(mimeType, finalName);

    const record = {
      id,
      name: finalName,
      originalName: originalName || finalName,
      path: finalPath,
      sizeBytes: stat.size,
      mimeType,
      kind,
      receivedAt: new Date().toISOString(),
      previewUrl: `/api/receive/files/${id}/raw`,
    };

    this.files.set(id, record);
    this.broadcast('file_added', { file: record });
    return record;
  }

  listFiles() {
    this.scan();
    return Array.from(this.files.values()).sort((a, b) => {
      const timeDiff = Date.parse(b.receivedAt) - Date.parse(a.receivedAt);
      if (timeDiff !== 0) return timeDiff;
      return b.name.localeCompare(a.name);
    });
  }

  getFile(id) {
    const record = this.files.get(id);
    if (!record) return null;
    if (!fs.existsSync(record.path)) {
      this.files.delete(id);
      return null;
    }
    return record;
  }

  deleteFile(id) {
    const record = this.files.get(id);
    if (!record) return false;

    try {
      if (fs.existsSync(record.path)) {
        fs.unlinkSync(record.path);
      }
    } catch (err) {
      const error = new Error(`Không thể xóa tệp trên đĩa: ${err.message}`);
      error.status = 500;
      error.code = 'DELETE_FAILED';
      throw error;
    }

    this.files.delete(id);
    this.broadcast('file_deleted', { id });
    return true;
  }

  broadcast(eventName, payload) {
    const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of Array.from(this.clients)) {
      try {
        res.write(frame);
      } catch (_) {
        this.clients.delete(res);
      }
    }
  }

  addSseClient(req, res) {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    const initPayload = {
      saveDir: this.receivedDir,
      files: this.listFiles(),
    };
    res.write(`event: init\ndata: ${JSON.stringify(initPayload)}\n\n`);

    this.clients.add(res);

    const heartbeat = setInterval(() => {
      try {
        res.write(': heartbeat\n\n');
      } catch (_) {
        clearInterval(heartbeat);
        this.clients.delete(res);
      }
    }, 15000);

    const cleanup = () => {
      clearInterval(heartbeat);
      this.clients.delete(res);
    };

    req.on('close', cleanup);
  }
}

module.exports = {
  ReceiverService,
  sanitizeReceivedFileName,
  detectMimeType,
  detectKind,
  makeStableId,
};
