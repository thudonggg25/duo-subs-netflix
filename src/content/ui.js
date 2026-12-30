/*
 * ui.js — thành phần giao diện dùng chung cho panel và khung Câu thoại (phong cách Nagi).
 * Icon: lucide (giấy phép ISC, https://lucide.dev/license), riêng hai icon nổi là hình riêng của DUO SUBS.
 */
window.NDS = window.NDS || {};

(() => {
  'use strict';
  const NDS = window.NDS;

  const ICONS = {
    x: '<path d="M18 6 6 18" /> <path d="m6 6 12 12" />',
    search: '<path d="m21 21-4.34-4.34" /> <circle cx="11" cy="11" r="8" />',
    contrast: '<circle cx="12" cy="12" r="10" /> <path d="M12 18a6 6 0 0 0 0-12z" />',
    prev: '<path d="M17.971 4.285A2 2 0 0 1 21 6v12a2 2 0 0 1-3.029 1.715l-9.997-5.998a2 2 0 0 1-.003-3.432z" /> <path d="M3 20V4" />',
    repeat: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /> <path d="M3 3v5h5" />',
    next: '<path d="M21 4v16" /> <path d="M6.029 4.285A2 2 0 0 0 3 6v12a2 2 0 0 0 3.029 1.715l9.997-5.998a2 2 0 0 0 .003-3.432z" />',
    down: '<path d="m6 9 6 6 6-6" />',
    minus: '<path d="M5 12h14" />',
    plus: '<path d="M5 12h14" /> <path d="M12 5v14" />',
    voice: '<path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z" /> <path d="M16 9a5 5 0 0 1 0 6" /> <path d="M19.364 18.364a9 9 0 0 0 0-12.728" />',
    pulse: '<path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2" />',
    // Icon nổi: logo DUO SUBS (hai dòng phụ đề so le, dòng trên trắng, dòng dưới vàng) và
    // danh sách câu có mốc. Màu dòng dưới nằm ở .nds-mark trong styles.css.
    subs: '<path d="M4 8.6h11"/><path class="nds-mark" d="M9 15.4h11"/>',
    lines: '<path d="M3.5 5.5h.01M8 5.5h12.5M3.5 12h.01M8 12h9M3.5 18.5h.01M8 18.5h12.5"/>',
  };

  /** Icon SVG tĩnh do extension định nghĩa. */
  NDS.icon = function (name, size = 16, stroke = 1.75) {
    const span = document.createElement('span');
    span.className = 'nds-icon';
    span.setAttribute('aria-hidden', 'true');
    span.innerHTML =
      `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" ` +
      `stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
    return span;
  };

  /**
   * Ô chọn dạng chữ + mũi tên: <select> thật nằm trong suốt phía trên nên vẫn dùng được bàn phím
   * và danh sách của trình duyệt. Gọi NDS.syncPick(select) sau mỗi lần đổi giá trị bằng mã.
   */
  NDS.pick = function (select, className = '') {
    const wrap = document.createElement('span');
    wrap.className = 'nds-pick ' + className;
    const label = document.createElement('span');
    label.className = 'nds-pick-label';
    label.setAttribute('aria-hidden', 'true');
    select.classList.add('nds-pick-select');
    select.addEventListener('change', () => NDS.syncPick(select));
    wrap.append(label, NDS.icon('down', 14, 2), select);
    return wrap;
  };

  /** Chữ hiện ra là tên lựa chọn, hoặc data-short của nó nếu có (vd. "Như Phụ đề 1 · Tiếng Anh" → "Tiếng Anh"). */
  NDS.syncPick = function (select) {
    const opt = select.selectedOptions[0];
    select.previousElementSibling.previousElementSibling.textContent = opt ? opt.dataset.short || opt.textContent : '';
  };

  /**
   * Ô chỉnh số: − [số] +. Giữ nút thì chạy liên tục, bấm vào số để gõ, mũi tên lên/xuống cũng được.
   * Trả về {el, input, minus, plus, set(value)}.
   */
  NDS.stepper = function (min, max, step, unit, onChange) {
    let value = min;
    const input = document.createElement('input');
    input.type = 'text';
    input.inputMode = 'numeric';
    input.className = 'nds-step-input';
    const show = () => (input.value = value + unit);
    const commit = (v) => {
      const next = Math.min(max, Math.max(min, Math.round(v)));
      const changed = next !== value;
      value = next;
      show();
      if (changed) onChange(value);
    };
    const button = (icon, dir) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'nds-step-btn';
      b.append(NDS.icon(icon, 14, 2));
      let timer = null;
      let held = false;
      const stop = () => {
        clearTimeout(timer);
        timer = null;
      };
      const run = () => {
        held = true;
        commit(value + dir * step);
        timer = setTimeout(run, 60);
      };
      b.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        held = false;
        stop();
        timer = setTimeout(run, 400);
      });
      for (const type of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(type, stop);
      b.addEventListener('click', () => {
        if (!held) commit(value + dir * step);
        held = false;
      });
      return b;
    };
    const typed = () => {
      const n = parseFloat(input.value);
      if (Number.isFinite(n)) commit(n);
      else show();
    };
    input.addEventListener('focus', () => input.select());
    input.addEventListener('change', typed);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') typed();
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        commit(value + (e.key === 'ArrowUp' ? step : -step));
      }
    });
    const minus = button('minus', -1);
    const plus = button('plus', 1);
    const el = document.createElement('span');
    el.className = 'nds-step';
    el.append(minus, input, plus);
    return {
      el,
      input,
      minus,
      plus,
      set(v) {
        value = v;
        // Đang gõ dở thì không ghi đè.
        const root = input.getRootNode();
        if (root.activeElement !== input) show();
      },
    };
  };
})();
