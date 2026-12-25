'use strict';

(() => {
  const THEME_STORAGE_KEY = 'video-shrink-theme';

  let nextItemId = 1;
  const processedFiles = new WeakSet();

  const pickerWatch = {
    activeInput: null,
    gotFiles: false,
    showWaitTimer: null,
    pollTimers: [],
    hintTimer: null,
  };

  const state = {
    queue: [], // { id, file, status: 'queued'|'uploading'|'done'|'error'|'cancelled', loaded, total, speedBps, error, thumbUrl, serverFile }
    isUploading: false,
    activeXhr: null,
    activeItemId: null,
    info: null,
  };

  const el = {
    pcStatusText: document.getElementById('pcStatusText'),
    phoneThemeToggle: document.getElementById('phoneThemeToggle'),
    phoneIconSun: document.getElementById('phoneIconSun'),
    phoneIconMoon: document.getElementById('phoneIconMoon'),

    connDot: document.getElementById('connDot'),
    connLabel: document.getElementById('connLabel'),
    connIpPill: document.getElementById('connIpPill'),

    webviewBanner: document.getElementById('webviewBanner'),
    iosWaitingBanner: document.getElementById('iosWaitingBanner'),
    iosWaitingTitle: document.getElementById('iosWaitingTitle'),
    iosWaitingDetail: document.getElementById('iosWaitingDetail'),
    iosWaitingDismiss: document.getElementById('iosWaitingDismiss'),
    errorBanner: document.getElementById('errorBanner'),
    errorBannerTitle: document.getElementById('errorBannerTitle'),
    errorBannerDetail: document.getElementById('errorBannerDetail'),

    mediaInput: document.getElementById('mediaInput'),
    anyFileInput: document.getElementById('anyFileInput'),

    summaryBanner: document.getElementById('summaryBanner'),
    summaryTitle: document.getElementById('summaryTitle'),
    summaryDetail: document.getElementById('summaryDetail'),

    queueSection: document.getElementById('queueSection'),
    batchStatsText: document.getElementById('batchStatsText'),
    retryFailedBtn: document.getElementById('retryFailedBtn'),
    clearDoneBtn: document.getElementById('clearDoneBtn'),
    cancelAllBtn: document.getElementById('cancelAllBtn'),

    batchProgressWrap: document.getElementById('batchProgressWrap'),
    batchSpeedText: document.getElementById('batchSpeedText'),
    batchPercentText: document.getElementById('batchPercentText'),
    batchProgressBar: document.getElementById('batchProgressBar'),
    batchBytesText: document.getElementById('batchBytesText'),
    batchRemainingText: document.getElementById('batchRemainingText'),

    queueList: document.getElementById('queueList'),
    toastContainer: document.getElementById('phoneToastContainer'),
  };

  // =========================================================================
  // Safe Storage & Theme Management (WebView / Private Mode Safe)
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
      // Ignore storage errors in private mode or restricted WebViews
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
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#0b0f19' : '#f1f5f9');
    }
    if (theme === 'dark') {
      el.phoneIconSun.classList.remove('hidden');
      el.phoneIconMoon.classList.add('hidden');
    } else {
      el.phoneIconSun.classList.add('hidden');
      el.phoneIconMoon.classList.remove('hidden');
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
    if (bytes === null || bytes === undefined || Number.isNaN(Number(bytes))) return '0 B';
    const num = Number(bytes);
    if (num < 1024) return `${num} B`;
    const kb = num / 1024;
    if (kb < 1024) return `${kb.toFixed(1)} KB`;
    const mb = kb / 1024;
    if (mb < 1024) return `${mb.toFixed(mb >= 100 ? 1 : 2)} MB`;
    const gb = mb / 1024;
    return `${gb.toFixed(2)} GB`;
  }

  function formatSpeed(bytesPerSec) {
    if (!bytesPerSec || !Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0.0 MB/s';
    const mbps = bytesPerSec / (1024 * 1024);
    if (mbps >= 1) return `${mbps.toFixed(mbps >= 10 ? 1 : 2)} MB/s`;
    const kbps = bytesPerSec / 1024;
    return `${kbps.toFixed(0)} KB/s`;
  }

  function inferKind(file) {
    const mime = (file && file.type ? file.type : '').toLowerCase();
    if (mime.startsWith('image/')) return 'image';
    if (mime.startsWith('video/')) return 'video';
    const name = (file && file.name ? file.name : '').toLowerCase();
    if (/\.(jpg|jpeg|png|gif|webp|heic|heif|bmp|avif)$/i.test(name)) return 'image';
    if (/\.(mp4|mov|m4v|mkv|webm|avi|3gp|mts|ts)$/i.test(name)) return 'video';
    return 'other';
  }

  function synthesizeFileName(file, kind, index) {
    const raw = (file && typeof file.name === 'string') ? file.name.trim() : '';
    if (raw) return raw;
    const stamp = Date.now();
    const suffix = index ? `_${index}` : '';
    if (kind === 'image') return `anh_${stamp}${suffix}.jpg`;
    if (kind === 'video') return `video_${stamp}${suffix}.mp4`;
    return `tep_${stamp}${suffix}.bin`;
  }

  function safeEncodeFileNameHeader(name, kind) {
    const fallback = kind === 'image'
      ? `anh_${Date.now()}.jpg`
      : (kind === 'video' ? `video_${Date.now()}.mp4` : `tep_${Date.now()}.bin`);
    const raw = (typeof name === 'string' && name.trim()) ? name.trim() : fallback;
    try {
      return encodeURIComponent(raw);
    } catch {
      const cleaned = raw.replace(/[\uD800-\uDFFF]/g, '_');
      try {
        return encodeURIComponent(cleaned);
      } catch {
        return encodeURIComponent(fallback);
      }
    }
  }

  function safeMimeHeader(mime) {
    if (typeof mime !== 'string' || !mime.trim()) return 'application/octet-stream';
    const cleaned = mime.replace(/[^\x20-\x7E]/g, '').replace(/[\r\n]/g, '').trim();
    return cleaned || 'application/octet-stream';
  }

  function showErrorBanner(title, detail) {
    if (!el.errorBanner) return;
    if (el.errorBannerTitle) el.errorBannerTitle.textContent = title || 'Đã xảy ra lỗi';
    if (el.errorBannerDetail) el.errorBannerDetail.textContent = detail || 'Vui lòng thử lại hoặc mở bằng Chrome / Safari.';
    el.errorBanner.classList.remove('hidden');
  }

  function hideErrorBanner() {
    if (el.errorBanner) {
      el.errorBanner.classList.add('hidden');
    }
  }

  function detectInAppWebView() {
    const ua = (navigator && navigator.userAgent) ? navigator.userAgent : '';
    const isInApp = /\b(Zalo|FBAN|FBAV|Instagram|Line|MicroMessenger|wv)\b/i.test(ua);
    if (isInApp && el.webviewBanner) {
      el.webviewBanner.classList.remove('hidden');
    }
  }

  function showToast(message, type = 'info', duration = 3400) {
    const toast = document.createElement('div');
    toast.className = `toast toast--${type}`;
    toast.textContent = message;
    el.toastContainer.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 180ms ease';
      setTimeout(() => toast.remove(), 200);
    }, duration);
  }

  // =========================================================================
  // Server Connection Check
  // =========================================================================

  async function loadReceiveInfo() {
    try {
      const res = await fetch('/api/receive/info');
      const data = await res.json();
      if (!res.ok || !data || !data.ok) {
        throw new Error((data && data.error && data.error.message) || `HTTP ${res.status}`);
      }
      state.info = data;
      el.connDot.className = 'conn-dot conn-dot--ok';
      el.connLabel.textContent = 'Đã kết nối sẵn sàng với máy tính';
      el.pcStatusText.textContent = 'Truyền trực tiếp qua Wi-Fi tốc độ cao';
      if (data.lanIp && data.port) {
        el.connIpPill.textContent = `${data.lanIp}:${data.port}`;
        el.connIpPill.classList.remove('hidden');
      }
    } catch {
      el.connDot.className = 'conn-dot conn-dot--err';
      el.connLabel.textContent = 'Không kết nối được tới máy tính (kiểm tra Wi-Fi)';
      el.pcStatusText.textContent = 'Mất kết nối tới máy tính';
    }
  }

  // =========================================================================
  // Queue Management & Sequential Upload
  // =========================================================================

  function addFilesToQueue(fileArray) {
    try {
      const files = Array.isArray(fileArray) ? fileArray : Array.from(fileArray || []);
      if (files.length === 0) {
        showToast('Không nhận được tệp nào từ trình chọn. Hãy thử nút "Chọn tệp bất kỳ" bên dưới.', 'error', 4600);
        return;
      }

      hideErrorBanner();

      let addedCount = 0;
      files.forEach((file, idx) => {
        if (!file) return;
        const kind = inferKind(file);
        const displayName = synthesizeFileName(file, kind, idx + 1);
        const safeSize = (typeof file.size === 'number' && Number.isFinite(file.size) && file.size >= 0)
          ? file.size
          : 0;
        let thumbUrl = null;
        if (kind === 'image' && safeSize > 0 && typeof URL !== 'undefined' && URL.createObjectURL) {
          try {
            thumbUrl = URL.createObjectURL(file);
          } catch {
            thumbUrl = null;
          }
        }

        state.queue.push({
          id: nextItemId++,
          file,
          displayName,
          kind,
          status: 'queued',
          loaded: 0,
          total: safeSize,
          speedBps: 0,
          error: null,
          thumbUrl,
          serverFile: null,
        });
        addedCount++;
      });

      if (addedCount === 0) {
        showToast('Không thể đọc tệp đã chọn. Hãy thử lại.', 'error', 4200);
        return;
      }

      el.summaryBanner.classList.add('hidden');
      renderQueue();
      showToast(`Đã chọn ${addedCount} tệp — đang bắt đầu gửi...`, 'info', 3000);

      try {
        el.queueSection.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } catch {
        // ignore scrollIntoView quirks
      }

      processQueue();
    } catch (err) {
      const msg = (err && err.message) ? err.message : 'Lỗi không xác định khi thêm tệp.';
      showErrorBanner('Không thể nhập tệp vào hàng đợi', msg);
      showToast(`Lỗi khi nhập tệp: ${msg}`, 'error', 5000);
    }
  }

  function resetFileInputsIfIdle() {
    if (state.isUploading) return;
    const hasQueued = state.queue.some((i) => i.status === 'queued' || i.status === 'uploading');
    if (hasQueued) return;
    try {
      if (el.mediaInput) el.mediaInput.value = '';
      if (el.anyFileInput) el.anyFileInput.value = '';
    } catch {
      // ignore
    }
  }

  function processQueue() {
    if (state.isUploading) return;
    const next = state.queue.find((item) => item.status === 'queued');
    if (!next) {
      updateSummaryAndBatch();
      resetFileInputsIfIdle();
      return;
    }

    state.isUploading = true;
    state.activeItemId = next.id;
    next.status = 'uploading';
    next.loaded = 0;
    next.speedBps = 0;
    next.error = null;
    renderQueue();

    uploadItem(next);
  }

  function uploadItem(item) {
    try {
      const xhr = new XMLHttpRequest();
      state.activeXhr = xhr;

      const startTime = Date.now();
      let lastTime = startTime;
      let lastLoaded = 0;
      let smoothedSpeed = 0;

      xhr.open('POST', '/api/receive/upload', true);
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.setRequestHeader('X-File-Name', safeEncodeFileNameHeader(item.displayName || (item.file && item.file.name), item.kind));
      xhr.setRequestHeader('X-File-Mime', safeMimeHeader(item.file && item.file.type));

      xhr.upload.onprogress = (ev) => {
        const now = Date.now();
        const loaded = ev.loaded;
        const total = ev.lengthComputable && ev.total > 0 ? ev.total : item.total;
        item.loaded = loaded;
        item.total = total;

        const dtSec = (now - lastTime) / 1000;
        if (dtSec >= 0.25) {
          const instantSpeed = (loaded - lastLoaded) / dtSec;
          smoothedSpeed = smoothedSpeed > 0
            ? smoothedSpeed * 0.65 + instantSpeed * 0.35
            : instantSpeed;
          item.speedBps = Math.max(0, smoothedSpeed);
          lastTime = now;
          lastLoaded = loaded;
        } else if (smoothedSpeed === 0 && now > startTime) {
          item.speedBps = loaded / ((now - startTime) / 1000);
        }

        updateItemProgressDOM(item);
        updateBatchProgressDOM();
      };

      xhr.onload = () => {
        state.activeXhr = null;
        state.activeItemId = null;
        state.isUploading = false;

        let data = null;
        try {
          data = JSON.parse(xhr.responseText);
        } catch {
          data = null;
        }

        if (xhr.status >= 200 && xhr.status < 300 && data && data.ok) {
          item.status = 'done';
          item.loaded = item.total;
          item.speedBps = 0;
          item.serverFile = data.file || null;
        } else {
          item.status = 'error';
          item.speedBps = 0;
          item.error = (data && data.error && data.error.message) || `Tải lên thất bại (HTTP ${xhr.status})`;
        }

        renderQueue();
        processQueue();
      };

      xhr.onerror = () => {
        state.activeXhr = null;
        state.activeItemId = null;
        state.isUploading = false;
        item.status = 'error';
        item.speedBps = 0;
        item.error = 'Mất kết nối mạng Wi-Fi khi đang gửi.';
        renderQueue();
        processQueue();
      };

      xhr.onabort = () => {
        state.activeXhr = null;
        state.activeItemId = null;
        state.isUploading = false;
        item.status = 'cancelled';
        item.speedBps = 0;
        item.error = 'Đã hủy gửi.';
        renderQueue();
        processQueue();
      };

      xhr.send(item.file);
    } catch (err) {
      state.activeXhr = null;
      state.activeItemId = null;
      state.isUploading = false;
      item.status = 'error';
      item.speedBps = 0;
      item.error = (err && err.message) ? `Không thể gửi tệp: ${err.message}` : 'Không thể khởi tạo kết nối gửi tệp.';
      showErrorBanner('Lỗi khi gửi tệp', item.error);
      renderQueue();
      processQueue();
    }
  }

  function cancelItem(itemId) {
    const item = state.queue.find((q) => q.id === itemId);
    if (!item) return;
    if (item.status === 'uploading' && state.activeItemId === itemId && state.activeXhr) {
      state.activeXhr.abort();
    } else if (item.status === 'queued') {
      item.status = 'cancelled';
      item.error = 'Đã hủy.';
      renderQueue();
      updateSummaryAndBatch();
    }
  }

  function retryItem(itemId) {
    const item = state.queue.find((q) => q.id === itemId);
    if (!item) return;
    item.status = 'queued';
    item.loaded = 0;
    item.speedBps = 0;
    item.error = null;
    el.summaryBanner.classList.add('hidden');
    renderQueue();
    processQueue();
  }

  function removeItem(itemId) {
    const idx = state.queue.findIndex((q) => q.id === itemId);
    if (idx === -1) return;
    const item = state.queue[idx];
    if (item.status === 'uploading') {
      cancelItem(itemId);
    }
    if (item.thumbUrl) {
      try {
        URL.revokeObjectURL(item.thumbUrl);
      } catch {
        // ignore
      }
    }
    state.queue.splice(idx, 1);
    renderQueue();
  }

  function cancelAllActive() {
    state.queue.forEach((item) => {
      if (item.status === 'queued') {
        item.status = 'cancelled';
        item.error = 'Đã hủy.';
      }
    });
    if (state.activeXhr) {
      state.activeXhr.abort();
    } else {
      renderQueue();
    }
    showToast('Đã hủy các tệp đang chờ gửi.', 'info');
  }

  function retryAllFailed() {
    let count = 0;
    state.queue.forEach((item) => {
      if (item.status === 'error' || item.status === 'cancelled') {
        item.status = 'queued';
        item.loaded = 0;
        item.speedBps = 0;
        item.error = null;
        count++;
      }
    });
    if (count > 0) {
      el.summaryBanner.classList.add('hidden');
      renderQueue();
      processQueue();
    }
  }

  function clearCompleted() {
    const remaining = [];
    state.queue.forEach((item) => {
      if (item.status === 'done') {
        if (item.thumbUrl) {
          try {
            URL.revokeObjectURL(item.thumbUrl);
          } catch {
            // ignore
          }
        }
      } else {
        remaining.push(item);
      }
    });
    state.queue = remaining;
    if (state.queue.length === 0) {
      el.summaryBanner.classList.add('hidden');
    }
    renderQueue();
  }

  // =========================================================================
  // Rendering
  // =========================================================================

  function getStatusMeta(status) {
    switch (status) {
      case 'queued':
        return { text: 'Đang chờ', cls: 'q-badge--queued' };
      case 'uploading':
        return { text: 'Đang gửi', cls: 'q-badge--uploading' };
      case 'done':
        return { text: 'Hoàn tất ✓', cls: 'q-badge--done' };
      case 'error':
        return { text: 'Lỗi', cls: 'q-badge--error' };
      case 'cancelled':
        return { text: 'Đã hủy', cls: 'q-badge--cancelled' };
      default:
        return { text: status, cls: 'q-badge--queued' };
    }
  }

  function createThumbElement(item) {
    const box = document.createElement('div');
    box.className = `q-thumb${item.kind === 'video' ? ' q-thumb--video' : ''}`;

    if (item.thumbUrl) {
      const img = document.createElement('img');
      img.src = item.thumbUrl;
      img.alt = item.displayName || (item.file && item.file.name) || 'Ảnh';
      img.onerror = () => {
        img.remove();
        box.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3" ry="3"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>';
      };
      box.appendChild(img);
    } else if (item.kind === 'video') {
      box.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="23 7 16 12 23 17 23 7"></polygon><rect x="1" y="5" width="15" height="14" rx="2" ry="2"></rect></svg>';
    } else {
      box.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"></path><polyline points="13 2 13 9 20 9"></polyline></svg>';
    }
    return box;
  }

  function renderQueue() {
    if (state.queue.length === 0) {
      el.queueSection.classList.add('hidden');
      return;
    }

    el.queueSection.classList.remove('hidden');
    el.queueList.innerHTML = '';

    state.queue.forEach((item) => {
      const card = document.createElement('div');
      card.className = `q-item q-item--${item.status}`;
      card.dataset.itemId = String(item.id);

      const top = document.createElement('div');
      top.className = 'q-top';

      top.appendChild(createThumbElement(item));

      const info = document.createElement('div');
      info.className = 'q-info';

      const name = document.createElement('div');
      name.className = 'q-name truncate';
      name.textContent = item.displayName || (item.file && item.file.name) || 'Tệp không tên';

      const meta = document.createElement('div');
      meta.className = 'q-meta mono';
      const kindLabel = item.kind === 'video' ? 'Video' : (item.kind === 'image' ? 'Ảnh' : 'Tệp');
      meta.textContent = `${kindLabel} • ${formatBytes(item.total)}`;

      info.appendChild(name);
      info.appendChild(meta);
      top.appendChild(info);

      const statusMeta = getStatusMeta(item.status);
      const badge = document.createElement('span');
      badge.className = `q-badge ${statusMeta.cls}`;
      badge.textContent = statusMeta.text;
      top.appendChild(badge);

      card.appendChild(top);

      // Progress bar for uploading / done / error
      if (item.status === 'uploading' || item.status === 'done') {
        const pct = item.total > 0 ? Math.min(100, (item.loaded / item.total) * 100) : (item.status === 'done' ? 100 : 0);

        const track = document.createElement('div');
        track.className = 'progress-track progress-track--sm';
        const fill = document.createElement('div');
        fill.className = `progress-fill${item.status === 'done' ? ' progress-fill--done' : ''}`;
        fill.style.width = `${pct.toFixed(1)}%`;
        fill.dataset.role = 'bar';
        track.appendChild(fill);
        card.appendChild(track);

        const stats = document.createElement('div');
        stats.className = 'q-progress-stats mono';
        const leftStat = document.createElement('span');
        leftStat.dataset.role = 'bytes';
        leftStat.textContent = item.status === 'done'
          ? `Đã lưu lên máy tính (${formatBytes(item.total)})`
          : `${formatBytes(item.loaded)} / ${formatBytes(item.total)}`;

        const rightStat = document.createElement('span');
        rightStat.dataset.role = 'speed';
        rightStat.textContent = item.status === 'done'
          ? '100%'
          : `${pct.toFixed(0)}% • ${formatSpeed(item.speedBps)}`;

        stats.appendChild(leftStat);
        stats.appendChild(rightStat);
        card.appendChild(stats);
      }

      if (item.error && (item.status === 'error' || item.status === 'cancelled')) {
        const errEl = document.createElement('div');
        errEl.className = 'q-error-msg';
        errEl.textContent = item.error;
        card.appendChild(errEl);
      }

      // Per-item action buttons
      if (item.status === 'uploading' || item.status === 'queued') {
        const actions = document.createElement('div');
        actions.className = 'q-actions';
        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'btn btn--danger btn--sm';
        cancelBtn.textContent = 'Hủy';
        cancelBtn.addEventListener('click', () => cancelItem(item.id));
        actions.appendChild(cancelBtn);
        card.appendChild(actions);
      } else if (item.status === 'error' || item.status === 'cancelled') {
        const actions = document.createElement('div');
        actions.className = 'q-actions';

        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'btn btn--primary btn--sm';
        retryBtn.textContent = 'Thử lại';
        retryBtn.addEventListener('click', () => retryItem(item.id));

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn btn--secondary btn--sm';
        delBtn.textContent = 'Bỏ';
        delBtn.addEventListener('click', () => removeItem(item.id));

        actions.appendChild(retryBtn);
        actions.appendChild(delBtn);
        card.appendChild(actions);
      }

      el.queueList.appendChild(card);
    });

    updateSummaryAndBatch();
  }

  function updateItemProgressDOM(item) {
    const card = el.queueList.querySelector(`[data-item-id="${item.id}"]`);
    if (!card) return;
    const pct = item.total > 0 ? Math.min(100, (item.loaded / item.total) * 100) : 0;
    const bar = card.querySelector('[data-role="bar"]');
    const bytesEl = card.querySelector('[data-role="bytes"]');
    const speedEl = card.querySelector('[data-role="speed"]');

    if (bar) bar.style.width = `${pct.toFixed(1)}%`;
    if (bytesEl) bytesEl.textContent = `${formatBytes(item.loaded)} / ${formatBytes(item.total)}`;
    if (speedEl) speedEl.textContent = `${pct.toFixed(0)}% • ${formatSpeed(item.speedBps)}`;
  }

  function updateBatchProgressDOM() {
    const activeItems = state.queue.filter((i) => i.status !== 'cancelled');
    const totalBytes = activeItems.reduce((sum, i) => sum + (i.total || 0), 0);
    const loadedBytes = activeItems.reduce((sum, i) => {
      if (i.status === 'done') return sum + (i.total || 0);
      if (i.status === 'uploading') return sum + (i.loaded || 0);
      return sum;
    }, 0);

    const active = state.queue.find((i) => i.status === 'uploading');
    const queuedCount = state.queue.filter((i) => i.status === 'queued').length;
    const pct = totalBytes > 0 ? Math.min(100, (loadedBytes / totalBytes) * 100) : 0;

    if (active || queuedCount > 0) {
      el.batchProgressWrap.classList.remove('hidden');
      el.batchProgressBar.style.width = `${pct.toFixed(1)}%`;
      el.batchPercentText.textContent = `${pct.toFixed(0)}%`;
      el.batchSpeedText.textContent = active ? formatSpeed(active.speedBps) : 'Đang chuẩn bị...';
      el.batchBytesText.textContent = `${formatBytes(loadedBytes)} / ${formatBytes(totalBytes)}`;
      el.batchRemainingText.textContent = queuedCount > 0 ? `Còn ${queuedCount} tệp chờ` : 'Tệp cuối cùng';
    } else {
      el.batchProgressWrap.classList.add('hidden');
    }
  }

  function updateSummaryAndBatch() {
    const total = state.queue.length;
    const doneCount = state.queue.filter((i) => i.status === 'done').length;
    const failedCount = state.queue.filter((i) => i.status === 'error' || i.status === 'cancelled').length;
    const activeCount = state.queue.filter((i) => i.status === 'uploading' || i.status === 'queued').length;

    el.batchStatsText.textContent = `Đã gửi ${doneCount}/${total} tệp`;
    el.cancelAllBtn.classList.toggle('hidden', activeCount === 0);
    el.retryFailedBtn.classList.toggle('hidden', failedCount === 0);
    el.clearDoneBtn.classList.toggle('hidden', doneCount === 0);

    updateBatchProgressDOM();

    if (total > 0 && activeCount === 0 && doneCount > 0) {
      const doneBytes = state.queue
        .filter((i) => i.status === 'done')
        .reduce((sum, i) => sum + (i.total || 0), 0);

      el.summaryBanner.classList.remove('hidden');
      if (failedCount === 0) {
        el.summaryTitle.textContent = `Đã gửi thành công ${doneCount} tệp!`;
        el.summaryDetail.textContent = `Tổng dung lượng ${formatBytes(doneBytes)} đã xuất hiện ngay trên máy tính.`;
      } else {
        el.summaryTitle.textContent = `Hoàn tất ${doneCount}/${total} tệp`;
        el.summaryDetail.textContent = `${formatBytes(doneBytes)} đã lưu lên PC • ${failedCount} tệp chưa gửi (bấm "Thử lại lỗi" nếu cần).`;
      }
    }
  }

  // =========================================================================
  // Event Bindings & Boot
  // =========================================================================

  function clearPickerWatchTimers() {
    if (pickerWatch.showWaitTimer) {
      clearTimeout(pickerWatch.showWaitTimer);
      pickerWatch.showWaitTimer = null;
    }
    if (pickerWatch.pollTimers.length > 0) {
      for (let i = 0; i < pickerWatch.pollTimers.length; i++) {
        clearTimeout(pickerWatch.pollTimers[i]);
      }
      pickerWatch.pollTimers = [];
    }
    if (pickerWatch.hintTimer) {
      clearTimeout(pickerWatch.hintTimer);
      pickerWatch.hintTimer = null;
    }
  }

  function showWaitingBanner(isSlowHint) {
    if (!el.iosWaitingBanner) return;
    if (el.iosWaitingTitle) {
      el.iosWaitingTitle.textContent = isSlowHint
        ? 'Vẫn đang chờ iPhone xử lý tệp...'
        : 'Đang nhận tệp từ iPhone...';
    }
    if (el.iosWaitingDetail) {
      el.iosWaitingDetail.textContent = isSlowHint
        ? 'Nếu bạn chọn video lớn hoặc tải từ iCloud, hãy chờ thêm một chút. Nếu bạn đã bấm Hủy hoặc chờ quá lâu, hãy thử nút "Chọn từ ứng dụng Tệp (Files)" ở trên.'
        : 'Nếu chọn nhiều ảnh/video lớn, iPhone có thể mất vài giây xử lý hoặc tải từ iCloud trước khi hiện lên.';
    }
    el.iosWaitingBanner.classList.remove('hidden');
  }

  function hideWaitingBanner() {
    if (el.iosWaitingBanner) {
      el.iosWaitingBanner.classList.add('hidden');
    }
  }

  function collectUnprocessedFilesFromInput(inputEl) {
    if (!inputEl || !inputEl.files || inputEl.files.length === 0) return [];
    const snapshot = Array.from(inputEl.files);
    const fresh = [];
    for (let i = 0; i < snapshot.length; i++) {
      const f = snapshot[i];
      if (f && !processedFiles.has(f)) {
        processedFiles.add(f);
        fresh.push(f);
      }
    }
    return fresh;
  }

  function handleFilesFromInput(inputEl) {
    const freshFiles = collectUnprocessedFilesFromInput(inputEl);
    if (freshFiles.length > 0) {
      pickerWatch.gotFiles = true;
      pickerWatch.activeInput = null;
      clearPickerWatchTimers();
      hideWaitingBanner();
      addFilesToQueue(freshFiles);
      return true;
    }
    return false;
  }

  function inspectPendingPickerInputs() {
    if (pickerWatch.gotFiles) return true;
    const candidates = [pickerWatch.activeInput, el.mediaInput, el.anyFileInput];
    for (let i = 0; i < candidates.length; i++) {
      const inp = candidates[i];
      if (inp && handleFilesFromInput(inp)) {
        return true;
      }
    }
    return false;
  }

  function onReturnFromPicker() {
    if (!pickerWatch.activeInput || pickerWatch.gotFiles) return;
    clearPickerWatchTimers();

    // Check immediately in case files are already attached
    if (inspectPendingPickerInputs()) return;

    // On iPhone, dismissing the Photo Library fires focus/visibilitychange immediately while iOS
    // silently transcodes MOV/HEIC or downloads from iCloud for 3-30s BEFORE firing `change`.
    // Show a clear pulsing status banner instead of falsely reporting "0 files".
    pickerWatch.showWaitTimer = setTimeout(() => {
      if (pickerWatch.activeInput && !pickerWatch.gotFiles) {
        if (!inspectPendingPickerInputs()) {
          showWaitingBanner(false);
        }
      }
    }, 180);

    // Gentle fallback polls in case a WebView populates input.files without dispatching `change`
    const pollDelays = [600, 1800, 4000, 8000];
    for (let i = 0; i < pollDelays.length; i++) {
      const timerId = setTimeout(() => {
        if (pickerWatch.activeInput && !pickerWatch.gotFiles) {
          inspectPendingPickerInputs();
        }
      }, pollDelays[i]);
      pickerWatch.pollTimers.push(timerId);
    }

    // After 10s without `change`, show a gentle hint (still keep listening in case iCloud finishes later)
    pickerWatch.hintTimer = setTimeout(() => {
      if (pickerWatch.activeInput && !pickerWatch.gotFiles) {
        if (!inspectPendingPickerInputs()) {
          showWaitingBanner(true);
        }
      }
    }, 10000);
  }

  function bindFileInput(inputEl) {
    if (!inputEl) return;

    // IMPORTANT FOR iOS SAFARI: NEVER mutate `inputEl.value = ''` inside `click`!
    // Clearing input.value during the tap event can cause iOS WebKit to drop the `change`
    // event after the user selects multiple items and taps Add/✓ in the Photo Library.
    // Value is only reset in `resetFileInputsIfIdle()` after uploads finish.
    inputEl.addEventListener('click', () => {
      clearPickerWatchTimers();
      hideWaitingBanner();
      pickerWatch.activeInput = inputEl;
      pickerWatch.gotFiles = false;
    });

    inputEl.addEventListener('change', (e) => {
      const target = (e && e.target) || inputEl;
      handleFilesFromInput(target);
    });

    inputEl.addEventListener('input', (e) => {
      const target = (e && e.target) || inputEl;
      handleFilesFromInput(target);
    });

    // Supported in modern iOS Safari 17+ / Chrome when user taps Cancel in the picker
    inputEl.addEventListener('cancel', () => {
      clearPickerWatchTimers();
      hideWaitingBanner();
      pickerWatch.activeInput = null;
      pickerWatch.gotFiles = false;
    });
  }

  function bindPickerReturnFallbacks() {
    window.addEventListener('focus', onReturnFromPicker);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        onReturnFromPicker();
      }
    });
  }

  function bindGlobalErrorHandlers() {
    window.addEventListener('error', (ev) => {
      const msg = (ev && ev.message) ? ev.message : 'Lỗi trình duyệt không xác định.';
      showErrorBanner('Đã xảy ra lỗi trên điện thoại', msg);
      showToast(`Lỗi: ${msg}`, 'error', 5000);
    });

    window.addEventListener('unhandledrejection', (ev) => {
      const reason = ev && ev.reason;
      const msg = (reason && reason.message) ? reason.message : String(reason || 'Lỗi bất đồng bộ.');
      showErrorBanner('Đã xảy ra lỗi khi xử lý', msg);
      showToast(`Lỗi: ${msg}`, 'error', 5000);
    });
  }

  function bindEvents() {
    el.phoneThemeToggle.addEventListener('click', toggleTheme);

    bindFileInput(el.mediaInput);
    bindFileInput(el.anyFileInput);
    bindPickerReturnFallbacks();

    el.cancelAllBtn.addEventListener('click', cancelAllActive);
    el.retryFailedBtn.addEventListener('click', retryAllFailed);
    el.clearDoneBtn.addEventListener('click', clearCompleted);

    if (el.iosWaitingDismiss) {
      el.iosWaitingDismiss.addEventListener('click', () => {
        clearPickerWatchTimers();
        hideWaitingBanner();
        pickerWatch.activeInput = null;
      });
    }
  }

  function boot() {
    bindGlobalErrorHandlers();
    initTheme();
    detectInAppWebView();
    bindEvents();
    loadReceiveInfo();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
