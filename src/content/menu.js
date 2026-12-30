/*
 * menu.js — nút nổi trên player + panel cài đặt 3 tab: Phụ đề (khung xem trước, bấm dòng nào chỉnh dòng đó),
 * Thuyết minh, Khác (phong cách Nagi, xem styles.css).
 * Chỉ dựng giao diện và phát sự kiện; logic xử lý nằm ở main.js.
 * Mọi chữ hiển thị lấy qua NDS.t() để đổi được VIE/ENG ngay lập tức.
 */
window.NDS = window.NDS || {};

(() => {
  'use strict';
  const NDS = window.NDS;

  // Helper tạo phần tử DOM gọn: h('div', {class: 'x', onclick: fn}, [con...])
  function h(tag, attrs = {}, children = []) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k in el && typeof v !== 'string') el[k] = v;
      else el.setAttribute(k, v);
    }
    for (const c of [].concat(children)) {
      if (c != null) el.append(c);
    }
    return el;
  }

  function trackLabel(t) {
    let s = t.label;
    if (t.kind === 'closedcaptions') s += ' [CC]';
    if (t.forced) s += ' (Forced)';
    if (t.status === 'image') s += ' — ' + NDS.t('imageOnly');
    if (t.status === 'missing') s += ' — ' + NDS.t('noUrl');
    return s;
  }

  // Câu mẫu trong khung xem trước, theo ngôn ngữ của dòng. Không có trong bảng thì hiện tên ngôn ngữ.
  const SAMPLES = {
    en: 'Open it after dinner.',
    vi: 'Ăn tối xong rồi mở nhé.',
    zh: '吃完晚饭再打开吧。',
    'zh-hant': '吃完晚飯再打開吧。',
    ja: '夕食の後に開けよう。',
    ko: '저녁 먹고 열어 보자.',
    fr: 'On l’ouvre après dîner.',
    es: 'Ábrelo después de cenar.',
    de: 'Nach dem Essen öffnen.',
    it: 'Lo apriamo dopo cena.',
    pt: 'Abra depois do jantar.',
    id: 'Buka setelah makan malam.',
    pinyin: 'Chī wán wǎnfàn zài dǎkāi ba.',
  };
  function sampleOf(line) {
    const lang = line.language.toLowerCase();
    if (/^zh-(hant|tw|hk|mo)/.test(lang)) return SAMPLES['zh-hant'];
    return SAMPLES[lang] || SAMPLES[lang.split('-')[0]] || line.name;
  }

  const TEXT_COLORS = [
    ['#ffffff', 'cWhite'],
    ['#ffe066', 'cYellow'],
    ['#8fd3ff', 'cSky'],
    ['#9ae6a4', 'cGreen'],
    ['#ffb26b', 'cOrange'],
    ['#ff9ec4', 'cPink'],
  ];
  const EFFECT_COLORS = [
    ['#000000', 'cBlack'],
    ['#3a3f47', 'cGray'],
    ['#8a1c22', 'cRed'],
    ['#17386b', 'cNavy'],
  ];
  // Bốn kiểu chữ, chọn một: mỗi kiểu là một cặp effect + bgEnabled trong cài đặt.
  const LOOKS = [
    { id: 'none', key: 'effectNone', patch: { effect: 'none', bgEnabled: false } },
    { id: 'outline', key: 'effectOutline', patch: { effect: 'outline', bgEnabled: false } },
    { id: 'shadow', key: 'effectShadow', patch: { effect: 'shadow', bgEnabled: false } },
    { id: 'box', key: 'effectBox', patch: { effect: 'none', bgEnabled: true } },
  ];
  // Bản cũ cho bật viền và nền cùng lúc: tính là Nền, chữ trên phim giữ nguyên tới khi chọn kiểu khác.
  const lookOf = (s) => (s.bgEnabled ? 'box' : s.effect);

  // Tô một phần tử đúng như phụ đề trên phim, thu về cỡ px.
  function paint(el, s, px) {
    el.style.color = s.color;
    el.style.textShadow = NDS.textShadow(s.effect, s.effectColor, px);
    el.style.background = s.bgEnabled ? NDS.rgba(s.bgColor, s.bgOpacity) : 'none';
  }

  NDS.Menu = class {
    /**
     * handlers: {
     *   onToggleEnabled(bool), onSelectTrack(idx, trackId|null),
     *   onStyleChange(idx, patch), onLayoutChange(patch), onLanguageChange(lang),
     *   onSwap(idxA, idxB), onReset(), onOpenChange(bool), onToggleTranscript(),
     *   onPinyinToggle(bool), onPinyinTrack('auto'|trackId)
     * }
     */
    constructor(handlers) {
      this.handlers = handlers;
      this.open = false;
      this.sel = 0; // dòng đang chỉnh: 0, 1 = hai phụ đề, 2 = dòng Pinyin riêng
      this.trackSignature = null; // null để lần update đầu tiên luôn dựng option (kể cả "Tắt")
      this.lastState = null;
      this.lang = null;
      this.i18nNodes = []; // [{node, key, params, attr}] để dịch lại khi đổi ngôn ngữ

      // ---- Nút nổi: một thanh liền gồm Câu thoại + DUO SUBS ----
      this.button = h('button', { class: 'nds-button', type: 'button', onclick: () => this.setOpen(!this.open) }, [
        NDS.icon('subs', 24, 3.8),
        h('span', { class: 'nds-button-text' }, 'DUO SUBS'),
      ]);
      this._i18n(this.button, 'title', null, 'title');
      this.trButton = h('button', { class: 'nds-button', type: 'button', onclick: () => this.handlers.onToggleTranscript() }, [
        NDS.icon('lines', 24, 2),
        this._i18n(h('span', { class: 'nds-button-text' }), 'transcript'),
      ]);
      this._i18n(this.trButton, 'transcriptTitle', null, 'title');
      this.buttons = h('div', { class: 'nds-buttons' }, [this.trButton, this.button]);
      NDS.swallowPointerEvents(this.buttons);

      // ---- Điều khiển ----
      this.enabledInput = this._switch('enable', (v) => this.handlers.onToggleEnabled(v));

      this.trackSelects = [0, 1].map((idx) => {
        const sel = h('select', { onchange: (e) => this.handlers.onSelectTrack(idx, e.target.value || null) });
        return this._i18n(sel, 'language', null, 'aria-label');
      });
      this.trackStatus = [0, 1].map(() => h('div', { class: 'nds-status' }));
      this.movieStatus = h('div', { class: 'nds-status' });

      // Pinyin: công tắc + nguồn chữ Hán (dùng khi không có phụ đề tiếng Trung nào đang bật).
      this.pinyinInput = this._switch('pinyin', (v) => this.handlers.onPinyinToggle(v));
      this.pinyinSelect = h('select', { onchange: (e) => this.handlers.onPinyinTrack(e.target.value) });
      this._i18n(this.pinyinSelect, 'pinyinSource', null, 'aria-label');
      this.pinyinStatus = h('div', { class: 'nds-sub' });
      this.pinyinSignature = null;

      // Thuyết minh: công tắc + giọng, âm lượng phim lúc đang đọc, âm lượng lời đọc, địa chỉ máy đọc.
      const narr = (key) => (value) => this.handlers.onNarration({ [key]: value });
      this.narrInput = this._switch('narr', narr('enabled'));
      this.narrStatus = h('div', { class: 'nds-sub', 'aria-live': 'polite' });
      this.narrVoice = h('select', { onchange: (e) => narr('voice')(e.target.value) });
      this._i18n(this.narrVoice, 'narrVoice', null, 'aria-label');
      this.narrSignature = null;
      this.narrDuck = this._slider('narrDuck', { min: 0, max: 100, step: 5, unit: '%', def: () => 25, onChange: (v) => narr('duck')(v / 100) });
      this.narrVolume = this._slider('narrVolume', { min: 10, max: 200, step: 10, unit: '%', def: () => 100, onChange: (v) => narr('volume')(v / 100) });
      this.narrServer = h('input', {
        type: 'text',
        class: 'nds-text',
        spellcheck: 'false',
        autocomplete: 'off',
        onchange: (e) => {
          // Gõ gọn "ubu:5252" cũng được.
          const raw = e.target.value.trim();
          let url = null;
          try {
            url = new URL(/^https?:\/\//i.test(raw) ? raw : 'http://' + raw);
          } catch (err) {}
          if (raw && url) narr('server')(url.origin);
          e.target.value = this.lastState.settings.narration.server.replace(/^http:\/\//, '');
        },
        onkeydown: (e) => e.key === 'Enter' && e.target.blur(),
      });
      this._i18n(this.narrServer, 'narrServer', null, 'aria-label');

      this.langSeg = this._segmented(
        [
          { value: 'en', text: 'EN' },
          { value: 'vi', text: 'VIE' },
        ],
        (v) => this.handlers.onLanguageChange(v),
        'nds-seg-small'
      );

      // ---- Tab Phụ đề: khung xem trước hai dòng, bấm dòng nào thì các ô bên dưới chỉnh dòng đó ----
      const style = (patch) => this.handlers.onStyleChange(this.sel, patch);
      this.samples = [0, 1, 2].map((idx) => {
        const text = h('span', { class: 'nds-sample-text' });
        const el = h('button', { type: 'button', class: 'nds-sample', onclick: () => this._select(idx) }, [text]);
        return { el, text };
      });
      this.swapButton = this._i18n(
        h('button', { type: 'button', class: 'nds-tool nds-swap', onclick: () => this.handlers.onSwap(...this._swapPair()) }, [
          NDS.icon('swap', 18),
        ]),
        'swap',
        null,
        'title'
      );
      this.fields = {
        fontSize: this._slider('fontSize', {
          min: 12,
          max: 64,
          def: () => NDS.DEFAULT_STYLES[this.sel].fontSize,
          onChange: (v) => style({ fontSize: v }),
        }),
        color: this._dots('color', TEXT_COLORS, (c) => style({ color: c })),
        look: this._looks((patch) => style(patch)),
        lookColor: this._dots('effectColor', EFFECT_COLORS, (c) => style(this._current().bgEnabled ? { bgColor: c } : { effectColor: c })),
        bgOpacity: this._slider('opacity', { min: 0, max: 100, step: 5, unit: '%', def: () => 50, onChange: (v) => style({ bgOpacity: v / 100 }) }),
        phonetic: this._switch('phonetic', (v) => style({ phonetic: v })),
      };
      const f = this.fields;

      const layout = (patch) => this.handlers.onLayoutChange(patch);
      this.layoutFields = {
        avoid: this._switch('avoidOverlap', (v) => layout({ avoidOverlap: v })),
        gap: this._slider('gap', { min: 0, max: 40, def: () => NDS.DEFAULT_LAYOUT.gap, onChange: (v) => layout({ gap: v }) }),
        lift: this._switch('lift', (v) => layout({ liftWithControls: v })),
      };
      const L = this.layoutFields;

      // Một dòng cài đặt: nhãn bên trái, điều khiển bên phải.
      const cell = (key, ...controls) =>
        h('div', { class: 'nds-cell' }, [this._i18n(h('span', { class: 'nds-cell-label' }), key), ...controls]);
      // Công tắc kèm một dòng trạng thái dưới tên.
      const switchCell = (key, status, input) =>
        h('div', { class: 'nds-cell' }, [h('div', { class: 'nds-cell-body' }, [this._i18n(h('div'), key), status]), input.wrap]);
      // Thanh kéo có tên và số ở trên.
      const slideCell = (key, slider, icon) =>
        h('div', { class: 'nds-slide' }, [
          h('div', { class: 'nds-slide-head' }, [
            icon ? NDS.icon(icon, 20) : null,
            this._i18n(h('span', { class: 'nds-cell-label' }), key),
            slider.out,
          ]),
          slider.el,
        ]);

      this.trackPicks = this.trackSelects.map((sel) => NDS.pick(sel));
      this.pinyinName = h('span', { class: 'nds-num' }, 'Pinyin');
      this.lookColorRow = f.lookColor.el;
      this.opacityCell = slideCell('opacity', f.bgOpacity);
      this.phoneticCell = cell('phonetic', f.phonetic.wrap);
      this.pinyinSourceCell = cell('pinyinSource', NDS.pick(this.pinyinSelect));
      this.narrCells = [
        cell('narrVoice', NDS.pick(this.narrVoice)),
        slideCell('narrDuck', this.narrDuck, 'film'),
        slideCell('narrVolume', this.narrVolume, 'speech'),
      ];
      this.narrServerCell = cell('narrServer', this.narrServer);
      this.gapCell = slideCell('gap', L.gap);

      const letter = (size) => h('span', { class: 'nds-letter', style: `font-size:${size}px`, 'aria-hidden': 'true' }, 'A');
      this.pages = {
        subs: h('div', { class: 'nds-page' }, [
          h('div', { class: 'nds-preview' }, [...this.samples.map((x) => x.el), this.swapButton]),
          cell('language', ...this.trackPicks, this.pinyinName),
          ...this.trackStatus,
          this.phoneticCell,
          h('div', { class: 'nds-size' }, [letter(12), f.fontSize.el, letter(18), f.fontSize.out]),
          f.color.el,
          f.look.el,
          this.lookColorRow,
          this.opacityCell,
        ]),
        narr: h('div', { class: 'nds-page' }, [
          switchCell('narr', this.narrStatus, this.narrInput),
          ...this.narrCells,
          this.narrServerCell,
        ]),
        more: h('div', { class: 'nds-page' }, [
          switchCell('pinyin', this.pinyinStatus, this.pinyinInput),
          this.pinyinSourceCell,
          h('div', { class: 'nds-group' }, [cell('avoidOverlap', L.avoid.wrap), this.gapCell, cell('lift', L.lift.wrap)]),
        ]),
      };
      this.tabButtons = Object.entries({ subs: 'tabSubs', narr: 'tabNarr', more: 'tabMore' }).map(([id, key]) => {
        const b = h('button', { type: 'button', class: 'nds-seg-btn', role: 'tab', onclick: () => this._setTab(id) });
        b.dataset.tab = id;
        return this._i18n(b, key);
      });

      // Chân panel: phiên bản, đặt lại (hỏi trước khi làm), chẩn đoán (chụp màn hình phần này khi báo lỗi).
      this.updateBar = h('div', { class: 'nds-update-bar' });
      this.updateRow = h('div', { class: 'nds-foot-row' });
      this.updateState = null;
      this.diagText = h('pre', { class: 'nds-diag-text', hidden: true });
      this._i18n(this.diagText, 'collecting');
      const diagButton = h(
        'button',
        {
          type: 'button',
          class: 'nds-link',
          'aria-expanded': 'false',
          onclick: () => {
            this.diagText.hidden = !this.diagText.hidden;
            diagButton.setAttribute('aria-expanded', String(!this.diagText.hidden));
            if (!this.diagText.hidden) this.diagText.scrollIntoView({ block: 'nearest' });
          },
        },
        [NDS.icon('pulse', 14, 2), this._i18n(h('span'), 'diag')]
      );
      const askReset = (ask) => {
        this.resetAsk.hidden = !ask;
        this.footTools.hidden = ask;
      };
      this.footTools = h('div', { class: 'nds-foot-row' }, [
        h('button', { type: 'button', class: 'nds-link', onclick: () => askReset(true) }, [
          NDS.icon('repeat', 14, 2),
          this._i18n(h('span'), 'reset'),
        ]),
        diagButton,
        h('a', { class: 'nds-link nds-push', href: 'https://t.me/calm52hz', target: '_blank', rel: 'noopener noreferrer' }, '@calm52hz'),
      ]);
      this.resetAsk = h('div', { class: 'nds-ask', hidden: true }, [
        this._i18n(h('div', { class: 'nds-sub' }), 'resetAsk'),
        h('div', { class: 'nds-ask-buttons' }, [
          this._i18n(h('button', { type: 'button', class: 'nds-act nds-act-quiet', onclick: () => askReset(false) }), 'cancel'),
          this._i18n(
            h('button', {
              type: 'button',
              class: 'nds-act',
              onclick: () => {
                askReset(false);
                this.handlers.onReset();
              },
            }),
            'resetYes'
          ),
        ]),
      ]);
      this._closeAsk = () => askReset(false);

      this.panel = h('div', { class: 'nds-panel nds-hidden' }, [
        h('header', { class: 'nds-panel-header' }, [
          this._i18n(h('div', { class: 'nds-panel-title' }), 'title'),
          this.enabledInput.wrap,
          this.langSeg.el,
          this._i18n(
            h('button', { type: 'button', class: 'nds-tool', onclick: () => this.setOpen(false) }, [NDS.icon('x')]),
            'close',
            null,
            'title'
          ),
        ]),
        this.updateBar,
        this.movieStatus,
        h('div', { class: 'nds-seg nds-tabs', role: 'tablist' }, this.tabButtons),
        ...Object.values(this.pages),
        h('footer', { class: 'nds-foot' }, [this.updateRow, this.footTools, this.resetAsk, this.diagText]),
      ]);
      this._setTab('subs');
      NDS.swallowPointerEvents(this.panel);
      // Không để phím gõ trong panel kích hoạt phím tắt của Netflix (space = pause, f = fullscreen...).
      for (const type of ['keydown', 'keyup', 'keypress']) {
        this.panel.addEventListener(type, (e) => e.stopPropagation());
      }
      // Cuộn trong panel không lan ra player.
      this.panel.addEventListener('wheel', (e) => e.stopPropagation());

      // Bấm ra ngoài panel thì đóng panel.
      document.addEventListener('pointerdown', (e) => {
        // Kéo/chỉnh phụ đề trên màn hình không làm đóng panel.
        const onBlock = e.target.closest && e.target.closest('.nds-block');
        const onTranscript = e.target.closest && e.target.closest('.nds-transcript');
        if (this.open && !onBlock && !onTranscript && !this.panel.contains(e.target) && !this.buttons.contains(e.target)) {
          this.setOpen(false);
        }
      }, true);

      this._renderUpdate();
      setTimeout(() => this.checkUpdate(false), 4000);
    }

    // ---------- Cập nhật ----------

    /** Hỏi service worker có bản mới không (force = bỏ qua kết quả đã lưu). */
    checkUpdate(force) {
      if (!NDS.extAlive || !NDS.extAlive()) return;
      if (force || !this.updateState) {
        this.updateState = { ...(this.updateState || {}), status: 'checking' };
        this._renderUpdate();
      }
      chrome.runtime
        .sendMessage({ type: 'NDS_UPDATE_CHECK', force: !!force })
        .then((res) => {
          this.updateState = res || { status: 'error' };
          this._renderUpdate();
        })
        .catch(() => {
          this.updateState = { status: 'error' };
          this._renderUpdate();
        });
    }

    _applyUpdate() {
      if (!NDS.extAlive || !NDS.extAlive()) return;
      chrome.runtime.sendMessage({ type: 'NDS_UPDATE_APPLY' }).then((res) => {
        if (res && res.ok) {
          this.updateState = { ...this.updateState, status: 'applying' };
          this._renderUpdate();
          setTimeout(() => location.reload(), 1500);
        } else {
          this.checkUpdate(true);
        }
      }).catch(() => {});
    }

    _renderUpdate() {
      const st = this.updateState || { status: 'checking' };
      const cur = st.current || (NDS.extAlive && NDS.extAlive() ? chrome.runtime.getManifest().version : '');
      const has = st.status === 'available' || st.status === 'ready' || st.status === 'downloading';
      this.button.classList.toggle('nds-has-update', has);
      // Có bản mới: dải vàng ở đầu panel. Còn lại: một dòng nhỏ ở chân panel.
      const bar = this.updateBar;
      const row = this.updateRow;
      bar.textContent = '';
      row.textContent = '';
      bar.removeAttribute('title');
      bar.hidden = !(has || st.status === 'applying');
      const msg = (key) => h('span', { class: 'nds-update-msg' }, NDS.t(key, { v: st.latest }));
      const text = (key) => h('span', { class: 'nds-sub' }, NDS.t('updVersion', { v: cur }) + ', ' + NDS.t(key));
      const recheck = () =>
        h('button', { type: 'button', class: 'nds-link nds-push', onclick: () => this.checkUpdate(true) }, NDS.t('updRecheck'));
      const external = (cls, href, key) => h('a', { class: cls, href, target: '_blank', rel: 'noopener noreferrer' }, NDS.t(key));
      switch (st.status) {
        case 'latest':
          row.append(text('updLatest'), recheck());
          break;
        case 'available': // bản cài thủ công từ GitHub
          bar.append(msg('updAvailable'), external('nds-act nds-act-dark', st.zip, 'updDownload'));
          bar.title = NDS.t('updManualHint');
          row.append(
            h('span', { class: 'nds-sub' }, NDS.t('updVersion', { v: cur })),
            external('nds-link nds-push', st.page, 'updHow')
          );
          break;
        case 'downloading':
          bar.append(msg('updDownloading'));
          row.append(h('span', { class: 'nds-sub' }, NDS.t('updVersion', { v: cur })), recheck());
          break;
        case 'ready':
          bar.append(
            msg('updAvailable'),
            h('button', { type: 'button', class: 'nds-act nds-act-dark', onclick: () => this._applyUpdate() }, NDS.t('updNow'))
          );
          break;
        case 'applying':
          bar.append(msg('updApplying'));
          break;
        case 'throttled':
          row.append(text('updThrottled'));
          break;
        case 'error':
          row.append(text('updError'), recheck());
          break;
        default:
          row.append(text('updChecking'));
      }
      row.hidden = !row.childNodes.length;
    }

    // ---------- Thành phần ----------

    // Gắn chữ dịch được vào node (textContent hoặc thuộc tính attr).
    _i18n(node, key, params, attr) {
      this.i18nNodes.push({ node, key, params, attr });
      return node;
    }

    _switch(labelKey, onChange) {
      const input = h('input', { type: 'checkbox', role: 'switch', onchange: (e) => onChange(e.target.checked) });
      this._i18n(input, labelKey, null, 'aria-label');
      input.wrap = h('label', { class: 'nds-switch' }, [input, h('span', { class: 'nds-switch-track' })]);
      return input;
    }

    _slider(labelKey, options) {
      const s = NDS.slider(options);
      this._i18n(s.input, labelKey, null, 'aria-label');
      return s;
    }

    /** Hàng chấm màu: các màu có sẵn + chấm cầu vồng mở bảng màu của máy. */
    _dots(labelKey, colors, onPick) {
      const dots = colors.map(([value, key]) => {
        const b = h('button', { type: 'button', class: 'nds-dot', style: `--nds-c:${value}`, onclick: () => onPick(value) });
        this._i18n(b, key, null, 'title');
        return { value, b };
      });
      const input = h('input', { type: 'color', oninput: (e) => onPick(e.target.value) });
      this._i18n(input, 'customColor', null, 'title');
      const other = h('span', { class: 'nds-dot nds-dot-other' }, [input]);
      const el = h('div', { class: 'nds-dots', role: 'group' }, [...dots.map((d) => d.b), other]);
      this._i18n(el, labelKey, null, 'aria-label');
      return {
        el,
        set(value) {
          let known = false;
          for (const d of dots) {
            const on = d.value === value.toLowerCase();
            known = known || on;
            d.b.setAttribute('aria-pressed', String(on));
          }
          other.classList.toggle('nds-on', !known);
          input.value = value;
        },
      };
    }

    /** Bốn ô Trơn / Viền / Bóng / Nền, chữ mẫu trong ô mang đúng màu của dòng đang chỉnh. */
    _looks(onPick) {
      const tiles = LOOKS.map((look) => {
        const text = h('span', { class: 'nds-look-text', 'aria-hidden': 'true' }, 'Aa');
        const b = h('button', { type: 'button', class: 'nds-look', onclick: () => onPick(look.patch) }, [
          h('span', { class: 'nds-look-box' }, [text]),
          this._i18n(h('span'), look.key),
        ]);
        return { look, b, text };
      });
      const el = h('div', { class: 'nds-looks', role: 'group' }, tiles.map((x) => x.b));
      this._i18n(el, 'effect', null, 'aria-label');
      return {
        el,
        set(s) {
          for (const { look, b, text } of tiles) {
            paint(text, { ...s, ...look.patch }, 18);
            b.setAttribute('aria-pressed', String(look.id === lookOf(s)));
          }
        },
      };
    }

    _current() {
      return this.lastState.settings.styles[this.sel];
    }

    _select(idx) {
      this.sel = idx;
      this._renderStyleFields();
    }

    // Hai dòng sẽ đổi chỗ: hai dòng đang hiện (kể cả dòng Pinyin); hiện cả ba thì là hai phụ đề.
    _swapPair() {
      const on = [0, 1, 2].filter((i) => this.lastState.lines[i].on);
      return on.length < 2 ? null : on.slice(0, 2);
    }

    _setTab(id) {
      for (const b of this.tabButtons) b.setAttribute('aria-selected', String(b.dataset.tab === id));
      for (const [k, page] of Object.entries(this.pages)) page.hidden = k !== id;
      this.panel.scrollTop = 0;
    }

    _segmented(options, onSelect, extraClass = '') {
      const buttons = options.map((o) => {
        const b = h('button', { type: 'button', class: 'nds-seg-btn', onclick: () => onSelect(o.value) }, o.text || '');
        if (o.key) this._i18n(b, o.key, o.params);
        return { value: o.value, b };
      });
      const el = h('div', { class: `nds-seg ${extraClass}` }, buttons.map((x) => x.b));
      return {
        el,
        set(value) {
          buttons.forEach((x) => x.b.setAttribute('aria-pressed', String(x.value === value)));
        },
      };
    }

    _applyLanguage() {
      if (this.updateRow) this._renderUpdate();
      for (const { node, key, params, attr } of this.i18nNodes) {
        const text = NDS.t(key, params);
        if (attr) node.setAttribute(attr, text);
        else node.textContent = text;
      }
      this.trackSignature = null; // dựng lại option phụ đề ("Tắt", "chỉ có dạng ảnh"...)
    }

    // ---------- API cho main.js ----------

    setOpen(open) {
      if (this.open === open) return;
      this.open = open;
      if (open) this.checkUpdate(false);
      if (!open) this._closeAsk();
      this.panel.classList.toggle('nds-hidden', !open);
      this.button.classList.toggle('nds-open', open);
      this.handlers.onOpenChange(open);
    }

    /** Bấm vào một phụ đề trên phim khi panel đang mở → mở kiểu chữ của phụ đề đó. */
    showStyle(idx) {
      if (!this.open) return;
      this._setTab('subs');
      this._select(idx);
    }

    /** Thứ tự các dòng trên phim, từ trên xuống; khung xem trước xếp theo. */
    setOrder(order) {
      this.samples.forEach((x, i) => (x.el.style.order = order.indexOf(i)));
    }

    setDiag(text) {
      this.diagText.textContent = text;
    }

    setButtonVisible(visible) {
      this.buttons.classList.toggle('nds-hidden-soft', !visible);
    }

    setTranscriptOpen(open) {
      this.trButton.setAttribute('aria-pressed', String(!!open));
    }

    /**
     * state: { settings, tracks, selected:[id|null,id|null], lines:[{name, on, language} x3],
     *          trackStatus:[msg,msg], movieStatus:msg }  (msg = null | {key, params})
     */
    update(state) {
      this.lastState = state;
      const { settings, tracks } = state;

      const lang = NDS.lang();
      if (lang !== this.lang) {
        this.lang = lang;
        this._applyLanguage();
      }
      this.langSeg.set(lang);
      this.enabledInput.checked = settings.enabled;

      // Dựng lại option khi danh sách track đổi (đổi phim/tập) hoặc đổi ngôn ngữ.
      const sig = tracks.map((t) => t.id + t.status).join('|');
      if (sig !== this.trackSignature) {
        this.trackSignature = sig;
        for (const select of this.trackSelects) {
          select.textContent = '';
          select.append(h('option', { value: '' }, NDS.t('off')));
          for (const t of tracks) {
            select.append(h('option', { value: t.id, disabled: t.status !== 'text' }, trackLabel(t)));
          }
        }
      }
      this.trackSelects.forEach((select, i) => {
        select.value = state.selected[i] || '';
        NDS.syncPick(select);
        this.trackStatus[i].textContent = NDS.tm(state.trackStatus[i]);
      });
      this.movieStatus.textContent = NDS.tm(state.movieStatus);

      const zh = state.zhTracks || [];
      const psig = this.lang + '|' + zh.map((t) => t.id).join('|');
      if (psig !== this.pinyinSignature) {
        this.pinyinSignature = psig;
        this.pinyinSelect.textContent = '';
        this.pinyinSelect.append(h('option', { value: 'auto' }, NDS.t('pinyinAuto')));
        for (const t of zh) this.pinyinSelect.append(h('option', { value: t.id }, trackLabel(t)));
      }
      this.pinyinInput.checked = !!settings.pinyin.enabled;
      this.pinyinSelect.value = state.pinyinValue || 'auto';
      NDS.syncPick(this.pinyinSelect);
      this.pinyinSourceCell.hidden = !settings.pinyin.enabled || !zh.length;
      this.pinyinStatus.textContent = NDS.tm(state.pinyinStatus);

      const n = settings.narration;
      const voices = state.narrVoices || [];
      const vsig = this.lang + '|' + voices.map((v) => v.name).join('|');
      if (vsig !== this.narrSignature) {
        this.narrSignature = vsig;
        this.narrVoice.textContent = '';
        this.narrVoice.append(h('option', { value: '' }, NDS.t('narrVoiceAuto')));
        for (const v of voices) this.narrVoice.append(h('option', { value: v.name, 'data-short': v.name }, v.about ? `${v.name} (${v.about})` : v.name));
      }
      this.narrInput.checked = n.enabled;
      this.narrStatus.textContent = NDS.tm(state.narrStatus);
      this.narrVoice.value = n.voice;
      if (this.narrVoice.selectedIndex < 0) this.narrVoice.value = '';
      NDS.syncPick(this.narrVoice);
      this.narrDuck.set(Math.round(n.duck * 100));
      this.narrVolume.set(Math.round(n.volume * 100));
      for (const c of this.narrCells) c.hidden = !n.enabled || !voices.length;
      // Địa chỉ máy đọc chỉ hiện khi chưa nối được.
      this.narrServerCell.hidden = !n.enabled || !(state.narrOffline || document.activeElement === this.narrServer);
      if (document.activeElement !== this.narrServer) this.narrServer.value = n.server.replace(/^http:\/\//, '');

      const layout = settings.layout;
      const L = this.layoutFields;
      L.avoid.checked = layout.avoidOverlap;
      L.gap.set(layout.gap);
      this.gapCell.hidden = !layout.avoidOverlap;
      L.lift.checked = layout.liftWithControls;
      this._renderStyleFields();
    }

    _renderStyleFields() {
      if (!this.lastState) return;
      const { settings, lines } = this.lastState;
      if (!lines[this.sel].on && this.sel === 2) this.sel = 0;

      this.samples.forEach(({ el, text }, i) => {
        const line = lines[i];
        const s = settings.styles[i];
        el.hidden = i === 2 && !line.on;
        el.setAttribute('aria-pressed', String(i === this.sel));
        const name = line.on ? line.name : NDS.t('off');
        el.title = NDS.t('editLine', { name });
        text.textContent = line.on ? sampleOf(line) : NDS.t('off');
        text.classList.toggle('nds-muted', !line.on);
        // Thu theo cỡ thật để kéo cỡ chữ là thấy ngay trong khung; phim phía sau mới là cỡ đúng.
        const px = Math.min(21, Math.max(11, s.fontSize * 0.57));
        text.style.fontSize = px + 'px';
        if (line.on) paint(text, s, px);
        else text.removeAttribute('style');
      });
      this.swapButton.disabled = !this._swapPair();

      this.trackPicks.forEach((el, i) => (el.hidden = i !== this.sel));
      this.trackStatus.forEach((el, i) => (el.hidden = i !== this.sel));
      this.pinyinName.hidden = this.sel !== 2;

      const s = this._current();
      const f = this.fields;
      const look = lookOf(s);
      f.fontSize.set(s.fontSize);
      f.color.set(s.color);
      f.look.set(s);
      f.lookColor.set(look === 'box' ? s.bgColor : s.effectColor);
      this.lookColorRow.hidden = look === 'none';
      f.bgOpacity.set(Math.round(s.bgOpacity * 100));
      this.opacityCell.hidden = look !== 'box';
      f.phonetic.checked = !!s.phonetic;
      this.phoneticCell.hidden = NDS.Phonetic.kind(lines[this.sel].language) !== 'ja';
    }
  };
})();
