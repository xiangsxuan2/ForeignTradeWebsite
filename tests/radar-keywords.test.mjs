import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const code = fs.readFileSync(path.join(root, 'src', 'radar.js'), 'utf8');
const keywords = new Function('module', `${code}\nreturn module.exports;`)({ exports: {} });

test('中英文关键词匹配：中文按包含，英文按整词，忽略大小写', () => {
  assert.deepEqual(
    keywords.matchedKeywords(['太阳能招标', 'Solar tender'], ['太阳能', 'solar', 'oil']),
    ['太阳能', 'solar'],
  );
  assert.deepEqual(keywords.matchedKeywords(['AI芯片'], ['AI']), ['AI']);
  assert.deepEqual(keywords.matchedKeywords(['said'], ['AI']), []);
  assert.deepEqual(keywords.matchedKeywords(['Hello   World'], ['hello world']), ['hello world']);
});

test('原文与译文都参与匹配', () => {
  const texts = ['太阳能招标', 'Solar tender', '摘要', 'A summary'];
  assert.deepEqual(keywords.matchedKeywords(texts, ['太阳能', 'summary']), ['太阳能', 'summary']);
});

test('高亮分段会合并重叠的关键词', () => {
  assert.deepEqual(keywords.highlightSegments('Solar panel', ['solar', 'solar panel']), [
    { text: 'Solar panel', hit: true },
  ]);
  assert.deepEqual(keywords.highlightSegments('太阳能招标与电网', ['太阳能', '电网']), [
    { text: '太阳能', hit: true },
    { text: '招标与', hit: false },
    { text: '电网', hit: true },
  ]);
  assert.deepEqual(keywords.highlightSegments('没有命中', ['solar']), [
    { text: '没有命中', hit: false },
  ]);
});

test('关键词清理会去空白、去重、丢弃过长并限制数量', () => {
  assert.deepEqual(
    keywords.cleanKeywords(['  Solar   panel ', 'solar panel', 'x'.repeat(51), '', '中文']),
    ['Solar panel', '中文'],
  );
  const many = Array.from({ length: 60 }, (_, index) => `keyword-${index}`);
  assert.equal(keywords.cleanKeywords(many).length, 50);
});
