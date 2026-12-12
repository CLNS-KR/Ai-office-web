/**
 * AI 비서실 대시보드 설정.
 *
 * 아래 두 값만 채우면 됩니다. 비밀값(RELAY_SHARED_KEY, SESSION_SECRET 등)은
 * 절대 이 파일에 넣지 마세요. 이 파일은 공개 저장소에 그대로 올라갑니다.
 */
window.AI_OFFICE_CONFIG = {
  // Google Cloud Console > 사용자 인증 정보 > OAuth 웹 클라이언트 ID
  GOOGLE_CLIENT_ID: '778881067456-pdlab15qj9mt6negr24fntrdjcur3c2d.apps.googleusercontent.com',

  // Render에 배포한 릴레이 주소 (끝에 / 없이)
  RELAY_URL: 'https://ai-office-relay-0u8q.onrender.com',
};
