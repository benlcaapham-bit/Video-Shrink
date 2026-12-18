'use strict';

(() => {
  const THEME_STORAGE_KEY = 'video-shrink-theme';

  const FALLBACK_PRESETS = [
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

  // Application state
  const state = {
    system: null,
    presets: [...FALLBACK_PRESETS],
    selectedPresetId: 'standard_500',
    currentFile: null,
    activeJob: null,
    resultJob: null,
    modalJob: null,
    jobs: [],
    eventSource: null,
    pollTimer: null,
    estimateTimer: null,
    estimateReqId: 0,
    activeUploadXhr: null,
    isPicking: false,
    isStarting: false,
  };

  // DOM references
  const el = {
    themeToggle: document.getElementById('themeToggle'),
    iconSun: document.getElementById('iconSun'),
    iconMoon: document.getElementById('iconMoon'),
    gpuBadge: document.getElementById('gpuBadge'),
    gpuBadgeText: document.getElementById('gpuBadgeText'),
    lanBadge: document.getElementById('lanBadge'),
    lanBadgeText: document.getElementById('lanBadgeText'),

    pickFileBtn: document.getElementById('pickFileBtn'),
    pickFileBtnLabel: document.getElementById('pickFileBtnLabel'),
    localPathInput: document.getElementById('localPathInput'),
    probePathBtn: document.getElementById('probePathBtn'),
    dropzone: document.getElementById('dropzone'),
    fileUploadInput: document.getElementById('fileUploadInput'),
    uploadProgressBox: document.getElementById('uploadProgressBox'),
    uploadFileName: document.getElementById('uploadFileName'),
    uploadPercentText: document.getElementById('uploadPercentText'),
    uploadProgressBar: document.getElementById('uploadProgressBar'),
    uploadBytesText: document.getElementById('uploadBytesText'),
    cancelUploadBtn: document.getElementById('cancelUploadBtn'),

    videoInfoCard: document.getElementById('videoInfoCard'),
    videoFileTitle: document.getElementById('section-info-title'),
    videoFilePath: document.getElementById('videoFilePath'),
    videoSourceBadge: document.getElementById('videoSourceBadge'),
    infoSize: document.getElementById('infoSize'),
    infoDuration: document.getElementById('infoDuration'),
    infoResolution: document.getElementById('infoResolution'),
    infoFps: document.getElementById('infoFps'),
    infoCodec: document.getElementById('infoCodec'),
    infoBitrate: document.getElementById('infoBitrate'),

    presetsGrid: document.getElementById('presetsGrid'),
    customSizeBox: document.getElementById('customSizeBox'),
    customSizeInput: document.getElementById('customSizeInput'),
    encoderSelect: document.getElementById('encoderSelect'),
    maxHeightSelect: document.getElementById('maxHeightSelect'),
    autoScaleCheckbox: document.getElementById('autoScaleCheckbox'),
    twoPassWrapper: document.getElementById('twoPassWrapper'),
    twoPassCheckbox: document.getElementById('twoPassCheckbox'),

    estimateBox: document.getElementById('estimateBox'),
    estimateLoading: document.getElementById('estimateLoading'),
    estSize: document.getElementById('estSize'),
    estResFps: document.getElementById('estResFps'),
    estBitrate: document.getElementById('estBitrate'),
    estimateNote: document.getElementById('estimateNote'),

    compressBtn: document.getElementById('compressBtn'),
    compressBtnLabel: document.getElementById('compressBtnLabel'),

    readyHintCard: document.getElementById('readyHintCard'),

    progressCard: document.getElementById('progressCard'),
    progressPulse: document.getElementById('progressPulse'),
    progressTitle: document.getElementById('section-progress-title'),
    progressEncoderBadge: document.getElementById('progressEncoderBadge'),
    progressFileName: document.getElementById('progressFileName'),
    progressPassBadge: document.getElementById('progressPassBadge'),
    progressPercent: document.getElementById('progressPercent'),
    progressStatusText: document.getElementById('progressStatusText'),
    progressBar: document.getElementById('progressBar'),
    metricSpeed: document.getElementById('metricSpeed'),
    metricEta: document.getElementById('metricEta'),
    metricElapsed: document.getElementById('metricElapsed'),
    metricEstSize: document.getElementById('metricEstSize'),
    progressWarning: document.getElementById('progressWarning'),
    progressError: document.getElementById('progressError'),
    cancelJobBtn: document.getElementById('cancelJobBtn'),

    resultCard: document.getElementById('resultCard'),
    resultSavingsBadge: document.getElementById('resultSavingsBadge'),
    resultWarning: document.getElementById('resultWarning'),
    resultOrigSize: document.getElementById('resultOrigSize'),
    resultFinalSize: document.getElementById('resultFinalSize'),
    resultFileName: document.getElementById('resultFileName'),
    resultFilePath: document.getElementById('resultFilePath'),
    resultDownloadBtn: document.getElementById('resultDownloadBtn'),
    resultOpenFolderBtn: document.getElementById('resultOpenFolderBtn'),
    resultQrImg: document.getElementById('resultQrImg'),
    resultLanUrl: document.getElementById('resultLanUrl'),
    copyLanUrlBtn: document.getElementById('copyLanUrlBtn'),

    historyList: document.getElementById('historyList'),
    refreshHistoryBtn: document.getElementById('refreshHistoryBtn'),

    qrModal: document.getElementById('qrModal'),
    closeQrModalBtn: document.getElementById('closeQrModalBtn'),
    qrModalFileName: document.getElementById('qrModalFileName'),
    qrModalImg: document.getElementById('qrModalImg'),
    qrModalUrl: document.getElementById('qrModalUrl'),
    qrModalCopyBtn: document.getElementById('qrModalCopyBtn'),
    qrModalDownloadBtn: document.getElementById('qrModalDownloadBtn'),
    qrModalOpenFolderBtn: document.getElementById('qrModalOpenFolderBtn'),

    toastContainer: document.getElementById('toastContainer'),
  };

  // =========================================================================
  // Theme Management
  // =========================================================================

  function initTheme() {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    const prefersLight = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
    const theme = saved === 'light' || saved === 'dark' ? saved : (prefersLight ? 'light' : 'dark');
    applyTheme(theme);
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem(THEME_STORAGE_KEY, theme);
    if (theme === 'dark') {
      el.iconSun.classList.remove('hidden');
      el.iconMoon.classList.add('hidden');
    } else {
      el.iconSun.classList.add('hidden');
      el.iconMoon.classList.remove('hidden');
    }
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme') || 'dark';
    applyTheme(current === 'dark' ? 'light' : 'dark');
  }

  // =========================================================================
  // Formatting & Helpers
  // =========================================================================

  function formatBytes(bytes) {
    if (bytes === null || bytes === undefined || Number.isNaN(Number(bytes))) return '—';
    const num = Number(bytes);
    if (num < 1024) return `${num} B`;
    const kb = num / 1024;
    if (kb < 1024) return `${kb.toFixed(1)} KB`;
    const mb = kb / 1024;
    if (mb < 1024) return `${mb.toFixed(mb >= 100 ? 1 : 2)} MB`;
    const gb = mb / 1024;
    return `${gb.toFixed(2)} GB`;
  }

  function formatMb(mb) {
    if (mb === null || mb === undefined || Number.isNaN(Number(mb))) return '—';
    const num = Number(mb);
    if (num >= 1024) return `${(num / 1024).toFixed(2)} GB`;
    return `${num.toFixed(num >= 100 ? 1 : 2)} MB`;
  }

  function formatDuration(seconds) {
    if (seconds === null || seconds === undefined || !Number.isFinite(Number(seconds)) || Number(seconds) < 0) {
      return '—';
    }
    const total = Math.round(Number(seconds));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const pad = (n) => String(n).padStart(2, '0');
    if (h > 0) return `${pad(h)}:${pad(m)}:${pad(s)}`;
    return `${pad(m)}:${pad(s)}`;
  }

  function formatBitrate(kbps) {
    if (!kbps || !Number.isFinite(Number(kbps))) return '—';
    const val = Number(kbps);
    if (val >= 1000) return `${(val / 1000).toFixed(2)} Mbps`;
    return `${Math.round(val)} kbps`;
  }

  function formatResolutionTag(width, height) {
    if (!width || !height) return '—';
    let tag = '';
    if (height >= 2160) tag = ' (4K)';
    else if (height >= 1440) tag = ' (2K)';
    else if (height >= 1080) tag = ' (FHD)';
    else if (height >= 720) tag = ' (HD)';
    return `${width}×${height}${tag}`;
  }

  function formatRelativeTime(iso) {
    if (!iso) return '';
    try {
      const date = new Date(iso);
      return date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  }

  function getEncoderDisplayName(encoderId) {
    if (!encoderId) return 'Auto';
    if (state.system && Array.isArray(state.system.encoders)) {
      const found = state.system.encoders.find((enc) => enc.id === encoderId);
      if (found) return found.label;
    }
    const map = {
      h264_nvenc: 'NVIDIA NVENC (GPU)',
      h264_qsv: 'Intel Quick Sync (GPU)',
      h264_amf: 'AMD AMF (GPU)',
      libx264: 'CPU (x264)',
    };
    return map[encoderId] || encoderId;
  }

  function isGpuEncoder(encoderId) {
    return encoderId === 'h264_nvenc' || encoderId === 'h264_qsv' || encoderId === 'h264_amf';
  }

  function showToast(message, type = 'info', duration = 4200) {
    const toast = document.createElement('div');
    toast.className = `toast toast--${type}`;
    toast.textContent = message;
    el.toastContainer.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(6px)';
      toast.style.transition = 'opacity 180ms ease, transform 180ms ease';
      setTimeout(() => toast.remove(), 200);
    }, duration);
  }

  async function copyToClipboard(text, btn) {
    if (!text) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      showToast('Đã sao chép đường dẫn tải về!', 'success', 2600);
      if (btn) {
        const orig = btn.textContent;
        btn.textContent = 'Đã chép ✓';
        setTimeout(() => {
          btn.textContent = orig;
        }, 1800);
      }
    } catch {
      showToast('Không thể sao chép tự động. Hãy chọn và copy thủ công.', 'warning');
    }
  }

  // =========================================================================
  // API Helper
  // =========================================================================

  async function apiFetch(url, options = {}) {
    const headers = Object.assign({}, options.headers || {});
    if (options.body && typeof options.body === 'string' && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json; charset=utf-8';
    }
    const res = await fetch(url, { ...options, headers });
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (!res.ok) {
      const msg = (data && data.error && data.error.message) || `Lỗi máy chủ (HTTP ${res.status})`;
      const err = new Error(msg);
      err.code = data && data.error && data.error.code;
      err.status = res.status;
      throw err;
    }
    return data;
  }

  // =========================================================================
  // System Info & Initialization
  // =========================================================================

  async function loadSystemInfo() {
    try {
      const sys = await apiFetch('/api/system');
      state.system = sys;
      if (Array.isArray(sys.presets) && sys.presets.length > 0) {
        state.presets = sys.presets;
      }

      // GPU / Encoder status badge
      const rec = sys.recommendedEncoder;
      const recObj = Array.isArray(sys.encoders) ? sys.encoders.find((e) => e.id === rec) : null;
      if (rec && isGpuEncoder(rec)) {
        el.gpuBadge.className = 'status-pill status-pill--gpu';
        el.gpuBadgeText.textContent = `GPU: ${recObj ? recObj.label : rec}`;
      } else {
        el.gpuBadge.className = 'status-pill status-pill--muted';
        el.gpuBadgeText.textContent = `CPU: ${recObj ? recObj.label : 'libx264'}`;
      }

      // LAN badge
      if (sys.lanIp && sys.port) {
        el.lanBadge.classList.remove('hidden');
        el.lanBadgeText.textContent = `${sys.lanIp}:${sys.port}`;
      }

      renderEncoderOptions(sys);
      renderPresets();
    } catch (err) {
      el.gpuBadge.className = 'status-pill status-pill--muted';
      el.gpuBadgeText.textContent = 'Không kết nối được backend';
      renderPresets();
      showToast(`Không thể kết nối máy chủ: ${err.message}`, 'error', 6000);
    }
  }

  function renderEncoderOptions(sys) {
    const select = el.encoderSelect;
    const prev = select.value || 'auto';
    select.innerHTML = '';

    const recLabel = sys.recommendedEncoder ? getEncoderDisplayName(sys.recommendedEncoder) : 'GPU / CPU';
    const autoOpt = document.createElement('option');
    autoOpt.value = 'auto';
    autoOpt.textContent = `Tự động — Khuyên dùng (${recLabel})`;
    select.appendChild(autoOpt);

    if (Array.isArray(sys.encoders)) {
      sys.encoders.forEach((enc) => {
        if (enc.available === false) return;
        const opt = document.createElement('option');
        opt.value = enc.id;
        opt.textContent = enc.label || enc.id;
        select.appendChild(opt);
      });
    }

    if ([...select.options].some((o) => o.value === prev)) {
      select.value = prev;
    } else {
      select.value = 'auto';
    }
    syncTwoPassVisibility();
  }

  function syncTwoPassVisibility() {
    const selected = el.encoderSelect.value;
    const resolved = selected === 'auto'
      ? (state.system && state.system.recommendedEncoder)
      : selected;
    const isCpu = resolved === 'libx264';
    if (isCpu) {
      el.twoPassWrapper.classList.remove('hidden');
    } else {
      el.twoPassWrapper.classList.add('hidden');
      el.twoPassCheckbox.checked = false;
    }
  }

  // =========================================================================
  // Presets & Settings
  // =========================================================================

  function renderPresets() {
    const grid = el.presetsGrid;
    grid.innerHTML = '';

    state.presets.forEach((preset) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `preset-card${preset.id === state.selectedPresetId ? ' preset-card--selected' : ''}`;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(preset.id === state.selectedPresetId));
      btn.dataset.presetId = preset.id;

      const top = document.createElement('div');
      top.className = 'preset-card-top';

      const badge = document.createElement('span');
      badge.className = 'preset-badge';
      badge.textContent = preset.badge || 'Preset';
      top.appendChild(badge);

      if (preset.targetSizeMb !== null && preset.targetSizeMb !== undefined) {
        const target = document.createElement('span');
        target.className = 'preset-target mono';
        target.textContent = `~${preset.targetSizeMb} MB`;
        top.appendChild(target);
      }

      const label = document.createElement('div');
      label.className = 'preset-label';
      label.textContent = preset.label;

      const desc = document.createElement('div');
      desc.className = 'preset-desc';
      desc.textContent = preset.description || '';

      btn.appendChild(top);
      btn.appendChild(label);
      btn.appendChild(desc);

      btn.addEventListener('click', () => selectPreset(preset.id));
      grid.appendChild(btn);
    });

    updateCustomSizeBox();
  }

  function selectPreset(presetId) {
    state.selectedPresetId = presetId;
    renderPresets();
    scheduleEstimate();
  }

  function updateCustomSizeBox() {
    if (state.selectedPresetId === 'custom') {
      el.customSizeBox.classList.remove('hidden');
    } else {
      el.customSizeBox.classList.add('hidden');
    }
  }

  function getCurrentTargetSizeMb() {
    if (state.selectedPresetId === 'custom') {
      const val = parseFloat(el.customSizeInput.value);
      if (!Number.isFinite(val)) return 300;
      return Math.min(4096, Math.max(5, val));
    }
    const preset = state.presets.find((p) => p.id === state.selectedPresetId);
    return preset && preset.targetSizeMb ? preset.targetSizeMb : 485;
  }

  function getResolutionSettings() {
    const val = el.maxHeightSelect.value;
    if (val === 'original') {
      return { autoScale: false, maxHeight: null };
    }
    if (val === 'auto') {
      return { autoScale: el.autoScaleCheckbox.checked, maxHeight: null };
    }
    return { autoScale: el.autoScaleCheckbox.checked, maxHeight: Number(val) };
  }

  // =========================================================================
  // File Selection (Native Zero-Copy Picker, Path Probe, Drag & Drop Upload)
  // =========================================================================

  async function handlePickFile() {
    if (state.isPicking) return;
    state.isPicking = true;
    el.pickFileBtn.disabled = true;
    el.pickFileBtnLabel.textContent = 'Đang mở hộp thoại chọn file Windows...';

    try {
      const data = await apiFetch('/api/pick-file', {
        method: 'POST',
        body: JSON.stringify({}),
      });

      if (data.cancelled || !data.file) {
        return;
      }

      setCurrentFile(data.file);
      showToast(`Đã chọn: ${data.file.name}`, 'success', 2800);
    } catch (err) {
      if (err.code !== 'DIALOG_CANCELLED') {
        showToast(err.message, 'error');
      }
    } finally {
      state.isPicking = false;
      el.pickFileBtn.disabled = false;
      el.pickFileBtnLabel.textContent = 'Chọn file từ máy — Không cần upload';
    }
  }

  async function handleProbePath() {
    const raw = el.localPathInput.value.trim().replace(/^"(.*)"$/, '$1');
    if (!raw) {
      showToast('Vui lòng nhập đường dẫn tệp video trên máy.', 'warning');
      el.localPathInput.focus();
      return;
    }

    el.probePathBtn.disabled = true;
    el.probePathBtn.textContent = 'Đang đọc...';
    try {
      const data = await apiFetch('/api/probe', {
        method: 'POST',
        body: JSON.stringify({ path: raw }),
      });
      if (data && data.file) {
        setCurrentFile(data.file);
        showToast(`Đã nhận diện video: ${data.file.name}`, 'success', 2600);
      }
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      el.probePathBtn.disabled = false;
      el.probePathBtn.textContent = 'Kiểm tra';
    }
  }

  function handleUploadFile(file) {
    if (!file) return;
    if (state.activeUploadXhr) {
      state.activeUploadXhr.abort();
      state.activeUploadXhr = null;
    }

    el.uploadProgressBox.classList.remove('hidden');
    el.uploadFileName.textContent = `Đang tải lên: ${file.name}`;
    el.uploadPercentText.textContent = '0%';
    el.uploadProgressBar.style.width = '0%';
    el.uploadBytesText.textContent = `0 MB / ${formatBytes(file.size)}`;

    const xhr = new XMLHttpRequest();
    state.activeUploadXhr = xhr;

    xhr.open('POST', '/api/upload', true);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));

    xhr.upload.onprogress = (ev) => {
      if (!ev.lengthComputable) return;
      const pct = Math.min(100, (ev.loaded / ev.total) * 100);
      el.uploadPercentText.textContent = `${pct.toFixed(1)}%`;
      el.uploadProgressBar.style.width = `${pct}%`;
      el.uploadBytesText.textContent = `${formatBytes(ev.loaded)} / ${formatBytes(ev.total)}`;
    };

    xhr.onload = () => {
      state.activeUploadXhr = null;
      el.uploadProgressBox.classList.add('hidden');
      let data = null;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        data = null;
      }

      if (xhr.status >= 200 && xhr.status < 300 && data && data.file) {
        setCurrentFile(data.file);
        showToast(`Tải lên hoàn tất: ${data.file.name}`, 'success');
      } else {
        const msg = (data && data.error && data.error.message) || `Tải lên thất bại (HTTP ${xhr.status})`;
        showToast(msg, 'error');
      }
    };

    xhr.onerror = () => {
      state.activeUploadXhr = null;
      el.uploadProgressBox.classList.add('hidden');
      showToast('Lỗi mạng khi tải video lên máy chủ.', 'error');
    };

    xhr.onabort = () => {
      state.activeUploadXhr = null;
      el.uploadProgressBox.classList.add('hidden');
      showToast('Đã hủy tải lên.', 'info', 2500);
    };

    xhr.send(file);
  }

  function setCurrentFile(file) {
    state.currentFile = file;
    el.localPathInput.value = file.path || '';

    el.videoInfoCard.classList.remove('hidden');
    el.videoFileTitle.textContent = file.name || 'video.mp4';
    el.videoFilePath.textContent = file.path || '';
    el.videoFilePath.title = file.path || '';

    if (file.sourceType === 'uploaded') {
      el.videoSourceBadge.textContent = 'Đã tải lên';
      el.videoSourceBadge.className = 'tag tag--accent';
    } else {
      el.videoSourceBadge.textContent = 'Tệp nội bộ • 0 MB copy';
      el.videoSourceBadge.className = 'tag tag--success';
    }

    el.infoSize.textContent = formatBytes(file.sizeBytes);
    el.infoDuration.textContent = formatDuration(file.durationSec);
    el.infoResolution.textContent = formatResolutionTag(file.width, file.height);
    el.infoFps.textContent = file.fps ? `${Number(file.fps).toFixed(file.fps % 1 === 0 ? 0 : 2)} fps` : '—';

    const vCodec = (file.videoCodec || '—').toUpperCase();
    const aCodec = file.hasAudio ? (file.audioCodec || 'AAC').toUpperCase() : 'Không âm thanh';
    el.infoCodec.textContent = `${vCodec} / ${aCodec}`;
    el.infoBitrate.textContent = formatBitrate(file.videoBitrateKbps);

    updateCompressButtonState();
    scheduleEstimate(true);
  }

  // =========================================================================
  // Live Estimate Preview
  // =========================================================================

  function scheduleEstimate(immediate = false) {
    if (!state.currentFile) {
      el.estimateBox.classList.add('hidden');
      return;
    }

    if (state.estimateTimer) {
      clearTimeout(state.estimateTimer);
    }

    el.estimateBox.classList.remove('hidden');
    el.estimateLoading.classList.remove('hidden');

    const run = () => fetchEstimate();
    if (immediate) {
      run();
    } else {
      state.estimateTimer = setTimeout(run, 220);
    }
  }

  async function fetchEstimate() {
    if (!state.currentFile) return;
    const reqId = ++state.estimateReqId;
    const targetSizeMb = getCurrentTargetSizeMb();
    const { autoScale, maxHeight } = getResolutionSettings();

    try {
      const est = await apiFetch('/api/estimate', {
        method: 'POST',
        body: JSON.stringify({
          path: state.currentFile.path,
          presetId: state.selectedPresetId,
          targetSizeMb,
          autoScale,
          maxHeight,
        }),
      });

      if (reqId !== state.estimateReqId) return;

      el.estimateLoading.classList.add('hidden');

      const origMb = state.currentFile.sizeMb || (state.currentFile.sizeBytes / (1024 * 1024));
      let pctSavedText = '';
      if (origMb > 0 && est.estimatedSizeMb < origMb) {
        const saved = ((1 - est.estimatedSizeMb / origMb) * 100).toFixed(0);
        pctSavedText = ` (-${saved}%)`;
      }
      el.estSize.textContent = `~${formatMb(est.estimatedSizeMb)}${pctSavedText}`;

      const resText = est.targetWidth && est.targetHeight
        ? `${est.targetWidth}×${est.targetHeight}`
        : `${est.targetHeight || '—'}p`;
      const fpsText = est.targetFps ? `${est.targetFps} fps` : '';
      el.estResFps.textContent = fpsText ? `${resText} • ${fpsText}` : resText;

      const audioText = est.audioBitrateKbps ? `${est.audioBitrateKbps}k` : '0k';
      el.estBitrate.textContent = `${est.videoBitrateKbps}k / ${audioText}`;

      if (est.note) {
        el.estimateNote.textContent = est.note;
        el.estimateNote.classList.remove('hidden');
      } else {
        el.estimateNote.classList.add('hidden');
      }
    } catch (err) {
      if (reqId !== state.estimateReqId) return;
      el.estimateLoading.classList.add('hidden');
      el.estimateNote.textContent = err.message;
      el.estimateNote.classList.remove('hidden');
    }
  }

  // =========================================================================
  // Compression Job Lifecycle & Real-Time SSE
  // =========================================================================

  function isJobActive(job) {
    return Boolean(job && (job.status === 'queued' || job.status === 'running'));
  }

  function updateCompressButtonState() {
    const running = isJobActive(state.activeJob) || state.isStarting;
    el.compressBtn.disabled = !state.currentFile || running;
    if (running) {
      el.compressBtnLabel.textContent = 'Đang nén video...';
    } else {
      el.compressBtnLabel.textContent = 'Bắt đầu nén video';
    }
  }

  async function handleStartCompression() {
    if (!state.currentFile || state.isStarting || isJobActive(state.activeJob)) return;

    const targetSizeMb = getCurrentTargetSizeMb();
    if (state.selectedPresetId === 'custom' && (targetSizeMb < 5 || targetSizeMb > 4096)) {
      showToast('Dung lượng tùy chỉnh phải nằm trong khoảng 5 MB – 4096 MB.', 'warning');
      return;
    }

    const { autoScale, maxHeight } = getResolutionSettings();
    const encoder = el.encoderSelect.value || 'auto';
    const twoPass = !el.twoPassWrapper.classList.contains('hidden') && el.twoPassCheckbox.checked;

    state.isStarting = true;
    updateCompressButtonState();

    try {
      const data = await apiFetch('/api/compress', {
        method: 'POST',
        body: JSON.stringify({
          path: state.currentFile.path,
          presetId: state.selectedPresetId,
          targetSizeMb,
          encoder,
          autoScale,
          maxHeight,
          twoPass,
        }),
      });

      if (data && data.job) {
        state.activeJob = data.job;
        renderProgressCard(data.job);
        subscribeToJob(data.job.id);
        loadJobsHistory();
      }
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      state.isStarting = false;
      updateCompressButtonState();
    }
  }

  function closeJobStreams() {
    if (state.eventSource) {
      state.eventSource.close();
      state.eventSource = null;
    }
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  }

  function subscribeToJob(jobId) {
    closeJobStreams();

    const es = new EventSource(`/api/jobs/${encodeURIComponent(jobId)}/events`);
    state.eventSource = es;

    const handleJobEvent = (event, isDone) => {
      let job = null;
      try {
        job = JSON.parse(event.data);
      } catch {
        return;
      }
      onJobUpdate(job, isDone);
    };

    es.addEventListener('progress', (e) => handleJobEvent(e, false));
    es.addEventListener('done', (e) => {
      handleJobEvent(e, true);
      closeJobStreams();
    });

    es.onerror = () => {
      // If SSE drops while still running, fall back to polling GET /api/jobs/:jobId
      if (state.eventSource) {
        state.eventSource.close();
        state.eventSource = null;
      }
      if (isJobActive(state.activeJob) && state.activeJob.id === jobId) {
        startFallbackPolling(jobId);
      }
    };
  }

  function startFallbackPolling(jobId) {
    if (state.pollTimer) clearInterval(state.pollTimer);
    state.pollTimer = setInterval(async () => {
      try {
        const data = await apiFetch(`/api/jobs/${encodeURIComponent(jobId)}`);
        if (!data || !data.job) return;
        const terminal = !isJobActive(data.job);
        onJobUpdate(data.job, terminal);
        if (terminal) {
          closeJobStreams();
        }
      } catch {
        // Ignore transient poll errors
      }
    }, 1000);
  }

  function onJobUpdate(job, isTerminalEvent) {
    state.activeJob = job;
    updateCompressButtonState();

    if (job.status === 'completed') {
      el.progressCard.classList.add('hidden');
      renderResultCard(job);
      showToast(`Nén xong "${job.outputName}" (${formatMb(job.outputSizeMb)})!`, 'success', 5000);
      loadJobsHistory();
      return;
    }

    renderProgressCard(job);

    if (isTerminalEvent || job.status === 'cancelled' || job.status === 'failed') {
      if (job.status === 'cancelled') {
        showToast('Đã hủy tác vụ nén video.', 'info');
      } else if (job.status === 'failed') {
        showToast(job.error || 'Nén video thất bại.', 'error', 6000);
      }
      loadJobsHistory();
    }
  }

  function renderProgressCard(job) {
    el.readyHintCard.classList.add('hidden');
    if (isJobActive(job)) {
      el.resultCard.classList.add('hidden');
    }
    el.progressCard.classList.remove('hidden');

    const progress = job.progress || {};
    const pct = Math.max(0, Math.min(100, Number(progress.percent || 0)));

    el.progressFileName.textContent = job.inputName || 'video.mp4';
    el.progressPercent.textContent = `${pct.toFixed(1)}%`;
    el.progressBar.style.width = `${pct}%`;

    // Encoder badge
    const enc = job.encoderUsed || job.encoderRequested || 'auto';
    el.progressEncoderBadge.textContent = getEncoderDisplayName(enc);
    el.progressEncoderBadge.className = isGpuEncoder(enc) ? 'tag tag--gpu mono' : 'tag tag--muted mono';

    // Multi-pass badge
    if (job.totalPasses && job.totalPasses > 1) {
      el.progressPassBadge.textContent = `Pass ${job.pass || 1}/${job.totalPasses}`;
      el.progressPassBadge.classList.remove('hidden');
    } else {
      el.progressPassBadge.classList.add('hidden');
    }

    // Metrics
    el.metricSpeed.textContent = progress.speedText || (progress.speed ? `${Number(progress.speed).toFixed(1)}x` : '0.0x');
    el.metricEta.textContent = progress.etaSeconds !== null && progress.etaSeconds !== undefined
      ? formatDuration(progress.etaSeconds)
      : 'Đang tính...';
    el.metricElapsed.textContent = formatDuration(progress.elapsedSeconds || 0);

    const estBytes = progress.estimatedOutputBytes || (job.targetSizeMb ? job.targetSizeMb * 1024 * 1024 : null);
    el.metricEstSize.textContent = estBytes ? `~${formatBytes(estBytes)}` : '—';

    // Warning / Error
    if (job.warning) {
      el.progressWarning.textContent = job.warning;
      el.progressWarning.classList.remove('hidden');
    } else {
      el.progressWarning.classList.add('hidden');
    }

    if (job.error) {
      el.progressError.textContent = job.error;
      el.progressError.classList.remove('hidden');
    } else {
      el.progressError.classList.add('hidden');
    }

    // State-specific styling
    if (job.status === 'running' || job.status === 'queued') {
      el.progressTitle.textContent = job.status === 'queued' ? 'Đang xếp hàng...' : 'Đang nén video...';
      el.progressStatusText.textContent = job.status === 'queued' ? 'Chuẩn bị khởi chạy...' : 'Đang mã hóa video...';
      el.progressPulse.classList.remove('pulse-dot--stopped');
      el.progressBar.classList.add('progress-fill--animated');
      el.cancelJobBtn.classList.remove('hidden');
      el.cancelJobBtn.disabled = false;
    } else if (job.status === 'cancelled') {
      el.progressTitle.textContent = 'Đã hủy nén';
      el.progressStatusText.textContent = 'Tệp nén dở đã được dọn dẹp.';
      el.progressPulse.classList.add('pulse-dot--stopped');
      el.progressBar.classList.remove('progress-fill--animated');
      el.cancelJobBtn.classList.add('hidden');
    } else if (job.status === 'failed') {
      el.progressTitle.textContent = 'Nén video thất bại';
      el.progressStatusText.textContent = 'Đã xảy ra lỗi trong quá trình nén.';
      el.progressPulse.classList.add('pulse-dot--stopped');
      el.progressBar.classList.remove('progress-fill--animated');
      el.cancelJobBtn.classList.add('hidden');
    }
  }

  async function handleCancelJob() {
    if (!state.activeJob || !isJobActive(state.activeJob)) return;
    el.cancelJobBtn.disabled = true;
    try {
      const data = await apiFetch(`/api/jobs/${encodeURIComponent(state.activeJob.id)}/cancel`, {
        method: 'POST',
      });
      if (data && data.job) {
        closeJobStreams();
        onJobUpdate(data.job, true);
      }
    } catch (err) {
      el.cancelJobBtn.disabled = false;
      showToast(err.message, 'error');
    }
  }

  // =========================================================================
  // Result & Phone Transfer Card
  // =========================================================================

  function renderResultCard(job) {
    state.resultJob = job;
    el.readyHintCard.classList.add('hidden');
    el.resultCard.classList.remove('hidden');

    const ratio = job.compressionRatio !== null && job.compressionRatio !== undefined
      ? Number(job.compressionRatio)
      : (job.inputSizeBytes && job.outputSizeBytes
        ? ((1 - job.outputSizeBytes / job.inputSizeBytes) * 100)
        : 0);

    el.resultSavingsBadge.textContent = ratio >= 0
      ? `Giảm ${ratio.toFixed(1)}%`
      : `+${Math.abs(ratio).toFixed(1)}%`;

    if (job.warning) {
      el.resultWarning.textContent = job.warning;
      el.resultWarning.classList.remove('hidden');
    } else {
      el.resultWarning.classList.add('hidden');
    }

    el.resultOrigSize.textContent = formatBytes(job.inputSizeBytes);
    el.resultFinalSize.textContent = job.outputSizeBytes
      ? formatBytes(job.outputSizeBytes)
      : formatMb(job.outputSizeMb);

    el.resultFileName.textContent = job.outputName || job.inputName || 'output.mp4';
    el.resultFilePath.textContent = job.outputPath || '';
    el.resultFilePath.title = job.outputPath || '';

    const downloadHref = job.localDownloadUrl || `/api/jobs/${encodeURIComponent(job.id)}/download`;
    el.resultDownloadBtn.href = downloadHref;
    el.resultDownloadBtn.setAttribute('download', job.outputName || 'compressed.mp4');

    const lanUrl = job.downloadUrl || (window.location.origin + downloadHref);
    el.resultLanUrl.value = lanUrl;

    if (job.qrDataUrl) {
      el.resultQrImg.src = job.qrDataUrl;
      el.resultQrImg.parentElement.classList.remove('hidden');
    } else {
      el.resultQrImg.removeAttribute('src');
      el.resultQrImg.parentElement.classList.add('hidden');
    }
  }

  async function openJobFolder(jobId) {
    if (!jobId) return;
    try {
      await apiFetch(`/api/jobs/${encodeURIComponent(jobId)}/open-folder`, {
        method: 'POST',
      });
      showToast('Đã mở thư mục chứa video trong Windows Explorer.', 'success', 2600);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  // =========================================================================
  // Recent Jobs / History
  // =========================================================================

  async function loadJobsHistory() {
    try {
      const data = await apiFetch('/api/jobs');
      const jobs = Array.isArray(data && data.jobs) ? data.jobs : [];
      state.jobs = jobs;
      renderHistory(jobs);

      // Resume tracking if there's an active job when page first loads
      if (!state.activeJob) {
        const running = jobs.find((j) => isJobActive(j));
        if (running) {
          state.activeJob = running;
          renderProgressCard(running);
          subscribeToJob(running.id);
          updateCompressButtonState();
        }
      }

      // If no result card shown yet and there is a recent completed job, show latest result
      if (!state.resultJob && !isJobActive(state.activeJob)) {
        const latestCompleted = jobs.find((j) => j.status === 'completed');
        if (latestCompleted) {
          renderResultCard(latestCompleted);
        }
      }
    } catch {
      // Silent fail on background history refresh
    }
  }

  function getStatusBadgeInfo(status) {
    switch (status) {
      case 'completed':
        return { text: 'Hoàn thành', cls: 'tag--success' };
      case 'running':
      case 'queued':
        return { text: 'Đang nén', cls: 'tag--accent' };
      case 'cancelled':
        return { text: 'Đã hủy', cls: 'tag--muted' };
      case 'failed':
        return { text: 'Lỗi', cls: 'tag--danger' };
      default:
        return { text: status || '—', cls: 'tag--muted' };
    }
  }

  function renderHistory(jobs) {
    const list = el.historyList;
    list.innerHTML = '';

    if (!jobs || jobs.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'history-empty';
      empty.textContent = 'Chưa có video nào được nén trong phiên này.';
      list.appendChild(empty);
      return;
    }

    jobs.forEach((job) => {
      const item = document.createElement('div');
      item.className = 'history-item';

      const top = document.createElement('div');
      top.className = 'history-top';

      const name = document.createElement('div');
      name.className = 'history-name truncate';
      name.textContent = job.outputName || job.inputName || job.id;
      name.title = job.outputPath || job.inputPath || '';

      const statusInfo = getStatusBadgeInfo(job.status);
      const badge = document.createElement('span');
      badge.className = `tag ${statusInfo.cls}`;
      badge.textContent = statusInfo.text;

      top.appendChild(name);
      top.appendChild(badge);
      item.appendChild(top);

      const meta = document.createElement('div');
      meta.className = 'history-meta mono';

      const sizePart = document.createElement('span');
      if (job.status === 'completed' && job.outputSizeBytes) {
        const ratio = job.compressionRatio !== null && job.compressionRatio !== undefined
          ? ` (-${Number(job.compressionRatio).toFixed(1)}%)`
          : '';
        sizePart.textContent = `${formatBytes(job.inputSizeBytes)} → ${formatBytes(job.outputSizeBytes)}${ratio}`;
      } else {
        sizePart.textContent = `${formatBytes(job.inputSizeBytes)} → mục tiêu ${job.targetSizeMb || '—'} MB`;
      }
      meta.appendChild(sizePart);

      if (job.encoderUsed) {
        const encPart = document.createElement('span');
        encPart.textContent = `• ${job.encoderUsed}`;
        meta.appendChild(encPart);
      }

      const timeStr = formatRelativeTime(job.finishedAt || job.createdAt);
      if (timeStr) {
        const timePart = document.createElement('span');
        timePart.textContent = `• ${timeStr}`;
        meta.appendChild(timePart);
      }

      item.appendChild(meta);

      if (job.status === 'completed') {
        const actions = document.createElement('div');
        actions.className = 'history-actions';

        const dlHref = job.localDownloadUrl || `/api/jobs/${encodeURIComponent(job.id)}/download`;
        const dlBtn = document.createElement('a');
        dlBtn.className = 'btn btn--secondary btn--sm';
        dlBtn.href = dlHref;
        dlBtn.setAttribute('download', job.outputName || 'compressed.mp4');
        dlBtn.textContent = 'Tải về';

        const qrBtn = document.createElement('button');
        qrBtn.type = 'button';
        qrBtn.className = 'btn btn--secondary btn--sm';
        qrBtn.textContent = 'Mã QR';
        qrBtn.addEventListener('click', () => openQrModal(job));

        const folderBtn = document.createElement('button');
        folderBtn.type = 'button';
        folderBtn.className = 'btn btn--secondary btn--sm';
        folderBtn.textContent = 'Mở thư mục';
        folderBtn.addEventListener('click', () => openJobFolder(job.id));

        actions.appendChild(dlBtn);
        actions.appendChild(qrBtn);
        actions.appendChild(folderBtn);
        item.appendChild(actions);
      }

      list.appendChild(item);
    });
  }

  // =========================================================================
  // QR Modal
  // =========================================================================

  function openQrModal(job) {
    state.modalJob = job;
    const dlHref = job.localDownloadUrl || `/api/jobs/${encodeURIComponent(job.id)}/download`;
    const lanUrl = job.downloadUrl || (window.location.origin + dlHref);

    el.qrModalFileName.textContent = job.outputName || job.inputName || 'video.mp4';
    el.qrModalUrl.value = lanUrl;
    el.qrModalDownloadBtn.href = dlHref;
    el.qrModalDownloadBtn.setAttribute('download', job.outputName || 'compressed.mp4');

    if (job.qrDataUrl) {
      el.qrModalImg.src = job.qrDataUrl;
    } else {
      el.qrModalImg.removeAttribute('src');
    }

    el.qrModal.classList.remove('hidden');
  }

  function closeQrModal() {
    el.qrModal.classList.add('hidden');
    state.modalJob = null;
  }

  // =========================================================================
  // Event Bindings
  // =========================================================================

  function bindEvents() {
    el.themeToggle.addEventListener('click', toggleTheme);
    el.pickFileBtn.addEventListener('click', handlePickFile);
    el.probePathBtn.addEventListener('click', handleProbePath);

    el.localPathInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleProbePath();
      }
    });

    // Dropzone click & drag-and-drop
    el.dropzone.addEventListener('click', () => el.fileUploadInput.click());
    el.dropzone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        el.fileUploadInput.click();
      }
    });

    el.fileUploadInput.addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) handleUploadFile(file);
      e.target.value = '';
    });

    ['dragenter', 'dragover'].forEach((evt) => {
      el.dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        e.stopPropagation();
        el.dropzone.classList.add('dropzone--active');
      });
    });

    ['dragleave', 'drop'].forEach((evt) => {
      el.dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        e.stopPropagation();
        el.dropzone.classList.remove('dropzone--active');
      });
    });

    el.dropzone.addEventListener('drop', (e) => {
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) handleUploadFile(file);
    });

    el.cancelUploadBtn.addEventListener('click', () => {
      if (state.activeUploadXhr) {
        state.activeUploadXhr.abort();
      }
    });

    // Custom MB input & quick chips
    el.customSizeInput.addEventListener('input', () => scheduleEstimate());
    document.querySelectorAll('.quick-chips .chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const mb = chip.dataset.mb;
        if (mb) {
          el.customSizeInput.value = mb;
          scheduleEstimate(true);
        }
      });
    });

    // Encoder, resolution, toggles
    el.encoderSelect.addEventListener('change', () => {
      syncTwoPassVisibility();
    });

    el.maxHeightSelect.addEventListener('change', () => {
      if (el.maxHeightSelect.value === 'original') {
        el.autoScaleCheckbox.checked = false;
      }
      scheduleEstimate(true);
    });

    el.autoScaleCheckbox.addEventListener('change', () => {
      if (el.autoScaleCheckbox.checked && el.maxHeightSelect.value === 'original') {
        el.maxHeightSelect.value = 'auto';
      }
      scheduleEstimate(true);
    });

    // Compression & Cancel
    el.compressBtn.addEventListener('click', handleStartCompression);
    el.cancelJobBtn.addEventListener('click', handleCancelJob);

    // Result actions
    el.resultOpenFolderBtn.addEventListener('click', () => {
      if (state.resultJob) openJobFolder(state.resultJob.id);
    });
    el.copyLanUrlBtn.addEventListener('click', () => {
      copyToClipboard(el.resultLanUrl.value, el.copyLanUrlBtn);
    });

    // History refresh
    el.refreshHistoryBtn.addEventListener('click', () => loadJobsHistory());

    // QR Modal
    el.closeQrModalBtn.addEventListener('click', closeQrModal);
    el.qrModal.addEventListener('click', (e) => {
      if (e.target === el.qrModal) closeQrModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !el.qrModal.classList.contains('hidden')) {
        closeQrModal();
      }
    });
    el.qrModalCopyBtn.addEventListener('click', () => {
      copyToClipboard(el.qrModalUrl.value, el.qrModalCopyBtn);
    });
    el.qrModalOpenFolderBtn.addEventListener('click', () => {
      if (state.modalJob) openJobFolder(state.modalJob.id);
    });
  }

  // =========================================================================
  // Boot
  // =========================================================================

  function boot() {
    initTheme();
    bindEvents();
    renderPresets();
    loadSystemInfo();
    loadJobsHistory();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
