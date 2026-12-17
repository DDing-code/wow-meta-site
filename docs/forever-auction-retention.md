# 한국 포에버 경매장 시간봉 보존

사이트의 `/forever/auction`은 `auction-data/forever-auction-kr.json`을 읽는다.
전체 시간봉이 누적되어 GitHub 단일 파일 제한으로 게시가 거절된 문제를 막기 위해,
이 파일에는 최신 공식 관측이 속한 정각을 포함한 최근 **168시간**의 시간봉만 남긴다.
실행 시각이 아니라 네 시장의 `snapshotAt` 최댓값을 기준으로 하므로 동결 자료를
재실행해도 결과가 같고, 오래 거래되지 않은 품목의 시간봉이 무한히 남지 않는다.
관측 공백을 채우지 않는다. 네 시장, 전체 품목, 이름·출처·매물 여부·수량,
마지막 관측 시각과 전체 일봉/OHLC는 그대로 보존한다. 시간봉이 모두 지난 품목도
검색과 일봉에서 마지막 확인 가격을 볼 수 있다.

## 기존 전체 이력 읽기

변경 직전 전체 이력은 아래 고정 커밋에 보존되어 있다.

- SHA: `93aae7e46fc57c17162c303b337a4168241c962b`
- [전체 JSON 원본](https://raw.githubusercontent.com/DDing-code/wow-meta-site/93aae7e46fc57c17162c303b337a4168241c962b/forever-auction-kr.json)
- [커밋](https://github.com/DDing-code/wow-meta-site/commit/93aae7e46fc57c17162c303b337a4168241c962b)
- 수집 시각: `2026-12-15T17:05:48.755Z` (12월 16일 02:05 KST)
- SHA-256: `2888391985b200e48ec8d9f62c027ec50a4c27fc6c29db0df71b77c06aeed542`

수정은 코드 작업 브랜치에만 준비한다. 데이터 브랜치는 기존 커밋 위에 일반
커밋을 추가하는 방식이며 강제 푸시·이력 삭제·orphan 브랜치로 교체하지 않는다.
이후 보존 구간 밖으로 이동하는 시간봉도 `auction-data`의 과거 커밋에 남는다.
특정 시점의 전체 자료는 해당 커밋 SHA의 원본 JSON으로 읽는다.

## 실제 자료 재현

위 원본을 저장한 뒤 저장소 루트에서 다음을 실행한다. 출력 파일은 선택 사항이며
큰 원본과 결과 JSON은 소스 브랜치에 커밋하지 않는다.

```sh
node scripts/replay-forever-auction-retention.cjs /tmp/forever-auction-frozen.json /tmp/forever-auction-compacted.json
node scripts/lib/auction-retention.cjs /tmp/forever-auction-compacted.json
```

| 시간봉 보존 | UTF-8 JSON 바이트 (마지막 개행 포함) | 시간봉 수 |
| --- | ---: | ---: |
| 원본 | 102,768,400 | 전체 |
| 3일 | 47,431,003 | 80,394 |
| **7일** | **55,264,416** | **172,171** |
| 14일 | 75,066,324 | 404,683 |

7일 결과는 약 52.7 MiB로 80 MiB 가드까지 28,621,664바이트 여유가 있다.
시장별 품목 수는 110: 7,055 / 111: 5,917 / 113: 6,844 / 114: 4,967
(합계 24,783개)로 동일하다. 재현 도구는 모든 품목의 시간봉 외 필드를 깊은 비교하고,
남은 시간봉이 원본의 해당 관측과 일치하는지 확인한다.

일봉과 품목은 계속 늘어나므로 80 MiB는 영구 용량 보장이 아니라 명시적 실패 경계다.
초과 시 기존 파일 교체 전에 중단하고, 워크플로에서도 git add/commit/push 전에
같은 제한을 다시 확인한다. 이후 한계에 가까워지면 이력을 보존한 분할 저장과
소비 화면 변경을 별도 검토한다. 제한을 올려 GitHub의 100 MiB까지 채우지 않는다.

## 검증

```sh
node --test scripts/update-forever-auction-kr.test.cjs scripts/auction-retention.test.cjs
AUCTION_REPLAY_FILE=/tmp/forever-auction-compacted.json CI=true npm test -- --watchAll=false --runInBand --runTestsByPath src/components/forever/AuctionChart.test.js src/pages/ForeverPage.test.js
npm run validate:quiet
```

- Node 테스트 11개 통과: 168시간 경계, 불변성, 관측 공백, 오래된 품목,
  네 시장의 장비·재료 수집, 같은 시각 재수집, 오래된 응답 거절, UTF-8 크기,
  초과 시 기존 파일 보존.
- React 테스트 49개 통과: 실제 55,264,416바이트 결과를 `/forever/auction`의
  fetch·응답 검증 경로로 로드하고 네 시장의 검색·일봉·시간봉·무매물 마지막 값과
  시각을 확인. 이 테스트는 `AUCTION_REPLAY_FILE`을 주었을 때 실행된다.
- 전체 검증 14단계 중 12단계 통과. 변경하지 않은 두 검사에서 기존 환경/자료 문제:
  `verify-guide-resume.cjs`의 외부 `../WoW-Meta-Knowledge/08-직업별-Knowledge-Base`
  부재, `src/data/kb-skills.json`의 `inv_elemental_mote_mana` placeholder 아이콘.
- 프로덕션 번들 직접 빌드(`CI=true node node_modules/react-scripts/bin/react-scripts.js build`) 통과.
  로컬 미리보기 브라우저는 localhost 연결 거절로 확인하지 못했다.
- 운영 브라우저에서 `/forever/auction`의 공개 자료 로딩 후 가져온 시각이
  12월 16일 02:05 KST에 멈춘 상태를 확인했다. 110·114 시장의 가격과 시간봉을 확인했다.
- 블리자드 실인증 수집과 운영 `auction-data` 쓰기·워크플로 실행은 하지 않았다.
  병합 후 실제 다음 게시 및 방문자 화면의 새 관측 시각 확인이 필요하다.
