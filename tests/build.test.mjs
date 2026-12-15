import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

function fixture(overrides = {}) {
  const base = {
    schemaVersion: 1,
    generatedAt: '2026-12-15T00:00:00Z',
    scanReport: { attempted: 25, succeeded: 24, failed: 1, itemsAdded: 3, itemsTotal: 3 },
    categories: [
      { id: 'procurement', name: '采购需求 / 招标 / 客户动态' },
      { id: 'macro', name: '汇率 / 能源 / 宏观' },
    ],
    sources: [
      { id: 'ted', name: 'TED 欧盟公共采购公告', categoryId: 'procurement', siteUrl: 'https://ted.europa.eu/' },
      { id: 'eia', name: 'U.S. EIA', categoryId: 'macro', siteUrl: 'https://www.eia.gov/todayinenergy/' },
    ],
    items: [
      {
        id: '0123456789abcdef',
        sourceId: 'ted',
        categoryId: 'procurement',
        title: 'Solar tender & grid',
        titleZh: '太阳能招标 & 电网',
        summary: 'A summary with & and <b>tags</b>.',
        summaryZh: '摘要含 & 和 <b>标签</b>。',
        url: 'https://example.com/a',
        publishedAt: '2026-12-14T08:00:00Z',
        firstSeenAt: '2026-12-14T08:00:00Z',
      },
      {
        id: 'fedcba9876543210',
        sourceId: 'ted',
        categoryId: 'procurement',
        title: 'Raw <script>alert(1)</script> title',
        titleZh: null,
        summary: '',
        summaryZh: null,
        url: 'https://example.com/b',
        publishedAt: null,
        firstSeenAt: '2026-12-15T00:00:00Z',
      },
      {
        id: '0011223344556677',
        sourceId: 'eia',
        categoryId: 'macro',
        title: 'Oil price',
        titleZh: '油价',
        summary: 'Crude rises.',
        summaryZh: '原油上涨。',
        url: 'https://example.com/c',
        publishedAt: '2026-12-13T08:00:00Z',
        firstSeenAt: '2026-12-13T08:00:00Z',
      },
    ],
  };

  return { ...base, ...overrides };
}

function prepareSite(t, radar) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ft-site-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));

  fs.copyFileSync(path.join(root, 'build.mjs'), path.join(directory, 'build.mjs'));
  fs.cpSync(path.join(root, 'src'), path.join(directory, 'src'), { recursive: true });
  if (radar !== undefined) {
    fs.writeFileSync(path.join(directory, 'src', 'data', 'radar.json'), JSON.stringify(radar), 'utf8');
  } else {
    fs.rmSync(path.join(directory, 'src', 'data', 'radar.json'), { force: true });
  }

  return directory;
}

function runBuild(directory, env = {}) {
  return spawnSync(process.execPath, ['build.mjs'], {
    cwd: directory,
    encoding: 'utf8',
    env: {
      ...process.env,
      BASE_PATH: '/ForeignTradeWebsite',
      SITE_URL: 'https://example.test',
      ...env,
    },
  });
}

function read(directory, relativePath) {
  return fs.readFileSync(path.join(directory, 'dist', relativePath), 'utf8');
}

test('有效数据生成雷达页、sitemap、RSS 与 JSON-LD', (t) => {
  const directory = prepareSite(t, fixture());
  const run = runBuild(directory);
  assert.equal(run.status, 0, run.stderr);

  const index = read(directory, 'radar/index.html');
  assert.match(index, /商业雷达/);
  assert.match(index, /最后更新：/);
  assert.match(index, /太阳能招标 &amp; 电网/);
  assert.match(index, /Raw &lt;script&gt;alert\(1\)&lt;\/script&gt; title/);
  assert.match(index, /未翻译/);
  assert.match(index, /A summary with &amp; and &lt;b&gt;tags&lt;\/b&gt;/);
  assert.match(index, /摘要含 &amp; 和 &lt;b&gt;标签&lt;\/b&gt;。/);
  assert.match(index, /原文摘要：A summary with &amp; and &lt;b&gt;tags&lt;\/b&gt;\./);
  assert.match(index, /原文标题：Solar tender &amp; grid/);
  assert.match(index, /data-radar-keywords/);
  assert.match(index, /data-kw-form/);
  assert.match(index, /data-kw-hits/);
  assert.match(index, /class="radar-keywords"/);
  assert.match(index, /class="radar-board-list"/);
  assert.match(index, /class="radar-board-more"/);
  assert.match(index, /data-kw-source/);
  assert.match(index, /src="\/ForeignTradeWebsite\/radar\.js" defer/);
  assert.ok(fs.existsSync(path.join(directory, 'dist', 'radar.js')));
  assert.match(index, /href="\/ForeignTradeWebsite\/radar\/0123456789abcdef\.html"/);
  assert.match(index, /data-generated-at="2026-12-15T00:00:00Z"/);
  assert.match(index, /id="radar-stale"/);
  assert.doesNotMatch(index, /<script>alert\(1\)/);

  const detail = read(directory, 'radar/0123456789abcdef.html');
  assert.match(detail, /<link rel="canonical" href="https:\/\/example\.test\/ForeignTradeWebsite\/radar\/0123456789abcdef\.html" \/>/);
  assert.match(detail, /<h1 data-kw-text>太阳能招标 &amp; 电网<\/h1>/);
  assert.match(detail, /原文标题：Solar tender &amp; grid/);
  assert.match(detail, /"@type":"NewsArticle"/);
  assert.match(detail, /"@type":"BreadcrumbList"/);
  assert.match(detail, /"isBasedOn":"https:\/\/example\.com\/a"/);
  assert.match(detail, /摘要含 &amp; 和 &lt;b&gt;标签&lt;\/b&gt;。/);
  assert.match(detail, /原文摘要：A summary with &amp; and &lt;b&gt;tags&lt;\/b&gt;\./);
  assert.match(detail, /data-kw-text/);
  assert.doesNotMatch(detail, /<script>alert\(1\)/);

  const untranslated = read(directory, 'radar/fedcba9876543210.html');
  assert.match(untranslated, /未翻译：当前显示的是原文标题。/);
  assert.match(untranslated, /首次发现：2026-12-15 08:00（北京时间）/);
  assert.doesNotMatch(untranslated, /<script>alert\(1\)/);
  assert.match(untranslated, /\\u003cscript>alert\(1\)\\u003c\/script>/);

  const category = read(directory, 'radar/procurement/index.html');
  assert.match(category, /rel="canonical" href="https:\/\/example\.test\/ForeignTradeWebsite\/radar\/procurement\/"/);

  const sitemap = read(directory, 'sitemap.xml');
  assert.match(sitemap, /https:\/\/example\.test\/ForeignTradeWebsite\/radar\/<\/loc>/);
  assert.match(sitemap, /https:\/\/example\.test\/ForeignTradeWebsite\/radar\/procurement\/<\/loc>/);
  assert.match(sitemap, /https:\/\/example\.test\/ForeignTradeWebsite\/radar\/0123456789abcdef\.html<\/loc>/);
  assert.match(sitemap, /https:\/\/example\.test\/ForeignTradeWebsite\/employees\/<\/loc>/);
  assert.doesNotMatch(sitemap, /404\.html/);

  const rss = read(directory, 'feed.xml');
  assert.match(rss, /<link>https:\/\/example\.test\/ForeignTradeWebsite\/radar\/0123456789abcdef\.html<\/link>/);
  assert.match(rss, /<source url="https:\/\/ted\.europa\.eu\/">TED 欧盟公共采购公告<\/source>/);
  assert.match(rss, /摘要含 &amp; 和 &lt;b&gt;标签&lt;\/b&gt;。/);
  assert.match(rss, /Raw &lt;script&gt;alert\(1\)&lt;\/script&gt; title（未翻译）/);
  assert.doesNotMatch(rss, /\/employees\//);
});

test('全部来源失败时页面提示可能不是最新', (t) => {
  const radar = fixture({
    scanReport: { attempted: 25, succeeded: 0, failed: 25, itemsAdded: 3, itemsTotal: 3 },
  });
  const directory = prepareSite(t, radar);
  const run = runBuild(directory);
  assert.equal(run.status, 0, run.stderr);

  for (const page of ['radar/index.html', 'radar/procurement/index.html', 'radar/0123456789abcdef.html']) {
    const html = read(directory, page);
    assert.match(html, /本轮未抓到新数据（0\/25 个来源成功），以下内容可能不是最新。/);
    assert.match(html, /id="radar-stale"/);
    assert.match(html, /data-generated-at="2026-12-15T00:00:00Z"/);
    assert.match(html, /Date\.now\(\) - generatedAt > 24 \* 60 \* 60 \* 1000/);
  }
});

test('BASE_PATH 为空时雷达链接与 canonical 仍指向站点根', (t) => {
  const directory = prepareSite(t, fixture());
  const run = runBuild(directory, { BASE_PATH: '' });
  assert.equal(run.status, 0, run.stderr);

  const index = read(directory, 'radar/index.html');
  assert.match(index, /href="\/radar\/"/);
  assert.match(index, /rel="canonical" href="https:\/\/example\.test\/radar\/"/);
});

test('旧数据没有 summaryZh 时仍可构建并退回原文摘要', (t) => {
  const radar = fixture();
  for (const item of radar.items) delete item.summaryZh;
  const directory = prepareSite(t, radar);
  const run = runBuild(directory);
  assert.equal(run.status, 0, run.stderr);

  const index = read(directory, 'radar/index.html');
  assert.match(index, /A summary with &amp; and &lt;b&gt;tags&lt;\/b&gt;/);
  assert.doesNotMatch(index, /摘要含/);
});

test('总览每类只显示前 6 条，其余条目仍留在页面里供关键词匹配', (t) => {
  const radar = fixture();
  const extra = Array.from({ length: 7 }, (_, index) => ({
    ...radar.items[0],
    id: String(index + 2).padStart(16, '0'),
    titleZh: `条目 ${index + 2}`,
    url: `https://example.com/extra-${index + 2}`,
  }));
  radar.items.push(...extra);
  radar.scanReport.itemsTotal = radar.items.length;
  const directory = prepareSite(t, radar);
  const run = runBuild(directory);
  assert.equal(run.status, 0, run.stderr);

  const index = read(directory, 'radar/index.html');
  for (const item of extra) assert.match(index, new RegExp(`/radar/${item.id}\\.html`));
  const css = read(directory, 'styles.css');
  assert.match(css, /\.radar-board-list > \.radar-item:nth-child\(n \+ 7\)\s*\{\s*display: none;/);
});

test('契约错误或缺少数据时构建失败且不输出站点', (t) => {
  const cases = [
    ['缺少 radar.json', undefined, /缺少 .*radar\.json/],
    ['版本不符', { ...fixture(), schemaVersion: 2 }, /schemaVersion 必须是 1/],
    ['缺少 titleZh', (() => { const data = fixture(); delete data.items[0].titleZh; return data; })(), /titleZh/],
    ['id 格式错误', (() => { const data = fixture(); data.items[0].id = 'xyz'; return data; })(), /id 必须是 16 位小写十六进制/],
    ['itemsTotal 不一致', (() => { const data = fixture(); data.scanReport.itemsTotal = 99; return data; })(), /itemsTotal 与 items 数量不一致/],
    ['summaryZh 为空', (() => { const data = fixture(); data.items[0].summaryZh = ''; return data; })(), /summaryZh/],
    ['summaryZh 类型错误', (() => { const data = fixture(); data.items[0].summaryZh = 123; return data; })(), /summaryZh/],
    ['summaryZh 过长', (() => { const data = fixture(); data.items[0].summaryZh = '长'.repeat(601); return data; })(), /summaryZh/],
  ];

  for (const [name, radar, pattern] of cases) {
    const directory = prepareSite(t, radar);
    const run = runBuild(directory);
    assert.notEqual(run.status, 0, `${name} 应该构建失败`);
    assert.match(run.stderr, pattern, name);
    assert.equal(fs.existsSync(path.join(directory, 'dist')), false, `${name} 不应产出 dist`);
  }
});
