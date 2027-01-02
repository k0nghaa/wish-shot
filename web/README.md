# 웹 페이지

앱과 따로 배포하는 웹 페이지입니다. 이 문서가 웹의 규칙과 명령의 정본입니다. 앱 규칙은 [CLAUDE.md](../CLAUDE.md), 앱 절차는 [개발 가이드](../docs/development.md)를 봅니다.

| 페이지 | 폴더 | 작업 지시서 | 데이터 정본 |
| --- | --- | --- | --- |
| 취향 편지 맛보기(A/B 실험) | `tasteletter/` | [Phase 26](../docs/phases/phase-26-tasteletter-demo.md) | [트래킹 플랜](tasteletter-tracking-plan.md) |

---

## 규칙

| 항목 | 규칙 |
| --- | --- |
| 기술 | 바닐라 HTML, CSS, JS. 프레임워크, 빌드 도구, npm 패키지를 쓰지 않습니다. 외부 스크립트는 `public/vendor/`에 버전을 박아 둡니다 |
| 앱과의 경계 | 루트 `package.json`과 루트 `.gitignore`를 건드리지 않습니다(앱 지문 runtimeVersion이 바뀝니다). 웹의 제외 목록은 `tasteletter/.gitignore`에 둡니다. 루트 ESLint는 `web/**`를 검사하지 않습니다 |
| 문구 | 목업 문구(해요체)를 따릅니다. CLAUDE.md 규칙 4(앱의 단답형)의 예외입니다. 문구는 `public/content/copy.js`에만 둡니다 |
| 색 | `public/styles.css`의 CSS 변수(`:root`)로 둡니다. CLAUDE.md 규칙 5(앱 토큰)의 예외입니다 |
| 공개 저장소 | 이 저장소는 공개입니다. `content/creators.js`와 `images/creators/`(크리에이터 콘텐츠, 사진)는 커밋하지 않습니다. 가짜 데이터의 `creators.example.js`와 `images/example/`만 커밋합니다 |
| 사진 | 사진 정보(EXIF 등)를 지운 사진만 `public/images/creators/`에 둡니다. 원본은 저장소 밖에 둡니다. 한 장 100KB 이하, jpg, png, webp |
| 공개 값 | `public/config.js`에는 공개 값만 둡니다(PostHog 프로젝트 키와 주소, App Store 링크, 방침 주소, 스티비 폼 전송 주소). 비밀 값은 넣지 않습니다 |
| 문구 넣기 | 화면 문구와 콘텐츠는 `textContent`로 글자 그대로 넣습니다(`innerHTML` 금지). 문구 안의 `\n`은 CSS(`white-space: pre-line`)로 줄바꿈이 됩니다 |
| 실험 중 | 문구, 콘텐츠, 배정은 바꾸지 않고 버그만 고칩니다. 크리에이터 번호와 이유 번호는 다시 쓰지 않습니다 |

---

## 취향 편지 맛보기 (`tasteletter/`)

### 파일

| 파일 | 하는 일 |
| --- | --- |
| `public/index.html` | 두 화면(처음 화면, 버튼 누른 뒤 화면)의 틀. `<head>`의 스크립트가 화면을 그리기 전에 배정해 `<html data-variant>`에 적습니다 |
| `public/app.js` | 문구와 위시 그리기(B는 첫 위시를 첫 화면의 대표 위시로, 나머지를 특징 카드 아래 2열로), 화면 전환(`history.pushState`), 이벤트 보내기, PostHog 불러오기 |
| `public/styles.css` | 화면 모양. 배정된 구간만 보이게 합니다(`.only-a`, `.only-b`). 특징 카드는 A, B 공통입니다. 위시 사진은 세로 3:4 칸에 위쪽 기준으로 자릅니다(캡처 화면의 위쪽) |
| `public/config.js` | 공개 값 |
| `public/content/copy.js` | 화면 문구(`common`, `a`(특징 카드, A와 B 공통), `b`, `after`). 이유 선택지 번호가 이벤트 `reason` 값입니다 |
| `public/content/creators.js` | 크리에이터 번호, 제목, 소개(`subtitle`), 나머지 위시 제목(`moreTitle`), 위시 8개(사진, 이유, 브랜드, 상품 이름). 위시 아래에는 '브랜드 \| 상품 이름'으로 보이고 가격은 보여 주지 않습니다. 커밋하지 않습니다 |
| `public/content/creators.example.js` | 위와 같은 모양의 가짜 데이터 |
| `public/vendor/posthog-1.457.11.js` | posthog-js 1.457.11의 `dist/array.no-external.js`에서 마지막 줄(소스맵 주석)만 뺀 파일 |
| `public/_headers` | `X-Robots-Tag: noindex` |
| `scripts/check-content.mjs` | 배포 전 검사 |
| `scripts/deploy.sh` | 검사를 통과하면 Cloudflare Pages에 올립니다 |

### 동작

| 항목 | 동작 |
| --- | --- |
| 저장 | localStorage 키 `wishshot.tasteletter_2612` 하나에 `{variant, creator, ctaSent, reason, notified}`(`notified`는 출시 알림 등록을 마쳤는지. 이메일 주소는 저장하지 않습니다). 방문자 번호는 PostHog 키(`ph_<프로젝트 키>_posthog`)에 있습니다 |
| 배정 | 저장된 배정이 없으면 A와 B를 50:50으로 고르고, B면 크리에이터를 같은 확률로 고릅니다. 저장이 막힌 브라우저는 열 때마다 새로 배정합니다 |
| 미리보기 고정 | `?utm_source=friends&variant=B&creator=2`처럼 `utm_source`가 `friends`나 `test`일 때만 통합니다. 저장하지 않고, 저장된 배정과 보냄 표시도 건드리지 않습니다 |
| 동의 철회 | 저장된 크리에이터 번호가 `creators.js`에 없으면 남은 세트 중 번호가 가장 작은 것을 보여 주고, 이벤트에는 원래 번호를 보냅니다 |
| 이벤트 | `app.js`의 `track()` 하나로 보냅니다. `variant`, `creator`(B만), `$geoip_disable: true`를 붙이고 모두 즉시 보냅니다(`send_instantly`). `app_opened`는 `sendBeacon`. SDK 준비 전 이벤트는 메모리 대기열에 담습니다 |
| 키가 없을 때 | `config.js`의 PostHog 키나 주소가 비어 있으면 SDK를 불러오지 않고 이벤트도 보내지 않습니다 |
| 출시 알림 | 버튼 누른 뒤 화면의 하단 고정 버튼('출시 알림 받기')을 누르면 하단 시트(`#notify-sheet`)가 열립니다. 시트를 열면 기록을 하나 쌓아서 앱 안 브라우저의 뒤로 가기로 시트만 닫히고, 키보드가 올라오면 시트가 그 위로 올라갑니다. 시트 안 폼(`#email-form`)은 우리 HTML이고, 스티비의 스크립트와 CSS는 불러오지 않습니다. 제출할 때만 `config.js`의 `emailFormUrl`(스티비 "코드로 설치하기"의 form action)로 `email`과 `receiveMarketingMailAgreed=true`를 `fetch`로 보냅니다(쿠키, Referer 없음). 응답에 `@ERROR_MSG`가 없거나 "이미 구독 중인 이메일"이면 완료로 보고, 시트를 닫고 하단 버튼을 '신청이 완료되었어요'(누를 수 없음)로 바꿉니다. 등록을 마쳤다는 표시(`notified`)를 저장해 다시 방문해도 버튼이 완료 상태로 열립니다. 이메일 주소는 저장하지 않고 PostHog 이벤트도 남기지 않습니다. 스티비 폼 설정을 바꿔도 이 폼에는 반영되지 않으니, 동의 문구는 `copy.js`에서 고칩니다 |

### 로컬에서 보기

처음 한 번 예시 콘텐츠를 복사합니다.

```bash
cp web/tasteletter/public/content/creators.example.js web/tasteletter/public/content/creators.js
```

`web/tasteletter`에서 실행합니다(wrangler 기록 `.wrangler/`가 이 폴더에 생기고, 중첩 `.gitignore`가 제외합니다).

```bash
cd web/tasteletter
npx wrangler@4.171.1 pages dev public
```

- A와 B는 미리보기 고정으로 봅니다: `/?utm_source=test&variant=A`, `/?utm_source=test&variant=B&creator=1`
- 무작위 배정을 다시 받으려면 개발자 도구에서 localStorage의 `wishshot.tasteletter_2612`를 지웁니다.
- `config.js`에 키가 있어 로컬에서 본 이벤트도 실험 프로젝트로 갑니다. 판정은 `utm_source=meta`인 방문만 세므로 섞이지 않습니다.

### 검사

```bash
node web/tasteletter/scripts/check-content.mjs             # creators.js
node web/tasteletter/scripts/check-content.mjs --example   # creators.example.js
node web/tasteletter/scripts/check-content.mjs --deploy    # creators.js + config.js 공개 값(deploy.sh가 씀)
```

크리에이터가 하나 이상, 크리에이터 번호 중복 없음, 크리에이터마다 위시 8개, 빈 칸 없음(제목, 소개, 나머지 위시 제목, 이유, 브랜드, 상품 이름), 사진 파일이 public 안에 있고 100KB 이하, 사진 정보 없음, 이유 번호 중복 없음, 출시 알림 문구 빈 칸 없음을 봅니다. `--deploy`는 `config.js`의 값이 모두 있고 App Store 링크에 `ct=tasteletter_2612`가 있는지, `emailFormUrl`이 스티비 form action 모양인지도 봅니다.

### 배포 (사람)

준비: Cloudflare 계정에서 `npx wrangler@4.171.1 login`. 프로젝트는 처음 한 번 만듭니다.

```bash
npx wrangler@4.171.1 pages project create wishshot-letter-demo --production-branch main
```

| 대상 | 명령 | 주소 |
| --- | --- | --- |
| 미리 보기(실기기 확인) | `bash web/tasteletter/scripts/deploy.sh preview` | `preview.wishshot-letter-demo.pages.dev` |
| 운영 | `bash web/tasteletter/scripts/deploy.sh production` | `wishshot-letter-demo.pages.dev` |

- 검사(`--deploy`)를 통과해야 올라갑니다. 배포되는 폴더는 `web/tasteletter/public`뿐입니다.
- `deploy.sh`는 `--branch`를 꼭 넘깁니다. 빼면 지금 git 브랜치 이름으로 올라가 운영과 미리 보기가 섞입니다.
- 되돌리기는 Cloudflare 대시보드의 이전 배포에서 합니다.
