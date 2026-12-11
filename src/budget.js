// 하루 AI 사용량 상한. 계정의 Workers AI 무료 한도(하루 10,000 뉴런, 세계 표준시 자정에 다시 채워짐)를
// 개인용 길동무와 같이 쓰므로, 공개용은 DAY_CAP 까지만 쓰고 여행 하나는 TRIP_CAP 까지만 쓴다.
// 값은 대략의 뉴런 추정치다 (gemma-4: 입력 백만 토큰 0.1달러, 출력 0.3달러, 1,000뉴런 = 0.011달러).

import { DurableObject } from 'cloudflare:workers';

export const COST = {
  ask: 45, see: 60, tr: 6, hear: 12, ocr: 45, plan: 90, notes: 35, phrases: 30,
};

export class Budget extends DurableObject {
  async take(trip, kind, dayCap, tripCap) {
    const units = COST[kind] || 20;
    const day = new Date().toISOString().slice(0, 10);
    let s = (await this.ctx.storage.get('s')) || null;
    if (!s || s.day !== day) s = { day, total: 0, trips: {} };
    const used = s.trips[trip] || 0;
    if (s.total + units > dayCap) return { ok: false, why: 'day' };
    if (used + units > tripCap) return { ok: false, why: 'trip' };
    s.total += units;
    s.trips[trip] = used + units;
    await this.ctx.storage.put('s', s);
    return { ok: true };
  }

  async status() {
    const s = (await this.ctx.storage.get('s')) || null;
    return s ? { day: s.day, total: s.total, trips: Object.keys(s.trips).length } : null;
  }
}
