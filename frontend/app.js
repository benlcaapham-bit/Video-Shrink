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
    modalSocialFile: null,
    jobs: [],
    eventSource: null,
    pollTimer: null,
    estimateTimer: null,
    estimateReqId: 0,
    activeUploadXhr: null,
    isPicking: false,
    isStarting: false,
    activeTab: 'compress',
    receiveInfo: null,
    receiveFiles: [],
    receiveFilter: 'all',
    receiveEventSource: null,
    receivePollTimer: null,
    receiveReconnectTimer: null,
    socialStatus: null,
    socialAuth: {
      mode: 'none',
      browser: 'firefox',
      hasCookieFile: false,
      cookieFileUpdatedAt: null,
      cookieFileSize: 0,
    },
    socialAuthSelectedMode: 'none',
    isSocialAuthSaving: false,
    socialQuality: 'best',
    socialJobs: [],
    socialFiles: [],
    socialFilter: 'all',
    socialEventSource: null,
    socialPollTimer: null,
    socialReconnectTimer: null,
    isSocialSubmitting: false,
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

    tabCompressBtn: document.getElementById('tabCompressBtn'),
    tabReceiveBtn: document.getElementById('tabReceiveBtn'),
    tabSocialBtn: document.getElementById('tabSocialBtn'),
    receiveCountBadge: document.getElementById('receiveCountBadge'),
    socialCountBadge: document.getElementById('socialCountBadge'),
    compressView: document.getElementById('compressView'),
    receiveView: document.getElementById('receiveView'),
    socialView: document.getElementById('socialView'),

    receiveLiveBadge: document.getElementById('receiveLiveBadge'),
    receiveQrImg: document.getElementById('receiveQrImg'),
    receiveQrPlaceholder: document.getElementById('receiveQrPlaceholder'),
    receiveUrlInput: document.getElementById('receiveUrlInput'),
    copyReceiveUrlBtn: document.getElementById('copyReceiveUrlBtn'),
    receiveSaveDir: document.getElementById('receiveSaveDir'),
    openReceiveRootBtn: document.getElementById('openReceiveRootBtn'),
    receiveSummaryText: document.getElementById('receiveSummaryText'),
    refreshReceiveBtn: document.getElementById('refreshReceiveBtn'),
    receiveFilterBar: document.getElementById('receiveFilterBar'),
    filterCountAll: document.getElementById('filterCountAll'),
    filterCountVideo: document.getElementById('filterCountVideo'),
    filterCountImage: document.getElementById('filterCountImage'),
    receiveFilesList: document.getElementById('receiveFilesList'),

    socialLiveBadge: document.getElementById('socialLiveBadge'),
    socialYtdlpVersion: document.getElementById('socialYtdlpVersion'),
    socialYtdlpAlert: document.getElementById('socialYtdlpAlert'),
    socialDetectedBadge: document.getElementById('socialDetectedBadge'),
    socialUrlInput: document.getElementById('socialUrlInput'),
    socialPasteBtn: document.getElementById('socialPasteBtn'),
    socialQualityGroup: document.getElementById('socialQualityGroup'),
    socialDownloadBtn: document.getElementById('socialDownloadBtn'),
    socialDownloadBtnLabel: document.getElementById('socialDownloadBtnLabel'),
    socialSaveDir: document.getElementById('socialSaveDir'),
    openSocialRootBtn: document.getElementById('openSocialRootBtn'),
    socialAuthDetails: document.getElementById('socialAuthDetails'),
    socialAuthBadge: document.getElementById('socialAuthBadge'),
    socialAuthModeGroup: document.getElementById('socialAuthModeGroup'),
    socialAuthFilePanel: document.getElementById('socialAuthFilePanel'),
    socialCookieFileInput: document.getElementById('socialCookieFileInput'),
    socialCookiePickBtn: document.getElementById('socialCookiePickBtn'),
    socialCookieDeleteBtn: document.getElementById('socialCookieDeleteBtn'),
    socialCookieFileStatus: document.getElementById('socialCookieFileStatus'),
    socialAuthBrowserPanel: document.getElementById('socialAuthBrowserPanel'),
    socialAuthBrowserSelect: document.getElementById('socialAuthBrowserSelect'),
    socialAuthSaveBrowserBtn: document.getElementById('socialAuthSaveBrowserBtn'),
    socialJobsCountBadge: document.getElementById('socialJobsCountBadge'),
    socialJobsList: document.getElementById('socialJobsList'),
    socialSummaryText: document.getElementById('socialSummaryText'),
    refreshSocialBtn: document.getElementById('refreshSocialBtn'),
    socialFilterBar: document.getElementById('socialFilterBar'),
    socialFilterCountAll: document.getElementById('socialFilterCountAll'),
    socialFilterCountFacebook: document.getElementById('socialFilterCountFacebook'),
    socialFilterCountTiktok: document.getElementById('socialFilterCountTiktok'),
    socialFilterCountThreads: document.getElementById('socialFilterCountThreads'),
    socialFilterYoutubeCount: document.getElementById('socialFilterYoutubeCount'),
    socialFilesList: document.getElementById('socialFilesList'),

    toastContainer: document.getElementById('toastContainer'),
  };

  // =========================================================================
  // Theme Management
  // =========================================================================

  function safeGetStorage(key) {
    try {
      return window.localStorage ? window.localStorage.getItem(key) : null;
    } catch {
      return null;
    }
  }

  function safeSetStorage(key, value) {
    try {
      if (window.localStorage) {
        window.localStorage.setItem(key, value);
      }
    } catch {
      // Ignore storage errors in private mode or restricted contexts
    }
  }

  function initTheme() {
    const saved = safeGetStorage(THEME_STORAGE_KEY);
    const prefersLight = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
    const theme = saved === 'light' || saved === 'dark' ? saved : (prefersLight ? 'light' : 'dark');
    applyTheme(theme);
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    safeSetStorage(THEME_STORAGE_KEY, theme);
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
    let copied = false;

    if (window.isSecureContext && navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch {
        copied = false;
      }
    }

    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '-9999px';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        copied = document.execCommand('copy');
        ta.remove();
      } catch {
        copied = false;
      }
    }

    if (copied) {
      showToast('Đã sao chép đường dẫn tải về!', 'success', 2600);
      if (btn) {
        const orig = btn.textContent;
        btn.textContent = 'Đã chép ✓';
        setTimeout(() => {
          btn.textContent = orig;
        }, 1800);
      }
    } else {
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
    let encodedName = 'video.mp4';
    try {
      encodedName = encodeURIComponent(file.name || 'video.mp4');
    } catch {
      encodedName = encodeURIComponent(String(file.name || 'video.mp4').replace(/[\uD800-\uDFFF]/g, '_'));
    }
    xhr.setRequestHeader('X-File-Name', encodedName);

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
    state.modalSocialFile = null;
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

  async function openSocialQrModal(file) {
    if (!file || !file.id) return;
    state.modalJob = null;
    state.modalSocialFile = file;

    const dlHref = file.downloadUrl || `/api/social/files/${encodeURIComponent(file.id)}/download`;
    el.qrModalFileName.textContent = file.title || file.name || 'video.mp4';
    el.qrModalDownloadBtn.href = dlHref;
    el.qrModalDownloadBtn.setAttribute('download', file.name || 'video.mp4');

    let lanUrl = file.lanDownloadUrl || '';
    let qrDataUrl = file.qrDataUrl || '';

    if (lanUrl) {
      el.qrModalUrl.value = lanUrl;
    } else {
      el.qrModalUrl.value = 'Đang tạo liên kết LAN...';
    }

    if (qrDataUrl) {
      el.qrModalImg.src = qrDataUrl;
    } else {
      el.qrModalImg.removeAttribute('src');
    }

    el.qrModal.classList.remove('hidden');

    if (!qrDataUrl || !lanUrl) {
      try {
        const data = await apiFetch(`/api/social/files/${encodeURIComponent(file.id)}/qr`);
        if (!state.modalSocialFile || state.modalSocialFile.id !== file.id) return;
        lanUrl = (data && data.lanDownloadUrl) || (window.location.origin + dlHref);
        qrDataUrl = (data && data.qrDataUrl) || '';
        file.lanDownloadUrl = lanUrl;
        file.qrDataUrl = qrDataUrl;
        el.qrModalUrl.value = lanUrl;
        if (qrDataUrl) {
          el.qrModalImg.src = qrDataUrl;
        }
      } catch (err) {
        if (!state.modalSocialFile || state.modalSocialFile.id !== file.id) return;
        el.qrModalUrl.value = window.location.origin + dlHref;
        showToast(err.message || 'Không thể tạo mã QR.', 'error');
      }
    }
  }

  function closeQrModal() {
    el.qrModal.classList.add('hidden');
    state.modalJob = null;
    state.modalSocialFile = null;
  }

  // =========================================================================
  // Tab Switching & Phone → PC Receive Feature
  // =========================================================================

  function switchTab(tabName) {
    const target = tabName === 'receive' || tabName === 'social' ? tabName : 'compress';
    state.activeTab = target;

    const isCompress = target === 'compress';
    const isReceive = target === 'receive';
    const isSocial = target === 'social';

    el.tabCompressBtn.classList.toggle('nav-tab--active', isCompress);
    el.tabCompressBtn.setAttribute('aria-selected', String(isCompress));
    el.compressView.classList.toggle('hidden', !isCompress);

    el.tabReceiveBtn.classList.toggle('nav-tab--active', isReceive);
    el.tabReceiveBtn.setAttribute('aria-selected', String(isReceive));
    el.receiveView.classList.toggle('hidden', !isReceive);

    el.tabSocialBtn.classList.toggle('nav-tab--active', isSocial);
    el.tabSocialBtn.setAttribute('aria-selected', String(isSocial));
    el.socialView.classList.toggle('hidden', !isSocial);

    if (isReceive && !state.receiveInfo) {
      loadReceiveInfo();
    }
    if (isSocial && !state.socialStatus) {
      loadSocialStatus();
    }
    if (isSocial) {
      loadSocialAuth();
    }
  }

  async function loadReceiveInfo() {
    try {
      const info = await apiFetch('/api/receive/info');
      state.receiveInfo = info;

      if (info.qrDataUrl) {
        el.receiveQrImg.src = info.qrDataUrl;
        el.receiveQrImg.classList.remove('hidden');
        el.receiveQrPlaceholder.classList.add('hidden');
      } else {
        el.receiveQrImg.classList.add('hidden');
        el.receiveQrPlaceholder.textContent = 'Không tạo được mã QR';
        el.receiveQrPlaceholder.classList.remove('hidden');
      }

      if (info.receiveUrl) {
        el.receiveUrlInput.value = info.receiveUrl;
      }

      if (info.saveDir) {
        el.receiveSaveDir.textContent = info.saveDir;
        el.receiveSaveDir.title = info.saveDir;
      }
    } catch {
      el.receiveQrPlaceholder.textContent = 'Không kết nối được máy chủ';
    }
  }

  async function loadReceiveFiles() {
    try {
      const data = await apiFetch('/api/receive/files');
      if (data && data.saveDir) {
        el.receiveSaveDir.textContent = data.saveDir;
        el.receiveSaveDir.title = data.saveDir;
      }
      const files = Array.isArray(data && data.files) ? data.files : [];
      state.receiveFiles = files;
      renderReceiveFiles();
    } catch {
      // Ignore silent refresh error
    }
  }

  function closeReceiveStreams() {
    if (state.receiveEventSource) {
      state.receiveEventSource.close();
      state.receiveEventSource = null;
    }
    if (state.receivePollTimer) {
      clearInterval(state.receivePollTimer);
      state.receivePollTimer = null;
    }
    if (state.receiveReconnectTimer) {
      clearTimeout(state.receiveReconnectTimer);
      state.receiveReconnectTimer = null;
    }
  }

  function startReceiveEvents() {
    closeReceiveStreams();

    if (typeof EventSource === 'undefined') {
      startReceiveFallbackPolling();
      return;
    }

    const es = new EventSource('/api/receive/events');
    state.receiveEventSource = es;

    es.onopen = () => {
      el.receiveLiveBadge.textContent = 'Trực tuyến';
      el.receiveLiveBadge.className = 'tag tag--success';
      if (state.receivePollTimer) {
        clearInterval(state.receivePollTimer);
        state.receivePollTimer = null;
      }
    };

    es.addEventListener('init', (ev) => {
      try {
        const data = JSON.parse(ev.data);
        const files = Array.isArray(data) ? data : (Array.isArray(data && data.files) ? data.files : null);
        if (files) {
          state.receiveFiles = files;
          renderReceiveFiles();
        }
        if (data && data.saveDir) {
          el.receiveSaveDir.textContent = data.saveDir;
          el.receiveSaveDir.title = data.saveDir;
        }
      } catch {
        // ignore malformed init payload
      }
    });

    es.addEventListener('file_added', (ev) => {
      try {
        const data = JSON.parse(ev.data);
        const file = data && data.file ? data.file : data;
        if (!file || !file.id) return;
        const idx = state.receiveFiles.findIndex((f) => f.id === file.id);
        if (idx >= 0) {
          state.receiveFiles[idx] = file;
        } else {
          state.receiveFiles.unshift(file);
        }
        renderReceiveFiles();
        const label = file.originalName || file.name || 'Tệp mới';
        showToast(`Đã nhận từ điện thoại: ${label}`, 'success', 3800);
      } catch {
        // ignore
      }
    });

    es.addEventListener('file_deleted', (ev) => {
      try {
        const data = JSON.parse(ev.data);
        const id = (data && (data.id || data.fileId || (data.file && data.file.id))) || null;
        if (!id) return;
        state.receiveFiles = state.receiveFiles.filter((f) => f.id !== id);
        renderReceiveFiles();
      } catch {
        // ignore
      }
    });

    es.onerror = () => {
      if (state.receiveEventSource) {
        state.receiveEventSource.close();
        state.receiveEventSource = null;
      }
      el.receiveLiveBadge.textContent = 'Đồng bộ tự động';
      el.receiveLiveBadge.className = 'tag tag--warning';
      startReceiveFallbackPolling();

      if (!state.receiveReconnectTimer) {
        state.receiveReconnectTimer = setTimeout(() => {
          state.receiveReconnectTimer = null;
          startReceiveEvents();
        }, 12000);
      }
    };
  }

  function startReceiveFallbackPolling() {
    if (state.receivePollTimer) return;
    state.receivePollTimer = setInterval(() => {
      loadReceiveFiles();
    }, 4000);
  }

  function setReceiveFilter(filter) {
    state.receiveFilter = filter;
    el.receiveFilterBar.querySelectorAll('.filter-tab').forEach((btn) => {
      const active = btn.dataset.filter === filter;
      btn.classList.toggle('filter-tab--active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    renderReceiveFiles();
  }

  function renderReceiveFiles() {
    const all = state.receiveFiles || [];
    const videos = all.filter((f) => f.kind === 'video');
    const images = all.filter((f) => f.kind === 'image');

    el.receiveCountBadge.textContent = String(all.length);
    el.filterCountAll.textContent = String(all.length);
    el.filterCountVideo.textContent = String(videos.length);
    el.filterCountImage.textContent = String(images.length);

    if (all.length === 0) {
      el.receiveSummaryText.textContent = 'Chưa có tệp nào được gửi lên';
    } else {
      const totalBytes = all.reduce((sum, f) => sum + (Number(f.sizeBytes) || 0), 0);
      el.receiveSummaryText.textContent = `${all.length} tệp • Tổng ${formatBytes(totalBytes)}`;
    }

    let filtered = all;
    if (state.receiveFilter === 'video') filtered = videos;
    else if (state.receiveFilter === 'image') filtered = images;

    el.receiveFilesList.innerHTML = '';

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'receive-empty';
      if (all.length === 0) {
        empty.innerHTML = `
          <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="17 8 12 3 7 8" />
            <line x1="12" y1="3" x2="12" y2="15" />
          </svg>
          <strong>Chưa có ảnh hoặc video nào từ điện thoại</strong>
          <span>Quét mã QR bên cạnh bằng điện thoại và chọn tệp để gửi lên — tệp sẽ tự động hiện tại đây ngay lập tức.</span>
        `;
      } else {
        const label = state.receiveFilter === 'video' ? 'video' : 'ảnh';
        empty.innerHTML = `
          <strong>Không có ${label} nào trong danh sách</strong>
          <span>Chuyển sang mục "Tất cả" để xem các tệp khác đã nhận.</span>
        `;
      }
      el.receiveFilesList.appendChild(empty);
      return;
    }

    filtered.forEach((file) => {
      const card = document.createElement('article');
      card.className = 'recv-item';

      // Media preview area
      const media = document.createElement('div');
      const kind = file.kind || 'other';
      media.className = `recv-media${kind === 'video' ? ' recv-media--video' : (kind === 'other' ? ' recv-media--other' : '')}`;

      if (kind === 'image' && file.previewUrl) {
        const img = document.createElement('img');
        img.src = file.previewUrl;
        img.loading = 'lazy';
        img.alt = file.originalName || file.name || 'Ảnh đã nhận';
        media.appendChild(img);
      } else if (kind === 'video') {
        const iconWrap = document.createElement('div');
        iconWrap.className = 'recv-media-icon';
        iconWrap.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="23 7 16 12 23 17 23 7"></polygon><rect x="1" y="5" width="15" height="14" rx="2" ry="2"></rect></svg>';
        media.appendChild(iconWrap);
      } else {
        const iconWrap = document.createElement('div');
        iconWrap.className = 'recv-media-icon';
        iconWrap.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"></path><polyline points="13 2 13 9 20 9"></polyline></svg>';
        media.appendChild(iconWrap);
      }

      const kindBadge = document.createElement('span');
      kindBadge.className = 'recv-kind-badge';
      kindBadge.textContent = kind === 'video' ? 'Video' : (kind === 'image' ? 'Ảnh' : 'Tệp');
      media.appendChild(kindBadge);

      card.appendChild(media);

      // Card body
      const body = document.createElement('div');
      body.className = 'recv-body';

      const displayName = file.originalName || file.name || 'Tệp không tên';
      const nameEl = document.createElement('div');
      nameEl.className = 'recv-name truncate';
      nameEl.textContent = displayName;
      nameEl.title = file.path || displayName;
      body.appendChild(nameEl);

      const meta = document.createElement('div');
      meta.className = 'recv-meta mono';
      const timeStr = formatRelativeTime(file.receivedAt);
      meta.textContent = timeStr ? `${formatBytes(file.sizeBytes)} • ${timeStr}` : formatBytes(file.sizeBytes);
      body.appendChild(meta);

      const actions = document.createElement('div');
      actions.className = 'recv-actions';

      if (kind === 'video') {
        const compressNowBtn = document.createElement('button');
        compressNowBtn.type = 'button';
        compressNowBtn.className = 'btn btn--primary btn--sm btn--compress-now';
        compressNowBtn.textContent = 'Nén ngay';
        compressNowBtn.addEventListener('click', () => handleCompressReceivedVideo(file));
        actions.appendChild(compressNowBtn);
      }

      const openFolderBtn = document.createElement('button');
      openFolderBtn.type = 'button';
      openFolderBtn.className = 'btn btn--secondary btn--sm';
      openFolderBtn.textContent = 'Mở thư mục';
      openFolderBtn.addEventListener('click', () => handleOpenReceiveFileFolder(file.id));

      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'btn btn--danger btn--sm';
      deleteBtn.textContent = 'Xóa';
      deleteBtn.addEventListener('click', () => handleDeleteReceiveFile(file));

      actions.appendChild(openFolderBtn);
      actions.appendChild(deleteBtn);
      body.appendChild(actions);

      card.appendChild(body);
      el.receiveFilesList.appendChild(card);
    });
  }

  async function handleCompressReceivedVideo(file) {
    if (!file || !file.path) {
      showToast('Không tìm thấy đường dẫn video để nén.', 'error');
      return;
    }
    switchTab('compress');
    el.localPathInput.value = file.path;
    window.scrollTo({ top: 0, behavior: 'smooth' });
    await handleProbePath();
  }

  async function handleOpenReceiveRootFolder() {
    try {
      await apiFetch('/api/receive/open-folder', { method: 'POST' });
      showToast('Đã mở thư mục lưu tệp nhận từ điện thoại.', 'success', 2600);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleOpenReceiveFileFolder(fileId) {
    if (!fileId) return;
    try {
      await apiFetch(`/api/receive/files/${encodeURIComponent(fileId)}/open-folder`, {
        method: 'POST',
      });
      showToast('Đã mở thư mục chứa tệp trong Windows Explorer.', 'success', 2600);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleDeleteReceiveFile(file) {
    if (!file || !file.id) return;
    try {
      await apiFetch(`/api/receive/files/${encodeURIComponent(file.id)}`, {
        method: 'DELETE',
      });
      state.receiveFiles = state.receiveFiles.filter((f) => f.id !== file.id);
      renderReceiveFiles();
      showToast(`Đã xóa: ${file.originalName || file.name}`, 'info', 2600);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  // =========================================================================
  // Social Video Downloader (Facebook, TikTok, Threads, YouTube)
  // =========================================================================

  function detectSocialPlatform(rawUrl) {
    const text = String(rawUrl || '').trim();
    if (!text) return null;
    try {
      const normalized = /^https?:\/\//i.test(text) ? text : `https://${text}`;
      const u = new URL(normalized);
      const host = u.hostname.toLowerCase().replace(/^www\./, '');
      if (
        host === 'facebook.com' ||
        host.endsWith('.facebook.com') ||
        host === 'fb.watch' ||
        host === 'fb.com' ||
        host.endsWith('.fb.com')
      ) {
        return 'facebook';
      }
      if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) {
        return 'tiktok';
      }
      if (
        host === 'threads.net' ||
        host.endsWith('.threads.net') ||
        host === 'threads.com' ||
        host.endsWith('.threads.com')
      ) {
        return 'threads';
      }
      if (
        host === 'youtube.com' ||
        host.endsWith('.youtube.com') ||
        host === 'youtu.be'
      ) {
        return 'youtube';
      }
      return 'unknown';
    } catch {
      return 'unknown';
    }
  }

  function getPlatformMeta(platform) {
    switch (platform) {
      case 'facebook':
        return { label: 'Facebook', cls: 'platform-pill--facebook' };
      case 'tiktok':
        return { label: 'TikTok', cls: 'platform-pill--tiktok' };
      case 'threads':
        return { label: 'Threads', cls: 'platform-pill--threads' };
      case 'youtube':
        return { label: 'YouTube', cls: 'platform-pill--youtube' };
      default:
        return { label: 'Khác', cls: 'platform-pill--unknown' };
    }
  }

  function getSocialJobStatusInfo(status) {
    switch (status) {
      case 'queued':
        return { text: 'Đang xếp hàng', cls: 'tag--muted', active: true };
      case 'fetching':
        return { text: 'Đang lấy thông tin', cls: 'tag--accent', active: true };
      case 'downloading':
        return { text: 'Đang tải', cls: 'tag--accent', active: true };
      case 'merging':
        return { text: 'Đang ghép MP4', cls: 'tag--gpu', active: true };
      case 'completed':
        return { text: 'Hoàn tất', cls: 'tag--success', active: false };
      case 'failed':
        return { text: 'Lỗi', cls: 'tag--danger', active: false };
      case 'cancelled':
        return { text: 'Đã hủy', cls: 'tag--muted', active: false };
      default:
        return { text: status || '—', cls: 'tag--muted', active: false };
    }
  }

  function isSocialJobActive(job) {
    if (!job) return false;
    return (
      job.status === 'queued' ||
      job.status === 'fetching' ||
      job.status === 'downloading' ||
      job.status === 'merging'
    );
  }

  function updateDetectedPlatformBadge() {
    const raw = el.socialUrlInput.value.trim();
    const detected = detectSocialPlatform(raw);
    if (!detected) {
      el.socialDetectedBadge.classList.add('hidden');
      el.socialDetectedBadge.textContent = '';
      el.socialDetectedBadge.className = 'platform-pill hidden';
      return null;
    }

    if (detected === 'unknown') {
      el.socialDetectedBadge.className = 'platform-pill platform-pill--unknown';
      el.socialDetectedBadge.textContent = 'Link chưa hỗ trợ';
      return 'unknown';
    }

    const meta = getPlatformMeta(detected);
    el.socialDetectedBadge.className = `platform-pill ${meta.cls}`;
    el.socialDetectedBadge.textContent = `Đã nhận diện: ${meta.label}`;
    return detected;
  }

  function setSocialQuality(quality) {
    const allowed = ['best', '1080', '720', '480'];
    const next = allowed.includes(quality) ? quality : 'best';
    state.socialQuality = next;
    el.socialQualityGroup.querySelectorAll('.quality-pill').forEach((btn) => {
      const active = btn.dataset.quality === next;
      btn.classList.toggle('quality-pill--active', active);
      btn.setAttribute('aria-checked', String(active));
    });
  }

  function updateSocialDownloadBtnState() {
    const ytdlpUnavailable = state.socialStatus && state.socialStatus.ytdlpAvailable === false;
    el.socialDownloadBtn.disabled = state.isSocialSubmitting || Boolean(ytdlpUnavailable);
    if (state.isSocialSubmitting) {
      el.socialDownloadBtnLabel.textContent = 'Đang gửi yêu cầu tải...';
    } else if (ytdlpUnavailable) {
      el.socialDownloadBtnLabel.textContent = 'Cần cài đặt yt-dlp để tải';
    } else {
      el.socialDownloadBtnLabel.textContent = 'Tải video ngay';
    }
  }

  async function loadSocialStatus() {
    try {
      const status = await apiFetch('/api/social/status');
      state.socialStatus = status;

      if (status && status.saveDir) {
        el.socialSaveDir.textContent = status.saveDir;
        el.socialSaveDir.title = status.saveDir;
      }

      if (status && status.ytdlpAvailable === false) {
        el.socialYtdlpAlert.classList.remove('hidden');
        el.socialYtdlpVersion.classList.add('hidden');
      } else {
        el.socialYtdlpAlert.classList.add('hidden');
        if (status && status.ytdlpVersion) {
          el.socialYtdlpVersion.textContent = `yt-dlp ${status.ytdlpVersion}`;
          el.socialYtdlpVersion.classList.remove('hidden');
        }
      }

      updateSocialDownloadBtnState();
    } catch {
      // Silent fail on background status check
    }
  }

  function getBrowserDisplayName(browser) {
    switch (browser) {
      case 'firefox':
        return 'Firefox';
      case 'edge':
        return 'Edge';
      case 'chrome':
        return 'Chrome';
      case 'brave':
        return 'Brave';
      default:
        return browser || 'Trình duyệt';
    }
  }

  function normalizeSocialAuth(data) {
    const mode = data && (data.mode === 'file' || data.mode === 'browser' || data.mode === 'none')
      ? data.mode
      : 'none';
    const browser = data && typeof data.browser === 'string' && data.browser
      ? data.browser
      : 'firefox';
    return {
      mode,
      browser,
      hasCookieFile: Boolean(data && data.hasCookieFile),
      cookieFileUpdatedAt: (data && data.cookieFileUpdatedAt) || null,
      cookieFileSize: Number(data && data.cookieFileSize) || 0,
    };
  }

  function renderSocialAuth() {
    const auth = state.socialAuth;
    const viewMode = state.socialAuthSelectedMode || auth.mode || 'none';

    // Update summary badge based on active saved backend mode
    if (auth.mode === 'file') {
      if (auth.hasCookieFile) {
        el.socialAuthBadge.textContent = 'cookies.txt';
        el.socialAuthBadge.className = 'tag tag--success';
      } else {
        el.socialAuthBadge.textContent = 'Chưa có cookies.txt';
        el.socialAuthBadge.className = 'tag tag--warning';
      }
    } else if (auth.mode === 'browser') {
      el.socialAuthBadge.textContent = `Cookies: ${getBrowserDisplayName(auth.browser)}`;
      el.socialAuthBadge.className = 'tag tag--accent';
    } else {
      el.socialAuthBadge.textContent = 'Công khai';
      el.socialAuthBadge.className = 'tag tag--muted';
    }

    // Mode buttons
    el.socialAuthModeGroup.querySelectorAll('.social-auth-mode-btn').forEach((btn) => {
      const active = btn.dataset.authMode === viewMode;
      btn.classList.toggle('social-auth-mode-btn--active', active);
      btn.setAttribute('aria-checked', String(active));
      btn.disabled = state.isSocialAuthSaving;
    });

    // Sub-panels visibility
    el.socialAuthFilePanel.classList.toggle('hidden', viewMode !== 'file');
    el.socialAuthBrowserPanel.classList.toggle('hidden', viewMode !== 'browser');

    // File status & delete button
    if (auth.hasCookieFile) {
      const timeStr = formatRelativeTime(auth.cookieFileUpdatedAt);
      const sizeStr = formatBytes(auth.cookieFileSize);
      el.socialCookieFileStatus.textContent = `Đã nạp cookies.txt (${sizeStr}${timeStr ? ` • ${timeStr}` : ''})`;
      el.socialCookieFileStatus.className = 'social-auth-file-status social-auth-file-status--ok mono';
      el.socialCookieDeleteBtn.classList.remove('hidden');
    } else {
      el.socialCookieFileStatus.textContent = 'Chưa có file cookies.txt nào được nạp.';
      el.socialCookieFileStatus.className = 'social-auth-file-status muted';
      el.socialCookieDeleteBtn.classList.add('hidden');
    }

    el.socialCookiePickBtn.disabled = state.isSocialAuthSaving;
    el.socialCookieDeleteBtn.disabled = state.isSocialAuthSaving;

    // Browser dropdown
    if (auth.browser && [...el.socialAuthBrowserSelect.options].some((o) => o.value === auth.browser)) {
      el.socialAuthBrowserSelect.value = auth.browser;
    }
    el.socialAuthBrowserSelect.disabled = state.isSocialAuthSaving;
    el.socialAuthSaveBrowserBtn.disabled = state.isSocialAuthSaving;
  }

  async function loadSocialAuth() {
    try {
      const data = await apiFetch('/api/social/auth');
      state.socialAuth = normalizeSocialAuth(data);
      state.socialAuthSelectedMode = state.socialAuth.mode;
      renderSocialAuth();
    } catch {
      // Keep default state if endpoint unavailable
      renderSocialAuth();
    }
  }

  async function saveSocialAuth(payload, successMsg) {
    if (state.isSocialAuthSaving) return;
    state.isSocialAuthSaving = true;
    renderSocialAuth();
    try {
      const data = await apiFetch('/api/social/auth', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      state.socialAuth = normalizeSocialAuth(data);
      state.socialAuthSelectedMode = state.socialAuth.mode;
      if (successMsg) {
        showToast(successMsg, 'success', 3000);
      }
    } catch (err) {
      showToast(err.message || 'Không thể lưu cài đặt xác thực.', 'error', 4500);
    } finally {
      state.isSocialAuthSaving = false;
      renderSocialAuth();
    }
  }

  function handleSelectSocialAuthMode(mode) {
    if (state.isSocialAuthSaving) return;
    if (mode === 'none') {
      state.socialAuthSelectedMode = 'none';
      saveSocialAuth({ mode: 'none' }, 'Đã chuyển sang chế độ Công khai (không dùng cookies).');
      return;
    }
    if (mode === 'file') {
      state.socialAuthSelectedMode = 'file';
      if (state.socialAuth.hasCookieFile) {
        saveSocialAuth({ mode: 'file' }, 'Đã bật xác thực bằng file cookies.txt.');
      } else {
        renderSocialAuth();
      }
      return;
    }
    if (mode === 'browser') {
      state.socialAuthSelectedMode = 'browser';
      renderSocialAuth();
    }
  }

  async function handleSocialCookieFileChange(file) {
    if (!file || state.isSocialAuthSaving) return;
    state.isSocialAuthSaving = true;
    renderSocialAuth();
    try {
      const text = await file.text();
      if (!text || !text.trim()) {
        showToast('File cookies.txt đang trống.', 'warning');
        return;
      }
      let data = await apiFetch('/api/social/auth/cookies-file', {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        body: text,
      });
      if (data && data.hasCookieFile && data.mode !== 'file') {
        data = await apiFetch('/api/social/auth', {
          method: 'POST',
          body: JSON.stringify({ mode: 'file' }),
        });
      }
      state.socialAuth = normalizeSocialAuth(data);
      state.socialAuthSelectedMode = state.socialAuth.mode || 'file';
      showToast('Đã nạp file cookies.txt thành công!', 'success', 3200);
    } catch (err) {
      showToast(err.message || 'Không thể nạp file cookies.txt.', 'error', 5000);
    } finally {
      state.isSocialAuthSaving = false;
      renderSocialAuth();
    }
  }

  async function handleDeleteSocialCookieFile() {
    if (state.isSocialAuthSaving) return;
    state.isSocialAuthSaving = true;
    renderSocialAuth();
    try {
      const data = await apiFetch('/api/social/auth/cookies-file', {
        method: 'DELETE',
      });
      state.socialAuth = normalizeSocialAuth(data);
      state.socialAuthSelectedMode = state.socialAuth.mode;
      showToast('Đã xóa file cookies.txt.', 'info', 2800);
    } catch (err) {
      showToast(err.message || 'Không thể xóa file cookies.txt.', 'error', 4500);
    } finally {
      state.isSocialAuthSaving = false;
      renderSocialAuth();
    }
  }

  function handleSaveSocialAuthBrowser() {
    const browser = el.socialAuthBrowserSelect.value || 'firefox';
    saveSocialAuth(
      { mode: 'browser', browser },
      `Đã lưu chế độ lấy cookies từ ${getBrowserDisplayName(browser)}.`
    );
  }

  function maybeAutoOpenSocialAuth(errorText) {
    if (!errorText || !el.socialAuthDetails) return;
    if (/cookies?/i.test(String(errorText))) {
      el.socialAuthDetails.open = true;
    }
  }

  async function loadSocialJobs() {
    try {
      const data = await apiFetch('/api/social/jobs');
      const jobs = Array.isArray(data && data.jobs) ? data.jobs : [];
      state.socialJobs = jobs;
      renderSocialJobs();
    } catch {
      // Ignore silent refresh error
    }
  }

  async function loadSocialFiles() {
    try {
      const data = await apiFetch('/api/social/files');
      if (data && data.saveDir) {
        el.socialSaveDir.textContent = data.saveDir;
        el.socialSaveDir.title = data.saveDir;
      }
      const files = Array.isArray(data && data.files) ? data.files : [];
      state.socialFiles = files;
      renderSocialFiles();
    } catch {
      // Ignore silent refresh error
    }
  }

  function closeSocialStreams() {
    if (state.socialEventSource) {
      state.socialEventSource.close();
      state.socialEventSource = null;
    }
    if (state.socialPollTimer) {
      clearInterval(state.socialPollTimer);
      state.socialPollTimer = null;
    }
    if (state.socialReconnectTimer) {
      clearTimeout(state.socialReconnectTimer);
      state.socialReconnectTimer = null;
    }
  }

  function startSocialEvents() {
    closeSocialStreams();

    if (typeof EventSource === 'undefined') {
      startSocialFallbackPolling();
      return;
    }

    const es = new EventSource('/api/social/events');
    state.socialEventSource = es;

    es.onopen = () => {
      el.socialLiveBadge.textContent = 'Trực tuyến';
      el.socialLiveBadge.className = 'tag tag--success';
      if (state.socialPollTimer) {
        clearInterval(state.socialPollTimer);
        state.socialPollTimer = null;
      }
    };

    es.addEventListener('init', (ev) => {
      try {
        const data = JSON.parse(ev.data);
        if (data && data.saveDir) {
          el.socialSaveDir.textContent = data.saveDir;
          el.socialSaveDir.title = data.saveDir;
        }
        if (data && Array.isArray(data.jobs)) {
          state.socialJobs = data.jobs;
          renderSocialJobs();
        }
        if (data && Array.isArray(data.files)) {
          state.socialFiles = data.files;
          renderSocialFiles();
        }
      } catch {
        // ignore malformed init payload
      }
    });

    es.addEventListener('job_update', (ev) => {
      try {
        const data = JSON.parse(ev.data);
        const job = data && data.job ? data.job : data;
        if (!job || !job.id) return;

        const prev = state.socialJobs.find((j) => j.id === job.id);
        const prevStatus = prev ? prev.status : null;

        const idx = state.socialJobs.findIndex((j) => j.id === job.id);
        if (idx >= 0) {
          state.socialJobs[idx] = job;
        } else {
          state.socialJobs.unshift(job);
        }
        renderSocialJobs();

        if (prevStatus !== job.status) {
          if (job.status === 'completed') {
            const label = job.title || (job.file && job.file.name) || 'video';
            showToast(`Tải xong: ${label}`, 'success', 4200);
          } else if (job.status === 'failed') {
            showToast(job.error || 'Tải video thất bại.', 'error', 5500);
            maybeAutoOpenSocialAuth(job.error);
          }
        }
      } catch {
        // ignore
      }
    });

    es.addEventListener('file_added', (ev) => {
      try {
        const data = JSON.parse(ev.data);
        const file = data && data.file ? data.file : data;
        if (!file || !file.id) return;
        const idx = state.socialFiles.findIndex((f) => f.id === file.id);
        if (idx >= 0) {
          state.socialFiles[idx] = file;
        } else {
          state.socialFiles.unshift(file);
        }
        renderSocialFiles();
      } catch {
        // ignore
      }
    });

    es.addEventListener('file_deleted', (ev) => {
      try {
        const data = JSON.parse(ev.data);
        const id = (data && (data.id || data.fileId || (data.file && data.file.id))) || null;
        if (!id) return;
        state.socialFiles = state.socialFiles.filter((f) => f.id !== id);
        renderSocialFiles();
      } catch {
        // ignore
      }
    });

    es.onerror = () => {
      if (state.socialEventSource) {
        state.socialEventSource.close();
        state.socialEventSource = null;
      }
      el.socialLiveBadge.textContent = 'Đồng bộ tự động';
      el.socialLiveBadge.className = 'tag tag--warning';
      startSocialFallbackPolling();

      if (!state.socialReconnectTimer) {
        state.socialReconnectTimer = setTimeout(() => {
          state.socialReconnectTimer = null;
          startSocialEvents();
        }, 12000);
      }
    };
  }

  function startSocialFallbackPolling() {
    if (state.socialPollTimer) return;
    state.socialPollTimer = setInterval(() => {
      loadSocialJobs();
      loadSocialFiles();
    }, 3500);
  }

  async function handleSocialPaste() {
    if (navigator.clipboard && navigator.clipboard.readText) {
      try {
        const text = await navigator.clipboard.readText();
        if (text && text.trim()) {
          el.socialUrlInput.value = text.trim();
          updateDetectedPlatformBadge();
          el.socialUrlInput.focus();
          showToast('Đã dán link từ bộ nhớ tạm.', 'success', 2000);
          return;
        }
        showToast('Bộ nhớ tạm đang trống.', 'info', 2200);
        el.socialUrlInput.focus();
        return;
      } catch {
        // Fall through to manual paste toast
      }
    }
    el.socialUrlInput.focus();
    showToast('Trình duyệt không cho đọc clipboard tự động — hãy nhấn Ctrl+V vào ô nhập link.', 'warning', 3800);
  }

  async function handleStartSocialDownload() {
    if (state.isSocialSubmitting) return;
    if (state.socialStatus && state.socialStatus.ytdlpAvailable === false) {
      showToast('Chưa cài đặt yt-dlp trên máy chủ.', 'error');
      return;
    }

    const url = el.socialUrlInput.value.trim();
    if (!url) {
      showToast('Vui lòng dán link video Facebook, TikTok, Threads hoặc YouTube.', 'warning');
      el.socialUrlInput.focus();
      return;
    }

    const detected = detectSocialPlatform(url);
    if (detected === 'unknown') {
      showToast('Chỉ hỗ trợ link video từ Facebook, TikTok, Threads và YouTube.', 'warning');
      el.socialUrlInput.focus();
      return;
    }

    state.isSocialSubmitting = true;
    updateSocialDownloadBtnState();

    try {
      const data = await apiFetch('/api/social/download', {
        method: 'POST',
        body: JSON.stringify({
          url,
          quality: state.socialQuality,
        }),
      });

      if (data && data.job) {
        const idx = state.socialJobs.findIndex((j) => j.id === data.job.id);
        if (idx >= 0) {
          state.socialJobs[idx] = data.job;
        } else {
          state.socialJobs.unshift(data.job);
        }
        renderSocialJobs();
        el.socialUrlInput.value = '';
        updateDetectedPlatformBadge();
        showToast('Đã thêm video vào hàng đợi tải xuống.', 'success', 2800);
      }
    } catch (err) {
      showToast(err.message || 'Không thể bắt đầu tải video.', 'error', 5000);
      maybeAutoOpenSocialAuth(err.message);
    } finally {
      state.isSocialSubmitting = false;
      updateSocialDownloadBtnState();
    }
  }

  async function handleCancelSocialJob(jobId) {
    if (!jobId) return;
    try {
      const data = await apiFetch(`/api/social/jobs/${encodeURIComponent(jobId)}/cancel`, {
        method: 'POST',
      });
      if (data && data.job) {
        const idx = state.socialJobs.findIndex((j) => j.id === data.job.id);
        if (idx >= 0) {
          state.socialJobs[idx] = data.job;
        }
        renderSocialJobs();
      }
      showToast('Đã hủy tác vụ tải video.', 'info', 2600);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function renderSocialJobs() {
    const jobs = state.socialJobs || [];
    const activeCount = jobs.filter((j) => isSocialJobActive(j)).length;
    el.socialJobsCountBadge.textContent = activeCount > 0 ? `${activeCount} đang tải` : String(jobs.length);
    el.socialJobsCountBadge.className = activeCount > 0 ? 'tag tag--accent mono' : 'tag tag--muted mono';

    el.socialJobsList.innerHTML = '';

    if (jobs.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'history-empty';
      empty.textContent = 'Chưa có tác vụ tải nào. Dán link phía trên để bắt đầu tải video.';
      el.socialJobsList.appendChild(empty);
      return;
    }

    jobs.slice(0, 12).forEach((job) => {
      const statusInfo = getSocialJobStatusInfo(job.status);
      const platformMeta = getPlatformMeta(job.platform);
      const pct = Math.max(0, Math.min(100, Number(job.percent || (job.status === 'completed' ? 100 : 0))));

      const item = document.createElement('div');
      item.className = `social-job-item${statusInfo.active ? ' social-job-item--active' : ''}${job.status === 'failed' ? ' social-job-item--failed' : ''}`;

      const top = document.createElement('div');
      top.className = 'social-job-top';

      const badges = document.createElement('div');
      badges.className = 'social-job-badges';

      const platBadge = document.createElement('span');
      platBadge.className = `platform-pill ${platformMeta.cls}`;
      platBadge.textContent = platformMeta.label;
      badges.appendChild(platBadge);

      if (job.quality) {
        const qTag = document.createElement('span');
        qTag.className = 'tag tag--muted mono';
        qTag.textContent = job.quality === 'best' ? 'Cao nhất' : `${job.quality}p`;
        badges.appendChild(qTag);
      }

      const stBadge = document.createElement('span');
      stBadge.className = `tag ${statusInfo.cls}`;
      stBadge.textContent = statusInfo.text;

      top.appendChild(badges);
      top.appendChild(stBadge);
      item.appendChild(top);

      const title = document.createElement('div');
      title.className = 'social-job-title truncate';
      title.textContent = job.title || (job.file && (job.file.title || job.file.name)) || job.url || job.id;
      title.title = job.title || job.url || '';
      item.appendChild(title);

      // Progress track
      const track = document.createElement('div');
      track.className = 'progress-track progress-track--sm';
      const fill = document.createElement('div');
      fill.className = `progress-fill${statusInfo.active ? ' progress-fill--animated' : ''}`;
      fill.style.width = `${pct}%`;
      track.appendChild(fill);
      item.appendChild(track);

      // Metrics row
      const progressRow = document.createElement('div');
      progressRow.className = 'social-job-progress-row mono';

      const metrics = document.createElement('div');
      metrics.className = 'social-job-metrics';

      const pctSpan = document.createElement('span');
      pctSpan.textContent = `${pct.toFixed(pct === 100 || pct === 0 ? 0 : 1)}%`;
      metrics.appendChild(pctSpan);

      if (job.speed) {
        const spdSpan = document.createElement('span');
        spdSpan.textContent = `• ${job.speed}`;
        metrics.appendChild(spdSpan);
      }

      if (job.eta && statusInfo.active) {
        const etaSpan = document.createElement('span');
        etaSpan.textContent = `• ETA ${job.eta}`;
        metrics.appendChild(etaSpan);
      }

      if (job.totalSizeText) {
        const szSpan = document.createElement('span');
        szSpan.textContent = `• ${job.totalSizeText}`;
        metrics.appendChild(szSpan);
      }

      progressRow.appendChild(metrics);

      const timeStr = formatRelativeTime(job.updatedAt || job.createdAt);
      if (timeStr) {
        const timeSpan = document.createElement('span');
        timeSpan.textContent = timeStr;
        progressRow.appendChild(timeSpan);
      }

      item.appendChild(progressRow);

      if (job.status === 'failed' && job.error) {
        const errBox = document.createElement('div');
        errBox.className = 'social-job-error';
        errBox.textContent = job.error;
        item.appendChild(errBox);
      }

      if (statusInfo.active) {
        const actions = document.createElement('div');
        actions.className = 'social-job-actions';
        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'btn btn--danger btn--sm';
        cancelBtn.textContent = 'Hủy';
        cancelBtn.addEventListener('click', () => {
          cancelBtn.disabled = true;
          handleCancelSocialJob(job.id);
        });
        actions.appendChild(cancelBtn);
        item.appendChild(actions);
      }

      el.socialJobsList.appendChild(item);
    });
  }

  function setSocialFilter(filter) {
    state.socialFilter = filter;
    el.socialFilterBar.querySelectorAll('.filter-tab').forEach((btn) => {
      const active = btn.dataset.filter === filter;
      btn.classList.toggle('filter-tab--active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    renderSocialFiles();
  }

  function renderSocialFiles() {
    const all = state.socialFiles || [];
    const fb = all.filter((f) => f.platform === 'facebook');
    const tt = all.filter((f) => f.platform === 'tiktok');
    const th = all.filter((f) => f.platform === 'threads');
    const yt = all.filter((f) => f.platform === 'youtube');

    el.socialCountBadge.textContent = String(all.length);
    el.socialFilterCountAll.textContent = String(all.length);
    el.socialFilterCountFacebook.textContent = String(fb.length);
    el.socialFilterCountTiktok.textContent = String(tt.length);
    el.socialFilterCountThreads.textContent = String(th.length);
    el.socialFilterYoutubeCount.textContent = String(yt.length);

    if (all.length === 0) {
      el.socialSummaryText.textContent = 'Chưa có video nào được tải về';
    } else {
      const totalBytes = all.reduce((sum, f) => sum + (Number(f.sizeBytes) || 0), 0);
      el.socialSummaryText.textContent = `${all.length} video • Tổng ${formatBytes(totalBytes)}`;
    }

    let filtered = all;
    if (state.socialFilter === 'facebook') filtered = fb;
    else if (state.socialFilter === 'tiktok') filtered = tt;
    else if (state.socialFilter === 'threads') filtered = th;
    else if (state.socialFilter === 'youtube') filtered = yt;

    el.socialFilesList.innerHTML = '';

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'receive-empty';
      if (all.length === 0) {
        empty.innerHTML = `
          <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polygon points="23 7 16 12 23 17 23 7" />
            <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
          </svg>
          <strong>Chưa có video nào được tải từ link</strong>
          <span>Dán link Facebook, TikTok, Threads hoặc YouTube ở bên trái để tải MP4 về máy — sau đó có thể nén ngay hoặc quét QR gửi sang điện thoại.</span>
        `;
      } else {
        const platLabel = getPlatformMeta(state.socialFilter).label;
        empty.innerHTML = `
          <strong>Chưa có video ${platLabel} nào</strong>
          <span>Chuyển sang mục "Tất cả" để xem các video đã tải từ nền tảng khác.</span>
        `;
      }
      el.socialFilesList.appendChild(empty);
      return;
    }

    filtered.forEach((file) => {
      const card = document.createElement('article');
      card.className = 'social-file-card';

      // Thumbnail area
      const thumbWrap = document.createElement('div');
      thumbWrap.className = 'social-file-thumb';

      const appendFallbackIcon = () => {
        const iconWrap = document.createElement('div');
        iconWrap.className = 'recv-media-icon';
        iconWrap.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="23 7 16 12 23 17 23 7"></polygon><rect x="1" y="5" width="15" height="14" rx="2" ry="2"></rect></svg>';
        thumbWrap.appendChild(iconWrap);
      };

      if (file.thumbnail) {
        const img = document.createElement('img');
        img.src = file.thumbnail;
        img.loading = 'lazy';
        img.alt = file.title || file.name || 'Video thumbnail';
        img.onerror = () => {
          img.remove();
          appendFallbackIcon();
        };
        thumbWrap.appendChild(img);
      } else {
        appendFallbackIcon();
      }

      const platMeta = getPlatformMeta(file.platform);
      const platPill = document.createElement('span');
      platPill.className = `platform-pill ${platMeta.cls} social-thumb-platform`;
      platPill.textContent = platMeta.label;
      thumbWrap.appendChild(platPill);

      if (file.durationSec !== null && file.durationSec !== undefined && Number(file.durationSec) > 0) {
        const durBadge = document.createElement('span');
        durBadge.className = 'social-thumb-duration mono';
        durBadge.textContent = formatDuration(file.durationSec);
        thumbWrap.appendChild(durBadge);
      }

      card.appendChild(thumbWrap);

      // Body
      const body = document.createElement('div');
      body.className = 'social-file-body';

      const displayTitle = file.title || file.name || 'video.mp4';
      const titleEl = document.createElement('div');
      titleEl.className = 'social-file-title';
      titleEl.textContent = displayTitle;
      titleEl.title = file.path || displayTitle;
      body.appendChild(titleEl);

      const metaParts = [formatBytes(file.sizeBytes)];
      if (file.durationSec !== null && file.durationSec !== undefined && Number(file.durationSec) > 0) {
        metaParts.push(formatDuration(file.durationSec));
      }
      const timeStr = formatRelativeTime(file.downloadedAt);
      if (timeStr) {
        metaParts.push(timeStr);
      }
      const metaEl = document.createElement('div');
      metaEl.className = 'social-file-meta mono';
      metaEl.textContent = metaParts.join(' • ');
      body.appendChild(metaEl);

      // Action buttons
      const actions = document.createElement('div');
      actions.className = 'social-file-actions';

      const compressNowBtn = document.createElement('button');
      compressNowBtn.type = 'button';
      compressNowBtn.className = 'btn btn--primary btn--sm btn--compress-now';
      compressNowBtn.textContent = 'Nén ngay';
      compressNowBtn.addEventListener('click', () => handleCompressSocialVideo(file));

      const qrBtn = document.createElement('button');
      qrBtn.type = 'button';
      qrBtn.className = 'btn btn--secondary btn--sm btn--qr-send';
      qrBtn.textContent = 'QR gửi ĐT';
      qrBtn.addEventListener('click', () => openSocialQrModal(file));

      const openFolderBtn = document.createElement('button');
      openFolderBtn.type = 'button';
      openFolderBtn.className = 'btn btn--secondary btn--sm';
      openFolderBtn.textContent = 'Mở thư mục';
      openFolderBtn.addEventListener('click', () => handleOpenSocialFileFolder(file.id));

      const dlHref = file.downloadUrl || `/api/social/files/${encodeURIComponent(file.id)}/download`;
      const dlBtn = document.createElement('a');
      dlBtn.className = 'btn btn--secondary btn--sm';
      dlBtn.href = dlHref;
      dlBtn.setAttribute('download', file.name || 'video.mp4');
      dlBtn.textContent = 'Tải về';

      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'btn btn--danger btn--sm';
      deleteBtn.textContent = 'Xóa';
      deleteBtn.addEventListener('click', () => handleDeleteSocialFile(file));

      actions.appendChild(compressNowBtn);
      actions.appendChild(qrBtn);
      actions.appendChild(openFolderBtn);
      actions.appendChild(dlBtn);
      actions.appendChild(deleteBtn);

      body.appendChild(actions);
      card.appendChild(body);
      el.socialFilesList.appendChild(card);
    });
  }

  async function handleCompressSocialVideo(file) {
    if (!file || !file.path) {
      showToast('Không tìm thấy đường dẫn video để nén.', 'error');
      return;
    }
    switchTab('compress');
    el.localPathInput.value = file.path;
    window.scrollTo({ top: 0, behavior: 'smooth' });
    await handleProbePath();
  }

  async function handleOpenSocialRootFolder() {
    try {
      await apiFetch('/api/social/open-folder', { method: 'POST' });
      showToast('Đã mở thư mục tải video trong Windows Explorer.', 'success', 2600);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleOpenSocialFileFolder(fileId) {
    if (!fileId) return;
    try {
      await apiFetch(`/api/social/files/${encodeURIComponent(fileId)}/open-folder`, {
        method: 'POST',
      });
      showToast('Đã mở thư mục chứa video trong Windows Explorer.', 'success', 2600);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleDeleteSocialFile(file) {
    if (!file || !file.id) return;
    try {
      await apiFetch(`/api/social/files/${encodeURIComponent(file.id)}`, {
        method: 'DELETE',
      });
      state.socialFiles = state.socialFiles.filter((f) => f.id !== file.id);
      renderSocialFiles();
      showToast(`Đã xóa: ${file.title || file.name}`, 'info', 2600);
    } catch (err) {
      showToast(err.message, 'error');
    }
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
    el.dropzone.addEventListener('click', (e) => {
      if (e.target === el.fileUploadInput) return;
      el.fileUploadInput.click();
    });
    el.dropzone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        el.fileUploadInput.click();
      }
    });

    el.fileUploadInput.addEventListener('change', (e) => {
      const files = Array.from((e.target && e.target.files) || []);
      const file = files[0];
      if (file) handleUploadFile(file);
      try {
        e.target.value = '';
      } catch {
        // ignore
      }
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
      if (state.modalJob) {
        openJobFolder(state.modalJob.id);
      } else if (state.modalSocialFile) {
        handleOpenSocialFileFolder(state.modalSocialFile.id);
      }
    });

    // Top view tabs
    el.tabCompressBtn.addEventListener('click', () => switchTab('compress'));
    el.tabReceiveBtn.addEventListener('click', () => switchTab('receive'));
    el.tabSocialBtn.addEventListener('click', () => switchTab('social'));

    // Phone → PC receive controls
    el.copyReceiveUrlBtn.addEventListener('click', () => {
      copyToClipboard(el.receiveUrlInput.value, el.copyReceiveUrlBtn);
    });
    el.openReceiveRootBtn.addEventListener('click', handleOpenReceiveRootFolder);
    el.refreshReceiveBtn.addEventListener('click', () => {
      loadReceiveInfo();
      loadReceiveFiles();
    });
    el.receiveFilterBar.querySelectorAll('.filter-tab').forEach((btn) => {
      btn.addEventListener('click', () => setReceiveFilter(btn.dataset.filter || 'all'));
    });

    // Social Video Downloader controls
    el.socialUrlInput.addEventListener('input', updateDetectedPlatformBadge);
    el.socialUrlInput.addEventListener('paste', () => {
      setTimeout(updateDetectedPlatformBadge, 0);
    });
    el.socialUrlInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleStartSocialDownload();
      }
    });
    el.socialPasteBtn.addEventListener('click', handleSocialPaste);
    el.socialQualityGroup.querySelectorAll('.quality-pill').forEach((btn) => {
      btn.addEventListener('click', () => setSocialQuality(btn.dataset.quality || 'best'));
    });
    el.socialDownloadBtn.addEventListener('click', handleStartSocialDownload);
    el.openSocialRootBtn.addEventListener('click', handleOpenSocialRootFolder);

    // Social Auth / Cookies controls
    el.socialAuthModeGroup.querySelectorAll('.social-auth-mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => handleSelectSocialAuthMode(btn.dataset.authMode || 'none'));
    });
    el.socialCookiePickBtn.addEventListener('click', () => {
      el.socialCookieFileInput.click();
    });
    el.socialCookieFileInput.addEventListener('change', (e) => {
      const files = Array.from((e.target && e.target.files) || []);
      const file = files[0];
      if (file) handleSocialCookieFileChange(file);
      try {
        e.target.value = '';
      } catch {
        // ignore
      }
    });
    el.socialCookieDeleteBtn.addEventListener('click', handleDeleteSocialCookieFile);
    el.socialAuthSaveBrowserBtn.addEventListener('click', handleSaveSocialAuthBrowser);

    el.refreshSocialBtn.addEventListener('click', () => {
      loadSocialStatus();
      loadSocialAuth();
      loadSocialJobs();
      loadSocialFiles();
    });
    el.socialFilterBar.querySelectorAll('.filter-tab').forEach((btn) => {
      btn.addEventListener('click', () => setSocialFilter(btn.dataset.filter || 'all'));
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
    loadReceiveInfo();
    loadReceiveFiles();
    startReceiveEvents();
    loadSocialStatus();
    loadSocialAuth();
    loadSocialJobs();
    loadSocialFiles();
    startSocialEvents();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
