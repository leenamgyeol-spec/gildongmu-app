# 길동무

여행 일정(글이나 일정표 캡처)을 넣으면 그 일정에 맞춰 통역하고, 들르는 곳을 설명하고, 모일 시간을 10분 전에 알려 주는 여행 비서 웹앱.

- 주소: https://gildongmu-app.namgyeol.workers.dev
- Cloudflare Workers (정적 파일 + API), KV, Durable Object, Workers AI
- `src/worker.js` API, `src/push.js` 웹 푸시 알림, `src/budget.js` 하루 사용량 상한, `src/world.js` 나라별 언어·화폐·긴급 전화
- `public/` 화면 (빌드 없는 바닐라 JS)

로컬 실행: `npx wrangler dev --port 5660`
배포: `npx wrangler deploy`

## 규정
- 개인정보 처리방침 `public/privacy.html`, 이용약관 `public/terms.html`
- 문의는 KV `contact:` 키로 쌓임 (180일 보관): `npx wrangler kv key list --binding KV --prefix contact: --remote`
- 집합 장소 위치는 휴대폰에만 저장, 서버로 보내지 않음
