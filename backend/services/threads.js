'use strict';

const fs = require('fs');
const { Readable } = require('stream');

const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
  Accept:
    'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'none',
  'Sec-Fetch-User': '?1',
  'Upgrade-Insecure-Requests': '1',
};

const MEDIA_HEADERS = {
  'User-Agent': BROWSER_HEADERS['User-Agent'],
  Accept: '*/*',
  'Accept-Language': 'en-US,en;q=0.9',
  Referer: 'https://www.threads.com/',
};

function decodeHtmlEntities(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#0?64;/g, '@')
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _;
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _;
    });
}

function decodeEscapedUrl(raw) {
  if (typeof raw !== 'string') return '';
  return decodeHtmlEntities(
    raw
      .replace(/\\u0026/gi, '&')
      .replace(/\\u0025/gi, '%')
      .replace(/\\u003d/gi, '=')
      .replace(/\\\//g, '/')
      .trim()
  );
}

function extractMetaContent(html, propertyName) {
  if (!html) return null;
  const escaped = propertyName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const r1 = new RegExp(
    `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']+)["']`,
    'i'
  );
  const r2 = new RegExp(
    `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escaped}["']`,
    'i'
  );
  const m = html.match(r1) || html.match(r2);
  return m ? decodeHtmlEntities(m[1]).trim() : null;
}

function parseThreadsPath(urlStr) {
  try {
    const u = new URL(urlStr);
    const pathname = u.pathname.replace(/\/+$/, '');
    const postMatch = pathname.match(/^\/@([^/]+)\/post\/([A-Za-z0-9_-]+)(?:\/.*)?$/);
    if (postMatch) {
      return {
        origin: u.origin,
        username: postMatch[1],
        shortcode: postMatch[2],
        cleanPostUrl: `${u.origin}/@${postMatch[1]}/post/${postMatch[2]}`,
        embedUrl: `${u.origin}/@${postMatch[1]}/post/${postMatch[2]}/embed`,
      };
    }
    const shortMatch = pathname.match(/^\/t\/([A-Za-z0-9_-]+)(?:\/.*)?$/);
    if (shortMatch) {
      return {
        origin: u.origin,
        username: null,
        shortcode: shortMatch[1],
        cleanPostUrl: `${u.origin}/t/${shortMatch[1]}`,
        embedUrl: `${u.origin}/t/${shortMatch[1]}/embed`,
      };
    }
    return {
      origin: u.origin,
      username: null,
      shortcode: null,
      cleanPostUrl: null,
      embedUrl: null,
    };
  } catch (_) {
    return {
      origin: 'https://www.threads.com',
      username: null,
      shortcode: null,
      cleanPostUrl: null,
      embedUrl: null,
    };
  }
}

function collectMatchingPostObjects(node, targetCode, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const item of node) {
      collectMatchingPostObjects(item, targetCode, out);
    }
    return out;
  }

  const looksLikePost =
    typeof node.code === 'string' &&
    (Array.isArray(node.video_versions) ||
      Array.isArray(node.carousel_media) ||
      Boolean(node.image_versions2) ||
      Boolean(node.caption) ||
      Boolean(node.text_post_app_info));

  if (looksLikePost) {
    if (!targetCode || node.code === targetCode) {
      out.push(node);
    }
  }

  for (const val of Object.values(node)) {
    if (val && typeof val === 'object') {
      collectMatchingPostObjects(val, targetCode, out);
    }
  }
  return out;
}

function normalizeVideoVersions(rawVersions) {
  if (!Array.isArray(rawVersions)) return [];
  const seen = new Set();
  const list = [];

  for (const v of rawVersions) {
    if (!v || typeof v.url !== 'string') continue;
    const url = decodeEscapedUrl(v.url);
    if (!url || !/^https?:\/\//i.test(url)) continue;
    if (seen.has(url)) continue;
    seen.add(url);

    const width = Number(v.width);
    const height = Number(v.height);
    const type = Number(v.type);
    list.push({
      url,
      width: Number.isFinite(width) && width > 0 ? width : null,
      height: Number.isFinite(height) && height > 0 ? height : null,
      type: Number.isFinite(type) ? type : 999,
    });
  }

  return list;
}

function extractVideosFromPostObject(post) {
  if (!post || typeof post !== 'object') {
    return { versions: [], thumbnail: null, durationSec: null };
  }

  let versions = normalizeVideoVersions(post.video_versions);
  let thumbnail = null;
  let durationSec =
    Number.isFinite(Number(post.video_duration)) && Number(post.video_duration) > 0
      ? Math.round(Number(post.video_duration) * 100) / 100
      : null;

  if (
    post.image_versions2 &&
    Array.isArray(post.image_versions2.candidates) &&
    post.image_versions2.candidates[0] &&
    typeof post.image_versions2.candidates[0].url === 'string'
  ) {
    thumbnail = decodeEscapedUrl(post.image_versions2.candidates[0].url);
  }

  // Carousel media fallback (post with multiple media items including video)
  if (versions.length === 0 && Array.isArray(post.carousel_media)) {
    for (const item of post.carousel_media) {
      const itemVersions = normalizeVideoVersions(item && item.video_versions);
      if (itemVersions.length > 0) {
        versions = itemVersions;
        if (
          !thumbnail &&
          item.image_versions2 &&
          Array.isArray(item.image_versions2.candidates) &&
          item.image_versions2.candidates[0] &&
          typeof item.image_versions2.candidates[0].url === 'string'
        ) {
          thumbnail = decodeEscapedUrl(item.image_versions2.candidates[0].url);
        }
        if (
          !durationSec &&
          Number.isFinite(Number(item.video_duration)) &&
          Number(item.video_duration) > 0
        ) {
          durationSec = Math.round(Number(item.video_duration) * 100) / 100;
        }
        break;
      }
    }
  }

  // Quoted / reposted post fallback if outer post has no video itself
  if (versions.length === 0 && post.text_post_app_info && post.text_post_app_info.share_info) {
    const shareInfo = post.text_post_app_info.share_info;
    const nested = shareInfo.quoted_post || shareInfo.reposted_post;
    if (nested) {
      const nestedExtracted = extractVideosFromPostObject(nested);
      if (nestedExtracted.versions.length > 0) {
        versions = nestedExtracted.versions;
        if (!thumbnail) thumbnail = nestedExtracted.thumbnail;
        if (!durationSec) durationSec = nestedExtracted.durationSec;
      }
    }
  }

  return { versions, thumbnail, durationSec };
}

function parseSsrPostFromHtml(html, targetCode) {
  const scriptRegex = /<script[^>]*type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  const matchedPosts = [];

  while ((match = scriptRegex.exec(html)) !== null) {
    const raw = match[1];
    if (!raw) continue;
    if (targetCode && !raw.includes(targetCode)) continue;
    if (!raw.includes('video_versions') && !raw.includes('carousel_media') && !raw.includes('caption')) {
      continue;
    }

    try {
      const parsed = JSON.parse(raw);
      collectMatchingPostObjects(parsed, targetCode, matchedPosts);
    } catch (_) {
      // Ignore non-JSON script blocks
    }
  }

  if (matchedPosts.length === 0) return null;

  // Prefer a matched post that actually contains video versions
  for (const post of matchedPosts) {
    const extracted = extractVideosFromPostObject(post);
    if (extracted.versions.length > 0) {
      return { post, ...extracted };
    }
  }

  // Post exists on Threads, but has no video (e.g. text/image-only post)
  const firstPost = matchedPosts[0];
  return {
    post: firstPost,
    versions: [],
    thumbnail:
      firstPost.image_versions2 &&
      Array.isArray(firstPost.image_versions2.candidates) &&
      firstPost.image_versions2.candidates[0]
        ? decodeEscapedUrl(firstPost.image_versions2.candidates[0].url)
        : null,
    durationSec: null,
  };
}

function parseEmbedHtml(html) {
  if (!html) return { versions: [], thumbnail: null, title: null };
  const versions = [];
  const seen = new Set();

  const videoSrcRegex = /<(?:source|video)[^>]+src=["']([^"']+)["']/gi;
  let m;
  while ((m = videoSrcRegex.exec(html)) !== null) {
    const url = decodeEscapedUrl(m[1]);
    if (url && /^https?:\/\//i.test(url) && !seen.has(url)) {
      seen.add(url);
      versions.push({ url, width: null, height: null, type: 101 });
    }
  }

  const posterMatch = html.match(/<video[^>]+poster=["']([^"']+)["']/i);
  const thumbnail = posterMatch ? decodeEscapedUrl(posterMatch[1]) : extractMetaContent(html, 'og:image');
  const title = extractMetaContent(html, 'og:description') || extractMetaContent(html, 'og:title');

  return { versions, thumbnail, title };
}

function parseMetaOrRegexFallback(html) {
  if (!html) return [];
  const versions = [];
  const seen = new Set();

  for (const prop of ['og:video:secure_url', 'og:video', 'og:video:url']) {
    const val = extractMetaContent(html, prop);
    if (val && /^https?:\/\//i.test(val) && !seen.has(val)) {
      seen.add(val);
      versions.push({ url: val, width: null, height: null, type: 101 });
    }
  }

  if (versions.length === 0) {
    const vvRegex = /"video_versions"\s*:\s*\[([\s\S]*?)\]/g;
    let m;
    while ((m = vvRegex.exec(html)) !== null) {
      const urlRegex = /"url"\s*:\s*"([^"]+)"/g;
      let um;
      while ((um = urlRegex.exec(m[1])) !== null) {
        const url = decodeEscapedUrl(um[1]);
        if (url && /^https?:\/\//i.test(url) && !seen.has(url)) {
          seen.add(url);
          versions.push({ url, width: null, height: null, type: 101 });
        }
      }
      if (versions.length > 0) break;
    }
  }

  return versions;
}

function selectVideoVersion(versions, quality = 'best') {
  if (!Array.isArray(versions) || versions.length === 0) return null;
  if (versions.length === 1) return versions[0];

  const sortedDesc = [...versions].sort((a, b) => {
    const hDiff = (b.height || 0) - (a.height || 0);
    if (hDiff !== 0) return hDiff;
    const wDiff = (b.width || 0) - (a.width || 0);
    if (wDiff !== 0) return wDiff;
    return (a.type || 999) - (b.type || 999);
  });

  const targetHeight = Number(quality);
  if (!Number.isFinite(targetHeight) || targetHeight <= 0) {
    return sortedDesc[0];
  }

  const withinCap = sortedDesc.filter((v) => v.height && v.height <= targetHeight);
  if (withinCap.length > 0) {
    return withinCap[0];
  }

  // If all variants are higher than requested cap (or lack height), return smallest available
  const withHeight = sortedDesc.filter((v) => v.height);
  if (withHeight.length > 0) {
    return withHeight[withHeight.length - 1];
  }

  return sortedDesc[0];
}

function buildTitle(post, html, username, shortcode) {
  const captionText =
    post && post.caption && typeof post.caption.text === 'string'
      ? post.caption.text.trim()
      : '';
  if (captionText) {
    return captionText.replace(/\s+/g, ' ').slice(0, 140);
  }

  const ogDesc = extractMetaContent(html, 'og:description');
  if (ogDesc) {
    return ogDesc.replace(/\s+/g, ' ').slice(0, 140);
  }

  const ogTitle = extractMetaContent(html, 'og:title');
  if (ogTitle) {
    return ogTitle.replace(/\s+/g, ' ').slice(0, 140);
  }

  if (username && shortcode) {
    return `Threads @${username} ${shortcode}`;
  }
  return shortcode ? `Threads ${shortcode}` : 'Threads Video';
}

function sanitizeWindowsFilename(name, maxLen = 80) {
  const cleaned = String(name || 'Threads Video')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '');

  const clipped = cleaned.slice(0, maxLen).trim().replace(/[. ]+$/g, '');
  return clipped || 'Threads Video';
}

async function fetchHtml(url, signal) {
  const timeoutSignal = AbortSignal.timeout(20000);
  const combinedSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;

  const res = await fetch(url, {
    headers: BROWSER_HEADERS,
    redirect: 'follow',
    signal: combinedSignal,
  });

  const html = await res.text();
  return { status: res.status, finalUrl: res.url || url, html };
}

async function extractThreadsVideo(inputUrl, { signal, quality = 'best' } = {}) {
  const first = await fetchHtml(inputUrl, signal);
  if (first.status === 404) {
    throw new Error('Video Threads không tồn tại hoặc đã bị xóa.');
  }
  if (first.status >= 400) {
    throw new Error(`Không thể truy cập bài viết Threads (HTTP ${first.status}).`);
  }

  const pathInfo = parseThreadsPath(first.finalUrl);
  let html = first.html;
  let ssr = parseSsrPostFromHtml(html, pathInfo.shortcode);

  // If URL had /media or query params and SSR didn't include video_versions, retry canonical clean post URL
  if ((!ssr || ssr.versions.length === 0) && pathInfo.cleanPostUrl && pathInfo.cleanPostUrl !== first.finalUrl) {
    try {
      const cleanRes = await fetchHtml(pathInfo.cleanPostUrl, signal);
      if (cleanRes.status >= 200 && cleanRes.status < 400 && cleanRes.html) {
        const cleanSsr = parseSsrPostFromHtml(cleanRes.html, pathInfo.shortcode);
        if (cleanSsr && (cleanSsr.versions.length > 0 || !ssr)) {
          ssr = cleanSsr;
          html = cleanRes.html;
        }
      }
    } catch (err) {
      if (signal && signal.aborted) throw err;
    }
  }

  let versions = ssr ? ssr.versions : [];
  let thumbnail = (ssr && ssr.thumbnail) || extractMetaContent(html, 'og:image') || null;
  let durationSec = (ssr && ssr.durationSec) || null;
  let embedTitle = null;

  // Fallback to /embed page if main page didn't expose video_versions
  if (versions.length === 0 && pathInfo.embedUrl) {
    try {
      const embedRes = await fetchHtml(pathInfo.embedUrl, signal);
      if (embedRes.status >= 200 && embedRes.status < 400 && embedRes.html) {
        const embedData = parseEmbedHtml(embedRes.html);
        if (embedData.versions.length > 0) {
          versions = embedData.versions;
          if (!thumbnail && embedData.thumbnail) thumbnail = embedData.thumbnail;
          if (embedData.title) embedTitle = embedData.title;
        }
      }
    } catch (err) {
      if (signal && signal.aborted) throw err;
    }
  }

  // Last-resort HTML meta / regex fallback
  if (versions.length === 0) {
    versions = parseMetaOrRegexFallback(html);
  }

  if (versions.length === 0) {
    if (ssr && ssr.post) {
      throw new Error(
        'Không tìm thấy luồng video trong bài viết Threads này (có thể bài viết chỉ chứa ảnh hoặc văn bản).'
      );
    }
    if (
      html.includes('Not all who wander are lost') ||
      html.includes("The link's not working") ||
      html.includes('The link’s not working')
    ) {
      throw new Error('Video Threads không tồn tại, đã bị xóa hoặc đường dẫn không hợp lệ.');
    }
    throw new Error(
      'Không tìm thấy luồng video trong đường dẫn Threads này (có thể bài viết không chứa video hoặc ở chế độ riêng tư).'
    );
  }

  const selected = selectVideoVersion(versions, quality);
  const username =
    (ssr && ssr.post && ssr.post.user && ssr.post.user.username) || pathInfo.username || null;
  const shortcode = (ssr && ssr.post && ssr.post.code) || pathInfo.shortcode || 'threads';
  const title = buildTitle(ssr && ssr.post, html, username, shortcode) || embedTitle || `Threads ${shortcode}`;

  return {
    canonicalUrl: pathInfo.cleanPostUrl || first.finalUrl,
    shortcode,
    username,
    title,
    thumbnail,
    durationSec,
    selected,
    versions,
  };
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return null;
  const units = ['B', 'KiB', 'MiB', 'GiB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx === 0 ? 0 : 2)}${units[idx]}`;
}

function formatSpeed(bytesPerSec) {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return null;
  const formatted = formatBytes(bytesPerSec);
  return formatted ? `${formatted}/s` : null;
}

function formatEta(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  const sec = Math.round(seconds);
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

async function downloadThreadsStream({ videoUrl, destPath, signal, onProgress }) {
  const res = await fetch(videoUrl, {
    headers: MEDIA_HEADERS,
    redirect: 'follow',
    signal,
  });

  if (!res.ok || !res.body) {
    throw new Error(`Máy chủ video Threads trả về lỗi HTTP ${res.status}.`);
  }

  const contentLengthHeader = res.headers.get('content-length');
  const totalBytes = contentLengthHeader ? Number(contentLengthHeader) : 0;
  const totalSizeText = totalBytes > 0 ? formatBytes(totalBytes) : null;

  const nodeReadable = Readable.fromWeb(res.body);
  const writeStream = fs.createWriteStream(destPath);

  const startedAt = Date.now();
  let downloadedBytes = 0;
  let lastEmitAt = 0;

  return new Promise((resolve, reject) => {
    let settled = false;

    const cleanupOnFail = (err) => {
      if (settled) return;
      settled = true;
      try {
        nodeReadable.destroy();
      } catch (_) {}
      try {
        writeStream.destroy();
      } catch (_) {}
      try {
        if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
      } catch (_) {}
      reject(err);
    };

    const onAbort = () => {
      const abortErr = new Error('Đã hủy tải video theo yêu cầu.');
      abortErr.name = 'AbortError';
      cleanupOnFail(abortErr);
    };

    if (signal) {
      if (signal.aborted) {
        return onAbort();
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    nodeReadable.on('data', (chunk) => {
      downloadedBytes += chunk.length;
      const now = Date.now();
      if (typeof onProgress === 'function' && now - lastEmitAt >= 200) {
        lastEmitAt = now;
        const elapsedSec = Math.max((now - startedAt) / 1000, 0.05);
        const speedBps = downloadedBytes / elapsedSec;
        const percent =
          totalBytes > 0
            ? Math.min(99.9, Math.round((downloadedBytes / totalBytes) * 1000) / 10)
            : 0;
        const eta =
          totalBytes > 0 && speedBps > 0 ? formatEta((totalBytes - downloadedBytes) / speedBps) : null;

        onProgress({
          percent,
          speed: formatSpeed(speedBps),
          eta,
          totalSizeText: totalSizeText || formatBytes(downloadedBytes),
        });
      }
    });

    nodeReadable.on('error', cleanupOnFail);
    writeStream.on('error', cleanupOnFail);

    writeStream.on('finish', () => {
      if (settled) return;
      settled = true;
      if (signal) signal.removeEventListener('abort', onAbort);
      const elapsedSec = Math.max((Date.now() - startedAt) / 1000, 0.05);
      const speedBps = downloadedBytes / elapsedSec;
      if (typeof onProgress === 'function') {
        onProgress({
          percent: 100,
          speed: formatSpeed(speedBps),
          eta: '00:00',
          totalSizeText: totalSizeText || formatBytes(downloadedBytes),
        });
      }
      resolve({ bytes: downloadedBytes, totalBytes });
    });

    nodeReadable.pipe(writeStream);
  });
}

module.exports = {
  extractThreadsVideo,
  downloadThreadsStream,
  selectVideoVersion,
  sanitizeWindowsFilename,
};
