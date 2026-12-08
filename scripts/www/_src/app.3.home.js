/* =========================================================
   首页渲染：单元 / 生词本 / 写译词库 / 统计 / 入口
   ========================================================= */

/** 内置词条只允许改内容，不允许删除（否则下次启动会被默认值补回来） */
/** 词库是本机数据：除自动生成的派生词外都可以删（可用「恢复内置词库」找回） */
function canDeleteWord(id) {
  const sid = String(id);
  if (sid.indexOf('d_') === 0) return false;
  return !!locateWord(sid);
}

function wordRowHtml(word) {
  const known = progress[word.id] && progress[word.id].status === 'known';
  const deriv = !!word.isDerivative;
  return '<div class="mini-word-item' + (known ? ' is-known' : '') + '" data-word-id="' + esc(word.id) + '" role="button" tabindex="0" title="点击编辑">' +
      '<div class="mini-word-head">' +
        '<span class="mini-word-left">' +
        '<span class="mini-word-text">' + (deriv ? '<span class="tag-deriv">派生</span>' : '') + esc(word.word) + '</span>' +
        '<button class="mini-audio" type="button" data-word="' + esc(word.word) + '" title="发音">🔊</button>' +
        '</span>' +
        '<span class="mini-word-state">已掌握</span>' +
'<span class="mini-edit-dot">✏️</span>' +
      '</div>' +
      '<div class="mini-word-meaning">' +
        (deriv ? '<span class="mini-root">主词：' + esc(word.rootWord || '') + '</span> · ' : '') +
        br(word.meaning) +
      '</div>' +
    '</div>';
}

function wordListHtml(words) {
  if (!words.length) return '<div class="add-hint" style="padding:6px 2px">暂无词条</div>';
  return '<div class="mini-word-list">' + words.map(wordRowHtml).join('') + '</div>';
}

function groupCardHtml(opts) {
  return '<div class="group-card' + (opts.open ? ' open' : '') + '"' +
      (opts.key ? ' data-gk="' + opts.key + '"' : '') + '>' +
      '<div class="group-main" data-act="' + opts.startAct + '"' + (opts.ui !== undefined ? ' data-ui="' + opts.ui + '" data-gi="' + opts.gi + '"' : '') + '>' +
        '<div class="group-name">' + opts.name + '</div>' +
        '<div class="group-meta">' + opts.meta + '</div>' +
        '<div class="group-actions">' +
          '<button class="start-btn" type="button" data-act="' + opts.startAct + '"' +
            (opts.ui !== undefined ? ' data-ui="' + opts.ui + '" data-gi="' + opts.gi + '"' : '') + '>开始</button>' +
          '<button class="dropdown-toggle" type="button" data-act="toggle-group">展开单词 ▾</button>' +
        '</div>' +
      '</div>' +
      '<div class="group-words">' + opts.wordsHtml + '</div>' +
    '</div>';
}

function buildCustomBook() {
  const done = customWords.filter((w) => progress[w.id] && progress[w.id].status === 'known').length;
  const block = document.createElement('div');
  block.className = 'unit-block custom-book';
  block.dataset.book = 'custom';
  const applied = customWords.map((w) => applyEditsToWord(w));
  block.innerHTML =
    '<div class="unit-header" data-act="toggle-unit">' +
      '<div class="unit-index">📒</div>' +
      '<div class="unit-info">' +
        '<div class="unit-title">我的自定义生词本</div>' +
        '<div class="unit-meta">' + done + ' / ' + customWords.length + ' 已掌握 · 点任意单词可修改</div>' +
      '</div>' +
      '<span class="chevron">▾</span>' +
    '</div>' +
    '<div class="group-list">' +
      '<div class="custom-add-block">' +
        '<button class="add-word-toggle" type="button" data-act="toggle-add">➕ 添加生词到我的生词本 <span class="arrow">▾</span></button>' +
        '<div class="add-word-form">' +
          '<input type="text" class="add-word-input" id="customWordInput" placeholder="英文单词（例：meticulous）" autocomplete="off" spellcheck="false">' +
          '<div class="duplicate-tip" id="duplicateTip"></div>' +
          '<textarea class="add-meaning-input" id="customMeaningInput" rows="2" placeholder="释义、搭配、记忆点等（支持换行）"></textarea>' +
          '<button class="save-word-btn" type="button" id="saveWordBtn" data-act="save-custom">保存并加入复习</button>' +
          '<div class="add-hint">保存后立即进入学习队列，可随时在列表中点击修改。</div>' +
        '</div>' +
      '</div>' +
      groupCardHtml({
        name: '所有手动添加的生词',
        meta: done + ' / ' + customWords.length,
        startAct: 'start-custom',
        key: 'custom:0',
        wordsHtml: wordListHtml(applied)
      }) +
    '</div>';
  return block;
}

function buildWriteBook() {
  const done = writePhrases.filter((w) => progress[w.id] && progress[w.id].status === 'known').length;
  const block = document.createElement('div');
  block.className = 'unit-block write-book';
  block.dataset.book = 'write';
  const applied = writePhrases.map((w) => applyEditsToWord(w));
  block.innerHTML =
    '<div class="unit-header" data-act="toggle-unit">' +
      '<div class="unit-index">✍️</div>' +
      '<div class="unit-info">' +
        '<div class="unit-title">写译核心词库</div>' +
        '<div class="unit-meta">' + done + ' / ' + writePhrases.length + ' 已掌握 · 短语与句式自动跳过拼写</div>' +
      '</div>' +
      '<span class="chevron">▾</span>' +
    '</div>' +
    '<div class="group-list">' +
      '<div class="custom-add-block">' +
        '<button class="add-word-toggle" type="button" data-act="toggle-add">➕ 手动添加写译词块 <span class="arrow">▾</span></button>' +
        '<div class="add-word-form">' +
          '<input type="text" class="add-word-input" id="writePhraseInput" placeholder="英文短语 / 搭配 / 句式" autocomplete="off" spellcheck="false">' +
          '<textarea class="add-meaning-input" id="writeMeaningInput" rows="2" placeholder="中文释义、用法、例句等笔记"></textarea>' +
          '<button class="save-word-btn" type="button" data-act="save-write">保存并加入写译词库</button>' +
        '</div>' +
      '</div>' +
      groupCardHtml({
        name: '全部写译词块<span class="dot">·</span>自动跳过拼写',
        meta: done + ' / ' + writePhrases.length,
        startAct: 'start-write',
        key: 'write:0',
        open: true,
        wordsHtml: wordListHtml(applied)
      }) +
    '</div>';
  return block;
}

function buildUnitBlock(unit, ui) {
  let total = 0;
  let done = 0;
  unit.groups.forEach((g) => {
    g.words.forEach((w) => {
      total++;
      if (progress[w.id] && progress[w.id].status === 'known') done++;
      extractDerivatives(w).forEach((d) => {
        if (!locateWord(d.id)) return;
        total++;
        if (progress[d.id] && progress[d.id].status === 'known') done++;
      });
    });
  });

  const block = document.createElement('div');
  block.className = 'unit-block' + (ui === 0 ? ' open' : '');
  block.dataset.book = unit.id;

  const groupsHtml = unit.groups.map((group, gi) => {
    const words = [];
    group.words.forEach((w) => {
      words.push(applyEditsToWord(w));
      extractDerivatives(w).forEach((d) => { if (locateWord(d.id)) words.push(applyEditsToWord(d)); });
    });
    const groupDone = words.filter((w) => progress[w.id] && progress[w.id].status === 'known').length;
    return groupCardHtml({
      name: esc(group.name),
      meta: groupDone + ' / ' + words.length,
      startAct: 'start-group',
      ui: ui,
      gi: gi,
      key: unit.id + ':' + gi,
      wordsHtml: wordListHtml(words)
    });
  }).join('');

  block.innerHTML =
    '<div class="unit-header" data-act="toggle-unit">' +
      '<div class="unit-index">' + (ui + 1) + '</div>' +
      '<div class="unit-info">' +
        '<div class="unit-title">' + esc(unit.name) + '</div>' +
        '<div class="unit-meta">' + done + ' / ' + total + ' 已掌握 · ' + unit.groups.length + ' 个单词组</div>' +
      '</div>' +
      '<span class="chevron">▾</span>' +
    '</div>' +
    '<div class="group-list">' + groupsHtml + '</div>';

  const writingCard = document.createElement('div');
  writingCard.className = 'writing-section open';
  writingCard.innerHTML = buildWritingHtml(unit);
  const groupList = block.querySelector('.group-list');
  if (groupList) groupList.appendChild(writingCard);

  return block;
}

/** 写译卡片：三份精修范文沿用原文，其余单元用 practice 数据生成 */
function buildWritingHtml(unit) {
  if (unit.id === 'today_1123') return writingTplDefault(unit);
  if (unit.id === 'today_1124') return writingTpl1124(unit);
  if (unit.id === 'today_1130') return writingTpl1130(unit);
  if (unit.practice && Array.isArray(unit.practice.questions) && unit.practice.questions.length) {
    return writingTplPractice(unit, buildPracticeHtml(unit));
  }
  return '<div class="practice-header">' +
      '<div style="flex:1; padding:10px 12px; font-size:13px; font-weight:600; color:#6b3fa0">✍️ 本 Lesson 写译汉译英练习</div>' +
    '</div>' +
    '<div class="writing-content"><div class="answer-block" style="text-align:center;color:var(--ink3)">当日写译练习待生成，提供练习素材后即可填充。</div></div>';
}

function buildPracticeHtml(unit) {
  const questions = (unit.practice && unit.practice.questions) || [];
  if (!questions.length) {
    return '<div class="practice-empty">当日写译练习待生成，提供练习素材后即可填充。</div>';
  }
  const answers = (unit.practice && unit.practice.answers) || [];
  return '<div class="practice-body">' +
      '<div class="practice-title">✍️ 本 Lesson 写译汉译英练习</div>' +
      '<ol class="practice-list">' + questions.map((q) => '<li>' + esc(q) + '</li>').join('') + '</ol>' +
      (answers.length
        ? '<div class="practice-sub">参考表达</div><ol class="practice-list ref">' + answers.map((a) => '<li>' + esc(a) + '</li>').join('') + '</ol>'
        : '') +
    '</div>';
}

function openCustomAddForm(bookSelector) {
  const block = document.querySelector(bookSelector);
  if (!block) return;
  block.classList.add('open');
  const box = block.querySelector('.custom-add-block');
  if (box) box.classList.add('open');
  const input = block.querySelector('.add-word-input');
  if (input) {
    input.value = '';
    setTimeout(() => input.focus(), 30);
  }
}

function renderUnits() {
  const nav = $('unitNav');
  if (!nav) return;
  const openBooks = new Set();
  const openGroups = new Set();
  const scrollY = window.scrollY;
  nav.querySelectorAll('.unit-block.open').forEach((el) => { if (el.dataset.book) openBooks.add(el.dataset.book); });
  nav.querySelectorAll('.group-card.open').forEach((el) => { if (el.dataset.gk) openGroups.add(el.dataset.gk); });

  const frag = document.createDocumentFragment();
  frag.appendChild(buildCustomBook());
  frag.appendChild(buildWriteBook());
  UNITS.forEach((unit, ui) => frag.appendChild(buildUnitBlock(unit, ui)));

  if (openBooks.size) {
    frag.querySelectorAll('.unit-block').forEach((el) => {
      el.classList.toggle('open', openBooks.has(el.dataset.book));
    });
  }
  if (openGroups.size) {
    frag.querySelectorAll('.group-card').forEach((el) => {
      el.classList.toggle('open', openGroups.has(el.dataset.gk));
    });
  }
  frag.querySelectorAll('[data-essay-area]').forEach((area) => {
    const key = area.getAttribute('data-essay-area');
    if (key && editedEssays[key]) area.innerHTML = editedEssays[key];
  });

  nav.innerHTML = '';
  nav.appendChild(frag);
  if (scrollY) window.scrollTo(0, scrollY);
}

/* ---------------- 首页统计 ---------------- */
function updateHomeStats() {
  const all = getAllWords();
  const total = all.length;
  const todayStr = getTodayStr();
  const weekStart = getWeekStart();

  let known = 0;
  let todayCount = 0;
  let weekCount = 0;
  let reviewCount = 0;

  all.forEach((word) => {
    const p = progress[word.id];
    if (!p) return;
    if (p.learnDate === todayStr) todayCount++;
    if (p.learnDate && p.learnDate >= weekStart) weekCount++;
    if (p.status === 'known') {
      known++;
      const intervals = getWordIntervals(word);
      const stage = p.reviewStage || 0;
      if (stage < intervals.length && getDayDiff(p.learnDate) >= intervals[stage]) reviewCount++;
    }
  });

  const learnedEl = $('learnedNum');
  if (learnedEl) learnedEl.textContent = known + ' / ' + total;
  const fill = $('mainProgress');
  if (fill) fill.style.width = (total ? Math.round((known / total) * 100) : 0) + '%';
  const setNum = (id, n) => { const el = $(id); if (el) el.textContent = String(n); };
  setNum('todayCount', todayCount);
  setNum('weekCount', weekCount);
  setNum('reviewCount', reviewCount);

  const sub = $('statsSub');
  if (sub) {
    const stamp = Number(META.savedAt[STORAGE_KEY]) || 0;
    const time = stamp ? (pad2(new Date(stamp).getHours()) + ':' + pad2(new Date(stamp).getMinutes())) : '—';
    sub.textContent = '已掌握 ' + (total ? Math.round((known / total) * 100) : 0) + '% · 上次保存 ' + time + ' · 词库与进度只在本机，可用备份导出互通';
  }
}

/* ---------------- 模式切换 ---------------- */
function switchModeTab(mode) {
  document.querySelectorAll('.mode-tab').forEach((tab) => {
    tab.classList.toggle('active', tab.dataset.mode === mode);
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === 'panel-' + mode);
  });
}

/* ---------------- 单词编辑弹窗 ---------------- */
let editingWordId = null;

function openWordEditor(id) {
  const located = locateWord(id);
  if (!located) { toast('没有找到这个单词', 'err'); return; }
  const applied = located.applied;
  editingWordId = String(id);

  const isCustom = customWords.some((w) => String(w.id) === editingWordId);
  const isWrite = writePhrases.some((w) => String(w.id) === editingWordId);

  $('weTitle').textContent = '编辑单词';
  $('weWord').value = applied.word || '';
  $('weMeaning').value = getWordField(applied, 'meaning');
  $('weWriting').value = getWordField(applied, 'writing');
  $('weTranslation').value = getWordField(applied, 'translation');

  const scope = located.meta && located.meta.unitName ? located.meta.unitName : '词库';
  const gName = located.meta && located.meta.groupName ? located.meta.groupName : '';
  const kindTip = applied.isDerivative ? '派生词 · 主词 ' + applied.rootWord : scope + (gName ? ' · ' + gName : '');
  const deletable = canDeleteWord(editingWordId);
  $('weSub').textContent = kindTip;
  $('weTip').textContent = '修改只保存在本机，可用备份导出到另一台设备。' +
    (applied.isDerivative ? '派生词随主词自动生成，不能单独删除。' : '删除只影响本机词库，可用「恢复内置词库」找回。');
  $('weDelete').hidden = !deletable;
  $('weReset').hidden = !wordEdits[editingWordId];

  const layer = $('wordEditor');
  layer.hidden = false;
  setTimeout(() => $('weWord').focus({ preventScroll: true }), 30);
}

function closeWordEditor() {
  const layer = $('wordEditor');
  if (layer) {
    if (layer.contains(document.activeElement) && document.activeElement.blur) document.activeElement.blur();
    layer.hidden = true;
  }
  editingWordId = null;
}

function submitWordEditor() {
  const id = editingWordId;
  if (!id) return;
  const word = $('weWord').value.trim();
  if (!word) { toast('单词不能为空', 'err'); return; }

  const dup = getAllWords().find((w) => String(w.word).toLowerCase() === word.toLowerCase() && String(w.id) !== id);
  if (dup) { toast('「' + word + '」已存在于「' + (dup.groupName || '词库') + '」', 'err', 3000); return; }

  saveWordEditFields(id, {
    word: word,
    meaning: $('weMeaning').value.trim(),
    writing: $('weWriting').value.trim(),
    translation: $('weTranslation').value.trim()
  });

  closeWordEditor();
  renderUnits();
  updateHomeStats();
  toast('已保存修改', 'ok');
}

function resetWordEditorFields() {
  if (!editingWordId) return;
  resetWordEdits(editingWordId);
  closeWordEditor();
  renderUnits();
  toast('已恢复默认内容', 'ok');
}

async function deleteEditingWord() {
  const id = editingWordId;
  if (!id) return;
  if (!canDeleteWord(id)) { toast('内置词条不支持删除，可以直接修改内容', 'err', 2600); return; }
  const isCustom = customWords.some((w) => String(w.id) === id);
  const isWrite = writePhrases.some((w) => String(w.id) === id);
  const ok = await dialog({
    title: '删除确认',
    html: '<p class="modal-text">删除后该词条及其学习进度会一并移除，且无法撤销。确定删除吗？</p>',
    buttons: [{ label: '取消', value: null }, { label: '删除', value: true, kind: 'danger' }]
  });
  if (!ok) return;
  closeWordEditor();
  if (isCustom) deleteCustomWord(id);
  else if (isWrite) deleteWritePhrase(id);
  else deleteCourseWord(id);
}

/* ---------------- 学习入口 ---------------- */
function startGroupStudy(unit, group) {
  const words = [];
  group.words.forEach((w) => {
    words.push(findWordById(w.id) || w);
    extractDerivatives(w).forEach((d) => { const found = findWordById(d.id); if (found) words.push(found); });
  });
  beginStudy(words, 'group', unit.name + ' · ' + group.name);
}

function startGroupByIndex(ui, gi) {
  const unit = UNITS[ui];
  if (!unit || !unit.groups[gi]) return;
  startGroupStudy(unit, unit.groups[gi]);
}

function startCustomBookStudy() {
  beginStudy(customWords.map((w) => findWordById(w.id) || w), 'custom', '我的自定义生词本');
}

function startWriteBookStudy() {
  beginStudy(writePhrases.map((w) => findWordById(w.id) || w), 'write', '写译核心词库');
}

function startTodayReview() {
  const today = getTodayStr();
  const pool = getAllWords().filter((w) => progress[w.id] && progress[w.id].learnDate === today);
  beginStudy(pool, 'today', '当日所学复盘');
}

function startWeekReview() {
  const weekStart = getWeekStart();
  const pool = getAllWords().filter((w) => progress[w.id] && progress[w.id].learnDate && progress[w.id].learnDate >= weekStart);
  beginStudy(pool, 'week', '本周所学复盘');
}

function startScheduledReview() {
  const pool = getAllWords().filter((word) => {
    const p = progress[word.id];
    if (!p || p.status !== 'known') return false;
    const intervals = getWordIntervals(word);
    const stage = p.reviewStage || 0;
    return stage < intervals.length && getDayDiff(p.learnDate) >= intervals[stage];
  });
  beginStudy(pool, 'review', '今日待复习');
}

/** 已掌握旧词补验证：强制从选择题开始，但不再批量改写进度 */
async function startMasteredRecheck() {
  const mastered = getAllWords().filter((w) => progress[w.id] && progress[w.id].stage === STAGE_MASTERED);
  if (!mastered.length) { toast('当前还没有已掌握的单词需要验证', 'err'); return; }

  const ok = await dialog({
    title: '已掌握旧词补验证',
    html: '<p class="modal-text">将从 <b>' + mastered.length + '</b> 个已掌握单词中随机抽取，直接从<b>第二关（选义）</b>开始验证，答错会回到第一关。</p>' +
          '<p class="modal-text" style="margin-top:8px;color:#94a3b8">只有真正过一遍的词才会写回进度，中途退出不会让其他单词掉出「已掌握」。</p>',
    buttons: [{ label: '取消', value: null }, { label: '开始验证', value: true, kind: 'primary' }]
  });
  if (!ok) return;
  beginStudy(mastered, 'recheck', '已掌握旧词补验证', { forceStage: STAGE_CHOICE });
}

function startRandomModeByRange(range) {
  const all = getAllWords();
  let pool = [];
  let title = '';
  switch (range) {
    case 'unknown':
      // 还没掌握的全部模糊词（不进三关，直接随机自测）
      pool = all.filter((w) => progress[w.id] && progress[w.id].status !== 'known');
      title = '随机自测 · 当前未掌握';
      break;
    case 'historyUnknown':
      // 反复标记「还没记住」的顽固词，按模糊次数从多到少取前 30
      pool = all
        .filter((w) => progress[w.id] && (progress[w.id].unknownCount || 0) >= 2)
        .sort((a, b) => (progress[b.id].unknownCount || 0) - (progress[a.id].unknownCount || 0))
        .slice(0, 30);
      title = '随机自测 · 最难的 30 个';
      break;
    case 'wrongSpell':
      // 选择题答错或拼写拼错过的词，专门用来攻拼写
      pool = all.filter((w) => progress[w.id] && (progress[w.id].wrongCount || 0) > 0);
      title = '随机自测 · 拼写易错词';
      break;
    default:
      pool = all.filter((w) => progress[w.id]).length ? all.filter((w) => progress[w.id]) : all;
      pool = shuffleArray(pool).slice(0, 20);
      title = '随机自测 · 全部已学（随机 20）';
  }
  if (!pool.length) { toast('这个范围内暂时没有单词', 'err'); return; }
  beginStudy(pool, 'random', title);
}
