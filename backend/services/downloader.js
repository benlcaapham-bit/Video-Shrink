'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const { getPrimaryLanIp, generateQrDataUrl } = require('./windows');
const { probeVideo } = require('./probe');
const {
  extractThreadsVideo,
  downloadThreadsStream,
  sanitizeWindowsFilename,
} = require('./threads');

const SUPPORTED_PLATFORMS = ['facebook', 'tiktok', 'threads'];

const QUALITY_FORMATS = {
  best: 'bv*+ba/b',
  '1080': 'bv*[height<=1080]+ba/b[height<=1080]/b',
  '720': 'bv*[height<=720]+ba/b[height<=720]/b',
  '480': 'bv*[height<=480]+ba/b[height<=480]/b',
};

const VIDEO_EXTS = new Set(['.mp4', '.mkv', '.webm', '.mov', '.m4v', '.avi', '.flv', '.ts']);

function makeStableId(fileName) {
  return crypto
    .createHash('sha1')
    .update(String(fileName).toLowerCase())
    .digest('hex')
    .slice(0, 12);
}

function makeJobId() {
  return `dl_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
}

function createAppError(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

function hostMatches(hostname, domains) {
  const h = String(hostname || '').toLowerCase().replace(/^www\./, '');
  return domains.some((d) => h === d || h.endsWith(`.${d}`));
}

/**
 * Validate URL and detect supported social platform.
 * Returns { url, normalizedUrl, platform } or throws a 400 error.
 */
function parseSocialUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw createAppError(
      400,
      'INVALID_URL',
      'Vui lòng nhập đường dẫn video từ Facebook, TikTok hoặc Threads.'
    );
  }

  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch (_) {
    throw createAppError(
      400,
      'UNSUPPORTED_URL',
      'Chỉ hỗ trợ link video từ Facebook, TikTok và Threads.'
    );
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw createAppError(
      400,
      'UNSUPPORTED_URL',
      'Chỉ hỗ trợ link video từ Facebook, TikTok và Threads.'
    );
  }

  const host = parsed.hostname.toLowerCase();
  let platform = null;

  if (hostMatches(host, ['facebook.com', 'fb.watch', 'fb.com'])) {
    platform = 'facebook';
  } else if (hostMatches(host, ['tiktok.com'])) {
    platform = 'tiktok';
  } else if (hostMatches(host, ['threads.net', 'threads.com'])) {
    platform = 'threads';
  }

  if (!platform) {
    throw createAppError(
      400,
      'UNSUPPORTED_PLATFORM',
      'Chỉ hỗ trợ link video từ Facebook, TikTok và Threads.'
    );
  }

  const originalUrl = parsed.toString();

  return {
    url: originalUrl,
    normalizedUrl: originalUrl,
    platform,
  };
}

function normalizeQuality(rawQuality) {
  const q = String(rawQuality || 'best').trim().toLowerCase();
  if (Object.prototype.hasOwnProperty.call(QUALITY_FORMATS, q)) {
    return q;
  }
  return 'best';
}

function runCommandQuick(cmd, args, timeoutMs = 10000) {
  return new Promise((resolve) => {
    try {
      execFile(
        cmd,
        args,
        { windowsHide: true, timeout: timeoutMs, encoding: 'utf8' },
        (err, stdout, stderr) => {
          if (err) {
            return resolve({ ok: false, stdout: stdout || '', stderr: stderr || '', err });
          }
          return resolve({ ok: true, stdout: (stdout || '').trim(), stderr: (stderr || '').trim() });
        }
      );
    } catch (err) {
      resolve({ ok: false, stdout: '', stderr: '', err });
    }
  });
}

function killProcessTree(pid) {
  return new Promise((resolve) => {
    if (!pid) return resolve();
    if (process.platform === 'win32') {
      execFile('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }, () => {
        resolve();
      });
    } else {
      try {
        process.kill(pid, 'SIGKILL');
      } catch (_) {}
      resolve();
    }
  });
}

function safeJsonParse(str) {
  try {
    return JSON.parse(str);
  } catch (_) {
    return null;
  }
}

function parsePercent(raw) {
  if (!raw || raw === 'NA' || raw === 'N/A') return null;
  const cleaned = String(raw).replace('%', '').trim();
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return null;
  return Math.max(0, Math.min(100, Math.round(num * 10) / 10));
}

function cleanMetric(raw) {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (!trimmed || trimmed === 'NA' || trimmed === 'N/A' || trimmed === 'Unknown') {
    return null;
  }
  return trimmed;
}

function friendlyYtDlpError(stderrText, platform) {
  const text = String(stderrText || '');
  const lower = text.toLowerCase();

  if (lower.includes('private') || lower.includes('login') || lower.includes('cookies') || lower.includes('sign in')) {
    return 'Video ở chế độ riêng tư hoặc yêu cầu đăng nhập nên không thể tải công khai.';
  }
  if (lower.includes('not available') || lower.includes('unavailable') || lower.includes('removed') || lower.includes('404')) {
    return 'Video không tồn tại, đã bị xóa hoặc bị giới hạn khu vực.';
  }
  if (lower.includes('no video formats found') || lower.includes('no video could be found')) {
    return 'Không tìm thấy luồng video trong đường dẫn này (có thể bài viết chỉ chứa ảnh hoặc văn bản).';
  }
  if (lower.includes('unsupported url')) {
    return `Đường dẫn ${platform || 'này'} không chứa video được hỗ trợ.`;
  }
  if (lower.includes('timed out') || lower.includes('connection') || lower.includes('network')) {
    return 'Không thể kết nối tới máy chủ video. Vui lòng kiểm tra mạng và thử lại.';
  }

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.startsWith('ERROR:'));
  if (lines.length > 0) {
    return lines[lines.length - 1].replace(/^ERROR:\s*/i, '').slice(0, 240);
  }

  return 'Không thể tải video từ đường dẫn này. Vui lòng kiểm tra lại link hoặc thử lại sau.';
}

class SocialDownloaderService {
  constructor({ downloadsDir, binDir, port = 8787 }) {
    this.downloadsDir = path.resolve(downloadsDir);
    this.binDir = path.resolve(binDir);
    this.port = Number(port) || 8787;

    fs.mkdirSync(this.downloadsDir, { recursive: true });
    fs.mkdirSync(this.binDir, { recursive: true });

    this.jobs = new Map();
    this.activeProcs = new Map(); // jobId -> { proc, tempDir }
    this.files = new Map();
    this.qrCache = new Map(); // lanDownloadUrl -> qrDataUrl
    this.clients = new Set();

    this.ytdlpBin = null;
    this.ytdlpVersion = null;
    this.ffmpegLocation = null;

    this.scanFiles();
  }

  async detectYtDlp(forceRefresh = false) {
    if (!forceRefresh && this.ytdlpBin && this.ytdlpVersion) {
      return {
        ytdlpAvailable: true,
        ytdlpVersion: this.ytdlpVersion,
        ytdlpBin: this.ytdlpBin,
      };
    }

    const localExe = path.join(this.binDir, process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
    const candidates = [];
    if (fs.existsSync(localExe)) {
      candidates.push(localExe);
    }
    candidates.push('yt-dlp');

    for (const candidate of candidates) {
      const res = await runCommandQuick(candidate, ['--version'], 10000);
      if (res.ok && res.stdout) {
        this.ytdlpBin = candidate;
        this.ytdlpVersion = res.stdout.split(/\r?\n/)[0].trim();
        return {
          ytdlpAvailable: true,
          ytdlpVersion: this.ytdlpVersion,
          ytdlpBin: this.ytdlpBin,
        };
      }
    }

    this.ytdlpBin = null;
    this.ytdlpVersion = null;
    return {
      ytdlpAvailable: false,
      ytdlpVersion: null,
      ytdlpBin: null,
    };
  }

  async resolveFfmpegLocation() {
    if (this.ffmpegLocation !== null) {
      return this.ffmpegLocation || null;
    }

    const cmd = process.platform === 'win32' ? 'where' : 'which';
    const res = await runCommandQuick(cmd, ['ffmpeg'], 5000);
    if (res.ok && res.stdout) {
      const firstLine = res.stdout.split(/\r?\n/)[0].trim();
      if (firstLine && fs.existsSync(firstLine)) {
        this.ffmpegLocation = path.dirname(firstLine);
        return this.ffmpegLocation;
      }
    }

    this.ffmpegLocation = '';
    return null;
  }

  async getStatus() {
    const info = await this.detectYtDlp(false);
    return {
      ok: true,
      ytdlpAvailable: info.ytdlpAvailable,
      ytdlpVersion: info.ytdlpVersion,
      saveDir: this.downloadsDir,
      supportedPlatforms: [...SUPPORTED_PLATFORMS],
    };
  }

  getMetaPath(videoPath) {
    return `${videoPath}.meta.json`;
  }

  buildLanDownloadUrl(id) {
    const lanIp = getPrimaryLanIp();
    return `http://${lanIp}:${this.port}/api/social/files/${id}/download`;
  }

  async ensureQrDataUrl(fileRecord) {
    if (!fileRecord) return null;
    const lanDownloadUrl = this.buildLanDownloadUrl(fileRecord.id);
    fileRecord.lanDownloadUrl = lanDownloadUrl;

    if (this.qrCache.has(lanDownloadUrl)) {
      fileRecord.qrDataUrl = this.qrCache.get(lanDownloadUrl);
      return fileRecord.qrDataUrl;
    }

    try {
      const qrDataUrl = await generateQrDataUrl(lanDownloadUrl);
      this.qrCache.set(lanDownloadUrl, qrDataUrl);
      fileRecord.qrDataUrl = qrDataUrl;
      return qrDataUrl;
    } catch (_) {
      return fileRecord.qrDataUrl || null;
    }
  }

  readSidecarMeta(videoPath) {
    const metaPath = this.getMetaPath(videoPath);
    if (!fs.existsSync(metaPath)) return null;
    try {
      const raw = fs.readFileSync(metaPath, 'utf8');
      return JSON.parse(raw);
    } catch (_) {
      return null;
    }
  }

  writeSidecarMeta(videoPath, data) {
    const metaPath = this.getMetaPath(videoPath);
    try {
      fs.writeFileSync(metaPath, JSON.stringify(data, null, 2), 'utf8');
    } catch (_) {}
  }

  scanFiles() {
    fs.mkdirSync(this.downloadsDir, { recursive: true });
    const entries = fs.readdirSync(this.downloadsDir);
    const seenIds = new Set();

    for (const entry of entries) {
      if (
        entry === '.gitkeep' ||
        entry.startsWith('.') ||
        entry.toLowerCase().endsWith('.meta.json') ||
        entry.toLowerCase().endsWith('.part') ||
        entry.toLowerCase().endsWith('.ytdl')
      ) {
        continue;
      }

      const fullPath = path.join(this.downloadsDir, entry);
      let stat;
      try {
        stat = fs.statSync(fullPath);
      } catch (_) {
        continue;
      }
      if (!stat.isFile()) continue;

      const ext = path.extname(entry).toLowerCase();
      if (!VIDEO_EXTS.has(ext)) continue;

      const meta = this.readSidecarMeta(fullPath);
      const id = (meta && meta.id) || makeStableId(entry);
      seenIds.add(id);

      const existing = this.files.get(id);
      const lanDownloadUrl = this.buildLanDownloadUrl(id);
      const cachedQr = this.qrCache.get(lanDownloadUrl) || (existing && existing.qrDataUrl) || null;

      const record = {
        id,
        name: entry,
        title: (meta && meta.title) || (existing && existing.title) || path.basename(entry, ext),
        platform: (meta && meta.platform) || (existing && existing.platform) || 'unknown',
        sourceUrl: (meta && meta.sourceUrl) || (existing && existing.sourceUrl) || null,
        path: fullPath,
        sizeBytes: stat.size,
        durationSec:
          meta && Number.isFinite(Number(meta.durationSec))
            ? Number(meta.durationSec)
            : existing && existing.durationSec != null
            ? existing.durationSec
            : null,
        thumbnail: (meta && meta.thumbnail) || (existing && existing.thumbnail) || null,
        downloadedAt:
          (meta && meta.downloadedAt) ||
          (existing && existing.downloadedAt) ||
          new Date(stat.birthtimeMs || stat.mtimeMs || Date.now()).toISOString(),
        downloadUrl: `/api/social/files/${id}/download`,
        lanDownloadUrl,
        qrDataUrl: cachedQr,
      };

      this.files.set(id, record);
    }

    for (const id of Array.from(this.files.keys())) {
      if (!seenIds.has(id)) {
        this.files.delete(id);
      }
    }
  }

  async warmQrCodes() {
    for (const file of this.files.values()) {
      if (!file.qrDataUrl) {
        await this.ensureQrDataUrl(file);
      }
    }
  }

  listFiles() {
    this.scanFiles();
    return Array.from(this.files.values()).sort((a, b) => {
      const diff = Date.parse(b.downloadedAt) - Date.parse(a.downloadedAt);
      if (diff !== 0) return diff;
      return b.name.localeCompare(a.name);
    });
  }

  getFile(id) {
    let record = this.files.get(id);
    if (!record) {
      this.scanFiles();
      record = this.files.get(id);
    }
    if (!record) return null;
    if (!fs.existsSync(record.path)) {
      this.files.delete(id);
      return null;
    }
    record.lanDownloadUrl = this.buildLanDownloadUrl(record.id);
    return record;
  }

  deleteFile(id) {
    const record = this.getFile(id);
    if (!record) return false;

    try {
      if (fs.existsSync(record.path)) {
        fs.unlinkSync(record.path);
      }
      const metaPath = this.getMetaPath(record.path);
      if (fs.existsSync(metaPath)) {
        fs.unlinkSync(metaPath);
      }
    } catch (err) {
      throw createAppError(500, 'DELETE_FAILED', `Không thể xóa tệp video: ${err.message}`);
    }

    this.files.delete(id);
    this.broadcast('file_deleted', { id });
    return true;
  }

  listJobs() {
    return Array.from(this.jobs.values()).sort(
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
    );
  }

  getJob(id) {
    return this.jobs.get(id) || null;
  }

  updateJob(job, patch) {
    Object.assign(job, patch, { updatedAt: new Date().toISOString() });
    this.broadcast('job_update', { job });
    return job;
  }

  cleanupTempDir(tempDir) {
    if (!tempDir) return;
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch (_) {}
  }

  cleanupPartialFilesForJob(jobToken) {
    try {
      const entries = fs.readdirSync(this.downloadsDir);
      for (const entry of entries) {
        const lower = entry.toLowerCase();
        if (
          entry.includes(jobToken) &&
          (lower.endsWith('.part') || lower.endsWith('.ytdl') || lower.includes('.part-'))
        ) {
          try {
            fs.unlinkSync(path.join(this.downloadsDir, entry));
          } catch (_) {}
        }
      }
    } catch (_) {}
  }

  async startDownload({ url, quality }) {
    const parsed = parseSocialUrl(url);
    const normalizedQuality = normalizeQuality(quality);

    if (parsed.platform !== 'threads') {
      const status = await this.detectYtDlp(false);
      if (!status.ytdlpAvailable || !status.ytdlpBin) {
        throw createAppError(
          503,
          'YTDLP_UNAVAILABLE',
          'Không tìm thấy công cụ yt-dlp trên máy chủ. Vui lòng kiểm tra cài đặt.'
        );
      }
    }

    const now = new Date().toISOString();
    const job = {
      id: makeJobId(),
      url: parsed.url,
      platform: parsed.platform,
      quality: normalizedQuality,
      status: 'queued',
      title: null,
      thumbnail: null,
      percent: 0,
      speed: null,
      eta: null,
      totalSizeText: null,
      error: null,
      file: null,
      createdAt: now,
      updatedAt: now,
    };

    this.jobs.set(job.id, job);
    this.broadcast('job_update', { job });

    // Start asynchronously so POST returns 201 immediately
    setImmediate(() => {
      this._runDownloadJob(job, parsed.normalizedUrl).catch((err) => {
        if (job.status !== 'cancelled' && job.status !== 'completed') {
          this.updateJob(job, {
            status: 'failed',
            error: err.message || 'Tải video thất bại.',
          });
        }
      });
    });

    return job;
  }

  async _runDownloadJob(job, targetUrl) {
    if (job.status === 'cancelled') return;

    if (job.platform === 'threads') {
      return this._runThreadsDownloadJob(job, targetUrl);
    }

    const ffmpegLoc = await this.resolveFfmpegLocation();
    const jobToken = job.id.slice(-6);
    const tempDir = path.join(this.downloadsDir, `.tmp_${job.id}`);
    fs.mkdirSync(tempDir, { recursive: true });

    const formatSelector = QUALITY_FORMATS[job.quality] || QUALITY_FORMATS.best;
    const outputTemplate = `%(title).80B [%(id)s]_${jobToken}.%(ext)s`;

    const args = [
      '--no-playlist',
      '--no-simulate',
      '--newline',
      '--progress',
      '--windows-filenames',
      '--merge-output-format',
      'mp4',
      '-f',
      formatSelector,
      '-P',
      `home:${this.downloadsDir}`,
      '-P',
      `temp:${tempDir}`,
      '-o',
      outputTemplate,
      '--print',
      'before_dl:META|%(title)j|%(thumbnail)j|%(duration)j|%(id)j',
      '--print',
      'after_move:FINAL|%(filepath)j|%(title)j|%(thumbnail)j|%(duration)j',
      '--progress-template',
      'download:PROG|%(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s|%(progress._total_bytes_str)s|%(progress._total_bytes_estimate_str)s',
    ];

    if (ffmpegLoc) {
      args.push('--ffmpeg-location', ffmpegLoc);
    }

    args.push(targetUrl);

    this.updateJob(job, { status: 'fetching', percent: 0 });

    const proc = spawn(this.ytdlpBin, args, {
      windowsHide: true,
      env: {
        ...process.env,
        PYTHONIOENCODING: 'utf-8',
        PYTHONUTF8: '1',
      },
    });

    this.activeProcs.set(job.id, { proc, tempDir, jobToken });

    let stderrBuf = '';
    let finalMeta = null;
    let durationSec = null;
    let lastEmitAt = 0;

    const handleLine = (rawLine) => {
      const line = String(rawLine || '').trim();
      if (!line) return;

      if (line.startsWith('META|')) {
        const parts = line.slice(5).split('|');
        const title = safeJsonParse(parts[0]);
        const thumbnail = safeJsonParse(parts[1]);
        const dur = safeJsonParse(parts[2]);
        if (typeof dur === 'number' && Number.isFinite(dur)) {
          durationSec = Math.round(dur * 100) / 100;
        }
        this.updateJob(job, {
          status: job.status === 'fetching' ? 'downloading' : job.status,
          title: typeof title === 'string' && title.trim() ? title.trim() : job.title,
          thumbnail: typeof thumbnail === 'string' && thumbnail.trim() ? thumbnail.trim() : job.thumbnail,
        });
        return;
      }

      if (line.startsWith('FINAL|')) {
        const parts = line.slice(6).split('|');
        const filepath = safeJsonParse(parts[0]);
        const title = safeJsonParse(parts[1]);
        const thumbnail = safeJsonParse(parts[2]);
        const dur = safeJsonParse(parts[3]);
        if (typeof dur === 'number' && Number.isFinite(dur)) {
          durationSec = Math.round(dur * 100) / 100;
        }
        finalMeta = {
          filepath: typeof filepath === 'string' ? filepath : null,
          title: typeof title === 'string' && title.trim() ? title.trim() : job.title,
          thumbnail: typeof thumbnail === 'string' && thumbnail.trim() ? thumbnail.trim() : job.thumbnail,
          durationSec,
        };
        return;
      }

      if (line.startsWith('PROG|')) {
        const parts = line.slice(5).split('|');
        const pct = parsePercent(parts[0]);
        const speed = cleanMetric(parts[1]);
        const eta = cleanMetric(parts[2]);
        const totalSizeText = cleanMetric(parts[3]) || cleanMetric(parts[4]);

        const nowMs = Date.now();
        if (nowMs - lastEmitAt >= 200 || pct === 100) {
          lastEmitAt = nowMs;
          this.updateJob(job, {
            status: 'downloading',
            percent: pct != null ? pct : job.percent,
            speed: speed || job.speed,
            eta: eta || job.eta,
            totalSizeText: totalSizeText || job.totalSizeText,
          });
        }
        return;
      }

      if (/^\[Merger\]/i.test(line) || /^\[Fixup/i.test(line)) {
        this.updateJob(job, { status: 'merging', percent: Math.max(job.percent || 0, 99) });
      }
    };

    const attachLineReader = (stream, isStderr) => {
      let remainder = '';
      stream.on('data', (chunk) => {
        const text = chunk.toString('utf8');
        if (isStderr) {
          stderrBuf += text;
          if (stderrBuf.length > 16000) {
            stderrBuf = stderrBuf.slice(-16000);
          }
        }
        const combined = remainder + text;
        const lines = combined.split(/\r?\n/);
        remainder = lines.pop() || '';
        for (const l of lines) {
          handleLine(l);
        }
      });
      stream.on('end', () => {
        if (remainder.trim()) {
          handleLine(remainder);
        }
      });
    };

    attachLineReader(proc.stdout, false);
    attachLineReader(proc.stderr, true);

    await new Promise((resolve) => {
      proc.on('error', (err) => {
        this.activeProcs.delete(job.id);
        this.cleanupTempDir(tempDir);
        this.cleanupPartialFilesForJob(jobToken);
        if (job.status !== 'cancelled') {
          this.updateJob(job, {
            status: 'failed',
            error: `Không thể khởi chạy yt-dlp: ${err.message}`,
          });
        }
        resolve();
      });

      proc.on('close', async (code) => {
        this.activeProcs.delete(job.id);
        this.cleanupTempDir(tempDir);

        if (job.status === 'cancelled') {
          this.cleanupPartialFilesForJob(jobToken);
          return resolve();
        }

        if (code !== 0) {
          this.cleanupPartialFilesForJob(jobToken);
          this.updateJob(job, {
            status: 'failed',
            error: friendlyYtDlpError(stderrBuf, job.platform),
          });
          return resolve();
        }

        // Locate downloaded output file
        let outputPath = finalMeta && finalMeta.filepath;
        if (!outputPath || !fs.existsSync(outputPath)) {
          // Fallback: find file in downloadsDir containing jobToken
          try {
            const entries = fs.readdirSync(this.downloadsDir);
            const match = entries.find(
              (e) =>
                e.includes(`_${jobToken}.`) &&
                !e.toLowerCase().endsWith('.meta.json') &&
                !e.toLowerCase().endsWith('.part') &&
                !e.toLowerCase().endsWith('.ytdl')
            );
            if (match) {
              outputPath = path.join(this.downloadsDir, match);
            }
          } catch (_) {}
        }

        if (!outputPath || !fs.existsSync(outputPath)) {
          this.updateJob(job, {
            status: 'failed',
            error: 'Tải hoàn tất nhưng không tìm thấy tệp video đầu ra trên đĩa.',
          });
          return resolve();
        }

        try {
          const stat = fs.statSync(outputPath);
          const fileName = path.basename(outputPath);
          const id = makeStableId(fileName);
          const downloadedAt = new Date().toISOString();
          const title =
            (finalMeta && finalMeta.title) ||
            job.title ||
            path.basename(fileName, path.extname(fileName));
          const thumbnail = (finalMeta && finalMeta.thumbnail) || job.thumbnail || null;
          const finalDuration =
            finalMeta && Number.isFinite(Number(finalMeta.durationSec))
              ? Number(finalMeta.durationSec)
              : durationSec;

          const lanDownloadUrl = this.buildLanDownloadUrl(id);
          const fileRecord = {
            id,
            name: fileName,
            title,
            platform: job.platform,
            sourceUrl: job.url,
            path: outputPath,
            sizeBytes: stat.size,
            durationSec: finalDuration,
            thumbnail,
            downloadedAt,
            downloadUrl: `/api/social/files/${id}/download`,
            lanDownloadUrl,
            qrDataUrl: null,
          };

          await this.ensureQrDataUrl(fileRecord);

          this.writeSidecarMeta(outputPath, {
            id: fileRecord.id,
            name: fileRecord.name,
            title: fileRecord.title,
            platform: fileRecord.platform,
            sourceUrl: fileRecord.sourceUrl,
            sizeBytes: fileRecord.sizeBytes,
            durationSec: fileRecord.durationSec,
            thumbnail: fileRecord.thumbnail,
            downloadedAt: fileRecord.downloadedAt,
          });

          this.files.set(id, fileRecord);
          this.broadcast('file_added', { file: fileRecord });

          this.updateJob(job, {
            status: 'completed',
            percent: 100,
            title: fileRecord.title,
            thumbnail: fileRecord.thumbnail,
            eta: '00:00',
            file: fileRecord,
            error: null,
          });
        } catch (err) {
          this.updateJob(job, {
            status: 'failed',
            error: `Không thể lưu thông tin video đã tải: ${err.message}`,
          });
        }

        resolve();
      });
    });
  }

  async _runThreadsDownloadJob(job, targetUrl) {
    if (job.status === 'cancelled') return;

    const jobToken = job.id.slice(-6);
    const tempDir = path.join(this.downloadsDir, `.tmp_${job.id}`);
    fs.mkdirSync(tempDir, { recursive: true });

    const abortController = new AbortController();
    this.activeProcs.set(job.id, { abortController, tempDir, jobToken });

    this.updateJob(job, { status: 'fetching', percent: 0 });

    try {
      const info = await extractThreadsVideo(targetUrl, {
        signal: abortController.signal,
        quality: job.quality,
      });

      if (job.status === 'cancelled' || abortController.signal.aborted) {
        return;
      }

      this.updateJob(job, {
        status: 'downloading',
        title: info.title || job.title,
        thumbnail: info.thumbnail || job.thumbnail,
        percent: 0,
      });

      const tempFile = path.join(tempDir, 'video.mp4');
      await downloadThreadsStream({
        videoUrl: info.selected.url,
        destPath: tempFile,
        signal: abortController.signal,
        onProgress: (prog) => {
          if (job.status === 'cancelled') return;
          this.updateJob(job, {
            status: 'downloading',
            percent: prog.percent != null ? prog.percent : job.percent,
            speed: prog.speed || job.speed,
            eta: prog.eta || job.eta,
            totalSizeText: prog.totalSizeText || job.totalSizeText,
          });
        },
      });

      if (job.status === 'cancelled' || abortController.signal.aborted) {
        return;
      }

      const safeTitle = sanitizeWindowsFilename(info.title || 'Threads Video', 80);
      const safeCode = sanitizeWindowsFilename(info.shortcode || 'threads', 32);
      const fileName = `${safeTitle} [${safeCode}]_${jobToken}.mp4`;
      const outputPath = path.join(this.downloadsDir, fileName);

      try {
        fs.renameSync(tempFile, outputPath);
      } catch (_) {
        fs.copyFileSync(tempFile, outputPath);
        try {
          fs.unlinkSync(tempFile);
        } catch (_) {}
      }

      let durationSec =
        Number.isFinite(Number(info.durationSec)) && Number(info.durationSec) > 0
          ? Number(info.durationSec)
          : null;

      try {
        const probed = await probeVideo(outputPath, 'downloaded');
        if (probed && Number.isFinite(Number(probed.durationSec))) {
          durationSec = Number(probed.durationSec);
        }
      } catch (probeErr) {
        try {
          if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
        } catch (_) {}
        throw new Error(
          probeErr.message || 'Tệp tải về từ Threads không phải là video hợp lệ.'
        );
      }

      const stat = fs.statSync(outputPath);
      const id = makeStableId(fileName);
      const downloadedAt = new Date().toISOString();
      const lanDownloadUrl = this.buildLanDownloadUrl(id);

      const fileRecord = {
        id,
        name: fileName,
        title: info.title || safeTitle,
        platform: job.platform,
        sourceUrl: job.url,
        path: outputPath,
        sizeBytes: stat.size,
        durationSec,
        thumbnail: info.thumbnail || job.thumbnail || null,
        downloadedAt,
        downloadUrl: `/api/social/files/${id}/download`,
        lanDownloadUrl,
        qrDataUrl: null,
      };

      await this.ensureQrDataUrl(fileRecord);

      this.writeSidecarMeta(outputPath, {
        id: fileRecord.id,
        name: fileRecord.name,
        title: fileRecord.title,
        platform: fileRecord.platform,
        sourceUrl: fileRecord.sourceUrl,
        sizeBytes: fileRecord.sizeBytes,
        durationSec: fileRecord.durationSec,
        thumbnail: fileRecord.thumbnail,
        downloadedAt: fileRecord.downloadedAt,
      });

      this.files.set(id, fileRecord);
      this.broadcast('file_added', { file: fileRecord });

      this.updateJob(job, {
        status: 'completed',
        percent: 100,
        title: fileRecord.title,
        thumbnail: fileRecord.thumbnail,
        eta: '00:00',
        file: fileRecord,
        error: null,
      });
    } catch (err) {
      if (job.status === 'cancelled' || (err && err.name === 'AbortError')) {
        return;
      }
      this.updateJob(job, {
        status: 'failed',
        error:
          (err && err.message) ||
          'Không thể tải video từ đường dẫn Threads này. Vui lòng thử lại sau.',
      });
    } finally {
      this.activeProcs.delete(job.id);
      this.cleanupTempDir(tempDir);
    }
  }

  async cancelJob(id) {
    const job = this.jobs.get(id);
    if (!job) return null;

    if (job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled') {
      return job;
    }

    this.updateJob(job, {
      status: 'cancelled',
      error: 'Đã hủy tải video theo yêu cầu.',
    });

    const active = this.activeProcs.get(id);
    if (active) {
      this.activeProcs.delete(id);
      if (active.abortController) {
        try {
          active.abortController.abort();
        } catch (_) {}
      }
      if (active.proc && active.proc.pid) {
        await killProcessTree(active.proc.pid);
      }
      this.cleanupTempDir(active.tempDir);
      this.cleanupPartialFilesForJob(active.jobToken);
    }

    return job;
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
      saveDir: this.downloadsDir,
      jobs: this.listJobs(),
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
  SocialDownloaderService,
  SUPPORTED_PLATFORMS,
  QUALITY_FORMATS,
  parseSocialUrl,
  normalizeQuality,
};
