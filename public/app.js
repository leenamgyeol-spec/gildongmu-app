// 길동무 (여럿이 쓰는 판) 화면. 빌드 없는 바닐라 JS.
// 처음에는 일정(글이나 캡처)을 받아 AI가 날짜별로 정리하고, 확인한 뒤 그 여행에 맞춘 비서가 된다.
// 여행마다 id 와 열쇠가 있고 이 휴대폰에 저장된다. 같이 가는 사람은 초대 링크(#t=id.열쇠)로 들어온다.
(() => {
  'use strict';
  // 배포할 때 wrangler.toml 의 BUILD, sw.js 의 BUILD, index.html 의 ?v= 와 같이 올린다.
  const BUILD = 4;
  const BOOK = window.BOOK;
  const qs = new URLSearchParams(location.search);

  // ---------- 작은 도구 ----------
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'style') el.style.cssText = v;
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else if (k === 'checked' || k === 'disabled' || k === 'selected') el[k] = !!v;
        else el.setAttribute(k, v === true ? '' : String(v));
      }
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid == null || kid === false || kid === '') continue;
      el.append(kid instanceof Node ? kid : String(kid));
    }
    return el;
  }
  const $ = (s, el = document) => el.querySelector(s);
  const load = (k, d) => {
    try {
      const v = localStorage.getItem(k);
      return v == null ? d : JSON.parse(v);
    } catch {
      return d;
    }
  };
  const save = (k, v) => {
    try {
      localStorage.setItem(k, JSON.stringify(v));
      return true;
    } catch {
      return false;
    }
  };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const batchim = (w) => { const c = String(w).trim().slice(-1).charCodeAt(0); return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0; };
  const ro = (w) => `${w}${batchim(w) && (String(w).trim().slice(-1).charCodeAt(0) - 0xac00) % 28 !== 8 ? '으로' : '로'}`;

  let toastTimer = null;
  function toast(msg, ms = 2800) {
    let el = $('.toast');
    if (!el) {
      el = h('div', { class: 'toast', role: 'status' });
      document.body.append(el);
    }
    el.textContent = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.remove(), ms);
  }

  // ---------- 시간 ----------
  const WD = ['일', '월', '화', '수', '목', '금', '토'];
  const DEVICE_TZ = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Seoul';
    } catch {
      return 'Asia/Seoul';
    }
  })();
  const TZ = qs.get('tz') || DEVICE_TZ;
  const fmts = new Map();
  function fmt(tz) {
    if (!fmts.has(tz)) {
      fmts.set(tz, new Intl.DateTimeFormat('en-CA', {
        timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
      }));
    }
    return fmts.get(tz);
  }
  function parts(ms, tz = TZ) {
    let f;
    try { f = fmt(tz); } catch { f = fmt('UTC'); }
    const p = {};
    for (const x of f.formatToParts(new Date(ms))) p[x.type] = x.value;
    const date = `${p.year}-${p.month}-${p.day}`;
    return {
      date, y: +p.year, mo: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second,
      hm: `${p.hour}:${p.minute}`, wd: WD[new Date(`${date}T12:00:00Z`).getUTCDay()],
    };
  }
  function offsetMs(ms, tz) {
    const p = parts(ms, tz);
    return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - Math.floor(ms / 1000) * 1000;
  }
  function zonedMs(date, hm, tz = TZ) {
    const [y, mo, d] = date.split('-').map(Number);
    const [hh, mm] = hm.split(':').map(Number);
    const guess = Date.UTC(y, mo - 1, d, hh, mm);
    const off = offsetMs(guess, tz);
    let t = guess - off;
    const off2 = offsetMs(t, tz);
    if (off2 !== off) t = guess - off2;
    return t;
  }
  const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
  let skew = 0;
  if (qs.get('at')) {
    try {
      const [d, t] = qs.get('at').split('T');
      skew = zonedMs(d, (t || '09:00').slice(0, 5), TZ) - Date.now();
    } catch { skew = 0; }
  }
  const now = () => Date.now() + skew;
  const hmOf = (ms, tz = TZ) => parts(ms, tz).hm;
  const roundUp = (ms, min) => Math.ceil(ms / (min * 60000)) * (min * 60000);
  const near5 = (ms) => Math.round(ms / 300000) * 300000;
  function leftText(ms) {
    const m = Math.round(ms / 60000);
    if (m <= -1) return `${-m}분 지남`;
    if (m < 1) return '지금';
    if (m < 60) return `${m}분 남음`;
    if (m >= 1440) return `${Math.floor(m / 1440)}일 ${Math.floor((m % 1440) / 60)}시간 남음`;
    const hh = Math.floor(m / 60);
    const mm = m % 60;
    return mm ? `${hh}시간 ${mm}분 남음` : `${hh}시간 남음`;
  }
  const md = (date) => `${+date.slice(5, 7)}월 ${+date.slice(8, 10)}일`;
  const mdShort = (date) => `${+date.slice(5, 7)}/${+date.slice(8, 10)}`;

  // ---------- 상태 ----------
  const S = {
    id: load('gd.id', ''),
    key: load('gd.key', ''),
    trip: load('gd.trip', null),
    extra: load('gd.extra', null) || { meets: [], hotels: [], memos: [] },
    dirty: load('gd.dirty', false),
    tab: load('gd.tab', 'today'),
    mode: 'app',
    draft: load('gd.draft', null),
    dayView: null,
    wx: load('gd.wx', null),
    rates: load('gd.rates', {}),
    notes: load('gd.notes', {}),
    phr: load('gd.phr', {}),
    chat: load('gd.chat', []),
    trs: load('gd.trs', []),
    set: load('gd.set', { gender: '' }),
    talkLang: load('gd.talkLang', null),
    loc: load('gd.loc', null),
  };
  if (!['today', 'plan', 'talk', 'ask', 'rate', 'help'].includes(S.tab)) S.tab = 'today';
  const notesLoading = {};

  const dayOf = (date) => (S.trip ? S.trip.days.find((d) => d.date === date) || null : null);
  const label = () => S.trip?.label || '집합';
  const isPackage = () => S.trip?.kind === 'package';
  const countryOf = (code) => S.trip?.world?.countries?.[code] || null;
  const langInfo = (k) => S.trip?.world?.langs?.[k] || null;
  function tzLabel(tz) {
    if (tz === 'Asia/Seoul') return '한국';
    const d = S.trip?.days.find((x) => x.tz === tz && x.country !== 'KR');
    if (d) return countryOf(d.country)?.name || tz.split('/').pop();
    return tz.split('/').pop().replace(/_/g, ' ');
  }
  // 오늘 기준으로 '지금 있는 나라' (출발 전이면 첫 외국, 끝났으면 마지막 외국)
  function hereDay() {
    if (!S.trip) return null;
    const p = parts(now());
    const foreign = S.trip.days.filter((d) => d.country && d.country !== 'KR');
    const today = dayOf(p.date);
    if (today && today.country !== 'KR') return today;
    return foreign.find((d) => d.date >= p.date) || foreign[foreign.length - 1] || S.trip.days[0];
  }

  // ---------- 서버 ----------
  async function api(path, opts = {}) {
    const r = await fetch(path, {
      ...opts,
      headers: { 'content-type': 'application/json', 'x-trip': S.id, 'x-key': S.key, ...(opts.headers || {}) },
    });
    if (r.status === 401) {
      forgetTrip();
      startView('이 여행을 찾을 수 없어요. 지워졌거나 링크가 맞지 않아요.');
      throw new Error('pass');
    }
    return r;
  }
  // 집합 장소 위치는 서버로 보내지 않고 이 휴대폰에만 둔다 (같이 가는 사람 폰에서는 장소 이름으로 찾는다)
  const locOf = (m) => load('gd.locs', {})[m.id] || null;
  function setLoc(id, pos) {
    const all = load('gd.locs', {});
    if (pos) all[id] = { lat: pos.lat, lon: pos.lon, acc: pos.acc };
    else delete all[id];
    save('gd.locs', all);
  }
  function forgetTrip() {
    for (const k of ['gd.id', 'gd.key', 'gd.trip', 'gd.extra', 'gd.dirty', 'gd.draft', 'gd.wx', 'gd.notes', 'gd.chat', 'gd.trs', 'gd.talkLang', 'gd.push', 'gd.vkey', 'gd.locs', 'gd.makeReq']) {
      try { localStorage.removeItem(k); } catch { /* 무시 */ }
    }
    Object.assign(S, { id: '', key: '', trip: null, extra: { meets: [], hotels: [], memos: [] }, dirty: false, draft: null, wx: null, notes: {}, chat: [], trs: [], talkLang: null });
  }

  function mergeExtra(a, b) {
    const out = {};
    for (const k of ['meets', 'hotels', 'memos']) {
      const m = new Map();
      for (const x of [...(a?.[k] || []), ...(b?.[k] || [])]) {
        if (!x || !x.id) continue;
        const o = m.get(x.id);
        if (!o || (x.updatedAt || 0) > (o.updatedAt || 0)) m.set(x.id, x);
      }
      out[k] = [...m.values()];
    }
    return out;
  }
  function touch(kind, item) {
    item.updatedAt = Date.now();
    const list = S.extra[kind] || (S.extra[kind] = []);
    const i = list.findIndex((x) => x.id === item.id);
    if (i >= 0) list[i] = item;
    else list.push(item);
    save('gd.extra', S.extra);
    S.dirty = true;
    save('gd.dirty', true);
    syncSoon();
    render();
  }
  let syncTimer = null;
  function syncSoon() {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(sync, 800);
  }
  async function sync() {
    if (!S.id || !S.dirty) return;
    try {
      const r = await api('/api/extra', { method: 'PUT', body: JSON.stringify({ extra: S.extra }) });
      if (!r.ok) return;
      const d = await r.json();
      S.extra = mergeExtra(S.extra, d.extra);
      save('gd.extra', S.extra);
      S.dirty = false;
      save('gd.dirty', false);
    } catch { /* 인터넷이 돌아오면 다시 */ }
  }
  async function refresh() {
    if (!S.id) return false;
    try {
      const r = await api('/api/trip');
      if (!r.ok) return false;
      const d = await r.json();
      const changed = (S.trip?.v || 0) !== (d.trip?.v || 0);
      S.trip = d.trip;
      save('gd.trip', S.trip);
      const before = JSON.stringify(S.extra);
      S.extra = mergeExtra(d.extra, S.extra);
      save('gd.extra', S.extra);
      if (S.dirty) sync();
      if (d.build > BUILD) updateApp();
      if (S.trip && S.mode === 'app' && (changed || before !== JSON.stringify(S.extra))) render();
      if (S.trip) { loadWeather(changed); prefetchNotes(); }
      return true;
    } catch {
      return false;
    }
  }

  // ---------- 날씨 (Open-Meteo, 키 없이. 예보는 16일 뒤까지만 있다) ----------
  function sky(code) {
    if (code == null) return '';
    if (code === 0) return '맑음';
    if (code <= 2) return '구름 조금';
    if (code === 3) return '흐림';
    if (code === 45 || code === 48) return '안개';
    if (code >= 51 && code <= 57) return '이슬비';
    if (code >= 61 && code <= 67) return '비';
    if (code >= 71 && code <= 77) return '눈';
    if (code >= 80 && code <= 82) return '소나기';
    if (code === 85 || code === 86) return '눈';
    if (code >= 95) return '뇌우';
    return '';
  }
  let wxLoading = false;
  async function loadWeather(force) {
    if (!S.trip || wxLoading) return;
    if (!force && S.wx && Date.now() - S.wx.at < 3 * 3600000 && S.wx.v === S.trip.v) return;
    const today = parts(now()).date;
    const last = new Date(Date.parse(`${today}T12:00:00Z`) + 15 * 86400000).toISOString().slice(0, 10);
    const first = new Date(Date.parse(`${today}T12:00:00Z`) - 60 * 86400000).toISOString().slice(0, 10);
    const start = S.trip.from > first ? S.trip.from : first;
    const end = S.trip.to < last ? S.trip.to : last;
    const days = S.trip.days.filter((d) => d.wx && d.date >= start && d.date <= end);
    if (!days.length) return;
    wxLoading = true;
    try {
      const locs = [];
      const index = {};
      for (const d of days) {
        const k = `${d.wx.lat},${d.wx.lon}`;
        if (!(k in index)) { index[k] = locs.length; locs.push(d.wx); }
      }
      const u = new URL('https://api.open-meteo.com/v1/forecast');
      u.searchParams.set('latitude', locs.map((l) => l.lat).join(','));
      u.searchParams.set('longitude', locs.map((l) => l.lon).join(','));
      u.searchParams.set('daily', 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset');
      u.searchParams.set('current', 'temperature_2m,weather_code');
      u.searchParams.set('timezone', 'auto');
      u.searchParams.set('start_date', start);
      u.searchParams.set('end_date', end);
      const r = await fetch(u, { signal: AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined });
      if (!r.ok) return;
      const j = await r.json();
      const arr = Array.isArray(j) ? j : [j];
      const out = {};
      for (const d of days) {
        const L = arr[index[`${d.wx.lat},${d.wx.lon}`]];
        const i = L?.daily?.time?.indexOf(d.date);
        if (i == null || i < 0) continue;
        const D = L.daily;
        out[d.date] = { max: D.temperature_2m_max[i], min: D.temperature_2m_min[i], code: D.weather_code[i], pp: D.precipitation_probability_max?.[i], rise: D.sunrise?.[i], set: D.sunset?.[i] };
      }
      const cur = {};
      locs.forEach((l, i) => {
        const c = arr[i]?.current;
        if (c) cur[`${l.lat},${l.lon}`] = { t: c.temperature_2m };
      });
      S.wx = { at: Date.now(), v: S.trip.v, days: out, cur };
      save('gd.wx', S.wx);
      if (S.mode === 'app' && (S.tab === 'today' || S.tab === 'plan')) render();
    } catch { /* 다음에 다시 */ } finally {
      wxLoading = false;
    }
  }
  function wxSummary() {
    const d = hereDay();
    if (!d || !S.wx || !d.wx) return '';
    const w = S.wx.days?.[d.date];
    if (!w) return '';
    let s = `${d.wx.name} ${d.date} 최고 ${Math.round(w.max)}도, 최저 ${Math.round(w.min)}도, ${sky(w.code)}, 비 올 확률 ${w.pp ?? 0}%.`;
    const next = S.trip.days.find((x) => x.n === d.n + 1);
    const nw = next && next.wx && S.wx.days?.[next.date];
    if (nw) s += ` 다음 날 ${next.wx.name} 최고 ${Math.round(nw.max)}도, 최저 ${Math.round(nw.min)}도, ${sky(nw.code)}.`;
    return s;
  }

  // ---------- 환율 (현지 돈 → 원, 1시간마다 새로) ----------
  const tripCurrencies = () => [...new Set((S.trip?.days || []).map((d) => countryOf(d.country)?.cur).filter((c) => c && c !== 'KRW'))];
  const hereCur = () => countryOf(hereDay()?.country)?.cur || tripCurrencies()[0] || '';
  async function loadRate(cur, force) {
    if (!cur) return false;
    const r0 = S.rates[cur];
    if (!force && r0 && Date.now() - (r0.got || 0) < 3600000) return true;
    try {
      const r = await api(`/api/rate?cur=${cur}${force ? '&fresh=1' : ''}`);
      if (!r.ok) return false;
      const d = await r.json();
      if (!d.krw) return false;
      S.rates[cur] = { ...d, got: Date.now() };
      save('gd.rates', S.rates);
      return true;
    } catch {
      return false;
    }
  }

  // ---------- 위치, 지도 ----------
  function getPos(ms = 8000) {
    return new Promise((res) => {
      if (!navigator.geolocation) { res(null); return; }
      let done = false;
      const fin = (v) => { if (!done) { done = true; res(v); } };
      setTimeout(() => fin(S.loc && Date.now() - S.loc.got < 3600000 ? S.loc : null), ms + 500);
      navigator.geolocation.getCurrentPosition(
        (p) => {
          const v = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, got: Date.now() };
          S.loc = v;
          save('gd.loc', v);
          fin(v);
        },
        () => fin(null),
        { enableHighAccuracy: true, timeout: ms, maximumAge: 60000 },
      );
    });
  }
  const mapSearch = (q) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
  const walkTo = (lat, lon) => `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}&travelmode=walking`;

  // ---------- 사진 ----------
  function loadImage(src) {
    return new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = () => rej(new Error('img'));
      img.src = src;
    });
  }
  async function shrink(src, max, q) {
    const url = typeof src === 'string' ? src : URL.createObjectURL(src);
    try {
      const img = await loadImage(url);
      const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * s));
      c.height = Math.max(1, Math.round(img.naturalHeight * s));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', q);
    } finally {
      if (typeof src !== 'string') URL.revokeObjectURL(url);
    }
  }
  // 긴 일정표 캡처는 글자가 작아지지 않게 위에서부터 잘라서 읽힌다
  async function slicesOf(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await loadImage(url);
      const W = img.naturalWidth;
      const H = img.naturalHeight;
      const scale = Math.min(1, 1080 / W);
      const sliceH = Math.round((1080 * 1.45) / scale);
      const overlap = Math.round(70 / scale);
      const draw = (sy, sh) => {
        const c = document.createElement('canvas');
        c.width = Math.round(W * scale);
        c.height = Math.round(sh * scale);
        c.getContext('2d').drawImage(img, 0, sy, W, sh, 0, 0, c.width, c.height);
        return c.toDataURL('image/jpeg', 0.85);
      };
      const out = [];
      if (H <= sliceH * 1.2) out.push(draw(0, H));
      else {
        for (let y = 0; y < H && out.length < 8; y += sliceH - overlap) {
          out.push(draw(y, Math.min(sliceH, H - y)));
          if (y + sliceH >= H) break;
        }
      }
      return out;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const photoKey = (id) => `gd.ph.${id}`;
  const loadPhoto = (id) => load(photoKey(id), null);
  function savePhoto(id, data) {
    if (!save(photoKey(id), data)) toast('휴대폰 저장 공간이 모자라 사진은 저장하지 못했어요');
  }
  function showPhoto(src) {
    const box = h('div', { class: 'photo-full', role: 'dialog' },
      h('img', { src, alt: `${label()} 장소 사진` }),
      h('button', { class: 'btn', onclick: () => box.remove() }, '닫기'));
    document.body.append(box);
  }

  // ---------- 녹음 (폰에서 녹음해 서버 Whisper 로 받아 적는다) ----------
  const Mic = {
    ctx: null, stream: null, src: null, node: null, on: false, opts: null, guard: null,
    frames: [], speaking: false, hot: 0, voiced: 0, loud: 0, lastVoice: 0, t0: 0, noise: 0, seen: 0, got: false,
    async start(opts) {
      this.stop(false);
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C || !navigator.mediaDevices?.getUserMedia) throw new Error('nomic');
      if (!this.ctx) this.ctx = new C();
      if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
      this.opts = opts;
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });
      if (this.ctx.state !== 'running') { try { await this.ctx.resume(); } catch { /* 무시 */ } }
      this.hook();
      Object.assign(this, { frames: [], speaking: false, hot: 0, voiced: 0, loud: 0, t0: performance.now(), seen: 0, got: false, on: true });
      this.guard = setTimeout(() => {
        if (!this.on || this.got) return;
        try { this.node?.disconnect(); } catch { /* 무시 */ }
        this.node = null;
        try { this.ctx.close(); } catch { /* 무시 */ }
        const C2 = window.AudioContext || window.webkitAudioContext;
        this.ctx = new C2();
        this.ctx.resume().catch(() => {});
        this.hook();
      }, 1500);
    },
    hook() {
      try { this.src?.disconnect(); } catch { /* 무시 */ }
      this.src = this.ctx.createMediaStreamSource(this.stream);
      if (!this.node) {
        this.node = this.ctx.createScriptProcessor(2048, 1, 1);
        this.node.onaudioprocess = (e) => this.frame(e.inputBuffer.getChannelData(0));
        this.node.connect(this.ctx.destination);
      }
      this.src.connect(this.node);
    },
    frame(data) {
      if (!this.on) return;
      this.got = true;
      const f = new Float32Array(data);
      let sum = 0;
      for (let i = 0; i < f.length; i++) sum += f[i] * f[i];
      const rms = Math.sqrt(sum / f.length);
      const t = performance.now();
      this.seen++;
      if (!this.noise) this.noise = Math.min(rms, 0.02) || 0.004;
      if (this.seen <= 3) this.noise = Math.min(this.noise, Math.max(rms, 0.002));
      const startAt = Math.max(this.noise * 3, 0.012);
      const keepAt = Math.max(this.noise * 2, 0.008);
      this.frames.push(f);
      if (rms > keepAt) this.loud++;
      this.opts?.onLevel?.(Math.min(1, rms / 0.1));
      const o = this.opts || {};
      if (!this.speaking) {
        if (rms > startAt) this.hot++;
        else { this.hot = 0; this.noise = Math.min(0.05, this.noise * 0.95 + rms * 0.05); }
        if (this.hot >= 2) { this.speaking = true; this.voiced = 2; this.lastVoice = t; }
        else if (t - this.t0 > (o.waitMs || 8000)) this.finish();
        return;
      }
      if (rms > keepAt) { this.voiced++; this.lastVoice = t; }
      if (t - this.lastVoice > (o.quietMs || 1300) || t - this.t0 > (o.maxMs || 25000)) this.finish();
    },
    finish(manual = false) {
      if (!this.on) return;
      this.on = false;
      clearTimeout(this.guard);
      const frames = this.frames;
      const enough = this.voiced >= 6 || (manual && this.loud >= 6) || this.loud >= 12;
      const rate = this.ctx?.sampleRate || 48000;
      this.frames = [];
      this.release();
      const cb = this.opts?.onDone;
      this.opts = null;
      if (cb) cb(enough ? encodeWav(frames, rate) : null);
    },
    stop(send = true) {
      if (this.on && send) { this.finish(true); return; }
      this.on = false;
      clearTimeout(this.guard);
      this.frames = [];
      this.opts = null;
      this.release();
    },
    release() {
      try { this.src?.disconnect(); } catch { /* 무시 */ }
      this.src = null;
      this.stream?.getTracks().forEach((t) => t.stop());
      this.stream = null;
    },
  };
  function encodeWav(frames, rate) {
    let total = 0;
    for (const f of frames) total += f.length;
    const all = new Float32Array(total);
    let o = 0;
    for (const f of frames) { all.set(f, o); o += f.length; }
    const target = 16000;
    const ratio = rate / target;
    const n = Math.max(1, Math.floor(all.length / ratio));
    const pcm = new Int16Array(n);
    for (let i = 0; i < n; i++) {
      const s = Math.floor(i * ratio);
      const e = Math.min(all.length, Math.max(s + 1, Math.floor((i + 1) * ratio)));
      let acc = 0;
      for (let j = s; j < e; j++) acc += all[j];
      pcm[i] = Math.max(-1, Math.min(1, acc / (e - s))) * 0x7fff;
    }
    const buf = new ArrayBuffer(44 + n * 2);
    const dv = new DataView(buf);
    const ws = (off, str) => { for (let i = 0; i < str.length; i++) dv.setUint8(off + i, str.charCodeAt(i)); };
    ws(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); ws(8, 'WAVE'); ws(12, 'fmt ');
    dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
    dv.setUint32(24, target, true); dv.setUint32(28, target * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
    ws(36, 'data'); dv.setUint32(40, n * 2, true);
    new Int16Array(buf, 44).set(pcm);
    return new Blob([buf], { type: 'audio/wav' });
  }
  function blobToB64(blob) {
    return new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result).split(',')[1] || '');
      r.onerror = rej;
      r.readAsDataURL(blob);
    });
  }
  function quotaMsg(why) {
    const reset = Math.ceil(now() / 86400000) * 86400000;
    return why === 'trip'
      ? `오늘 이 여행이 쓸 수 있는 양을 다 썼어요. ${hmOf(reset)}에 다시 돼요. 일정, 자주 쓰는 말, 환율은 그대로 돼요.`
      : `오늘은 쓰는 사람이 많아 여기까지예요. ${hmOf(reset)}에 다시 돼요. 일정, 자주 쓰는 말, 환율은 그대로 돼요.`;
  }
  async function listen({ lang, onText, onState, onLevel }) {
    if (Mic.on) { Mic.stop(true); return; }
    if (!navigator.onLine) { onState('err', '인터넷이 안 돼서 받아 적지 못해요. 글자로 적어 주세요.'); return; }
    try {
      await Mic.start({
        onLevel,
        waitMs: 8000,
        quietMs: lang === 'ko' ? 1200 : 1500,
        maxMs: 25000,
        onDone: async (wav) => {
          if (!wav) { onState('err', '말소리를 못 들었어요. 다시 눌러 주세요.'); return; }
          onState('busy');
          try {
            const audio = await blobToB64(wav);
            const r = await api('/api/hear', { method: 'POST', body: JSON.stringify({ audio, lang }) });
            const d = await r.json().catch(() => ({}));
            if (!r.ok) { onState('err', d.error === 'quota' ? quotaMsg(d.why) : '받아 적지 못했어요. 다시 해 주세요.'); return; }
            if (!d.text) { onState('err', '말소리를 알아듣지 못했어요. 다시 해 주세요.'); return; }
            onState('idle');
            onText(d.text, d.lang);
          } catch (e) {
            if (e.message !== 'pass') onState('err', '인터넷 연결을 확인해 주세요.');
          }
        },
      });
      onState('rec');
    } catch {
      onState('err', '마이크를 쓸 수 없어요. 마이크를 허용하거나 글자로 적어 주세요.');
    }
  }
  function speak(text, lang) {
    if (!('speechSynthesis' in window)) { toast('이 기기는 소리 내어 읽기를 못 해요'); return; }
    const want = langInfo(lang)?.voice || lang;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = want;
    u.rate = 0.92;
    const vs = speechSynthesis.getVoices();
    const v = vs.find((x) => x.lang.replace('_', '-') === want) || vs.find((x) => x.lang.startsWith(want.slice(0, 2)));
    if (v) u.voice = v;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }
  if ('speechSynthesis' in window) speechSynthesis.getVoices();

  // ---------- 시트, 크게 보여 주기 ----------
  function sheet(...kids) {
    const box = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true' }, ...kids);
    const back = h('div', { class: 'sheet-back' }, box);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    document.body.append(back);
    function close() {
      Mic.stop(false);
      back.remove();
    }
    return close;
  }
  const field = (title, ...inputs) => h('div', { class: 'fld' }, h('span', null, title), ...inputs);
  let wake = null;
  function showBig(text, sub, lang) {
    const stage = h('div', { class: 'stage' }, h('div', { class: 'say-big', lang }, text), sub ? h('div', { class: 'sub' }, sub) : null);
    const box = h('div', { class: 'show', role: 'dialog' }, stage,
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn-line', onclick: () => stage.classList.toggle('flip') }, '뒤집기'),
        lang ? h('button', { class: 'btn-line', onclick: () => speak(text, lang) }, '소리') : null,
        h('button', { class: 'btn-line', onclick: () => { box.remove(); wake?.release?.().catch(() => {}); wake = null; } }, '닫기')));
    document.body.append(box);
    navigator.wakeLock?.request?.('screen').then((w) => { wake = w; }).catch(() => {});
  }

  // ---------- 틀 ----------
  const TABS = [['today', '오늘'], ['plan', '일정'], ['talk', '통역'], ['ask', '물어보기'], ['rate', '환율'], ['help', '도움']];
  function renderTabs() {
    if (S.mode !== 'app') { $('#tabs').replaceChildren(); return; }
    $('#tabs').replaceChildren(...TABS.map(([k, name]) => h('button', {
      'aria-current': S.tab === k ? 'page' : null,
      onclick: () => {
        if (S.tab === k && k === 'plan' && S.dayView) S.dayView = null;
        S.tab = k;
        save('gd.tab', k);
        Mic.stop(false);
        render(true);
        window.scrollTo(0, 0);
      },
    }, name)));
  }
  function renderTop() {
    const top = $('#top');
    if (S.mode !== 'app' || !S.trip) { top.replaceChildren(); return; }
    const t = now();
    const p = parts(t);
    let left;
    if (S.tab === 'plan' && S.dayView) {
      left = h('button', { class: 'back', onclick: () => { S.dayView = null; render(true); } }, '← 일정표');
    } else {
      const day = dayOf(p.date);
      const first = day ? `${day.n}일차` : p.date < S.trip.from ? '출발 전' : '여행 끝';
      left = h('div', null, h('div', { class: 'day' }, first), h('div', { class: 'date' }, `${p.mo}월 ${p.d}일 ${p.wd}요일`));
    }
    let other = ['한국', 'Asia/Seoul'];
    if (TZ === 'Asia/Seoul') {
      const d = hereDay();
      other = d && d.country !== 'KR' ? [tzLabel(d.tz), d.tz] : ['UTC', 'UTC'];
    }
    top.replaceChildren(left, h('div', { class: 'clock' },
      h('b', null, p.hm),
      h('span', null, `${tzLabel(TZ)} 시간, ${other[0]} ${hmOf(t, other[1])}`)));
  }
  const VIEWS = { today: todayView, plan: planView, talk: talkView, ask: askView, rate: rateView, help: helpView };
  function render(force) {
    if (S.mode !== 'app') return;
    if (!S.id || !S.trip) return;
    renderTabs();
    renderTop();
    if (!force && (S.tab === 'talk' || S.tab === 'ask' || S.tab === 'rate')) return;
    const app = $('#app');
    app.className = S.tab === 'ask' ? 'ask-main' : '';
    app.replaceChildren(...[VIEWS[S.tab]()].flat(Infinity).filter(Boolean));
  }
  const sec = (title, kids, side) => h('section', { class: 'sec' }, h('h2', null, h('span', null, title), side ? h('span', { class: 'side' }, side) : null), kids);
  function enterApp() {
    S.mode = 'app';
    $('#app').className = '';
    render(true);
    window.scrollTo(0, 0);
  }

  // ---------- 처음 시작: 여행 만들기 → 일정 알려 주기 → 확인 ----------
  function plainTop(title) {
    $('#tabs').replaceChildren();
    $('#top').replaceChildren(h('div', null, h('div', { class: 'date' }, title)));
  }
  function startView(msg = '') {
    S.mode = 'start';
    $('#tabs').replaceChildren();
    $('#top').replaceChildren();
    const note = h('div', { class: 'msg', role: 'alert' }, msg);
    const agree = h('input', { type: 'checkbox', id: 'agree' });
    const btn = h('button', { class: 'btn-ink btn-wide', style: 'margin-top:14px' }, '일정 넣기');
    const btn2 = h('button', { class: 'btn-line btn-wide', style: 'margin-top:8px' }, '같이 일정 짜기');
    // 새 여행을 만들고(열쇠 받기) 다음 화면으로
    const begin = async (b, next) => {
      if (!agree.checked) { note.textContent = '아래 동의에 체크해 주세요.'; return; }
      b.disabled = true;
      note.textContent = '';
      try {
        const r = await fetch('/api/new', { method: 'POST' });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || !d.id) throw new Error(d.error || 'new');
        forgetTrip();
        S.id = d.id;
        S.key = d.key;
        save('gd.id', S.id);
        save('gd.key', S.key);
        save('gd.agreed', Date.now());
        next();
      } catch (e) {
        note.textContent = e.message === 'busy' ? '잠깐 뒤에 다시 눌러 주세요.' : '인터넷 연결을 확인해 주세요.';
        b.disabled = false;
      }
    };
    btn.addEventListener('click', () => begin(btn, () => inputView()));
    btn2.addEventListener('click', () => begin(btn2, () => makeView()));
    $('#app').className = '';
    const blank = (k, text) => h('tr', null, h('td', { class: 'n' }, String(k)), h('td', { class: 'd' }), h('td', { class: 'r faint' }, text || ''));
    $('#app').replaceChildren(h('div', { class: 'gate blank-sheet' },
      h('div', { class: 'brand' }, '길동무'),
      h('h1', null, '여행 일정표'),
      h('table', { class: 'plan' },
        h('thead', null, h('tr', null, h('th', { style: 'text-align:center' }, '일차'), h('th', null, '날짜'), h('th', null, '지역과 일정'))),
        h('tbody', null, blank(1, '일정을 넣거나 같이 짜면 여기가 채워져요'), blank(2), blank(3))),
      h('label', { class: 'consent', for: 'agree' }, agree,
        h('span', null, '만 14세 이상이고, ', h('a', { href: '/privacy.html', target: '_blank' }, '개인정보 처리방침'), '과 ', h('a', { href: '/terms.html', target: '_blank' }, '이용약관'), '에 동의해요.')),
      btn, btn2, note,
      h('p', { class: 'note', style: 'margin-top:14px' }, '※ 같이 가는 사람이 이미 만들었으면 받은 초대 링크를 여세요.'),
      installGuide()));
  }

  // 홈 화면에 추가하는 법 (이미 홈 화면 앱으로 열었으면 안 보임)
  let installEvt = null;
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; document.querySelectorAll('.install-now').forEach((b) => { b.hidden = false; }); });
  const shareIcon = () => {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 20 20');
    svg.setAttribute('class', 'glyph');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = '<path d="M6.5 8H5v10h10V8h-1.5M10 2v10M6.8 5.2 10 2l3.2 3.2" fill="none" stroke="currentColor" stroke-width="1.6"/>';
    return svg;
  };
  function installGuide() {
    if (isStandalone()) return null;
    const ua = navigator.userAgent;
    const inKakao = /KAKAOTALK/i.test(ua);
    const inApp = inKakao || /NAVER\(inapp|Instagram|FBAN|FBAV|Line\//i.test(ua);
    let os = IS_IOS ? 'ios' : 'android';
    const seg = h('div', { class: 'seg', style: 'margin-top:10px' });
    const body = h('div');
    const step = (...c) => h('li', null, ...c);
    const draw = () => {
      seg.replaceChildren(...[['ios', '아이폰'], ['android', '안드로이드']].map(([k, t]) =>
        h('button', { type: 'button', 'aria-pressed': String(os === k), onclick: () => { os = k; draw(); } }, t)));
      const now = h('button', { class: 'btn-ink btn-wide install-now', type: 'button', hidden: !installEvt, style: 'margin-top:12px' }, '지금 홈 화면에 추가');
      now.addEventListener('click', async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice.catch(() => null); installEvt = null; now.hidden = true; });
      body.replaceChildren(
        os === 'ios'
          ? h('ol', { class: 'add-steps' },
            step(h('b', null, '사파리'), '로 이 주소를 열어요.'),
            step('아래쪽 ', h('b', null, '공유 버튼'), ' ', shareIcon(), ' 을 눌러요. 안 보이면 오른쪽 아래 ', h('b', null, '⋯'), ' 을 먼저 눌러요.'),
            step('목록을 내려 ', h('b', null, '홈 화면에 추가'), '를 누르고, 오른쪽 위 ', h('b', null, '추가'), '를 눌러요.'),
            step('홈 화면에 생긴 ', h('b', null, '길동무'), ' 아이콘으로 열어서 시작해요.'))
          : h('div', null,
            now,
            h('ol', { class: 'add-steps' },
              step(h('b', null, '크롬'), '으로 이 주소를 열어요.'),
              step('오른쪽 위 ', h('b', null, '⋮'), ' 메뉴를 눌러요.'),
              step(h('b', null, '홈 화면에 추가'), ' 또는 ', h('b', null, '앱 설치'), '를 누르고 ', h('b', null, '설치'), '를 눌러요.'),
              step('홈 화면에 생긴 ', h('b', null, '길동무'), ' 아이콘으로 열어서 시작해요.')),
            h('p', { class: 'note' }, '※ 삼성 인터넷은 아래 ≡ 메뉴 → 현재 페이지 추가 → 홈 화면.')),
        h('p', { class: 'note' }, os === 'ios'
          ? '※ 아이폰은 홈 화면 앱에서만 알림이 와요. 사파리와 홈 화면 앱은 저장 공간이 따로라서, 일정을 넣기 전에 먼저 추가하는 게 편해요.'
          : '※ 홈 화면에 두면 앱처럼 열리고, 인터넷이 끊겨도 일정이 보여요.'));
    };
    draw();
    const kakao = inKakao
      ? h('a', { class: 'btn-line btn-wide', style: 'margin-top:10px', href: 'kakaotalk://web/openExternal?url=' + encodeURIComponent(location.origin + '/') }, IS_IOS ? '사파리로 열기' : '크롬으로 열기')
      : null;
    return h('section', { class: 'install' },
      h('h2', { class: 'sec-h' }, '홈 화면에 추가하기'),
      inApp ? h('p', { class: 'msg' }, '지금은 다른 앱 안에서 열려 있어요. 먼저 ' + (IS_IOS ? '사파리' : '크롬') + '로 열어 주세요.') : null,
      kakao, seg, body);
  }

  // 같이 일정 짜기: 어디로, 언제, 며칠, 누구와, 어떤 속도, 좋아하는 것 → 날짜별 초안
  const LIKES = ['맛집', '역사·유적', '미술관·박물관', '자연·풍경', '쇼핑', '야경', '온천·쉬기', '아이와 갈 곳'];
  function makeView(msg = '') {
    S.mode = 'make';
    plainTop('같이 일정 짜기');
    const req = load('gd.makeReq', null) || { dest: '', start: '', days: 4, who: '혼자', pace: '보통', likes: [], more: '' };
    const dest = h('input', { class: 'in', type: 'text', value: req.dest, placeholder: '예: 오사카, 교토' });
    const start = h('input', { class: 'in', type: 'date', value: req.start });
    const days = h('select', { class: 'in' }, Array.from({ length: 14 }, (_, i) => h('option', { value: String(i + 1), selected: i + 1 === Number(req.days) }, `${i + 1}일`)));
    const pick = (opts, cur, multi) => {
      const box = h('div', { class: 'picks' });
      let val = multi ? [...cur] : cur;
      const draw = () => box.replaceChildren(...opts.map((o) => h('button', {
        type: 'button',
        'aria-pressed': String(multi ? val.includes(o) : val === o),
        onclick: () => { val = multi ? (val.includes(o) ? val.filter((x) => x !== o) : [...val, o]) : o; draw(); },
      }, o)));
      draw();
      return { box, get: () => val };
    };
    const who = pick(['혼자', '친구', '연인', '가족', '부모님과', '아이와'], req.who, false);
    const pace = pick(['느긋하게', '보통', '빡빡하게'], req.pace, false);
    const likes = pick(LIKES, req.likes, true);
    const more = h('textarea', { class: 'in', rows: 3, placeholder: '예: 첫날은 밤 9시 도착, 하루는 유니버설 스튜디오' }, req.more);
    const status = h('div', { class: 'msg', role: 'status' }, msg);
    const go = h('button', { class: 'btn-ink btn-wide', style: 'margin-top:18px' }, '일정 짜기');
    go.addEventListener('click', async () => {
      const r0 = { dest: dest.value.trim(), start: start.value, days: Number(days.value), who: who.get(), pace: pace.get(), likes: likes.get(), more: more.value.trim() };
      if (!r0.dest) { status.textContent = '어디로 가는지 적어 주세요.'; return; }
      if (!r0.start) { status.textContent = '출발 날짜를 골라 주세요.'; return; }
      save('gd.makeReq', r0);
      go.disabled = true;
      status.textContent = '일정 짜는 중 (1분쯤 걸려요. 화면을 끄지 마세요)';
      try {
        const draft = await makeDraft(r0);
        S.draft = draft;
        save('gd.draft', draft);
        reviewView(draft, false, r0);
      } catch (e) {
        go.disabled = false;
        if (e.message === 'pass') return;
        status.textContent = e.message.startsWith('quota') ? quotaMsg(e.message.split(':')[1]) : '일정을 짜지 못했어요. 다시 눌러 주세요.';
      }
    });
    $('#app').className = '';
    $('#app').replaceChildren(h('div', { class: 'onb' },
      field('어디로', dest),
      h('div', { class: 'two' }, field('출발 날짜', start), field('며칠', days)),
      field('누구와', who.box),
      field('얼마나 다닐까요', pace.box),
      field('좋아하는 것 (여러 개)', likes.box),
      field('더 바라는 것', more),
      go, status,
      h('button', { class: 'linkish', style: 'margin-top:16px', onclick: () => inputView() }, '이미 정한 일정이 있으면 넣기')));
    window.scrollTo(0, 0);
  }
  async function makeDraft(req, prev, change) {
    const r = await api('/api/parse/make', { method: 'POST', body: JSON.stringify({ ...req, prev: prev || null, change: change || '' }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.draft) throw new Error(d.error === 'quota' ? `quota:${d.why}` : d.error || 'make');
    return d.draft;
  }

  function inputView(msg = '') {
    S.mode = 'input';
    plainTop('일정 넣기');
    const shots = [];
    const thumbs = h('div', { class: 'shots' });
    const drawShots = () => thumbs.replaceChildren(...shots.map((s, i) => h('div', { class: 'shot' },
      h('img', { src: s.thumb, alt: `캡처 ${i + 1}` }),
      h('button', { class: 'linkish', onclick: () => { shots.splice(i, 1); drawShots(); } }, '빼기'))));
    const file = h('input', { type: 'file', accept: 'image/*', multiple: true, class: 'hide' });
    file.addEventListener('change', async () => {
      const files = [...file.files].slice(0, 6 - shots.length);
      file.value = '';
      for (const f of files) {
        try { shots.push({ file: f, thumb: await shrink(f, 200, 0.6) }); } catch { toast('사진 하나를 읽지 못했어요'); }
      }
      drawShots();
    });
    const text = h('textarea', { class: 'in', rows: 8, placeholder: '예)\n12월 1일 리스본: 벨렝탑, 제로니모스 수도원\n12월 2일 세비야: 스페인 광장, 세비야 대성당\n\n여행사 일정표 글을 그대로 붙여 넣어도 돼요.' }, S.draftText || '');
    const start = h('input', { class: 'in', type: 'date' });
    let kind = '';
    const seg = h('div', { class: 'seg', role: 'group', 'aria-label': '여행 종류' });
    const drawSeg = () => seg.replaceChildren(...[['package', '패키지'], ['free', '자유 여행'], ['', '잘 모르겠어요']]
      .map(([v, t]) => h('button', { type: 'button', 'aria-pressed': String(kind === v), onclick: () => { kind = v; drawSeg(); } }, t)));
    drawSeg();
    const status = h('div', { class: 'msg', role: 'status' }, msg);
    const go = h('button', { class: 'btn-ink btn-wide', style: 'margin-top:18px' }, '일정 읽기');
    go.addEventListener('click', async () => {
      const typed = text.value.trim();
      S.draftText = typed;
      if (!typed && !shots.length) { status.textContent = '캡처를 올리거나 일정을 적어 주세요.'; return; }
      go.disabled = true;
      try {
        const parts2 = typed ? [typed] : [];
        let k = 0;
        const all = [];
        for (const s of shots) all.push(...(await slicesOf(s.file)));
        for (const img of all.slice(0, 10)) {
          k++;
          status.textContent = `캡처 읽는 중 (${k}/${Math.min(all.length, 10)})`;
          const r = await api('/api/parse/ocr', { method: 'POST', body: JSON.stringify({ image: img }) });
          const d = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(d.error === 'quota' ? `quota:${d.why}` : 'ocr');
          if (d.text) parts2.push(d.text);
        }
        status.textContent = '날짜별로 정리하는 중 (1분쯤 걸려요. 화면을 끄지 마세요)';
        const r = await api('/api/parse/plan', { method: 'POST', body: JSON.stringify({ text: parts2.join('\n\n'), start: start.value || '' }) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error === 'quota' ? `quota:${d.why}` : d.error || 'plan');
        const draft = d.draft;
        if (kind) draft.kind = kind;
        S.draft = draft;
        save('gd.draft', draft);
        reviewView(draft, false);
      } catch (e) {
        go.disabled = false;
        if (e.message === 'pass') return;
        status.textContent = e.message.startsWith('quota') ? quotaMsg(e.message.split(':')[1])
          : e.message === 'parse' || e.message === 'empty' ? '일정을 읽지 못했어요. 날짜와 도시가 보이게 조금 더 적어 주세요.'
            : '읽다가 멈췄어요. 인터넷을 확인하고 다시 눌러 주세요.';
      }
    });
    $('#app').className = '';
    $('#app').replaceChildren(h('div', { class: 'onb' },
      h('div', { class: 'btn-row', style: 'margin-top:18px' }, h('button', { class: 'btn-line', onclick: () => file.click() }, '일정표 캡처 올리기 (여러 장)'), file),
      thumbs,
      field('또는 일정 글', text),
      field('출발 날짜 (일정에 날짜가 없을 때만)', start),
      field('어떤 여행이에요?', seg),
      go, status));
  }

  // 정리된 일정을 확인하고 고치는 화면 (처음 만들 때와 나중에 고칠 때 같이 쓴다)
  function reviewView(draft, editing, made) {
    S.mode = 'review';
    plainTop(editing ? '일정 고치기' : made ? '이렇게 짜 봤어요' : '이렇게 읽었어요');
    const d = JSON.parse(JSON.stringify(draft));
    const title = h('input', { class: 'in', type: 'text', value: d.title || '' });
    let kind = d.kind === 'package' || d.kind === 'free' ? d.kind : '';
    const seg = h('div', { class: 'seg', role: 'group', 'aria-label': '여행 종류' });
    const drawSeg = () => seg.replaceChildren(...[['package', '패키지'], ['free', '자유 여행']]
      .map(([v, t]) => h('button', { type: 'button', 'aria-pressed': String(kind === v), onclick: () => { kind = v; drawSeg(); } }, t)));
    drawSeg();
    const list = h('div');
    const rows = [];
    const countryOpts = (sel) => {
      const names = { ...BOOK.countries };
      if (sel && !names[sel]) names[sel] = sel;
      return [h('option', { value: '', selected: !sel }, '나라 고르기'), ...Object.entries(names).map(([c, n]) => h('option', { value: c, selected: c === sel }, n))];
    };
    function dayBox(x) {
      const date = h('input', { class: 'in', type: 'date', value: x.date || '' });
      const country = h('select', { class: 'in' }, countryOpts(x.country || ''));
      const places = h('input', { class: 'in', type: 'text', value: (x.places || []).join(', '), placeholder: '예: 리스본, 콜라레스' });
      const stops = h('textarea', { class: 'in', rows: Math.max(2, (x.stops || []).length + 1), placeholder: '한 줄에 하나씩. 예: 벨렝탑 / Torre de Belém' },
        (x.stops || []).map((s) => (s.local && s.local !== s.name ? `${s.name} / ${s.local}` : s.name)).join('\n'));
      const note = h('input', { class: 'in', type: 'text', value: x.note || '', placeholder: '예: 자유 시간, 식사, 호텔' });
      const box = h('div', { class: 'day-edit' });
      const row = { x, date, country, places, stops, note, box };
      box.append(
        h('div', { class: 'day-edit-top' }, h('b', { class: 'dn' }, ''), date, country,
          h('button', { class: 'linkish', type: 'button', onclick: () => { if (!confirm(`${rows.indexOf(row) + 1}일차를 뺄까요?`)) return; rows.splice(rows.indexOf(row), 1); box.remove(); number(); } }, '빼기')),
        field('가는 곳', places), field('들르는 곳', stops), field('메모', note));
      rows.push(row);
      return box;
    }
    const number = () => rows.forEach((r, i) => { r.box.querySelector('.dn').textContent = `${i + 1}일차`; });
    for (const x of d.days || []) list.append(dayBox(x));
    number();
    const add = h('button', { class: 'btn-line', type: 'button' }, '+ 하루 더하기');
    add.addEventListener('click', () => {
      const last = rows[rows.length - 1];
      const next = last?.date.value ? new Date(Date.parse(`${last.date.value}T12:00:00Z`) + 86400000).toISOString().slice(0, 10) : '';
      list.append(dayBox({ date: next, country: last?.country.value || '', places: [], stops: [], note: '' }));
      number();
    });
    const status = h('div', { class: 'msg', role: 'status' });
    const go = h('button', { class: 'btn-ink btn-wide', style: 'margin-top:18px' }, editing ? '고친 대로 저장' : '이대로 시작하기');
    // 같이 짠 일정: 바꾸고 싶은 것을 말하면 다시 짠다
    let redo = null;
    if (made) {
      const ask = h('textarea', { class: 'in', rows: 2, placeholder: '예: 둘째 날은 덜 걷게, 하루는 쇼핑만' });
      const redoBtn = h('button', { class: 'btn-line', type: 'button' }, '이대로 다시 짜기');
      const redoMsg = h('div', { class: 'msg', role: 'status' });
      redoBtn.addEventListener('click', async () => {
        const change = ask.value.trim();
        if (!change) { redoMsg.textContent = '바꾸고 싶은 것을 적어 주세요.'; return; }
        redoBtn.disabled = true;
        redoMsg.textContent = '다시 짜는 중 (1분쯤)';
        try {
          const next = await makeDraft(made, { title: title.value.trim(), kind: 'free', days: collect() }, change);
          S.draft = next;
          save('gd.draft', next);
          reviewView(next, false, made);
          toast('다시 짰어요');
        } catch (e) {
          redoBtn.disabled = false;
          if (e.message === 'pass') return;
          redoMsg.textContent = e.message.startsWith('quota') ? quotaMsg(e.message.split(':')[1]) : '다시 짜지 못했어요. 한 번 더 눌러 주세요.';
        }
      });
      redo = h('div', { class: 'redo' }, field('바꾸고 싶은 것', ask), h('div', { class: 'btn-row' }, redoBtn), redoMsg);
    }
    function collect() {
      return rows.map((r, i) => {
        const places = r.places.value.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
        const oldP = r.x.places || [];
        const oldL = r.x.placesLocal || [];
        return {
          n: i + 1,
          date: r.date.value,
          country: r.country.value,
          places,
          placesLocal: places.map((p) => { const k = oldP.indexOf(p); return k >= 0 && oldL[k] ? oldL[k] : p; }),
          stops: r.stops.value.split('\n').map((s) => s.trim()).filter(Boolean).map((s) => {
            const m = s.split(/\s+\/\s+|\s*\/\s*/);
            return { name: m[0].trim(), local: (m[1] || m[0]).trim() };
          }),
          note: r.note.value.trim(),
        };
      });
    }
    go.addEventListener('click', async () => {
      if (!kind) { status.textContent = '패키지인지 자유 여행인지 골라 주세요.'; return; }
      if (!rows.length) { status.textContent = '하루 이상 있어야 해요.'; return; }
      const days = collect();
      if (!days[0].date) { status.textContent = '1일차 날짜를 넣어 주세요. 나머지는 하루씩 이어서 채워요.'; return; }
      go.disabled = true;
      status.textContent = '날씨, 시간대, 공휴일을 맞추는 중';
      try {
        const r = await api('/api/trip', { method: 'PUT', body: JSON.stringify({ draft: { title: title.value.trim(), kind, days } }) });
        const res = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(res.error || 'save');
        S.trip = res.trip;
        save('gd.trip', S.trip);
        S.draft = null;
        try { localStorage.removeItem('gd.draft'); } catch { /* 무시 */ }
        S.notes = {};
        save('gd.notes', S.notes);
        S.wx = null;
        S.tab = editing ? S.tab : 'today';
        save('gd.tab', S.tab);
        enterApp();
        loadWeather(true);
        prefetchNotes();
        sync();
        toast(editing ? '일정을 고쳤어요' : '여행을 만들었어요. 같이 가는 사람은 도움 탭에서 초대하세요.', 4000);
      } catch (e) {
        go.disabled = false;
        if (e.message === 'pass') return;
        status.textContent = e.message === 'nodate' ? '날짜가 비어 있는 날이 있어요.' : '저장하지 못했어요. 인터넷을 확인하고 다시 눌러 주세요.';
      }
    });
    $('#app').className = '';
    $('#app').replaceChildren(h('div', { class: 'onb' },
      redo,
      field('여행 이름', title),
      field('여행 종류', seg),
      list, h('div', { class: 'btn-row' }, add),
      go, status,
      editing ? h('button', { class: 'linkish', style: 'margin-top:14px', onclick: () => enterApp() }, '고치지 않고 돌아가기') : null));
    window.scrollTo(0, 0);
  }

  // ---------- 오늘 ----------
  function todayView() {
    const p = parts(now());
    const day = dayOf(p.date);
    if (day) return dayView(day, true);
    if (p.date < S.trip.from) return beforeView(p);
    return [
      h('div', { class: 'big-count' }, '끝'),
      h('p', { class: 'muted' }, '여행이 끝났어요. 일정표와 기록은 그대로 남아 있어요.'),
      h('button', { class: 'btn-line', onclick: () => { S.tab = 'plan'; save('gd.tab', 'plan'); render(true); } }, '일정표 보기'),
    ];
  }
  function beforeView(p) {
    const left = daysBetween(p.date, S.trip.from);
    const d1 = S.trip.days[0];
    const firstForeign = S.trip.days.find((d) => d.country !== 'KR') || d1;
    return [
      meetBand(),
      pushRow(),
      h('div', { class: 'big-count' }, `${left}일`),
      h('div', { class: 'muted' }, `출발까지 남은 날 (${md(S.trip.from)} ${d1.wd}요일 출발)`),
      h('div', { class: 'route' }, S.trip.title),
      h('div', { class: 'wxline' }, d1.route.join(' → ')),
      firstForeign.wx ? wxLine(firstForeign) : null,
      sec('떠나기 전에', h('ul', { class: 'lines' }, BOOK.before.map((x) => h('li', null, x)))),
      firstForeign.tips.length ? sec(`${firstForeign.n}일차 알아 둘 것`, h('ul', { class: 'lines' }, firstForeign.tips.map((x) => h('li', null, x)))) : null,
      memoSec(),
      h('div', { class: 'btn-row', style: 'margin-top:22px' },
        h('button', { class: 'btn-line', onclick: () => { S.tab = 'plan'; save('gd.tab', 'plan'); render(true); } }, '전체 일정표 보기')),
    ];
  }

  function dayView(day, isToday) {
    const out = [];
    if (isToday) out.push(meetBand(), pushRow());
    out.push(h('div', { class: 'route' }, day.route.join(' → ')));
    if (day.wx) out.push(wxLine(day));
    const nt = S.notes[day.n];
    if (!nt) loadNotes(day.n);
    if (day.stops.length) {
      out.push(sec('들르는 곳', [stopsList(day), h('p', { class: 'note', 'data-foot': day.n }, footOf(day))]));
    }
    const tips = [...day.tips, ...(nt?.tips || [])];
    out.push(h('div', { 'data-day-tips': day.n }, tips.length ? sec('알아 둘 것', h('ul', { class: 'lines' }, tips.map((x) => h('li', null, x)))) : null));
    out.push(h('div', { 'data-day-eat': day.n }, nt?.eat?.length ? sec('먹어 볼 것', h('ul', { class: 'lines' }, nt.eat.map((x) => h('li', null, x)))) : null));
    if (day.note) out.push(sec('메모', h('p', { style: 'margin:8px 0 0' }, day.note)));
    if (day.country !== 'KR' || day.n < S.trip.days.length) out.push(hotelSec(day, isToday));
    if (!isToday) {
      const past = (S.extra.meets || []).filter((m) => !m.deleted && m.at && parts(m.at, m.tz || TZ).date === day.date).sort((a, b) => a.at - b.at);
      if (past.length) {
        out.push(sec(`이날 ${label()}`, past.map((m) => h('div', { class: 'row-item' },
          h('div', { class: 't' }, h('span', { class: 'mono' }, hmOf(m.at, m.tz || TZ)), ` ${m.place || ''}`),
          m.note ? h('div', { class: 's' }, m.note) : null))));
      }
    }
    if (isToday) out.push(memoSec());
    return out;
  }

  function wxLine(day) {
    const w = S.wx?.days?.[day.date];
    if (!w) {
      const far = daysBetween(parts(now()).date, day.date) > 15;
      return h('div', { class: 'wxline' }, far ? `${day.wx.name} 날씨 예보는 2주 전부터 보여요.` : `${day.wx.name} 날씨는 인터넷이 될 때 불러와요.`);
    }
    const c = S.wx?.cur?.[`${day.wx.lat},${day.wx.lon}`];
    const isToday = parts(now()).date === day.date;
    return h('div', { class: 'wxline' },
      `${day.wx.name} `, h('b', null, `${Math.round(w.max)}°`), ' / ', h('b', null, `${Math.round(w.min)}°`),
      ` ${sky(w.code)}`, w.pp != null ? `, 비 올 확률 ${w.pp}%` : '',
      isToday && c ? `, 지금 ${Math.round(c.t)}°` : '',
      w.rise && w.set ? h('div', null, `해 뜨는 시각 ${w.rise.slice(11, 16)}, 지는 시각 ${w.set.slice(11, 16)}`) : null);
  }

  // 들르는 곳 아래 ※ 한 줄 (여행사 일정표처럼)
  function footOf(day) {
    const order = isPackage() ? '순서는 현지 사정에 따라 바뀌기도 해요' : '';
    const ref = S.notes[day.n]?.ai ? '설명은 참고용이에요' : '';
    return order || ref ? `※ ${[order, ref].filter(Boolean).join('. ')}.` : '';
  }
  function stopBody(day, s) {
    const nt = S.notes[day.n];
    const x = nt?.stops?.[s.id];
    const kids = [];
    if (x?.about) kids.push(h('p', null, x.about));
    else if (!nt) kids.push(h('p', { class: 'faint' }, navigator.onLine ? '설명 받는 중' : '인터넷이 되면 설명이 나와요'));
    if (x?.look?.length) kids.push(h('span', { class: 'k' }, '볼 것'), h('ul', null, x.look.map((y) => h('li', null, y))));
    if (x?.eat) kids.push(h('span', { class: 'k' }, '먹을 것'), h('p', null, x.eat));
    if (x?.warn) kids.push(h('span', { class: 'k' }, '주의'), h('p', { class: 'warn' }, x.warn));
    kids.push(h('div', { class: 'btn-row' },
      h('a', { class: 'btn-line', href: mapSearch(s.q || s.local || s.name), target: '_blank', rel: 'noopener' }, '지도'),
      h('button', { class: 'btn-line', onclick: () => askNow(`${s.name}에서 꼭 봐야 할 것과 알아 두면 좋은 이야기를 알려 줘요.`) }, '더 물어보기')));
    return kids;
  }
  function stopsList(day) {
    return h('ol', { class: 'stops' }, day.stops.map((s, i) => h('li', null, h('details', null,
      h('summary', null,
        h('span', { class: 'no' }, String(i + 1)),
        h('span', { class: 'nm' }, s.name),
        h('span', { class: 'arrow', 'aria-hidden': 'true' }, '›'),
        s.local && s.local !== s.name ? h('span', { class: 'lc' }, s.local) : null),
      h('div', { class: 'stop-body', 'data-sid': s.id }, stopBody(day, s))))));
  }
  // 그날 설명을 서버에서 받아 오면 화면을 통째로 다시 그리지 않고 그 자리만 채운다 (펼친 줄이 접히지 않게)
  async function loadNotes(n, quiet) {
    if (!S.trip || notesLoading[n] || !navigator.onLine) return;
    const have = S.notes[n];
    if (have && have.v === S.trip.v) return;
    notesLoading[n] = true;
    try {
      const r = await api(`/api/notes?n=${n}`);
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        if (!quiet && d.error === 'quota') toast(quotaMsg(d.why), 4000);
        return;
      }
      S.notes[n] = { ...d, v: S.trip.v };
      save('gd.notes', S.notes);
      fillNotes(n);
    } catch { /* 다음에 */ } finally {
      notesLoading[n] = false;
    }
  }
  function fillNotes(n) {
    const day = S.trip.days.find((x) => x.n === n);
    if (!day) return;
    for (const s of day.stops) {
      const el = document.querySelector(`[data-sid="${s.id}"]`);
      if (el) el.replaceChildren(...stopBody(day, s));
    }
    const nt = S.notes[n];
    const tipsEl = document.querySelector(`[data-day-tips="${n}"]`);
    const tips = [...day.tips, ...(nt?.tips || [])];
    if (tipsEl) tipsEl.replaceChildren(...(tips.length ? [sec('알아 둘 것', h('ul', { class: 'lines' }, tips.map((x) => h('li', null, x))))] : []));
    const eatEl = document.querySelector(`[data-day-eat="${n}"]`);
    if (eatEl) eatEl.replaceChildren(...(nt?.eat?.length ? [sec('먹어 볼 것', h('ul', { class: 'lines' }, nt.eat.map((x) => h('li', null, x))))] : []));
    const foot = document.querySelector(`[data-foot="${n}"]`);
    if (foot) foot.textContent = footOf(day);
  }
  function prefetchNotes() {
    if (!S.trip) return;
    const p = parts(now());
    const today = dayOf(p.date);
    const list = today ? [today.n, today.n + 1] : p.date < S.trip.from ? [1, 2] : [];
    for (const n of list) if (S.trip.days.some((d) => d.n === n)) loadNotes(n, true);
  }

  // ---------- 집합 / 약속 ----------
  function upcomingMeets() {
    const t = now();
    return (S.extra.meets || []).filter((m) => !m.deleted && !m.done && m.at && m.at > t - 30 * 60000).sort((a, b) => a.at - b.at);
  }
  function meetBand() {
    const list = upcomingMeets();
    const m = list[0];
    if (!m) {
      return h('button', { class: 'meet-add', onclick: () => meetSheet() },
        h('span', { class: 'plus', 'aria-hidden': 'true' }, '+'), `${label()} 시간 적기`,
        h('small', null, isPackage() ? '가이드가 말할 때' : '기차, 예약, 만날 시간'));
    }
    const t = now();
    const left = m.at - t;
    const photo = loadPhoto(m.id);
    const band = h('section', { class: `band${left < 0 ? ' late' : ''}`, 'aria-label': `다음 ${label()}` },
      h('div', { class: 'band-top' },
        h('span', null, parts(m.at, m.tz || TZ).date === parts(t, m.tz || TZ).date ? label() : `${md(parts(m.at, m.tz || TZ).date)} ${label()}`),
        h('span', { class: 'band-left', 'data-left': m.at }, leftText(left))),
      h('div', { class: 'band-time' }, hmOf(m.at, m.tz || TZ)),
      m.place ? h('div', { class: 'band-place' }, m.place) : null,
      m.note ? h('div', { class: 'band-note' }, m.note) : null,
      h('div', { class: 'band-actions' },
        locOf(m) ? h('a', { class: 'btn-line', href: walkTo(locOf(m).lat, locOf(m).lon), target: '_blank', rel: 'noopener' }, '가는 길')
          : m.place ? h('a', { class: 'btn-line', href: mapSearch(m.place), target: '_blank', rel: 'noopener' }, '지도') : null,
        photo ? h('button', { class: 'btn-line', onclick: () => showPhoto(photo) }, '사진') : null,
        h('button', { class: 'btn-line', onclick: () => meetSheet(m) }, '고치기'),
        h('button', { class: 'btn-line', onclick: () => { touch('meets', { ...m, done: true }); } }, isPackage() ? '모였어요' : '끝났어요')));
    const more = list.slice(1, 3).map((x) => h('div', { class: 'band-more' },
      `다음 ${label()} `, h('span', { class: 'mono' }, `${mdShort(parts(x.at, x.tz || TZ).date)} ${hmOf(x.at, x.tz || TZ)}`), ` ${x.place || ''} `,
      h('button', { onclick: () => meetSheet(x) }, '고치기')));
    const add = h('div', { class: 'band-more' }, h('button', { onclick: () => meetSheet() }, `+ ${label()} 하나 더 적기`));
    return [band, ...more, add];
  }

  const KNUM = { 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10, 열한: 11, 열두: 12 };
  function parseMeet(text) {
    const s = String(text || '').replace(/\s+/g, ' ').trim();
    const t = now();
    let ms = null;
    let used = '';
    let m = s.match(/(?:(\d+|한|두|세)\s*시간\s*(반)?)?\s*(?:(\d+)\s*분)?\s*(뒤에?|후에?|있다가)/);
    if (m && (m[1] || m[3])) {
      const mins = (m[1] ? (KNUM[m[1]] || +m[1]) * 60 : 0) + (m[2] ? 30 : 0) + (m[3] ? +m[3] : 0);
      if (mins > 0) { ms = near5(t + mins * 60000); used = m[0]; }
    }
    if (ms == null) {
      m = s.match(/(오전|오후|아침|낮|저녁|밤|새벽)?\s*(\d{1,2}|열두|열한|열|한|두|세|네|다섯|여섯|일곱|여덟|아홉)\s*시\s*(반|(\d{1,2})\s*분)?/);
      let hh;
      let mm;
      if (m) {
        hh = KNUM[m[2]] ?? +m[2];
        mm = m[3] === '반' ? 30 : m[4] ? +m[4] : 0;
      } else {
        m = s.match(/(오전|오후)?\s*(\d{1,2}):(\d{2})/);
        if (m) { hh = +m[2]; mm = +m[3]; }
      }
      if (m && hh <= 24 && mm < 60) {
        const pm = /오후|저녁|밤/.test(m[1] || '');
        const am = /오전|아침|새벽/.test(m[1] || '');
        if (pm && hh < 12) hh += 12;
        if (am && hh === 12) hh = 0;
        const cands = [hh % 24];
        if (!pm && !am && hh >= 1 && hh <= 11) cands.push(hh + 12);
        const today = parts(t).date;
        let best = null;
        for (const c of cands) {
          let at = zonedMs(today, `${String(c).padStart(2, '0')}:${String(mm).padStart(2, '0')}`, TZ);
          if (at < t - 30 * 60000) at += 86400000;
          if (best == null || at < best) best = at;
        }
        ms = best;
        used = m[0];
      }
    }
    let place = used ? s.replace(used, ' ') : s;
    place = place
      .replace(/[.,!?~]+/g, ' ')
      .replace(/자유\s*시간\s*(드릴게요|줄게요|드려요|입니다|이에요|가질게요|가지세요)?/g, ' ')
      .replace(/까지는?/g, ' ')
      .replace(/(다시\s*)?(모이(세요|래요|래|기로|자|라고|면\s*돼요?|면\s*된대요?|시면\s*돼요?|시면\s*됩니다)|모여(요|라)?|집합(이래요?|입니다|이에요|이요|해요|하래요?)?|오세요|오시면\s*돼요?|오래요?|돌아오세요)/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^(에|은|는|에서)\s+/, '')
      .replace(/\s*(으로|로|에서|에)$/, '')
      .trim();
    if (/^(여기|이곳|이 자리|여기서|이쪽)$/.test(place)) place = '여기 (저장한 위치)';
    return { ms, place: place.slice(0, 60) };
  }

  function meetSheet(m) {
    const editing = !!m;
    const L = label();
    const draft = editing ? { ...m } : { id: uid(), tz: TZ, place: '', note: '' };
    const timeIn = h('input', { class: 'in', type: 'time', value: hmOf(editing ? m.at : roundUp(now() + 3600000, 5), editing ? m.tz || TZ : TZ) });
    const placeIn = h('input', { class: 'in', type: 'text', value: draft.place || '', placeholder: isPackage() ? '예: 버스 내린 곳, 성당 정문 앞' : '예: 중앙역 3번 승강장, 미술관 입구', enterkeyhint: 'done' });
    const noteIn = h('input', { class: 'in', type: 'text', value: draft.note || '', placeholder: isPackage() ? '예: 화장실 들렀다 오기' : '예: 기차표 앱에 있음', enterkeyhint: 'done' });
    const heard = h('div', { class: 'heard' });
    const setRel = (min) => { timeIn.value = hmOf(near5(now() + min * 60000)); };
    const chips = h('div', { class: 'chips' }, [[30, '30분 뒤'], [60, '1시간 뒤'], [90, '1시간 30분 뒤'], [120, '2시간 뒤']]
      .map(([min, t]) => h('button', { type: 'button', onclick: () => setRel(min) }, t)));
    let pos = editing ? locOf(m) : null;
    const locCk = h('input', { type: 'checkbox', checked: editing ? !!pos : isPackage() });
    const locMsg = h('span', { class: 'faint' }, editing ? (pos ? '이 휴대폰에 저장된 위치 있음' : '') : '');
    const want = () => {
      if (pos || !locCk.checked) return;
      locMsg.textContent = '위치 찾는 중';
      getPos(10000).then((p) => { pos = p; locMsg.textContent = p ? `정확도 약 ${Math.round(p.acc)}m` : '위치를 못 찾았어요'; });
    };
    locCk.addEventListener('change', want);
    if (!editing) want();
    let photo = editing ? loadPhoto(m.id) : null;
    const prev = h('img', { class: `photo-prev${photo ? '' : ' hide'}`, src: photo || '', alt: `${L} 장소 사진` });
    const file = h('input', { type: 'file', accept: 'image/*', capture: 'environment', class: 'hide' });
    file.addEventListener('change', async () => {
      const f = file.files[0];
      file.value = '';
      if (!f) return;
      try {
        photo = await shrink(f, 900, 0.72);
        prev.src = photo;
        prev.classList.remove('hide');
      } catch { toast('사진을 읽지 못했어요'); }
    });
    const idleMic = isPackage() ? '말로 적기 (가이드 말을 따라 말해요)' : '말로 적기 (예: 세 시 반 중앙역)';
    const micBtn = h('button', { type: 'button', class: 'btn-line btn-wide' }, idleMic);
    micBtn.addEventListener('click', () => listen({
      lang: 'ko',
      onState: (st, msg) => {
        micBtn.classList.toggle('rec', st === 'rec');
        micBtn.textContent = st === 'rec' ? '듣는 중, 다 말했으면 누르기' : st === 'busy' ? '받아 적는 중' : idleMic;
        if (st === 'err') heard.textContent = msg;
      },
      onText: (text) => {
        heard.textContent = `들은 말: ${text}`;
        const r = parseMeet(text);
        if (r.ms) timeIn.value = hmOf(r.ms);
        if (r.place) placeIn.value = r.place;
        if (!r.ms) heard.textContent += ' (시간은 직접 골라 주세요)';
      },
    }));
    const saveBtn = h('button', { class: 'btn-ink', type: 'button' }, '저장');
    const close = sheet(
      h('h3', null, editing ? `${L} 고치기` : `${L} 시간 적기`),
      micBtn, heard,
      field('시간', timeIn, chips),
      field('장소', placeIn),
      field('메모', noteIn),
      h('label', { class: 'check' }, locCk, h('span', null, '지금 이 자리 위치를 이 휴대폰에 저장 '), locMsg),
      h('div', { class: 'btn-row' }, h('button', { type: 'button', class: 'btn-line', onclick: () => file.click() }, '장소 사진 찍어 두기'), file),
      prev,
      h('div', { class: 'foot' },
        editing ? h('button', { class: 'btn-line danger', type: 'button', onclick: () => { touch('meets', { ...draft, deleted: true }); try { localStorage.removeItem(photoKey(draft.id)); } catch { /* 무시 */ } close(); } }, '지우기') : null,
        h('button', { class: 'btn-line', type: 'button', onclick: () => close() }, '취소'),
        saveBtn));
    saveBtn.addEventListener('click', () => {
      if (!timeIn.value) { toast('시간을 넣어 주세요'); return; }
      let at;
      if (editing && m.at) {
        const tz = m.tz || TZ;
        at = zonedMs(parts(m.at, tz).date, timeIn.value, tz);
      } else {
        at = zonedMs(parts(now()).date, timeIn.value, TZ);
        if (at < now() - 60 * 60000) at += 86400000;
      }
      Object.assign(draft, { at, place: placeIn.value.trim(), note: noteIn.value.trim(), done: false });
      if (!editing) draft.tz = TZ;
      delete draft.lat; delete draft.lon; delete draft.acc;
      if (locCk.checked && pos) setLoc(draft.id, pos);
      else if (!locCk.checked) setLoc(draft.id, null);
      if (photo) savePhoto(draft.id, photo);
      close();
      touch('meets', draft);
    });
  }

  // ---------- 숙소, 메모 ----------
  function hotelSec(day, isToday) {
    const hs = (S.extra.hotels || []).filter((x) => !x.deleted && x.date === day.date);
    const kids = hs.length
      ? hs.map((x) => h('div', { class: 'row-item' },
        h('div', { class: 't' }, x.name),
        x.address ? h('div', { class: 's' }, x.address) : null,
        x.phone ? h('div', { class: 's' }, h('a', { href: `tel:${x.phone.replace(/[^+\d]/g, '')}` }, x.phone)) : null,
        h('div', { class: 'btn-row' },
          h('a', { class: 'btn-line', href: mapSearch(x.address || x.name), target: '_blank', rel: 'noopener' }, '가는 길'),
          h('button', { class: 'btn-line', onclick: () => taxiCard(x, day) }, '택시 기사에게 보여 주기'),
          h('button', { class: 'btn-line', onclick: () => hotelSheet(day, x) }, '고치기'))))
      : [h('button', { class: 'linkish', onclick: () => hotelSheet(day) }, isToday ? '+ 오늘 밤 숙소 적기' : '+ 이날 밤 숙소 적기')];
    return sec(isToday ? '오늘 밤 숙소' : '이날 밤 숙소', kids, hs.length ? null : isPackage() ? '여행사 확정서에 있어요' : '예약 확인 메일에 있어요');
  }
  function hotelSheet(day, x) {
    const editing = !!x;
    const d = editing ? { ...x } : { id: uid(), date: day.date };
    const nameIn = h('input', { class: 'in', type: 'text', value: d.name || '', placeholder: '호텔 이름' });
    const addrIn = h('textarea', { class: 'in', rows: 2, placeholder: '주소 (현지 글자 그대로 적으면 택시 기사에게 보여 주기 좋아요)' }, d.address || '');
    const telIn = h('input', { class: 'in', type: 'tel', value: d.phone || '', placeholder: '전화번호' });
    const close = sheet(
      h('h3', null, `${day.n}일차 밤 숙소`),
      field('이름', nameIn), field('주소', addrIn), field('전화', telIn),
      h('div', { class: 'foot' },
        editing ? h('button', { class: 'btn-line danger', type: 'button', onclick: () => { touch('hotels', { ...d, deleted: true }); close(); } }, '지우기') : null,
        h('button', { class: 'btn-line', type: 'button', onclick: () => close() }, '취소'),
        h('button', {
          class: 'btn-ink',
          type: 'button',
          onclick: () => {
            if (!nameIn.value.trim()) { toast('호텔 이름을 넣어 주세요'); return; }
            Object.assign(d, { name: nameIn.value.trim(), address: addrIn.value.trim(), phone: telIn.value.trim() });
            close();
            touch('hotels', d);
          },
        }, '저장')));
  }
  function taxiCard(x, day) {
    const lang = countryOf(day.country)?.lang || 'en';
    const text = `${BOOK.taxi[lang] || BOOK.taxi.en}\n\n${x.name}\n${x.address || ''}`.trim();
    showBig(text, '숙소 주소예요. 기사님께 이 화면을 보여 주세요.', null);
  }
  function linkify(text) {
    const out = [];
    let last = 0;
    const re = /\+?\d[\d\s-]{6,}\d/g;
    let m;
    while ((m = re.exec(text))) {
      out.push(text.slice(last, m.index));
      out.push(h('a', { href: `tel:${m[0].replace(/[^+\d]/g, '')}` }, m[0]));
      last = m.index + m[0].length;
    }
    out.push(text.slice(last));
    return out;
  }
  function memoSec() {
    const ms = (S.extra.memos || []).filter((x) => !x.deleted).sort((a, b) => (a.updatedAt || 0) - (b.updatedAt || 0));
    return sec('메모', [
      ...ms.map((x) => h('div', { class: 'row-item' }, h('div', null, linkify(x.text)), h('button', { class: 'linkish faint', onclick: () => memoSheet(x) }, '고치기'))),
      h('div', { style: 'padding-top:10px' }, h('button', { class: 'linkish', onclick: () => memoSheet() }, '+ 메모 적기')),
    ], isPackage() ? '가이드 연락처, 버스 번호 같은 것' : '예약 번호, 연락처 같은 것');
  }
  function memoSheet(x) {
    const editing = !!x;
    const d = editing ? { ...x } : { id: uid() };
    const textIn = h('textarea', { class: 'in', rows: 3, placeholder: isPackage() ? '예: 가이드 김OO 010-0000-0000, 버스 번호 23' : '예: 기차 예약 번호 ABC123' }, d.text || '');
    const close = sheet(
      h('h3', null, editing ? '메모 고치기' : '메모 적기'),
      textIn,
      h('div', { class: 'foot' },
        editing ? h('button', { class: 'btn-line danger', type: 'button', onclick: () => { touch('memos', { ...d, deleted: true }); close(); } }, '지우기') : null,
        h('button', { class: 'btn-line', type: 'button', onclick: () => close() }, '취소'),
        h('button', {
          class: 'btn-ink',
          type: 'button',
          onclick: () => {
            const t = textIn.value.trim();
            if (!t) { close(); return; }
            d.text = t;
            close();
            touch('memos', d);
          },
        }, '저장')));
    setTimeout(() => textIn.focus(), 60);
  }

  // ---------- 일정표 ----------
  function planView() {
    if (S.dayView) {
      const d = S.trip.days.find((x) => x.n === S.dayView);
      if (d) {
        return [
          h('div', { class: 'faint', style: 'margin-top:14px;font-size:13px' }, `${d.n}일차, ${md(d.date)} ${d.wd}요일, ${countryOf(d.country)?.name || ''}`),
          ...dayView(d, false),
        ];
      }
    }
    const today = parts(now()).date;
    const rows = S.trip.days.map((d) => {
      const w = S.wx?.days?.[d.date];
      const cls = d.date === today ? 'now' : d.date < today ? 'past' : '';
      return h('tr', { class: cls, onclick: () => { S.dayView = d.n; render(true); window.scrollTo(0, 0); } },
        h('td', { class: 'n' }, String(d.n)),
        h('td', { class: 'd' }, `${mdShort(d.date)} ${d.wd}`),
        h('td', { class: 'r' }, d.route.join(' → '), d.stops.length ? h('small', null, d.stops.map((s) => s.name).join(', ')) : null),
        h('td', { class: 'w' }, w ? `${Math.round(w.max)}° ${Math.round(w.min)}°` : ''));
    });
    return [
      h('div', { class: 'route', style: 'font-size:19px' }, S.trip.title),
      h('div', { class: 'wxline' }, `${isPackage() ? '패키지 여행' : '자유 여행'}, ${md(S.trip.from)}부터 ${md(S.trip.to)}까지`),
      h('table', { class: 'plan' },
        h('thead', null, h('tr', null, h('th', { style: 'text-align:center' }, '일차'), h('th', null, '날짜'), h('th', null, '지역과 일정'), h('th', { style: 'text-align:right' }, '날씨'))),
        h('tbody', null, rows)),
      h('p', { class: 'note' }, '※ 줄을 누르면 그날 내용이 나와요. 고치기는 도움 탭에서.'),
    ];
  }

  // ---------- 통역 ----------
  function tripLangs() {
    const order = [];
    for (const d of S.trip.days) {
      const l = countryOf(d.country)?.lang;
      if (l && langInfo(l) && !order.includes(l)) order.push(l);
    }
    if (!order.includes('en')) order.push('en');
    return order;
  }
  const autoLang = () => countryOf(hereDay()?.country)?.lang || tripLangs()[0];
  function talkLang() {
    const today = parts(now()).date;
    const ls = tripLangs();
    if (S.talkLang && S.talkLang.date === today && ls.includes(S.talkLang.lang)) return S.talkLang.lang;
    const a = autoLang();
    return ls.includes(a) ? a : ls[0];
  }
  const phrasesOf = (lang) => BOOK.phrases[lang] || S.phr[lang]?.items || null;
  const phrLoading = {};
  async function loadPhrases(lang, done) {
    if (phrasesOf(lang) || phrLoading[lang] || !navigator.onLine) return;
    phrLoading[lang] = true;
    try {
      const r = await api(`/api/phrases?lang=${encodeURIComponent(lang)}`);
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.items) {
        S.phr[lang] = d;
        save('gd.phr', S.phr);
        done?.();
      } else if (d.error === 'quota') toast(quotaMsg(d.why), 4000);
    } catch { /* 다음에 */ } finally {
      phrLoading[lang] = false;
    }
  }
  function meterOf(btn, level) {
    const i = btn.querySelector('.meter i');
    if (i) i.style.width = `${Math.round(level * 100)}%`;
  }

  function talkView() {
    let lang = talkLang();
    const name = () => langInfo(lang)?.name || lang;
    const langBar = h('div', { class: 'langs', role: 'group', 'aria-label': '언어' });
    const card = h('div', { class: 'card hide', 'aria-live': 'polite' });
    const status = h('p', { class: 'note', 'aria-live': 'polite' });
    const meBtn = h('button', { class: 'btn-ink btn-wide' }, h('span', null, '한국어로 말하기'), h('span', { class: 'meter' }, h('i')));
    const youBtn = h('button', { class: 'btn-line btn-wide' }, h('span', null, ''), h('span', { class: 'meter' }, h('i')));
    const typeIn = h('input', { class: 'in', type: 'text', placeholder: '한국어로 적기', enterkeyhint: 'send' });
    const goBtn = h('button', { class: 'btn-ink' }, '옮기기');
    const phrList = h('ul', { class: 'phr' });
    const phrSide = h('span', { class: 'side' });
    const hist = h('div');
    const drawLangs = () => {
      langBar.replaceChildren(
        ...tripLangs().map((k) => h('button', {
          'aria-pressed': String(k === lang),
          onclick: () => {
            lang = k;
            S.talkLang = { lang: k, date: parts(now()).date };
            save('gd.talkLang', S.talkLang);
            drawLangs();
            drawPhr();
          },
        }, langInfo(k)?.name || k)),
        h('span', { class: 'auto' }, lang === autoLang() ? '오늘 일정에 맞춤' : ''));
      youBtn.firstChild.textContent = `상대 말 듣기 (${name()}${lang === 'en' ? '' : ', 영어도 돼요'})`;
    };
    const drawPhr = () => {
      const items = phrasesOf(lang);
      phrSide.textContent = items ? '인터넷 없이도 돼요' : '';
      if (!items) {
        phrList.replaceChildren(h('li', { class: 'faint', style: 'padding:10px 0' }, navigator.onLine ? `${name()} 표현 받는 중` : '인터넷이 되면 받아 둘게요'));
        const want = lang;
        loadPhrases(lang, () => { if (want === lang) drawPhr(); });
        return;
      }
      phrList.replaceChildren(...items.map((p) => h('li', null, h('button', {
        onclick: () => {
          showResult({ dir: 'out', lang, ko: p.ko, out: p.out, say: p.say, back: p.ko });
          card.scrollIntoView({ behavior: 'smooth', block: 'center' });
        },
      }, h('span', { class: 'k' }, p.ko), h('span', { class: 'o', lang }, p.out)))));
    };
    function showResult(it) {
      card.className = 'card';
      if (it.dir === 'out') {
        card.replaceChildren(
          h('div', { class: 'src-lang' }, `${ro(langInfo(it.lang)?.name || it.lang)} 옮긴 말`),
          h('div', { class: 'main', lang: it.lang }, it.out),
          it.say ? h('div', { class: 'say' }, it.say) : null,
          h('div', { class: 'back' }, `뜻: ${it.back || it.ko}`),
          h('div', { class: 'btn-row' },
            h('button', { class: 'btn-line', onclick: () => speak(it.out, it.lang) }, '소리로 들려주기'),
            h('button', { class: 'btn-ink', onclick: () => showBig(it.out, it.ko, it.lang) }, '크게 보여 주기')));
      } else {
        card.replaceChildren(
          h('div', { class: 'src-lang' }, `${it.srcLang || '현지어'}를 한국어로`),
          h('div', { class: 'main' }, it.ko),
          h('div', { class: 'back' }, it.src),
          h('div', { class: 'btn-row' }, h('button', { class: 'btn-line', onclick: () => typeIn.focus() }, '대답 적기')));
      }
    }
    function drawHist() {
      const items = S.trs.slice(0, 8);
      hist.replaceChildren(items.length ? sec('최근 통역', h('ul', { class: 'phr' }, items.map((it) => h('li', null, h('button', { onclick: () => { showResult(it); card.scrollIntoView({ behavior: 'smooth', block: 'center' }); } },
        h('span', { class: 'k' }, it.ko),
        h('span', { class: 'o' }, it.dir === 'out' ? it.out : it.src)))))) : '');
    }
    async function doTr(text, to) {
      card.className = 'card busy';
      card.replaceChildren(h('div', { class: 'main' }, '옮기는 중'), h('div', { class: 'back' }, text));
      try {
        const r = await api('/api/tr', { method: 'POST', body: JSON.stringify({ text, to, gender: S.set.gender }) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error === 'quota' ? `quota:${d.why}` : d.error || 'tr');
        const it = to === 'ko'
          ? { dir: 'in', ko: d.ko, src: d.src || text, srcLang: d.lang, at: Date.now() }
          : { dir: 'out', lang: to, ko: text, out: d.out, say: d.say, back: d.back, at: Date.now() };
        if (!(it.ko && (it.dir === 'in' || it.out))) throw new Error('empty');
        S.trs.unshift(it);
        S.trs = S.trs.slice(0, 30);
        save('gd.trs', S.trs);
        showResult(it);
        drawHist();
      } catch (e) {
        if (e.message === 'pass') return;
        card.className = 'card err';
        card.replaceChildren(h('div', { class: 'main' },
          e.message.startsWith('quota') ? quotaMsg(e.message.split(':')[1])
            : navigator.onLine ? '옮기지 못했어요. 다시 해 주세요.' : '인터넷이 안 돼요. 아래 자주 쓰는 말은 인터넷 없이도 보여요.'));
      }
    }
    const btnState = (btn, idleText) => (st, msg) => {
      btn.classList.toggle('rec', st === 'rec');
      btn.firstChild.textContent = st === 'rec' ? '듣는 중, 다 말했으면 누르기' : st === 'busy' ? '받아 적는 중' : idleText();
      if (st !== 'rec') meterOf(btn, 0);
      status.textContent = st === 'err' ? msg : '';
    };
    meBtn.addEventListener('click', () => listen({
      lang: 'ko', onLevel: (lv) => meterOf(meBtn, lv), onState: btnState(meBtn, () => '한국어로 말하기'), onText: (text) => doTr(text, lang),
    }));
    youBtn.addEventListener('click', () => listen({
      lang: null, onLevel: (lv) => meterOf(youBtn, lv), onState: btnState(youBtn, () => `상대 말 듣기 (${name()}${lang === 'en' ? '' : ', 영어도 돼요'})`), onText: (text) => doTr(text, 'ko'),
    }));
    const sendTyped = () => {
      const t = typeIn.value.trim();
      if (!t) return;
      typeIn.value = '';
      typeIn.blur();
      doTr(t, lang);
    };
    goBtn.addEventListener('click', sendTyped);
    typeIn.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); sendTyped(); } });
    drawLangs();
    drawPhr();
    drawHist();
    return [
      langBar,
      h('div', { class: 'talk-btns' }, meBtn, youBtn),
      status,
      h('div', { class: 'typein' }, typeIn, goBtn),
      card,
      h('section', { class: 'sec' }, h('h2', null, h('span', null, '자주 쓰는 말'), phrSide), phrList),
      hist,
    ];
  }

  // ---------- 물어보기 ----------
  function cleanAnswer(s) {
    return String(s || '')
      .replace(/\*\*(.+?)\*\*/g, '$1')
      .replace(/^#+\s*/gm, '')
      .replace(/[—–]/g, ',')
      .replace(/\s*(더\s*(궁금한|알고\s*싶은)[^.!?\n]*[.!?]?|도움이\s*(되었|됐)으면[^.!?\n]*[.!?]?|언제든(지)?\s*(물어|말씀)[^.!?\n]*[.!?]?)\s*$/g, '')
      .trim();
  }
  function richAnswer(text) {
    const maps = [];
    const t = cleanAnswer(text).replace(/\[지도\s*:\s*([^\]\n]{1,60})\]/g, (_, q) => { maps.push(q.trim()); return ''; });
    const out = [];
    let ul = null;
    for (const line of t.split('\n')) {
      const m = line.match(/^\s*[-•*]\s+(.*)$/);
      if (m) {
        if (!ul) { ul = h('ul'); out.push(ul); }
        ul.append(h('li', null, m[1]));
      } else {
        ul = null;
        out.push(line.trim() ? h('div', null, line) : h('div', { style: 'height:.45em' }));
      }
    }
    for (const q of [...new Set(maps)]) {
      out.push(h('div', { class: 'mapbtn' }, h('a', { class: 'btn-line', href: mapSearch(q), target: '_blank', rel: 'noopener' }, `지도에서 "${q}" 찾기`)));
    }
    return out;
  }
  let pendingAsk = null;
  function askNow(q) {
    pendingAsk = q;
    S.tab = 'ask';
    save('gd.tab', 'ask');
    render(true);
    window.scrollTo(0, 0);
  }
  function suggestions() {
    const p = parts(now());
    const day = dayOf(p.date);
    const here = hereDay();
    if (!day) {
      const lang = langInfo(countryOf(here?.country)?.lang)?.name;
      return ['짐 쌀 때 꼭 챙길 것만 알려 줘요', `${here?.wx?.name || here?.route?.[0] || '첫 도시'} 날씨는 어때요?`, lang ? `${ro(lang)} 고맙다는 말은 어떻게 해요?` : '현지에서 조심할 것 알려 줘요', '전체 일정을 짧게 정리해 줘요'];
    }
    const first = day.stops[0]?.name;
    return [
      first ? `${first}에서 꼭 봐야 할 게 뭐예요?` : '오늘 일정 알려 줘요',
      '근처에 화장실 어디 있어요?',
      `${day.wx?.name || day.route[day.route.length - 1]}에서 저녁으로 뭐 먹으면 좋아요?`,
      '내일 일정이랑 날씨 알려 줘요',
    ];
  }
  function askView() {
    const log = h('div', { class: 'log' });
    let busy = false;
    let img = null;
    let thumb = null;
    function qaNode(c) {
      const a = h('div', { class: c.err ? 'a err' : 'a' });
      if (c.err) a.textContent = c.a;
      else a.append(...richAnswer(c.a));
      return h('div', { class: 'qa' },
        h('div', { class: 'q' }, c.q || '(사진)', h('span', { class: 'at' }, c.at ? hmOf(c.at) : ''), c.img ? h('img', { src: c.img, alt: '보낸 사진' }) : null),
        a);
    }
    const input = h('textarea', { class: 'in', rows: 1, placeholder: '물어볼 말', enterkeyhint: 'send', 'aria-label': '물어볼 말' });
    const sug = h('div', { class: 'suggest' },
      h('p', { class: 'note' }, '메뉴판, 그림, 안내문은 사진으로 물어보세요.'),
      suggestions().map((s) => h('button', { onclick: () => { input.value = s; send(); } }, s)));
    function drawLog() {
      log.replaceChildren(...S.chat.map(qaNode));
      sug.classList.toggle('hide', S.chat.length > 0);
    }
    const grow = () => { input.style.height = 'auto'; input.style.height = `${Math.min(120, input.scrollHeight + 2)}px`; };
    input.addEventListener('input', grow);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
    const att = h('div', { class: 'att hide' });
    const drawAtt = () => {
      att.classList.toggle('hide', !thumb);
      att.replaceChildren(...(thumb ? [h('img', { src: thumb, alt: '' }), '사진을 같이 보내요', h('button', { class: 'linkish', onclick: () => { img = null; thumb = null; drawAtt(); } }, '빼기')] : []));
    };
    const file = h('input', { type: 'file', accept: 'image/*', class: 'hide' });
    file.addEventListener('change', async () => {
      const f = file.files[0];
      file.value = '';
      if (!f) return;
      try {
        img = await shrink(f, 1280, 0.82);
        thumb = await shrink(img, 240, 0.7);
        drawAtt();
        input.focus();
      } catch { toast('사진을 읽지 못했어요'); }
    });
    const photoBtn = h('button', { class: 'btn-line sq', onclick: () => file.click() }, '사진');
    const micBtn = h('button', { class: 'btn-line sq' }, '말로');
    const sendBtn = h('button', { class: 'btn-ink sq', onclick: () => send() }, '보내기');
    micBtn.addEventListener('click', () => listen({
      lang: 'ko',
      onState: (st, msg) => {
        micBtn.classList.toggle('rec', st === 'rec');
        micBtn.textContent = st === 'rec' ? '멈춤' : st === 'busy' ? '적는 중' : '말로';
        if (st === 'err') toast(msg);
      },
      onText: (t) => { input.value = t; grow(); send(); },
    }));
    const needLoc = (q) => /근처|가까운|여기|주변|화장실|약국|어디서|어디\s*있|어디예요|어디야|가는\s*길|몇\s*분/.test(q);
    async function send() {
      const q = input.value.trim();
      if ((!q && !img) || busy) return;
      if (!navigator.onLine) { toast('인터넷이 안 돼요. 일정과 자주 쓰는 말은 인터넷 없이도 보여요.'); return; }
      busy = true;
      sendBtn.disabled = true;
      const image = img;
      const entry = { id: uid(), q, at: now(), img: thumb, a: '' };
      img = null;
      thumb = null;
      drawAtt();
      input.value = '';
      grow();
      const prior = S.chat.slice(-8);
      S.chat.push(entry);
      sug.classList.add('hide');
      const aEl = h('div', { class: 'a wait' }, image ? '사진 읽는 중' : '답 적는 중');
      const node = h('div', { class: 'qa' },
        h('div', { class: 'q' }, q || '(사진)', h('span', { class: 'at' }, hmOf(entry.at)), entry.img ? h('img', { src: entry.img, alt: '보낸 사진' }) : null),
        aEl);
      log.append(node);
      node.scrollIntoView({ behavior: 'smooth', block: 'start' });
      const history = prior.flatMap((c) => (c.a && !c.err ? [{ role: 'user', content: c.q || '(사진을 보냈다)' }, { role: 'assistant', content: c.a }] : []));
      let loc = null;
      if (needLoc(q)) loc = await getPos(6000);
      else if (S.loc && Date.now() - S.loc.got < 20 * 60000) loc = S.loc;
      const cur = hereCur();
      const rt = S.rates[cur];
      try {
        const r = await api('/api/ask', {
          method: 'POST',
          body: JSON.stringify({
            q, image, history, now: now(), tz: TZ, loc: loc && { lat: Math.round(loc.lat * 100) / 100, lon: Math.round(loc.lon * 100) / 100 }, wx: wxSummary(),
            rate: rt?.krw ? { krw: rt.krw, name: rt.name || cur, date: rt.date } : null,
          }),
        });
        if (!r.ok) {
          const d = await r.json().catch(() => ({}));
          throw new Error(d.error === 'quota' ? `quota:${d.why}` : d.error || 'ask');
        }
        const reader = r.body.getReader();
        const dec = new TextDecoder();
        let buf = '';
        let acc = '';
        let fail = '';
        aEl.className = 'a';
        aEl.style.whiteSpace = 'pre-wrap';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const chunk = buf.slice(0, i);
            buf = buf.slice(i + 2);
            const line = chunk.split('\n').find((l) => l.startsWith('data:'));
            if (!line) continue;
            let o;
            try { o = JSON.parse(line.slice(5)); } catch { continue; }
            if (o.t) {
              acc += o.t;
              aEl.textContent = cleanAnswer(acc).replace(/\[지도[^\]]*\]?/g, '');
            }
            if (o.error) fail = o.error;
          }
        }
        if (!acc.trim()) throw new Error(fail === 'quota' ? 'quota:day' : fail || 'empty');
        entry.a = acc;
        aEl.style.whiteSpace = '';
        aEl.replaceChildren(...richAnswer(acc));
      } catch (e) {
        if (e.message === 'pass') return;
        entry.err = true;
        entry.a = e.message.startsWith('quota') ? quotaMsg(e.message.split(':')[1])
          : e.message === 'busy' ? '너무 빨리 여러 번 물어봤어요. 잠깐 뒤에 다시 해 주세요.'
            : navigator.onLine ? '대답을 받지 못했어요. 다시 물어봐 주세요.' : '인터넷이 끊겼어요.';
        aEl.className = 'a err';
        aEl.textContent = entry.a;
      } finally {
        busy = false;
        sendBtn.disabled = false;
        S.chat = S.chat.slice(-40);
        if (!save('gd.chat', S.chat)) {
          S.chat.forEach((c) => { c.img = null; });
          save('gd.chat', S.chat);
        }
      }
    }
    drawLog();
    const clearBtn = h('button', {
      class: 'linkish faint',
      style: 'margin-top:16px;font-size:14px',
      onclick: () => {
        if (!confirm('물어본 기록을 지울까요?')) return;
        S.chat = [];
        save('gd.chat', S.chat);
        drawLog();
      },
    }, '기록 지우기');
    const composer = h('div', { class: 'composer' }, att, h('div', { class: 'row' }, photoBtn, input, micBtn, sendBtn), file);
    if (pendingAsk) {
      const q = pendingAsk;
      pendingAsk = null;
      setTimeout(() => { input.value = q; send(); }, 0);
    } else if (S.chat.length) {
      setTimeout(() => log.lastElementChild?.scrollIntoView({ block: 'start' }), 0);
    }
    return [sug, log, S.chat.length ? clearBtn : null, composer];
  }

  // ---------- 환율 ----------
  const fmtWon = (n) => Math.round(n).toLocaleString('ko-KR');
  const fmtLoc = (n) => {
    const v = n >= 100 ? Math.round(n) : Math.round(n * 100) / 100;
    return v.toLocaleString('ko-KR', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
  };
  function parseAmount(s, local) {
    let v = String(s || '').replace(/\s|€|\$|¥|£|원|[a-z]{3}/gi, '');
    if (!local) return parseFloat(v.replace(/[^\d.]/g, ''));
    if (/,\d{1,2}$/.test(v)) v = v.replace(/\./g, '').replace(',', '.');
    else v = v.replace(/,/g, '');
    return parseFloat(v);
  }
  // 원화로 1천 원부터 50만 원쯤에 해당하는 보기 좋은 현지 금액들
  function niceAmounts(krw) {
    const out = new Set();
    for (const t of [1000, 2000, 3000, 5000, 10000, 20000, 30000, 50000, 100000, 200000, 300000, 500000]) {
      const v = t / krw;
      const p = 10 ** Math.floor(Math.log10(v));
      const m = v / p;
      out.add(Number(((m < 1.5 ? 1 : m < 2.5 ? 2 : m < 4 ? 3 : m < 7.5 ? 5 : 10) * p).toPrecision(2)));
    }
    return [...out].sort((a, b) => a - b).slice(0, 12);
  }
  function rateView() {
    const curs = tripCurrencies();
    if (!curs.length) return [h('p', { class: 'muted', style: 'margin-top:20px' }, '이 여행은 원화만 쓰는 일정이에요.')];
    let cur = load('gd.rateCur', '') && curs.includes(load('gd.rateCur', '')) ? load('gd.rateCur', '') : hereCur();
    let dir = load('gd.rateDir', 'loc') === 'krw' ? 'krw' : 'loc';
    const rate = () => S.rates[cur]?.krw;
    const curName = () => S.rates[cur]?.name || cur;
    const pick = h('div', { class: 'langs', role: 'group', 'aria-label': '화폐' });
    const input = h('input', { class: 'in rate-in', type: 'text', autocomplete: 'off', enterkeyhint: 'done', 'aria-label': '바꿀 금액' });
    const inUnit = h('span', { class: 'rate-unit' });
    const outNum = h('div', { class: 'rate-out mono', 'aria-live': 'polite' });
    const outUnit = h('span', { class: 'rate-unit' });
    const info = h('p', { class: 'note' });
    const quick = h('div', { class: 'rate-table' });
    const quickSec = h('div');
    const swapBtn = h('button', { class: 'btn-line', type: 'button' });
    const refreshBtn = h('button', { class: 'linkish', type: 'button', style: 'font-size:14px' }, '환율 새로 받기');
    function calc() {
      const r = rate();
      const v = parseAmount(input.value, dir === 'loc');
      if (!r) { outNum.textContent = '환율 없음'; return; }
      outNum.textContent = Number.isFinite(v) ? (dir === 'loc' ? fmtWon(v * r) : fmtLoc(v / r)) : '0';
    }
    function drawUnits() {
      inUnit.textContent = dir === 'loc' ? curName() : '원';
      outUnit.textContent = dir === 'loc' ? '원' : curName();
      input.setAttribute('inputmode', dir === 'loc' ? 'decimal' : 'numeric');
      swapBtn.textContent = dir === 'loc' ? `원을 ${ro(curName())} 바꾸기` : `${curName()}를 원으로 바꾸기`.replace(/([^\s]+)를 원/, (all, w) => `${w}${batchim(w) ? '을' : '를'} 원`);
    }
    function drawInfo() {
      const r0 = S.rates[cur];
      if (!r0?.krw) { info.textContent = '환율을 아직 못 받았어요. 인터넷이 될 때 이 탭을 열면 받아 와요.'; return; }
      const got = r0.got ? ` (${mdShort(parts(r0.got).date)} ${hmOf(r0.got)}에 받음)` : '';
      const day = /^\d{4}-\d{2}-\d{2}$/.test(r0.date || '') ? md(r0.date) : r0.date || '';
      info.replaceChildren(`1${curName()}에 ${r0.krw >= 100 ? fmtWon(r0.krw) : fmtLoc(r0.krw)}원, ${day} `,
        r0.src === 'ExchangeRate-API' ? h('a', { href: 'https://www.exchangerate-api.com', target: '_blank', rel: 'noopener' }, 'Rates By Exchange Rate API') : r0.src,
        ` 기준${got}. 카드로 내면 수수료 때문에 조금 더 나와요.`);
    }
    function drawQuick() {
      const r = rate();
      if (!r) { quickSec.replaceChildren(); return; }
      const amounts = niceAmounts(r);
      const go = (a) => {
        dir = 'loc';
        save('gd.rateDir', dir);
        input.value = String(a);
        drawUnits();
        calc();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      };
      const half = Math.ceil(amounts.length / 2);
      const col = (list) => h('table', { class: 'rates' }, h('tbody', null, list.map((a) => h('tr', { onclick: () => go(a) },
        h('td', { class: 'e' }, h('span', { class: 'mono' }, fmtLoc(a)), ` ${curName()}`),
        h('td', { class: 'w' }, h('span', { class: 'mono' }, fmtWon(a * r)), ' 원')))));
      quick.replaceChildren(col(amounts.slice(0, half)), col(amounts.slice(half)));
      quickSec.replaceChildren(sec(`${curName()}를 원으로`.replace(/([^\s]+)를 원/, (all, w) => `${w}${batchim(w) ? '을' : '를'} 원`), quick, '누르면 위에서 계산해요'));
    }
    function drawPick() {
      pick.replaceChildren(...(curs.length > 1 ? curs.map((c) => h('button', {
        'aria-pressed': String(c === cur),
        onclick: () => { cur = c; save('gd.rateCur', c); drawPick(); input.value = ''; redraw(); loadRate(cur).then(redraw); },
      }, S.rates[c]?.name || c)) : []));
      pick.classList.toggle('hide', curs.length < 2);
    }
    const redraw = () => { drawUnits(); calc(); drawInfo(); drawQuick(); };
    swapBtn.addEventListener('click', () => {
      const r = rate();
      const v = parseAmount(input.value, dir === 'loc');
      dir = dir === 'loc' ? 'krw' : 'loc';
      save('gd.rateDir', dir);
      if (r && Number.isFinite(v)) input.value = dir === 'krw' ? String(Math.round(v * r)) : String(Math.round((v / r) * 100) / 100);
      drawUnits();
      calc();
    });
    refreshBtn.addEventListener('click', async () => {
      refreshBtn.disabled = true;
      const ok = await loadRate(cur, true);
      refreshBtn.disabled = false;
      toast(ok ? '환율을 새로 받았어요' : '인터넷 연결을 확인해 주세요');
      redraw();
    });
    input.addEventListener('input', calc);
    input.addEventListener('focus', () => input.select());
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
    drawPick();
    redraw();
    loadRate(cur).then((ok) => {
      if (!ok) return;
      if (!input.value) input.value = String(dir === 'loc' ? niceAmounts(rate())[4] || 10 : 10000);
      drawPick();
      redraw();
    });
    if (rate() && !input.value) { input.value = String(dir === 'loc' ? niceAmounts(rate())[4] || 10 : 10000); calc(); }
    return [
      pick,
      h('div', { class: 'rate-box' },
        h('span', { class: 'rate-lbl' }, '바꿀 금액'),
        h('div', { class: 'rate-row' }, input, inUnit),
        h('div', { class: 'rate-row rate-res' }, outNum, outUnit)),
      h('div', { class: 'btn-row' }, swapBtn),
      info,
      refreshBtn,
      quickSec,
    ];
  }

  // ---------- 도움 ----------
  function contactBox() {
    const text = h('textarea', { class: 'in', rows: 3, placeholder: '불편한 점, 틀린 설명, 개인정보 관련 요청을 적어 주세요' });
    const reply = h('input', { class: 'in', type: 'text', placeholder: '답을 받을 연락처 (적지 않아도 돼요)' });
    const msg = h('div', { class: 'note', role: 'status' });
    const send = h('button', { class: 'btn-ink', type: 'button' }, '보내기');
    send.addEventListener('click', async () => {
      if (text.value.trim().length < 2) { msg.textContent = '내용을 적어 주세요.'; return; }
      send.disabled = true;
      try {
        const r = await fetch('/api/contact', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: text.value.trim(), reply: reply.value.trim(), trip: S.id }) });
        if (!r.ok) throw new Error('x');
        text.value = '';
        reply.value = '';
        msg.textContent = '보냈어요. 고마워요.';
      } catch {
        msg.textContent = '보내지 못했어요. 인터넷을 확인하고 다시 눌러 주세요.';
      } finally {
        send.disabled = false;
      }
    });
    return [text, h('div', { style: 'margin-top:8px' }, reply), h('div', { class: 'btn-row' }, send), msg];
  }
  function shareLink() { return `${location.origin}/#t=${S.id}.${S.key}`; }
  function helpView() {
    const t = now();
    const p = parts(t);
    const k = parts(t, 'Asia/Seoul');
    const codes = [...new Set(S.trip.days.map((d) => d.country).filter((c) => c && c !== 'KR'))];
    const calls = [];
    for (const c of codes) {
      const info = countryOf(c);
      for (const [num, what] of info?.sos || []) {
        calls.push(h('a', { class: 'call', href: `tel:${num}` }, h('span', { class: 'l' }, `${info.name} ${what}`), h('span', { class: 'n' }, num)));
      }
    }
    const cc = BOOK.callcenter;
    calls.push(h('a', { class: 'call', href: `tel:${cc.tel}` }, h('span', { class: 'l' }, cc.label), h('span', { class: 's' }, cc.sub), h('span', { class: 'n' }, cc.show)));
    const seg = h('div', { class: 'seg', role: 'group', 'aria-label': '말하는 사람 성별' },
      [['m', '남자'], ['f', '여자'], ['', '정하지 않음']].map(([v, t2]) => h('button', {
        'aria-pressed': String((S.set.gender || '') === v),
        onclick: () => { S.set.gender = v; save('gd.set', S.set); render(true); },
      }, t2)));
    const shareBtn = h('button', {
      class: 'btn-ink',
      onclick: async () => {
        const url = shareLink();
        try {
          if (navigator.share) await navigator.share({ title: `길동무: ${S.trip.title}`, text: '같이 가는 여행 일정이에요. 링크를 열면 같은 일정과 알림을 함께 봐요.', url });
          else { await navigator.clipboard.writeText(url); toast('초대 링크를 복사했어요'); }
        } catch { /* 닫음 */ }
      },
    }, '같이 가는 사람 초대하기');
    return [
      sec('급할 때 전화', [...calls, h('p', { class: 'note' }, BOOK.sosNote)]),
      sec('여권이나 카드를 잃어버리면', h('ol', { class: 'steps' }, BOOK.lost.map((x) => h('li', null, x)))),
      sec('택스리펀', h('p', { class: 'note', style: 'font-size:15px;color:inherit' }, BOOK.taxfree)),
      sec('시계', h('dl', { class: 'kv' },
        h('dt', null, tzLabel(TZ)), h('dd', { class: 'mono' }, `${p.mo}/${p.d} ${p.hm}`),
        h('dt', null, '한국'), h('dd', { class: 'mono' }, `${k.mo}/${k.d} ${k.hm}`))),
      sec(`${label()} 알림`, pushSettings()),
      sec('같이 가는 사람', [
        h('p', { class: 'note', style: 'margin:4px 0 8px' }, '링크를 받은 사람은 같은 일정과 알림을 같이 봐요. 같이 가는 사람에게만 보내세요.'),
        shareBtn]),
      sec('떠나기 전', h('ul', { class: 'lines' }, BOOK.before.map((x) => h('li', null, x)))),
      sec('문의 남기기', contactBox()),
      sec('자료 출처', h('ul', { class: 'lines' },
        h('li', null, '날씨: ', h('a', { href: 'https://open-meteo.com', target: '_blank', rel: 'noopener' }, 'Open-Meteo.com'), ' (CC BY 4.0)'),
        h('li', null, '환율: 유럽중앙은행 기준(Frankfurter), ', h('a', { href: 'https://www.exchangerate-api.com', target: '_blank', rel: 'noopener' }, 'ExchangeRate-API')),
        h('li', null, '공휴일: ', h('a', { href: 'https://date.nager.at', target: '_blank', rel: 'noopener' }, 'Nager.Date')),
        h('li', null, '지도 찾기: Google 지도로 이어져요'))),
      sec('규정', h('div', { class: 'btn-row', style: 'margin-top:6px' },
        h('a', { class: 'btn-line', href: '/privacy.html', target: '_blank' }, '개인정보 처리방침'),
        h('a', { class: 'btn-line', href: '/terms.html', target: '_blank' }, '이용약관'))),
      sec('설정', [
        h('p', { class: 'note', style: 'margin:4px 0 8px' }, '통역할 때 내 성별'),
        seg,
        h('div', { class: 'btn-row' },
          h('button', { class: 'btn-line', onclick: () => reviewView(S.trip.draft || { title: S.trip.title, kind: S.trip.kind, days: [] }, true) }, '일정 고치기'),
          h('button', {
            class: 'btn-line',
            onclick: async (e) => {
              const b = e.currentTarget;
              b.disabled = true;
              for (const d of S.trip.days) await loadNotes(d.n, true);
              for (const l of tripLangs()) await loadPhrases(l);
              b.disabled = false;
              toast('모든 날 설명과 자주 쓰는 말을 받아 뒀어요. 인터넷이 끊겨도 보여요.');
            },
          }, '모든 날 설명 미리 받기')),
        h('div', { class: 'btn-row' },
          h('button', {
            class: 'btn-line',
            onclick: () => {
              if (!confirm('새 여행을 만들까요? 지금 여행은 초대 링크로 다시 들어올 수 있게 남아 있어요.')) return;
              forgetTrip();
              startView();
            },
          }, '새 여행 만들기'),
          h('button', {
            class: 'btn-line danger',
            onclick: async () => {
              if (!confirm('이 여행을 완전히 지울까요? 같이 가는 사람에게서도 사라지고 되돌릴 수 없어요.')) return;
              try {
                await api('/api/trip', { method: 'DELETE' });
                forgetTrip();
                startView('여행을 지웠어요.');
              } catch (err) {
                if (err.message !== 'pass') toast('지우지 못했어요. 인터넷을 확인해 주세요.');
              }
            },
          }, '이 여행 지우기')),
        h('p', { class: 'note' }, `버전 ${BUILD}${S.dirty ? '. 아직 서버에 올라가지 않은 기록이 있어요 (인터넷이 되면 올라가요).' : ''}`),
      ]),
    ];
  }

  // ---------- 알림 (웹 푸시: 아이폰은 홈 화면에 추가한 앱에서만) ----------
  const IS_IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && !LOCAL;
  function pushState() {
    if (!pushSupported()) return IS_IOS && !isStandalone() ? 'install' : 'no';
    if (Notification.permission === 'denied') return 'denied';
    return load('gd.push', null) ? 'on' : 'off';
  }
  const swReady = () => Promise.race([navigator.serviceWorker.ready, new Promise((_, rej) => setTimeout(() => rej(new Error('sw')), 8000))]);
  function fromB64u(str) {
    let s = String(str).replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  }
  const iosVer = () => { const m = navigator.userAgent.match(/OS (\d+)[_.](\d+)/); return m ? `${m[1]}.${m[2]}` : ''; };
  function report() { /* 공개판은 기기 상태를 서버에 보내지 않는다 */ }
  async function sendSub(sub) {
    const j = sub.toJSON();
    const r = await api('/api/push/sub', { method: 'POST', body: JSON.stringify({ sub: { endpoint: j.endpoint, keys: j.keys }, client: { build: BUILD, ios: iosVer(), standalone: isStandalone() } }) });
    if (!r.ok) throw new Error(`server ${r.status}`);
    save('gd.push', { endpoint: j.endpoint, at: Date.now() });
  }
  // 아이폰은 알림 구독을 버튼을 누른 그 순간에 불러야 한다. 등록 정보와 키는 미리 받아 둔다.
  const pushPrep = { reg: null, key: load('gd.vkey', null) };
  async function prepPush() {
    if (!pushSupported() || !S.id || !S.trip) return;
    try { pushPrep.reg = await swReady(); } catch { /* 누를 때 다시 */ }
    try {
      const r = await api('/api/push/key');
      if (r.ok) { const { key } = await r.json(); if (key) { pushPrep.key = key; save('gd.vkey', key); } }
    } catch { /* 저장해 둔 키 */ }
  }
  async function pushOff() {
    const saved = load('gd.push', null);
    try { const reg = await swReady(); const sub = await reg.pushManager.getSubscription(); if (sub) await sub.unsubscribe(); } catch { /* 무시 */ }
    if (saved) await api('/api/push/unsub', { method: 'POST', body: JSON.stringify({ endpoint: saved.endpoint }) }).catch(() => {});
    save('gd.push', null);
  }
  async function pushRefresh() {
    if (!pushSupported() || !load('gd.push', null) || Notification.permission !== 'granted') return;
    try {
      const reg = await swReady();
      const sub = await reg.pushManager.getSubscription();
      if (!sub) { save('gd.push', null); if (S.tab === 'today' || S.tab === 'help') render(true); return; }
      await sendSub(sub);
    } catch { /* 다음에 */ }
  }
  function enablePush(btn) {
    const { reg, key } = pushPrep;
    const t0 = Date.now();
    const p = reg && key
      ? reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64u(key) })
      : Promise.reject(Object.assign(new Error(reg ? 'no key yet' : 'no service worker yet'), { name: 'NotReady' }));
    if (btn) btn.disabled = true;
    p.then(async (sub) => {
      report({ ev: 'enable', step: 'subscribed', ms: Date.now() - t0 });
      await sendSub(sub);
      toast(`알림을 켰어요. ${label()} 10분 전에 알려 줘요.`);
    }).catch(async (e) => {
      report({ ev: 'enable', step: 'fail', err: `${e?.name || 'Error'}: ${e?.message || e}`.slice(0, 180) });
      if (e?.message === 'pass') return;
      if (e?.name === 'InvalidStateError' && reg && key) {
        try {
          const old = await reg.pushManager.getSubscription();
          if (old) await old.unsubscribe();
          await sendSub(await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64u(key) }));
          toast(`알림을 켰어요. ${label()} 10분 전에 알려 줘요.`);
          return;
        } catch { /* 아래 안내 */ }
      }
      if ('Notification' in window && Notification.permission === 'denied') toast('알림이 막혀 있어요. 휴대폰 설정 > 알림 > 길동무에서 허용해 주세요.', 4500);
      else if (e?.name === 'NotReady') { toast('아직 준비 중이에요. 2초 뒤에 한 번 더 눌러 주세요.'); prepPush(); }
      else toast('알림을 켜지 못했어요. 앱을 완전히 닫았다가 다시 열고 한 번 더 눌러 주세요.', 4000);
    }).finally(() => {
      if (btn) btn.disabled = false;
      render(true);
    });
  }
  function pushRow() {
    const st = pushState();
    if (st === 'off') {
      return h('div', { class: 'band-more push-row' }, h('span', null, `${label()} 10분 전에 알림 받기`), h('button', { class: 'btn-line', onclick: (e) => enablePush(e.currentTarget) }, '켜기'));
    }
    if (st === 'install') return h('div', { class: 'band-more push-row faint' }, `${label()} 알림은 홈 화면에 추가한 앱에서 켜져요.`);
    if (st === 'denied') return h('div', { class: 'band-more push-row faint' }, IS_IOS ? '알림이 막혀 있어요. 아이폰 설정 > 알림 > 길동무에서 켜 주세요.' : '알림이 막혀 있어요. 브라우저 설정에서 이 사이트 알림을 허용해 주세요.');
    return null;
  }
  function pushSettings() {
    const st = pushState();
    const msg = {
      on: `켜져 있어요. 같이 가는 사람이 적은 ${label()}도 10분 전에 울려요.`,
      off: `앱을 닫아 둬도 ${label()} 10분 전에 울려요.`,
      install: '아이폰은 사파리 공유 버튼으로 홈 화면에 추가한 앱에서만 켜져요.',
      denied: IS_IOS ? '휴대폰 설정에서 길동무 알림이 막혀 있어요. 설정 > 알림 > 길동무에서 허용해 주세요.' : '브라우저 설정에서 이 사이트 알림이 막혀 있어요.',
      no: '이 기기와 브라우저에서는 알림을 쓸 수 없어요.',
    }[st];
    const btns = [];
    if (st === 'off') btns.push(h('button', { class: 'btn-ink', onclick: (e) => enablePush(e.currentTarget) }, '알림 켜기'));
    if (st === 'on') {
      btns.push(h('button', {
        class: 'btn-line',
        onclick: async (e) => {
          const b = e.currentTarget;
          b.disabled = true;
          try {
            const saved = load('gd.push', null);
            const r = await api('/api/push/test', { method: 'POST', body: JSON.stringify({ endpoint: saved?.endpoint }) });
            const d = await r.json().catch(() => ({}));
            report({ ev: 'test-ui', status: d.status ?? r.status, reason: d.reason || '' });
            toast(r.ok ? '시험 알림을 보냈어요. 몇 초 안에 와요.' : `보내지 못했어요 (${d.status ?? r.status}). 알림을 껐다가 다시 켜 보세요.`, 3500);
          } catch (err) {
            if (err.message !== 'pass') toast('인터넷 연결을 확인해 주세요.');
          } finally {
            b.disabled = false;
          }
        },
      }, '시험 알림 보내기'));
      btns.push(h('button', { class: 'btn-line', onclick: async () => { await pushOff(); toast('알림을 껐어요.'); render(true); } }, '알림 끄기'));
    }
    return [h('p', { class: 'note', style: 'margin:4px 0 0' }, msg), btns.length ? h('div', { class: 'btn-row' }, btns) : null];
  }

  // ---------- 새 버전 ----------
  const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && !qs.has('sw');
  let hadController = false;
  if ('serviceWorker' in navigator && !LOCAL) {
    hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('/sw.js').catch(() => {});
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloaded || Mic.on || $('.sheet-back') || $('.show') || S.mode !== 'app') return;
      reloaded = true;
      location.reload();
    });
  }
  async function updateApp() {
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      if (reg) await reg.update();
      else if (!LOCAL) location.reload();
    } catch { /* 무시 */ }
  }
  async function checkVersion() {
    try {
      const r = await fetch('/api/version', { cache: 'no-store' });
      const d = await r.json();
      if (d.build > BUILD) updateApp();
    } catch { /* 무시 */ }
  }

  // ---------- 시작 ----------
  async function boot() {
    const m = location.hash.match(/t=([a-z0-9]{10})\.([a-z0-9]{20,64})/);
    if (m) {
      history.replaceState(null, '', location.pathname + location.search);
      if (m[1] !== S.id) {
        forgetTrip();
        S.id = m[1];
        S.key = m[2];
        save('gd.id', S.id);
        save('gd.key', S.key);
      }
    }
    if (!S.id) { startView(); return; }
    if (!S.trip) {
      await refresh();
      if (!S.id) return; // 열쇠가 틀려서 처음 화면으로 갔다
      if (!S.trip) {
        if (S.draft) reviewView(S.draft, false, load('gd.makeReq', null) && S.draft.made ? load('gd.makeReq', null) : null);
        else inputView(m ? '아직 일정이 없어요. 같이 가는 사람이 일정을 넣으면 여기 보여요. 직접 넣어도 돼요.' : '');
        return;
      }
    }
    enterApp();
    refresh();
    loadWeather();
    prefetchNotes();
    loadRate(hereCur());
    pushRefresh();
    prepPush();
    if (S.dirty) sync();
  }

  let ticks = 0;
  setInterval(() => {
    if (S.mode !== 'app' || !S.trip) return;
    renderTop();
    for (const el of document.querySelectorAll('[data-left]')) el.textContent = leftText(+el.dataset.left - now());
    ticks++;
    const busy = $('.sheet-back') || $('.show') || $('details[open]') || document.activeElement?.matches?.('input, textarea, select');
    if (ticks % 4 === 0 && (S.tab === 'today' || S.tab === 'plan') && !busy) render();
  }, 15000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !S.id || S.mode !== 'app') return;
    renderTop();
    checkVersion();
    refresh();
    prepPush();
    loadRate(hereCur());
    if (S.dirty) sync();
  });
  window.addEventListener('online', () => { if (S.id && S.mode === 'app') { sync(); refresh(); } });

  window.__gd = { S, parseMeet, parts, zonedMs, now, render, niceAmounts };
  boot();
})();
