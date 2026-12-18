'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

function cleanInputPath(rawPath) {
  if (typeof rawPath !== 'string') return '';
  let trimmed = rawPath.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function parseFrameRate(rateStr) {
  if (!rateStr || typeof rateStr !== 'string') return 30;
  const parts = rateStr.split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      const fps = num / den;
      if (fps > 0 && fps <= 240) {
        return Math.round(fps * 100) / 100;
      }
    }
  }
  const direct = Number(rateStr);
  if (Number.isFinite(direct) && direct > 0 && direct <= 240) {
    return Math.round(direct * 100) / 100;
  }
  return 30;
}

function getRotationDegrees(videoStream) {
  if (!videoStream) return 0;
  if (videoStream.tags && videoStream.tags.rotate) {
    const deg = Math.abs(Number(videoStream.tags.rotate)) % 360;
    if (Number.isFinite(deg)) return deg;
  }
  if (Array.isArray(videoStream.side_data_list)) {
    for (const sd of videoStream.side_data_list) {
      if (sd && typeof sd.rotation === 'number') {
        return Math.abs(sd.rotation) % 360;
      }
    }
  }
  return 0;
}

function runFfprobe(filePath) {
  return new Promise((resolve, reject) => {
    const args = [
      '-v',
      'error',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      filePath,
    ];

    const proc = spawn('ffprobe', args, { windowsHide: true });
    let stdout = '';
    let stderr = '';

    const timer = setTimeout(() => {
      try {
        proc.kill('SIGKILL');
      } catch (_) {}
      reject(new Error('FFprobe timed out'));
    }, 20000);

    proc.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        return reject(new Error(stderr.trim() || `ffprobe exited with code ${code}`));
      }
      try {
        resolve(JSON.parse(stdout));
      } catch (e) {
        reject(new Error('Không thể đọc dữ liệu metadata từ ffprobe.'));
      }
    });
  });
}

async function probeVideo(rawPath, sourceType = 'local') {
  const filePath = cleanInputPath(rawPath);
  if (!filePath) {
    const err = new Error('Đường dẫn tệp video không được để trống.');
    err.code = 'INVALID_INPUT';
    err.status = 400;
    throw err;
  }

  let stat;
  try {
    stat = await fs.promises.stat(filePath);
  } catch (_) {
    const err = new Error('Không tìm thấy tệp video tại đường dẫn đã chọn.');
    err.code = 'FILE_NOT_FOUND';
    err.status = 404;
    throw err;
  }

  if (!stat.isFile()) {
    const err = new Error('Đường dẫn đã chọn không phải là một tệp tin hợp lệ.');
    err.code = 'INVALID_INPUT';
    err.status = 400;
    throw err;
  }

  let data;
  try {
    data = await runFfprobe(filePath);
  } catch (e) {
    const err = new Error('Tệp không phải là định dạng video hợp lệ hoặc đã bị lỗi.');
    err.code = 'UNSUPPORTED_FILE';
    err.status = 400;
    throw err;
  }

  const streams = Array.isArray(data.streams) ? data.streams : [];
  const format = data.format || {};

  const videoStream = streams.find(
    (s) => s.codec_type === 'video' && (!s.disposition || !s.disposition.attached_pic)
  );
  if (!videoStream) {
    const err = new Error('Tệp đã chọn không chứa luồng video.');
    err.code = 'UNSUPPORTED_FILE';
    err.status = 400;
    throw err;
  }

  const audioStream = streams.find((s) => s.codec_type === 'audio') || null;

  const sizeBytes = stat.size;
  const sizeMb = Math.round((sizeBytes / (1024 * 1024)) * 10) / 10;

  let durationSec = Number(format.duration);
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    durationSec = Number(videoStream.duration);
  }
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    const err = new Error('Không thể xác định thời lượng video.');
    err.code = 'UNSUPPORTED_FILE';
    err.status = 400;
    throw err;
  }
  durationSec = Math.round(durationSec * 100) / 100;

  let width = Number(videoStream.width) || 0;
  let height = Number(videoStream.height) || 0;
  const rotation = getRotationDegrees(videoStream);
  if (rotation === 90 || rotation === 270) {
    const tmp = width;
    width = height;
    height = tmp;
  }

  const fps = parseFrameRate(
    videoStream.avg_frame_rate && videoStream.avg_frame_rate !== '0/0'
      ? videoStream.avg_frame_rate
      : videoStream.r_frame_rate
  );

  const hasAudio = Boolean(audioStream);
  const audioCodec = audioStream ? audioStream.codec_name || 'unknown' : null;
  let audioBitrateKbps = 0;
  if (audioStream) {
    const ab = Number(audioStream.bit_rate);
    audioBitrateKbps = Number.isFinite(ab) && ab > 0 ? Math.round(ab / 1000) : 128;
  }

  let videoBitrateKbps = 0;
  const vb = Number(videoStream.bit_rate);
  if (Number.isFinite(vb) && vb > 0) {
    videoBitrateKbps = Math.round(vb / 1000);
  } else {
    const fb = Number(format.bit_rate);
    const totalKbps =
      Number.isFinite(fb) && fb > 0
        ? fb / 1000
        : (sizeBytes * 8) / durationSec / 1000;
    videoBitrateKbps = Math.max(100, Math.round(totalKbps - audioBitrateKbps));
  }

  return {
    path: filePath,
    name: path.basename(filePath),
    sizeBytes,
    sizeMb,
    durationSec,
    width,
    height,
    fps,
    videoCodec: videoStream.codec_name || 'unknown',
    videoBitrateKbps,
    hasAudio,
    audioCodec,
    audioBitrateKbps,
    sourceType,
  };
}

module.exports = {
  cleanInputPath,
  probeVideo,
};
