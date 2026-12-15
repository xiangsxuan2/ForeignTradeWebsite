// 商业雷达关键词订阅：只读写本机 localStorage，不上传。
// 总览页渲染订阅面板与「关键词命中」区域，其余雷达页只做高亮。
(function (global) {
  'use strict';

  var STORAGE_KEY = 'ft-radar-keywords-v1';
  var MAX_KEYWORDS = 50;
  var MAX_LENGTH = 50;

  function normalize(value) {
    return String(value == null ? '' : value).trim().replace(/\s+/g, ' ');
  }

  function isValid(value) {
    var text = normalize(value);
    return text.length > 0 && text.length <= MAX_LENGTH;
  }

  function isAsciiAlnum(char) {
    return /[a-z0-9]/i.test(char);
  }

  function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  // 与桌面版一致：中文按包含，ASCII 字母数字打头的词加整词边界。
  function patternFor(keyword) {
    var normalized = normalize(keyword).toLowerCase();
    if (!normalized) return null;
    var tokens = normalized.split(' ');
    var pattern = tokens.map(escapeRegExp).join('\\s+');
    if (isAsciiAlnum(tokens[0].charAt(0))) pattern = '(?<![a-z0-9])' + pattern;
    var last = tokens[tokens.length - 1];
    if (isAsciiAlnum(last.charAt(last.length - 1))) pattern += '(?![a-z0-9])';
    return new RegExp(pattern, 'gi');
  }

  function cleanKeywords(list) {
    var result = [];
    var seen = {};
    (Array.isArray(list) ? list : []).forEach(function (value) {
      if (!isValid(value)) return;
      var text = normalize(value);
      var key = text.toLowerCase();
      if (seen[key]) return;
      seen[key] = true;
      result.push(text);
    });
    return result.slice(0, MAX_KEYWORDS);
  }

  function matchedKeywords(texts, keywords) {
    var matched = [];
    cleanKeywords(keywords).forEach(function (keyword) {
      var pattern = patternFor(keyword);
      if (!pattern) return;
      var hit = texts.some(function (text) {
        if (!text) return false;
        pattern.lastIndex = 0;
        return pattern.test(String(text));
      });
      if (hit) matched.push(keyword);
    });
    return matched;
  }

  function highlightSegments(text, keywords) {
    var source = String(text == null ? '' : text);
    if (!source) return [];
    var spans = [];
    cleanKeywords(keywords).forEach(function (keyword) {
      var pattern = patternFor(keyword);
      if (!pattern) return;
      var match;
      while ((match = pattern.exec(source)) !== null) {
        if (match[0].length === 0) {
          pattern.lastIndex++;
          continue;
        }
        spans.push([match.index, match.index + match[0].length]);
      }
    });
    if (spans.length === 0) return [{ text: source, hit: false }];

    spans.sort(function (left, right) {
      return left[0] - right[0] || left[1] - right[1];
    });
    var merged = [];
    spans.forEach(function (span) {
      var last = merged[merged.length - 1];
      if (!last || span[0] > last[1]) merged.push([span[0], span[1]]);
      else if (span[1] > last[1]) last[1] = span[1];
    });

    var segments = [];
    var cursor = 0;
    merged.forEach(function (span) {
      if (span[0] > cursor) segments.push({ text: source.slice(cursor, span[0]), hit: false });
      segments.push({ text: source.slice(span[0], span[1]), hit: true });
      cursor = span[1];
    });
    if (cursor < source.length) segments.push({ text: source.slice(cursor), hit: false });
    return segments;
  }

  function loadKeywords() {
    try {
      var raw = global.localStorage.getItem(STORAGE_KEY);
      return raw ? cleanKeywords(JSON.parse(raw)) : [];
    } catch (error) {
      return [];
    }
  }

  function saveKeywords(keywords) {
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(keywords));
      return true;
    } catch (error) {
      return false;
    }
  }

  function languageLabel(keyword) {
    var hasCjk = /[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(keyword);
    var hasLatin = /[a-z]/i.test(keyword);
    if (hasCjk && hasLatin) return '中英';
    return hasCjk ? '中' : hasLatin ? 'EN' : '词';
  }

  function applyHighlight(element, keywords) {
    var text = element.textContent || '';
    if (!text) return;
    element.textContent = '';
    highlightSegments(text, keywords).forEach(function (segment) {
      if (!segment.hit) {
        element.appendChild(document.createTextNode(segment.text));
        return;
      }
      var mark = document.createElement('mark');
      mark.className = 'radar-hit';
      mark.textContent = segment.text;
      element.appendChild(mark);
    });
  }

  function cardTexts(card) {
    return Array.prototype.map.call(card.querySelectorAll('[data-kw-text]'), function (element) {
      return element.textContent || '';
    });
  }

  function init() {
    var keywords = loadKeywords();
    var panel = document.querySelector('[data-radar-keywords]');
    var form = panel ? panel.querySelector('[data-kw-form]') : null;
    var input = panel ? panel.querySelector('[data-kw-input]') : null;
    var chips = panel ? panel.querySelector('[data-kw-chips]') : null;
    var status = panel ? panel.querySelector('[data-kw-status]') : null;
    var hits = panel ? panel.querySelector('[data-kw-hits]') : null;
    var hitCount = panel ? panel.querySelector('[data-kw-hit-count]') : null;
    var hitList = panel ? panel.querySelector('[data-kw-list]') : null;
    var hitEmpty = panel ? panel.querySelector('[data-kw-empty]') : null;
    var cards = Array.prototype.slice.call(document.querySelectorAll('[data-kw-source]'));

    function setStatus(message, isError) {
      if (!status) return;
      status.textContent = message || '';
      status.classList.toggle('error', !!isError);
    }

    function highlightAll() {
      Array.prototype.forEach.call(document.querySelectorAll('[data-kw-text]'), function (element) {
        applyHighlight(element, keywords);
      });
    }

    function renderChips() {
      if (!chips) return;
      chips.textContent = '';
      keywords.forEach(function (keyword) {
        var chip = document.createElement('span');
        chip.className = 'radar-keyword-chip';
        var tag = document.createElement('span');
        tag.className = 'radar-keyword-lang';
        tag.textContent = languageLabel(keyword);
        chip.appendChild(tag);
        chip.appendChild(document.createTextNode(keyword));
        var remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'radar-keyword-remove';
        remove.setAttribute('aria-label', '移除关键词：' + keyword);
        remove.textContent = '×';
        remove.addEventListener('click', function () {
          keywords = keywords.filter(function (value) {
            return value.toLowerCase() !== keyword.toLowerCase();
          });
          if (!saveKeywords(keywords)) setStatus('无法保存到本机浏览器（可能是隐私模式），本次刷新后会丢失。', true);
          else setStatus('已移除「' + keyword + '」。', false);
          render();
        });
        chip.appendChild(remove);
        chips.appendChild(chip);
      });
    }

    function renderHits() {
      if (!hits || !hitList || !hitCount || !hitEmpty) return;
      hitList.textContent = '';
      if (keywords.length === 0) {
        hits.hidden = true;
        hitEmpty.hidden = true;
        hitCount.textContent = '';
        return;
      }
      hits.hidden = false;
      var matched = [];
      cards.forEach(function (card) {
        var hitKeywords = matchedKeywords(cardTexts(card), keywords);
        if (hitKeywords.length === 0) return;
        matched.push(card);
        var clone = card.cloneNode(true);
        clone.removeAttribute('data-kw-source');
        clone.classList.add('radar-hit-item');
        Array.prototype.forEach.call(clone.querySelectorAll('[data-kw-text]'), function (element) {
          applyHighlight(element, keywords);
        });
        var terms = document.createElement('p');
        terms.className = 'radar-hit-terms';
        terms.appendChild(document.createTextNode('命中：'));
        hitKeywords.forEach(function (keyword) {
          var term = document.createElement('span');
          term.className = 'radar-hit-keyword';
          term.textContent = keyword;
          terms.appendChild(term);
        });
        var meta = clone.querySelector('.radar-item-meta');
        if (meta) clone.insertBefore(terms, meta);
        else clone.appendChild(terms);
        hitList.appendChild(clone);
      });
      hitCount.textContent = '命中 ' + matched.length + ' 条（订阅 ' + keywords.length + ' 个关键词）';
      hitEmpty.hidden = matched.length > 0;
    }

    function render() {
      highlightAll();
      if (!panel) return;
      renderChips();
      renderHits();
    }

    function addKeyword(raw) {
      var text = normalize(raw);
      if (!isValid(text)) {
        setStatus('关键词不能为空，且不能超过 ' + MAX_LENGTH + ' 个字。', true);
        return false;
      }
      if (keywords.some(function (value) { return value.toLowerCase() === text.toLowerCase(); })) {
        setStatus('「' + text + '」已经订阅过了。', true);
        return false;
      }
      if (keywords.length >= MAX_KEYWORDS) {
        setStatus('最多订阅 ' + MAX_KEYWORDS + ' 个关键词。', true);
        return false;
      }
      keywords = keywords.concat(text);
      if (!saveKeywords(keywords)) setStatus('无法保存到本机浏览器（可能是隐私模式），本次刷新后会丢失。', true);
      else setStatus('已订阅「' + text + '」，命中条目已更新。', false);
      render();
      return true;
    }

    if (form && input) {
      form.addEventListener('submit', function (event) {
        event.preventDefault();
        if (addKeyword(input.value)) input.value = '';
        input.focus();
      });
    }

    render();
  }

  var api = {
    normalizeKeyword: normalize,
    isValidKeyword: isValid,
    cleanKeywords: cleanKeywords,
    matchedKeywords: matchedKeywords,
    highlightSegments: highlightSegments
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.RadarKeywords = api;

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
