#!/usr/bin/env node
// 零依赖静态站生成器。
// 输入只有两份由流水线产出的数据：employees.json（来自产品自己的员工档案）与 media.json（来自真实录制的演示片）。
// 加一位员工 / 换一版演示片，只改数据，不改模板。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(root, 'src');
const publicDir = path.join(root, 'public');
const dist = path.join(root, 'dist');
const base = (process.env.BASE_PATH ?? '').replace(/\/$/, '');
const siteUrl = (process.env.SITE_URL || 'https://xiangsxuan2.github.io').replace(/\/$/, '');

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const employees = readJson(path.join(src, 'data', 'employees.json'));
const readyEmployees = employees.filter((employee) => employee.readiness === 'ready');
const readyCount = readyEmployees.length;
const plannedCount = employees.length - readyCount;
const readyNames = (sep = '、') => readyEmployees.map((employee) => employee.shortName).join(sep);
const media = readJson(path.join(src, 'data', 'media.json'));

// 产品级真实数字（岗位 / 在岗 / 语言 / 条款）由 showcase 的 export-product 导出。
// 没有这份文件时降级为只显示员工档案里能算出来的两个数，页面不崩。
const productPath = path.join(src, 'data', 'product.json');
const product = fs.existsSync(productPath) ? readJson(productPath) : null;
const stats = {
  roles: product?.roleCount ?? employees.length,
  ready: product?.readyCount ?? readyCount,
  languages: product?.languageCount ?? null,
  clauses: product?.clauseCount ?? null,
};
const releasePath = path.join(src, 'data', 'release.json');
const release = fs.existsSync(releasePath) ? readJson(releasePath) : null;
const releasesUrl = 'https://github.com/xiangsxuan2/ForeignTradeWebsite/releases';
const downloadUrl = release
  ? `${releasesUrl}/download/${encodeURIComponent(release.tag)}/${encodeURIComponent(release.asset)}`
  : releasesUrl;
const checksumUrl = release
  ? `${releasesUrl}/download/${encodeURIComponent(release.tag)}/SHA256SUMS.txt`
  : releasesUrl;

const url = (value) => `${base}${value}`;
const absoluteUrl = (value) => `${siteUrl}${url(value)}`;
const esc = (value = '') =>
  String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

const xmlEsc = (value = '') =>
  String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[char]));

const clipText = (value = '', max = 160) => {
  const text = String(value).replace(/\s+/g, ' ').trim();
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
};

const beijingTime = (iso) => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const shifted = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  const pad = (value) => String(value).padStart(2, '0');
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())} ${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}（北京时间）`;
};

function isUtcTime(value) {
  return typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value) &&
    !Number.isNaN(Date.parse(value));
}

function isHttpsUrl(value) {
  if (typeof value !== 'string' || value.length === 0) return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

// 商业雷达：官网只读产品仓库导出的 radar.json，不复制来源、去重、翻译或 7 天规则。
function loadRadar(file) {
  if (!fs.existsSync(file)) {
    throw new Error(`缺少 ${path.relative(root, file)}：需要产品仓库先导出雷达数据`);
  }

  let data;
  try {
    data = readJson(file);
  } catch (error) {
    throw new Error(`radar.json 不是有效 JSON：${error.message}`);
  }

  const errors = validateRadar(data);
  if (errors.length > 0) throw new Error(`radar.json 不符合契约：\n - ${errors.join('\n - ')}`);
  return data;
}

function validateRadar(data) {
  const errors = [];
  if (!data || typeof data !== 'object' || Array.isArray(data)) return ['根节点必须是对象'];

  if (data.schemaVersion !== 1) errors.push('schemaVersion 必须是 1');
  if (!isUtcTime(data.generatedAt)) errors.push('generatedAt 必须是 UTC ISO 时间');

  const report = data.scanReport;
  if (!report || typeof report !== 'object' || Array.isArray(report)) {
    errors.push('缺少 scanReport');
  } else {
    for (const key of ['attempted', 'succeeded', 'failed', 'itemsAdded', 'itemsTotal']) {
      if (!Number.isInteger(report[key]) || report[key] < 0) errors.push(`scanReport.${key} 必须是非负整数`);
    }
    if (Number.isInteger(report.attempted) &&
        Number.isInteger(report.succeeded) &&
        Number.isInteger(report.failed) &&
        report.attempted !== report.succeeded + report.failed) {
      errors.push('scanReport.attempted 必须等于 succeeded + failed');
    }
  }

  const categories = Array.isArray(data.categories) ? data.categories : null;
  if (!categories || categories.length === 0) errors.push('categories 必须是非空数组');
  const categoryIds = new Set();
  for (const [index, category] of (categories ?? []).entries()) {
    const label = `categories[${index}]`;
    if (!category || typeof category !== 'object' || Array.isArray(category)) {
      errors.push(`${label} 必须是对象`);
      continue;
    }
    if (typeof category.id !== 'string' || category.id.trim().length === 0) errors.push(`${label}.id 不能为空`);
    else if (categoryIds.has(category.id)) errors.push(`${label}.id 重复`);
    else categoryIds.add(category.id);
    if (typeof category.name !== 'string' || category.name.trim().length === 0) errors.push(`${label}.name 不能为空`);
  }

  const sources = new Map();
  const sourceList = Array.isArray(data.sources) ? data.sources : null;
  if (!sourceList || sourceList.length === 0) errors.push('sources 必须是非空数组');
  for (const [index, source] of (sourceList ?? []).entries()) {
    const label = `sources[${index}]`;
    if (!source || typeof source !== 'object' || Array.isArray(source)) {
      errors.push(`${label} 必须是对象`);
      continue;
    }
    if (typeof source.id !== 'string' || source.id.trim().length === 0) errors.push(`${label}.id 不能为空`);
    else if (sources.has(source.id)) errors.push(`${label}.id 重复`);
    else sources.set(source.id, source);
    if (typeof source.name !== 'string' || source.name.trim().length === 0) errors.push(`${label}.name 不能为空`);
    if (typeof source.categoryId !== 'string' || source.categoryId.trim().length === 0) {
      errors.push(`${label}.categoryId 不能为空`);
    } else if (!categoryIds.has(source.categoryId)) {
      errors.push(`${label}.categoryId 不存在`);
    }
    if (!isHttpsUrl(source.siteUrl)) errors.push(`${label}.siteUrl 必须是 HTTPS 地址`);
  }

  const items = Array.isArray(data.items) ? data.items : null;
  if (!items) errors.push('items 必须是数组');
  const itemIds = new Set();
  for (const [index, item] of (items ?? []).entries()) {
    const label = `items[${index}]`;
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      errors.push(`${label} 必须是对象`);
      continue;
    }
    if (typeof item.id !== 'string' || !/^[0-9a-f]{16}$/.test(item.id)) {
      errors.push(`${label}.id 必须是 16 位小写十六进制`);
    } else if (itemIds.has(item.id)) {
      errors.push(`${label}.id 重复`);
    } else {
      itemIds.add(item.id);
    }

    if (typeof item.sourceId !== 'string' || !sources.has(item.sourceId)) errors.push(`${label}.sourceId 不存在`);
    if (typeof item.categoryId !== 'string' || !categoryIds.has(item.categoryId)) {
      errors.push(`${label}.categoryId 不存在`);
    }
    const source = sources.get(item.sourceId);
    if (source && typeof item.categoryId === 'string' && source.categoryId && source.categoryId !== item.categoryId) {
      errors.push(`${label}.categoryId 与来源不一致`);
    }

    if (typeof item.title !== 'string' || item.title.trim().length === 0 || item.title.length > 200) {
      errors.push(`${label}.title 为空或超过 200 字`);
    }
    if (item.titleZh !== null && (typeof item.titleZh !== 'string' || item.titleZh.trim().length === 0)) {
      errors.push(`${label}.titleZh 只能为 null 或非空字符串`);
    }
    if (typeof item.summary !== 'string' || item.summary.length > 600) {
      errors.push(`${label}.summary 必须是字符串且不超过 600 字符`);
    }
    if (item.summaryZh !== undefined && item.summaryZh !== null &&
        (typeof item.summaryZh !== 'string' || item.summaryZh.trim().length === 0 || item.summaryZh.length > 600)) {
      errors.push(`${label}.summaryZh 只能为 null 或不超过 600 字符的非空字符串`);
    }
    if (!isHttpsUrl(item.url)) errors.push(`${label}.url 必须是 HTTPS 地址`);
    if (item.publishedAt !== null && !isUtcTime(item.publishedAt)) {
      errors.push(`${label}.publishedAt 必须是 UTC ISO 时间或 null`);
    }
    if (!isUtcTime(item.firstSeenAt)) errors.push(`${label}.firstSeenAt 必须是 UTC ISO 时间`);
  }

  if (report && Number.isInteger(report.itemsTotal) && items && report.itemsTotal !== items.length) {
    errors.push('scanReport.itemsTotal 与 items 数量不一致');
  }

  return errors;
}

const radar = loadRadar(path.join(src, 'data', 'radar.json'));
const radarSources = new Map(radar.sources.map((source) => [source.id, source]));
const radarCategories = new Map(radar.categories.map((category) => [category.id, category]));
const radarItemsByCategory = new Map(
  radar.categories.map((category) => [category.id, radar.items.filter((item) => item.categoryId === category.id)]),
);

const fmtDuration = (ms) => {
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};
const fmtBytes = (bytes) => (bytes / 1024 / 1024).toFixed(2) + ' MB';
const fmtDate = (iso) => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const videoOf = (employeeId) => media.videos.find((video) => video.employee === employeeId) ?? null;

// 首页宣传片：程序首页里播的那一支。由 showcase 的 film 步骤用程序自己的绘制代码逐帧渲染，
// 所以它既不是录屏，也不是另做一套官网素材。
const filmVideo = () => media.videos.find((video) => video.kind === 'film') ?? null;

// 站上只放宣传片与员工演示；团队总篇（kind: overview）不再发布，旧清单里残留的也不展示。
const siteVideos = media.videos.filter((video) => video.kind !== 'overview');

const videoOwnerName = (video) =>
  employees.find((candidate) => candidate.id === video.employee)?.name ??
  (video.kind === 'film' ? '宣传片' : video.kind === 'overview' ? '团队总篇' : video.employee || '演示');

const videoHref = (video) => {
  const employee = employees.find((candidate) => candidate.id === video.employee);
  if (employee) return url(`/employees/${employee.id}.html#demo`);
  return url(video.kind === 'film' ? '/#film' : '/#overview');
};

const shortHash = (value) => (value ? `${value.slice(0, 12)}…${value.slice(-8)}` : '—');

function downloadButtons({ primary = '下载 Windows 版', secondary = true } = {}) {
  if (!release) return '';
  return `<div class="cta-row">
    <a class="btn primary" href="${downloadUrl}">${esc(primary)} <span class="btn-meta">${fmtBytes(release.bytes)}</span></a>
    ${secondary ? `<a class="btn ghost" href="${url('/download/')}">版本与校验</a>` : ''}
    <span class="dim small">v${esc(release.version)} · ${esc(release.requirements?.[0] ?? 'Windows 10 / 11')}</span>
  </div>`;
}

function downloadPanel() {
  if (!release) {
    return `<div class="callout"><strong>还没有可下载的安装包。</strong>等第一个 Windows 版本打出来，这里会给出安装包与校验值。</div>`;
  }
  const highlights = (release.highlights ?? []).map((item) => `<li>${esc(item)}</li>`).join('');
  return `<div class="download-panel">
  <div class="download-main">
    <img class="download-icon" src="${url('/app-icon.png')}" alt="外贸通图标" width="72" height="72" />
    <div>
      <div class="chip-row" style="margin-bottom:10px">
        <span class="badge ready">v${esc(release.version)}</span>
        <span class="badge">${esc(release.requirements?.[0] ?? 'Windows 10 / 11')}</span>
        <span class="badge">${fmtBytes(release.bytes)}</span>
      </div>
      <h3 style="margin:0 0 6px">外贸通 · Windows 桌面版</h3>
      <p class="muted small" style="margin:0">装到当前用户目录，不需要管理员权限；程序自带 .NET 运行时，下载完直接运行。第一次使用填自己的 API Key，或先用回放模式把四条业务线走一遍。</p>
    </div>
  </div>
  <div class="download-side">
    <a class="btn primary block" href="${downloadUrl}">下载安装包</a>
    <p class="dim small" style="margin:10px 0 0">SHA-256 <span class="mono">${esc(shortHash(release.sha256))}</span><br /><a href="${checksumUrl}" style="color:var(--accent)">查看完整校验值</a> · <a href="${releasesUrl}" style="color:var(--accent)">全部版本</a></p>
  </div>
</div>
${highlights ? `<ul class="check-list download-highlights">${highlights}</ul>` : ''}`;
}

function readTranscript(video) {
  if (!video?.captions) return [];
  const file = path.join(publicDir, video.captions.path.replace(/^\/+/, ''));
  if (!fs.existsSync(file)) return [];
  const text = fs.readFileSync(file, 'utf8');
  return text
    .split(/\r?\n\r?\n/)
    .slice(1)
    .map((block) => block.split(/\r?\n/).filter(Boolean))
    .filter((lines) => lines.length >= 2)
    .map((lines) => ({ time: lines[0], text: lines.slice(1).join(' ') }));
}

const layout = ({ title, description, active = '', canonical = '', jsonLd = '', body }) => `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}" />
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="${esc(description)}" />
${canonical ? `<link rel="canonical" href="${esc(canonical)}" />` : ''}
<link rel="stylesheet" href="${url('/styles.css')}" />
${jsonLd ? `<script type="application/ld+json">${jsonLd}</script>` : ''}
</head>
<body>
<header class="site-header">
  <div class="wrap">
    <a class="brand" href="${url('/')}"><span class="dot"></span>外贸通 · AI 工作员工</a>
    <nav class="nav">
      <a href="${url('/')}"${active === 'home' ? ' style="color:var(--fg)"' : ''}>首页</a>
      <a href="${url('/employees/')}"${active === 'employees' ? ' style="color:var(--fg)"' : ''}>员工</a>
      <a href="${url('/radar/')}"${active === 'radar' ? ' style="color:var(--fg)"' : ''}>商业雷达</a>
      <a href="${url('/changelog')}"${active === 'changelog' ? ' style="color:var(--fg)"' : ''}>更新记录</a>
      <a class="nav-download" href="${url('/download/')}"${active === 'download' ? ' style="color:var(--fg)"' : ''}>下载</a>
    </nav>
  </div>
</header>
<main>
${body}
</main>
<footer class="site-footer">
  <div class="wrap">
    <div>外贸通 · AI 工作员工　员工演示由真实界面逐帧录制；首页宣传片由程序同一份绘制代码渲染，不含摆拍　<a href="${url('/download/')}" style="color:var(--accent)">下载 Windows 版</a></div>
    <div>代码 <span class="mono">${esc(media.appCommit)}</span> · 规则语料 ${esc(media.rulesVersion || '—')} · 生成于 ${esc(fmtDate(media.generatedAt))}</div>
  </div>
</footer>
</body>
</html>`;

function badge(employee) {
  return employee.readiness === 'ready'
    ? '<span class="badge ready">在岗</span>'
    : `<span class="badge planned">${esc(employee.launchNote || '规划中')}</span>`;
}

function avatar(employee, extraClass = '') {
  const initials = employee.shortName || employee.name.slice(0, 1);
  return `<div class="avatar ${extraClass}" style="background:${esc(employee.accentColor)}">${esc(initials)}</div>`;
}

function employeeCard(employee, { play = true } = {}) {
  const video = videoOf(employee.id);
  const planned = employee.readiness !== 'ready';
  const href = url(`/employees/${employee.id}.html`);
  const head = `
  ${avatar(employee)}
  <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
    <h3 style="margin:0">${esc(employee.name)}</h3>
    ${badge(employee)}
  </div>
  <p class="muted small" style="margin:6px 0 10px">${esc(employee.role)}</p>
  <p class="small" style="margin:0;color:var(--fg);opacity:.86">${esc(employee.tagline)}</p>
  <p class="dim small" style="margin:12px 0 0">${esc(employee.businessLabel)}</p>`;

  // 没有片子（或列表页只要简介）时整张卡是一个链接，避免链接里套按钮。
  if (!video || !play) {
    return `<a class="employee-card${planned ? ' planned' : ''}" href="${href}">
  ${head}
  ${video ? `<p class="dim small" style="margin:8px 0 0">演示 ${fmtDuration(video.durationMs)}</p>` : ''}
</a>`;
  }

  // 有片子：封面就是唯一的播放入口，点了在首页弹层里就地播；简历是另一个链接。
  return `<article class="employee-card with-video">
  ${head}
  <button class="card-play" type="button"
    data-play-video
    data-title="${esc(video.title)}"
    data-duration="${fmtDuration(video.durationMs)}"
    data-poster="${url(video.poster.path)}"
    data-mp4="${url(video.mp4.path)}"
    data-webm="${video.webm ? url(video.webm.path) : ''}"
    data-captions="${video.captions ? url(video.captions.path) : ''}"
    data-resume="${href}">
    <img src="${url(video.poster.path)}" alt="${esc(video.title)}" loading="lazy" />
    <span class="play-badge" aria-hidden="true">▶</span>
    <span class="play-label">播放演示 · ${fmtDuration(video.durationMs)}</span>
  </button>
  <a class="resume-link" href="${href}">看这位员工的完整简历 →</a>
</article>`;
}

function videoBlock(video, employee, anchor = '') {
  if (!video) {
    return `<div class="callout"><strong>规划中。</strong>${esc(employee.launchNote || '这个岗位还没开工，暂时没有演示片')}。已就绪员工的做法是"一个业务跑通再上，不为占位造空壳"。</div>`;
  }

  const sources = [
    video.webm ? `<source src="${url(video.webm.path)}" type="video/webm" />` : '',
    `<source src="${url(video.mp4.path)}" type="video/mp4" />`,
    video.captions ? `<track kind="captions" src="${url(video.captions.path)}" srclang="zh" label="中文字幕" default />` : '',
  ]
    .filter(Boolean)
    .join('\n      ');

  const isFilm = video.kind === 'film';
  const playLabel = isFilm ? '播放宣传片' : '播放演示';

  return `<div class="video-shell"${anchor ? ` id="${anchor}"` : ''} data-showcase-video>
  <div class="video-frame">
  <video controls muted loop playsinline preload="none" poster="${url(video.poster.path)}">
      ${sources}
  </video>
  <div class="video-poster">
    <img src="${url(video.poster.path)}" alt="${esc(video.title)}" />
    <button class="video-play" type="button" data-play>
      <span class="ring">▶</span>
      <span class="label">${playLabel} · ${fmtDuration(video.durationMs)}</span>
    </button>
  </div>
  </div>
  <div class="video-meta">
    <span>${esc(video.title)}</span>
    <span>${fmtDuration(video.durationMs)} · ${video.width}×${video.height} · ${video.fps}fps</span>
    <span>${isFilm ? '程序同源绘制 · 不是录屏' : `真实模型调用 ${video.aiCalls} 次`}</span>
    <span class="mono">代码 ${esc(video.appCommit)}</span>
    <span>规则语料 ${esc(video.rulesVersion || '—')}</span>
    <span>${isFilm ? '绘制代码' : '脚本'} <span class="mono">${esc(video.storyboardHash)}</span></span>
  </div>
</div>`;
}

const script = `<script>
(() => {
  document.querySelectorAll('[data-showcase-video]').forEach((shell) => {
    const video = shell.querySelector('video');
    const play = shell.querySelector('[data-play]');
    play?.addEventListener('click', () => {
      shell.classList.add('playing');
      video.currentTime = 0;
      video.play();
    });
    video.addEventListener('ended', () => video.pause());
  });

  const dialog = document.querySelector('[data-video-dialog]');
  if (!dialog) return;

  const player = dialog.querySelector('video');
  const caption = dialog.querySelector('[data-dialog-caption]');
  const resume = dialog.querySelector('[data-dialog-resume]');
  let lastTrigger = null;

  const close = () => dialog.close();
  dialog.querySelector('[data-dialog-close]')?.addEventListener('click', close);
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) close();
  });
  dialog.addEventListener('close', () => {
    player.pause();
    player.removeAttribute('poster');
    player.innerHTML = '';
    player.load();
    lastTrigger?.focus();
  });

  document.querySelectorAll('[data-play-video]').forEach((trigger) => {
    trigger.addEventListener('click', () => {
      // 老浏览器没有 <dialog>：退回简历页的演示锚点，仍然一步到播放器。
      if (typeof dialog.showModal !== 'function') {
        location.href = trigger.dataset.resume;
        return;
      }

      lastTrigger = trigger;
      const data = trigger.dataset;
      player.innerHTML = '';

      if (data.captions) {
        const track = document.createElement('track');
        track.kind = 'captions';
        track.label = '中文字幕';
        track.srclang = 'zh';
        track.src = data.captions;
        track.default = true;
        player.append(track);
      }
      if (data.webm) {
        const source = document.createElement('source');
        source.src = data.webm;
        source.type = 'video/webm';
        player.append(source);
      }
      const mp4 = document.createElement('source');
      mp4.src = data.mp4;
      mp4.type = 'video/mp4';
      player.append(mp4);

      player.poster = data.poster || '';
      caption.textContent = data.title + ' · ' + data.duration;
      resume.href = data.resume;
      dialog.showModal();
      player.load();
      player.play().catch(() => {});
    });
  });
})();
</script>`;

function sectionHead(title, note) {
  return `<div class="section-head"><h2>${title}</h2>${note ? `<p>${note}</p>` : ''}</div>`;
}

function statTile(value, label, hint) {
  return `<div class="stat">
    <div class="value mono">${esc(String(value))}</div>
    <div class="label">${esc(label)}</div>
    <div class="hint">${esc(hint)}</div>
  </div>`;
}

/** 全局首页顶部的真实数字：岗位 / 在岗 / 语言 / 条款，全部来自产品导出，不手写。 */
function statRow() {
  const tiles = [
    statTile(stats.ready, '位在岗', '今天就有的团队'),
    statTile(stats.roles, '个岗位', '能力写在档案里'),
  ];
  if (stats.languages) tiles.push(statTile(stats.languages, '种语言', '本地识别，不靠模型'));
  if (stats.clauses) tiles.push(statTile(stats.clauses, '条条款', '每条风险都挂到原文'));
  return `<div class="hero-stats">${tiles.join('')}</div>`;
}

/** 首页的就地播放器：点员工卡封面在弹层里播，不跳页、不滚动。 */
function videoDialog() {
  return `<dialog class="video-dialog" data-video-dialog aria-label="演示播放">
  <div class="dialog-inner">
    <button class="dialog-close" type="button" data-dialog-close aria-label="关闭播放器">✕</button>
    <video controls playsinline preload="none"></video>
    <div class="dialog-bar">
      <span data-dialog-caption></span>
      <a data-dialog-resume href="#">看完整简历 →</a>
    </div>
  </div>
</dialog>`;
}

function homePage() {
  const ready = readyEmployees;
  const planned = employees.filter((employee) => employee.readiness !== 'ready');
  const film = filmVideo();
  // 首页第一屏给程序里的那支宣传片；没有它就退回合规员工的演示，页面不会空着。
  const heroVideo = film ?? videoOf('compliance') ?? siteVideos[0] ?? null;
  const heroOwner = employees.find((employee) => employee.id === heroVideo?.employee) ?? ready[0];
  const recent = [...siteVideos].sort((a, b) => (a.generatedAt < b.generatedAt ? 1 : -1)).slice(0, 4);

  const body = `
<section class="wrap hero">
  <span class="eyebrow">AI 员工平台 · 在岗 ${readyCount} 位 / 排队 ${plannedCount} 位</span>
  <h1>${esc(String(stats.roles))} 个 AI 岗位，<br />${esc(String(stats.ready))} 位今天就能上班</h1>
  <p class="lead">未来企业不只有传统员工，还有一支随时待命的 AI 员工团队。外贸通把岗位写成档案：选一个岗位、把数据交给它，它就在自己的工作台上把活干完，把依据和留痕留下，最后一步永远由你拍板。</p>
  ${statRow()}
  ${downloadButtons()}
  ${videoBlock(heroVideo, heroOwner, 'film')}
  <p class="dim small" style="margin-top:14px">${
    film
      ? `上面这支就是程序首页播放的宣传片 ${fmtDuration(film.durationMs)}：启动动效开场，${readyCount} 位在岗员工、${readyNames(' / ')} 的关键画面，以及 ${stats.roles} 个岗位的岗位墙。画面来自程序里的同一份绘制代码（<span class="mono">BrandFilm.cs</span>），逐帧渲染，不是剪辑，也不是摆拍。`
      : '上面是合规员工的演示：真实界面逐帧录制，没有摆拍。'
  }</p>
</section>

<section class="section wrap">
  ${sectionHead('像招聘一样，把岗位组起来', '不是插件商店：每个岗位先写成档案，再决定要不要入职')}
  <div class="grid cols-3">
    <div class="card">
      <h3>① 从人才市场挑岗位</h3>
      <p class="muted small">${esc(String(stats.roles))} 个岗位都写成档案：职责、能力、交付物、红线、边界。选岗位像招聘，不是挑插件。</p>
    </div>
    <div class="card">
      <h3>② 入职后有自己的工作台</h3>
      <p class="muted small">${readyNames()}已经到岗。一个工作台只做一件事，每一步都能回放。</p>
    </div>
    <div class="card">
      <h3>③ 结果与留痕留在员工中心</h3>
      <p class="muted small">每次运行、每条判断、每个你拍板的动作都留痕；辞职、重新入职都不丢历史。</p>
    </div>
  </div>
</section>

<section class="section wrap" id="team">
  ${sectionHead(`今天在岗的 ${readyCount} 位`, '每人一条真实界面录制的演示片；点封面就地播放，不跳页')}
  <div class="employee-grid">${ready.map((employee) => employeeCard(employee)).join('\n')}</div>
</section>

${
  planned.length
    ? `<section class="section wrap">
  ${sectionHead(`还有 ${plannedCount} 个岗位在排队`, '只写清岗位与能力，不提前造空壳入口')}
  <div class="employee-grid">${planned.map((employee) => employeeCard(employee)).join('\n')}</div>
</section>`
    : ''
}

<section class="section wrap">
  ${sectionHead('所有员工共用一套底座', '换一位员工，换的是岗位档案，不是这一套东西')}
  <div class="grid cols-2">
    <div class="card soft">
      <h3>规则语料</h3>
      <p class="muted small">判断依据只有规则库：平台 × 地区 × 商品类别。条款是人工整理的，引用必须真实存在。${
        stats.clauses ? `当前语料里有 ${stats.clauses} 条条款。` : '报告会写明本次依据了多少条。'
      }</p>
    </div>
    <div class="card soft">
      <h3>员工中心</h3>
      <p class="muted small">谁在岗、谁能进哪一页由花名册决定；离职后入口立即消失，重新入职历史还在。</p>
    </div>
    <div class="card soft">
      <h3>全程留痕</h3>
      <p class="muted small">每次运行、每条判断、每个你拍板的动作都可回看；报告能导出，页脚永远标着这版来自哪个提交。</p>
    </div>
    <div class="card soft">
      <h3>眼睛</h3>
      <p class="muted small">只在你显式授权的站点读页面，不碰 cookie、密码与浏览历史；草稿从不自动发送。</p>
    </div>
  </div>
</section>

<section class="section wrap">
  ${sectionHead('为什么可以信', '每条红线都写在对应员工的档案里，也写进了代码的硬约束')}
  <div class="grid cols-3">
    <div class="card soft">
      <div class="card-owner" style="color:#2DD4BF">合规员工</div>
      <h3>引用不存在的条款，直接丢弃</h3>
      <p class="muted small">模型给出的条款必须真的存在于本次送审范围，不存在就丢弃并重试；仍不行就明说没查成，绝不当作通过。风险落库时连条款原文与来源一起存。</p>
    </div>
    <div class="card soft">
      <div class="card-owner" style="color:#60A5FA">客服员工</div>
      <h3>高风险不自己回</h3>
      <p class="muted small">退款、破损、赔偿这类单子一律转人工；草稿只填进输入框，从不点发送。只在你显式授权的站点读页面。</p>
    </div>
    <div class="card soft">
      <div class="card-owner" style="color:#F59E0B">运营日报员工</div>
      <h3>数字对不上就报错</h3>
      <p class="muted small">模型写的每个数字都必须能追到原始数据或规则阈值，对不上就丢弃该表述并回显告警，不假装算过。</p>
    </div>
    <div class="card soft">
      <div class="card-owner" style="color:#4ADE80">商业雷达员工</div>
      <h3>不点击就不联网</h3>
      <p class="muted small">没有后台定时任务，只有你点「开始本轮扫描」才抓取。每个来源最短一小时一次，失败也占间隔，连续失败自动停用；不绕过验证码、403 或站点限制，不换 IP、不伪装浏览器。</p>
    </div>
  </div>
</section>

<section class="section wrap">
  ${sectionHead('演示是怎么来的', '员工演示由一条命令从真实界面重录；首页宣传片由同一套流水线渲染程序自己的绘制代码')}
  <div class="grid cols-3">
    <div class="card">
      <h3>① 无头逐帧录制</h3>
      <p class="muted small">不靠录屏软件。真实窗口无头渲染，每一次模型调用在自己的帧上被看见，帧数由脚本决定，所以每次出的片子一样。</p>
    </div>
    <div class="card">
      <h3>② 脚本即文档</h3>
      <p class="muted small">一位员工对应一份 storyboard：钩子、步骤、字幕、焦点都写在里面。改功能就改脚本，演示跟着变。</p>
    </div>
    <div class="card">
      <h3>③ 一条命令更新</h3>
      <p class="muted small">采集 → 合成 → 编码 → 发布清单 → 校验，失败就不发布。页脚与视频下方永远显示“这版来自哪个提交”。</p>
    </div>
  </div>
</section>

<section class="section wrap">
  ${sectionHead('最近的演示更新', `<a href="${url('/changelog')}" class="small" style="color:var(--accent)">全部更新记录 →</a>`)}
  <table>
    <thead><tr><th>员工</th><th>演示</th><th>时长</th><th>代码</th><th>生成于</th></tr></thead>
    <tbody>
      ${recent
        .map((video) => {
          const name = videoOwnerName(video);
          const href = videoHref(video);
          return `<tr>
  <td><a href="${href}" style="color:var(--accent)">${esc(name)}</a></td>
  <td>${esc(video.title)}</td>
  <td class="mono">${fmtDuration(video.durationMs)}</td>
  <td class="mono">${esc(video.appCommit)}</td>
  <td class="mono">${esc(fmtDate(video.generatedAt))}</td>
</tr>`;
        })
        .join('\n')}
    </tbody>
  </table>
</section>

<section class="section wrap" id="download">
  ${sectionHead('装上就能跑', 'Windows 10 / 11 64 位 · 自带 .NET 运行时 · 不需要管理员权限')}
  ${downloadPanel()}
</section>

<section class="section wrap">
  <div class="callout">
    <strong>边界写在这里：</strong>不接真实平台上下架、不做法规责任判定、不做图片识别、不替代你做决定。商业雷达只扫公开来源，不替你判断商机，也不自动对外执行。规则库是人工整理的小样本，报告会写明本次依据了多少条。演示里的商品、客户与情报都是虚构夹具，不含任何真实数据。
  </div>
</section>
${videoDialog()}
${script}`;

  return layout({
    title: '外贸通 · AI 员工平台',
    description: `${stats.roles} 个 AI 岗位、${stats.ready} 位在岗：${readyNames()}。首页宣传片由程序同源绘制，员工演示由真实界面逐帧录制。`,
    active: 'home',
    body,
  });
}

function employeesPage() {
  const body = `<section class="wrap">
  <span class="eyebrow">员工与人才</span>
  <h1>每位员工，一份简历</h1>
  <p class="lead">岗位、能力、交付物、红线与边界都写在产品自己的员工档案里。官网不另存一份，所以页面与产品永远一致；演示片同理，只给真正能干活的人出。</p>
  <div class="employee-grid">${employees.map((employee) => employeeCard(employee, { play: false })).join('\n')}</div>
</section>
<section class="section wrap">
  <div class="callout"><strong>为什么有“规划中”：</strong>只写清岗位与能力，不提前造空壳入口。等这个业务真正跑通、有了自己的页面与验收证据，才会从“规划中”变成“在岗”，并补上它的演示片。</div>
</section>${script}`;

  return layout({
    title: '员工与人才 · 外贸通',
    description: `${employees.length} 位 AI 员工的岗位、能力与边界：${readyCount} 位在岗，${plannedCount} 位规划中。`,
    active: 'employees',
    body,
  });
}

function employeePage(employee) {
  const video = videoOf(employee.id);
  const transcript = readTranscript(video);
  const planned = employee.readiness !== 'ready';

  const metrics = video
    ? `<div class="metrics" style="margin:26px 0 8px">
      <div class="metric"><div class="value mono">${fmtDuration(video.durationMs)}</div><div class="label">演示时长</div></div>
      <div class="metric"><div class="value mono">${video.aiCalls}</div><div class="label">真实模型调用</div></div>
      <div class="metric"><div class="value mono">${video.frames}</div><div class="label">逐帧录制帧数</div></div>
      <div class="metric"><div class="value mono">${esc(video.rulesVersion || '—')}</div><div class="label">规则语料版本</div></div>
    </div>
    <p class="dim small">这条演示由脚本 <span class="mono">${esc(video.storyboardHash)}</span> 生成，源码提交 <span class="mono">${esc(video.appCommit)}</span>，文件 ${fmtBytes(video.mp4.bytes)}。</p>`
    : '';

  const body = `<section class="wrap">
  <div class="breadcrumb"><a href="${url('/employees/')}">员工与人才</a> / ${esc(employee.name)}</div>
  <div class="profile-head">
    ${avatar(employee)}
    <div>
      <div class="chip-row" style="margin-bottom:10px">
        ${badge(employee)}
        <span class="badge">${esc(employee.businessLabel)}</span>
      </div>
      <h1>${esc(employee.name)}</h1>
      <p class="muted" style="margin:0">${esc(employee.role)}</p>
    </div>
  </div>
  <p class="lead" style="margin-top:18px">${esc(employee.tagline)}</p>
  <blockquote class="quote">“${esc(employee.quote)}”</blockquote>

  ${videoBlock(video, employee, 'demo')}
  ${metrics}

  <div class="section grid cols-2">
    <div class="card">
      <h3>我适合处理什么</h3>
      <ul class="check-list">${employee.scenario.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>
    </div>
    <div class="card">
      <h3>我擅长</h3>
      <div class="chip-row">${employee.skills.map((item) => `<span class="chip">${esc(item)}</span>`).join('')}</div>
    </div>
    <div class="card">
      <h3>我怎么交付</h3>
      <ul class="check-list">${employee.deliverables.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>
    </div>
    <div class="card">
      <h3>需要你提供</h3>
      <ul class="check-list">${employee.requiredInputs.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>
    </div>
    <div class="card">
      <h3>我的红线</h3>
      <ul class="check-list warn">${employee.guardrails.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>
    </div>
    <div class="card">
      <h3>我的边界</h3>
      <ul class="check-list limit">${employee.limits.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>
    </div>
  </div>

  ${
    transcript.length
      ? `<div class="section">
    <div class="section-head"><h2>演示旁白</h2><p>和视频字幕同源，方便静音观看与搜索</p></div>
    <div class="timeline">
      ${transcript
        .map(
          (cue) => `<div class="step"><div class="index mono">${esc(cue.time.slice(0, 8))}</div><div class="text">${esc(cue.text)}</div></div>`,
        )
        .join('')}
    </div>
  </div>`
      : ''
  }

  ${
    planned
      ? `<div class="section callout"><strong>还没开工。</strong>${esc(employee.launchNote || '这个岗位还在规划中')}。等这个业务真正跑通、有了自己的页面与验收证据，才会有演示片——我们不拿示意图假装演示。</div>`
      : ''
  }
</section>${script}`;

  return layout({
    title: `${employee.name} · ${employee.role} · 外贸通`,
    description: `${employee.tagline} 岗位、能力、交付物、红线与边界。`,
    active: 'employees',
    body,
  });
}

function changelogPage() {
  const rows = [...siteVideos]
    .sort((a, b) => (a.generatedAt < b.generatedAt ? 1 : -1))
    .map((video) => {
      const name = videoOwnerName(video);
      const href = videoHref(video);
      return `<tr>
  <td class="mono">${esc(fmtDate(video.generatedAt))}</td>
  <td><a href="${href}" style="color:var(--accent)">${esc(name)}</a></td>
  <td>${esc(video.title)}</td>
  <td class="mono">${fmtDuration(video.durationMs)}</td>
  <td class="mono">${esc(video.storyboardHash)}</td>
  <td class="mono">${esc(video.appCommit)}</td>
  <td class="mono">${esc(video.rulesVersion || '—')}</td>
</tr>`;
    })
    .join('\n');

  const body = `<section class="wrap">
  <span class="eyebrow">更新记录</span>
  <h1>演示什么时候变过</h1>
  <p class="lead">每次功能改动后重录，这里就会出现一条新记录。哈希对不上，说明这条片子该重录了。</p>
  <table>
    <thead><tr><th>生成于</th><th>员工</th><th>演示</th><th>时长</th><th>脚本哈希</th><th>代码</th><th>规则语料</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <p class="dim small" style="margin-top:18px">整站由 ${esc(siteVideos.length)} 条演示与 ${esc(employees.length)} 份员工档案生成于 ${esc(fmtDate(media.generatedAt))}。</p>
</section>${script}`;

  return layout({
    title: '更新记录 · 外贸通',
    description: '演示片的生成记录：时间、脚本哈希与源码提交。',
    active: 'changelog',
    body,
  });
}

function downloadPage() {
  if (!release) {
    return layout({
      title: '下载 · 外贸通',
      description: 'Windows 安装包即将发布。',
      active: 'download',
      body: `<section class="wrap"><span class="eyebrow">下载</span><h1>安装包还没准备好</h1><p class="lead">等第一个 Windows 版本稳定下来，这里会给出安装包、校验值与安装步骤。</p></section>`,
    });
  }

  const requirements = (release.requirements ?? [])
    .map((item) => `<li>${esc(item)}</li>`)
    .join('');
  const highlights = (release.highlights ?? [])
    .map((item) => `<li>${esc(item)}</li>`)
    .join('');

  const body = `<section class="wrap">
  <span class="eyebrow">下载</span>
  <h1>把外贸通装到 Windows 上</h1>
  <p class="lead">一个安装包，${readyCount} 位已经闭环的员工，加上员工中心与「眼睛」。装到当前用户目录，不需要管理员权限，也不会往系统目录里塞东西。</p>

  <div class="download-card">
    <div class="download-head">
      <img class="download-icon" src="${url('/app-icon.png')}" alt="外贸通图标" width="76" height="76" />
      <div>
        <div class="chip-row" style="margin-bottom:8px">
          <span class="badge ready">最新版本 v${esc(release.version)}</span>
          <span class="badge">${fmtBytes(release.bytes)}</span>
          <span class="badge">${esc(fmtDate(release.publishedAt))}</span>
        </div>
        <h2 style="margin:0">外贸通 ${esc(release.version)} · Windows 桌面版</h2>
        <p class="muted small" style="margin:6px 0 0">文件名 <span class="mono">${esc(release.asset)}</span> · 发布在 GitHub Releases</p>
      </div>
    </div>
    <div class="download-actions">
      <a class="btn primary" href="${downloadUrl}">下载安装包</a>
      <a class="btn ghost" href="${checksumUrl}">SHA-256 校验文件</a>
      <a class="btn ghost" href="${releasesUrl}">全部版本</a>
    </div>
    <div class="download-checksum">
      <span class="dim small">SHA-256</span>
      <code class="mono">${esc(release.sha256)}</code>
      <span class="dim small">下载后可用 <span class="mono">Get-FileHash .\\${esc(release.asset)} -Algorithm SHA256</span> 核对。</span>
    </div>
  </div>
</section>

<section class="section wrap">
  ${sectionHead('三步开始', '不需要懂命令行，也不用先准备运行环境')}
  <div class="grid cols-3">
    <div class="card">
      <h3>① 运行安装包</h3>
      <p class="muted small">双击下载的 exe，按向导装到 <span class="mono">%LOCALAPPDATA%\\Programs\\ForeignTrade</span>。想放桌面快捷方式就在附加任务里勾上。卸载走 Windows「应用」列表即可。</p>
    </div>
    <div class="card">
      <h3>② 填自己的 API Key</h3>
      <p class="muted small">打开「设置」，接口地址与模型名已经填好，只差你的 Key。保存后点「测试连接」。暂时不想配：把运行模式切成 <span class="mono">recorded</span>，用内置回放把完整流程走一遍。</p>
    </div>
    <div class="card">
      <h3>③ 从员工中心开始</h3>
      <p class="muted small">左侧选${readyNames()}，点页面里的演示按钮载入内置案例；每条结论都能点开看原文与来源。</p>
    </div>
  </div>
</section>

<section class="section wrap">
  ${sectionHead('这个版本包含什么', '装完就是官网演示里的那个程序')}
  <div class="grid cols-2">
    <div class="card">
      <h3>随包内容</h3>
      <ul class="check-list">${highlights}</ul>
    </div>
    <div class="card">
      <h3>运行要求</h3>
      <ul class="check-list">${requirements}</ul>
    </div>
  </div>
</section>

<section class="section wrap">
  <div class="callout">
    <strong>安装前请知道：</strong>程序没有代码签名证书，Windows SmartScreen 可能提示“未知发布者”，选择“更多信息 → 仍要运行”即可。安装包与官网同源，可用上面的 SHA-256 与发布页上的校验文件核对。<br /><br />
    功能边界仍然是：不接真实平台上下架 / 账号 API，不自动发送消息、不自动退款赔付，不做图片识别，不做法规责任判定。规则语料是人工整理的小样本。
  </div>
  <p class="dim small" style="margin-top:16px">更新记录见 <a href="${url('/changelog')}" style="color:var(--accent)">演示更新记录</a>；版本说明见 <a href="${releasesUrl}" style="color:var(--accent)">GitHub Releases</a>。</p>
</section>
${script}`;

  return layout({
    title: `下载 v${release.version} · 外贸通`,
    description: `下载外贸通 Windows 桌面版 ${release.version}（${fmtBytes(release.bytes)}）：${readyNames()}。`,
    active: 'download',
    body,
  });
}

function notFoundPage() {
  const body = `<section class="wrap">
  <span class="eyebrow">404</span>
  <h1>这个页面不存在</h1>
  <p class="lead">可能是链接过期，或者这位员工还没入职。</p>
  <p><a href="${url('/')}" style="color:var(--accent)">回到首页</a> · <a href="${url('/employees/')}" style="color:var(--accent)">看员工列表</a></p>
</section>`;
  return layout({ title: '页面不存在 · 外贸通', description: '404', body });
}

function radarDisplayTitle(item) {
  return item.titleZh ?? item.title;
}

function radarDisplaySummary(item) {
  return item.summaryZh ?? item.summary;
}

function radarOriginalTitle(item) {
  return item.titleZh !== null && item.titleZh !== item.title ? item.title : '';
}

function radarOriginalSummary(item) {
  return item.summaryZh !== undefined && item.summaryZh !== null && item.summaryZh !== item.summary
    ? item.summary
    : '';
}

function radarTimeLabel(item) {
  const time = beijingTime(item.publishedAt ?? item.firstSeenAt);
  return item.publishedAt ? `发布：${time}` : `首次发现：${time}`;
}

function radarBreadcrumb(entries) {
  return `<nav class="radar-breadcrumb" aria-label="面包屑">${entries.map((entry, index) => {
    if (index === entries.length - 1) return `<span aria-current="page">${esc(entry.name)}</span>`;
    return `<a href="${url(entry.href)}">${esc(entry.name)}</a><span class="sep">/</span>`;
  }).join('')}</nav>`;
}

function radarTimeMeta() {
  return `<p class="radar-updated">最后更新：<time datetime="${esc(radar.generatedAt)}">${esc(beijingTime(radar.generatedAt))}</time></p>`;
}

function radarBanners() {
  const report = radar.scanReport;
  const allFailed = report.attempted > 0 && report.succeeded === 0;
  return `${allFailed ? `
  <div class="radar-warning" role="status">
    <div class="wrap">本轮未抓到新数据（${report.succeeded}/${report.attempted} 个来源成功），以下内容可能不是最新。</div>
  </div>` : ''}
  <div class="radar-stale" id="radar-stale" data-generated-at="${esc(radar.generatedAt)}" hidden>
    <div class="wrap">数据可能未更新：本页数据生成于 ${esc(beijingTime(radar.generatedAt))}，距今已超过 24 小时。</div>
  </div>`;
}

const radarStaleScript = `<script>
(function () {
  var banner = document.getElementById('radar-stale');
  if (!banner) return;
  var generatedAt = Date.parse(banner.getAttribute('data-generated-at') || '');
  if (!Number.isNaN(generatedAt) && Date.now() - generatedAt > 24 * 60 * 60 * 1000) banner.hidden = false;
})();
</script>`;

function radarPage({ title, description, canonical, jsonLd = '', body }) {
  return layout({
    title,
    description,
    active: 'radar',
    canonical,
    jsonLd,
    body: `${radarBanners()}${body}${radarStaleScript}<script src="${url('/radar.js')}" defer></script>`,
  });
}

function radarListItem(item, { showSummary = true } = {}) {
  const source = radarSources.get(item.sourceId);
  const category = radarCategories.get(item.categoryId);
  const title = radarDisplayTitle(item);
  const summary = radarDisplaySummary(item);
  const originalTitle = radarOriginalTitle(item);
  const originalSummary = showSummary ? radarOriginalSummary(item) : '';
  return `<li class="radar-item" data-kw-source>
  <h3 class="radar-item-title"><a href="${url(`/radar/${item.id}.html`)}" data-kw-text>${esc(title)}</a>${item.titleZh === null ? ' <span class="badge untranslated">未翻译</span>' : ''}</h3>
  ${originalTitle ? `<p class="radar-original-title" data-kw-text>原文标题：${esc(originalTitle)}</p>` : ''}
  ${showSummary && summary ? `<p class="radar-summary" data-kw-text>${esc(summary)}</p>` : ''}
  ${showSummary && originalSummary ? `<p class="radar-summary radar-summary-original" data-kw-text>原文摘要：${esc(originalSummary)}</p>` : ''}
  <div class="radar-item-meta">
    <span>来源：${esc(source?.name ?? item.sourceId)}</span>
    <span class="radar-item-category">类别：${esc(category?.name ?? item.categoryId)}</span>
    <span>${esc(radarTimeLabel(item))}</span>
    <a href="${esc(item.url)}" rel="noopener">原文 ↗</a>
  </div>
</li>`;
}

function radarKeywordPanel() {
  return `<section class="radar-keywords" data-radar-keywords aria-labelledby="radar-keywords-title">
  <div class="radar-keywords-head">
    <h2 id="radar-keywords-title">关键词订阅</h2>
    <p class="radar-keywords-note">只保存在这台设备的浏览器里，不上传、不需要账号、不跨设备同步。中文或英文都可以订阅；命中的词会在标题和摘要里高亮，所有命中条目汇总在下面的区域。</p>
  </div>
  <form class="radar-keyword-form" data-kw-form>
    <label class="sr-only" for="radar-kw-input">添加关键词</label>
    <input id="radar-kw-input" name="keyword" type="text" maxlength="50" autocomplete="off" placeholder="输入中文或英文关键词，例如 太阳能 / solar" data-kw-input />
    <button class="btn primary" type="submit">订阅</button>
  </form>
  <p class="radar-keyword-status" data-kw-status role="status" aria-live="polite"></p>
  <div class="radar-keyword-chips" data-kw-chips></div>
  <noscript><p class="radar-empty">关键词订阅需要启用 JavaScript；订阅只保存在本机浏览器，不会上传。</p></noscript>
  <div class="radar-keyword-hits" data-kw-hits hidden>
    <div class="section-head">
      <h2>关键词命中</h2>
      <p data-kw-hit-count></p>
    </div>
    <ul class="radar-list radar-hits" data-kw-list></ul>
    <p class="radar-empty" data-kw-empty hidden>当前订阅的关键词没有命中条目。</p>
  </div>
</section>`;
}

function radarIndexPage() {
  const board = radar.categories.map((category) => {
    const items = radarItemsByCategory.get(category.id) ?? [];
    return `<section class="radar-board-cat">
  <div class="radar-board-head">
    <h2><a href="${url(`/radar/${category.id}/`)}">${esc(category.name)}</a></h2>
    <p>${items.length} 条</p>
  </div>
  ${items.length > 0
    ? `<ul class="radar-board-list" role="list" aria-label="${esc(category.name)}最新条目">${items.map((item) => radarListItem(item)).join('')}</ul>
  <a class="radar-board-more" href="${url(`/radar/${category.id}/`)}">查看全部 ${items.length} 条 →</a>`
    : '<p class="radar-empty">近 7 天暂无内容。</p>'}
</section>`;
  }).join('\n');

  const body = `<div class="wrap radar-page">
  ${radarBreadcrumb([{ name: '首页', href: '/' }, { name: '商业雷达' }])}
  <header class="radar-head">
    <p class="eyebrow">商业雷达</p>
    <h1>每天可扫的外贸商情</h1>
    <p class="radar-lead">每天自动汇总最近 7 天的公开商情，所有类别直接展示，每类前列最新 6 条标题，点击类别或「查看全部」看完整列表。标题与摘要都提供中文译文并保留原文，附来源与原文链接。</p>
    ${radarTimeMeta()}
  </header>
  ${radarKeywordPanel()}
  <div class="radar-board">${board}</div>
</div>`;

  return radarPage({
    title: '商业雷达 · 外贸通',
    description: '外贸通商业雷达：每日自动汇总最近 7 天的外贸公开商情，覆盖采购招标、产品趋势、物流、政策等类别，附中文标题、原文摘要与来源链接。',
    canonical: absoluteUrl('/radar/'),
    body,
  });
}

function radarCategoryPage(category) {
  const items = radarItemsByCategory.get(category.id) ?? [];
  const body = `<div class="wrap radar-page">
  ${radarBreadcrumb([{ name: '首页', href: '/' }, { name: '商业雷达', href: '/radar/' }, { name: category.name }])}
  <header class="radar-head">
    <p class="eyebrow">商业雷达</p>
    <h1>${esc(category.name)}</h1>
    <p class="radar-lead">近 7 天的相关公开商情，按时间倒序。</p>
    ${radarTimeMeta()}
  </header>
  ${items.length > 0 ? `<ul class="radar-list">${items.map((item) => radarListItem(item)).join('')}</ul>` : '<p class="radar-empty">近 7 天暂无内容。</p>'}
</div>`;

  return radarPage({
    title: `${category.name} · 商业雷达 · 外贸通`,
    description: `外贸通商业雷达「${category.name}」：近 7 天相关公开商情，每日自动更新。`,
    canonical: absoluteUrl(`/radar/${category.id}/`),
    body,
  });
}

function radarDetailPage(item) {
  const source = radarSources.get(item.sourceId);
  const category = radarCategories.get(item.categoryId);
  const displayTitle = radarDisplayTitle(item);
  const displaySummary = radarDisplaySummary(item);
  const canonical = absoluteUrl(`/radar/${item.id}.html`);
  const related = (radarItemsByCategory.get(item.categoryId) ?? [])
    .filter((other) => other.id !== item.id)
    .slice(0, 5);
  const description = clipText(displaySummary || displayTitle, 160);
  const originalTitle = radarOriginalTitle(item)
    ? `<p class="radar-original" data-kw-text>原文标题：${esc(item.title)}</p>`
    : '';
  const originalSummary = radarOriginalSummary(item)
    ? `<p class="radar-summary-full radar-summary-original" data-kw-text>原文摘要：${esc(item.summary)}</p>`
    : '';
  const relatedBlock = related.length > 0
    ? `<section class="radar-related"><h2>相关条目</h2><ul class="radar-list">${related.map((other) => radarListItem(other, { showSummary: false })).join('')}</ul></section>`
    : '';

  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'NewsArticle',
        headline: displayTitle,
        description,
        datePublished: item.publishedAt ?? item.firstSeenAt,
        dateModified: radar.generatedAt,
        mainEntityOfPage: { '@type': 'WebPage', '@id': canonical },
        isBasedOn: item.url,
        inLanguage: 'zh-CN',
        publisher: { '@type': 'Organization', name: '外贸通' },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: '首页', item: absoluteUrl('/') },
          { '@type': 'ListItem', position: 2, name: '商业雷达', item: absoluteUrl('/radar/') },
          { '@type': 'ListItem', position: 3, name: category.name, item: absoluteUrl(`/radar/${category.id}/`) },
          { '@type': 'ListItem', position: 4, name: displayTitle, item: canonical },
        ],
      },
    ],
  }).replace(/</g, '\\u003c');

  const body = `<div class="wrap radar-page">
  ${radarBreadcrumb([
    { name: '首页', href: '/' },
    { name: '商业雷达', href: '/radar/' },
    { name: category.name, href: `/radar/${category.id}/` },
    { name: displayTitle },
  ])}
  <article class="radar-article">
    <header class="radar-head">
      <p class="eyebrow">商业雷达</p>
      <h1 data-kw-text>${esc(displayTitle)}</h1>
      ${item.titleZh === null ? '<p class="radar-untranslated">未翻译：当前显示的是原文标题。</p>' : ''}
      ${originalTitle}
      ${radarTimeMeta()}
    </header>
    ${displaySummary ? `<p class="radar-summary-full" data-kw-text>${esc(displaySummary)}</p>` : ''}
    ${originalSummary}
    <dl class="radar-facts">
      <div><dt>来源</dt><dd>${source ? `<a href="${esc(source.siteUrl)}" rel="noopener">${esc(source.name)}</a>` : esc(item.sourceId)}</dd></div>
      <div><dt>类别</dt><dd><a href="${url(`/radar/${category.id}/`)}">${esc(category.name)}</a></dd></div>
      <div><dt>时间</dt><dd>${esc(radarTimeLabel(item))}</dd></div>
      <div><dt>原文</dt><dd><a href="${esc(item.url)}" rel="noopener">查看原文 ↗</a></dd></div>
    </dl>
    ${relatedBlock}
  </article>
</div>`;

  return radarPage({
    title: `${displayTitle} · 商业雷达 · 外贸通`,
    description,
    canonical,
    jsonLd,
    body,
  });
}

function sitemapXml() {
  const entries = [
    { loc: absoluteUrl('/') },
    { loc: absoluteUrl('/employees/') },
    ...employees.map((employee) => ({ loc: absoluteUrl(`/employees/${employee.id}.html`) })),
    { loc: absoluteUrl('/changelog') },
    { loc: absoluteUrl('/download/') },
    { loc: absoluteUrl('/radar/'), lastmod: radar.generatedAt },
    ...radar.categories.map((category) => ({
      loc: absoluteUrl(`/radar/${category.id}/`),
      lastmod: radar.generatedAt,
    })),
    ...radar.items.map((item) => ({
      loc: absoluteUrl(`/radar/${item.id}.html`),
      lastmod: radar.generatedAt,
    })),
  ];

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.map((entry) => `  <url><loc>${xmlEsc(entry.loc)}</loc>${entry.lastmod ? `<lastmod>${xmlEsc(entry.lastmod)}</lastmod>` : ''}</url>`).join('\n')}
</urlset>
`;
}

function radarFeedXml() {
  const items = [...radar.items].sort((left, right) =>
    new Date(right.publishedAt ?? right.firstSeenAt) - new Date(left.publishedAt ?? left.firstSeenAt));
  const entries = items.map((item) => {
    const source = radarSources.get(item.sourceId);
    const link = absoluteUrl(`/radar/${item.id}.html`);
    const title = `${radarDisplayTitle(item)}${item.titleZh === null ? '（未翻译）' : ''}`;
    const description = [
      radarDisplaySummary(item),
      `来源：${source?.name ?? item.sourceId}`,
      item.publishedAt ? '' : '时间为首次发现时间',
    ].filter(Boolean).join('\n');
    return `    <item>
      <title>${xmlEsc(title)}</title>
      <link>${xmlEsc(link)}</link>
      <guid isPermaLink="true">${xmlEsc(link)}</guid>
      <pubDate>${xmlEsc(new Date(item.publishedAt ?? item.firstSeenAt).toUTCString())}</pubDate>
      ${source ? `<source url="${xmlEsc(source.siteUrl)}">${xmlEsc(source.name)}</source>` : ''}
      <description>${xmlEsc(description)}</description>
    </item>`;
  }).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>外贸通 · 商业雷达</title>
    <link>${xmlEsc(absoluteUrl('/radar/'))}</link>
    <description>近 7 天外贸公开商情，每日自动更新。</description>
    <language>zh-CN</language>
    <lastBuildDate>${xmlEsc(new Date(radar.generatedAt).toUTCString())}</lastBuildDate>
${entries}
  </channel>
</rss>
`;
}

function write(relativePath, content) {
  const target = path.join(dist, relativePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content, 'utf8');
}

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });

write('index.html', homePage());
write('employees/index.html', employeesPage());
for (const employee of employees) write(`employees/${employee.id}.html`, employeePage(employee));
write('changelog.html', changelogPage());
write('download/index.html', downloadPage());
write('404.html', notFoundPage());
write('radar/index.html', radarIndexPage());
for (const category of radar.categories) write(`radar/${category.id}/index.html`, radarCategoryPage(category));
for (const item of radar.items) write(`radar/${item.id}.html`, radarDetailPage(item));
write('sitemap.xml', sitemapXml());
write('feed.xml', radarFeedXml());

fs.copyFileSync(path.join(src, 'styles.css'), path.join(dist, 'styles.css'));
fs.copyFileSync(path.join(src, 'radar.js'), path.join(dist, 'radar.js'));

if (fs.existsSync(publicDir)) {
  fs.cpSync(publicDir, dist, { recursive: true });
}

console.log(`· 站点生成完成：${employees.length} 位员工 / ${media.videos.length} 条演示 / ${radar.items.length} 条雷达资讯 → ${dist}`);
