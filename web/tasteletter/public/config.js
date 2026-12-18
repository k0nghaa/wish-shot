// 공개 값만 둡니다(비밀 값 금지). 값이 비어 있으면 이벤트를 보내지 않고, 검사 스크립트가 배포를 막습니다.
window.TL_CONFIG = {
  // PostHog 실험용 프로젝트(앱과 다른 조직, 미국 지역). 프로젝트 키는 공개 값입니다
  posthogKey: 'phc_ogBunW7vRJ4EZbqYZBRSQMBqHkVnk6Rj6RYKNka5cFqX',
  posthogHost: 'https://us.i.posthog.com',
  // App Store 캠페인 링크. ct 값이 실험 이름입니다.
  appStoreUrl: 'https://apps.apple.com/app/apple-store/id6812149556?pt=129399010&ct=tasteletter_2612&mt=8',
  // 개인정보처리방침(docs/legal/privacy.html 게시 주소)
  privacyUrl: 'https://k0nghaa.github.io/wish-shot/legal/privacy.html',
  // 출시 알림 전송 주소. 스티비 주소록 → 구독 화면 → 구독 폼 → 코드로 설치하기의 <form action> 값입니다
  emailFormUrl: 'https://stibee.com/api/v1.0/lists/Sdc7oBts9jnv0Uan3BYWZMjkjRnHTg==/public/subscribers',
};
