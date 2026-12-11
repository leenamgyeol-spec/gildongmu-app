// 나라별 정보: 한국어 이름, 통역 언어, 화폐, 긴급 전화. 코드는 ISO 3166-1 두 글자.
// 긴급 전화는 널리 알려진 번호만 넣었다. 표에 없는 나라는 영사콜센터를 안내한다.

const EU112 = [['112', '긴급 전화 (경찰, 구급차, 소방)']];

export const COUNTRIES = {
  KR: { name: '한국', lang: null, cur: 'KRW' },
  PT: { name: '포르투갈', lang: 'pt', cur: 'EUR', sos: EU112 },
  ES: { name: '스페인', lang: 'es', cur: 'EUR', sos: EU112 },
  FR: { name: '프랑스', lang: 'fr', cur: 'EUR', sos: EU112 },
  IT: { name: '이탈리아', lang: 'it', cur: 'EUR', sos: EU112 },
  VA: { name: '바티칸', lang: 'it', cur: 'EUR', sos: EU112 },
  DE: { name: '독일', lang: 'de', cur: 'EUR', sos: EU112 },
  AT: { name: '오스트리아', lang: 'de', cur: 'EUR', sos: EU112 },
  CH: { name: '스위스', lang: 'de', cur: 'CHF', sos: EU112 },
  NL: { name: '네덜란드', lang: 'nl', cur: 'EUR', sos: EU112 },
  BE: { name: '벨기에', lang: 'fr', cur: 'EUR', sos: EU112 },
  LU: { name: '룩셈부르크', lang: 'fr', cur: 'EUR', sos: EU112 },
  GR: { name: '그리스', lang: 'el', cur: 'EUR', sos: EU112 },
  CZ: { name: '체코', lang: 'cs', cur: 'CZK', sos: EU112 },
  HU: { name: '헝가리', lang: 'hu', cur: 'HUF', sos: EU112 },
  PL: { name: '폴란드', lang: 'pl', cur: 'PLN', sos: EU112 },
  HR: { name: '크로아티아', lang: 'hr', cur: 'EUR', sos: EU112 },
  SI: { name: '슬로베니아', lang: 'sl', cur: 'EUR', sos: EU112 },
  SK: { name: '슬로바키아', lang: 'sk', cur: 'EUR', sos: EU112 },
  IE: { name: '아일랜드', lang: 'en', cur: 'EUR', sos: EU112 },
  DK: { name: '덴마크', lang: 'da', cur: 'DKK', sos: EU112 },
  SE: { name: '스웨덴', lang: 'sv', cur: 'SEK', sos: EU112 },
  NO: { name: '노르웨이', lang: 'no', cur: 'NOK', sos: EU112 },
  FI: { name: '핀란드', lang: 'fi', cur: 'EUR', sos: EU112 },
  IS: { name: '아이슬란드', lang: 'is', cur: 'ISK', sos: EU112 },
  TR: { name: '튀르키예', lang: 'tr', cur: 'TRY', sos: EU112 },
  GB: { name: '영국', lang: 'en', cur: 'GBP', sos: [['999', '경찰, 구급차, 소방'], ['112', '휴대폰으로도 연결']] },
  US: { name: '미국', lang: 'en', cur: 'USD', sos: [['911', '경찰, 구급차, 소방']] },
  GU: { name: '괌', lang: 'en', cur: 'USD', sos: [['911', '경찰, 구급차, 소방']] },
  MP: { name: '사이판', lang: 'en', cur: 'USD', sos: [['911', '경찰, 구급차, 소방']] },
  CA: { name: '캐나다', lang: 'en', cur: 'CAD', sos: [['911', '경찰, 구급차, 소방']] },
  MX: { name: '멕시코', lang: 'es', cur: 'MXN', sos: [['911', '긴급 전화']] },
  JP: { name: '일본', lang: 'ja', cur: 'JPY', sos: [['110', '경찰'], ['119', '구급차, 소방']] },
  CN: { name: '중국', lang: 'zh', cur: 'CNY', sos: [['110', '경찰'], ['120', '구급차'], ['119', '소방']] },
  TW: { name: '대만', lang: 'zh-TW', cur: 'TWD', sos: [['110', '경찰'], ['119', '구급차, 소방']] },
  HK: { name: '홍콩', lang: 'zh-HK', cur: 'HKD', sos: [['999', '경찰, 구급차, 소방']] },
  MO: { name: '마카오', lang: 'zh-HK', cur: 'MOP', sos: [['999', '경찰, 구급차, 소방']] },
  TH: { name: '태국', lang: 'th', cur: 'THB', sos: [['191', '경찰'], ['1669', '구급차'], ['1155', '관광 경찰 (영어 가능)']] },
  VN: { name: '베트남', lang: 'vi', cur: 'VND', sos: [['113', '경찰'], ['115', '구급차'], ['114', '소방']] },
  PH: { name: '필리핀', lang: 'en', cur: 'PHP', sos: [['911', '긴급 전화']] },
  SG: { name: '싱가포르', lang: 'en', cur: 'SGD', sos: [['999', '경찰'], ['995', '구급차, 소방']] },
  MY: { name: '말레이시아', lang: 'ms', cur: 'MYR', sos: [['999', '긴급 전화']] },
  ID: { name: '인도네시아', lang: 'id', cur: 'IDR', sos: [['112', '긴급 전화'], ['110', '경찰']] },
  KH: { name: '캄보디아', lang: 'km', cur: 'USD', sos: [['117', '경찰'], ['119', '구급차']] },
  LA: { name: '라오스', lang: 'lo', cur: 'LAK', sos: [['1191', '경찰'], ['1195', '구급차']] },
  MN: { name: '몽골', lang: 'mn', cur: 'MNT', sos: [['102', '경찰'], ['103', '구급차']] },
  IN: { name: '인도', lang: 'en', cur: 'INR', sos: [['112', '긴급 전화']] },
  AU: { name: '호주', lang: 'en', cur: 'AUD', sos: [['000', '경찰, 구급차, 소방']] },
  NZ: { name: '뉴질랜드', lang: 'en', cur: 'NZD', sos: [['111', '경찰, 구급차, 소방']] },
  AE: { name: '아랍에미리트', lang: 'en', cur: 'AED', sos: [['999', '경찰'], ['998', '구급차']] },
  EG: { name: '이집트', lang: 'ar', cur: 'EGP', sos: [['122', '경찰'], ['123', '구급차']] },
  MA: { name: '모로코', lang: 'fr', cur: 'MAD', sos: [['19', '경찰'], ['15', '구급차']] },
};

// 통역 언어: 화면 이름, 기기 목소리, AI에게 줄 설명, 받아쓰기(Whisper) 언어 코드
export const LANGS = {
  es: { name: '스페인어', voice: 'es-ES', ai: '스페인어', stt: 'es' },
  pt: { name: '포르투갈어', voice: 'pt-PT', ai: '포르투갈(유럽) 포르투갈어. 브라질식 표현은 쓰지 않는다', stt: 'pt' },
  fr: { name: '프랑스어', voice: 'fr-FR', ai: '프랑스어', stt: 'fr' },
  it: { name: '이탈리아어', voice: 'it-IT', ai: '이탈리아어', stt: 'it' },
  de: { name: '독일어', voice: 'de-DE', ai: '독일어', stt: 'de' },
  nl: { name: '네덜란드어', voice: 'nl-NL', ai: '네덜란드어', stt: 'nl' },
  el: { name: '그리스어', voice: 'el-GR', ai: '그리스어', stt: 'el' },
  cs: { name: '체코어', voice: 'cs-CZ', ai: '체코어', stt: 'cs' },
  hu: { name: '헝가리어', voice: 'hu-HU', ai: '헝가리어', stt: 'hu' },
  pl: { name: '폴란드어', voice: 'pl-PL', ai: '폴란드어', stt: 'pl' },
  hr: { name: '크로아티아어', voice: 'hr-HR', ai: '크로아티아어', stt: 'hr' },
  sl: { name: '슬로베니아어', voice: 'sl-SI', ai: '슬로베니아어', stt: 'sl' },
  sk: { name: '슬로바키아어', voice: 'sk-SK', ai: '슬로바키아어', stt: 'sk' },
  da: { name: '덴마크어', voice: 'da-DK', ai: '덴마크어', stt: 'da' },
  sv: { name: '스웨덴어', voice: 'sv-SE', ai: '스웨덴어', stt: 'sv' },
  no: { name: '노르웨이어', voice: 'nb-NO', ai: '노르웨이어(보크몰)', stt: 'no' },
  fi: { name: '핀란드어', voice: 'fi-FI', ai: '핀란드어', stt: 'fi' },
  is: { name: '아이슬란드어', voice: 'is-IS', ai: '아이슬란드어', stt: 'is' },
  tr: { name: '튀르키예어', voice: 'tr-TR', ai: '튀르키예어', stt: 'tr' },
  en: { name: '영어', voice: 'en-US', ai: '쉬운 영어', stt: 'en' },
  ja: { name: '일본어', voice: 'ja-JP', ai: '일본어 (정중한 말, 히라가나와 한자)', stt: 'ja' },
  zh: { name: '중국어', voice: 'zh-CN', ai: '중국 본토 중국어 (간체자)', stt: 'zh' },
  'zh-TW': { name: '중국어 (대만)', voice: 'zh-TW', ai: '대만 중국어 (번체자)', stt: 'zh' },
  'zh-HK': { name: '중국어 (홍콩)', voice: 'zh-HK', ai: '홍콩에서 쓰는 중국어 (번체자, 광둥어 말투)', stt: 'zh' },
  th: { name: '태국어', voice: 'th-TH', ai: '태국어', stt: 'th' },
  vi: { name: '베트남어', voice: 'vi-VN', ai: '베트남어', stt: 'vi' },
  id: { name: '인도네시아어', voice: 'id-ID', ai: '인도네시아어', stt: 'id' },
  ms: { name: '말레이어', voice: 'ms-MY', ai: '말레이어', stt: 'ms' },
  km: { name: '크메르어', voice: 'km-KH', ai: '캄보디아 크메르어', stt: 'km' },
  lo: { name: '라오어', voice: 'lo-LA', ai: '라오어', stt: 'lo' },
  mn: { name: '몽골어', voice: 'mn-MN', ai: '몽골어 (키릴 문자)', stt: 'mn' },
  ar: { name: '아랍어', voice: 'ar-EG', ai: '아랍어', stt: 'ar' },
};

export const CURRENCY_NAMES = {
  EUR: '유로', USD: '달러', JPY: '엔', CNY: '위안', TWD: '대만 달러', HKD: '홍콩 달러', MOP: '파타카', GBP: '파운드',
  CHF: '스위스 프랑', CZK: '코루나', HUF: '포린트', PLN: '즈워티', DKK: '덴마크 크로네', SEK: '스웨덴 크로나',
  NOK: '노르웨이 크로네', ISK: '아이슬란드 크로나', TRY: '리라', CAD: '캐나다 달러', MXN: '멕시코 페소', THB: '바트',
  VND: '동', PHP: '페소', SGD: '싱가포르 달러', MYR: '링깃', IDR: '루피아', LAK: '킵', MNT: '투그릭', INR: '루피',
  AUD: '호주 달러', NZD: '뉴질랜드 달러', AED: '디르함', EGP: '이집트 파운드', MAD: '모로코 디르함',
};

// 통역할 때 원문에 나와도 되는 문자 (이 밖의 한자·가나·키릴·태국 문자는 한국어 대답에 섞여 든 것으로 보고 뺀다)
export function strayFor(langs) {
  const keep = new Set();
  for (const l of langs) {
    if (l === 'ja') { keep.add('kana'); keep.add('han'); }
    if (l && l.startsWith('zh')) keep.add('han');
    if (l === 'th') keep.add('thai');
    if (l === 'mn') keep.add('cyr');
  }
  const parts = [];
  if (!keep.has('kana')) parts.push('぀-ヿ');
  if (!keep.has('han')) parts.push('㐀-䶿一-鿿');
  if (!keep.has('cyr')) parts.push('Ѐ-ӿ');
  if (!keep.has('thai')) parts.push('฀-๿');
  return parts.length ? new RegExp(`[${parts.join('')}]`, 'g') : null;
}

// 한 여행에 들어가는 나라 정보만 골라서 화면에 넘긴다
export function worldFor(codes) {
  const countries = {};
  const langs = {};
  for (const c of codes) {
    const info = COUNTRIES[c];
    if (!info) { countries[c] = { name: c, lang: 'en', cur: '', sos: null }; continue; }
    countries[c] = { name: info.name, lang: info.lang, cur: info.cur, sos: info.sos || null };
    if (info.lang && LANGS[info.lang]) langs[info.lang] = { name: LANGS[info.lang].name, voice: c === 'GB' ? 'en-GB' : c === 'AU' ? 'en-AU' : c === 'MX' ? 'es-MX' : LANGS[info.lang].voice };
  }
  langs.en = langs.en || { name: LANGS.en.name, voice: LANGS.en.voice };
  return { countries, langs };
}
