<p align="center"><img src="public/icon-180.png" width="72" alt=""></p>

<h1 align="center">길동무</h1>

<p align="center">일정표를 넣거나 같이 짜면, 그 여행에 맞춰 통역하고 모일 시간을 알려 주는 여행 비서</p>

<p align="center"><a href="https://gildongmu-app.namgyeol.workers.dev"><b>gildongmu-app.namgyeol.workers.dev</b></a> 에서 바로 써 볼 수 있어요. 가입은 없어요.</p>

<table>
<tr>
<td align="center"><img src="docs/make.png" width="200" alt="같이 일정 짜기"></td>
<td align="center"><img src="docs/today.png" width="200" alt="오늘 화면"></td>
<td align="center"><img src="docs/plan.png" width="200" alt="일정표"></td>
<td align="center"><img src="docs/talk.png" width="200" alt="통역"></td>
</tr>
<tr>
<td align="center">같이 일정 짜기</td>
<td align="center">오늘</td>
<td align="center">일정표</td>
<td align="center">통역</td>
</tr>
</table>

## 이런 앱이에요

여행사에서 받은 일정표 캡처를 올리거나, 일정 글을 붙여 넣거나, 어디로 며칠 갈지만 고르면 됩니다. 그다음부터는 날짜에 맞춰 알아서 바뀌어요.

| 탭 | 하는 일 |
| --- | --- |
| 오늘 | 오늘 가는 도시, 들르는 곳 설명, 그날의 공휴일과 날씨, 먹어 볼 것 |
| 일정 | 날짜별 한 장짜리 일정표. 줄을 누르면 그날로 |
| 통역 | 그 나라 말로 말하기·듣기, 자주 쓰는 말 (인터넷 없어도 보여요) |
| 물어보기 | 사진과 함께 묻기. 지금 일정과 대략 위치를 알고 대답해요 |
| 환율 | 그 나라 돈을 원으로 바로 계산, 1시간마다 새 환율 |
| 도움 | 긴급 전화, 영사콜센터, 잃어버렸을 때, 일정 고치기 |

- **집합·약속 알림.** 패키지 여행이면 '집합', 자유 여행이면 '약속'으로 바뀌고, 10분 전에 휴대폰으로 알려 줘요. 화면 맨 위 띠에 남은 시간이 계속 보여요.
- **같이 쓰기.** 초대 링크 하나로 같이 가는 사람 휴대폰에도 같은 일정과 알림이 들어가요.
- **나라에 맞춤.** 50여 개 나라의 말, 돈, 긴급 번호, 공휴일, 시차를 일정에서 알아서 골라요.
- **홈 화면에 추가.** 앱처럼 설치되고, 한 번 연 일정은 비행기 모드에서도 보여요.

## 개인정보

가입도 쿠키도 없어요. 여행마다 무작위 열쇠가 생기고, 서버에는 그 열쇠의 해시만 둡니다.

- 목소리, 질문 사진, 일정표 캡처는 처리한 뒤 바로 버려요.
- 집합 장소 위치는 그 휴대폰에만 저장돼요.
- 여행이 끝나고 60일이 지나면 서버의 정보가 모두 지워져요. '이 여행 지우기'를 누르면 바로 지워져요.

자세한 내용은 [개인정보 처리방침](https://gildongmu-app.namgyeol.workers.dev/privacy.html)과 [이용약관](https://gildongmu-app.namgyeol.workers.dev/terms.html)에 있어요.

## 만든 방법

빌드 도구 없이 Cloudflare Workers 하나로 돌아가요.

```
public/          화면 (바닐라 JS, 서비스 워커, 처리방침·약관)
src/worker.js    API: 일정 정리·짜기, 설명, 통역, 물어보기, 환율
src/push.js      웹 푸시 알림 (라이브러리 없이 RFC 8291 암호화 + VAPID)
src/budget.js    하루 사용량 상한
src/world.js     나라별 언어·화폐·긴급 전화
tools/icons.mjs  아이콘과 링크 미리보기 그림 생성
```

- **AI**: Workers AI의 Gemma 4 (26B). 일정 정리와 짜기는 JSON 스키마로 받고, 늦으면 같은 요청을 한 번 더 보내 먼저 온 답을 써요. 받아쓰기는 Whisper.
- **저장**: KV (일정, 설명), SQLite Durable Object (알림 예약, 사용량)
- **자료**: 날씨 Open-Meteo, 환율 유럽중앙은행(Frankfurter)·ExchangeRate-API, 공휴일 Nager.Date

### 직접 돌려 보기

```powershell
npm install -g wrangler
wrangler dev --port 5660
```

`.dev.vars`에 `DEV=1`을 넣으면 로컬에서도 알림 시험과 사용량 확인이 돼요. 배포는 `wrangler deploy`. 처음 배포할 때는 `wrangler.toml`의 KV id를 자기 것으로 바꿔 주세요.

## 문의

앱의 도움 탭에서 '문의 남기기'로 보내 주세요. 만든 사람: 이남결
