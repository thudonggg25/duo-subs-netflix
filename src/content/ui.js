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
    // Tab Thuyết minh: phim (âm lượng phim) và người đang nói (âm lượng thuyết minh).
    film: '<rect width="18" height="18" x="3" y="3" rx="2" /> <path d="M7 3v18" /> <path d="M3 7.5h4" /> <path d="M3 12h18" /> <path d="M3 16.5h4" /> <path d="M17 3v18" /> <path d="M17 7.5h4" /> <path d="M17 16.5h4" />',
    speech: '<path d="M8.8 20v-4.1l1.9.2a2.3 2.3 0 0 0 2.164-2.1V8.3A5.37 5.37 0 0 0 2 8.25c0 2.8.656 3.054 1 4.55a5.8 5.8 0 0 1 .029 2.758L2 20" /> <path d="M19.8 17.8a7.5 7.5 0 0 0 .003-10.603" /> <path d="M17 15a3.5 3.5 0 0 0-.025-4.975" />',
    swap: '<path d="m21 16-4 4-4-4" /> <path d="M17 20V4" /> <path d="m3 8 4-4 4 4" /> <path d="M7 4v16" />',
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
   * Thanh kéo: onChange chạy ngay trong lúc kéo. Bấm đúp thì về giá trị mặc định def.
   * Trả về {el, input, out, set(value)}; out là chỗ hiện số, đặt ở đâu tùy nơi dùng.
   * Đang kéo thì không được gỡ hay gắn lại el (thanh sẽ tuột tay).
   */
  NDS.slider = function ({ min, max, step = 1, unit = '', def, onChange }) {
    const input = document.createElement('input');
    Object.assign(input, { type: 'range', min, max, step });
    const el = document.createElement('span');
    el.className = 'nds-range';
    el.append(input);
    const out = document.createElement('span');
    out.className = 'nds-num';
    const set = (v) => {
      input.value = v;
      out.textContent = v + unit;
      el.style.setProperty('--nds-p', ((v - min) / (max - min)) * 100 + '%');
    };
    input.addEventListener('input', () => {
      set(+input.value);
      onChange(+input.value);
    });
    input.addEventListener('dblclick', () => {
      set(def());
      onChange(def());
    });
    return { el, input, out, set };
  };
})();
