const http = require('http');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const PORT = 8901;

const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(fs.readFileSync(p));
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
  const page = list.filter((t) => t.type === 'page').pop();
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0;
  const pend = new Map();
  const errors = [];
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      errors.push(String((d.exception && (d.exception.description || d.exception.value)) || d.text));
    }
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
  });
  await new Promise((r) => ws.addEventListener('open', r));
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (body) => {
    const r = await send('Runtime.evaluate', {
      expression: `(async function(){try{${body}}catch(e){return JSON.stringify({__err:String((e&&e.stack)||e)})}})()`,
      returnByValue: true, awaitPromise: true
    });
    const v = r.result && r.result.result && r.result.result.value;
    try { return JSON.parse(v); } catch { return v; }
  };
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/index.html?v=' + Date.now() });
  await sleep(500);
  await ev('localStorage.clear(); return 1');
  await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/index.html?v=' + Date.now() });
  await sleep(1800);
  const setup = await ev(`
    window.__A = {
      all: function(){ return getAllWords(); },
      known: function(){ return getAllWords().filter(function(w){ return progress[w.id] && progress[w.id].status==='known'; }).length; },
      txt: function(id){ var e=document.getElementById(id); return e?e.textContent.trim():null; },
      idxOf: function(wid){ return currentStudyList.findIndex(function(t){return String(t.wordId)===String(wid);}); },
      jump: function(i){ currentIndex=i; renderCurrentCard(); return 1; },
      jumpTo: function(wid, stage){ var i=currentStudyList.findIndex(function(t){return String(t.wordId)===String(wid) && (stage===undefined || t.stage===stage);}); if(i<0) return -1; currentIndex=i; renderCurrentCard(); return i; }
    };
    return 1;
  `);
  if (setup && setup.__err) { console.log('SETUP FAILED', setup.__err); process.exit(1); }

  const out = [];
  const check = (name, cond, detail) => { out.push({ name, pass: !!cond, detail: detail === undefined ? '' : JSON.stringify(detail) }); };

  /* A1 baseline */
  {
    const r = await ev(`
      var all = __A.all(), known = __A.known();
      var st = { words: all.length, known: known, learned: __A.txt('learnedNum'), review: __A.txt('reviewCount'),
        units: document.querySelectorAll('.unit-block').length, essays: document.querySelectorAll('[data-essay-area]').length,
        chips: document.querySelectorAll('.mode-tab').length, restore: !!document.getElementById('btnRestoreSeed') };
      st.reviewExpect = String(all.filter(function(w){ var p=progress[w.id]; if(!p||p.status!=='known') return false;
        var iv=getWordIntervals(w), s=p.reviewStage||0; return s<iv.length && getDayDiff(p.learnDate)>=iv[s]; }).length);
      return st;`);
    check('A1 home stats consistent', r && r.learned === r.known + ' / ' + r.words && String(r.review) === r.reviewExpect, r);
    check('A1b structure complete', r && r.units === 6 && r.essays === 3 && r.chips === 2 && r.restore === true, r);
  }

  /* A2 render integrity */
  {
    const r = await ev(`
      var bad = [];
      document.querySelectorAll('[data-word-id]').forEach(function(row){
        var w = findWordById(row.dataset.wordId);
        if (!w) bad.push(row.dataset.wordId);
      });
      var essays = [].map.call(document.querySelectorAll('[data-essay-area]'), function(el){ return el.dataset.essayArea; });
      var dupEssay = essays.filter(function(v,i){ return essays.indexOf(v)!==i; });
      return { bad: bad, essayIds: essays, dupEssay: dupEssay, rows: document.querySelectorAll('[data-word-id]').length };`);
    check('A2 rows resolvable', r && r.bad.length === 0, r);
    check('A2b essay ids unique', r && r.dupEssay.length === 0 && r.essayIds.length === 3, r);
  }

  /* A3 toggles */
  {
    const r = await ev(`
      var block = document.querySelectorAll('.unit-block')[2];
      var was = block.classList.contains('open');
      block.querySelector('.unit-header').click();
      var afterToggle = block.classList.contains('open');
      block.querySelector('.unit-header').click();
      var group = block.querySelectorAll('.group-card')[0];
      group.querySelector('[data-act="toggle-group"]').click();
      var groupOpen = group.classList.contains('open');
      var label = group.querySelector('[data-act="toggle-group"]').textContent;
      var addBtn = document.querySelector('.unit-block .add-word-toggle');
      addBtn.click();
      var box = document.querySelector('.unit-block .custom-add-block');
      return { was:was, afterToggle:afterToggle, groupOpen:groupOpen, label:label, addOpen: box && box.classList.contains('open') };`);
    check('A3 unit/group/add toggles', r && r.afterToggle !== r.was && r.groupOpen && r.label.indexOf('收起') >= 0 && r.addOpen, r);
  }

  /* A4 editor open/save/reset */
  {
    const r = await ev(`
      var w = __A.all().filter(function(x){return !x.isDerivative;})[0];
      var id = String(w.id), orig = w.meaning;
      openWordEditor(id);
      var ed = document.getElementById('wordEditor');
      var opened = ed && getComputedStyle(ed).display !== 'none';
      var wordVal = document.getElementById('weWord').value === w.word;
      document.getElementById('weMeaning').value = 'TEST-MEANING';
      document.getElementById('weSave').click();
      var saved = wordEdits[id] && wordEdits[id].meaning;
      var shown = findWordById(id).meaning;
      var delVisible = getComputedStyle(document.getElementById('weDelete')).display !== 'none';
      openWordEditor(id);
      document.getElementById('weReset').click();
      var afterReset = wordEdits[id] ? wordEdits[id].meaning : null;
      var restored = findWordById(id).meaning;
      closeWordEditor();
      return { opened:opened, wordVal:wordVal, saved:saved, shown:shown, delVisible:delVisible, afterReset:afterReset, restoredSame: restored===orig };`);
    check('A4 editor open/save/reset', r && r.opened && r.wordVal && r.shown === 'TEST-MEANING' && r.delVisible && !r.afterReset && r.restoredSame, r);
  }

  /* A5 normal study happy path */
  let wid5 = null;
  {
    const r = await ev(`
      startGroupByIndex(0, 0);
      var t0 = currentTask(), w0 = currentWord();
      var view0 = document.getElementById('studyView').classList.contains('active');
      var len0 = currentStudyList.length;
      goToChoiceStage();
      var len1 = currentStudyList.length;
      var idxChoice = __A.jumpTo(w0.id, STAGE_CHOICE);
      var optCount = document.querySelectorAll('.option-btn').length;
      document.querySelector('.option-btn[data-correct="1"]').click();
      return { view0:view0, len0:len0, len1:len1, optCount:optCount, choiceIdx:idxChoice, stageNow: progress[w0.id].stage, wid:String(w0.id) };`);
    wid5 = r && r.wid;
    check('A5 flip -> choice (4 options, queued)', r && r.view0 && r.len0 === 10 && r.len1 === 11 && r.optCount === 4 && r.choiceIdx === 9, r);
  }
  await sleep(900);
  {
    const r = await ev(`
      var wid = '${wid5}';
      var len2 = currentStudyList.length;
      var idxSpell = __A.jumpTo(wid, STAGE_SPELL);
      var hasInput = !!document.getElementById('spellInput');
      document.getElementById('spellInput').value = findWordById(wid).word;
      handleSpellingSubmit(false);
      await new Promise(function(res){ setTimeout(res, 900); });
      var p = progress[wid];
      return { idxSpell:idxSpell, len2:len2, hasInput:hasInput, status:p.status, stage:p.stage, known:__A.known() };`);
    check('A5b spell -> mastered', r && r.hasInput && r.status === 'known' && r.stage === 3, r);
  }

  /* A6 choice wrong */
  {
    const r = await ev(`
      startGroupByIndex(0, 1);
      var w = currentWord(), wid = String(w.id);
      goToChoiceStage();
      __A.jumpTo(wid, STAGE_CHOICE);
      var wrong = document.querySelector('.option-btn[data-correct="0"]');
      var wrongId = wrong.dataset.id;
      var lenBefore = currentStudyList.length;
      wrong.click();
      var tail = currentStudyList[currentStudyList.length-1];
      var cont = document.querySelector('[data-act="choice-continue"]');
      cont.click();
      var card = document.getElementById('flipCard');
      return { lenBefore:lenBefore, lenAfter:currentStudyList.length, tailOk: tail && String(tail.wordId)===String(wrongId) && String(tail.wordId)!==wid,
        flipped: card ? card.classList.contains('flipped') : null, stage: progress[wid].stage };`);
    check('A6 wrong -> both requeued + back flipped', r && r.lenAfter === r.lenBefore + 2 && r.tailOk && r.flipped === true && r.stage === 0, r);
  }

  /* A7 mark unknown in group study */
  {
    const r = await ev(`
      startGroupByIndex(0, 2);
      var w = currentWord(), wid = String(w.id), len0 = currentStudyList.length;
      var before = w.word;
      stayAtFlipStage();
      var after = currentWord() ? currentWord().word : null;
      return { len0:len0, len1:currentStudyList.length, moved: before !== after,
        tail: String(currentStudyList[currentStudyList.length-1].wordId)===wid, unknown: progress[wid].unknownCount };`);
    check('A7 mark-unknown requeues to tail', r && r.len1 === r.len0 + 1 && r.moved && r.tail && r.unknown >= 1, r);
  }

  /* A8 write book flow */
  let writeId = null;
  {
    const r = await ev(`
      startWriteBookStudy();
      var w = currentWord();
      var front = document.querySelector('.flip-front');
      var cnHead = w.meaning.split('\\n')[0].slice(0,4);
      var cn = front ? front.textContent.indexOf(cnHead) >= 0 : false;
      var len0 = currentStudyList.length;
      goToChoiceStage();
      var hadSpellNow = !!document.getElementById('spellInput');
      return { word:w.word, isWrite:isWriteItem(w), len0:len0, len1:currentStudyList.length, hadSpellNow:hadSpellNow, cn:cn, stage:progress[w.id].stage, id:String(w.id) };`);
    writeId = r && r.id;
    check('A8 write: recall card then deferred spell', r && r.isWrite && r.hadSpellNow === false && r.len1 === r.len0 + 1 && r.cn, r);
  }

  /* A9 write spell + hint penalty */
  {
    const r = await ev(`
      var id = '${writeId}';
      __A.jumpTo(id, STAGE_SPELL);
      var hasInput = !!document.getElementById('spellInput');
      showSpellHint();
      var hintTxt = (document.getElementById('cardArea').textContent || '').indexOf('提示') >= 0 ? 'ok' : '';
      var w = findWordById(id);
      document.getElementById('spellInput').value = w.word;
      var lenBefore = currentStudyList.length;
      handleSpellingSubmit(false);
      await new Promise(function(res){ setTimeout(res, 1400); });
      var tail = currentStudyList[currentStudyList.length-1];
      return { hasInput:hasInput, hint:hintTxt.slice(0,8), lenBefore:lenBefore, lenAfter:currentStudyList.length,
        status:progress[id].status, stage:progress[id].stage, tailOk: tail && String(tail.wordId)===String(id) && tail.stage===0 };`);
    check('A9 write spell hint penalty', r && r.hasInput && r.hint.length > 0 && r.lenAfter === r.lenBefore + 1 && r.status === 'unknown' && r.tailOk, r);
  }

  /* A10 random ranges */
  {
    const r = await ev(`
      var res = {};
      ['all','unknown','hard','spell'].forEach(function(k){
        try { startRandomModeByRange(k); res[k] = { mode:currentStudyMode, len:currentStudyList.length, title:(document.getElementById('studyTitle')||{}).textContent }; }
        catch(e){ res[k] = { err:String(e) }; }
      });
      return res;`);
    const ok = r && ['all','unknown','hard','spell'].every((k) => r[k] && !r[k].err && r[k].len > 0);
    check('A10 random ranges', ok, r);
  }

  /* A11 keyboard answer */
  {
    const r = await ev(`
      startGroupByIndex(0, 0);
      var w = currentWord();
      goToChoiceStage();
      __A.jumpTo(w.id, STAGE_CHOICE);
      document.dispatchEvent(new KeyboardEvent('keydown', { key:'1', bubbles:true }));
      return { dimmed: document.querySelectorAll('.option-btn.dim').length, answered: !!document.querySelector('.quiz-card[data-answered]') };`);
    check('A11 keyboard 1-4 answers', r && r.answered === true, r);
  }

  /* A12 completion screen */
  {
    const r = await ev(`
      startGroupByIndex(0, 0);
      currentStudyList.forEach(function(t){ var p=progress[t.wordId]||(progress[t.wordId]=defaultProgress()); p.stage=3; p.status='known'; });
      currentIndex = currentStudyList.length-1;
      goNext();
      var complete = !!document.querySelector('.complete-card');
      var counter = __A.txt('studyCounter');
      var btns = [].map.call(document.querySelectorAll('.complete-card button'), function(b){return b.textContent;});
      document.querySelector('.complete-card .ghost-btn').click();
      var restarted = currentStudyList.length;
      backHome();
      var home = document.getElementById('homeView').style.display !== 'none';
      return { complete:complete, counter:counter, btns:btns, restarted:restarted, home:home };`);
    check('A12 completion + repeat + home', r && r.complete && r.counter === '已完成' && r.restarted > 0 && r.home, r);
  }

  console.log(JSON.stringify({ results: out, errors: errors.slice(0, 5) }, null, 2));
  const failed = out.filter((x) => !x.pass);
  console.log('\n' + (failed.length ? 'FAILED: ' + failed.map((f) => f.name).join(' | ') : 'ALL PASS (' + out.length + ')'));
  ws.close(); server.close(); process.exit(0);
})();
