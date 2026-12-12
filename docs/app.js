'use strict';
/* 店內備料叫貨 App — 核心邏輯 + UI
   規格來源：接手指令 + 企劃書 v1.0。換算一律向上取整。
   本檔同時供瀏覽器與 Node 測試載入（UMD 寫法）。 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.OrderApp = api;
  if (typeof document !== 'undefined') api.initUI();
})(typeof self !== 'undefined' ? self : this, function () {

  /* ---------- 品項對應表（明確對應，不用關鍵字判斷） ---------- */
  const INGREDIENTS = [
    { id: 'cabbage',   name: '高麗菜', unit: '箱',   perUnit: 15, kgPerPortion: 10 / 15 },
    { id: 'spinach',   name: '菠菜',   unit: '件',   perUnit: 32, kgPerPortion: 0.375 },
    { id: 'doumiao',   name: '豆苗',   unit: '公斤', perUnit: null, kgPerPortion: 0.3, orderByKg: true },
    { id: 'a菜',       name: 'A菜',    unit: '件',   perUnit: 32, kgPerPortion: 0.375 },
    { id: 'water',     name: '空心菜', unit: '件',   perUnit: 32, kgPerPortion: 0.375 },
    { id: 'amaranth',  name: '莧菜',   unit: '件',   perUnit: 30, kgPerPortion: 0.4 },
    { id: 'sweetleaf', name: '地瓜葉', unit: '單位', perUnit: 13, kgPerPortion: null, kgPerUnit: 4 },
    { id: 'chicken',   name: '醉雞',   unit: '包',   perUnit: 8,  kgPerPortion: null },
    { id: 'pork',      name: '排骨',   unit: '盆',   perUnit: 20, kgPerPortion: null },
  ];

  // code 為銷售系統品號（企劃書第 5 節）；null = 待店方確認
  const ITEMS = [
    { id: 'cabbage',        ingredient: 'cabbage',   name: '高麗菜',         code: '40',   small: false },
    { id: 'cabbage_s',      ingredient: 'cabbage',   name: '高麗菜（小）',   code: '403',  small: true },
    { id: 'spinach',        ingredient: 'spinach',   name: '菠菜',           code: '38',   small: false },
    { id: 'spinach_s',      ingredient: 'spinach',   name: '菠菜（小）',     code: '383',  small: true },
    { id: 'spinach_tofu',   ingredient: 'spinach',   name: '菠菜腐竹',       code: '385',  small: false },
    { id: 'spinach_tofu_s', ingredient: 'spinach',   name: '菠菜腐竹（小）', code: '386',  small: true },
    { id: 'doumiao',        ingredient: 'doumiao',   name: '豆苗',           code: '41',   small: false },
    { id: 'doumiao_s',      ingredient: 'doumiao',   name: '豆苗（小）',     code: '413',  small: true },
    { id: 'doumiao_shrimp', ingredient: 'doumiao',   name: '豆苗蝦仁',       code: '4104', small: false },
    { id: 'doumiao_shrimp_s', ingredient: 'doumiao', name: '豆苗蝦仁（小）', code: null,   small: true },
    { id: 'a菜',            ingredient: 'a菜',       name: 'A菜',            code: '39',   small: false },
    { id: 'a菜_s',          ingredient: 'a菜',       name: 'A菜（小）',      code: '393',  small: true },
    { id: 'water',          ingredient: 'water',     name: '空心菜',         code: null,   small: false },
    { id: 'water_s',        ingredient: 'water',     name: '空心菜（小）',   code: null,   small: true },
    { id: 'amaranth',       ingredient: 'amaranth',  name: '莧菜',           code: null,   small: false },
    { id: 'amaranth_s',     ingredient: 'amaranth',  name: '莧菜（小）',     code: null,   small: true },
    { id: 'sweetleaf',      ingredient: 'sweetleaf', name: '地瓜葉',         code: null,   small: false },
    { id: 'sweetleaf_s',    ingredient: 'sweetleaf', name: '地瓜葉（小）',   code: null,   small: true },
    { id: 'chicken',        ingredient: 'chicken',   name: '紹興醉雞',       code: '57',   small: false },
    { id: 'pork_rice',      ingredient: 'pork',      name: '排骨蛋炒飯',     code: '32',   small: false },
    { id: 'pork_fried',     ingredient: 'pork',      name: '炸排骨',         code: '45',   small: false },
    { id: 'pork_noodle',    ingredient: 'pork',      name: '排骨麵',         code: '06',   small: false },
  ];

  // 明確排除：品名含「排骨」但不計入叫貨
  const EXCLUDED = [
    { id: 'ex_sweet_sour', name: '糖醋排骨',   code: '4804' },
    { id: 'ex_bitter',     name: '苦瓜排骨湯', code: '26' },
  ];

  const DEFAULT_SETTINGS = {
    smallFactor: 1, // 小份以幾份計：1 或 0.5（暫定 1，待店方確認）
    perUnit: Object.fromEntries(INGREDIENTS.filter(i => i.perUnit).map(i => [i.id, i.perUnit])),
    kgPerPortion: Object.fromEntries(INGREDIENTS.filter(i => i.kgPerPortion).map(i => [i.id, i.kgPerPortion])),
  };

  /* ---------- 計算 ---------- */
  const EPS = 1e-9;
  function ceilOrder(x) {
    if (!isFinite(x) || x <= 0) return 0;
    return Math.ceil(x - EPS); // 整除不多加一單位
  }

  // quantities: { itemId: 份數 }；回傳每種食材的總份數/公斤/叫貨量
  function calculate(quantities, settings) {
    const s = mergeSettings(settings);
    return INGREDIENTS.map(ing => {
      let total = 0;
      for (const item of ITEMS) {
        if (item.ingredient !== ing.id) continue;
        const q = Number(quantities[item.id]) || 0;
        total += q * (item.small ? s.smallFactor : 1);
      }
      let order, kg = null, kgLabel = null;
      if (ing.orderByKg) {
        kg = total * s.kgPerPortion[ing.id];
        order = ceilOrder(kg);
        kgLabel = '預估用量';
      } else {
        order = ceilOrder(total / s.perUnit[ing.id]);
        if (ing.kgPerUnit) { kg = order * ing.kgPerUnit; kgLabel = '叫貨公斤'; }
        else if (s.kgPerPortion[ing.id]) { kg = total * s.kgPerPortion[ing.id]; kgLabel = '預估用量'; }
      }
      return { id: ing.id, name: ing.name, unit: ing.unit, total, kg, kgLabel, order };
    });
  }

  function mergeSettings(settings) {
    const s = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    if (!settings) return s;
    if (settings.smallFactor === 0.5 || settings.smallFactor === 1) s.smallFactor = settings.smallFactor;
    for (const k in s.perUnit) {
      const v = Number(settings.perUnit && settings.perUnit[k]);
      if (v > 0) s.perUnit[k] = v;
    }
    for (const k in s.kgPerPortion) {
      const v = Number(settings.kgPerPortion && settings.kgPerPortion[k]);
      if (v > 0) s.kgPerPortion[k] = v;
    }
    return s;
  }

  function formatOrderList(results, dateLabel) {
    const lines = results.map(r => `${r.name}：${r.order}${r.unit}`);
    return (dateLabel ? `叫貨清單（依${dateLabel}銷售）\n` : '') + lines.join('\n');
  }

  /* ---------- 文字解析 ---------- */
  function normalizeText(text) {
    return String(text || '')
      .replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
      .replace(/[（]/g, '(').replace(/[）]/g, ')')
      .replace(/Ａ/g, 'A').replace(/ａ/g, 'a')
      .replace(/(\d)[Oo](?=\d)/g, '$10'); // OCR 常把 0 看成 O（僅數字之間）
  }

  // 品名別名：原名、去括號、（小）→小；比對時移除所有空白
  function aliasesOf(name) {
    const n = normalizeText(name).replace(/\s+/g, '');
    const set = new Set([n, n.replace(/[()]/g, ''), n.replace('(小)', '小')]);
    return [...set].sort((a, b) => b.length - a.length);
  }
  const MATCHERS = [...ITEMS.map(i => ({ ...i, excluded: false })),
                    ...EXCLUDED.map(i => ({ ...i, excluded: true }))]
    .flatMap(item => aliasesOf(item.name).map(alias => ({ alias, item })))
    .sort((a, b) => b.alias.length - a.alias.length);

  function parseDate(text) {
    const t = normalizeText(text);
    let m = t.match(/(?:20\d{2})[\/\-年](\d{1,2})[\/\-月](\d{1,2})/);
    if (m) return `${+m[1]}/${+m[2]}`;
    m = t.match(/(?:^|\D)(\d{1,2})[\/月](\d{1,2})(?:日|\D|$)/);
    if (m && +m[1] >= 1 && +m[1] <= 12 && +m[2] >= 1 && +m[2] <= 31) return `${+m[1]}/${+m[2]}`;
    return null;
  }

  function numbersIn(segment) {
    return [...segment.matchAll(/\d+(?:\.\d+)?/g)].map(m => Number(m[0]));
  }

  /* 解析整段銷售文字。
     回傳 { date, quantities:{itemId:份數}, excluded:[{name,qty}], warnings:[], found:n }
     同一品項重複出現（長圖切段重疊/重複貼上）只計一次；數量衝突時保留先出現的並警告。 */
  function parseSalesText(text) {
    const raw = normalizeText(text);
    const date = parseDate(raw);
    const lines = raw.split(/\r?\n/);
    const quantities = {};
    const excluded = [];
    const warnings = [];
    const consumed = new Set();

    function record(item, qty) {
      if (qty == null || isNaN(qty)) { warnings.push(`「${item.name}」找不到數量，請手動填寫`); return; }
      if (item.excluded) { excluded.push({ name: item.name, qty }); return; }
      if (item.id in quantities) {
        if (quantities[item.id] !== qty) {
          warnings.push(`「${item.name}」出現兩個數量（${quantities[item.id]} 與 ${qty}），先保留 ${quantities[item.id]}，請核對`);
        }
        return; // 重複出現只計一次
      }
      quantities[item.id] = qty;
    }

    lines.forEach((line, li) => {
      if (consumed.has(li)) return;
      const compact = line.replace(/\s+/g, '');
      if (!compact) return;
      // 找本行所有品項（長名優先，避免「菠菜」吃掉「菠菜腐竹（小）」）
      const hits = [];
      const taken = [];
      for (const { alias, item } of MATCHERS) {
        let from = 0;
        while (true) {
          const idx = compact.indexOf(alias, from);
          if (idx < 0) break;
          const end = idx + alias.length;
          if (!taken.some(([a, b]) => idx < b && end > a)) {
            hits.push({ item, start: idx, end });
            taken.push([idx, end]);
          }
          from = idx + 1;
        }
      }
      hits.sort((a, b) => a.start - b.start);
      hits.forEach((hit, hi) => {
        const segEnd = hi + 1 < hits.length ? hits[hi + 1].start : compact.length;
        const after = compact.slice(hit.end, segEnd);
        let nums = numbersIn(after).filter(n => String(n) !== hit.item.code);
        let qty = nums.length ? nums[nums.length - 1] : null;
        if (qty == null && hi === 0) {
          // 數量可能寫在品名前（但要排除品號本身）
          const before = numbersIn(compact.slice(0, hit.start))
            .filter(n => String(n) !== hit.item.code && !(date && compact.includes(date.replace('/', '/')) && n <= 31 && compact.slice(0, hit.start).includes('/')));
          if (before.length) qty = before[before.length - 1];
        }
        if (qty == null && hi === hits.length - 1) {
          // 數量換行到下一行：下一行是純數字（可帶「份」）
          const next = (lines[li + 1] || '').replace(/\s+/g, '');
          const m = next.match(/^(\d+(?:\.\d+)?)份?$/);
          if (m) { qty = Number(m[1]); consumed.add(li + 1); }
        }
        record(hit.item, qty);
      });
    });

    return { date, quantities, excluded, warnings, found: Object.keys(quantities).length };
  }

  /* ---------- UI ---------- */
  function initUI() {
    const $ = sel => document.querySelector(sel);
    const state = {
      quantities: Object.fromEntries(ITEMS.map(i => [i.id, 0])),
      settings: loadSettings(),
      dateLabel: null,
      flagged: new Set(), // 辨識信心低、需優先核對的品項
    };

    function loadSettings() {
      try { return mergeSettings(JSON.parse(localStorage.getItem('orderAppSettings') || 'null')); }
      catch { return mergeSettings(null); }
    }
    function saveSettings() {
      try { localStorage.setItem('orderAppSettings', JSON.stringify(state.settings)); } catch {}
    }

    /* 核對欄位 */
    const reviewEl = $('#review');
    for (const ing of INGREDIENTS) {
      const group = document.createElement('section');
      group.className = 'group';
      group.innerHTML = `<h3>${ing.name}<span class="group-total" id="total-${ing.id}"></span></h3>`;
      for (const item of ITEMS.filter(i => i.ingredient === ing.id)) {
        const row = document.createElement('label');
        row.className = 'item-row';
        row.innerHTML = `
          <span class="item-name">${item.name}${item.code ? `<small>品號 ${item.code}</small>` : '<small>品號待確認</small>'}</span>
          <span class="stepper">
            <button type="button" data-step="-1" aria-label="減少">−</button>
            <input inputmode="numeric" pattern="[0-9]*" min="0" step="1" value="0" id="qty-${item.id}" aria-label="${item.name}份數">
            <button type="button" data-step="1" aria-label="增加">＋</button>
          </span>`;
        const input = row.querySelector('input');
        input.addEventListener('input', () => {
          const v = Math.max(0, Math.floor(Number(input.value) || 0));
          state.quantities[item.id] = v;
          state.flagged.delete(item.id);
          input.classList.remove('flagged');
          render();
        });
        input.addEventListener('blur', () => { input.value = state.quantities[item.id]; });
        row.querySelectorAll('button').forEach(btn => btn.addEventListener('click', () => {
          state.quantities[item.id] = Math.max(0, state.quantities[item.id] + Number(btn.dataset.step));
          input.value = state.quantities[item.id];
          render();
        }));
        group.appendChild(row);
      }
      reviewEl.appendChild(group);
    }

    function syncInputs() {
      for (const item of ITEMS) {
        const input = document.getElementById('qty-' + item.id);
        input.value = state.quantities[item.id];
        input.classList.toggle('flagged', state.flagged.has(item.id));
      }
    }

    /* 結果 */
    function fmt(n, digits = 1) {
      if (n == null) return '—';
      return Number(n.toFixed(digits)).toString();
    }
    function render() {
      const results = calculate(state.quantities, state.settings);
      $('#results').innerHTML = results.map(r => `
        <div class="result-card${r.order ? '' : ' zero'}">
          <div class="result-name">${r.name}</div>
          <div class="result-order">${r.order}<small>${r.unit}</small></div>
          <div class="result-meta">${fmt(r.total)} 份${r.kg != null ? ` · ${r.kgLabel} ${fmt(r.kg)} 公斤` : ''}</div>
        </div>`).join('');
      for (const r of results) {
        const el = document.getElementById('total-' + r.id);
        if (el) el.textContent = `合計 ${fmt(r.total)} 份 → ${r.order}${r.unit}`;
      }
      $('#copy-preview').textContent = formatOrderList(results, state.dateLabel);
      $('#date-label').textContent = state.dateLabel ? `銷售日期：${state.dateLabel}` : '';
      return results;
    }

    function showWarnings(list) {
      const box = $('#warnings');
      if (!list.length) { box.hidden = true; box.innerHTML = ''; return; }
      box.hidden = false;
      box.innerHTML = list.map(w => `<p>⚠ ${w}</p>`).join('');
    }

    function applyParsed(parsed, sourceLabel, lowConfidenceIds) {
      if (!parsed.found) {
        showWarnings([`${sourceLabel}沒有辨識到任何相關品項，請改用文字貼上或手動輸入。`]);
        return false;
      }
      for (const id in parsed.quantities) state.quantities[id] = parsed.quantities[id];
      if (parsed.date) state.dateLabel = parsed.date;
      state.flagged = new Set(lowConfidenceIds || []);
      const notes = [...parsed.warnings];
      if (parsed.excluded.length) {
        notes.push('已排除不計入排骨：' + parsed.excluded.map(e => `${e.name} ${e.qty} 份`).join('、'));
      }
      if (state.flagged.size) notes.push('黃底欄位辨識信心較低，請優先核對。');
      notes.push(`${sourceLabel}辨識到 ${parsed.found} 個品項，已填入下方欄位，請核對後再複製叫貨清單。`);
      showWarnings(notes);
      syncInputs(); render();
      document.getElementById('review-section').scrollIntoView({ behavior: 'smooth' });
      return true;
    }

    /* 文字輸入 */
    $('#parse-text').addEventListener('click', () => {
      applyParsed(parseSalesText($('#sales-text').value), '文字');
    });

    /* 圖片輸入 + 本機 OCR */
    const fileInput = $('#image-file');
    $('#pick-image').addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => {
      if (fileInput.files[0]) handleImage(fileInput.files[0]);
      fileInput.value = '';
    });
    document.addEventListener('paste', e => {
      const item = [...(e.clipboardData || {}).items || []].find(i => i.type.startsWith('image/'));
      if (item) { e.preventDefault(); handleImage(item.getAsFile()); }
    });

    let ocrWorker = null;
    async function loadOCR(onProgress) {
      if (ocrWorker) return ocrWorker;
      if (!window.Tesseract) {
        await new Promise((resolve, reject) => {
          const s = document.createElement('script');
          s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
          s.onload = resolve; s.onerror = reject;
          document.head.appendChild(s);
        });
      }
      ocrWorker = await window.Tesseract.createWorker('chi_tra+eng', 1, {
        logger: m => { if (m.status === 'recognizing text') onProgress(m.progress); },
      });
      return ocrWorker;
    }

    // 長圖切段 + 前處理（深色底粉紅字 → 反色二值化），段與段重疊避免切斷品項
    function sliceImage(img) {
      const targetW = Math.min(1600, Math.max(img.naturalWidth, 1200));
      const scale = targetW / img.naturalWidth;
      const W = Math.round(img.naturalWidth * scale);
      const H = Math.round(img.naturalHeight * scale);
      const segH = 1800, overlap = 260;
      const segments = [];
      for (let y = 0; y < H; y += segH - overlap) {
        const h = Math.min(segH, H - y);
        const canvas = document.createElement('canvas');
        canvas.width = W; canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, y / scale, img.naturalWidth, h / scale, 0, 0, W, h);
        const data = ctx.getImageData(0, 0, W, h);
        const px = data.data;
        let sum = 0;
        for (let i = 0; i < px.length; i += 16) sum += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
        const darkBg = sum / (px.length / 16) < 128;
        for (let i = 0; i < px.length; i += 4) {
          let g = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
          if (darkBg) g = 255 - g;
          const v = g > 160 ? 255 : 0;
          px[i] = px[i + 1] = px[i + 2] = v; px[i + 3] = 255;
        }
        ctx.putImageData(data, 0, 0);
        segments.push(canvas);
        if (y + h >= H) break;
      }
      return segments;
    }

    async function handleImage(file) {
      const status = $('#ocr-status');
      const preview = $('#image-preview');
      const url = URL.createObjectURL(file);
      preview.src = url; preview.hidden = false;
      status.textContent = '圖片載入中…';
      try {
        const img = await new Promise((resolve, reject) => {
          const i = new Image();
          i.onload = () => resolve(i); i.onerror = reject; i.src = url;
        });
        const segments = sliceImage(img);
        status.textContent = `辨識引擎載入中（首次需下載中文模型）…`;
        const worker = await loadOCR(p => {
          status.textContent = `辨識中 ${Math.round(p * 100)}%（共 ${segments.length} 段）`;
        });
        const merged = { date: null, quantities: {}, excluded: [], warnings: [], found: 0 };
        const lowConf = new Set();
        for (let s = 0; s < segments.length; s++) {
          status.textContent = `辨識第 ${s + 1}/${segments.length} 段…`;
          const { data } = await worker.recognize(segments[s]);
          const parsed = parseSalesText(data.text);
          if (!merged.date && parsed.date) merged.date = parsed.date;
          for (const id in parsed.quantities) {
            if (id in merged.quantities) {
              if (merged.quantities[id] !== parsed.quantities[id]) {
                merged.warnings.push(`「${ITEMS.find(i => i.id === id).name}」不同段落數量不一致（${merged.quantities[id]} 與 ${parsed.quantities[id]}），請核對`);
                lowConf.add(id);
              }
            } else {
              merged.quantities[id] = parsed.quantities[id];
              if (data.confidence < 70) lowConf.add(id);
            }
          }
          merged.excluded.push(...parsed.excluded);
          merged.warnings.push(...parsed.warnings);
        }
        merged.found = Object.keys(merged.quantities).length;
        status.textContent = merged.found ? '辨識完成，請核對下方欄位。' : '';
        applyParsed(merged, '圖片', [...lowConf]);
      } catch (err) {
        console.error(err);
        status.textContent = '';
        showWarnings(['圖片辨識失敗（可能是網路無法載入辨識模型，或圖片格式不支援），請改用文字貼上或手動輸入。']);
      }
    }

    /* 設定 */
    const settingsEl = $('#settings-body');
    function renderSettings() {
      settingsEl.innerHTML = `
        <div class="setting-row"><span>小份計算方式</span>
          <span class="segmented">
            <button type="button" data-small="1" class="${state.settings.smallFactor === 1 ? 'on' : ''}">1 份</button>
            <button type="button" data-small="0.5" class="${state.settings.smallFactor === 0.5 ? 'on' : ''}">0.5 份</button>
          </span></div>` +
        INGREDIENTS.filter(i => i.perUnit).map(ing => `
        <div class="setting-row"><span>${ing.name}：每${ing.unit}份數</span>
          <input type="number" min="1" step="1" value="${state.settings.perUnit[ing.id]}" data-perunit="${ing.id}"></div>`).join('') +
        INGREDIENTS.filter(i => i.kgPerPortion).map(ing => `
        <div class="setting-row"><span>${ing.name}：每份公斤</span>
          <input type="number" min="0.01" step="0.005" value="${Number(state.settings.kgPerPortion[ing.id].toFixed(4))}" data-kg="${ing.id}"></div>`).join('') +
        `<button type="button" id="reset-settings" class="ghost">還原預設換算條件</button>`;
      settingsEl.querySelectorAll('[data-small]').forEach(b => b.addEventListener('click', () => {
        state.settings.smallFactor = Number(b.dataset.small);
        saveSettings(); renderSettings(); render();
      }));
      settingsEl.querySelectorAll('[data-perunit]').forEach(inp => inp.addEventListener('change', () => {
        const v = Number(inp.value); if (v > 0) state.settings.perUnit[inp.dataset.perunit] = v;
        saveSettings(); render();
      }));
      settingsEl.querySelectorAll('[data-kg]').forEach(inp => inp.addEventListener('change', () => {
        const v = Number(inp.value); if (v > 0) state.settings.kgPerPortion[inp.dataset.kg] = v;
        saveSettings(); render();
      }));
      $('#reset-settings').addEventListener('click', () => {
        state.settings = mergeSettings(null);
        saveSettings(); renderSettings(); render();
      });
    }
    renderSettings();

    /* 複製與清除 */
    $('#copy-list').addEventListener('click', async () => {
      const text = formatOrderList(calculate(state.quantities, state.settings), state.dateLabel);
      const btn = $('#copy-list');
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = '已複製 ✓';
      } catch {
        const ta = document.createElement('textarea');
        ta.value = text; document.body.appendChild(ta);
        ta.select(); document.execCommand('copy'); ta.remove();
        btn.textContent = '已複製 ✓';
      }
      setTimeout(() => { btn.textContent = '一鍵複製叫貨清單'; }, 1800);
    });
    $('#clear-all').addEventListener('click', () => {
      for (const id in state.quantities) state.quantities[id] = 0;
      state.dateLabel = null; state.flagged.clear();
      $('#sales-text').value = '';
      showWarnings([]); syncInputs(); render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    syncInputs(); render();

    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }

  return { INGREDIENTS, ITEMS, EXCLUDED, DEFAULT_SETTINGS, calculate, parseSalesText, parseDate, formatOrderList, mergeSettings, initUI };
});
