/*
 * menu.js — nút nổi trên player + panel cài đặt 3 tab (phong cách Nagi, xem styles.css).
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

  NDS.Menu = class {
    /**
     * handlers: {
     *   onToggleEnabled(bool), onSelectTrack(idx, trackId|null),
     *   onStyleChange(idx, patch), onLayoutChange(patch), onLanguageChange(lang),
     *   onReset(), onOpenChange(bool), onToggleTranscript(),
     *   onPinyinToggle(bool), onPinyinTrack('auto'|trackId)
     * }
     */
    constructor(handlers) {
      this.handlers = handlers;
      this.open = false;
      this.styleTab = 0;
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
      this.tab = 'lang';
      this.enabledInput = this._switch('enable', (v) => this.handlers.onToggleEnabled(v));

      this.trackSelects = [0, 1].map((idx) => {
        const sel = h('select', { onchange: (e) => this.handlers.onSelectTrack(idx, e.target.value || null) });
        return this._i18n(sel, 'sub', { n: idx + 1 }, 'aria-label');
      });
      this.trackStatus = [0, 1].map(() => h('div', { class: 'nds-status' }));
      this.movieStatus = h('div', { class: 'nds-status' });

      // Pinyin: công tắc + nguồn chữ Hán (dùng khi không có phụ đề tiếng Trung nào đang bật).
      this.pinyinInput = this._switch('pinyin', (v) => this.handlers.onPinyinToggle(v));
      this.pinyinSelect = h('select', { onchange: (e) => this.handlers.onPinyinTrack(e.target.value) });
      this._i18n(this.pinyinSelect, 'pinyinSource', null, 'aria-label');
      this.pinyinStatus = h('div', { class: 'nds-sub' });
      this.pinyinSignature = null;

      // Thuyết minh: công tắc + giọng, tiếng phim khi đọc, âm lượng giọng, địa chỉ máy đọc.
      const narr = (key) => (value) => this.handlers.onNarration({ [key]: value });
      this.narrInput = this._switch('narr', narr('enabled'));
      this.narrStatus = h('div', { class: 'nds-sub', 'aria-live': 'polite' });
      this.narrVoice = h('select', { onchange: (e) => narr('voice')(e.target.value) });
      this._i18n(this.narrVoice, 'narrVoice', null, 'aria-label');
      this.narrSignature = null;
      this.narrDuck = this._stepper('narrDuck', 0, 100, 5, '%', (v) => narr('duck')(v / 100));
      this.narrVolume = this._stepper('narrVolume', 10, 200, 10, '%', (v) => narr('volume')(v / 100));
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
      this.styleSeg = this._segmented(
        [0, 1, 2].map((i) => (i === 2 ? { value: i, key: 'pinyinTab' } : { value: i, key: 'styleTab', params: { n: i + 1 } })),
        (v) => {
          this.styleTab = v;
          this._renderStyleFields();
        }
      );

      const style = (key) => (value) => this.handlers.onStyleChange(this.styleTab, { [key]: value });
      const color = (key, labelKey) =>
        this._i18n(h('input', { type: 'color', class: 'nds-swatch', oninput: (e) => style(key)(e.target.value) }), labelKey, null, 'aria-label');
      this.fields = {
        fontSize: this._stepper('fontSize', 12, 64, 1, '', style('fontSize')),
        color: color('color', 'color'),
        effect: h('select', { onchange: (e) => style('effect')(e.target.value) }, [
          this._i18n(h('option', { value: 'none' }), 'effectNone'),
          this._i18n(h('option', { value: 'outline' }), 'effectOutline'),
          this._i18n(h('option', { value: 'shadow' }), 'effectShadow'),
        ]),
        effectColor: color('effectColor', 'effectColor'),
        bgEnabled: this._switch('background', style('bgEnabled')),
        bgColor: color('bgColor', 'bgColor'),
        bgOpacity: this._stepper('opacity', 0, 100, 5, '%', (v) => style('bgOpacity')(v / 100)),
        phonetic: this._switch('phonetic', style('phonetic')),
      };
      const f = this.fields;
      this._i18n(f.effect, 'effect', null, 'aria-label');

      const layout = (patch) => this.handlers.onLayoutChange(patch);
      this.layoutFields = {
        avoid: this._switch('avoidOverlap', (v) => layout({ avoidOverlap: v })),
        gap: this._stepper('gap', 0, 40, 1, '', (v) => layout({ gap: v })),
        lift: this._switch('lift', (v) => layout({ liftWithControls: v })),
      };
      const L = this.layoutFields;

      // Một dòng cài đặt: nhãn bên trái, điều khiển bên phải.
      const cell = (key, ...controls) =>
        h('div', { class: 'nds-cell' }, [this._i18n(h('span', { class: 'nds-cell-label' }), key), ...controls]);
      // Ô "Aa" mang đúng màu chữ của phụ đề đó trên phim.
      this.chips = ['Aa', 'Aa', 'pī'].map((text) => h('span', { class: 'nds-chip', 'aria-hidden': 'true' }, text));
      const trackRow = (idx) =>
        h('div', { class: 'nds-cell' }, [
          this.chips[idx],
          h('div', { class: 'nds-cell-body' }, [
            this._i18n(h('div', { class: 'nds-sub' }), 'sub', { n: idx + 1 }),
            NDS.pick(this.trackSelects[idx]),
            this.trackStatus[idx],
          ]),
        ]);

      this.pinyinSourceCell = h('div', { class: 'nds-cell nds-cell-in' }, [
        this._i18n(h('span', { class: 'nds-cell-label nds-sub' }), 'pinyinSource'),
        NDS.pick(this.pinyinSelect),
      ]);
      const inner = (key, control) =>
        h('div', { class: 'nds-cell nds-cell-in' }, [this._i18n(h('span', { class: 'nds-cell-label nds-sub' }), key), control]);
      this.narrCells = [
        inner('narrVoice', NDS.pick(this.narrVoice)),
        inner('narrDuck', this.narrDuck.el),
        inner('narrVolume', this.narrVolume.el),
      ];
      this.narrServerCell = inner('narrServer', this.narrServer);
      this.gapCell = cell('gap', L.gap.el);
      this.opacityCell = cell('opacity', f.bgOpacity.el);
      this.phoneticCell = cell('phonetic', f.phonetic.wrap);

      this.pages = {
        lang: h('div', { class: 'nds-page' }, [
          trackRow(0),
          trackRow(1),
          h('div', { class: 'nds-cell' }, [
            this.chips[2],
            h('div', { class: 'nds-cell-body' }, [this._i18n(h('div'), 'pinyin'), this.pinyinStatus]),
            this.pinyinInput.wrap,
          ]),
          this.pinyinSourceCell,
          h('div', { class: 'nds-cell' }, [
            h('span', { class: 'nds-chip', 'aria-hidden': 'true' }, [NDS.icon('voice')]),
            h('div', { class: 'nds-cell-body' }, [this._i18n(h('div'), 'narr'), this.narrStatus]),
            this.narrInput.wrap,
          ]),
          ...this.narrCells,
          this.narrServerCell,
        ]),
        style: h('div', { class: 'nds-page' }, [
          this.styleSeg.el,
          cell('fontSize', f.fontSize.el),
          cell('color', f.color),
          cell('effect', NDS.pick(f.effect), f.effectColor),
          cell('background', f.bgColor, f.bgEnabled.wrap),
          this.opacityCell,
          this.phoneticCell,
        ]),
        layout: h('div', { class: 'nds-page' }, [
          cell('avoidOverlap', L.avoid.wrap),
          this.gapCell,
          cell('lift', L.lift.wrap),
        ]),
      };
      this.tabButtons = Object.entries({ lang: 'tabLang', style: 'tabStyle', layout: 'tabLayout' }).map(([id, key]) => {
        const b = h('button', { type: 'button', class: 'nds-tab', role: 'tab', onclick: () => this._setTab(id) });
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
          this.langSeg.el,
          this.enabledInput.wrap,
          this._i18n(
            h('button', { type: 'button', class: 'nds-tool', onclick: () => this.setOpen(false) }, [NDS.icon('x')]),
            'close',
            null,
            'title'
          ),
        ]),
        this.updateBar,
        this.movieStatus,
        h('div', { class: 'nds-tabs', role: 'tablist' }, this.tabButtons),
        ...Object.values(this.pages),
        h('footer', { class: 'nds-foot' }, [this.updateRow, this.footTools, this.resetAsk, this.diagText]),
      ]);
      this._setTab('lang');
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

    _stepper(labelKey, min, max, step, unit, onChange) {
      const s = NDS.stepper(min, max, step, unit, onChange);
      this._i18n(s.input, labelKey, null, 'aria-label');
      this._i18n(s.minus, 'less', null, 'title');
      this._i18n(s.plus, 'more', null, 'title');
      return s;
    }

    _setTab(id) {
      this.tab = id;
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
      this.styleTab = idx;
      this._setTab('style');
      this._renderStyleFields();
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
     * state: { settings, tracks, selected:[id|null,id|null],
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
      this.chips.forEach((chip, i) => (chip.style.color = settings.styles[i].color));
      this._renderStyleFields();
    }

    _renderStyleFields() {
      if (!this.lastState) return;
      this.styleSeg.set(this.styleTab);
      const s = this.lastState.settings.styles[this.styleTab];
      const f = this.fields;
      f.fontSize.set(s.fontSize);
      f.color.value = s.color;
      f.effect.value = s.effect;
      NDS.syncPick(f.effect);
      f.effectColor.value = s.effectColor;
      f.effectColor.hidden = s.effect === 'none';
      f.bgEnabled.checked = s.bgEnabled;
      f.bgColor.value = s.bgColor;
      f.bgColor.hidden = !s.bgEnabled;
      f.bgOpacity.set(Math.round(s.bgOpacity * 100));
      this.opacityCell.hidden = !s.bgEnabled;
      f.phonetic.checked = !!s.phonetic;
      // Tab Pinyin: không có mục Furigana.
      this.phoneticCell.hidden = this.styleTab === 2;
    }
  };
})();
