/**
 * 개인정보 안내(NFR-3) — 단일 소스.
 * - PRIVACY_NOTICE.summary: 등록 화면에서 첫 이미지 업로드 때 한 번 뜨는 짧은 요약(모달).
 * - PRIVACY_NOTICE.sections: 설정 화면에서 항목별로 보여 주는 자세한 안내.
 * - PRIVACY_SCREEN: 설정 > 개인정보 보호 화면(app/privacy). 섹션마다 요약 + '자세히 알아보기' 시트 본문(detail).
 * 내용은 docs/legal/privacy.html 과 정합해야 한다(Phase 10 불변식 6 — 방침 선행).
 * 내용을 바꿔 기존 사용자에게 요약을 다시 보여야 하면 register.tsx 의 PRIVACY_NOTICE_KEY 를 바꾼다.
 */

// 개인정보처리방침 게시 주소(docs/legal/privacy.html 의 GitHub Pages 게시본).
export const PRIVACY_POLICY_URL = 'https://k0nghaa.github.io/wish-shot/legal/privacy.html';

// 설정 > 개인정보 보호의 '자세히 알아보기' 시트 본문 겸 설정 화면 안내 본문(같은 문구를 두 곳이 쓴다).
const LINK_DETAIL =
  '등록 화면에서 AI 분석으로 제품명이 채워지면(저장하기 전에도) 제품명·브랜드와 캡처에서 알아낸 판매처(사이트 주소 또는 쇼핑몰 이름)로 판매처 링크를 찾습니다(Anthropic 웹 검색). 캡처에 주소가 보인 쇼핑몰에는 제품명이 그 쇼핑몰의 검색어로 전송됩니다.\n\n' +
  '링크를 넣기 전에 찾은 링크 주소와 그 쇼핑몰 주소를 악성 사이트 확인(Google Web Risk)에 보냅니다. 검색 결과 링크의 주소에는 제품명(브랜드 포함 가능)이 들어갈 수 있습니다. 사진·인식된 텍스트 원문·메모는 보내지 않습니다.';

const LOGIN_DETAIL =
  '로그인 없이 시작할 수 있고, 원하면 Apple·카카오로 로그인할 수 있습니다. 로그인하면 Apple·카카오의 사용자 고유 번호와 이메일(Apple에서 가린 경우 중계 주소), 닉네임을 저장합니다. 이름은 받지 않습니다. 이메일은 계정 식별, 중복 가입 방지, 서비스 운영 관련 중요 안내에 씁니다.\n\n' +
  '로그인하면 로그인 없이 담은 위시를 그 계정으로 옮깁니다. Apple·카카오의 로그인 토큰은 서버에 저장하지 않습니다.';

const DELETE_DETAIL =
  '설정 > 계정 삭제에서 언제든 삭제할 수 있습니다. 위시·사진·분석 기록·닉네임·로그인 정보·이메일을 지우고, Apple·카카오 로그인 연결도 끊습니다.\n\n' +
  '통계는 남습니다: 계정 식별자를 뗀 실패 기록 합계, 계정 식별자 없는 탈퇴 사유 횟수, 이미 수집된 사용 이벤트(분석 서비스의 사용자 프로필은 지움). 탈퇴 사유 ‘기타’에 입력한 글은 계정 식별자 없이 3년 보관합니다.';

const ANALYTICS_DETAIL =
  '품질 개선을 위해 앱 사용 정보(기능 사용 여부·상태값·소요 시간, 로그인 결과 등), 기기 기본 정보(모델·OS 버전·앱 버전·언어·시간대 설정), 계정 식별자가 수집되어 해외 분석 서비스(PostHog, 미국)로 이전·처리됩니다.';

const ERRORS_DETAIL =
  '오류 분석을 위해 오류·크래시 정보(오류 종류·발생 위치·앱 실행 상태), 기기 정보, 설치별 무작위 식별자가 해외 오류 수집 서비스(Sentry, 미국)로 이전·처리되며 최대 90일 보관됩니다.';

const EXCLUDED_DETAIL =
  '사용 통계·오류 수집 서비스는 사진·인식 텍스트·입력 내용 등 콘텐츠, 이메일·닉네임·탈퇴 사유, IP로 추정한 위치를 수집하지 않습니다. IP 주소는 전송 과정에서 전달되지만 저장하지 않습니다.';

export const PRIVACY_NOTICE = {
  title: '개인정보 안내',
  summary:
    '사진은 기기에서 글자를 읽고, 본인만 접근하는 비공개 저장소에 저장합니다.\n\n' +
    '자동 채움에는 인식된 글자(직접 고른 경우 제품 영역 사진)를, 이어지는 링크 찾기에는 제품명·브랜드·캡처에 보인 판매처를 외부 AI·검색 서비스로 보냅니다. 저장한 위시의 인식된 글자와 AI 결과는 정확도 개선을 위해 보관합니다.\n\n' +
    '사용 통계와 오류 정보는 해외 서비스로 보냅니다. 사진·입력 내용은 포함하지 않습니다.\n\n' +
    '자세한 내용은 설정 > 개인정보 안내에서 볼 수 있습니다.',
  sections: [
    {
      heading: '사진과 글자 인식',
      body: '이미지는 기기에서 OCR로 분석되고, 본인만 접근하는 비공개 저장소에만 저장됩니다.',
    },
    {
      heading: 'AI 자동 채움',
      body:
        'AI 정제(Anthropic)에는 인식된 텍스트만 전송됩니다. 텍스트가 부족하거나 ‘제품 영역으로 분석’을 누른 경우에는 직접 선택한 제품 영역만 ‘분석’을 누를 때 전송되며 저장하지 않습니다.\n\n' +
        '위시를 저장하면 그 위시의 인식된 텍스트와 AI 결과를 정확도 개선과 오류 분석을 위해 서버에 보관합니다. 저장하지 않은 분석은 기록하지 않습니다. 위시를 삭제하면 그 위시의 인식 텍스트와 AI 결과도 지웁니다.',
    },
    {
      heading: '링크 찾기',
      body: LINK_DETAIL,
    },
    {
      heading: '로그인',
      body: LOGIN_DETAIL,
    },
    {
      heading: '계정 삭제',
      body: DELETE_DETAIL,
    },
    {
      heading: '사용 통계',
      body: ANALYTICS_DETAIL,
    },
    {
      heading: '오류 수집',
      body: ERRORS_DETAIL,
    },
    {
      heading: '수집하지 않는 것',
      body: EXCLUDED_DETAIL,
    },
  ],
} as const;

export type PrivacySectionId =
  'ocr' | 'ai' | 'link' | 'login' | 'delete' | 'analytics' | 'errors' | 'excluded';

export type PrivacySection = {
  id: PrivacySectionId;
  heading: string;
  /** 카드에 보이는 핵심 요약. */
  summary: string;
  /** '자세히 알아보기' 시트 본문. 없으면 링크를 숨긴다. */
  detail?: string;
};

/** 설정 > 개인정보 보호 화면: 맨 위 요약 카드 + 묶음(섹션 이름 + 카드들). */
export const PRIVACY_SCREEN: {
  title: string;
  intro: string;
  groups: readonly { label: string; sections: readonly PrivacySection[] }[];
} = {
  title: '개인정보 보호',
  intro:
    '사진 속 글자는 기기에서 직접 읽으며, 사진은 본인만 볼 수 있는 비공개 저장소에 보관됩니다. 외부 서비스에는 기능에 필요한 정보만 보냅니다.',
  groups: [
    {
      label: '위시 담기',
      sections: [
        {
          id: 'ocr',
          heading: '사진과 글자 인식',
          summary:
            '사진 속 글자는 서버가 아닌 기기에서 직접 읽으며(OCR), 사진은 본인만 볼 수 있는 비공개 저장소에 보관됩니다.',
        },
        {
          id: 'ai',
          heading: 'AI 자동 채움',
          summary:
            '상품 정보를 채우기 위해 사진에서 읽은 글자를 AI 서비스(Anthropic)로 보냅니다. 직접 고른 경우에는 제품 영역 사진도 보냅니다.',
          detail:
            '읽은 글자가 부족하거나 ‘제품 영역으로 분석’을 선택한 경우에는 직접 고른 제품 영역만 ‘분석’을 누를 때 보내며, 이 영역은 저장하지 않습니다.\n\n' +
            '위시를 저장하면 그 위시에서 읽은 글자와 AI 결과를 정확도 개선과 오류 분석을 위해 서버에 보관합니다. 저장하지 않은 분석은 기록하지 않으며, 위시를 삭제하면 함께 삭제됩니다.',
        },
        {
          id: 'link',
          heading: '링크 찾기',
          summary:
            '제품명과 브랜드로 판매처 링크를 찾고(Anthropic 웹 검색, 캡처에 보인 쇼핑몰), 찾은 링크가 안전한지 Google로 확인합니다. 사진과 메모는 보내지 않습니다.',
          detail: LINK_DETAIL,
        },
      ],
    },
    {
      label: '계정',
      sections: [
        {
          id: 'login',
          heading: '로그인',
          summary:
            'Apple 또는 카카오로 로그인하면 사용자 고유 번호, 이메일, 닉네임을 저장합니다. 이름과 로그인 인증 정보(토큰)는 저장하지 않습니다.',
          detail: LOGIN_DETAIL,
        },
        {
          id: 'delete',
          heading: '계정 삭제',
          summary:
            '설정 > 계정 삭제에서 언제든지 삭제할 수 있으며, 위시·사진·기록·이메일 등 계정 정보를 모두 삭제합니다. 어떤 계정인지 알 수 없는 통계 일부는 남습니다.',
          detail: DELETE_DETAIL,
        },
      ],
    },
    {
      label: '품질 개선',
      sections: [
        {
          id: 'analytics',
          heading: '사용 통계',
          summary:
            '앱 사용 정보와 기기 정보를 계정 식별자와 함께 미국의 분석 서비스(PostHog)로 보냅니다.',
          detail: ANALYTICS_DETAIL,
        },
        {
          id: 'errors',
          heading: '오류 수집',
          summary:
            '오류·비정상 종료 정보와 기기 정보를 미국의 오류 수집 서비스(Sentry)로 보내며, 최대 90일간 보관합니다.',
          detail: ERRORS_DETAIL,
        },
        {
          id: 'excluded',
          heading: '통계·오류 수집에서 제외하는 정보',
          summary:
            '사용 통계와 오류 수집에는 사진, 입력한 내용, 이메일, 닉네임, IP로 추정한 위치를 보내지 않습니다.',
          detail: EXCLUDED_DETAIL,
        },
      ],
    },
  ],
};

/** 시트 라우트(app/privacy/[section])가 id 로 섹션을 찾는다. 없거나 본문이 없으면 null. */
export function findPrivacySection(id: string | undefined): PrivacySection | null {
  for (const group of PRIVACY_SCREEN.groups) {
    const found = group.sections.find((s) => s.id === id);
    if (found) return found.detail ? found : null;
  }
  return null;
}
