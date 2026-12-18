'use strict';

const { spawn } = require('child_process');

const ENCODER_CANDIDATES = [
  {
    id: 'h264_nvenc',
    label: 'NVIDIA NVENC (GPU)',
    type: 'gpu',
  },
  {
    id: 'h264_qsv',
    label: 'Intel Quick Sync (GPU)',
    type: 'gpu',
  },
  {
    id: 'h264_amf',
    label: 'AMD AMF (GPU)',
    type: 'gpu',
  },
  {
    id: 'libx264',
    label: 'CPU (x264 - Tương thích tối đa)',
    type: 'cpu',
  },
];

let cachedCapabilities = null;

function getFfmpegVersion() {
  return new Promise((resolve) => {
    const proc = spawn('ffmpeg', ['-version'], { windowsHide: true });
    let out = '';
    const timer = setTimeout(() => {
      try {
        proc.kill('SIGKILL');
      } catch (_) {}
      resolve('unknown');
    }, 5000);

    proc.stdout.on('data', (chunk) => {
      out += chunk.toString('utf8');
    });
    proc.on('error', () => {
      clearTimeout(timer);
      resolve('not-found');
    });
    proc.on('close', () => {
      clearTimeout(timer);
      const firstLine = out.split(/\r?\n/)[0] || '';
      const match = firstLine.match(/ffmpeg version\s+([^\s]+)/i);
      resolve(match ? match[1] : firstLine.trim() || 'unknown');
    });
  });
}

function testEncoder(encoderId) {
  return new Promise((resolve) => {
    const args = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc=duration=1:size=320x240:rate=25',
      '-c:v',
      encoderId,
      '-pix_fmt',
      'yuv420p',
      '-f',
      'null',
      '-',
    ];

    const proc = spawn('ffmpeg', args, { windowsHide: true });
    let settled = false;

    const finish = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(ok);
    };

    const timer = setTimeout(() => {
      try {
        proc.kill('SIGKILL');
      } catch (_) {}
      finish(false);
    }, 6000);

    proc.on('error', () => finish(false));
    proc.on('close', (code) => finish(code === 0));
  });
}

async function detectCapabilities(forceRefresh = false) {
  if (cachedCapabilities && !forceRefresh) {
    return cachedCapabilities;
  }

  const [ffmpegVersion, availability] = await Promise.all([
    getFfmpegVersion(),
    Promise.all(ENCODER_CANDIDATES.map((enc) => testEncoder(enc.id))),
  ]);

  const encoders = ENCODER_CANDIDATES.map((enc, idx) => ({
    ...enc,
    available: Boolean(availability[idx]),
  })).filter((enc) => enc.available || enc.id === 'libx264');

  const recommended =
    encoders.find((e) => e.available && e.type === 'gpu') ||
    encoders.find((e) => e.available) ||
    encoders[encoders.length - 1];

  cachedCapabilities = {
    ffmpegVersion,
    encoders,
    recommendedEncoder: recommended ? recommended.id : 'libx264',
  };

  return cachedCapabilities;
}

function getCachedCapabilities() {
  return cachedCapabilities;
}

function resolveEncoder(requested) {
  const caps = cachedCapabilities;
  const availableIds = new Set(
    (caps ? caps.encoders : []).filter((e) => e.available).map((e) => e.id)
  );

  if (!requested || requested === 'auto') {
    return caps ? caps.recommendedEncoder : 'libx264';
  }

  if (availableIds.has(requested)) {
    return requested;
  }

  return caps ? caps.recommendedEncoder : 'libx264';
}

module.exports = {
  ENCODER_CANDIDATES,
  detectCapabilities,
  getCachedCapabilities,
  resolveEncoder,
};
