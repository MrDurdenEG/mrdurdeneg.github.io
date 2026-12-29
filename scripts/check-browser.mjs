import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { readFile, writeFile, mkdir, mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';

const preview = path.resolve('.preview/screenshots');
const publicDir = path.resolve('public');
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.xml': 'application/xml', '.png': 'image/png', '.webp': 'image/webp' };
const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    let filename = path.resolve(publicDir, '.' + pathname);
    if (!filename.startsWith(publicDir + path.sep) && filename !== publicDir) throw new Error('Invalid path');
    if (pathname.endsWith('/')) filename = path.join(filename, 'index.html');
    const data = await readFile(filename);
    response.writeHead(200, { 'Content-Type': mime[path.extname(filename)] || 'application/octet-stream' });
    response.end(data);
  } catch { response.writeHead(404); response.end('Not found'); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const baseURL = `http://127.0.0.1:${server.address().port}`;
const candidates = [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'];
const executable = candidates.find(candidate => candidate && existsSync(candidate));
if (!executable) { server.close(); throw new Error('Chrome not found. Set CHROME_BIN to its executable path.'); }
await mkdir(preview, { recursive: true });
const profile = await mkdtemp(path.join(path.dirname(preview), 'chrome-profile-'));
const chrome = spawn(executable, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--disable-extensions', '--disable-background-networking', '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0',
  `--user-data-dir=${profile}`, 'about:blank',
], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
let browserError = '';
chrome.stderr.on('data', data => { browserError = (browserError + data.toString()).slice(-2000); });
chrome.on('error', error => { browserError = error.message; });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let socket;
let id = 0;
const pending = new Map();
const consoleErrors = [];
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const callId = ++id;
    const timeout = setTimeout(() => { pending.delete(callId); reject(new Error(`Timeout: ${method}`)); }, 20000);
    pending.set(callId, { resolve, reject, timeout });
    socket.send(JSON.stringify({ id: callId, method, params }));
  });
}
async function evaluate(expression) {
  const response = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (response.exceptionDetails) throw new Error(JSON.stringify(response.exceptionDetails));
  return response.result?.value;
}
async function waitFor(expression) {
  for (let n = 0; n < 100; n++) { if (await evaluate(expression)) return; await pause(50); }
  throw new Error(`Condition failed: ${expression}`);
}
async function navigate(route) {
  await send('Page.navigate', { url: `${baseURL}${route}` });
  await waitFor(`location.pathname === ${JSON.stringify(route)} && document.readyState === 'complete' && !!document.querySelector('.site-footer')`);
  await pause(150);
}
async function size(width, height) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });
}
async function screenshot(name, fullPage = false) {
  const options = { format: 'png', captureBeyondViewport: fullPage };
  if (fullPage) {
    const metrics = await send('Page.getLayoutMetrics');
    options.clip = { x: 0, y: 0, width: metrics.cssContentSize.width, height: metrics.cssContentSize.height, scale: 1 };
  }
  const image = await send('Page.captureScreenshot', options);
  await writeFile(path.join(preview, name), Buffer.from(image.data, 'base64'));
}
async function noOverflow(label) {
  const overflow = await evaluate(`({ width:innerWidth, scroll:document.documentElement.scrollWidth, offenders:[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1 && getComputedStyle(e).position!=='fixed').slice(0,8).map(e=>e.tagName+'.'+e.className) })`);
  assert.ok(overflow.scroll <= overflow.width + 1, `${label}: ${JSON.stringify(overflow)}`);
}

const report = [];
try {
  let devtools;
  for (let n = 0; n < 100; n++) {
    try { devtools = (await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).trim().split(/\r?\n/); break; }
    catch { await pause(100); }
  }
  if (!devtools) throw new Error('Headless Chrome did not start: ' + browserError);
  const targets = await (await fetch(`http://127.0.0.1:${devtools[0]}/json/list`)).json();
  const targetUrl = targets.find(target => target.type === 'page').webSocketDebuggerUrl;
  socket = new WebSocket(targetUrl);
  await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', event => reject(event.error || new Error(event.message || 'WebSocket unavailable')), { once: true }); });
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const call = pending.get(message.id);
      if (!call) return;
      clearTimeout(call.timeout); pending.delete(message.id);
      if (message.error) call.reject(new Error(JSON.stringify(message.error)));
      else call.resolve(message.result || {});
    } else if (message.method === 'Runtime.exceptionThrown') consoleErrors.push(message.params.exceptionDetails.text);
  });
  await send('Page.enable');
  await send('Page.bringToFront');
  await send('Runtime.enable');
  await send('Browser.grantPermissions', { origin: baseURL, permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] });
  await size(1440, 1060);
  await navigate('/');
  assert.equal(await evaluate(`document.querySelector('h1').innerText`), 'Follow the flaw.\nFind the story.');
  await noOverflow('desktop home');
  await screenshot('desktop-home.png', true);
  report.push('Desktop homepage renders without horizontal overflow.');

  await evaluate(`document.querySelector('.theme-toggle').click()`);
  assert.equal(await evaluate(`document.documentElement.dataset.theme`), 'light');
  await screenshot('desktop-light.png', true);
  await send('Page.reload');
  await waitFor(`document.readyState === 'complete'`);
  assert.equal(await evaluate(`document.documentElement.dataset.theme`), 'light');
  await evaluate(`document.querySelector('.theme-toggle').click()`);
  report.push('Light/dark switching persists across a reload.');

  await evaluate(`document.querySelector('[data-search-open]').click()`);
  await waitFor(`document.getElementById('search-results').children.length===1`);
  assert.equal(await evaluate(`document.activeElement.id`), 'search-input');
  await evaluate(`document.getElementById('search-input').value='SSTI'; document.getElementById('search-input').dispatchEvent(new Event('input'))`);
  await waitFor(`document.getElementById('search-status').textContent.includes('1 writeup found')`);
  await screenshot('search.png');
  await evaluate(`document.getElementById('search-input').value='nonexistent-topic-xyz'; document.getElementById('search-input').dispatchEvent(new Event('input'))`);
  await waitFor(`document.getElementById('search-status').textContent.includes('0 writeups found')`);
  assert.equal(await evaluate(`document.getElementById('search-results').children.length`), 0);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await waitFor(`!document.getElementById('search-dialog').open`);
  assert.equal(await evaluate(`document.activeElement.hasAttribute('data-search-open')`), true);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: '/', code: 'Slash', windowsVirtualKeyCode: 191 });
  await waitFor(`document.getElementById('search-dialog').open`);
  await evaluate(`document.getElementById('search-dialog').close()`);
  report.push('Search finds article topics; empty results, keyboard shortcut, Escape, and focus restoration work.');

  for (const route of ['/posts/', '/tags/', '/tags/ssti/', '/categories/', '/categories/writeups/', '/about/', '/404.html']) {
    await navigate(route);
    await noOverflow(`desktop ${route}`);
    assert.ok(await evaluate(`document.querySelector('h1').textContent.length>0`));
  }
  report.push('Writeups, topics, tag archives, categories, About, and 404 pages render.');

  await navigate('/posts/post1/');
  await waitFor(`document.querySelectorAll('.copy-button').length>0`);
  assert.equal(await evaluate(`document.querySelectorAll('.prose img').length`), 26);
  assert.equal(await evaluate(`document.querySelectorAll('.toc nav a').length`), 3);
  await noOverflow('desktop article');
  await screenshot('desktop-article.png');
  const expectedCode = await evaluate(`document.querySelector('.highlight code').textContent`);
  await evaluate(`document.querySelector('.copy-button').click()`);
  await waitFor(`document.querySelector('.copy-button').textContent.includes('Copied')`);
  assert.equal(await evaluate(`navigator.clipboard.readText()`), expectedCode);
  await evaluate(`document.querySelectorAll('.prose h2')[1].scrollIntoView()`);
  await pause(750);
  assert.ok(await evaluate(`document.querySelector('.toc a.active').hash===('#'+document.querySelectorAll('.prose h2')[1].id)`));
  assert.notEqual(await evaluate(`document.querySelector('.reading-progress>div').style.transform`), 'scaleX(0)');
  report.push('Article screenshots, code copying, active table of contents, and reading progress work.');

  for (const width of [320, 390, 768]) {
    await size(width, 844);
    for (const route of ['/', '/posts/', '/tags/', '/about/', '/posts/post1/']) {
      await navigate(route);
      await noOverflow(`${width}px ${route}`);
    }
  }
  report.push('Homepage, archives, topics, About, and article fit 320px, 390px, and 768px viewports.');
  await size(390, 844);
  await navigate('/');
  await screenshot('mobile-home.png', true);
  await navigate('/posts/post1/');
  await screenshot('mobile-article.png');
  assert.deepEqual(consoleErrors, []);
  report.push('No uncaught JavaScript exceptions.');
  await writeFile(path.join(preview, 'browser-report.json'), JSON.stringify({ checks: report, consoleErrors }, null, 2));
  console.log(JSON.stringify({ checks: report, consoleErrors }, null, 2));
} finally {
  if (socket?.readyState === WebSocket.OPEN) { try { await send('Browser.close'); } catch {} socket.close(); }
  chrome.kill();
  await new Promise(resolve => server.close(resolve));
}
