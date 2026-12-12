/* =========================================================
   学习引擎：三关流程 / 队列 / 渲染 / 快捷键
   ========================================================= */
let currentStudyList = [];
let currentIndex = 0;
let currentStudyMode = 'group';
let baseStudyTitle = '';
let originalAllWords = [];
let sessionDone = new Set();
let lastMarkedAt = 0;
let spellHintUsed = false; // 本次拼写是否看过首字母骨架
let lastMarkedId = null;
let tapGuardUntil = 0;

/** 复盘类模式：只过一遍翻卡，不走三关，不动 stage */
const QUICK_REVIEW_LABELS = { review: '睡前复盘', today: '当日复盘', week: '本周复盘' };
function isQuickReview() { return !!QUICK_REVIEW_LABELS[currentStudyMode]; }
function quickReviewLabel() { return QUICK_REVIEW_LABELS[currentStudyMode] || '复盘'; }

function cardMeta(word) {
  if (!word) return '';
  if (word.isDerivative) return '派生词 · 主词 ' + esc(word.rootWord || '');
  return word.cefr ? esc(word.cefr) : '';
}

const STAGE_NAMES = ['第一关 · 认词', '第二关 · 选义', '第三关 · 拼写'];

function initStudyQueue(wordPool, forceStage) {
  const tasks = wordPool.map((word) => {
    const p = progress[word.id];
    const stage = forceStage != null ? forceStage : (p && p.stage != null ? p.stage : STAGE_FLIP);
    return { wordId: word.id, stage: stage };
  });
  return shuffleArray(tasks);
}

function enqueueWithGap(task, gap) {
  if (!currentStudyList.slice(currentIndex + 1).some((t) => t.wordId === task.wordId && t.stage === task.stage)) {
    const insertPos = Math.min(currentIndex + gap + 1, currentStudyList.length);
    currentStudyList.splice(insertPos, 0, task);
  }
}

function beginStudy(pool, mode, title, opts) {
  const seen = new Set();
  const words = [];
  (pool || []).forEach((w) => {
    if (!w || !w.word) return;
    const key = String(w.id);
    if (seen.has(key)) return;
    seen.add(key);
    words.push(w);
  });
  if (!words.length) { toast('这个范围内暂时没有单词', 'err'); return; }

  const options = opts || {};
  currentStudyMode = mode;
  baseStudyTitle = title;
  originalAllWords = words.slice();
  currentStudyList = initStudyQueue(words, options.forceStage);
  currentIndex = 0;
  sessionDone = new Set();
  lastMarkedAt = 0;
  lastMarkedId = null;
  enterStudy();
}

function enterStudy() {
  $('homeView').classList.remove('active');
  $('studyView').classList.add('active');
  const titleEl = $('studyTitle');
  if (titleEl) titleEl.textContent = baseStudyTitle;
  $('actionRow').style.display = 'grid';
  renderCurrentCard();
}

function backHome() {
  const studyView = $('studyView');
  if (studyView) studyView.classList.remove('active');
  const homeView = $('homeView');
  if (homeView) homeView.classList.add('active');
  renderUnits();
  updateHomeStats();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function currentTask() { return currentStudyList[currentIndex] || null; }
function currentWord() {
  const task = currentTask();
  return task ? findWordById(task.wordId) : null;
}

const isWriteItem = (w) => !!(w && w.isWritePhrase);

/** 写译词条的拼写判定：忽略大小写、标点、省略号；"A / B" 命中任一侧都算对 */
function spellNormalize(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[\u2018\u2019\u0060]/g, "'")
    .replace(/\.{2,}|\u2026/g, ' ')
    .replace(/[^a-z0-9' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function spellCandidates(word) {
  const raw = String((word && word.word) || '');
  const set = new Set();
  const full = spellNormalize(raw);
  if (full) set.add(full);
  raw.split(/\s*[\/|\uFF5C]\s*|\u6216/).forEach((part) => {
    const one = spellNormalize(part);
    if (one) set.add(one);
  });
  return Array.from(set);
}

/** 首字母骨架：hold the view that → h___ t__ v___ t___ */
function spellSkeleton(word) {
  return String((word && word.word) || '')
    .split(/\s+/)
    .filter(Boolean)
    .map((token) => {
      const letters = token.replace(/[^A-Za-z']/g, '');
      if (!letters) return token;
      return letters[0] + '_'.repeat(Math.max(0, letters.length - 1));
    })
    .join(' ');
}

function stageNameOf(task, word) {
  if (isWriteItem(word)) return task.stage === STAGE_SPELL ? '拼写关' : '回忆关';
  return STAGE_NAMES[task.stage] || '第一关 · 认词';
}

function updateStudyChrome(task, p, word) {
  const counter = $('studyCounter');
  if (counter) {
    const pos = '第 ' + (currentIndex + 1) + ' / ' + currentStudyList.length + ' 个';
    const stageName = stageNameOf(task, word);
    const knownOf = originalAllWords.filter((w) => progress[w.id] && progress[w.id].status === 'known').length;
    const knownText = '已掌握 ' + knownOf + ' / ' + (originalAllWords.length || currentStudyList.length);
    if (isQuickReview()) counter.textContent = quickReviewLabel() + ' · ' + pos + ' · ' + knownText;
    else if (currentStudyMode === 'recheck') counter.textContent = '旧词补验证 · ' + pos + ' · ' + knownText;
    else counter.textContent = pos + ' · ' + knownText + '（' + stageName + '）';
  }

  const total = originalAllWords.length || currentStudyList.length || 1;
  const done = sessionDone.size;
  const fill = $('studyProgressFill');
  if (fill) fill.style.width = Math.min(100, Math.round((done / total) * 100)) + '%';

  const known = originalAllWords.filter((w) => progress[w.id] && progress[w.id].status === 'known').length;
  const titleEl = $('studyTitle');
  if (titleEl) titleEl.textContent = baseStudyTitle;

  const chips = $('stageChips');
  if (chips) {
    const stage = task.stage;
    const isReview = isQuickReview();
    const labels = isWriteItem(word) ? ['回忆', '拼写'] : ['认词', '选义', '拼写'];
    const stageIdx = isWriteItem(word) ? (stage === STAGE_SPELL ? 1 : 0) : stage;
    chips.innerHTML = isReview
      ? '<span class="stage-chip active"><i>✓</i>' + quickReviewLabel() + ' · 点“记住了”完成本轮</span>'
      : labels.map((label, i) => {
          const cls = i === stageIdx ? 'active' : (i < stageIdx ? 'done' : '');
          return '<span class="stage-chip ' + cls + '"><i>' + (i < stageIdx ? '✓' : (i + 1)) + '</i>' + label + '</span>';
        }).join('<span class="stage-sep">›</span>');
  }

  const prevBtn = $('prevBtn');
  if (prevBtn) prevBtn.style.visibility = currentIndex === 0 ? 'hidden' : 'visible';
}

/* ---------------- 第一关：翻面认词 ---------------- */
function statusInfo(p) {
  if (!p) return { cls: 'status-unknown', text: '从未学习' };
  if (p.status === 'fuzzy') return { cls: 'status-fuzzy', text: '待巩固' };
  if (p.status === 'known') return { cls: 'status-known', text: '已掌握' };
  return { cls: 'status-unknown', text: '未掌握' };
}

function flipCardHtml(word, p) {
  const status = statusInfo(p);
  const unknownCount = (p && p.unknownCount) || 0;
  const metaLine = cardMeta(word);
  const isReview = isQuickReview();
  const write = isWriteItem(word);

  const editField = (label, field, value, multiline) =>
    '<div class="field">' +
      '<div class="field-label">' + label + ' <span class="field-edit">点击可改</span></div>' +
      '<div class="card-meaning editable' + (multiline ? ' multi' : '') + '" contenteditable="true" spellcheck="false"' +
        ' data-wid="' + esc(word.id) + '" data-field="' + field + '">' + (value ? esc(value).replace(/\n/g, '<br>') : '<span class="ph">点击填写</span>') + '</div>' +
    '</div>';

  const statusRow =
    '<div class="card-status ' + status.cls + '">' + status.text + '</div>' +
    (unknownCount > 0 ? '<div class="card-hint muted">历史模糊 ' + unknownCount + ' 次</div>' : '') +
    (metaLine ? '<div class="card-hint">' + metaLine + '</div>' : '');

  const front = write
    ? '<div class="card-prompt editable" contenteditable="true" spellcheck="false" data-wid="' + esc(word.id) + '" data-field="meaning">' +
        (getWordField(word, 'meaning') ? br(getWordField(word, 'meaning')) : '<span class="ph">点击填写中文提示</span>') +
      '</div>' +
      statusRow +
      '<div class="flip-tip">看中文，先在心里想出英文 · 点开卡片核对</div>' +
      '<div class="card-hint muted">' + (isReview ? '还记得就点下方“记住了”，忘记就点“没记住”' : '想起来了 → 点“我有印象”去拼写') + '</div>'
    : '<div class="card-word-row"><div class="card-word" contenteditable="true" spellcheck="false" data-wid="' + esc(word.id) + '" data-field="word">' + esc(word.word) + '</div>' +
'<button class="mini-audio" type="button" data-word="' + esc(word.word) + '" title="\u53d1\u97f3">\ud83d\udd0a</button>' +
'</div>' +
      statusRow +
      '<div class="flip-tip">点击卡片看释义 · 单词本身也能直接改</div>' +
      '<div class="card-hint muted">' + (isReview ? '还记得就点下方“记住了”，忘记就点“没记住”' : '看一眼就认识 → 点“我有印象”到选择题') + '</div>';

  const back = write
    ? '<div class="back-word-row"><div class="back-word">' + esc(word.word) + '</div>' +
'<button class="mini-audio" type="button" data-word="' + esc(word.word) + '" title="\u53d1\u97f3">\ud83d\udd0a</button>' +
'</div>' +
      exampleHtml(word, false) +
      editField('写作句型', 'writing', getWordField(word, 'writing'), true) +
      editField('翻译', 'translation', getWordField(word, 'translation'), true) +
      editField('中文提示（可改）', 'meaning', getWordField(word, 'meaning'), true)
    : '<div class="back-word-row"><div class="back-word">' + esc(word.word) + '</div>' +
'<button class="mini-audio" type="button" data-word="' + esc(word.word) + '" title="\u53d1\u97f3">\ud83d\udd0a</button>' +
'</div>' +
      editField('释义', 'meaning', getWordField(word, 'meaning'), true) +
      editField('例句', 'writing', getWordField(word, 'writing'), true) +
      editField('翻译', 'translation', getWordField(word, 'translation'), true);

  return '<div class="flip-card" id="flipCard" data-act="flip">' +
      '<div class="flip-inner">' +
        '<div class="flip-front">' + front + '</div>' +
        '<div class="flip-back">' + back + '</div>' +
      '</div>' +
    '</div>';
}

function renderFlipCard(word, p) {
  const area = $('cardArea');
  area.innerHTML = flipCardHtml(word, p);
  $('actionRow').style.display = 'grid';
  $('actionRow').innerHTML = isQuickReview()
    ? '<button class="action-btn btn-unknown" type="button" onclick="stayAtFlipStage()">没记住，稍后复习</button>' +
      '<button class="action-btn btn-known" type="button" onclick="goToChoiceStage()">记住了，完成复习</button>'
    : '<button class="action-btn btn-unknown" type="button" onclick="stayAtFlipStage()">还没记住，稍后再练</button>' +
      '<button class="action-btn btn-known" type="button" onclick="goToChoiceStage()">' +
      (isWriteItem(word) ? '我有印象，去拼写' : '我有印象，去做选择题') + '</button>';
}

/* ---------------- 第二关：四选一 ---------------- */
function pickDistractors(word, count) {
  const pool = getAllWords().filter((w) => String(w.id) !== String(word.id) && w.meaning && w.meaning !== word.meaning);
  const sim = pool
    .map((w) => ({ w: w, s: getWordSimilarity(word.word, w.word) }))
    .sort((a, b) => b.s - a.s);
  const picked = [];
  const used = new Set([String(word.id)]);

  sim.slice(0, 12).forEach((item) => {
    if (picked.length >= Math.ceil(count / 2)) return;
    if (used.has(String(item.w.id))) return;
    used.add(String(item.w.id));
    picked.push(item.w);
  });
  const rest = shuffleArray(sim.slice(Math.ceil(count / 2)).map((i) => i.w));
  rest.forEach((w) => {
    if (picked.length >= count) return;
    if (used.has(String(w.id))) return;
    used.add(String(w.id));
    picked.push(w);
  });
  return picked.slice(0, count);
}

function renderChoiceCard(word, p) {
  // 写译词库只走「回忆 → 拼写」两关，这里只是兜底
  if (isWriteItem(word)) { renderSpellingCard(word); return; }
  const distractors = pickDistractors(word, 3);
  const options = shuffleArray(
    [{ id: word.id, word: word.word, text: getWordField(word, 'meaning'), correct: true }].concat(
      distractors.map((d) => ({ id: d.id, word: d.word, text: getWordField(d, 'meaning'), correct: false }))
    )
  );

  $('cardArea').innerHTML =
    '<div class="quiz-card">' +
      '<div class="quiz-sub">选出正确的中文释义</div>' +
      '<div class="quiz-word">' + esc(word.word) + '</div>' +
      (cardMeta(word) ? '<div class="quiz-sub muted">' + cardMeta(word) + '</div>' : '') +
      '<div class="options">' +
        options.map((opt, i) =>
          '<button class="option-btn" type="button" data-act="answer" data-id="' + esc(opt.id) +
            '" data-word="' + esc(opt.word) + '" data-correct="' + (opt.correct ? '1' : '0') + '">' +
            '<span class="opt-key">' + (i + 1) + '</span>' +
            '<span class="opt-body">' +
              '<span class="opt-text">' + br(opt.text) + '</span>' +
              '<span class="opt-word">' + esc(opt.word) + '</span>' +
            '</span>' +
          '</button>'
        ).join('') +
      '</div>' +
      '<div class="choice-actions" id="choiceActions"></div>' +
      '<div class="kbd-hint">按 1-4 也可作答</div>' +
    '</div>';
  $('actionRow').style.display = 'none';
}

function handleChoiceAnswer(btn) {
  if (!btn || btn.classList.contains('dim')) return;
  const quiz = btn.closest('.quiz-card');
  if (!quiz || quiz.dataset.answered) return;
  quiz.dataset.answered = '1';

  const word = currentWord();
  if (!word) { goNext(); return; }
  const p = progress[word.id] || (progress[word.id] = defaultProgress());
  const correct = btn.dataset.correct === '1';

  quiz.querySelectorAll('.option-btn').forEach((b) => {
    b.classList.add('dim');
    if (b.dataset.correct === '1') b.classList.remove('dim'), b.classList.add('correct');
  });
  if (!correct) btn.classList.add('wrong');

  if (correct) {
    p.correctCount = (p.correctCount || 0) + 1;
    saveProgress();
    toast('答对了', 'ok', 900);
    setTimeout(() => goToSpellingStage(), 700);
  } else {
    p.wrongCount = (p.wrongCount || 0) + 1;
    saveProgress();
    autoAddWrongWord(word);

    // 选错的那个选项对应的词，也一起排回队尾重练
    const pickedId = btn.dataset.id;
    const pickedWord = btn.dataset.word || '';
    if (pickedId && pickedId !== String(word.id)) {
      const other = findWordById(pickedId);
      if (other) {
        const op = progress[other.id] || (progress[other.id] = defaultProgress());
        op.unknownCount = (op.unknownCount || 0) + 1;
        currentStudyList.push({ wordId: other.id, stage: STAGE_FLIP });
        saveProgress();
      }
    }

    // 停留在本题：显示四个选项各自对应的英文单词，等用户看清后再继续
    const opts = quiz.querySelector('.options');
    if (opts) opts.classList.add('revealed');
    const actions = quiz.querySelector('#choiceActions');
    if (actions) {
      actions.innerHTML =
        '<div class="reveal-tip">选错了：这题考的是 <b>' + esc(word.word) + '</b>' +
          (pickedWord ? '，你选的 <b>' + esc(pickedWord) + '</b>' : '') +
          '。这两个词都会重新排进队列重练。</div>' +
        '<button class="primary-btn" type="button" data-act="choice-continue">继续 · 重看这个词</button>';
    }
  }
}

function continueAfterChoice() {
  const quiz = document.querySelector('.quiz-card');
  if (!quiz || !quiz.dataset.answered) return;
  const word = currentWord();
  if (!word) { goNext(); return; }
  const p = progress[word.id] || (progress[word.id] = defaultProgress());
  p.stage = STAGE_FLIP;
  p.status = 'unknown';
  p.unknownCount = (p.unknownCount || 0) + 1;
  saveProgress();
  // 原地把这张卡翻到背面看释义，同时再排一次队，稍后重练
  currentStudyList.push({ wordId: word.id, stage: STAGE_FLIP });
  const task = currentTask();
  if (task) task.stage = STAGE_FLIP;
  renderCurrentCard();
  const card = $('flipCard');
  if (card) card.classList.add('flipped');
}
/* ---------------- 写译例句（代码侧字典，构建时注入 WRITE_EXAMPLES） ---------------- */
function exampleFor(word) {
  if (!word || !word.isWritePhrase) return null;
  const key = String(word.word || '').trim().toLowerCase();
  if (typeof WRITE_EXAMPLES === 'undefined') return null;
  const row = WRITE_EXAMPLES[key];
  if (!row) return null;
  return Array.isArray(row) ? { en: row[0], cn: row[1] || '' } : { en: String(row), cn: '' };
}
/** 在例句里找出词条对应的片段：允许 be 变形、允许词条尾部占位词（do/sth）缺失 */
function findPhraseSpan(sentence, phrase) {
  const s = sentence.toLowerCase();
  const words = phrase.toLowerCase().split(/\s+/).filter(Boolean);
  const beForms = ['be', 'is', 'are', 'was', 'were', 'am'];
  for (let n = words.length; n >= 2; n--) {
    const head = words.slice(0, n).join(' ');
    let idx = s.indexOf(head);
    if (idx < 0 && (words[0] === 'be' || beForms.indexOf(words[0]) >= 0)) {
      const rest = words.slice(1, n).join(' ');
      for (let i = 0; i < beForms.length; i++) {
        const cand = beForms[i] + (rest ? ' ' + rest : '');
        idx = s.indexOf(cand);
        if (idx >= 0) return { start: idx, len: cand.length };
      }
    }
    if (idx >= 0) return { start: idx, len: head.length };
  }
  return null;
}

function exampleHtml(word, masked) {
  const ex = exampleFor(word);
  if (!ex) return '';
  const cls = masked ? 'spell-example blanked' : 'spell-example';
  let body = esc(ex.en);
  if (masked) {
    const span = findPhraseSpan(ex.en, String(word.word || '').trim());
    if (span) {
      body = esc(ex.en.slice(0, span.start)) + '<b class="blank">______</b>' + esc(ex.en.slice(span.start + span.len));
    }
  }
  return '<div class="' + cls + '">' + body +
    (ex.cn ? '<div class="ex-cn">' + esc(ex.cn) + '</div>' : '') + '</div>';
}

function renderSpellingCard(word) {
  spellHintUsed = false;
  const write = isWriteItem(word);
  const wordCount = String(word.word || '').trim().split(/\s+/).filter(Boolean).length;
  $('cardArea').innerHTML =
    '<div class="quiz-card">' +
      '<div class="quiz-sub">' + (write ? '看中文，拼出对应的英文表达' : '根据释义拼出单词') + '</div>' +
      '<div class="quiz-meaning">' + br(getWordField(word, 'meaning')) + '</div>' +
      (write ? exampleHtml(word, true) : '') +
      (write && wordCount > 1 ? '<div class="quiz-sub muted">共 ' + wordCount + ' 个单词 · 标点、大小写不计</div>' : '') +
      '<div class="spell-row">' +
        '<input id="spellInput" class="spell-input" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="' +
          (write ? '输入英文表达' : '输入英文单词') + '" onkeydown="if(event.key===\'Enter\'){event.preventDefault();handleSpellingSubmit(false);}">' +
        '<button class="spell-submit" type="button" data-act="submit-spell">确认</button>' +
      '</div>' +
      '<div class="spell-result" id="spellResult"></div>' +
      '<div class="spell-hint-row"><button class="ghost-btn" type="button" data-act="hint-spell">' +
        (write ? '看首字母骨架' : '看首字母提示') + '</button></div>' +
      '<div class="kbd-hint">Enter 提交</div>' +
    '</div>';
  $('actionRow').style.display = 'none';
  setTimeout(() => { const input = $('spellInput'); if (input) input.focus(); }, 30);
}

/** 只给每个单词的首字母和长度，不直接给答案 */
function showSpellHint() {
  const word = currentWord();
  if (!word) return;
  const result = $('spellResult');
  if (!result) return;
  const wordCount = String(word.word || '').trim().split(/\s+/).filter(Boolean).length;
  spellHintUsed = true;
  result.innerHTML =
    '提示：<b class="spell-skeleton">' + esc(spellSkeleton(word)) + '</b>' +
    (wordCount > 1 ? '<br><span class="muted">共 ' + wordCount + ' 个单词，先想词，再逐词拼</span>' : '');
  result.className = 'spell-result hint';
}

function handleSpellingSubmit(hintMode) {
  const input = $('spellInput');
  if (!input || input.disabled) return;
  const task = currentTask();
  if (!task) return;
  const targetWordId = task.wordId;
  const word = getAllWords().find(w => w.id === targetWordId) || currentWord();
  if (!word) return;
  const result = $('spellResult');
  const typed = spellNormalize(input.value);

  if (!typed) { if (result) { result.textContent = '先输入再提交'; result.className = 'spell-result err'; } return; }

  const p = progress[word.id] || (progress[word.id] = defaultProgress());
  const accepted = spellCandidates(word);

  if (accepted.indexOf(typed) !== -1) {
    p.correctCount = (p.correctCount || 0) + 1;

    // 这一次拼错过：即使现在拼对，也要打回列表重学，不能算过关
    if (p.spellMiss) {
      p.spellMiss = false;
      input.disabled = true;
      input.classList.remove('wrong');
      input.classList.add('correct');
      if (result) {
        result.innerHTML = '✓ 拼写正确：' + esc(word.word) + '<br><span class="spell-back">但刚才拼错过一次，已打回列表重学。</span>';
        result.className = 'spell-result warn';
      }
      saveProgress();
      setTimeout(() => demoteToFlip(word), 1200);
      return;
    }

    input.disabled = true;
    input.classList.add('correct');

    // 看过首字母骨架：拼对也放队尾重练
    if (spellHintUsed) {
      spellHintUsed = false;
      if (result) {
        result.innerHTML = '✓ 拼写正确：' + esc(word.word) + exampleHtml(word, false) +
          '<br><span class="spell-back">这次看了首字母提示，已排到队尾重新来。</span>';
        result.className = 'spell-result warn';
      }
      saveProgress();
      setTimeout(() => demoteToFlip(word), 1200);
      return;
    }

    if (result) { result.innerHTML = '✓ 拼写正确：' + esc(word.word) + exampleHtml(word, false); result.className = 'spell-result ok'; }
    saveProgress();
    setTimeout(() => finishAllStages(word), 700);
  } else {
    input.classList.add('wrong');
    if (result) {
      result.innerHTML = '✗ 正确拼写是 <b>' + esc(word.word) + '</b>' + (hintMode ? '' : '，再试一次');
      result.className = 'spell-result err';
    }
    p.wrongCount = (p.wrongCount || 0) + 1;
    p.spellMiss = true;
    saveProgress();
    if (!hintMode) {
      setTimeout(() => {
        input.classList.remove('wrong');
        input.value = '';
        input.focus();
      }, 900);
    }
  }
}

/* ---------------- 关卡流转 ---------------- */
function renderCurrentCard() {
  if (currentIndex < 0) currentIndex = 0;
  if (currentIndex >= currentStudyList.length) return showComplete();

  const task = currentStudyList[currentIndex];
  const word = findWordById(task.wordId);
  if (!word) { currentStudyList.splice(currentIndex, 1); return renderCurrentCard(); }

  const p = progress[word.id] || (progress[word.id] = defaultProgress());
  // 旧词补验证只借关卡形式，不改变原有进度（用户明确要求别动已有进度）
  if (task.stage != null && currentStudyMode !== 'recheck') {
    p.stage = task.stage;
    p.status = task.stage === STAGE_MASTERED ? 'known' : 'unknown';
  }

  // 写译词库只有「回忆 → 拼写」，历史数据里残留的 stage=1 直接按拼写处理
  if (isWriteItem(word) && task.stage === STAGE_CHOICE) task.stage = STAGE_SPELL;

  const isFlip = !(task.stage === STAGE_CHOICE || task.stage === STAGE_SPELL);
  const navRow = $('navRow');
  if (navRow) navRow.style.display = isFlip ? 'flex' : 'none';
  const studyView = $('studyView');
  if (studyView) studyView.classList.toggle('stage-flip', isFlip);

  if (task.stage === STAGE_CHOICE) {
    renderChoiceCard(word, p);
  } else if (task.stage === STAGE_SPELL) {
    renderSpellingCard(word);
  } else {
    renderFlipCard(word, p);
  }
  updateStudyChrome(task, p, word);
}

function flipCurrent() {
  const card = $('flipCard');
  if (card) card.classList.toggle('flipped');
}

function goPrev() {
  if (currentIndex > 0) { currentIndex--; renderCurrentCard(); }
}

function goNext() {
  if (currentIndex < currentStudyList.length - 1) {
    currentIndex++;
    renderCurrentCard();
    return;
  }
  const remaining = currentStudyList.filter((t) => {
    const p = progress[t.wordId];
    return !p || p.stage !== STAGE_MASTERED;
  });
  if (remaining.length === 0) { showComplete(); return; }
  if (remaining.length === currentStudyList.length && currentStudyList.length <= 1) { showComplete(); return; }
  currentStudyList = shuffleArray(remaining);
  currentIndex = 0;
  renderCurrentCard();
}

function stayAtFlipStage() {
  const word = currentWord();
  if (!word) return;
  const p = progress[word.id] || (progress[word.id] = defaultProgress());
  const now = Date.now();
  if (!(lastMarkedId === String(word.id) && now - lastMarkedAt < 350)) {
    p.unknownCount = (p.unknownCount || 0) + 1;
    lastMarkedId = String(word.id);
    lastMarkedAt = now;
    saveProgress();
  }

  if (isQuickReview()) {
    // 复习时点“没记住”= 打回重学：状态降级、复习轮次清零、本词排到队尾稍后再看
    p.status = 'unknown';
    p.stage = STAGE_FLIP;
    p.reviewStage = 0;
    saveProgress();
    currentStudyList.push({ wordId: word.id, stage: STAGE_FLIP });
    toast('已打回重学，稍后会再出现', 'warn', 900);
    goNext();
    return;
  }

  // “留在本关”= 留在队列里：这个词排到队尾，先看下一个，不再原地做无变化的翻卡
  currentStudyList.push({ wordId: word.id, stage: STAGE_FLIP });
  goNext();
}
function goToChoiceStage() {
  const word = currentWord();
  if (!word) return;
  const p = progress[word.id] || (progress[word.id] = defaultProgress());

  if (isQuickReview()) {
    p.reviewStage = (p.reviewStage || 0) + 1;
    p.status = 'known';
    p.lastReview = getTodayStr();
    sessionDone.add(String(word.id));
    saveProgress();
    goNext();
    return;
  }

  // 写译词库没有选义关：回忆完先去看别的词，隔开一段再拼写，避免靠短时记忆
  if (isWriteItem(word)) {
    p.stage = STAGE_SPELL;
    p.status = 'unknown';
    saveProgress();
    enqueueWithGap({wordId: word.id, stage: STAGE_SPELL}, 8);
    goNext();
    return;
  }

  p.stage = STAGE_CHOICE;
  p.status = 'unknown';
  p.lastReview = getTodayStr();
  saveProgress();
  const wordId = word.id;
  enqueueWithGap({wordId, stage:STAGE_CHOICE}, 8);
  goNext();
}

function goToSpellingStage() {
  const word = currentWord();
  if (!word) return;
  if (!needSpelling(word)) { finishAllStages(word); return; }
  const p = progress[word.id] || (progress[word.id] = defaultProgress());
  p.stage = STAGE_SPELL;
  p.status = 'unknown';
  saveProgress();
  const wordId = word.id;
  enqueueWithGap({wordId, stage:STAGE_SPELL}, 12);
  goNext();
}

function backToFlipStage() {
  const word = currentWord();
  if (!word) return;
  const p = progress[word.id] || (progress[word.id] = defaultProgress());
  p.stage = STAGE_FLIP;
  p.status = 'unknown';
  p.unknownCount = (p.unknownCount || 0) + 1;
  saveProgress();
  currentStudyList.push({ wordId: word.id, stage: STAGE_FLIP });
  goNext();
}

function backToChoiceStage() {
  const word = currentWord();
  if (!word) return;
  if (isWriteItem(word)) { demoteToFlip(word); return; }
  const p = progress[word.id] || (progress[word.id] = defaultProgress());
  p.stage = STAGE_CHOICE;
  p.status = 'unknown';
  p.unknownCount = (p.unknownCount || 0) + 1;
  saveProgress();
  currentStudyList.push({ wordId: word.id, stage: STAGE_CHOICE });
  goNext();
}

/** 拼写关出错后，把词打回队列最末尾重新认词，而不是判过关 */
function demoteToFlip(word) {
  const p = progress[word.id] || (progress[word.id] = defaultProgress());
  p.stage = STAGE_FLIP;
  p.status = 'unknown';
  p.unknownCount = (p.unknownCount || 0) + 1;
  p.spellMiss = false;
  saveProgress();
  currentStudyList.push({ wordId: word.id, stage: STAGE_FLIP });
  toast('已把这个词打回列表重学', 'err', 1600);
  goNext();
}

function finishAllStages(word) {
  const p = progress[word.id] || (progress[word.id] = defaultProgress());
  p.stage = STAGE_MASTERED;
  p.status = 'known';
  // 学会（或遗忘后重新学会）的当天记为学习日：当天不安排复习，次日才进“今日待复习”
  p.learnDate = getTodayStr();
  p.lastReview = getTodayStr();
  sessionDone.add(String(word.id));
  saveProgress();
  goNext();
}

function showComplete() {
  const total = originalAllWords.length;
  $('cardArea').innerHTML =
    '<div class="complete-card">' +
      '<div class="complete-icon">🎉</div>' +
      '<div class="complete-title">本轮完成</div>' +
      '<div class="complete-sub">' + (isQuickReview() ? quickReviewLabel() + '已结束，之后会按计划继续复查。' : '这一组的单词已全部过完。') + '</div>' +
      '<div class="complete-stats">本组 ' + total + ' 个 · 本轮新完成 ' + sessionDone.size + ' 个</div>' +
      '<div class="row-actions">' +
        '<button class="primary-btn" type="button" onclick="backHome()">返回单元列表</button>' +
        '<button class="ghost-btn" type="button" onclick="repeatCurrent()">再练一轮</button>' +
      '</div>' +
    '</div>';
  $('actionRow').style.display = 'none';
  const counter = $('studyCounter');
  if (counter) counter.textContent = '已完成';
  const fill = $('studyProgressFill');
  if (fill) fill.style.width = '100%';
}

function repeatCurrent() {
  if (!originalAllWords.length) { backHome(); return; }
  beginStudy(originalAllWords, currentStudyMode, baseStudyTitle);
}

/* ---------------- 快捷键 / 手势 ---------------- */
function isTypingTarget(el) {
  if (!el || el === document.body || el === document.documentElement) return false;
  // 隐藏容器（如关闭后的编辑弹窗）里残留的输入焦点不算“正在打字”
  if (el.closest && el.closest('[hidden]')) return false;
  return el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
}

function bindKeyboard() {
  document.addEventListener('keydown', (e) => {
    const studyView = $('studyView');
    if (!studyView || !studyView.classList.contains('active')) return;
    if (isTypingTarget(document.activeElement)) {
      if (e.key === 'Escape' && document.activeElement) document.activeElement.blur();
      // 拼写关：输入框里按 Enter 直接提交（电脑端常用）
      if (e.key === 'Enter' && document.activeElement && document.activeElement.id === 'spellInput') {
        e.preventDefault();
        handleSpellingSubmit(false);
      }
      return;
    }

    const task = currentTask();
    if (!task) return;

    if (e.key === ' ' || e.key === 'Spacebar') {
      if (task.stage === STAGE_FLIP) { e.preventDefault(); flipCurrent(); }
      return;
    }
    if (e.key === 'ArrowLeft') { e.preventDefault(); goPrev(); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); goNext(); return; }
    if (e.key === 'Escape') { e.preventDefault(); backHome(); return; }

    if (task.stage === STAGE_CHOICE && /^[1-4]$/.test(e.key)) {
      e.preventDefault();
      const btn = document.querySelectorAll('.option-btn')[Number(e.key) - 1];
      if (btn) handleChoiceAnswer(btn);
      return;
    }
    if (task.stage === STAGE_SPELL && e.key === 'Enter') {
      e.preventDefault();
      handleSpellingSubmit(false);
      return;
    }
    if (task.stage === STAGE_CHOICE && e.key === 'Enter') {
      e.preventDefault();
      continueAfterChoice();
      return;
    }
    if (task.stage === STAGE_FLIP && e.key === 'Enter') {
      e.preventDefault();
      goToChoiceStage();
    }
  });
}

function bindSwipe() {
  const area = $('cardArea');
  if (!area) return;
  let startX = 0;
  let startY = 0;
  let tracking = false;

  area.addEventListener('touchstart', (e) => {
    if (isTypingTarget(e.target)) { tracking = false; return; }
    if (e.touches.length !== 1) { tracking = false; return; }
    tracking = true;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
  }, { passive: true });

  area.addEventListener('touchend', (e) => {
    if (!tracking) return;
    tracking = false;
    const touch = e.changedTouches[0];
    const dx = touch.clientX - startX;
    const dy = touch.clientY - startY;
    if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
    tapGuardUntil = Date.now() + 420;
    if (dx < 0) goNext(); else goPrev();
  }, { passive: true });
}
