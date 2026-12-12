/* =========================================================
   首页单词搜索：输入字母 / 中文，候选列表即点即跳
   ========================================================= */
const SEARCH_LIMIT = 8;
let searchRows = [];
let searchCursor = -1;

function searchBookShort(w) {
  if (w.unitId === 'custom_book') return '生词本';
  if (w.unitId === 'write_book') return '写译库';
  return String(w.unitName || '词库')
    .replace(/\s*Unit\d+\s*/i, ' ')
    .replace(/Lesson\s*(\d+)/i, 'L$1')
    .replace(/\s*·\s*/g, ' · ')
    .trim();
}

function searchScore(w, q) {
  const lw = String(w.word || '').toLowerCase();
  if (!lw) return -1;
  if (lw === q) return 0;
  if (lw.startsWith(q)) return 1;
  if (lw.includes(q)) return 2;
  if (/[a-z]/.test(q) && lw.split(/[^a-z']+/).some((t) => t && t.startsWith(q))) return 3;
  if (String(w.meaning || '').toLowerCase().includes(q)) return 4;
  if (String(w.writing || '').toLowerCase().includes(q)) return 5;
  return -1;
}

function searchQueryWords(query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [];
  const hit = [];
  getAllWords().forEach((w) => {
    const score = searchScore(w, q);
    if (score >= 0) hit.push({ w: w, score: score, len: String(w.word || '').length });
  });
  hit.sort((a, b) => a.score - b.score || a.len - b.len || String(a.w.word).localeCompare(String(b.w.word)));
  return hit.slice(0, SEARCH_LIMIT).map((x) => x.w);
}

/** 转义后把命中的那一段包成 <mark>（只标第一处，够用且不折腾） */
function searchMarked(raw, q) {
  const text = String(raw == null ? '' : raw);
  if (!q) return esc(text);
  const idx = text.toLowerCase().indexOf(q);
  if (idx < 0) return esc(text);
  return esc(text.slice(0, idx)) + '<mark>' + esc(text.slice(idx, idx + q.length)) + '</mark>' + esc(text.slice(idx + q.length));
}

function hideSearchResults() {
  const box = $('searchResults');
  if (box) { box.hidden = true; box.innerHTML = ''; }
  const input = $('searchInput');
  if (input) input.setAttribute('aria-expanded', 'false');
  searchRows = [];
  searchCursor = -1;
}

function setSearchActive(next) {
  if (!searchRows.length) return;
  searchCursor = (next + searchRows.length) % searchRows.length;
  const box = $('searchResults');
  if (!box) return;
  const items = box.querySelectorAll('.sr-item');
  items.forEach((el, i) => el.classList.toggle('active', i === searchCursor));
  const active = items[searchCursor];
  if (active && active.scrollIntoView) active.scrollIntoView({ block: 'nearest' });
}

function renderSearchResults() {
  const input = $('searchInput');
  const box = $('searchResults');
  const clear = $('searchClear');
  if (!input || !box) return;
  const raw = input.value;
  const q = raw.trim().toLowerCase();
  if (clear) clear.hidden = !raw;
  if (!q) { hideSearchResults(); return; }

  searchRows = searchQueryWords(q);
  searchCursor = searchRows.length ? 0 : -1;
  input.setAttribute('aria-expanded', 'true');

  if (!searchRows.length) {
    box.innerHTML = '<div class="sr-empty">没有匹配的单词，换个拼写或中文试试</div>';
    box.hidden = false;
    return;
  }

  box.innerHTML = searchRows.map((w, i) => {
    const meaning = String(w.meaning || '').split('\n')[0];
    return '<button class="sr-item' + (i === 0 ? ' active' : '') + '" type="button" role="option" data-wid="' + esc(w.id) + '">' +
        '<span class="sr-text">' +
          '<span class="sr-word">' + searchMarked(w.word, q) +
            (w.isDerivative ? '<span class="sr-tag">派生</span>' : '') + '</span>' +
          '<span class="sr-meaning">' + searchMarked(meaning, q) + '</span>' +
        '</span>' +
        '<span class="sr-loc">' + esc(searchBookShort(w)) + '</span>' +
      '</button>';
  }).join('');
  box.hidden = false;
}

function jumpToSearchedWord(wid) {
  const located = locateWord(wid);
  if (!located) { toast('没有找到这个单词', 'err'); return; }
  const meta = located.meta || {};
  const input = $('searchInput');
  if (input) input.blur();
  hideSearchResults();

  const study = $('studyView');
  if (study && study.classList.contains('active')) backHome();
  switchModeTab('unit');

  let book = String(meta.unitId || '');
  if (book === 'custom_book') book = 'custom';
  else if (book === 'write_book') book = 'write';
  const block = document.querySelector('.unit-block[data-book="' + book + '"]');
  if (!block) { toast('没有找到这个词所在的单元', 'err'); return; }
  block.classList.add('open');

  let gid = meta.groupId || '';
  if (!gid) gid = book === 'custom' ? 'custom_group' : (book === 'write' ? 'write_group' : '');
  let card = gid ? block.querySelector('.group-card[data-gid="' + gid + '"]') : null;
  if (!card) card = block.querySelector('.group-card');
  if (card) {
    card.classList.add('open');
    const toggle = card.querySelector('.dropdown-toggle');
    if (toggle) toggle.textContent = '收起单词 ▴';
  }

  const row = card ? card.querySelector('[data-word-id="' + wid + '"]') : null;
  if (!row) { toast('这个词在当前列表里找不到', 'err'); return; }
  requestAnimationFrame(() => {
    if (row.scrollIntoView) row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    row.classList.remove('flash');
    void row.offsetWidth;
    row.classList.add('flash');
    setTimeout(() => row.classList.remove('flash'), 2200);
  });
}

function initSearch() {
  if (window.__searchInited) return;
  window.__searchInited = true;
  const input = $('searchInput');
  const box = $('searchResults');
  const clear = $('searchClear');
  if (!input || !box) return;

  input.addEventListener('input', renderSearchResults);
  input.addEventListener('focus', () => { if (input.value.trim()) renderSearchResults(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSearchActive(searchCursor + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSearchActive(searchCursor - 1); }
    else if (e.key === 'Enter') {
      if (searchCursor >= 0 && searchRows[searchCursor]) { e.preventDefault(); jumpToSearchedWord(searchRows[searchCursor].id); }
    } else if (e.key === 'Escape') {
      if (input.value) { input.value = ''; hideSearchResults(); }
      input.blur();
    }
  });

  if (clear) {
    clear.addEventListener('click', () => {
      input.value = '';
      hideSearchResults();
      input.focus();
    });
  }

  // 用 mousedown 抢在输入框失焦之前处理，避免下拉先消失
  box.addEventListener('mousedown', (e) => {
    const item = e.target.closest ? e.target.closest('.sr-item') : null;
    if (!item) return;
    e.preventDefault();
    jumpToSearchedWord(item.dataset.wid);
  });

  document.addEventListener('mousedown', (e) => {
    if (e.target.closest && e.target.closest('.search-wrap')) return;
    hideSearchResults();
  });

  // “/” 快速聚焦搜索框（正在输入时不抢）
  document.addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
    if (isTypingTarget(document.activeElement)) return;
    const home = $('homeView');
    if (!home || !home.classList.contains('active')) return;
    e.preventDefault();
    input.focus();
  });
}

initSearch();
