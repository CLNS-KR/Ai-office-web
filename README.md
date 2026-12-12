# AI 비서실 대시보드 (ai-office-web)

피클 AI · 메타 뮤즈 · 나, 셋이서 쓰는 자동 회의 대시보드입니다.
정적 페이지라 GitHub Pages 에서 0원으로 돌아가고, 실제 대화는
[`ai-office-relay`](https://github.com/CLNS-KR/ai-office-relay) 가 중계합니다.

## 설정 (2개 값)

`config.js` 만 고치면 됩니다. **비밀값은 절대 넣지 마세요.**

```js
window.AI_OFFICE_CONFIG = {
  GOOGLE_CLIENT_ID: '1234567890-xxxx.apps.googleusercontent.com',
  RELAY_URL: 'https://ai-office-relay.onrender.com',
};
```

- `GOOGLE_CLIENT_ID` — Google Cloud Console → 사용자 인증 정보 → OAuth 클라이언트 ID(웹)
  - 승인된 JavaScript 원본에 `https://clns-kr.github.io` 를 넣어야 합니다.
- `RELAY_URL` — Render 에 올린 릴레이 주소 (끝에 `/` 없이)

## 화면

1. **비서실 지시** — 대상을 고르고 한 번 묻습니다. 25초마다 답을 확인하고, 화면에 올리는 즉시 확인 처리(`ack`)합니다.
2. **에이전트 채팅방** — 28초마다 전체 대화를 동기화합니다. 말풍선으로 읽고, `정리·되돌리기`는 화면에서만 합니다(서버 기록은 그대로).

### 말풍선 규칙

| 누구 | 위치 | 색 |
| --- | --- | --- |
| 나 | 오른쪽 | 노랑 `#FEE500` |
| 피클 AI | 왼쪽 | 민트 |
| 메타 뮤즈 | 왼쪽 | 연보라 |

- 1턴 머리말 `[자동 회의 n/m]` 은 떼고 주제 원문만 보여줍니다.
- 2턴 이후 중계문은 노란 말풍선 대신 가운데 한 줄 배지로 표시합니다.
  예: `🤝 회의 2/4 · 피클 AI에게 전달 중`

### 보내기 방식

입력창 위 토글에서 고릅니다.

- `💬 1회 질문` — 고른 대상(지시 탭에서 선택)에게 한 번 묻습니다.
- `🤝 자동 회의` — `4턴` / `6턴` / `8턴` 알약이 나타나고 기본은 `4턴`입니다.
  선택은 `sessionStorage` 에 남고, `meeting_turns` 로 전송됩니다.

## 보안

- 세션 토큰은 `sessionStorage` 에만 둡니다(탭을 닫으면 사라집니다).
- API 가 `401` 을 돌려주면 즉시 로그아웃 화면으로 돌아갑니다.
- 이 저장소는 공개입니다. `RELAY_SHARED_KEY` 같은 비밀값은 절대 여기 넣지 마세요.

## 미리보기

배포 전에도 화면을 확인할 수 있습니다.

- `?preview=login` — 로그인 화면
- `?preview=chat` — 채팅방(샘플 대화)

미리보기에서는 전송이 되지 않고, 상단에 `미리보기` 띠가 보입니다.

## 로컬 확인

```bash
python3 -m http.server 8000   # 이 폴더에서
# http://localhost:8000/?preview=chat
```

## 배포

`main` 브랜치 루트를 GitHub Pages 로 올리면 끝입니다.
`https://clns-kr.github.io/ai-office-web/`
