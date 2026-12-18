'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const EventEmitter = require('events');
const { spawn } = require('child_process');
const { resolveEncoder } = require('./encoders');
const { calculatePlan } = require('./calculator');
const { getPrimaryLanIp, generateQrDataUrl } = require('./windows');

const MAX_HISTORY_JOBS = 20;

class CompressionManager {
  constructor({ uploadsDir, outputsDir, port }) {
    this.uploadsDir = path.resolve(uploadsDir);
    this.outputsDir = path.resolve(outputsDir);
    this.port = port;
    this.records = new Map();
  }

  isUploadedPath(filePath) {
    const resolved = path.resolve(filePath).toLowerCase();
    const uploadsPrefix = this.uploadsDir.toLowerCase() + path.sep;
    return resolved.startsWith(uploadsPrefix);
  }

  buildOutputPath(inputPath, targetSizeMb) {
    const isUploaded = this.isUploadedPath(inputPath);
    const outDir = isUploaded ? this.outputsDir : path.dirname(inputPath);
    let baseName = path.parse(inputPath).name;

    // Strip internal upload prefix like 1734512345_a1b2_
    if (isUploaded) {
      baseName = baseName.replace(/^\d+_[0-9a-f]{4,8}_/i, '');
    }
    if (!baseName) baseName = 'video';

    const sizeLabel = Number.isInteger(targetSizeMb)
      ? String(targetSizeMb)
      : String(targetSizeMb);

    let candidate = path.join(outDir, `${baseName}_shrunk_${sizeLabel}MB.mp4`);
    let counter = 2;
    const normalizedInput = path.resolve(inputPath).toLowerCase();

    while (
      fs.existsSync(candidate) ||
      path.resolve(candidate).toLowerCase() === normalizedInput
    ) {
      candidate = path.join(outDir, `${baseName}_shrunk_${sizeLabel}MB_${counter}.mp4`);
      counter += 1;
    }

    return candidate;
  }

  pruneOldJobs() {
    if (this.records.size <= MAX_HISTORY_JOBS * 2) return;
    const ordered = Array.from(this.records.values()).sort(
      (a, b) => new Date(b.job.createdAt).getTime() - new Date(a.job.createdAt).getTime()
    );
    let kept = 0;
    for (const rec of ordered) {
      const isTerminal =
        rec.job.status === 'completed' ||
        rec.job.status === 'cancelled' ||
        rec.job.status === 'failed';
      if (kept >= MAX_HISTORY_JOBS && isTerminal) {
        this.records.delete(rec.job.id);
      } else {
        kept += 1;
      }
    }
  }

  getJob(jobId) {
    const rec = this.records.get(jobId);
    return rec ? rec.job : null;
  }

  getRecord(jobId) {
    return this.records.get(jobId) || null;
  }

  listJobs() {
    return Array.from(this.records.values())
      .map((r) => r.job)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, MAX_HISTORY_JOBS);
  }

  startJob(fileInfo, options = {}) {
    const plan = calculatePlan(fileInfo, {
      presetId: options.presetId,
      targetSizeMb: options.targetSizeMb,
      autoScale: options.autoScale,
      maxHeight: options.maxHeight,
    });

    const encoderRequested = options.encoder || 'auto';
    const encoderUsed = resolveEncoder(encoderRequested);
    const twoPass = Boolean(options.twoPass) && encoderUsed === 'libx264';
    const totalPasses = twoPass ? 2 : 1;

    const outputPath = this.buildOutputPath(fileInfo.path, plan.targetSizeMb);
    const id = `job_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;

    const job = {
      id,
      status: 'running',
      inputPath: fileInfo.path,
      inputName: fileInfo.name,
      inputSizeBytes: fileInfo.sizeBytes,
      outputPath,
      outputName: path.basename(outputPath),
      presetId: plan.presetId,
      targetSizeMb: plan.targetSizeMb,
      encoderRequested,
      encoderUsed,
      twoPass,
      pass: 1,
      totalPasses,
      plan: {
        videoBitrateKbps: plan.videoBitrateKbps,
        audioBitrateKbps: plan.audioBitrateKbps,
        targetHeight: plan.targetHeight,
        targetFps: plan.targetFps,
      },
      progress: {
        percent: 0,
        speed: 0,
        speedText: '0.0x',
        etaSeconds: null,
        elapsedSeconds: 0,
        currentSizeBytes: 0,
        estimatedOutputBytes: plan.estimatedOutputBytes,
      },
      outputSizeBytes: null,
      outputSizeMb: null,
      compressionRatio: null,
      downloadUrl: null,
      localDownloadUrl: null,
      qrDataUrl: null,
      warning: null,
      error: null,
      createdAt: new Date().toISOString(),
      finishedAt: null,
    };

    const emitter = new EventEmitter();
    const record = {
      job,
      fileInfo,
      plan,
      emitter,
      process: null,
      cancelled: false,
      startTimeMs: Date.now(),
      lastEmitMs: 0,
      passLogPrefix: path.join(this.outputsDir, `${id}_passlog`),
    };

    this.records.set(id, record);
    this.pruneOldJobs();

    // Launch asynchronously on next tick so 202 response returns immediately
    setImmediate(() => {
      this.executeJob(record).catch((err) => {
        if (record.cancelled) return;
        job.status = 'failed';
        job.error = err.message || 'Lỗi không xác định khi nén video.';
        job.finishedAt = new Date().toISOString();
        this.cleanupFile(job.outputPath);
        this.cleanupPassLogs(record.passLogPrefix);
        record.emitter.emit('done', job);
      });
    });

    return job;
  }

  buildFfmpegArgs(record, encoder, passNum) {
    const { fileInfo, plan, job, passLogPrefix } = record;
    const args = ['-hide_banner', '-y', '-i', fileInfo.path];

    const vf = plan.willDownscale
      ? `scale=-2:'min(ih,${plan.targetHeight})'`
      : 'scale=trunc(iw/2)*2:trunc(ih/2)*2';
    args.push('-vf', vf);

    if (plan.targetFps && fileInfo.fps && plan.targetFps < fileInfo.fps - 0.5) {
      args.push('-r', String(plan.targetFps));
    }

    const vKbps = plan.videoBitrateKbps;
    const maxrate = Math.round(vKbps * 1.15);
    const bufsize = Math.round(vKbps * 2);

    args.push('-c:v', encoder);

    if (encoder === 'libx264') {
      args.push('-preset', 'veryfast');
    } else if (encoder === 'h264_nvenc') {
      args.push('-preset', 'p4');
    } else if (encoder === 'h264_qsv') {
      args.push('-preset', 'veryfast');
    } else if (encoder === 'h264_amf') {
      args.push('-quality', 'balanced');
    }

    args.push(
      '-b:v',
      `${vKbps}k`,
      '-maxrate',
      `${maxrate}k`,
      '-bufsize',
      `${bufsize}k`,
      '-pix_fmt',
      'yuv420p'
    );

    if (passNum === 1 && job.totalPasses === 2) {
      args.push(
        '-pass',
        '1',
        '-passlogfile',
        passLogPrefix,
        '-an',
        '-f',
        'null',
        '-progress',
        'pipe:1',
        '-nostats',
        '-loglevel',
        'error',
        '-'
      );
    } else {
      if (passNum === 2 && job.totalPasses === 2) {
        args.push('-pass', '2', '-passlogfile', passLogPrefix);
      }

      if (fileInfo.hasAudio && plan.audioBitrateKbps > 0) {
        args.push('-c:a', 'aac', '-b:a', `${plan.audioBitrateKbps}k`, '-ac', '2');
      } else {
        args.push('-an');
      }

      args.push(
        '-movflags',
        '+faststart',
        '-progress',
        'pipe:1',
        '-nostats',
        '-loglevel',
        'error',
        job.outputPath
      );
    }

    return args;
  }

  runSinglePass(record, encoder, passNum) {
    return new Promise((resolve, reject) => {
      const { job, fileInfo } = record;
      job.pass = passNum;

      const args = this.buildFfmpegArgs(record, encoder, passNum);
      const proc = spawn('ffmpeg', args, { windowsHide: true });
      record.process = proc;

      let stdoutBuf = '';
      let stderrBuf = '';
      let currentBlock = {};
      let maxPassPercent = 0;

      const handleProgressBlock = (block) => {
        if (record.cancelled) return;

        let outTimeSec = 0;
        if (block.out_time_us && block.out_time_us !== 'N/A') {
          const us = Number(block.out_time_us);
          if (Number.isFinite(us) && us >= 0) outTimeSec = us / 1_000_000;
        } else if (block.out_time_ms && block.out_time_ms !== 'N/A') {
          const us = Number(block.out_time_ms);
          if (Number.isFinite(us) && us >= 0) outTimeSec = us / 1_000_000;
        }

        const durationSec = Math.max(0.5, fileInfo.durationSec || 1);
        const passPct = Math.min(100, Math.max(0, (outTimeSec / durationSec) * 100));
        if (passPct > maxPassPercent) maxPassPercent = passPct;

        let overallPct;
        if (job.totalPasses === 2) {
          overallPct = passNum === 1 ? passPct * 0.5 : 50 + passPct * 0.5;
        } else {
          overallPct = passPct;
        }
        overallPct = Math.min(99.9, Math.round(overallPct * 10) / 10);

        let speed = job.progress.speed || 0;
        if (block.speed && block.speed !== 'N/A') {
          const parsed = parseFloat(String(block.speed).replace('x', ''));
          if (Number.isFinite(parsed) && parsed >= 0) {
            speed = Math.round(parsed * 10) / 10;
          }
        }

        let currentSizeBytes = job.progress.currentSizeBytes || 0;
        if (block.total_size && block.total_size !== 'N/A') {
          const sz = Number(block.total_size);
          if (Number.isFinite(sz) && sz >= 0) {
            currentSizeBytes = sz;
          }
        }

        const elapsedSeconds = Math.max(0, Math.round((Date.now() - record.startTimeMs) / 1000));
        let etaSeconds = null;
        if (speed > 0.05) {
          const remainingThisPass = Math.max(0, durationSec - outTimeSec) / speed;
          const remainingExtraPass = job.totalPasses === 2 && passNum === 1 ? durationSec / speed : 0;
          etaSeconds = Math.max(0, Math.round(remainingThisPass + remainingExtraPass));
        } else if (overallPct > 1 && elapsedSeconds > 0) {
          etaSeconds = Math.max(
            0,
            Math.round((elapsedSeconds * (100 - overallPct)) / overallPct)
          );
        }

        job.progress = {
          percent: overallPct,
          speed,
          speedText: `${speed.toFixed(1)}x`,
          etaSeconds,
          elapsedSeconds,
          currentSizeBytes,
          estimatedOutputBytes: record.plan.estimatedOutputBytes,
        };

        const now = Date.now();
        if (now - record.lastEmitMs >= 250 || block.progress === 'end') {
          record.lastEmitMs = now;
          record.emitter.emit('progress', job);
        }
      };

      proc.stdout.on('data', (chunk) => {
        stdoutBuf += chunk.toString('utf8');
        const lines = stdoutBuf.split(/\r?\n/);
        stdoutBuf = lines.pop() || '';

        for (const line of lines) {
          const idx = line.indexOf('=');
          if (idx === -1) continue;
          const key = line.slice(0, idx).trim();
          const val = line.slice(idx + 1).trim();
          currentBlock[key] = val;
          if (key === 'progress') {
            handleProgressBlock(currentBlock);
            currentBlock = {};
          }
        }
      });

      proc.stderr.on('data', (chunk) => {
        stderrBuf += chunk.toString('utf8');
        if (stderrBuf.length > 8192) {
          stderrBuf = stderrBuf.slice(-8192);
        }
      });

      proc.on('error', (err) => {
        record.process = null;
        reject({ err, maxPassPercent, stderr: stderrBuf });
      });

      proc.on('close', (code) => {
        record.process = null;
        if (record.cancelled) {
          return resolve({ cancelled: true, maxPassPercent });
        }
        if (code === 0) {
          return resolve({ cancelled: false, maxPassPercent });
        }
        const message = stderrBuf.trim() || `FFmpeg dừng với mã lỗi ${code}`;
        reject({ err: new Error(message), code, maxPassPercent, stderr: stderrBuf });
      });
    });
  }

  async executeJob(record) {
    const { job } = record;
    let encoder = job.encoderUsed;

    try {
      if (job.totalPasses === 2) {
        const res1 = await this.runSinglePass(record, encoder, 1);
        if (res1.cancelled || record.cancelled) return;
        const res2 = await this.runSinglePass(record, encoder, 2);
        if (res2.cancelled || record.cancelled) return;
      } else {
        const res = await this.runSinglePass(record, encoder, 1);
        if (res.cancelled || record.cancelled) return;
      }
    } catch (failure) {
      if (record.cancelled) return;

      // Auto-fallback from hardware encoder to libx264 on immediate failure (< 2% progress)
      if (encoder !== 'libx264' && (failure.maxPassPercent || 0) < 2) {
        const failedEnc = encoder;
        this.cleanupFile(job.outputPath);
        job.encoderUsed = 'libx264';
        job.warning = `Bộ mã hóa GPU (${failedEnc}) gặp lỗi với video này. Hệ thống đã tự động chuyển sang CPU (libx264).`;
        job.progress.percent = 0;
        record.startTimeMs = Date.now();
        record.emitter.emit('progress', job);

        const fallbackRes = await this.runSinglePass(record, 'libx264', 1);
        if (fallbackRes.cancelled || record.cancelled) return;
      } else {
        throw failure.err || new Error('Quá trình nén video thất bại.');
      }
    } finally {
      this.cleanupPassLogs(record.passLogPrefix);
    }

    if (record.cancelled) return;

    let stat;
    try {
      stat = await fs.promises.stat(job.outputPath);
    } catch (_) {
      throw new Error('Không tìm thấy tệp đầu ra sau khi nén.');
    }

    const outputSizeBytes = stat.size;
    const outputSizeMb = Math.round((outputSizeBytes / (1024 * 1024)) * 100) / 100;
    const compressionRatio =
      job.inputSizeBytes > 0
        ? Math.round((1 - outputSizeBytes / job.inputSizeBytes) * 1000) / 10
        : 0;

    const lanIp = getPrimaryLanIp();
    const localDownloadUrl = `/api/jobs/${job.id}/download`;
    const downloadUrl = `http://${lanIp}:${this.port}${localDownloadUrl}`;
    let qrDataUrl = null;
    try {
      qrDataUrl = await generateQrDataUrl(downloadUrl);
    } catch (_) {
      qrDataUrl = null;
    }

    const elapsedSeconds = Math.max(0, Math.round((Date.now() - record.startTimeMs) / 1000));

    job.status = 'completed';
    job.outputSizeBytes = outputSizeBytes;
    job.outputSizeMb = outputSizeMb;
    job.compressionRatio = compressionRatio;
    job.downloadUrl = downloadUrl;
    job.localDownloadUrl = localDownloadUrl;
    job.qrDataUrl = qrDataUrl;
    job.finishedAt = new Date().toISOString();
    job.progress = {
      ...job.progress,
      percent: 100,
      etaSeconds: 0,
      elapsedSeconds,
      currentSizeBytes: outputSizeBytes,
    };

    record.emitter.emit('done', job);
  }

  async cancelJob(jobId) {
    const record = this.records.get(jobId);
    if (!record) return null;

    const { job } = record;
    if (job.status === 'completed' || job.status === 'cancelled' || job.status === 'failed') {
      return job;
    }

    record.cancelled = true;
    const proc = record.process;

    if (proc && !proc.killed) {
      await new Promise((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          resolve();
        };

        proc.once('close', done);
        try {
          if (proc.stdin && proc.stdin.writable) {
            proc.stdin.write('q');
          }
        } catch (_) {}

        try {
          proc.kill('SIGTERM');
        } catch (_) {}

        setTimeout(() => {
          try {
            if (!proc.killed) proc.kill('SIGKILL');
          } catch (_) {}
          done();
        }, 1500);
      });
    }

    job.status = 'cancelled';
    job.finishedAt = new Date().toISOString();

    // Small delay so Windows releases file lock before unlink
    await new Promise((r) => setTimeout(r, 150));
    this.cleanupFile(job.outputPath);
    this.cleanupPassLogs(record.passLogPrefix);

    record.emitter.emit('done', job);
    return job;
  }

  cleanupFile(filePath) {
    if (!filePath) return;
    try {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    } catch (_) {}
  }

  cleanupPassLogs(prefix) {
    if (!prefix) return;
    const dir = path.dirname(prefix);
    const base = path.basename(prefix);
    try {
      if (!fs.existsSync(dir)) return;
      for (const entry of fs.readdirSync(dir)) {
        if (entry.startsWith(base)) {
          this.cleanupFile(path.join(dir, entry));
        }
      }
    } catch (_) {}
  }
}

module.exports = {
  CompressionManager,
};
