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

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const employees = readJson(path.join(src, 'data', 'employees.json'));
const readyCount = employees.filter((employee) => employee.readiness === 'ready').length;
const plannedCount = employees.length - readyCount;
const media = readJson(path.join(src, 'data', 'media.json'));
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
const esc = (value = '') =>
  String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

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
      <p class="muted small" style="margin:0">装到当前用户目录，不需要管理员权限；程序自带 .NET 运行时，下载完直接运行。第一次使用填自己的 API Key，或先用回放模式把三条业务线走一遍。</p>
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

const layout = ({ title, description, active = '', body }) => `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}" />
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="${esc(description)}" />
<link rel="stylesheet" href="${url('/styles.css')}" />
</head>
<body>
<header class="site-header">
  <div class="wrap">
    <a class="brand" href="${url('/')}"><span class="dot"></span>外贸通 · AI 工作员工</a>
    <nav class="nav">
      <a href="${url('/')}"${active === 'home' ? ' style="color:var(--fg)"' : ''}>首页</a>
      <a href="${url('/employees/')}"${active === 'employees' ? ' style="color:var(--fg)"' : ''}>员工</a>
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
    <div>外贸通 · AI 工作员工　演示全部由真实界面逐帧录制，不含摆拍　<a href="${url('/download/')}" style="color:var(--accent)">下载 Windows 版</a></div>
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

function employeeCard(employee) {
  const video = videoOf(employee.id);
  const href = url(`/employees/${employee.id}.html`);
  const planned = employee.readiness !== 'ready';
  return `<a class="employee-card${planned ? ' planned' : ''}" href="${href}">
  ${avatar(employee)}
  <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
    <h3 style="margin:0">${esc(employee.name)}</h3>
    ${badge(employee)}
  </div>
  <p class="muted small" style="margin:6px 0 10px">${esc(employee.role)}</p>
  <p class="small" style="margin:0;color:var(--fg);opacity:.86">${esc(employee.tagline)}</p>
  <p class="dim small" style="margin:12px 0 0">${esc(employee.businessLabel)}${
    video ? ` · 演示 ${fmtDuration(video.durationMs)}` : ''
  }</p>
</a>`;
}

function videoBlock(video, employee) {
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

  return `<div class="video-shell" data-showcase-video>
  <div class="video-frame">
  <video controls muted loop playsinline preload="none" poster="${url(video.poster.path)}">
      ${sources}
  </video>
  <div class="video-poster">
    <img src="${url(video.poster.path)}" alt="${esc(video.title)}" />
    <button class="video-play" type="button" data-play>
      <span class="ring">▶</span>
      <span class="label">播放演示 · ${fmtDuration(video.durationMs)}</span>
    </button>
  </div>
  </div>
  <div class="video-meta">
    <span>${esc(video.title)}</span>
    <span>${fmtDuration(video.durationMs)} · ${video.width}×${video.height} · ${video.fps}fps</span>
    <span>真实模型调用 ${video.aiCalls} 次</span>
    <span class="mono">代码 ${esc(video.appCommit)}</span>
    <span>规则语料 ${esc(video.rulesVersion || '—')}</span>
    <span>脚本 <span class="mono">${esc(video.storyboardHash)}</span></span>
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
})();
</script>`;

function sectionHead(title, note) {
  return `<div class="section-head"><h2>${title}</h2>${note ? `<p>${note}</p>` : ''}</div>`;
}

function homePage() {
  const ready = employees.filter((employee) => employee.readiness === 'ready');
  const planned = employees.filter((employee) => employee.readiness !== 'ready');
  const heroVideo = videoOf('compliance') ?? media.videos[0];
  const recent = [...media.videos].sort((a, b) => (a.generatedAt < b.generatedAt ? 1 : -1)).slice(0, 3);

  const body = `
<section class="wrap">
  <span class="eyebrow">AI 工作员工 · 已就绪 ${readyCount} 位 / 规划中 ${plannedCount} 位</span>
  <h1>在后台替你干活的<br />AI 员工</h1>
  <p class="lead">不是等你提问的助手，而是一个会主动检查、按规则干活、把结果交到你手上的员工。每条结论都能追溯到规则原文，每个动作都留痕，最后一步永远由你决定。</p>
  ${downloadButtons()}
  ${videoBlock(heroVideo, employees.find((employee) => employee.id === heroVideo?.employee) ?? ready[0])}
  <p class="dim small" style="margin-top:14px">上面这条片子不是动画，是真实界面逐帧录下来的：八组核查真实执行、耗时与调用一次不落。</p>
</section>

<section class="section wrap">
  ${sectionHead(`${readyCount} 位员工，各管一件事`, '一个人 = 一个业务：先把真实业务跑通，再谈平台')}
  <div class="employee-grid">
    ${ready.map(employeeCard).join('\n')}
  </div>
  ${
    planned.length
      ? `<div style="margin-top:26px">
    <div class="section-head"><h3 style="margin:0">排队中的岗位</h3><p>只写清岗位与能力，不提前造空壳入口</p></div>
    <div class="employee-grid">${planned.map(employeeCard).join('\n')}</div>
  </div>`
      : ''
  }
</section>

<section class="section wrap">
  ${sectionHead('为什么可以信', '这几条不是宣传语，是代码里的硬约束')}
  <div class="grid cols-2">
    <div class="card soft">
      <h3>引用护栏</h3>
      <p class="muted small">模型给出的条款必须真的存在于本次送审范围，不存在就丢弃并重试；仍不行就明说没查成，绝不当作通过。</p>
    </div>
    <div class="card soft">
      <h3>条款快照</h3>
      <p class="muted small">风险落库时把条款原文与来源一起存下来。规则库以后改了，旧报告仍能解释当时依据。</p>
    </div>
    <div class="card soft">
      <h3>确定性拼装</h3>
      <p class="muted small">最终描述 = 原文 + 你已采纳的建议，不二次调用模型。拒绝就是原文一字不动。</p>
    </div>
    <div class="card soft">
      <h3>失败不伪装</h3>
      <p class="muted small">没有密钥、规则缺失、模型输出不合规，都会被明确说明——不产出“看起来通过”的假报告。</p>
    </div>
  </div>
</section>

<section class="section wrap">
  ${sectionHead('演示是怎么来的', '每条片子都由一条命令从真实界面重录，不是人剪的')}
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
          const employee = employees.find((candidate) => candidate.id === video.employee);
          return `<tr>
  <td>${esc(employee?.name ?? video.employee)}</td>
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
    <strong>边界写在这里：</strong>不接真实平台上下架、不做法规责任判定、不做图片识别、不替代你做决定。规则库是人工整理的小样本，报告会写明本次依据了多少条。演示里的商品与客户都是虚构夹具，不含任何真实数据。
  </div>
</section>
${script}`;

  return layout({
    title: '外贸通 · AI 工作员工',
    description: '在后台替你干活的 AI 员工：合规审查、多语言客服工单、运营日报。演示由真实界面逐帧录制。',
    active: 'home',
    body,
  });
}

function employeesPage() {
  const body = `<section class="wrap">
  <span class="eyebrow">员工与人才</span>
  <h1>每位员工，一份简历</h1>
  <p class="lead">岗位、能力、交付物、红线与边界都写在产品自己的员工档案里。官网不另存一份，所以页面与产品永远一致；演示片同理，只给真正能干活的人出。</p>
  <div class="employee-grid">${employees.map(employeeCard).join('\n')}</div>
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

  ${videoBlock(video, employee)}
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
  const rows = [...media.videos]
    .sort((a, b) => (a.generatedAt < b.generatedAt ? 1 : -1))
    .map((video) => {
      const employee = employees.find((candidate) => candidate.id === video.employee);
      return `<tr>
  <td class="mono">${esc(fmtDate(video.generatedAt))}</td>
  <td>${esc(employee?.name ?? video.employee)}</td>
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
  <p class="dim small" style="margin-top:18px">整站由 ${esc(media.videos.length)} 条演示与 ${esc(employees.length)} 份员工档案生成于 ${esc(fmtDate(media.generatedAt))}。</p>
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
      <p class="muted small">左侧选合规、客服或运营日报，点页面里的演示按钮载入内置案例；每条结论都能点开看规则原文与来源。</p>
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
    description: `下载外贸通 Windows 桌面版 ${release.version}（${fmtBytes(release.bytes)}）：合规审查、多语言客服、运营日报。`,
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

fs.copyFileSync(path.join(src, 'styles.css'), path.join(dist, 'styles.css'));

if (fs.existsSync(publicDir)) {
  fs.cpSync(publicDir, dist, { recursive: true });
}

console.log(`· 站点生成完成：${employees.length} 位员工 / ${media.videos.length} 条演示 → ${dist}`);
