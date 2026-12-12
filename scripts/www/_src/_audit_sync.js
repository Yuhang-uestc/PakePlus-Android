/* 云同步 / 词库热更新 回归测试：本地 mock WebDAV + 本地词库 JSON */
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const APP_PORT = 8850;
const DAV_PORT = 8849;

const davStore = new Map();
let bankPayload = null;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'OPTIONS, GET, PUT, PROPFIND, DELETE, HEAD',
  'Access-Control-Allow-Headers': 'authorization, depth, content-type, cache-control',
  'Access-Control-Max-Age': '600'
};

function send(res, code, body, extra) {
  res.writeHead(code, Object.assign({ 'Content-Type': 'text/plain; charset=utf-8' }, cors, extra || {}));
  res.end(body == null ? '' : body);
}

const appServer = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  if (url === '/wordbank.json') {
    res.writeHead(200, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, cors));
    res.end(JSON.stringify(bankPayload));
    return;
  }
  const file = path.join(ROOT, url === '/' ? 'index.html' : url);
  if (!fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(fs.readFileSync(file));
});

const davServer = http.createServer((req, res) => {
  const method = req.method.toUpperCase();
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  if (method === 'OPTIONS') { send(res, 204, ''); return; }
  if (method === 'PROPFIND') { send(res, 207, '<?xml version="1.0"?><D:multistatus xmlns:D="DAV:"></D:multistatus>', { 'Content-Type': 'application/xml; charset=utf-8' }); return; }
  if (method === 'PUT') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => { davStore.set(url, body); send(res, 201, ''); });
    return;
  }
  if (method === 'GET') {
    if (!davStore.has(url)) { send(res, 404, 'not found'); return; }
    send(res, 200, davStore.get(url), { 'Content-Type': 'application/json; charset=utf-8' });
    return;
  }
  send(res, 405, 'no');
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function connect(port) {
  const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
  const page = list.filter((t) => t.type === 'page').pop();
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let seq = 0;
  const pend = new Map();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
  });
  await new Promise((r) => ws.addEventListener('open', r));
  const send2 = (method, params = {}) => new Promise((r) => {
    const id = ++seq;
    pend.set(id, r);
    ws.send(JSON.stringify({ id, method, params }));
  });
  const ev = async (expr) => {
    const r = await send2('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) return { __error: r.result.exceptionDetails.text };
    return r.result && r.result.result ? r.result.result.value : undefined;
  };
  return { ws, send: send2, ev };
}

(async () => {
  await new Promise((r) => appServer.listen(APP_PORT, '127.0.0.1', r));
  await new Promise((r) => davServer.listen(DAV_PORT, '127.0.0.1', r));

  const seed = JSON.parse(fs.readFileSync(path.join(ROOT, '_src', 'seed.json'), 'utf8'));
  const results = [];
  const check = (name, ok, extra) => {
    results.push({ name, ok: !!ok, extra: extra === undefined ? '' : extra });
    console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? '  ' + JSON.stringify(extra) : ''));
  };

  const { ws, send, ev } = await connect(APP_PORT);
  await send('Page.navigate', { url: 'http://127.0.0.1:' + APP_PORT + '/index.html?v=' + Date.now() });
  await sleep(1800);

  // 0) 干净环境
  await ev(`(function(){ try { localStorage.clear(); } catch (e) {} return 1; })()`);
  await send('Page.navigate', { url: 'http://127.0.0.1:' + APP_PORT + '/index.html?v=' + Date.now() });
  await sleep(1700);

  // 1) 设置面板
  const ui = await ev(`(function(){
    var gear = document.querySelector('[data-act="open-settings"]');
    var before = !document.getElementById('settingsModal').hidden;
    if (gear) gear.click();
    var m = document.getElementById('settingsModal');
    return { before: before, open: !m.hidden, env: document.getElementById('syncEnv').textContent };
  })()`);
  check('S1 设置面板可打开', ui && ui.open === true && ui.before === false, ui);

  // 2) 填配置
  const cfg = await ev(`(function(){
    function setv(id, v){ var el=document.getElementById(id); el.value=v; el.dispatchEvent(new Event('change',{bubbles:true})); }
    setv('setDavUrl','http://127.0.0.1:${DAV_PORT}/dav/');
    setv('setDavUser','tester');
    setv('setDavPass','secret');
    setv('setDavFile','cet6-backup.json');
    setv('setBankUrl','http://127.0.0.1:${APP_PORT}/wordbank.json');
    return JSON.parse(localStorage.getItem('cet6_sync_v1'));
  })()`);
  check('S2 配置已保存', cfg && cfg.davUrl && cfg.bankUrl && cfg.davUser === 'tester', cfg && cfg.davUrl);

  // 3) 测试连接
  await ev(`document.getElementById('btnDavTest').click(); 1`);
  await sleep(900);
  const testToast = await ev(`(function(){ var t=document.querySelectorAll('.toast'); return t.length? t[t.length-1].textContent : ''; })()`);
  check('S3 连接测试成功', /连接成功/.test(testToast || ''), testToast);

  // 4) 造一点本地进度，然后上传
  const marked = await ev(`(function(){
    var w = getAllWords().filter(function(x){ return !x.isDerivative; })[5];
    progress[w.id] = { status:'known', stage:3, reviewStage:1, unknownCount:0, learnDate: getTodayStr(), lastReview: getTodayStr() };
    saveProgress(); updateHomeStats();
    return { id: String(w.id), known: getAllWords().filter(function(x){ return progress[x.id] && progress[x.id].status==='known'; }).length };
  })()`);
  await sleep(200);
  await ev(`document.getElementById('btnDavPush').click(); 1`);
  await sleep(1200);
  check('S4 上传成功', davStore.has('/dav/cet6-backup.json'), Array.from(davStore.keys()));
  const uploaded = davStore.get('/dav/cet6-backup.json') || '{}';
  const upObj = JSON.parse(uploaded);
  check('S5 上传内容含进度', upObj && upObj.data && upObj.counts && upObj.counts.words > 300, upObj && upObj.counts);

  // 5) 云端比本机新 → 启动检查应出提示条（直接调函数）
  const tip = await ev(`(function(){
    var meta = JSON.parse(localStorage.getItem('cet6_meta_v1')||'{}');
    meta.savedAt = Date.now() - 3600*1000;
    localStorage.setItem('cet6_meta_v1', JSON.stringify(meta));
    showSyncTip('2026-12-11T03:00:00.000Z');
    var el = document.getElementById('syncTip');
    return { hidden: el.hidden, text: document.getElementById('syncTipText').textContent };
  })()`);
  check('S6 云端更新提示条', tip && tip.hidden === false && /云端有更新/.test(tip.text), tip);

  // 6) 从云端恢复（走导入面板选「覆盖」）
  await ev(`document.getElementById('syncTipRestore').click(); 1`);
  await sleep(900);
  const dlg = await ev(`(function(){
    var btns = Array.from(document.querySelectorAll('.modal-layer:not([hidden]) button'));
    return btns.map(function(b){ return b.textContent.trim(); });
  })()`);
  check('S7 恢复弹确认框', Array.isArray(dlg) && dlg.some((t) => t.indexOf('继续') >= 0), dlg);
  await ev(`(function(){
    var btns = Array.from(document.querySelectorAll('.modal-layer:not([hidden]) button'));
    var b = btns.filter(function(x){ return x.textContent.trim()==='继续'; })[0];
    if (b) b.click();
    return 1;
  })()`);
  await sleep(900);
  const importBtns = await ev(`(function(){
    return Array.from(document.querySelectorAll('.modal-layer:not([hidden]) button')).map(function(b){ return b.textContent.trim(); });
  })()`);
  check('S8 打开导入面板', Array.isArray(importBtns) && importBtns.some((t) => t.indexOf('覆盖') >= 0), importBtns);
  await ev(`(function(){
    var btns = Array.from(document.querySelectorAll('.modal-layer:not([hidden]) button'));
    var b = btns.filter(function(x){ return x.textContent.indexOf('覆盖') >= 0; })[0];
    if (b) b.click();
    return 1;
  })()`);
  await sleep(2200); // 覆盖导入会 reload

  const after = await ev(`(function(){
    var meta = JSON.parse(localStorage.getItem('cet6_meta_v1')||'{}');
    var known = getAllWords().filter(function(x){ return progress[x.id] && progress[x.id].status==='known'; }).length;
    return { known: known, boot: !!document.querySelector('.unit-block'), savedAt: meta.savedAt };
  })()`);
  check('S9 覆盖恢复后页面正常', after && after.boot === true, after);

  // 7) 词库热更新：远端 v99，多一个单元
  bankPayload = {
    version: 99,
    updatedAt: new Date().toISOString(),
    units: seed.units.concat([seed.unit1201]).map((u, i) => (i === 0 ? Object.assign({}, u, {
      groups: u.groups.concat([{ id: 'hot_g1', name: '热更新测试组', words: [{ id: 'hot_w1', word: 'hotupdateword', cefr: 'C1', meaning: '热更新测试词', isWritePhrase: false }] }])
    }) : u)),
    customWords: seed.customWords,
    writePhrases: seed.writePhrases
  };
  const beforeBank = await ev(`(function(){ var m=JSON.parse(localStorage.getItem('cet6_meta_v1')||'{}'); return { units: UNITS.length, words: getAllWords().length, ver: m.contentVersion||1, hasHot: !!getAllWords().filter(function(w){return w.word==='hotupdateword';}).length }; })()`);
  await ev(`document.getElementById('btnBankCheck').click(); 1`);
  await sleep(1400);
  const afterBank = await ev(`(function(){
    var m=JSON.parse(localStorage.getItem('cet6_meta_v1')||'{}');
    return { units: UNITS.length, words: getAllWords().length, ver: m.contentVersion||1, hasHot: !!getAllWords().filter(function(w){return w.word==='hotupdateword';}).length, domHot: !![].filter.call(document.querySelectorAll('.mini-word-text'), function(el){ return el.textContent === 'hotupdateword'; }).length, bankVer: document.getElementById('bankVer').textContent };
  })()`);
  check('S10 词库热更新生效', afterBank && afterBank.hasHot === true && afterBank.ver === 99 && afterBank.words > beforeBank.words && afterBank.domHot === true, { before: beforeBank, after: afterBank });

  // 8) 删除的词不会被热更新加回来
  const del = await ev(`(function(){
    var w = getAllWords().filter(function(x){ return x.word==='hotupdateword'; })[0];
    var ok = deleteCourseWord(w.id);
    return { ok: ok, gone: !getAllWords().filter(function(x){ return x.word==='hotupdateword'; }).length, tombs: JSON.parse(localStorage.getItem('cet6_deleted_word_ids_v1')||'[]') };
  })()`);
  await sleep(400);
  bankPayload = Object.assign({}, bankPayload, { version: 100 });
  await ev(`document.getElementById('btnBankCheck').click(); 1`);
  await sleep(1400);
  const afterDel = await ev(`(function(){ return { stillGone: !getAllWords().filter(function(x){ return x.word==='hotupdateword'; }).length, ver: (JSON.parse(localStorage.getItem('cet6_meta_v1')||'{}').contentVersion||1) }; })()`);
  check('S11 删除的词不被热更新复活', del && del.gone === true && afterDel.stillGone === true, { del, afterDel });

  // 9) 恢复内置词库会清墓碑并找回
  const restored = await ev(`(function(){ return !!(typeof restoreBuiltinWordbank === 'function'); })()`);
  check('S12 恢复内置词库函数存在', restored === true);

  const errors = await ev(`window.__pageErrors || []`);
  check('S13 无脚本错误', !errors || errors.length === 0, errors);

  console.log('\n' + JSON.stringify({ total: results.length, passed: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).map((r) => r.name) }));
  ws.close();
  appServer.close();
  davServer.close();
  setTimeout(() => process.exit(0), 200);
})().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});
