const http = require('http');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const PORT = 8901;

const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(p)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(fs.readFileSync(p));
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
  const page = list.filter((t) => t.type === 'page').pop();
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0; const pend = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
  await new Promise((r) => ws.addEventListener('open', r));
  const send = (m, p = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
  const ev = async (x) => {
    const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) return { __ex: JSON.stringify(r.result.exceptionDetails).slice(0, 500) };
    return r.result?.result?.value;
  };
  const shot = async (n) => {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(ROOT, '_shots', n), Buffer.from(r.result.data, 'base64'));
  };

  await send('Emulation.setDeviceMetricsOverride', { width: 900, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/index.html?v=' + Date.now() });
  await sleep(1800);

  const out = {};
  out.hasBox = await ev(`!!document.getElementById('searchInput')`);

  // 1) 前缀搜索
  out.prefix = await ev(`(async function(){
    var i=document.getElementById('searchInput'); i.value='amb'; i.dispatchEvent(new Event('input',{bubbles:true}));
    await new Promise(r=>setTimeout(r,120));
    var items=[].slice.call(document.querySelectorAll('.sr-item'));
    return {n:items.length, words:items.map(function(x){return x.querySelector('.sr-word').textContent}), shown:!document.getElementById('searchResults').hidden};
  })()`);
  await shot('search-desktop.png');

  // 2) 中文搜索
  out.cn = await ev(`(async function(){
    var i=document.getElementById('searchInput'); i.value='野心'; i.dispatchEvent(new Event('input',{bubbles:true}));
    await new Promise(r=>setTimeout(r,120));
    var items=[].slice.call(document.querySelectorAll('.sr-item'));
    return {n:items.length, first:items[0]?items[0].textContent:''};
  })()`);

  // 3) 无结果
  out.empty = await ev(`(async function(){
    var i=document.getElementById('searchInput'); i.value='zzzzqqq'; i.dispatchEvent(new Event('input',{bubbles:true}));
    await new Promise(r=>setTimeout(r,120));
    return document.querySelector('.sr-empty')?document.querySelector('.sr-empty').textContent:'MISS';
  })()`);

  // 4) 键盘：amb → 下移到第 2 个 → Enter 跳转
  out.jump = await ev(`(async function(){
    var i=document.getElementById('searchInput'); i.value='congr'; i.dispatchEvent(new Event('input',{bubbles:true}));
    await new Promise(r=>setTimeout(r,120));
    i.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));
    i.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
    await new Promise(r=>setTimeout(r,700));
    var block=document.querySelector('.unit-block[data-book="u_1201"]');
    var row=document.querySelector('.mini-word-item.flash');
    return {
      resultsClosed: document.getElementById('searchResults').hidden,
      flashWord: row ? row.querySelector('.mini-word-text').textContent : '',
      flashVisible: row ? row.getBoundingClientRect().top < window.innerHeight && row.getBoundingClientRect().bottom > 0 : false,
      unitOpen: block ? block.classList.contains('open') : null
    };
  })()`);
  await shot('search-jump.png');

  // 5) 生词本 / 写译库 跳转
  out.jumpCustom = await ev(`(async function(){
    var w=getAllWords().filter(function(x){return x.unitId==='custom_book';})[0];
    jumpToSearchedWord(w.id);
    await new Promise(r=>setTimeout(r,600));
    var block=document.querySelector('.unit-block[data-book="custom"]');
    var card=block?block.querySelector('.group-card'):null;
    return {opened: block?block.classList.contains('open'):null, groupOpen: card?card.classList.contains('open'):null, row: !!document.querySelector('.unit-block[data-book="custom"] .mini-word-item.flash')};
  })()`);

  out.jumpWrite = await ev(`(async function(){
    var w=getAllWords().filter(function(x){return x.unitId==='write_book';})[0];
    jumpToSearchedWord(w.id);
    await new Promise(r=>setTimeout(r,600));
    var block=document.querySelector('.unit-block[data-book="write"]');
    return {opened: block?block.classList.contains('open'):null, row: !!document.querySelector('.unit-block[data-book="write"] .mini-word-item.flash')};
  })()`);

  // 6) 清空按钮 + 斜杠快捷键
  out.clear = await ev(`(async function(){
    var i=document.getElementById('searchInput'); i.value='abc'; i.dispatchEvent(new Event('input',{bubbles:true}));
    await new Promise(r=>setTimeout(r,80));
    document.getElementById('searchClear').click();
    await new Promise(r=>setTimeout(r,80));
    return {val:i.value, hidden:document.getElementById('searchResults').hidden};
  })()`);
  out.slash = await ev(`(async function(){
    document.body.focus();
    document.dispatchEvent(new KeyboardEvent('keydown',{key:'/',bubbles:true}));
    await new Promise(r=>setTimeout(r,60));
    return document.activeElement && document.activeElement.id;
  })()`);

  // 7) 移动端截图
  await ev(`document.getElementById('searchInput').blur()`);
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await sleep(400);
  await ev(`(async function(){ var i=document.getElementById('searchInput'); i.value='con'; i.dispatchEvent(new Event('input',{bubbles:true})); })()`);
  await sleep(250);
  await shot('search-mobile.png');

  out.pageErrors = await ev(`window.__errCount || 0`);
  console.log(JSON.stringify(out, null, 1));
  ws.close(); server.close(); process.exit(0);
})();
