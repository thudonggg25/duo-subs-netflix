/*
 * Test phần đọc với đồng hồ giả: câu ghép đúng, không đọc chồng, tua / tạm dừng / chỉnh âm lượng đúng.
 * Chạy: node tests/thuyet-minh/don-vi.mjs
 */
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const code = fs.readFileSync(new URL('../../src/content/narrator.js', import.meta.url), 'utf8');
const cue = (start, end, ...lines) => ({ start, end, lines: lines.map((text) => [{ text, italic: false }]) });
const flush = () => new Promise((r) => setImmediate(r));

function setup({ duration = () => 1.5, ok = true } = {}) {
  const world = { now: 0, started: [], sent: [], ok };
  class AudioContext {
    state = 'running';
    get currentTime() {
      return world.now;
    }
    createGain() {
      return { gain: { value: 1 }, connect() {} };
    }
    createBufferSource() {
      const s = { connect() {}, start: (at) => world.started.push(Object.assign(s, { at })), stop: () => (s.stopped = world.now) };
      return s;
    }
    async decodeAudioData(b) {
      return { duration: duration(new TextDecoder().decode(b)), text: new TextDecoder().decode(b) };
    }
    async resume() {
      this.state = 'running';
    }
    async suspend() {
      this.state = 'suspended';
    }
  }
  const chrome = {
    runtime: {
      sendMessage: async (m) => {
        world.sent.push(m);
        if (!world.ok) return { ok: false, error: 'tắt' };
        if (m.type === 'NDS_VOICES') return { ok: true, voices: [{ name: 'A' }] };
        return { ok: true, base64: Buffer.from(m.body.text).toString('base64') };
      },
    },
  };
  const ctx = vm.createContext({ window: { NDS: { extAlive: () => true } }, chrome, AudioContext, atob, Uint8Array, Date, Math, Promise, Map, console });
  vm.runInContext(code, ctx);
  const NDS = ctx.window.NDS;
  const video = new EventTarget();
  let vol = 0.8;
  Object.assign(video, { paused: false, muted: false, seeking: false, playbackRate: 1 });
  Object.defineProperty(video, 'volume', {
    get: () => vol,
    set(v) {
      vol = v;
      queueMicrotask(() => video.dispatchEvent(new Event('volumechange')));
    },
  });
  const n = new NDS.Narrator(() => {});
  n.setVideo(video);
  const s = { voice: '', duck: 0.25, volume: 1, server: 'http://x' };
  let t = 0;
  const run = async (seconds, on = true) => {
    for (let i = 0; i < seconds * 20; i++) {
      if (!video.paused) t += 0.05 * video.playbackRate;
      world.now += 0.05;
      n.tick(t, s, on);
      await flush();
    }
  };
  return { NDS, n, s, video, world, run, seek: (x) => (t = x), get t() { return t; } };
}

test('ghép câu và bỏ phần không đọc', () => {
  const { NDS } = setup();
  const got = NDS.narrationLines([
    cue(1, 2, '[tiếng chuông]'),
    cue(2, 3, '♪ La la la ♪'),
    cue(3, 5, 'Tôi không nghĩ là'),
    cue(5.1, 7, 'anh ta sẽ quay lại.'),
    cue(8, 10, '- Cô là ai?', '- Không ai cả.'),
    cue(12, 14, 'LAN: (thở dài) Đi thôi!'),
    cue(15, 17, 'SỞ CẢNH SÁT'),
    cue(20, 21, '…'),
    cue(22, 23, '<i>Nghe</i> này'),
    cue(27, 28, 'câu ở xa'),
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(got.map((l) => [l.start, l.end, l.text]))), [
    [3, 7, 'Tôi không nghĩ là anh ta sẽ quay lại.'],
    [8, 10, 'Cô là ai? Không ai cả.'],
    [12, 14, 'Đi thôi!'],
    [15, 17, 'sở cảnh sát'],
    [22, 23, 'Nghe này'],
    [27, 28, 'câu ở xa'],
  ]);
});

test('đọc đúng lúc, nhỏ rồi trả lại tiếng phim', async () => {
  const w = setup();
  w.n.setLines([{ start: 2, end: 4, text: 'một' }, { start: 10, end: 12, text: 'hai' }]);
  await w.run(1);
  assert.equal(w.video.volume, 0.8);
  await w.run(1.3);
  assert.ok(Math.abs(w.video.volume - 0.2) < 1e-9);
  assert.ok(Math.abs(w.world.started[0].at - 2) < 0.15);
  await w.run(3);
  assert.equal(w.video.volume, 0.8);
});

test('câu dài quá thì câu sau đọc nối, không chồng; trễ quá thì bỏ', async () => {
  const w = setup({ duration: () => 3 });
  w.n.setLines([1, 3.2, 5.4, 7.6, 9.8].map((start, i) => ({ start, end: start + 2, text: 'câu ' + i })));
  await w.run(20);
  const a = w.world.started;
  assert.ok(a.length >= 3 && a.length < 5, 'đọc ' + a.length);
  for (let i = 1; i < a.length; i++) assert.ok(a[i].at >= a[i - 1].at + 3 - 1e-6);
});

test('tua: dừng câu đang đọc, đọc tiếp từ chỗ mới', async () => {
  const w = setup({ duration: () => 4 });
  w.n.setLines([{ start: 1, end: 5, text: 'cũ' }, { start: 100, end: 104, text: 'mới' }]);
  await w.run(2);
  w.seek(99.5);
  await w.run(1);
  assert.ok(w.world.started[0].stopped > 0);
  assert.equal(w.world.started[1].buffer.text, 'mới');
});

test('tạm dừng thì giọng dừng, chạy tiếp thì đọc tiếp', async () => {
  const w = setup();
  w.n.setLines([{ start: 1, end: 3, text: 'một' }]);
  await w.run(1.5);
  w.video.paused = true;
  await w.run(1);
  assert.equal(w.n.ctx.state, 'suspended');
  w.video.paused = false;
  await w.run(0.2);
  assert.equal(w.n.ctx.state, 'running');
  assert.equal(w.world.started.length, 1);
});

test('người xem tự chỉnh âm lượng khi đang đọc thì giữ mức đó', async () => {
  const w = setup();
  w.n.setLines([{ start: 1, end: 3, text: 'một' }]);
  await w.run(1.5);
  w.video.volume = 0.6;
  await w.run(0.5);
  assert.equal(w.video.volume, 0.6);
  await w.run(4);
  assert.equal(w.video.volume, 0.6);
});

test('máy đọc tắt: không đụng tiếng phim, không gọi dồn; tắt thuyết minh thì trả tiếng ngay', async () => {
  const w = setup({ ok: false });
  w.n.setLines([1, 4, 7, 10].map((start) => ({ start, end: start + 2, text: 'câu ' + start })));
  await w.run(12);
  assert.equal(w.video.volume, 0.8);
  assert.equal(w.n.status, 'offline');
  assert.ok(w.world.sent.length < 12, 'gọi ' + w.world.sent.length);

  const v = setup();
  v.n.setLines([{ start: 1, end: 3, text: 'một' }]);
  await v.run(1.5);
  await v.run(0.1, false);
  assert.equal(v.video.volume, 0.8);
  assert.ok(v.world.started[0].stopped);
});
