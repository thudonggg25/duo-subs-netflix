/*
 * Test đầu-cuối thuyết minh: tiện ích thật trong Chromium, trang www.netflix.com giả (chặn mạng, không ra ngoài).
 *
 *   node tests/thuyet-minh/e2e.mjs [địa chỉ máy đọc thật] [thư mục lưu ảnh]
 *
 * Đặt NDS_CHROME=1 để thử bằng Chrome cài trên máy (hồ sơ tạm riêng) thay cho Chromium của Playwright.
 * Không đưa địa chỉ thì dùng máy đọc giả trên máy này. Cần Playwright (NODE_PATH hoặc npm i playwright).
 */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const ext = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const [realServer, shots] = process.argv.slice(2);
let failures = 0;
const check = (ok, msg) => {
  console.log((ok ? '  ✓ ' : '  ✗ ') + msg);
  if (!ok) failures++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function wav(seconds, rate = 8000, freq = 0) {
  const n = seconds * rate;
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n && freq; i++) b.writeInt16LE(Math.round(3000 * Math.sin((2 * Math.PI * freq * i) / rate)), 44 + i * 2);
  return b;
}

const vtt = (cues) =>
  'WEBVTT\n\n' + cues.map(([a, b, t]) => `00:00:${String(a).padStart(2, '0')}.000 --> 00:00:${String(b).padStart(2, '0')}.000\n${t}`).join('\n\n') + '\n';
const SUBS = {
  'vi.vtt': vtt([[2, 4, '[tiếng chuông] Tôi không nghĩ là'], [4, 6, 'anh ta sẽ quay lại đâu.'], [12, 14, '- Cô là ai?\n- Không ai cả.'], [40, 43, 'Đi ngay thôi, họ sắp tới rồi.']]),
  'en.vtt': vtt([[2, 6, "I don't think he is coming back."], [12, 14, '- Who are you?\n- Nobody.'], [40, 43, 'We have to go, they are coming.']]),
  'zh-Hans.vtt': vtt([[2, 6, '我觉得他不会回来了。']]),
  'ja.vtt': vtt([[2, 6, '彼は戻らないと思う。']]),
};
const track = (language, label) => ({ id: language, language, label, kind: 'subtitles', status: 'text', forced: false, format: 'webvtt-lssdh-ios8', url: `https://x.nflxvideo.net/${language}.vtt` });
const manifest = (id, tracks) => ({ movieId: id, tracks, receivedAt: Date.now() });
const PAGE = `<!doctype html><meta charset="utf-8"><title>Netflix</title><body style="margin:0;background:#223">
<div class="watch-video" style="position:relative;width:100vw;height:100vh"><video src="/media.wav" style="width:100%;height:100%"></video></div>`;

// Máy đọc giả: chỉ trả lời khi có đúng tiêu đề CORS như máy thật.
const log = [];
const fake = http.createServer((req, res) => {
  const cors = { 'access-control-allow-origin': req.headers.origin || '', 'access-control-allow-headers': 'content-type' };
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    if (req.method === 'OPTIONS') return res.writeHead(204, cors).end();
    if (req.url === '/voices') return res.writeHead(200, cors).end(JSON.stringify({ voices: [{ name: 'Ngọc Huyền', about: 'nữ, miền Bắc, tự nhiên' }] }));
    log.push({ ...JSON.parse(body), origin: req.headers.origin });
    res.writeHead(200, { ...cors, 'content-type': 'audio/wav' }).end(wav(2, 8000, 440));
  });
});
await new Promise((r) => fake.listen(0, '127.0.0.1', r));
const server = realServer || `http://127.0.0.1:${fake.address().port}`;

const chrome = !!process.env.NDS_CHROME; // Chrome bản thường không nhận --load-extension, phải nạp qua CDP
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'nds-'));
const ctx = await chromium.launchPersistentContext(profile, {
  channel: chrome ? 'chrome' : 'chromium',
  ignoreDefaultArgs: chrome ? ['--disable-extensions'] : [],
  headless: true,
  viewport: { width: 1920, height: 911 },
  args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'].concat(
    chrome ? ['--enable-unsafe-extension-debugging'] : [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`]
  ),
});
try {
  const MEDIA = wav(60);
  await ctx.route(/netflix\.com|nflxvideo\.net|nflxext\.com/, (route) => {
    const u = new URL(route.request().url());
    if (u.hostname.endsWith('nflxvideo.net')) {
      return route.fulfill({ body: SUBS[u.pathname.slice(1)], headers: { 'access-control-allow-origin': '*' } });
    }
    if (u.pathname === '/media.wav') {
      const m = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range || 'bytes=0-');
      const a = +m[1];
      const b = m[2] ? +m[2] : MEDIA.length - 1;
      return route.fulfill({ status: 206, body: MEDIA.subarray(a, b + 1), headers: { 'content-type': 'audio/wav', 'accept-ranges': 'bytes', 'content-range': `bytes ${a}-${b}/${MEDIA.length}` } });
    }
    return route.fulfill({ body: PAGE, contentType: 'text/html', headers: { 'content-security-policy': "media-src 'self'; connect-src 'self' https://*.nflxvideo.net" } });
  });
  if (chrome) await (await ctx.browser().newBrowserCDPSession()).send('Extensions.loadUnpacked', { path: ext });
  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  const tab = await ctx.newPage();
  tab.on('pageerror', (e) => check(false, 'Lỗi trang: ' + e.message));
  const open = async (id, tracks) => {
    await tab.goto('https://www.netflix.com/watch/' + id);
    await tab.waitForSelector('.nds-root', { state: 'attached' });
    await tab.evaluate((p) => window.postMessage({ source: 'NDS_PAGE', type: 'manifest', payload: p }, location.origin), manifest(id, tracks));
  };
  const vol = () => tab.$eval('video', (v) => v.volume);
  const waitVol = (fn, timeout = 8000) => tab.waitForFunction(fn, null, { timeout, polling: 50 }).then(() => true, () => false);
  const panel = async () => {
    await tab.mouse.move(400, 400);
    await tab.mouse.move(420, 420);
    await tab.click('.nds-button:last-child');
    await tab.click('.nds-tabs [data-tab="narr"]');
  };
  const status = () => tab.$eval('.nds-page:not([hidden]) .nds-cell:has(input[aria-label="Thuyết minh"]) .nds-sub', (e) => e.textContent);
  const shot = (name) => shots && tab.screenshot({ path: path.join(shots, name + '.png') });
  const narrSwitch = '.nds-switch:has(input[aria-label="Thuyết minh"])';
  const saved = () => sw.evaluate(async () => (await chrome.storage.local.get('ndsSettings')).ndsSettings);

  await sw.evaluate(() => chrome.storage.local.set({ ndsSettings: { uiLang: 'vi' } }));
  await open('1', [track('en', 'Tiếng Anh'), track('vi', 'Tiếng Việt')]);
  await panel();
  check((await status()).startsWith('Đọc phụ đề'), 'Mặc định tắt: ' + (await status()));
  await shot('1-tat');

  // Địa chỉ sai → báo chưa nối được, hiện ô địa chỉ.
  await tab.click(narrSwitch);
  await tab.waitForSelector('.nds-text:visible', { timeout: 15000 });
  check((await status()).startsWith('Chưa nối được'), 'Sai địa chỉ: ' + (await status()));
  await shot('2-chua-noi');

  // Gõ địa chỉ gọn, không cần http://
  await tab.fill('.nds-text', server.replace('http://', ''));
  await tab.press('.nds-text', 'Enter');
  const ok = await tab.waitForFunction(() => /Đang đọc/.test(document.querySelector('.nds-panel').textContent), null, { timeout: 60000 }).then(() => true, () => false);
  check(ok, 'Nối được máy đọc từ trang https: ' + (await status()));
  await sleep(500);
  check((await saved()).narration.server === server, 'Lưu địa chỉ');
  const voices = await tab.$$eval('select[aria-label="Giọng đọc"] option', (o) => o.map((x) => x.textContent));
  check(voices.length >= 2 && voices.some((v) => v.startsWith('Ngọc Huyền (nữ')), `Có ${voices.length - 1} giọng: ${voices.slice(0, 4).join(' | ')}`);
  await shot('3-dang-doc');

  // Thanh kéo: giữ chuột kéo, giá trị đổi ngay lúc đang kéo.
  const drag = async (label, to) => {
    const b = await (await tab.$(`input[type="range"][aria-label="${label}"]`)).boundingBox();
    const y = b.y + b.height / 2;
    const at = (p) => b.x + 10 + (b.width - 20) * p;
    const now = await tab.$eval(`input[type="range"][aria-label="${label}"]`, (e) => (e.value - e.min) / (e.max - e.min));
    await tab.mouse.move(at(now), y);
    await tab.mouse.down();
    await tab.mouse.move(at((now + to) / 2), y, { steps: 8 });
    const mid = await tab.$eval(`input[type="range"][aria-label="${label}"]`, (e) => +e.value);
    const size = await tab.$eval('.nds-block[data-idx="0"]', (e) => parseFloat(e.style.getPropertyValue('--nds-font-size')));
    await tab.mouse.move(at(to), y, { steps: 8 });
    await tab.mouse.up();
    return { mid, size };
  };
  await drag('Âm lượng phim', 0.6);
  await drag('Âm lượng thuyết minh', 0.8);
  await sleep(500);
  let n = (await saved()).narration;
  check(n.duck === 0.6 && Math.abs(n.volume - 1.6) < 0.05, `Kéo âm lượng phim ${n.duck}, thuyết minh ${n.volume}`);
  await tab.dblclick('input[aria-label="Âm lượng phim"]', { position: { x: 40, y: 16 } });
  await tab.dblclick('input[aria-label="Âm lượng thuyết minh"]', { position: { x: 40, y: 16 } });
  await sleep(500);
  n = (await saved()).narration;
  check(n.duck === 0.25 && n.volume === 1, 'Bấm đúp thanh kéo thì về mặc định');
  check((await tab.$$eval('.nds-page:not([hidden]) .nds-slide-head .nds-icon svg', (e) => e.length)) === 2, 'Hai thanh âm lượng có icon');

  // Tab Phụ đề: cỡ chữ đổi trên phim ngay lúc kéo, chỉnh đúng dòng đang chọn, đảo chỗ hai dòng.
  await tab.click('.nds-tabs [data-tab="subs"]');
  const before = await saved();
  const d = await drag('Cỡ chữ', 0.9);
  check(d.mid > before.styles[0].fontSize && Math.abs(d.size - (d.mid * 911) / 720) < 0.2, `Đang kéo thì chữ trên phim đã là ${d.mid}`);
  await shot('6-phu-de');
  await tab.click('.nds-sample[title*="Tiếng Việt"]');
  await tab.click('.nds-dot[title="Hồng"]');
  await tab.click('.nds-look:nth-child(4)');
  await shot('7-nen');
  await tab.click('.nds-swap');
  await sleep(500);
  const st = (await saved()).styles;
  check(st[0].fontSize > 50 && st[1].fontSize === before.styles[1].fontSize, 'Kéo cỡ chữ chỉ đổi dòng đang chọn');
  check(st[1].color === '#ff9ec4' && st[1].bgEnabled && st[1].effect === 'none' && st[0].color === '#ffffff', 'Màu và kiểu chỉ đổi dòng đang chọn');
  check(st[0].position.y === before.styles[1].position.y && st[1].position.y === before.styles[0].position.y, 'Đảo vị trí hai dòng');
  const tops = await tab.$$eval('.nds-block', (e) => e.slice(0, 2).map((x) => x.getBoundingClientRect().top));
  const rows = await tab.$$eval('.nds-sample', (e) => e.slice(0, 2).map((x) => x.getBoundingClientRect().top));
  check(tops[1] < tops[0] && rows[1] < rows[0], 'Phim và khung xem trước cùng thứ tự');
  await shot('8-da-dao');
  await tab.click('.nds-tabs [data-tab="more"]');
  await sleep(300);
  await shot('9-khac');
  await tab.mouse.click(300, 600); // đóng panel

  await sleep(realServer ? 6000 : 300); // máy đọc tạo sẵn các câu
  await tab.$eval('video', (v) => { v.volume = 0.8; return v.play(); });
  check(await waitVol(() => Math.abs(document.querySelector('video').volume - 0.2) < 0.01), 'Tới câu thì tiếng phim còn 25%');
  const at = await tab.$eval('video', (v) => v.currentTime);
  check(at > 1.9 && at < 3, `Bắt đầu đọc ở giây ${at.toFixed(2)} (câu ở giây 2)`);
  check(await waitVol(() => document.querySelector('video').volume === 0.8), 'Đọc xong thì trả lại tiếng phim');
  if (!realServer) {
    check(log.some((x) => x.text === 'Tôi không nghĩ là anh ta sẽ quay lại đâu.'), 'Ghép câu, bỏ ghi chú âm thanh');
    check(log.some((x) => x.text === 'Cô là ai? Không ai cả.'), 'Tạo sẵn câu kế tiếp');
    check(log.every((x) => x.origin.startsWith('chrome-extension://')), 'Gọi từ tiện ích');
  }
  await tab.$eval('video', (v) => (v.currentTime = 39.5));
  check(await waitVol(() => Math.abs(document.querySelector('video').volume - 0.2) < 0.01), 'Tua tới câu khác vẫn đọc');
  await tab.keyboard.press('Shift+D');
  check(await waitVol(() => document.querySelector('video').volume === 0.8, 1000), 'Tắt DUO SUBS thì ngừng đọc, trả tiếng phim');
  await tab.keyboard.press('Shift+D');
  await tab.$eval('video', (v) => v.pause());

  await open('2', [track('en', 'Tiếng Anh')]);
  await panel();
  check((await status()).startsWith('Phim này không có'), 'Phim không có tiếng Việt: ' + (await status()));
  check((await vol()) === 1, 'Không đụng tiếng phim');

  // Dòng Pinyin riêng: chỉ hiện trong khung xem trước khi có trên phim, đổi chỗ được với phụ đề đang bật.
  await open('3', [track('vi', 'Tiếng Việt'), track('zh-Hans', 'Tiếng Trung'), track('ja', 'Tiếng Nhật')]);
  await panel();
  const samples = () => tab.$$eval('.nds-sample:not([hidden])', (e) => e.sort((a, b) => a.style.order - b.style.order).map((x) => x.textContent));
  await tab.click('.nds-tabs [data-tab="subs"]');
  check((await samples()).length === 2 && (await tab.$eval('.nds-swap', (b) => b.disabled)), 'Một dòng đang tắt: không đảo được: ' + (await samples()));
  await sleep(300);
  await shot('10-mot-dong-tat');
  await tab.click('.nds-tabs [data-tab="more"]');
  await tab.click('.nds-switch:has(input[aria-label="Pinyin"])');
  await sleep(500);
  await shot('11-khac-pinyin');
  await tab.click('.nds-tabs [data-tab="subs"]');
  const a = await samples();
  await tab.click('.nds-swap');
  await sleep(300);
  const b = await samples();
  const live = (s) => s.filter((x) => x !== 'Tắt').join();
  check(a.length === 3 && live(a) === live([...b].reverse()), `Đảo dòng Pinyin với phụ đề: ${a} → ${b}`);
  await tab.click('.nds-sample[title*="Pinyin"]');
  await sleep(200);
  await shot('12-dong-pinyin');
  await tab.click('.nds-sample[title*="Tắt"]');
  await tab.selectOption('.nds-pick:not([hidden]) > select[aria-label="Ngôn ngữ"]', { label: 'Tiếng Nhật' });
  await sleep(300);
  check(await tab.isVisible('.nds-switch:has(input[aria-label^="Furigana"])'), 'Chọn tiếng Nhật thì có công tắc Furigana');
  await shot('13-furigana');
  const cut = await tab.$$eval('.nds-panel *', (e) => e.filter((x) => x.offsetParent && x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).overflow === 'hidden').map((x) => x.textContent));
  check(!cut.length, 'Không chữ nào bị cắt trong panel ' + cut);
  if (shots) {
    await open('1', [track('en', 'Tiếng Anh'), track('vi', 'Tiếng Việt')]);
    await tab.setViewportSize({ width: 1280, height: 620 });
    await panel();
    await sleep(800);
    await shot('4-man-thap');
    await tab.click('.nds-tabs [data-tab="subs"]');
    await sleep(300);
    await shot('4b-man-thap');
    await tab.click('.nds-seg-small button:first-child');
    await sleep(300);
    await shot('5-english');
  }
} finally {
  await ctx.close();
  fake.close();
  fs.rmSync(profile, { recursive: true, force: true });
}
console.log(failures ? `HỎNG ${failures}` : 'ĐẠT');
process.exit(failures ? 1 : 0);
