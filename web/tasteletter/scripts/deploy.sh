#!/usr/bin/env bash
# 검사를 통과해야 Cloudflare Pages에 올립니다. 사람이 자기 컴퓨터에서 실행합니다(npx wrangler login 필요).
#
#   bash web/tasteletter/scripts/deploy.sh preview      # 미리 보기 주소(preview.wishshot-letter-demo.pages.dev)
#   bash web/tasteletter/scripts/deploy.sh production   # 운영 주소(wishshot-letter-demo.pages.dev)
set -euo pipefail

PROJECT=wishshot-letter-demo
WRANGLER=wrangler@4.171.1

case "${1:-}" in
  preview) BRANCH=preview ;;
  production) BRANCH=main ;; # 프로젝트의 운영 브랜치(만들 때 --production-branch main)
  *)
    echo "사용법: bash web/tasteletter/scripts/deploy.sh preview|production" >&2
    exit 1
    ;;
esac

# wrangler 기록(.wrangler/)이 web/tasteletter 안에 생기도록 이 폴더에서 실행합니다(중첩 .gitignore가 제외).
cd "$(dirname "$0")/.."

node scripts/check-content.mjs --deploy

# --branch를 꼭 넘깁니다. 빼면 지금 git 브랜치 이름으로 올라가 운영과 미리 보기가 섞입니다.
npx "$WRANGLER" pages deploy public --project-name "$PROJECT" --branch "$BRANCH" --commit-dirty=true
