"""Máy đọc cho DUO SUBS: đọc lời thuyết minh bằng VieNeu-TTS v3 Turbo (Apache 2.0) trên GPU.

  GET  /voices                              -> {"voices": [{"name", "gender", "about"}]}
  POST /tts {text, voice, rate, fit}        -> WAV
       voice: tên giọng (trống = giọng mặc định)
       rate : tốc độ tối thiểu, 1 = bình thường
       fit  : số giây phim dành cho câu; đọc dài hơn thì tăng tốc cho vừa, không quá MAX_RATE

Chạy: python may_doc.py --host <địa chỉ> --port 5252     Cài: xem README.md cùng thư mục.
Chỉ nhận yêu cầu từ tiện ích Chrome, trang web khác không gọi được.
"""
import argparse, io, json, os, queue, threading, time
from collections import OrderedDict
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import numpy as np, soundfile as sf
from pedalboard import time_stretch

SR = 48000
DEFAULT_VOICE = 'Ngọc Huyền'
MAX_RATE = 1.6         # nhanh hơn nữa thì nghe không kịp
MAX_TEXT = 400
LEVEL = .1             # RMS chung để các câu to đều nhau
IDLE_EXIT = 30 * 60    # nghỉ lâu thì thoát để trả bộ nhớ GPU; systemd mở lại, model chỉ nạp khi có người gọi

jobs = queue.Queue()
raw_cache = OrderedDict()   # (giọng, lời) -> sóng âm chưa co giãn
last_use = time.time()
wake = threading.Event()     # có người gọi lần đầu -> nạp model


class Job:
    def __init__(self, voice, text):
        self.voice, self.text, self.done, self.wave, self.error = voice, text, threading.Event(), None, None


def polish(x):
    """Cắt khoảng lặng hai đầu và đưa về cùng độ to."""
    x = np.asarray(x, np.float32).reshape(-1)
    loud = np.flatnonzero(np.abs(x) > .008)
    if not len(loud): return x[:SR // 10]
    x = x[max(0, loud[0] - SR // 50): loud[-1] + SR // 12].copy()
    n = SR // 200
    x[:n] *= np.linspace(0, 1, n); x[-n:] *= np.linspace(1, 0, n)
    x *= LEVEL / max(1e-4, float(np.sqrt(np.mean(x[np.abs(x) > .008] ** 2))))
    return np.clip(x, -.97, .97)


def worker():
    """Một luồng giữ GPU: gom các câu cùng giọng đang chờ thành một lô."""
    wake.wait()
    t0 = time.time()
    try:
        from vieneu import Vieneu
        tts = Vieneu(mode='v3turbo')
        tts.infer_batch(['Xin chào.', 'Hôm nay trời đẹp quá.'], voice=tts.get_preset_voice(DEFAULT_VOICE))   # lô đầu luôn chậm
    except Exception as e:
        print('Không nạp được model:', e, flush=True); os._exit(1)
    print(f'Nạp xong sau {time.time() - t0:.0f} giây ({tts.backend})', flush=True)
    held = []
    while True:
        if not held: held.append(jobs.get())
        while True:
            try: held.append(jobs.get_nowait())
            except queue.Empty: break
        voice = held[0].voice
        batch = [j for j in held if j.voice == voice][:16]
        held = [j for j in held if j not in batch]
        try:
            waves = tts.infer_batch([j.text for j in batch], voice=tts.get_preset_voice(voice), temperature=.6)
            for j, w in zip(batch, waves): j.wave = polish(w)
        except Exception as e:
            for j in batch: j.error = str(e)
        for j in batch: j.done.set()


def speak(voice, text, rate, fit):
    key = (voice, text)
    x = raw_cache.get(key)
    if x is None:
        j = Job(voice, text); jobs.put(j)
        if not j.done.wait(60): raise RuntimeError('quá 60 giây chưa đọc xong')
        if j.error: raise RuntimeError(j.error)
        x = raw_cache[key] = j.wave
        while len(raw_cache) > 400: raw_cache.popitem(last=False)
    speed = min(max(rate, len(x) / SR / fit if fit else 0), max(rate, MAX_RATE))
    if abs(speed - 1) > .02: x = time_stretch(x[None], SR, stretch_factor=speed, high_quality=True)[0]
    out = io.BytesIO(); sf.write(out, x, SR, format='WAV', subtype='PCM_16')
    return out.getvalue()


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    voices = []

    def reply(self, code, body=b'', kind='application/json; charset=utf-8'):
        if not isinstance(body, bytes): body = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(code)
        origin = self.headers.get('Origin') or ''
        if origin.startswith('chrome-extension://'):
            self.send_header('Access-Control-Allow-Origin', origin)
            self.send_header('Access-Control-Allow-Headers', 'content-type')
            self.send_header('Access-Control-Allow-Private-Network', 'true')
            self.send_header('Access-Control-Max-Age', '86400')
            self.send_header('Vary', 'Origin')
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def allowed(self):
        global last_use
        origin = self.headers.get('Origin') or ''
        if origin and not origin.startswith('chrome-extension://'):
            self.close_connection = True
            self.reply(403, {'error': 'chỉ dành cho tiện ích'})
            return False
        last_use = time.time()
        return True

    def do_OPTIONS(self):
        if self.allowed(): self.reply(204)

    def do_GET(self):
        if not self.allowed(): return
        if self.path != '/voices': return self.reply(404, {'error': 'không có'})
        wake.set()   # tiện ích vừa mở thuyết minh: nạp model trước khi tới câu đầu
        self.reply(200, {'voices': self.voices, 'default': DEFAULT_VOICE})

    def do_POST(self):
        if not self.allowed(): return
        if self.path != '/tts': self.close_connection = True; return self.reply(404, {'error': 'không có'})
        try:
            n = int(self.headers.get('Content-Length') or 0)
            if n > 8192: self.close_connection = True; return self.reply(413, {'error': 'quá dài'})
            q = json.loads(self.rfile.read(n))
            text = ' '.join(str(q.get('text') or '').split())
            rate, fit = float(q.get('rate') or 1), float(q.get('fit') or 0)
            voice = q.get('voice') or DEFAULT_VOICE
            assert text and len(text) <= MAX_TEXT and .5 <= rate <= 3 and 0 <= fit <= 120
        except Exception:
            return self.reply(400, {'error': 'yêu cầu sai'})
        if voice not in {v['name'] for v in self.voices}: voice = DEFAULT_VOICE
        wake.set()
        try: wav = speak(voice, text, rate, fit)
        except Exception as e: return self.reply(500, {'error': str(e)})
        self.reply(200, wav, 'audio/wav')

    def log_message(self, *a): pass


def about(d):
    """'Nữ · Nam · Phong cách tin tức' -> 'nữ, miền Nam, tin tức' (Nam là miền, không phải giới tính)."""
    p = d.split(' · ')
    if len(p) != 3: return d
    return f"{p[0].lower()}, miền {p[1]}, {p[2].replace('Phong cách ', '').replace('Giọng đọc ', '')}"


def main():
    p = argparse.ArgumentParser(); p.add_argument('--host', default='127.0.0.1'); p.add_argument('--port', type=int, default=5252)
    a = p.parse_args()
    import importlib.util
    pkg = Path(importlib.util.find_spec('vieneu').origin).parent
    presets = json.loads((pkg / 'assets' / 'voices_v3_turbo.json').read_text(encoding='utf-8'))['presets']
    Handler.voices = [{'name': n, 'gender': v.get('gender', ''), 'about': about(v.get('description', ''))} for n, v in presets.items()]
    threading.Thread(target=worker, daemon=True).start()
    server = ThreadingHTTPServer((a.host, a.port), Handler)
    print(f'Đang nghe tại http://{a.host}:{a.port}', flush=True)

    def idle():
        while True:
            time.sleep(60)
            if wake.is_set() and time.time() - last_use > IDLE_EXIT: os._exit(0)
    threading.Thread(target=idle, daemon=True).start()
    server.serve_forever()


if __name__ == '__main__':
    main()
