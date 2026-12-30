/*
 * narrator.js — thuyết minh: đọc phụ đề tiếng Việt đúng lúc, nhỏ tiếng phim khi đang đọc.
 *
 * Giọng do máy đọc riêng tạo (tools/may-doc), gọi qua background.js:
 *   POST <máy đọc>/tts {text, voice, rate, fit} → WAV. Máy đọc tự tăng tốc cho vừa `fit` giây.
 * Âm thanh phát bằng Web Audio để không vướng CSP của Netflix.
 * Nhỏ tiếng phim bằng video.volume (Web Audio không dùng được với phim có DRM).
 */
window.NDS = window.NDS || {};

(() => {
  'use strict';
  const NDS = window.NDS;

  const MAX_LATE = 1.2; // trễ quá số giây này so với đầu câu thì bỏ câu
  const AHEAD = 6; // số câu tạo sẵn
  const TAIL = 1.0; // được đọc lố qua cuối câu tối đa chừng này giây, nếu chưa tới câu sau
  const HOLD = 1.5; // câu sau bắt đầu trong khoảng này thì giữ tiếng phim nhỏ, không lên xuống liên tục

  // ---------- Từ phụ đề sang lời đọc ----------

  // Bỏ ghi chú âm thanh, lời bài hát, tên người nói, gạch đầu dòng.
  function spokenText(cue) {
    const text = cue.lines
      .map((line) => line.map((p) => p.text).join(''))
      .filter((line) => !/[♪♫]/.test(line))
      .join('\n')
      .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
      .replace(/^[\s\-–—]+/gm, '')
      .replace(/^[\p{Lu}\d .]{2,30}:\s*/gmu, '')
      .replace(/<[^>]*>|["“”]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!/[\p{L}\d]/u.test(text)) return '';
    // Chữ in hoa cả dòng (biển hiệu, tên tập) dễ bị đọc thành từng chữ cái.
    return text === text.toUpperCase() ? text.toLowerCase() : text;
  }

  /** Cue → các câu cần đọc {start, end, text}. Câu bị cắt thành nhiều cue liền nhau được nối lại cho đọc liền hơi. */
  NDS.narrationLines = function (cues) {
    const out = [];
    for (const cue of cues || []) {
      const text = spokenText(cue);
      if (!text) continue;
      const prev = out[out.length - 1];
      if (prev && prev.text === text && cue.start - prev.end < 0.3) {
        prev.end = Math.max(prev.end, cue.end);
        continue;
      }
      const unfinished = prev && !/[.?!…:]$/.test(prev.text);
      if (unfinished && cue.start - prev.end < 0.4 && cue.end - prev.start < 8 && prev.text.length + text.length < 180) {
        prev.text += ' ' + text;
        prev.end = Math.max(prev.end, cue.end);
        continue;
      }
      out.push({ start: cue.start, end: cue.end, text });
    }
    return out;
  };

  /** Số giây phim dành cho câu i: tới đầu câu sau, nhưng không quá cuối câu + TAIL. */
  NDS.narrationRoom = function (lines, i) {
    const own = lines[i].end - lines[i].start;
    const next = lines[i + 1];
    const limit = next ? next.start - lines[i].start : own + TAIL;
    return Math.max(0.6, Math.min(limit, own + TAIL));
  };

  // ---------- Đọc ----------

  NDS.Narrator = class Narrator {
    /** onStatus(): gọi khi trạng thái máy đọc đổi. */
    constructor(onStatus) {
      this.onStatus = onStatus;
      this.lines = [];
      this.voices = [];
      this.status = null; // null | 'connecting' | 'ready' | 'offline'
      this.server = null;
      this.retryAt = 0;
      this.video = null;
      this.ctx = null;
      this.cache = new Map(); // khoá -> {buffer | null, failed}
      this.next = 0;
      this.lastT = null;
      this.playing = []; // [{src, end}] các câu đang phát hoặc đã hẹn phát nối đuôi
      this.duckedTo = null; // mức tiếng phim mình đã đặt
      this.baseVolume = 1;
      this.handsOff = false; // người xem đang tự chỉnh: để yên tới hết lượt đọc này
      this.onVolume = () => {
        // Khác mức mình đặt → người xem vừa tự chỉnh: coi đó là mức mới, không giành lại.
        if (this.duckedTo !== null && Math.abs(this.video.volume - this.duckedTo) > 0.005) {
          this.duckedTo = null;
          this.handsOff = true;
        }
      };
    }

    // ---------- Máy đọc ----------

    _setStatus(status) {
      if (this.status === status) return;
      this.status = status;
      this.onStatus();
    }

    /** Hỏi danh sách giọng (máy đọc cũng nạp giọng luôn từ lúc này). */
    connect(server) {
      if (server !== this.server) this._setStatus('connecting');
      this.server = server;
      this.retryAt = Date.now() + 15000;
      this._send({ type: 'NDS_VOICES', server }).then((res) => {
        if (server !== this.server) return;
        if (res.ok) this.voices = res.voices;
        this._setStatus(res.ok ? 'ready' : 'offline');
      });
    }

    _send(msg) {
      if (!NDS.extAlive()) return Promise.resolve({ ok: false });
      return chrome.runtime.sendMessage(msg).then(
        (res) => res || { ok: false },
        () => ({ ok: false })
      );
    }

    _load(line, fit, s) {
      const key = [s.voice, this.speed, fit, line.text].join('|');
      let item = this.cache.get(key);
      if (item) return item;
      item = { buffer: null };
      this.cache.set(key, item);
      if (this.cache.size > 80) this.cache.delete(this.cache.keys().next().value);
      this._send({ type: 'NDS_TTS', server: s.server, body: { text: line.text, voice: s.voice, rate: this.speed, fit } })
        .then((res) => {
          if (!res.ok) throw new Error(res.error);
          const bytes = Uint8Array.from(atob(res.base64), (c) => c.charCodeAt(0));
          return this.ctx.decodeAudioData(bytes.buffer);
        })
        .then((buffer) => {
          item.buffer = buffer;
          this._setStatus('ready');
        })
        .catch(() => {
          this.cache.delete(key);
          if (s.server !== this.server) return;
          this.retryAt = Date.now() + 15000;
          this._setStatus('offline');
        });
      return item;
    }

    // ---------- Tiếng phim ----------

    _duck(level) {
      const v = this.video;
      if (this.duckedTo !== null || this.handsOff || !v || v.muted) return;
      this.baseVolume = v.volume;
      this.duckedTo = v.volume * level;
      v.volume = this.duckedTo;
    }

    _unduck() {
      this.handsOff = false;
      if (this.duckedTo === null) return;
      this.duckedTo = null;
      if (this.video) this.video.volume = this.baseVolume;
    }

    // ---------- Điều phối ----------

    setLines(lines) {
      if (lines === this.lines) return;
      this.stop();
      this.lines = lines;
    }

    setVideo(video) {
      if (video === this.video) return;
      this.stop();
      if (this.video) this.video.removeEventListener('volumechange', this.onVolume);
      this.video = video;
      if (video) video.addEventListener('volumechange', this.onVolume);
    }

    _silence() {
      for (const p of this.playing) p.src.stop();
      this.playing = [];
    }

    stop() {
      this._silence();
      this._unduck();
      this.lastT = null;
    }

    /** Gọi mỗi khung hình. s = Settings.data.narration, on = có đọc hay không. */
    tick(t, s, on) {
      const video = this.video;
      if (!on || !video || !this.lines.length) {
        if (this.lastT !== null) this.stop();
        return;
      }
      if (s.server !== this.server || (this.status === 'offline' && Date.now() > this.retryAt)) this.connect(s.server);
      if (!this.ctx) {
        this.ctx = new AudioContext();
        this.gain = this.ctx.createGain();
        this.gain.connect(this.ctx.destination);
      }
      const ctx = this.ctx;

      // Tua, hoặc vừa bật: bỏ câu đang đọc, tìm lại vị trí.
      if (this.lastT === null || t < this.lastT - 0.25 || t > this.lastT + 1.5 || video.seeking) {
        this._silence();
        const i = this.lines.findIndex((l) => l.start >= t - MAX_LATE * 0.6);
        this.next = i < 0 ? this.lines.length : i;
      }
      this.lastT = t;

      const speed = video.playbackRate || 1;
      this.speed = speed;
      if (this.status !== 'offline') {
        for (let i = this.next; i < Math.min(this.lines.length, this.next + AHEAD); i++) this._load(this.lines[i], this._fit(i, speed), s);
      }

      if (video.paused) {
        if (ctx.state === 'running') ctx.suspend();
        return;
      }
      // Trình duyệt chưa cho phát tiếng (chưa bấm vào trang lần nào) thì chưa đọc.
      if (ctx.state !== 'running') {
        ctx.resume();
        return;
      }
      this.gain.gain.value = s.volume;

      const now = ctx.currentTime;
      this.playing = this.playing.filter((p) => p.end > now);
      while (this.next < this.lines.length && this.lines[this.next].start <= t) {
        const line = this.lines[this.next];
        // Câu trước chưa đọc xong thì đọc nối, không cắt ngang và không đọc chồng.
        const last = this.playing[this.playing.length - 1];
        const wait = last ? last.end - now : 0;
        if ((t - line.start) / speed + wait > MAX_LATE) {
          this.next++;
          continue;
        }
        const item = this.status === 'offline' ? null : this._load(line, this._fit(this.next, speed), s);
        if (!item || !item.buffer) break; // chưa tạo xong: chờ, quá trễ thì vòng sau bỏ
        const src = ctx.createBufferSource();
        src.buffer = item.buffer;
        src.connect(this.gain);
        src.start(now + wait);
        this.playing.push({ src, end: now + wait + item.buffer.duration });
        this.next++;
      }

      if (this.playing.length) this._duck(s.duck);
      else {
        const next = this.lines[this.next];
        const soon = next && this.status !== 'offline' && next.start - t < HOLD * speed;
        if (!soon) this._unduck();
      }
    }

    _fit(i, speed) {
      return Math.round((NDS.narrationRoom(this.lines, i) / speed) * 10) / 10;
    }
  };
})();
