// 집합 알림: 웹 푸시(RFC 8291 aes128gcm 암호화 + RFC 8292 VAPID)를 라이브러리 없이 보낸다.
// 알림 구독, 집합 시간, 보낸 기록은 Durable Object 하나(Pusher)에 두고, 집합 10분 전에 알람이 울리게 한다.
// (KV는 지역마다 늦게 맞춰질 수 있어서 같은 알림이 두 번 가거나 빠질 수 있다. 그래서 여기는 DO를 쓴다.)

import { DurableObject } from 'cloudflare:workers';

export const LEAD = 10 * 60000; // 집합 몇 분 전에 알릴지
const te = new TextEncoder();

export function b64u(buf) {
  const a = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function unb64u(str) {
  let s = String(str).replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}
function cat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
async function hkdf(salt, ikm, info, len) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, len * 8));
}

// RFC 8291: 받는 쪽 공개키(p256dh)와 auth 로 내용을 암호화한다
export async function encryptPush(sub, text) {
  const uaPub = unb64u(sub.keys.p256dh);
  const auth = unb64u(sub.keys.auth);
  const as = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', as.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, as.privateKey, 256));
  const ikm = await hkdf(auth, shared, cat(te.encode('WebPush: info\0'), uaPub, asPub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, cat(te.encode(text), new Uint8Array([2]))));
  const rs = new Uint8Array(4);
  new DataView(rs.buffer).setUint32(0, 4096);
  return cat(salt, rs, new Uint8Array([asPub.length]), asPub, ct);
}

// RFC 8292: 푸시 서버에 우리가 누구인지 서명해서 알린다
async function vapidHeader(endpoint, keys, subject) {
  const head = b64u(te.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64u(te.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
  const priv = await crypto.subtle.importKey('jwk', keys.priv, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, priv, te.encode(`${head}.${body}`));
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${keys.pub}`;
}

export async function sendPush(sub, payload, keys, ttl, subject) {
  const body = await encryptPush(sub, JSON.stringify(payload));
  const r = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await vapidHeader(sub.endpoint, keys, subject),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(Math.max(60, Math.round(ttl))),
      Urgency: 'high',
    },
    body,
  });
  const reason = r.status >= 400 ? (await r.text().catch(() => '')).slice(0, 200) : '';
  if (reason || r.status >= 400) console.error('push', r.status, new URL(sub.endpoint).host, reason);
  return { status: r.status, reason };
}

const hostOf = (endpoint) => { try { return new URL(endpoint).host; } catch { return '?'; } };
const tailOf = (endpoint) => String(endpoint).slice(-10);

function hmIn(ms, tz) {
  const f = (z) => new Intl.DateTimeFormat('en-GB', { timeZone: z, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));
  try { return f(tz); } catch { return f('Europe/Madrid'); }
}

export function meetPayload(m, now, label = '집합') {
  const left = Math.max(1, Math.round((m.at - now) / 60000));
  return {
    title: `${label} ${left}분 전`,
    body: `${hmIn(m.at, m.tz || 'Europe/Madrid')} ${m.place || `${label} 장소`}${m.note ? `, ${m.note}` : ''}`,
    tag: `meet-${m.id}`,
  };
}

// 알려진 푸시 서버 주소만 받는다 (애플, 구글, 모질라, 마이크로소프트). 로컬 시험 때만 127.0.0.1 허용.
export function okSub(sub, dev) {
  if (!sub || typeof sub.endpoint !== 'string' || sub.endpoint.length > 1000) return false;
  let u;
  try { u = new URL(sub.endpoint); } catch { return false; }
  const local = dev && (u.hostname === '127.0.0.1' || u.hostname === 'localhost');
  if (!local && (u.protocol !== 'https:' || !/(^|\.)(push\.apple\.com|googleapis\.com|mozilla\.com|windows\.com)$/.test(u.hostname))) return false;
  try {
    return unb64u(sub.keys?.p256dh || '').length === 65 && unb64u(sub.keys?.auth || '').length === 16;
  } catch {
    return false;
  }
}

const sentKey = (m) => `${m.id}@${m.at}`;

export class Pusher extends DurableObject {
  subject() {
    return this.env.PUSH_SUBJECT || 'https://gildongmu-app.namgyeol.workers.dev';
  }

  async keys() {
    let k = await this.ctx.storage.get('vapid');
    if (!k) {
      const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
      k = { priv: await crypto.subtle.exportKey('jwk', kp.privateKey), pub: b64u(await crypto.subtle.exportKey('raw', kp.publicKey)) };
      await this.ctx.storage.put('vapid', k);
    }
    return k;
  }

  async publicKey() {
    return (await this.keys()).pub;
  }

  // 무슨 일이 있었는지 최근 40개를 남긴다 (알림이 안 올 때 어디서 끊겼는지 보려고)
  // 공개판은 진단 기록을 남기지 않는다 (처리방침에 적은 것만 저장)
  async note() {}

  async addSub(sub, client) {
    const subs = ((await this.ctx.storage.get('subs')) || []).filter((s) => s.endpoint !== sub.endpoint);
    subs.push({ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth }, at: Date.now(), client: client || null });
    await this.ctx.storage.put('subs', subs.slice(-12));
    await this.note({ ev: 'sub', host: hostOf(sub.endpoint), tail: tailOf(sub.endpoint), client: client || null });
    return subs.length;
  }

  async removeSub(endpoint, why = 'unsub') {
    const subs = ((await this.ctx.storage.get('subs')) || []).filter((s) => s.endpoint !== endpoint);
    await this.ctx.storage.put('subs', subs);
    await this.note({ ev: why, host: hostOf(endpoint), tail: tailOf(endpoint) });
    return subs.length;
  }

  async report(info) {
    await this.note({ ev: 'report', info });
  }

  async diag() {
    const subs = (await this.ctx.storage.get('subs')) || [];
    return {
      subs: subs.map((s) => ({ host: hostOf(s.endpoint), tail: tailOf(s.endpoint), at: s.at, client: s.client || null })),
      log: (await this.ctx.storage.get('log')) || [],
      alarm: await this.ctx.storage.getAlarm(),
      meets: ((await this.ctx.storage.get('meets')) || []).length,
    };
  }

  // 등록된 모든 기기에 시험 알림을 보내고 푸시 서버 대답을 그대로 돌려준다
  async pingAll() {
    const subs = (await this.ctx.storage.get('subs')) || [];
    const keys = await this.keys();
    const out = [];
    for (const s of subs) {
      let r;
      try {
        r = await sendPush(s, { title: '길동무 알림 시험', body: '10분 전에 이렇게 알림이 와요.', tag: 'test' }, keys, 300, this.subject());
      } catch (e) {
        r = { status: 0, reason: String(e?.message || e).slice(0, 200) };
      }
      out.push({ host: hostOf(s.endpoint), tail: tailOf(s.endpoint), ...r });
      await this.note({ ev: 'ping', host: hostOf(s.endpoint), tail: tailOf(s.endpoint), ...r });
    }
    return out;
  }

  async setMeets(meets, label, expireAt) {
    if (label) await this.ctx.storage.put('label', label);
    if (expireAt) await this.ctx.storage.put('expireAt', expireAt);
    const keep = (Array.isArray(meets) ? meets : [])
      .filter((m) => m && !m.deleted && !m.done && Number.isFinite(m.at))
      .map((m) => ({ id: String(m.id), at: m.at, tz: m.tz || '', place: m.place || '', note: m.note || '' }));
    await this.ctx.storage.put('meets', keep);
    await this.plan();
    return keep.length;
  }

  // 다음에 알릴 집합의 10분 전으로 알람을 맞춘다
  async plan() {
    const meets = (await this.ctx.storage.get('meets')) || [];
    const sent = (await this.ctx.storage.get('sent')) || {};
    const now = Date.now();
    let next = null;
    for (const m of meets) {
      if (m.at <= now || sent[sentKey(m)]) continue;
      const t = Math.max(now, m.at - LEAD);
      if (next == null || t < next) next = t;
    }
    const expireAt = await this.ctx.storage.get('expireAt');
    if (next == null && expireAt) next = expireAt;
    if (next == null) await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(next);
    return next;
  }

  async alarm() {
    const now = Date.now();
    const expireAt = await this.ctx.storage.get('expireAt');
    if (expireAt && now >= expireAt) { await this.ctx.storage.deleteAll(); return; }
    const meets = (await this.ctx.storage.get('meets')) || [];
    const sent = (await this.ctx.storage.get('sent')) || {};
    let subs = (await this.ctx.storage.get('subs')) || [];
    const due = meets.filter((m) => m.at > now && m.at - LEAD <= now + 5000 && !sent[sentKey(m)]);
    if (due.length && subs.length) {
      const keys = await this.keys();
      const label = (await this.ctx.storage.get('label')) || '집합';
      const gone = new Set();
      for (const m of due) {
        const payload = meetPayload(m, now, label);
        for (const s of subs) {
          try {
            const r = await sendPush(s, payload, keys, (m.at - now) / 1000, this.subject());
            await this.note({ ev: 'meet', id: m.id, host: hostOf(s.endpoint), tail: tailOf(s.endpoint), ...r });
            if (r.status === 404 || r.status === 410) gone.add(s.endpoint);
          } catch (e) {
            console.error('push failed', e?.message || e);
            await this.note({ ev: 'meet', id: m.id, host: hostOf(s.endpoint), status: 0, reason: String(e?.message || e).slice(0, 200) });
          }
        }
      }
      if (gone.size) {
        subs = subs.filter((s) => !gone.has(s.endpoint));
        await this.ctx.storage.put('subs', subs);
      }
    }
    for (const m of due) sent[sentKey(m)] = now;
    for (const k of Object.keys(sent)) if (now - sent[k] > 3 * 86400000) delete sent[k];
    await this.ctx.storage.put('sent', sent);
    await this.plan();
  }

  async test(endpoint) {
    const subs = (await this.ctx.storage.get('subs')) || [];
    const s = subs.find((x) => x.endpoint === endpoint);
    if (!s) {
      await this.note({ ev: 'test', host: hostOf(endpoint), tail: tailOf(endpoint), status: 0, reason: 'no such subscription on server' });
      return { status: 0, reason: 'nosub' };
    }
    let r;
    try {
      const label = (await this.ctx.storage.get('label')) || '집합';
      r = await sendPush(s, { title: '길동무 알림 시험', body: `${label} 10분 전에 이렇게 알림이 와요.`, tag: 'test' }, await this.keys(), 300, this.subject());
    } catch (e) {
      r = { status: 0, reason: String(e?.message || e).slice(0, 200) };
    }
    await this.note({ ev: 'test', host: hostOf(endpoint), tail: tailOf(endpoint), ...r });
    if (r.status === 404 || r.status === 410) await this.removeSub(endpoint, 'gone');
    return r;
  }

  // 여행을 지우면 이 여행의 구독, 집합, 기록, 알람을 모두 지운다
  async wipe() {
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    return true;
  }

  async status() {
    return {
      subs: ((await this.ctx.storage.get('subs')) || []).length,
      meets: ((await this.ctx.storage.get('meets')) || []).length,
      alarm: await this.ctx.storage.getAlarm(),
    };
  }
}
