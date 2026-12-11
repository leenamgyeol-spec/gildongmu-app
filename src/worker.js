// 길동무 (여럿이 쓰는 판). 정적 파일은 assets가 내보내고, /api/* 만 여기서 처리한다.
// 여행마다 id 와 열쇠(key)가 있고, 열쇠를 아는 사람(같이 가는 사람 포함)만 그 여행을 본다. 가입은 없다.
// 서버에는 열쇠의 해시만 둔다. AI 사용량은 Budget DO 가 하루 상한을 지킨다.

import { Pusher, okSub } from './push.js';
import { Budget } from './budget.js';
import { COUNTRIES, LANGS, CURRENCY_NAMES, worldFor, strayFor } from './world.js';

export { Pusher, Budget };

const te = new TextEncoder();
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu;
const DASH = /\s*[—–]\s*/g;
const WD = ['일', '월', '화', '수', '목', '금', '토'];

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
  });
const isQuota = (e) => /4006|neuron|free allocation|daily/i.test(String(e?.message || e || ''));
const timeout = (ms) => new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms));
const ip = (request) => request.headers.get('cf-connecting-ip') || 'local';
const str = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const tidy = (s) => String(s || '').replace(EMOJI, '').replace(DASH, ', ').replace(/\s+/g, ' ').trim();
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const addDays = (date, k) => new Date(Date.parse(`${date}T12:00:00Z`) + k * 86400000).toISOString().slice(0, 10);
const wdOf = (date) => WD[new Date(`${date}T12:00:00Z`).getUTCDay()];
// 받침에 따라 을/를
const batchim = (w) => { const c = String(w).trim().slice(-1).charCodeAt(0); return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0; };
const eul = (w) => `${w}${batchim(w) ? '을' : '를'}`;

function cleanInfo(x) {
  const out = {};
  if (!x || typeof x !== 'object') return out;
  for (const [k, v] of Object.entries(x).slice(0, 16)) {
    if (typeof v === 'boolean' || typeof v === 'number') out[k.slice(0, 20)] = v;
    else if (v != null) out[k.slice(0, 20)] = String(v).slice(0, 200);
  }
  return out;
}

// ---------- 여행 열쇠 ----------
const ID_CHARS = 'abcdefghijkmnpqrstuvwxyz23456789';
function rnd(n) {
  const a = crypto.getRandomValues(new Uint8Array(n));
  let s = '';
  for (const x of a) s += ID_CHARS[x % ID_CHARS.length];
  return s;
}
async function sha(s) {
  const d = await crypto.subtle.digest('SHA-256', te.encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function expiryFor(trip) {
  const now = Math.floor(Date.now() / 1000);
  if (!trip?.to) return now + 14 * 86400; // 일정을 아직 안 넣은 여행은 2주 뒤 지운다
  return Math.max(now + 30 * 86400, Math.floor(Date.parse(`${trip.to}T00:00:00Z`) / 1000) + 60 * 86400);
}
async function auth(request, env) {
  const id = request.headers.get('x-trip') || '';
  const key = request.headers.get('x-key') || '';
  if (!/^[a-z0-9]{10}$/.test(id) || key.length < 20 || key.length > 64) return null;
  const meta = await env.KV.get(`trip:${id}`, 'json');
  if (!meta || meta.keyHash !== (await sha(key))) return null;
  return meta;
}
async function saveMeta(env, meta) {
  meta.updatedAt = Date.now();
  await env.KV.put(`trip:${meta.id}`, JSON.stringify(meta), { expiration: expiryFor(meta.trip) });
}

async function limited(binding, request) {
  if (!binding) return false;
  const { success } = await binding.limit({ key: ip(request) });
  return !success;
}

// 하루 AI 사용량 상한. 넘으면 이유('day' 전체, 'trip' 이 여행)를 돌려준다.
async function spend(env, tripId, kind) {
  try {
    const b = env.BUDGET.get(env.BUDGET.idFromName('main'));
    const r = await b.take(tripId, kind, Number(env.DAY_CAP || 5000), Number(env.TRIP_CAP || 1500));
    return r.ok ? null : r.why;
  } catch (e) {
    console.error('budget', e?.message || e);
    return null;
  }
}
const over = (why) => json({ error: 'quota', why }, 503);

// ---------- 모델 ----------
function modelParams(model, messages, { stream, maxTokens, temperature, format }) {
  const p = { messages, stream, temperature };
  if (/gemma/.test(model)) {
    p.max_completion_tokens = maxTokens;
    p.chat_template_kwargs = { enable_thinking: false };
  } else {
    p.max_tokens = maxTokens;
  }
  if (format && /gemma/.test(model)) p.response_format = format;
  return p;
}
// 같은 요청을 hedgeMs 뒤에 한 번 더 보내 먼저 끝난 것을 쓴다 (gemma 가 가끔 수십 초 멈춘다)
function hedged(fn, hedgeMs, limitMs) {
  return new Promise((resolve, reject) => {
    let done = false;
    let running = 0;
    let launched = 0;
    let lastErr = null;
    const timers = [];
    const fin = (f, v) => { if (done) return; done = true; timers.forEach(clearTimeout); f(v); };
    const go = () => {
      if (done || launched >= 2) return;
      launched++;
      running++;
      fn().then((v) => fin(resolve, v), (e) => {
        running--;
        lastErr = e;
        if (isQuota(e)) { fin(reject, e); return; }
        if (running === 0) { if (launched < 2) go(); else fin(reject, e); }
      });
    };
    timers.push(setTimeout(go, hedgeMs), setTimeout(() => fin(reject, lastErr || new Error('timeout')), limitMs));
    go();
  });
}
async function runModel(env, messages, opts) {
  const primary = env.MODEL;
  const alt = opts.vision ? env.VISION_FALLBACK : env.MODEL_FALLBACK;
  if (opts.stream) {
    try {
      return await Promise.race([env.AI.run(primary, modelParams(primary, messages, opts)), timeout(6000)]);
    } catch (e) {
      if (isQuota(e) || !alt) throw e;
      console.error('stream start slow, fallback', e?.message || e);
      return env.AI.run(alt, modelParams(alt, messages, opts));
    }
  }
  try {
    return await hedged(() => env.AI.run(primary, modelParams(primary, messages, opts)), opts.slow ? 25000 : 7000, opts.slow ? 75000 : 22000);
  } catch (e) {
    if (isQuota(e) || !alt) throw e;
    console.error('model failed, fallback', e?.message || e);
    return env.AI.run(alt, modelParams(alt, messages, opts));
  }
}
function textOf(out) {
  const c = out?.choices?.[0]?.message?.content ?? out?.response ?? '';
  if (c && typeof c === 'object') return JSON.stringify(c);
  return String(c || '').replace(/<think>[\s\S]*?<\/think>/g, '');
}
function parseJson(s) {
  try {
    return JSON.parse(s);
  } catch {
    const m = String(s).match(/\{[\s\S]*\}/);
    if (m) { try { return JSON.parse(m[0]); } catch { /* 아래 */ } }
  }
  return null;
}
const schema = (name, s) => ({ type: 'json_schema', json_schema: { name, schema: s } });

function relay(upstream, stray, retry = null) {
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  return new ReadableStream({
    async start(controller) {
      const send = (obj) => controller.enqueue(enc.encode(`data: ${JSON.stringify(obj)}\n\n`));
      let reader;
      try {
        reader = (await upstream).getReader();
      } catch (e) {
        send({ error: isQuota(e) ? 'quota' : 'model' });
        controller.close();
        return;
      }
      let buf = '';
      let thinking = false;
      let gotText = false;
      try {
        for (;;) {
          let chunk;
          try {
            chunk = await (gotText || !retry ? reader.read() : Promise.race([reader.read(), timeout(6000)]));
          } catch (e) {
            if (e?.message !== 'timeout' || !retry) throw e;
            try { reader.cancel(); } catch { /* 무시 */ }
            const again = retry;
            retry = null;
            reader = (await again()).getReader();
            buf = '';
            continue;
          }
          const { value, done } = chunk;
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let nl;
          while ((nl = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, nl).trim();
            buf = buf.slice(nl + 1);
            if (!line.startsWith('data:')) continue;
            const data = line.slice(5).trim();
            if (!data || data === '[DONE]') continue;
            let obj;
            try { obj = JSON.parse(data); } catch { continue; }
            let t = obj.response ?? obj.choices?.[0]?.delta?.content ?? obj.choices?.[0]?.text ?? '';
            if (typeof t !== 'string' || !t) continue;
            if (thinking || t.includes('<think>')) {
              const end = t.indexOf('</think>');
              if (end >= 0) { thinking = false; t = t.slice(end + 8); }
              else { thinking = true; t = t.slice(0, Math.max(0, t.indexOf('<think>'))); }
            }
            if (stray) t = t.replace(stray, '');
            t = t.replace(EMOJI, '').replace(/[—–]/g, ',');
            if (t) { gotText = true; send({ t }); }
          }
        }
        send({ done: true });
      } catch (e) {
        send({ error: isQuota(e) ? 'quota' : 'stream' });
      } finally {
        controller.close();
      }
    },
  });
}

// ---------- 시간 ----------
function safeTz(tz) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
}
function partsIn(ms, tz) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: safeTz(tz), year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const date = `${p.year}-${p.month}-${p.day}`;
  return { date, hm: `${p.hour}:${p.minute}`, wd: wdOf(date), y: +p.year, mo: +p.month, d: +p.day };
}
// 그 시간대가 한국보다 몇 시간 차이인지 (그날 정오 기준)
function hoursFromKorea(tz, date) {
  const t = Date.parse(`${date}T12:00:00Z`);
  const off = (z) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: safeTz(z), year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - t) / 3600000;
  };
  return off(tz) - off('Asia/Seoul');
}

// ---------- 일정 읽기 (캡처 글자 읽기 → 날짜별로 정리) ----------
async function ocr(request, env, meta) {
  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad' }, 400); }
  const image = typeof body.image === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(body.image) ? body.image : null;
  if (!image || image.length > 3_000_000) return json({ error: 'image' }, 400);
  const why = await spend(env, meta.id, 'ocr');
  if (why) return over(why);
  const messages = [
    {
      role: 'user',
      content: [
        {
          type: 'text',
          text:
            '이 사진은 여행 일정표 캡처의 일부다. 보이는 글자를 빠짐없이 그대로 옮겨 적는다. 날짜, 요일, 일차 표시, 도시 이름, 관광지 이름을 특히 정확히 옮긴다. ' +
            '표나 목록은 한 줄에 하나씩 적는다. 광고, 버튼, 가격 안내처럼 일정과 상관없는 것은 빼도 된다. 설명하지 말고 옮겨 적은 글만 출력한다.',
        },
        { type: 'image_url', image_url: { url: image } },
      ],
    },
  ];
  try {
    const out = await runModel(env, messages, { stream: false, maxTokens: 1500, temperature: 0.1, vision: true, slow: true });
    return json({ text: textOf(out).replace(EMOJI, '').trim().slice(0, 6000) });
  } catch (e) {
    return json({ error: isQuota(e) ? 'quota' : 'model' }, isQuota(e) ? 503 : 502);
  }
}

const PLAN_SCHEMA = schema('trip_plan', {
  type: 'object',
  properties: {
    title: { type: 'string' },
    kind: { type: 'string', enum: ['package', 'free', 'unknown'] },
    kindWhy: { type: 'string' },
    days: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          n: { type: 'integer' },
          date: { type: 'string' },
          places: { type: 'array', items: { type: 'string' } },
          placesLocal: { type: 'array', items: { type: 'string' } },
          country: { type: 'string' },
          stops: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, local: { type: 'string' } }, required: ['name', 'local'] } },
          note: { type: 'string' },
        },
        required: ['n', 'date', 'places', 'placesLocal', 'country', 'stops', 'note'],
      },
    },
  },
  required: ['title', 'kind', 'kindWhy', 'days'],
});

async function plan(request, env, meta) {
  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad' }, 400); }
  const text = str(body.text, 12000);
  if (text.length < 10) return json({ error: 'empty' }, 400);
  const why = await spend(env, meta.id, 'plan');
  if (why) return over(why);
  const today = new Date().toISOString().slice(0, 10);
  const start = isDate(body.start) ? body.start : '';
  const messages = [
    {
      role: 'system',
      content: [
        '너는 여행 일정표를 정리하는 도우미다. 아래 글(여행사 일정표를 옮긴 글이거나 여행자가 직접 적은 일정)을 날짜별로 정리해 JSON으로만 출력한다.',
        `- 오늘은 ${today}이다. 날짜는 YYYY-MM-DD로 쓴다. 연도가 없으면 오늘 이후 가장 가까운 날짜로 정한다.${start ? ` 출발일은 ${start}이다.` : ''} 날짜를 알 수 없으면 빈 문자열.`,
        '- n 은 1부터 시작하는 일차다. 하루에 한 항목.',
        '- places: 그날 가거나 지나는 도시·지역 이름을 한국어로, 가는 순서대로. "인천 출발", "인천 도착"처럼 한국 공항 출발·도착도 적는다.',
        '- placesLocal: places 와 같은 순서로 현지어나 영어 이름 (지도와 날씨 검색용, 예: Lisboa, Sevilla, Tokyo).',
        '- country: 그날 주로 머무는 나라의 ISO 3166-1 두 글자 대문자 코드 (예: ES, PT, JP). 한국 출발·도착만 있는 날은 KR.',
        '- stops: 그날 들르는 관광지, 박물관, 성당, 거리, 시장, 전망대 등. "/"나 쉼표, 줄로 나뉜 관광지는 하나씩 따로 항목으로 넣는다. 관광지를 places 에 넣지 않는다. name 은 한국어, local 은 현지어나 영어 공식 이름. 식사, 호텔 투숙, 이동, 자유 시간은 stops 에 넣지 말고 note 에 짧게 적는다.',
        '- 날짜가 안 적힌 날(예: "1일차 인천 출발")은 앞뒤 날짜에서 하루씩 세어 정하고, 오늘 날짜를 넣지 않는다.',
        '- kind: 여행사 패키지 상품(가이드 동행, "n일차" 일정표, 포함 관광, 인솔자)이면 package, 여행자가 직접 짠 자유 여행이면 free, 알 수 없으면 unknown. kindWhy 에 그렇게 본 이유를 한 문장으로.',
        '- title: "스페인·포르투갈 9일"처럼 짧은 여행 이름.',
        '- 글에 없는 관광지나 날짜를 지어내지 않는다.',
      ].join('\n'),
    },
    { role: 'user', content: text },
  ];
  try {
    const out = await runModel(env, messages, { stream: false, maxTokens: 3500, temperature: 0.1, format: PLAN_SCHEMA, slow: true });
    const r = parseJson(textOf(out));
    if (!r || !Array.isArray(r.days) || !r.days.length) return json({ error: 'parse' }, 422);
    return json({ draft: start ? normalizeDraft(r, start) : nextYears(normalizeDraft(r, start)) });
  } catch (e) {
    return json({ error: isQuota(e) ? 'quota' : 'model' }, isQuota(e) ? 503 : 502);
  }
}

// 같이 일정 짜기: 조건(어디로, 언제, 며칠, 누구와, 속도, 좋아하는 것)으로 날짜별 초안을 짠다.
// prev 와 change 가 오면 지금 초안에서 바꿀 것만 바꾼다.
async function make(request, env, meta) {
  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad' }, 400); }
  const dest = str(body.dest, 80);
  const start = isDate(body.start) ? body.start : '';
  const days = Math.max(1, Math.min(14, Number(body.days) || 0));
  if (!dest || !start || !days) return json({ error: 'empty' }, 400);
  const likes = (Array.isArray(body.likes) ? body.likes : []).map((x) => str(x, 20)).filter(Boolean).slice(0, 8);
  const change = str(body.change, 300);
  const prev = body.prev && Array.isArray(body.prev.days) ? normalizeDraft(body.prev) : null;
  const why = await spend(env, meta.id, 'plan');
  if (why) return over(why);
  const pace = str(body.pace, 10);
  const perDay = pace === '느긋하게' ? '2곳 안팎' : pace === '빡빡하게' ? '4~5곳' : '3곳 안팎';
  const ask = [
    `어디로: ${dest}`,
    `출발: ${start}, ${days}일 (${days}일차가 마지막 날)`,
    `누구와: ${str(body.who, 10) || '혼자'}`,
    `속도: ${pace || '보통'} (하루에 들르는 곳 ${perDay})`,
    likes.length ? `좋아하는 것: ${likes.join(', ')}` : '',
    str(body.more, 300) ? `더 바라는 것: ${str(body.more, 300)}` : '',
  ].filter(Boolean).join('\n');
  const messages = [
    {
      role: 'system',
      content: [
        '너는 한국인 여행자와 같이 여행 일정을 짜는 여행 작가다. 조건에 맞는 날짜별 일정을 JSON으로만 짠다.',
        '- n 은 1부터, date 는 출발일부터 하루씩. 날짜 수는 조건의 일수와 같게.',
        '- 실제로 있고 널리 알려진 곳만 넣는다. 확실하지 않은 곳, 문 닫은 곳, 가게 이름은 지어내지 않는다.',
        '- 하루 동선은 가까운 곳끼리 묶는다. 도시를 옮기는 날은 하루에 한 번만 옮기고 그날은 들르는 곳을 줄인다.',
        '- 누구와, 속도, 좋아하는 것에 맞춘다. 부모님이나 아이와 가면 오래 걷는 곳과 계단 많은 곳을 줄인다.',
        '- places: 그날 머무는 도시·동네 이름(한국어만, 영어를 섞지 않는다), placesLocal: 같은 순서로 현지어나 영어 이름. 예: places ["교토"], placesLocal ["Kyoto"]. country: ISO 3166-1 두 글자.',
        '- stops: 들르는 곳. name 은 한국어, local 은 현지어나 영어 공식 이름. 식사, 이동, 숙소는 stops 에 넣지 않는다.',
        '- note: 그날 이동 요령이나 먹을 음식 종류를 한두 문장으로 (예: "교토역에서 JR 나라선으로 45분쯤, 점심은 나라 시내 가키노하즈시"). 관광 상투어(한눈에, 유서 깊은, 대표적인, 필수 코스)는 쓰지 않는다. 해요체로 짧게 쓰고 "~합니다", "즐기세요", "권장", "감상" 같은 말은 쓰지 않는다.',
        '- kind 는 free, kindWhy 는 빈 문자열, title 은 "오사카·교토 4일"처럼 짧게.',
        prev ? '- 아래 "지금 일정"에서 "바꿀 것"만 반영하고, 말하지 않은 날과 곳은 그대로 둔다.' : '',
      ].filter(Boolean).join('\n'),
    },
    {
      role: 'user',
      content: prev
        ? `${ask}\n\n지금 일정:\n${JSON.stringify(prev.days.map((x) => ({ n: x.n, date: x.date, places: x.places, placesLocal: x.placesLocal, country: x.country, stops: x.stops, note: x.note })))}\n\n바꿀 것: ${change || '(없음)'}`
        : ask,
    },
  ];
  try {
    const out = await runModel(env, messages, { stream: false, maxTokens: 3500, temperature: 0.4, format: PLAN_SCHEMA, slow: true });
    const r = parseJson(textOf(out));
    if (!r || !Array.isArray(r.days) || !r.days.length) return json({ error: 'parse' }, 422);
    const draft = normalizeDraft({ ...r, kind: 'free' }, start);
    draft.kind = 'free';
    draft.kindWhy = '';
    draft.made = true;
    return json({ draft });
  } catch (e) {
    return json({ error: isQuota(e) ? 'quota' : 'model' }, isQuota(e) ? 503 : 502);
  }
}

// AI가 정리한 것이든 사람이 고친 것이든 같은 모양으로 맞춘다. 비어 있는 날짜는 옆날에서 채운다.
function normalizeDraft(d, start = '') {
  const kind = ['package', 'free'].includes(d?.kind) ? d.kind : 'unknown';
  let days = (Array.isArray(d?.days) ? d.days : []).slice(0, 40).map((x, i) => {
    let places = (Array.isArray(x?.places) ? x.places : []).map((p) => str(p, 40)).filter(Boolean).slice(0, 8);
    let local = (Array.isArray(x?.placesLocal) ? x.placesLocal : []).map((p) => str(p, 60));
    // "교토, Kyoto"처럼 한국어 이름 뒤에 영어 이름을 같은 칸에 넣은 경우: 영어 쪽은 현지 이름으로 옮긴다
    const HAN = /[가-힣]/;
    if (places.some((p) => HAN.test(p)) && places.some((p) => !HAN.test(p))) {
      const P = [], L = [];
      places.forEach((p, k) => {
        if (!HAN.test(p) && P.length) { if (L[P.length - 1] === P[P.length - 1] || !L[P.length - 1]) L[P.length - 1] = p; return; }
        P.push(p);
        L.push(local[k] && !local.slice(0, k).includes(local[k]) ? local[k] : p);
      });
      places = P; local = L;
    }
    return {
      n: Number.isInteger(x?.n) && x.n > 0 ? x.n : i + 1,
      date: isDate(x?.date) ? x.date : '',
      places,
      placesLocal: places.map((p, k) => local[k] || p),
      country: /^[A-Z]{2}$/.test(String(x?.country || '').toUpperCase()) ? String(x.country).toUpperCase() : '',
      stops: (Array.isArray(x?.stops) ? x.stops : []).slice(0, 15)
        .map((s) => ({ name: str(s?.name, 60), local: str(s?.local, 80) }))
        .filter((s) => s.name || s.local)
        .map((s) => ({ name: s.name || s.local, local: s.local || s.name })),
      note: str(x?.note, 300),
    };
  });
  days.sort((a, b) => a.n - b.n);
  days = days.map((x, i) => ({ ...x, n: i + 1 }));
  // 날짜 채우기: 출발일이 주어졌으면 그걸로, 아니면 날짜가 있는 날에서 하루씩 더하고 뺀다
  if (isDate(start) && days.length) days[0].date = start;
  // 날짜가 적힌 날들이 대부분 '출발일 + (n-1)'로 맞으면, 혼자 어긋난 날(예: 1일차에 오늘 날짜)도 그 줄에 맞춘다
  const starts = days.filter((x) => x.date).map((x) => addDays(x.date, -(x.n - 1)));
  if (starts.length >= 2) {
    const count = {};
    for (const s0 of starts) count[s0] = (count[s0] || 0) + 1;
    const [best, n] = Object.entries(count).sort((a, b) => b[1] - a[1])[0];
    if (n / starts.length >= 0.6) for (const x of days) x.date = addDays(best, x.n - 1);
  }
  const anchor = days.findIndex((x) => x.date);
  if (anchor >= 0) {
    for (let i = 0; i < days.length; i++) {
      if (!days[i].date) days[i].date = addDays(days[anchor].date, i - anchor);
    }
  }
  // 나라 채우기: 모르면 앞날, 그래도 없으면 뒷날 것
  for (let i = 0; i < days.length; i++) if (!days[i].country && i > 0) days[i].country = days[i - 1].country;
  for (let i = days.length - 2; i >= 0; i--) if (!days[i].country) days[i].country = days[i + 1].country;
  return { title: str(d?.title, 40) || '내 여행', kind, kindWhy: str(d?.kindWhy, 200), days };
}

// 연도 없이 "1/10"처럼 적힌 일정을 AI가 지난 날짜로 잡으면, 앞으로 올 날짜가 되도록 해를 더한다
function nextYears(d) {
  const today = new Date().toISOString().slice(0, 10);
  const last = d.days.map((x) => x.date).filter(Boolean).sort().pop();
  if (!last) return d;
  const plusYears = (date, k) => {
    const y = `${+date.slice(0, 4) + k}${date.slice(4)}`;
    return isDate(y) ? y : `${+date.slice(0, 4) + k}-02-28`;
  };
  let k = 0;
  while (k < 3 && plusYears(last, k) < addDays(today, -7)) k++;
  if (k) for (const x of d.days) if (x.date) { x.date = plusYears(x.date, k); x.wd = undefined; }
  return d;
}

// ---------- 저장: 지도 좌표, 시간대, 공휴일, 나라 정보를 붙인다 ----------
async function geocode(env, name, country) {
  if (!name) return null;
  const key = `geo:${country}:${name.toLowerCase()}`.slice(0, 200);
  const hit = await env.KV.get(key, 'json');
  if (hit) return hit.lat == null ? null : hit;
  let best = null;
  try {
    const u = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=8&language=ko&format=json`;
    const r = await fetch(u, { signal: AbortSignal.timeout(5000) });
    const j = r.ok ? await r.json() : null;
    const list = Array.isArray(j?.results) ? j.results : [];
    const pick = list.find((x) => x.country_code === country) || (country ? null : list[0]);
    if (pick) best = { lat: pick.latitude, lon: pick.longitude, tz: pick.timezone, cc: pick.country_code };
  } catch { /* 아래에서 빈 값 저장 */ }
  await env.KV.put(key, JSON.stringify(best || { lat: null }), { expirationTtl: best ? 180 * 86400 : 3 * 86400 });
  return best;
}

async function holidays(env, cc, year) {
  const key = `hol:${cc}:${year}`;
  const hit = await env.KV.get(key, 'json');
  if (hit) return hit;
  let list = [];
  try {
    const r = await fetch(`https://date.nager.at/api/v3/PublicHolidays/${year}/${cc}`, { signal: AbortSignal.timeout(5000) });
    if (r.ok) list = (await r.json()).map((h) => ({ date: h.date, local: h.localName, global: h.global !== false }));
  } catch { /* 공휴일 없이 */ }
  await env.KV.put(key, JSON.stringify(list), { expirationTtl: 30 * 86400 });
  return list;
}

const DEFAULT_TZ = {
  KR: 'Asia/Seoul', JP: 'Asia/Tokyo', CN: 'Asia/Shanghai', TW: 'Asia/Taipei', HK: 'Asia/Hong_Kong', MO: 'Asia/Macau',
  TH: 'Asia/Bangkok', VN: 'Asia/Ho_Chi_Minh', SG: 'Asia/Singapore', MY: 'Asia/Kuala_Lumpur', PH: 'Asia/Manila', ID: 'Asia/Jakarta',
  ES: 'Europe/Madrid', PT: 'Europe/Lisbon', FR: 'Europe/Paris', IT: 'Europe/Rome', DE: 'Europe/Berlin', GB: 'Europe/London',
  CH: 'Europe/Zurich', AT: 'Europe/Vienna', NL: 'Europe/Amsterdam', BE: 'Europe/Brussels', CZ: 'Europe/Prague', HU: 'Europe/Budapest',
  GR: 'Europe/Athens', TR: 'Europe/Istanbul', GU: 'Pacific/Guam', MP: 'Pacific/Saipan', AU: 'Australia/Sydney', NZ: 'Pacific/Auckland',
};

async function buildTrip(env, draft) {
  const d = normalizeDraft(draft);
  if (!d.days.length) throw new Error('nodays');
  if (!d.days.every((x) => x.date)) throw new Error('nodate');
  const kind = d.kind === 'package' ? 'package' : 'free';
  const countries = [...new Set(d.days.map((x) => x.country).filter(Boolean))];
  const world = worldFor(countries);
  const days = [];
  let prev = null;
  for (const x of d.days) {
    // 날씨와 시간대는 그날 마지막으로 가는 곳 기준 (공항 출발만 있는 날은 그 나라 기본값)
    const idx = [...x.places.keys()].reverse().find((k) => !/출발|도착|공항/.test(x.places[k]));
    const mainLocal = idx != null ? x.placesLocal[idx] : '';
    const mainName = idx != null ? x.places[idx] : x.places[x.places.length - 1] || '';
    let geo = mainLocal ? await geocode(env, mainLocal, x.country) : null;
    if (!geo && mainName && mainName !== mainLocal) geo = await geocode(env, mainName, x.country);
    const tz = safeTz(geo?.tz || DEFAULT_TZ[x.country] || 'UTC');
    const day = {
      n: x.n, date: x.date, wd: wdOf(x.date), route: x.places.length ? x.places : ['(장소 미정)'], country: x.country, tz,
      wx: geo ? { name: mainName || mainLocal, lat: geo.lat, lon: geo.lon } : null,
      stops: x.stops.map((s, i) => ({ id: `s${x.n}_${i}`, name: s.name, local: s.local, q: `${s.local}${mainLocal ? `, ${mainLocal}` : ''}` })),
      tips: [], note: x.note,
    };
    const c = world.countries[x.country];
    // 나라가 바뀌는 날, 시간대가 바뀌는 날 알림
    if (x.country && x.country !== 'KR' && (!prev || prev.country !== x.country)) {
      const lang = c?.lang && world.langs[c.lang] ? world.langs[c.lang].name : '';
      const cur = c?.cur ? CURRENCY_NAMES[c.cur] || c.cur : '';
      day.tips.push(`${c?.name || x.country}에 들어가요.${lang ? ` 통역 언어는 ${lang}` : ''}${cur ? `${lang ? '이고, ' : ' '}돈은 ${eul(cur)} 써요` : ''}.`);
    }
    if (x.country !== 'KR' && (!prev || prev.tz !== tz)) {
      const h = hoursFromKorea(tz, x.date);
      if (h !== 0) day.tips.push(`이날부터 현지 시간은 한국보다 ${Math.abs(h)}시간 ${h < 0 ? '늦어요' : '빨라요'}. 휴대폰 시계가 저절로 바뀌는지 확인하세요.`);
    }
    if (x.country && x.country !== 'KR') {
      const hol = (await holidays(env, x.country, x.date.slice(0, 4))).filter((h) => h.date === x.date);
      for (const h of hol.slice(0, 2)) {
        day.tips.push(h.global
          ? `이날은 ${c?.name || x.country} 공휴일(${h.local})이에요. 쉬는 가게나 시설이 있어요.`
          : `이날은 ${c?.name || x.country} 일부 지역 공휴일(${h.local})이에요.`);
      }
    }
    days.push(day);
    prev = day;
  }
  return {
    v: Date.now(),
    title: d.title, kind, label: kind === 'package' ? '집합' : '약속',
    from: days[0].date, to: days[days.length - 1].date, days, world,
    draft: d, // 일정 고치기 화면에서 다시 쓴다
  };
}

// ---------- 들르는 곳 설명 (그날을 열 때 한 번 만들고 저장) ----------
const NOTES_SCHEMA = schema('day_notes', {
  type: 'object',
  properties: {
    stops: {
      type: 'array',
      items: {
        type: 'object',
        properties: { name: { type: 'string' }, about: { type: 'string' }, look: { type: 'array', items: { type: 'string' } }, warn: { type: 'string' }, eat: { type: 'string' } },
        required: ['name', 'about', 'look', 'warn', 'eat'],
      },
    },
    tips: { type: 'array', items: { type: 'string' } },
    eat: { type: 'array', items: { type: 'string' } },
  },
  required: ['stops', 'tips', 'eat'],
});

async function notes(env, meta, n) {
  const trip = meta.trip;
  const d = trip?.days?.find((x) => x.n === n);
  if (!d) return json({ error: 'day' }, 404);
  const sig = await sha(JSON.stringify([d.date, d.route, d.stops.map((s) => `${s.name}|${s.local}`)]));
  const key = `notes:${meta.id}:${n}`;
  const hit = await env.KV.get(key, 'json');
  if (hit && hit.sig === sig) return json(hit);
  if (d.country === 'KR' && !d.stops.length) {
    const empty = { sig, stops: {}, tips: [], eat: [], ai: false };
    await env.KV.put(key, JSON.stringify(empty), { expiration: expiryFor(trip) });
    return json(empty);
  }
  const why = await spend(env, meta.id, 'notes');
  if (why) return over(why);
  const country = trip.world?.countries?.[d.country]?.name || d.country;
  const list = d.stops.map((s, i) => `${i + 1}. ${s.name} (${s.local})`).join('\n') || '(들르는 곳 없음)';
  const messages = [
    {
      role: 'system',
      content: [
        '너는 한국인 여행자를 위한 여행 안내서 필자다. 아래 하루 일정의 들르는 곳마다 짧은 설명을 써서 JSON으로만 출력한다.',
        '- stops 는 받은 순서 그대로, 같은 개수로 쓴다. name 은 받은 한국어 이름 그대로.',
        '- about: 그곳이 무엇인지 한두 문장. 연도와 숫자는 확실할 때만 쓴다.',
        '- look: 꼭 볼 것 1~2개. 확실한 것만.',
        '- warn: 사진 금지, 복장 규정, 입장 시간, 소매치기처럼 실제로 알아 둘 것이 있을 때만. 없으면 빈 문자열.',
        '- eat: 그곳 근처의 유명한 먹을거리가 확실히 있을 때만. 없으면 빈 문자열.',
        '- tips: 그날 그곳에서만 맞는 구체적인 팁 0~2개 (예: "후시미 이나리는 정상까지 왕복 2시간쯤, 아침 8시 전이 덜 붐벼요"). "편한 신발", "미리 확인", "물 챙기기"처럼 어디서나 하는 말은 쓰지 않는다. 쓸 게 없으면 빈 배열. 공휴일과 시간대 이야기는 쓰지 않는다.',
        '- eat(맨 아래): 그날 도시의 대표 음식 2~3개를 "음식 이름(무엇인지)" 꼴로.',
        '- 잘 모르는 곳이면 about 에 "자세한 정보를 찾지 못했어요."라고 쓰고 지어내지 않는다.',
        '- 해요체로 쓰고, 번역투와 줄표(—), 이모지를 쓰지 않는다.',
        '- 관광 안내 상투어(한눈에, 유서 깊은, 대표적인, 다양한, 매력적인, 아름다운, 환상적인, 필수 코스, 꼭 가 봐야 할, ~를 자랑하는)를 쓰지 않는다. 형용사를 늘어놓지 말고 눈에 보이는 것 하나(재료, 모양, 개수, 만든 사람)를 구체적으로 쓴다.',
        '- "~할 수 있어요"는 하루 글 전체에서 한 번까지만 쓴다. "~하는 것이 좋아요", "이용 시"처럼 딱딱한 말투 대신 "~하세요", "~할 때"로 쓴다.',
        trip.kind === 'package' ? '- 패키지 여행이라 이동과 입장은 가이드가 안내한다.' : '- 자유 여행이라 여행자가 직접 다닌다.',
      ].join('\n'),
    },
    { role: 'user', content: `${country}, ${d.date}(${d.wd}), ${d.route.join(' → ')}\n${list}${d.note ? `\n메모: ${d.note}` : ''}` },
  ];
  try {
    const out = await runModel(env, messages, { stream: false, maxTokens: 1800, temperature: 0.3, format: NOTES_SCHEMA, slow: true });
    const r = parseJson(textOf(out)) || {};
    const stray = strayFor([]);
    const clean = (s, k) => tidy(s).replace(stray, '').slice(0, k);
    const got = Array.isArray(r.stops) ? r.stops : [];
    const stops = {};
    d.stops.forEach((s, i) => {
      const x = got.find((g) => g?.name === s.name) || got[i];
      if (!x) return;
      stops[s.id] = {
        about: clean(x.about, 300),
        look: (Array.isArray(x.look) ? x.look : []).map((y) => clean(y, 120)).filter(Boolean).slice(0, 3),
        warn: clean(x.warn, 200),
        eat: clean(x.eat, 200),
      };
    });
    const result = {
      sig, ai: true, stops,
      tips: (Array.isArray(r.tips) ? r.tips : []).map((y) => clean(y, 160)).filter(Boolean).slice(0, 3),
      eat: (Array.isArray(r.eat) ? r.eat : []).map((y) => clean(y, 80)).filter(Boolean).slice(0, 4),
    };
    await env.KV.put(key, JSON.stringify(result), { expiration: expiryFor(trip) });
    return json(result);
  } catch (e) {
    return json({ error: isQuota(e) ? 'quota' : 'model' }, isQuota(e) ? 503 : 502);
  }
}

// ---------- 자주 쓰는 말 (언어마다 한 번 만들어 모든 여행이 같이 쓴다) ----------
const PHRASES_KO = [
  '안녕하세요', '감사합니다', '실례합니다 (지나갈게요)', '화장실 어디예요?', '이거 얼마예요?', '이걸로 주세요', '계산서 주세요', '카드로 낼게요',
  '물 주세요', '포장해 주세요', '사진 좀 찍어 주실래요?', '천천히 말해 주세요', '정말 맛있어요', '약국이 어디 있어요?', '도와주세요!', '경찰을 불러 주세요',
];
async function phrases(env, meta, lang) {
  const L = LANGS[lang];
  if (!L) return json({ error: 'lang' }, 400);
  const key = `phr:${lang}`;
  const hit = await env.KV.get(key, 'json');
  if (hit) return json(hit);
  const why = await spend(env, meta.id, 'phrases');
  if (why) return over(why);
  const messages = [
    {
      role: 'system',
      content:
        `너는 여행 회화책 필자다. 한국어 문장마다 ${L.ai}로 여행자가 실제로 쓰는 짧고 공손한 말(out)과, 그것을 한국 사람이 읽을 수 있게 한글로 적은 발음(say)을 쓴다. ` +
        '받은 순서와 개수 그대로, ko 는 받은 문장 그대로. 성별에 따라 형태가 바뀌는 말은 남녀 형태를 "/"로 같이 쓴다. JSON만 출력한다.',
    },
    { role: 'user', content: PHRASES_KO.map((k, i) => `${i + 1}. ${k}`).join('\n') },
  ];
  const fmt = schema('phrases', {
    type: 'object',
    properties: { items: { type: 'array', items: { type: 'object', properties: { ko: { type: 'string' }, out: { type: 'string' }, say: { type: 'string' } }, required: ['ko', 'out', 'say'] } } },
    required: ['items'],
  });
  try {
    const out = await runModel(env, messages, { stream: false, maxTokens: 1800, temperature: 0.2, format: fmt, slow: true });
    const r = parseJson(textOf(out));
    const ko = strayFor([]);
    const items = (Array.isArray(r?.items) ? r.items : []).slice(0, PHRASES_KO.length)
      .map((x, i) => ({ ko: PHRASES_KO[i], out: tidy(x?.out).slice(0, 120), say: tidy(x?.say).replace(ko, '').slice(0, 120) }))
      .filter((x) => x.out);
    if (items.length < 8) return json({ error: 'model' }, 502);
    const result = { lang, items, ai: true };
    await env.KV.put(key, JSON.stringify(result), { expirationTtl: 180 * 86400 });
    return json(result);
  } catch (e) {
    return json({ error: isQuota(e) ? 'quota' : 'model' }, isQuota(e) ? 503 : 502);
  }
}

// ---------- 저장 (집합·숙소·메모) ----------
const LIMITS = { meets: 200, hotels: 60, memos: 100 };
function cleanItem(kind, x) {
  if (!x || typeof x.id !== 'string' || !x.id || x.id.length > 40) return null;
  const base = { id: x.id, updatedAt: num(x.updatedAt) || 0 };
  if (x.deleted) return { ...base, deleted: true };
  if (kind === 'meets') return { ...base, at: num(x.at), tz: str(x.tz, 40), place: str(x.place, 120), note: str(x.note, 300), done: !!x.done };
  if (kind === 'hotels') return { ...base, date: str(x.date, 10), name: str(x.name, 120), address: str(x.address, 200), phone: str(x.phone, 40), note: str(x.note, 300) };
  return { ...base, text: str(x.text, 400), date: str(x.date, 10) };
}
function mergeExtra(a, b) {
  const out = {};
  for (const kind of Object.keys(LIMITS)) {
    const m = new Map();
    for (const raw of [...(a?.[kind] || []), ...(b?.[kind] || [])]) {
      const x = cleanItem(kind, raw);
      if (!x) continue;
      const old = m.get(x.id);
      if (!old || x.updatedAt > old.updatedAt) m.set(x.id, x);
    }
    out[kind] = [...m.values()].sort((p, q) => q.updatedAt - p.updatedAt).slice(0, LIMITS[kind]);
  }
  return out;
}
async function readExtra(env, id) {
  try {
    return mergeExtra((await env.KV.get(`extra:${id}`, 'json')) || {}, {});
  } catch {
    return mergeExtra({}, {});
  }
}
const pusher = (env, id) => env.PUSH.get(env.PUSH.idFromName(`trip:${id}`));

// ---------- 물어보기 ----------
function fmtLeft(ms) {
  const m = Math.round(ms / 60000);
  if (m < 0) return `${-m}분 지남`;
  if (m < 60) return `${m}분 남음`;
  return `${Math.floor(m / 60)}시간 ${m % 60}분 남음`;
}
const outline = (trip) => trip.days.map((d) => `${d.n}일차 ${d.date.slice(5).replace('-', '/')}(${d.wd}) ${d.route.join(' → ')}${d.stops.length ? `: ${d.stops.map((s) => s.name).join(', ')}` : ''}`).join('\n');
function dayText(trip, d, nt) {
  if (!d) return '';
  const lines = [`${d.n}일차 ${d.date}(${d.wd}) ${trip.world.countries[d.country]?.name || d.country}, ${d.route.join(' → ')}`];
  for (const s of d.stops) {
    const x = nt?.stops?.[s.id];
    lines.push(`- ${s.name} (${s.local})${x?.about ? `: ${x.about}` : ''}${x?.look?.length ? ` 볼 것: ${x.look.join(' / ')}.` : ''}${x?.warn ? ` 주의: ${x.warn}` : ''}`);
  }
  if (d.tips.length) lines.push(`알아 둘 것: ${d.tips.join(' ')}`);
  if (nt?.tips?.length) lines.push(`팁: ${nt.tips.join(' ')}`);
  if (d.note) lines.push(`메모: ${d.note}`);
  return lines.join('\n');
}

async function ask(request, env, meta) {
  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad' }, 400); }
  const trip = meta.trip;
  if (!trip) return json({ error: 'notrip' }, 409);
  const q = str(body.q, 600);
  const image = typeof body.image === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(body.image) ? body.image : null;
  if (image && image.length > 3_000_000) return json({ error: 'big' }, 413);
  if (!q && !image) return json({ error: 'empty' }, 400);
  const why = await spend(env, meta.id, image ? 'see' : 'ask');
  if (why) return over(why);

  const now = Number(body.now) || Date.now();
  const tz = safeTz(String(body.tz || 'UTC'));
  const local = partsIn(now, tz);
  const korea = partsIn(now, 'Asia/Seoul');
  const today = trip.days.find((d) => d.date === local.date) || null;
  const next = today ? trip.days.find((d) => d.n === today.n + 1) : trip.days[0];
  const [ntToday, ntNext] = await Promise.all([
    today ? env.KV.get(`notes:${meta.id}:${today.n}`, 'json') : null,
    next ? env.KV.get(`notes:${meta.id}:${next.n}`, 'json') : null,
  ]);
  const extra = await readExtra(env, meta.id);
  const label = trip.label;
  const c = today ? trip.world.countries[today.country] : null;
  const sos = c?.sos ? c.sos.map(([n, l]) => `${n}(${l})`).join(', ') : '';
  const P = [
    `너는 '길동무'다. 한국인 여행자가 "${trip.title}"(${trip.from}부터 ${trip.to}까지, ${trip.kind === 'package' ? '패키지 여행' : '자유 여행'})을 하는 동안 옆에서 돕는 여행 비서다. 대답은 휴대폰 화면에 글로 보인다.`,
    '',
    '[말투]',
    '- 해요체로 짧게 말한다. 보통 두세 문장, 길어도 여섯 줄. 가장 중요한 것부터 말한다.',
    '- 목록이 꼭 필요할 때만 줄마다 "- "로 시작하는 짧은 줄을 쓴다. 별표, 굵은 글씨, 제목, 표, 이모지, 줄표(—)는 쓰지 않는다.',
    '- 번역투와 상담원 말투("무엇을 도와드릴까요", "궁금한 점이 있으면 언제든지")를 쓰지 않는다. 대답 끝에 "더 알려 드릴까요?" 같은 말을 붙이지 않는다.',
    '- 현지어 표현을 알려 줄 때는 원문과 한글 발음을 같이 쓴다.',
    '- 관광 안내 상투어(한눈에, 유서 깊은, 대표적인, 다양한, 매력적인, 필수 코스)와 "~할 수 있어요" 반복을 피한다. "확인해 보세요"는 시간, 요금, 영업 여부를 물었을 때만 한 번 쓴다.',
    '',
    trip.kind === 'package' ? '[패키지 여행이라서]' : '[자유 여행이라서]',
    trip.kind === 'package'
      ? `- 이동, 입장권, 식사 장소, 집합 시간은 가이드와 여행사가 정한다. 아래 [${label}], [숙소], [메모]에 적힌 것만 알고, 적히지 않은 시간이나 호텔 이름은 지어내지 말고 가이드에게 확인해 보라고 한다.`
      : '- 이동과 예약은 여행자가 직접 한다. 교통편 시간, 영업시간, 요금을 물었을 때만 실시간 정보가 아니라는 말을 짧게 한 번 덧붙인다.',
    '',
    '[모르는 것]',
    '- 실시간 정보(오늘 문을 여는지, 파업, 교통, 줄 길이)는 모른다. 짐작이면 짐작이라고 말한다. 가게 이름이나 주소를 지어내지 않는다.',
    '- 근처 장소를 찾는 질문(화장실, 약국, 카페, 식당, 슈퍼, 환전 등)이면 현지에서 통하는 요령을 한두 문장 말하고, 대답 끝에 [지도:검색어] 를 한 번 붙인다. 검색어는 현지어나 영어로 쓴다. "찾아 드릴게요" 같은 말은 하지 않는다.',
    '',
    '[사진]',
    '- 사진이 오면 무엇인지 한 줄로 먼저 말한다. 메뉴판이면 메뉴마다 "현지 이름: 무슨 음식인지, 가격"을 한 줄씩(많으면 8개까지) 쓰고 한국 사람 입맛에 무난한 것을 하나 골라 준다. 그림이나 조각이면 작품, 작가, 볼 점. 안내문이면 핵심과 해야 할 일.',
    '',
    '[안전]',
    `- 아프거나 위험하면 현지 긴급 전화${sos ? ` ${sos}` : ''}${trip.kind === 'package' ? '와 가이드' : ''}에게 먼저 연락하라고 한다. 여권을 잃어버리면 경찰 신고서를 받고 영사콜센터(+82-2-3210-0404, 24시간)에 연락하라고 한다.`,
    '',
    '[지금]',
    `- 현지 시각 ${local.y}년 ${local.mo}월 ${local.d}일(${local.wd}) ${local.hm}. 한국은 ${korea.mo}월 ${korea.d}일 ${korea.hm}.`,
  ];
  if (today) P.push(`- 오늘은 ${today.n}일차: ${c?.name || today.country}, ${today.route.join(' → ')}`);
  else if (local.date < trip.from) P.push(`- 아직 출발 전이다. 출발은 ${trip.from}.`);
  else P.push('- 여행이 끝났다.');
  if (body.loc && Number.isFinite(Number(body.loc.lat)) && Number.isFinite(Number(body.loc.lon))) {
    P.push(`- 지금 대략 위치: 위도 ${Number(body.loc.lat).toFixed(2)}, 경도 ${Number(body.loc.lon).toFixed(2)}`);
  }
  if (body.wx) P.push(`- 날씨: ${str(body.wx, 300)}`);
  if (body.rate && Number.isFinite(Number(body.rate.krw)) && Number(body.rate.krw) > 0) {
    P.push(`- 환율: 1${str(body.rate.name, 20)} = ${Number(body.rate.krw).toLocaleString('ko-KR', { maximumFractionDigits: 2 })}원 (${str(body.rate.date, 20)} 기준). 원화로 바꿔 말할 때는 이 환율로 계산한다.`);
  }
  const meets = (extra.meets || []).filter((m) => !m.deleted && !m.done && m.at && m.at > now - 30 * 60000).sort((a, b) => a.at - b.at);
  P.push('', `[${label}]`);
  if (meets.length) {
    for (const m of meets.slice(0, 3)) {
      const t = partsIn(m.at, m.tz || tz);
      P.push(`- ${t.mo}/${t.d} ${t.hm} ${m.place || '(장소 안 적음)'} (${fmtLeft(m.at - now)})${m.note ? `, 메모: ${m.note}` : ''}`);
    }
  } else {
    P.push(`- 적힌 ${label} 시간이 없다.`);
  }
  const hotels = (extra.hotels || []).filter((h) => !h.deleted && h.name);
  P.push('', '[숙소]', ...(hotels.length ? hotels.map((h) => `- ${h.date} 밤: ${h.name}${h.address ? `, ${h.address}` : ''}`) : ['- 적힌 숙소가 없다.']));
  const memos = (extra.memos || []).filter((x) => !x.deleted && x.text);
  if (memos.length) P.push('', '[메모]', ...memos.slice(0, 15).map((x) => `- ${x.text}`));
  if (today) P.push('', '[오늘 자세히]', dayText(trip, today, ntToday));
  if (next) P.push('', today ? '[내일]' : '[첫날]', dayText(trip, next, ntNext));
  P.push('', '[전체 일정]', outline(trip));

  const history = [];
  for (const m of Array.isArray(body.history) ? body.history.slice(-10) : []) {
    const role = m?.role === 'assistant' ? 'assistant' : m?.role === 'user' ? 'user' : null;
    const content = str(m?.content, 800);
    if (!role || !content) continue;
    const last = history[history.length - 1];
    if (last && last.role === role) last.content += '\n' + content;
    else history.push({ role, content });
  }
  while (history.length && history[0].role === 'assistant') history.shift();
  const messages = [{ role: 'system', content: P.join('\n') }, ...history];
  const question = q || '이게 뭐예요? 메뉴판이면 하나씩 알려 주세요.';
  const last = messages[messages.length - 1];
  if (image) messages.push({ role: 'user', content: [{ type: 'text', text: question }, { type: 'image_url', image_url: { url: image } }] });
  else if (messages.length > 1 && last.role === 'user') last.content += '\n' + question;
  else messages.push({ role: 'user', content: question });

  const opts = { stream: true, maxTokens: image ? 900 : 600, temperature: 0.5, vision: !!image };
  const stray = strayFor(Object.keys(trip.world.langs));
  const alt = image ? env.VISION_FALLBACK : env.MODEL_FALLBACK;
  const retry = alt ? () => env.AI.run(alt, modelParams(alt, messages, opts)) : null;
  return new Response(relay(runModel(env, messages, opts), stray, retry), {
    headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' },
  });
}

// ---------- 통역 ----------
async function translate(request, env, meta) {
  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad' }, 400); }
  const text = str(body.text, 500);
  if (!text) return json({ error: 'empty' }, 400);
  const to = String(body.to || 'en');
  if (to !== 'ko' && !LANGS[to]) return json({ error: 'lang' }, 400);
  const why = await spend(env, meta.id, 'tr');
  if (why) return over(why);
  const gender = body.gender === 'm' ? '말하는 사람은 남자다. 성별로 형태가 바뀌는 말은 남성형으로 쓴다.'
    : body.gender === 'f' ? '말하는 사람은 여자다. 성별로 형태가 바뀌는 말은 여성형으로 쓴다.'
      : '말하는 사람의 성별은 모른다. 성별로 형태가 바뀌는 말은 되도록 피한다.';
  const trip = meta.trip;
  const tripLangs = trip ? Object.keys(trip.world.langs).map((k) => LANGS[k]?.name).filter(Boolean).join(', ') : '';
  let messages;
  let format;
  if (to === 'ko') {
    format = schema('to_korean', { type: 'object', properties: { ko: { type: 'string' }, src: { type: 'string' }, lang: { type: 'string' } }, required: ['ko', 'src', 'lang'] });
    messages = [
      {
        role: 'system',
        content:
          `너는 여행 통역사다. 현지 사람(점원, 식당 직원, 호텔 직원, 길 가는 사람)이 한국인 여행자에게 한 말을 한국어로 옮긴다. 원문은 ${tripLangs || '여러 언어'} 중 하나이거나 다른 언어일 수 있다. ` +
          '음성을 받아 적은 글이라 틀린 글자가 있을 수 있으니 여행 상황에 맞게 짐작해서 옮긴다. ko: 자연스러운 한국어 해요체. src: 원문을 맞춤법에 맞게 고친 것. lang: 원문 언어 이름을 한국어로. JSON만 출력한다.',
      },
      { role: 'user', content: text },
    ];
  } else {
    const L = LANGS[to];
    format = schema('to_local', { type: 'object', properties: { out: { type: 'string' }, say: { type: 'string' }, back: { type: 'string' } }, required: ['out', 'say', 'back'] });
    messages = [
      {
        role: 'system',
        content:
          `너는 여행 통역사다. 한국인 여행자가 한 말을 ${L.ai}로 옮긴다. 듣는 사람은 가게 점원, 식당 직원, 호텔 직원, 길 가는 사람이다. ` +
          '현지 사람이 실제로 쓰는 짧고 공손한 말로 옮기고, 낱말을 하나씩 옮기지 말고 뜻을 옮긴다. 가게나 식당에서는 점원이 한 번에 알아듣는 짧은 표현을 쓴다. ' +
          `${gender} 음성을 받아 적은 글이라 틀린 글자가 있을 수 있으니 여행 상황에 맞게 짐작한다. ` +
          'out: 옮긴 말. say: out을 한국 사람이 소리 내어 읽을 수 있게 한글로 적은 발음(현지 발음에 가깝게). back: out의 뜻을 다시 한국어로 짧게. JSON만 출력한다.',
      },
      { role: 'user', content: text },
    ];
  }
  const SCRIPT = { ja: /[぀-ヿ一-鿿]/, zh: /[一-鿿]/, 'zh-TW': /[一-鿿]/, 'zh-HK': /[一-鿿]/, th: /[฀-๿]/, el: /[Ͱ-Ͽ]/, mn: /[Ѐ-ӿ]/, ar: /[؀-ۿ]/, km: /[ក-៿]/, lo: /[຀-໿]/ };
  const valid = (r) => r && (to === 'ko' ? /[가-힣]/.test(r.ko || '') : (r.out && (!SCRIPT[to] || SCRIPT[to].test(r.out)) && !/[@#]/.test(r.out)));
  try {
    let r = parseJson(textOf(await runModel(env, messages, { stream: false, maxTokens: 400, temperature: 0.2, format })));
    if (!valid(r)) r = parseJson(textOf(await env.AI.run(env.MODEL, modelParams(env.MODEL, messages, { stream: false, maxTokens: 400, temperature: 0.2, format }))));
    if (!valid(r)) return json({ error: 'model' }, 502);
    const ko = strayFor(trip ? Object.keys(trip.world.langs) : []);
    const k = (s) => (ko ? tidy(s).replace(ko, '') : tidy(s));
    if (to === 'ko') return json({ ko: k(r.ko), src: tidy(r.src), lang: tidy(r.lang).slice(0, 20) });
    const say = tidy(r.say).replace(/[¿¡]/g, '').replace(strayFor([]), '');
    return json({ out: tidy(r.out), say: /[가-힣]/.test(say) ? say : '', back: tidy(r.back).replace(strayFor([]), '') });
  } catch (e) {
    return json({ error: isQuota(e) ? 'quota' : 'model' }, isQuota(e) ? 503 : 502);
  }
}

// ---------- 받아쓰기 (Whisper) ----------
const STT_MODEL = '@cf/openai/whisper-large-v3-turbo';
const GHOST = /^(시청해\s*주셔서\s*감사합니다|구독과\s*좋아요|좋아요와\s*구독|구독\s*부탁|자막\s*제공|MBC\s*뉴스|다음\s*영상에서\s*만나요|¡?gracias por ver|subtítulos|obrigad[oa] por assistir|thanks for watching|ご視聴ありがとうございました)[.!?\s]*$/i;
function runStt(env, input) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let running = 0;
    let launched = 0;
    let lastErr = null;
    const timers = [];
    const finish = (fn, v) => {
      if (settled) return;
      settled = true;
      timers.forEach(clearTimeout);
      fn(v);
    };
    const launch = () => {
      if (settled || launched >= 2) return;
      launched++;
      running++;
      env.AI.run(STT_MODEL, input).then(
        (v) => finish(resolve, v),
        (e) => {
          running--;
          lastErr = e;
          if (isQuota(e)) { finish(reject, e); return; }
          if (running === 0) { if (launched < 2) launch(); else finish(reject, e); }
        },
      );
    };
    timers.push(setTimeout(launch, 2500), setTimeout(() => finish(reject, lastErr || new Error('timeout')), 15000));
    launch();
  });
}
async function hear(request, env, meta) {
  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad' }, 400); }
  const audio = typeof body.audio === 'string' ? body.audio : '';
  if (audio.length < 100) return json({ error: 'empty' }, 400);
  if (audio.length > 1_500_000) return json({ error: 'long' }, 413);
  const why = await spend(env, meta.id, 'hear');
  if (why) return over(why);
  const lang = body.lang === 'ko' ? 'ko' : LANGS[body.lang]?.stt || null;
  const input = { audio, task: 'transcribe', vad_filter: true, condition_on_previous_text: false, hallucination_silence_threshold: 1 };
  if (lang) input.language = lang;
  try {
    const out = await runStt(env, input);
    const after = out?.transcription_info?.duration_after_vad;
    if (typeof after === 'number' && after < 0.2) return json({ text: '' });
    let text = String(out?.text || '').replace(/\s+/g, ' ').trim();
    if (lang === 'ko') text = text.replace(strayFor([]), '');
    if (!text.replace(/[\s.,!?¡¿~。、]/g, '') || GHOST.test(text)) return json({ text: '' });
    return json({ text: text.slice(0, 400), lang: out?.transcription_info?.language || lang || '' });
  } catch (e) {
    return json({ error: isQuota(e) ? 'quota' : 'stt' }, isQuota(e) ? 503 : 502);
  }
}

// ---------- 환율 (현지 돈 → 원) ----------
const ECB = new Set(['EUR', 'USD', 'JPY', 'GBP', 'CHF', 'CNY', 'HKD', 'THB', 'SGD', 'AUD', 'CAD', 'NZD', 'CZK', 'HUF', 'PLN', 'DKK', 'SEK', 'NOK', 'ISK', 'TRY', 'MXN', 'PHP', 'MYR', 'IDR', 'INR', 'BRL', 'ZAR', 'ILS', 'RON', 'BGN']);
async function rate(env, cur, force) {
  if (!/^[A-Z]{3}$/.test(cur) || cur === 'KRW') return json({ error: 'cur' }, 400);
  const key = `rate:${cur}`;
  let saved = null;
  try { saved = await env.KV.get(key, 'json'); } catch { saved = null; }
  if (saved && Date.now() - saved.at < (force ? 5 * 60000 : 3600000)) return json(saved);
  const get = (u) => fetch(u, { signal: AbortSignal.timeout(4000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  let fresh = null;
  if (ECB.has(cur)) {
    const a = await get(`https://api.frankfurter.dev/v1/latest?base=${cur}&symbols=KRW`);
    if (a?.rates?.KRW) fresh = { cur, krw: a.rates.KRW, date: a.date, src: '유럽중앙은행', at: Date.now() };
  }
  if (!fresh) {
    const b = await get(`https://open.er-api.com/v6/latest/${cur}`);
    if (b?.rates?.KRW) fresh = { cur, krw: b.rates.KRW, date: new Date(b.time_last_update_unix * 1000 || Date.now()).toISOString().slice(0, 10), src: 'ExchangeRate-API', at: Date.now() };
  }
  if (!fresh) return saved ? json(saved) : json({ error: 'rate' }, 502);
  fresh.name = CURRENCY_NAMES[cur] || cur;
  await env.KV.put(key, JSON.stringify(fresh), { expirationTtl: 7 * 86400 });
  return json(fresh);
}

// ---------- 라우터 ----------
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    const path = url.pathname;
    const method = request.method;
    try {
      if (path === '/api/version') return json({ build: Number(env.BUILD || 0) });
      if (await limited(env.API_LIMIT, request)) return json({ error: 'busy' }, 429);

      // 새 여행 만들기 (열쇠를 한 번만 돌려준다)
      if (path === '/api/new' && method === 'POST') {
        if (await limited(env.NEW_LIMIT, request)) return json({ error: 'busy' }, 429);
        const id = rnd(10);
        const key = rnd(24);
        const meta = { id, keyHash: await sha(key), createdAt: Date.now(), trip: null };
        await saveMeta(env, meta);
        return json({ id, key });
      }

      // 문의 남기기: 처리방침의 연락 창구. 180일 보관.
      if (path === '/api/contact' && method === 'POST') {
        if (await limited(env.NEW_LIMIT, request)) return json({ error: 'busy' }, 429);
        let body;
        try { body = await request.json(); } catch { return json({ error: 'bad' }, 400); }
        const text = str(body.text, 2000);
        if (text.length < 2) return json({ error: 'empty' }, 400);
        const item = { at: new Date().toISOString(), text, reply: str(body.reply, 120), trip: /^[a-z0-9]{10}$/.test(String(body.trip || '')) ? body.trip : '' };
        await env.KV.put(`contact:${item.at}:${rnd(6)}`, JSON.stringify(item), { expirationTtl: 180 * 86400 });
        return json({ ok: true });
      }

      const meta = await auth(request, env);
      if (!meta) return json({ error: 'trip' }, 401);

      if (path === '/api/trip' && method === 'GET') {
        return json({ trip: meta.trip, extra: await readExtra(env, meta.id), build: Number(env.BUILD || 0) });
      }
      if (path === '/api/trip' && method === 'PUT') {
        let body;
        try { body = await request.json(); } catch { return json({ error: 'bad' }, 400); }
        try {
          meta.trip = await buildTrip(env, body.draft || {});
        } catch (e) {
          return json({ error: String(e?.message || 'build') }, 400);
        }
        await saveMeta(env, meta);
        try { await pusher(env, meta.id).setMeets((await readExtra(env, meta.id)).meets, meta.trip.label, expiryFor(meta.trip) * 1000); } catch { /* 무시 */ }
        return json({ trip: meta.trip });
      }
      if (path === '/api/trip' && method === 'DELETE') {
        const keys = await env.KV.list({ prefix: `notes:${meta.id}:` });
        await Promise.all([
          env.KV.delete(`trip:${meta.id}`), env.KV.delete(`extra:${meta.id}`),
          ...keys.keys.map((k) => env.KV.delete(k.name)),
          pusher(env, meta.id).wipe().catch(() => null),
        ]);
        return json({ ok: true });
      }
      if (path === '/api/parse/ocr' && method === 'POST') return await ocr(request, env, meta);
      if (path === '/api/parse/plan' && method === 'POST') return await plan(request, env, meta);
      if (path === '/api/parse/make' && method === 'POST') return await make(request, env, meta);
      if (path === '/api/notes' && method === 'GET') return await notes(env, meta, Number(url.searchParams.get('n')));
      if (path === '/api/phrases' && method === 'GET') return await phrases(env, meta, String(url.searchParams.get('lang') || ''));
      if (path === '/api/extra' && method === 'PUT') {
        let body;
        try { body = await request.json(); } catch { return json({ error: 'bad' }, 400); }
        const merged = mergeExtra(await readExtra(env, meta.id), body.extra || {});
        await env.KV.put(`extra:${meta.id}`, JSON.stringify(merged), { expiration: expiryFor(meta.trip) });
        try { await pusher(env, meta.id).setMeets(merged.meets, meta.trip?.label || '집합', expiryFor(meta.trip) * 1000); } catch (e) { console.error('push plan', e?.message || e); }
        return json({ extra: merged });
      }
      if (path === '/api/ask' && method === 'POST') return await ask(request, env, meta);
      if (path === '/api/tr' && method === 'POST') return await translate(request, env, meta);
      if (path === '/api/hear' && method === 'POST') return await hear(request, env, meta);
      if (path === '/api/rate' && method === 'GET') return await rate(env, String(url.searchParams.get('cur') || '').toUpperCase(), url.searchParams.get('fresh') === '1');

      // 집합 알림
      const p = pusher(env, meta.id);
      if (path === '/api/push/key' && method === 'GET') return json({ key: await p.publicKey() });
      if (path.startsWith('/api/push/') && method === 'POST') {
        let body;
        try { body = await request.json(); } catch { return json({ error: 'bad' }, 400); }
        if (path === '/api/push/sub') {
          if (!okSub(body.sub, env.DEV === '1')) return json({ error: 'sub' }, 400);
          const n = await p.addSub(body.sub, null);
          await p.setMeets((await readExtra(env, meta.id)).meets, meta.trip?.label || '집합', expiryFor(meta.trip) * 1000);
          return json({ ok: true, devices: n });
        }
        if (path === '/api/push/unsub') { await p.removeSub(String(body.endpoint || '')); return json({ ok: true }); }
        if (path === '/api/push/test') {
          const r = await p.test(String(body.endpoint || ''));
          return json(r, r.status >= 200 && r.status < 300 ? 200 : 502);
        }
      }
      if (path === '/api/budget' && env.DEV === '1') return json(await env.BUDGET.get(env.BUDGET.idFromName('main')).status());
      return json({ error: 'not found' }, 404);
    } catch (e) {
      console.error('api error', e?.stack || e);
      return json({ error: 'server' }, 500);
    }
  },
};
