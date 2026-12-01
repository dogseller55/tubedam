#!/bin/sh
# shared/ 의 공통 파일을 크롬 확장과 안드로이드 웹앱으로 복사합니다.
set -e
cd "$(dirname "$0")/.."
for dest in extension/lib pwa/lib; do
  mkdir -p "$dest"
  cp shared/core.js shared/ui.js shared/ui.css "$dest/"
done
echo "공통 파일 복사 완료 → extension/lib, pwa/lib"
