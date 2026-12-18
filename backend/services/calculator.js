'use strict';

const SAFETY_FACTOR = 0.94;
const MIN_TARGET_MB = 5;
const MAX_TARGET_MB = 4096;

const PRESETS = [
  {
    id: 'standard_500',
    label: '< 500 MB (Chuẩn)',
    description: 'Nén video lớn xuống dưới 500 MB, giữ chất lượng tốt',
    targetSizeMb: 485,
    badge: 'Phổ biến',
  },
  {
    id: 'zalo_100',
    label: 'Zalo Nhanh (≤ 100 MB)',
    description: 'Gửi nhanh trên Zalo, tối ưu dung lượng nhẹ',
    targetSizeMb: 95,
    badge: 'Zalo',
  },
  {
    id: 'zalo_500',
    label: 'Zalo File (≤ 500 MB)',
    description: 'Gửi dạng File trên Zalo, giữ độ nét cao',
    targetSizeMb: 480,
    badge: 'Zalo HD',
  },
  {
    id: 'telegram_500',
    label: 'Telegram (≤ 500 MB)',
    description: 'Phát mượt trên Telegram & điện thoại',
    targetSizeMb: 480,
    badge: 'Telegram',
  },
  {
    id: 'messenger_25',
    label: 'Messenger (≤ 25 MB)',
    description: 'Nén gọn để gửi trực tiếp qua Facebook Messenger',
    targetSizeMb: 23.5,
    badge: 'Messenger',
  },
  {
    id: 'custom',
    label: 'Tùy chỉnh (MB)',
    description: 'Tự nhập dung lượng đầu ra mong muốn',
    targetSizeMb: null,
    badge: 'Tùy chọn',
  },
];

function getPresetById(presetId) {
  return PRESETS.find((p) => p.id === presetId) || null;
}

function resolveTargetSizeMb(presetId, customTargetMb) {
  const preset = getPresetById(presetId || 'standard_500');
  if (!preset) {
    const err = new Error(`Preset không hợp lệ: ${presetId}`);
    err.code = 'INVALID_INPUT';
    err.status = 400;
    throw err;
  }

  let targetMb;
  if (preset.id === 'custom') {
    targetMb = Number(customTargetMb);
  } else if (customTargetMb !== undefined && customTargetMb !== null && customTargetMb !== '') {
    targetMb = Number(customTargetMb);
  } else {
    targetMb = preset.targetSizeMb;
  }

  if (!Number.isFinite(targetMb) || targetMb < MIN_TARGET_MB || targetMb > MAX_TARGET_MB) {
    const err = new Error(
      `Dung lượng mục tiêu phải nằm trong khoảng ${MIN_TARGET_MB} MB đến ${MAX_TARGET_MB} MB.`
    );
    err.code = 'INVALID_INPUT';
    err.status = 400;
    throw err;
  }

  return {
    presetId: preset.id,
    targetSizeMb: Math.round(targetMb * 10) / 10,
  };
}

function calculatePlan(fileInfo, options = {}) {
  const { presetId, targetSizeMb } = resolveTargetSizeMb(
    options.presetId,
    options.targetSizeMb
  );
  const autoScale = options.autoScale !== undefined ? Boolean(options.autoScale) : true;
  const maxHeightRaw = options.maxHeight;
  const maxHeightCap =
    maxHeightRaw !== undefined && maxHeightRaw !== null && maxHeightRaw !== ''
      ? Number(maxHeightRaw)
      : null;

  const durationSec = Math.max(0.5, Number(fileInfo.durationSec) || 1);
  const srcWidth = Number(fileInfo.width) || 1920;
  const srcHeight = Number(fileInfo.height) || 1080;
  const srcFps = Number(fileInfo.fps) || 30;
  const hasAudio = Boolean(fileInfo.hasAudio);

  const usableBytes = targetSizeMb * 1024 * 1024 * SAFETY_FACTOR;
  const totalKbps = (usableBytes * 8) / durationSec / 1000;

  let audioBitrateKbps = 0;
  if (hasAudio) {
    if (totalKbps >= 1500) {
      audioBitrateKbps = 128;
    } else if (totalKbps >= 600) {
      audioBitrateKbps = 96;
    } else {
      audioBitrateKbps = 64;
    }
  }

  let videoBitrateKbps = Math.max(150, Math.floor(totalKbps - audioBitrateKbps));

  let alreadySmaller = false;
  if (fileInfo.sizeMb <= targetSizeMb) {
    alreadySmaller = true;
    if (fileInfo.videoBitrateKbps > 0 && fileInfo.videoBitrateKbps < videoBitrateKbps) {
      videoBitrateKbps = Math.max(150, Math.floor(fileInfo.videoBitrateKbps));
    }
    if (hasAudio && fileInfo.audioBitrateKbps > 0 && fileInfo.audioBitrateKbps < audioBitrateKbps) {
      audioBitrateKbps = Math.max(48, Math.floor(fileInfo.audioBitrateKbps));
    }
  }

  let targetHeight = srcHeight;
  let targetFps = srcFps;

  if (autoScale) {
    let autoMaxH = srcHeight;
    let autoMaxFps = 60;
    if (videoBitrateKbps < 500) {
      autoMaxH = 480;
      autoMaxFps = 24;
    } else if (videoBitrateKbps < 1200) {
      autoMaxH = 720;
      autoMaxFps = 30;
    } else if (videoBitrateKbps < 3500) {
      autoMaxH = 1080;
      autoMaxFps = 30;
    } else {
      autoMaxH = srcHeight;
      autoMaxFps = 60;
    }
    targetHeight = Math.min(targetHeight, autoMaxH);
    targetFps = Math.min(targetFps, autoMaxFps);
  }

  if (Number.isFinite(maxHeightCap) && maxHeightCap >= 240) {
    targetHeight = Math.min(targetHeight, maxHeightCap);
  }

  // Ensure even dimensions for H.264 compatibility
  targetHeight = Math.max(2, Math.floor(targetHeight / 2) * 2);
  let targetWidth;
  if (targetHeight < srcHeight && srcHeight > 0) {
    targetWidth = Math.max(2, Math.round(((srcWidth * targetHeight) / srcHeight) / 2) * 2);
  } else {
    targetWidth = Math.max(2, Math.floor(srcWidth / 2) * 2);
  }

  targetFps = Math.round(targetFps * 100) / 100;
  const willDownscale = targetHeight < srcHeight;

  const estimatedBytes = Math.round(
    (((videoBitrateKbps + audioBitrateKbps) * 1000) / 8) * durationSec * 1.02
  );
  const estimatedSizeMb = Math.round((estimatedBytes / (1024 * 1024)) * 10) / 10;

  let note = null;
  if (alreadySmaller) {
    note = `Video gốc (${fileInfo.sizeMb} MB) đã nhỏ hơn mức mục tiêu (${targetSizeMb} MB). Hệ thống sẽ giữ nguyên chất lượng gần như gốc và tối ưu chuẩn MP4 cho điện thoại.`;
  } else if (videoBitrateKbps <= 200) {
    note = `Video khá dài so với mức ${targetSizeMb} MB. Độ phân giải sẽ giảm xuống ${targetHeight}p để đảm bảo dung lượng nhỏ hơn mục tiêu.`;
  } else if (willDownscale) {
    note = `Tự động giảm từ ${srcHeight}p xuống ${targetHeight}p để giữ hình ảnh sắc nét ở mức dung lượng mục tiêu.`;
  } else {
    note = `Giữ nguyên độ phân giải ${targetHeight}p với bitrate tối ưu ${videoBitrateKbps} kbps.`;
  }

  return {
    presetId,
    targetSizeMb,
    estimatedSizeMb,
    estimatedOutputBytes: estimatedBytes,
    videoBitrateKbps,
    audioBitrateKbps,
    targetWidth,
    targetHeight,
    targetFps,
    willDownscale,
    alreadySmaller,
    note,
  };
}

module.exports = {
  SAFETY_FACTOR,
  PRESETS,
  getPresetById,
  resolveTargetSizeMb,
  calculatePlan,
};
