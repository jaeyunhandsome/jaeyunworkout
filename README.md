# JaeyunWorkout — 홈트 플랜

덤벨 7.5kg×2 · 치닝디핑 · 악력기로 하는 나만의 홈트 플랜을 위한 독립 사이트.
미니앱 **홈트 플랜**(`mini-apps/homefit/index.html`)의 운동 72종 · 루틴 · 맞춤 설계 · 제외 운동 · 유튜브 자세 직링크를 그대로 옮기고,
PC/모바일 반응형 · 플랫 PWA · Firebase Google 로그인 실시간 동기화 · JSON 백업을 더했다.

- **라이브**: https://jaeyunhandsome.github.io/jaeyunworkout/
- **저장소**: https://github.com/jaeyunhandsome/jaeyunworkout (브랜치 `main` · `gh-pages` 동일 내용)
- **파일**: `index.html` · `styles.css` · `core.js`(데이터·순수 로직) · `app.js`(화면·저장·동기화) · `sw.js` · `manifest.webmanifest` · 아이콘 PNG 4종 · `icon.svg`

## 화면

- **오늘 운동** — 선택한 루틴 미리보기 → **`운동 시작`을 눌러야만** 세션·타이머 시작(자동 시작 없음).
  세트 체크 → 휴식 타이머(30/45/60/75/90/120초 · +15초 · 건너뛰기) → `운동 완료` → 기록·PR·요약 모달.
  **근육 회복** 패널: 부위별(가슴·등·어깨·팔·하체·코어·전신) 마지막 운동 세트 수로 필요 회복 시간(48~72시간)을
  산정해 회복률(%)과 남은 시간을 표시한다. 기존 기록에서 파생 계산만 하며 새 저장 키는 없다.
- **루틴** — 🎯 맞춤 설계(키우기 19부위 · 빼기 7부위 · 주 3/4/5일 · 25/40/55분 · 입문/중급/빡세게, 결정적 생성),
  기본 루틴 4개(상체 밀기 · 상체 당기기 · 하체 & 코어 · 전신 20분) + 내 루틴 만들기/편집/삭제.
- **도감** — 72종 운동(맨몸 · 덤벨 · 치닝디핑 · 악력기) 검색/필터, 🚫 제외 운동 관리, 직접 추가 운동, 자세 팁 + 유튜브 직링크.
- **기록** — 이번 주 스트립, **최근 8주 주간 볼륨 막대 그래프**, **부위별 세트 분포(최근 4주)**,
  **연속 운동일**, **월간 캘린더**, **체중·체성분 기록+추이 그래프**, 최고 기록(PR, 눌러서 운동별 히스토리),
  운동 기록 펼침/**수정**/삭제(**되돌리기** 가능).
- **기록→다음 운동 반영** — **점진적 과부하 추천**(지난 기록·RPE 기반 다음 목표를 세트에 자동 적용),
  운동별 **RPE·실패 기록**, **요일별 스케줄 + 회복 상태 기반 오늘 루틴 추천**, **디로드·피로 경고**,
  부위별 **워밍업·마무리 스트레칭 체크리스트**, **세션 메모·통증 부위**(AI 코치 컨텍스트 포함),
  **슈퍼세트**(묶으면 휴식 생략)·세션 중 **운동 순서 변경**, **휴식 종료 알림·화면 켜짐 유지(Wake Lock)**.
- **AI 코치** — 본인 API 키(BYOK)로 대화하는 코치. OpenRouter·Gemini·OpenAI 지원, 모델 이름 직접 입력 가능.
  최근 기록·부위별 회복 상태·루틴·제외 운동·보유 장비(덤벨 7.5kg×2 · 치닝디핑 · 악력기)를 컨텍스트로 전달한다.
  키와 대화는 `jw_coach_*` 키로 **이 브라우저에만** 저장되고 선택한 제공사로만 전송되며,
  Firebase 동기화와 JSON 백업에는 절대 포함되지 않는다. 키 삭제·대화 지우기 버튼 포함.
- **설정 · 동기화** — ☁ Google 로그인 실시간 동기화, ⬇⬆ JSON 백업/복원, 앱 정보.
  로그인/로그아웃은 **설정 화면 동기화 카드의 Google 계정 영역**에서 한다
  (로그인 전 `Google 로그인`, 로그인 후 아바타·계정 이메일 + `지금 동기화`/`로그아웃`. 로그아웃해도 이 기기 데이터는 남는다).

모바일(<900px)은 플랜핏 스타일 하단 고정 탭바(운동·분석·프로필·코치) 중심이다.
운동 홈은 오늘 플랜 카드(부위·운동 수·세트·추정 칼로리·큰 시작 버튼) + 운동 직접 만들기/저장한 운동 보기 카드 + 헬스장/내 장비 행으로 구성되고,
루틴·도감·설정은 홈 카드·상단 ⚙·왼쪽 서랍(☰)에서 들어간다. 분석 화면은 최근 7일(무게/칼로리/시간)·근육 피로도·강점/취약점 레이더·부위 균형·이번 주 vs 지난주 부위별 세트를 기존 기록으로 계산해 보여준다.
프로필은 기록/활동 서브탭 + 총 운동일 + 월간 캘린더 + 운동 기록 추가 + 몸무게 카드 + 체중·PR·기록 목록이다. 커뮤니티·광고·프리미엄 요소는 없다.
PC(≥900px)는 왼쪽 232px 사이드바(◧ 접기 ↔ ☰ 열기, `jw_sidebar_collapsed`) + 다단 카드 그리드를 유지한다. 다크 차콜 `#090c10` + 보라 `#a78bfa` 플랫 테마(그라데이션·글로우·움직이는 그림 없음).

## 저장 키 (`localStorage`)

| 키 | 내용 |
| --- | --- |
| `hf_routines` · `hf_custom_ex` · `hf_excluded` · `hf_goal` · `hf_rest_sec` · `hf_active` | 루틴 · 직접 추가 운동 · 제외 운동 · 맞춤 설계 · 휴식 초 · 진행 중 세션 |
| `hf_log_{ts}` · `hf_pr_{exId}` | 운동 기록(RPE·실패·메모·통증 포함) · 최고 기록 |
| `hf_body` · `hf_schedule` | 체중·체성분 기록 · 요일별 스케줄 (동기화·백업 포함) |
| `jw_rest_notify` · `jw_wake_lock` | 휴식 알림·화면 켜짐 유지 설정 (이 기기만, 동기화 안 함) |
| `jw_fb_config` · `jw_sync_meta` · `jw_sidebar_collapsed` | Firebase 설정 · 마지막 동기화 서명 · 사이드바 접기 (동기화 안 함) |
| `jw_coach_provider` · `jw_coach_model_{제공사}` · `jw_coach_key_{제공사}` · `jw_coach_msgs` | AI 코치 제공사·모델·API 키·대화 (이 브라우저에만 저장, 동기화·백업 제외) |

첫 방문(localStorage에 `hf_*` 키가 없을 때)에는 미니앱 **홈트 플랜**에 저장돼 있던 값으로 시작한다:
제외 `incline_pushup` · `burpee`, 휴식 45초, 맞춤 설계 4일 플랜(키우기 8 · 빼기 2 · 주 4일 · 25분 · 중급).
첫 로드에는 아무것도 쓰지 않는다(값은 메모리에만 두고, 사용자가 바꿀 때 저장).

## ☁ Firebase 실시간 동기화

- **프로젝트**: `jaeyunstudy-df3d9` 공개 클라이언트 설정 재사용 (비밀 키 없음 · 접근 제어는 Firestore 규칙).
- **격리 경로**:
  - `users/{uid}/jaeyunworkout/state` — 스냅샷(≤400KB: `schema: 2, updatedAt, deviceLabel, data.jw_state_v1`)
  - `users/{uid}/jaeyunworkout_chunks/c_0…c_{n-1}` + 위 문서에 매니페스트(`schema: 3, chunked, chunkCount, dataHash`) — 400KB 초과 시 자동 분할
  - `jaeyunstudy`의 `users/{uid}/app/state` · `sync_chunks`, `jaeyunai`의 `users/{uid}/jaeyunai/state` · `jaeyunai_chunks`와 절대 겹치지 않는다.
- **동작**: Google 로그인(`signInWithPopup` → 차단 시 `signInWithRedirect` fallback) · `onSnapshot` 실시간 수신 ·
  로컬 `hf_*` 쓰기 1.2초 디바운스 업로드 · 자기 업로드 메아리 무시 · 다른 기기가 더 새로우면 자동으로 받기 ·
  첫 동기화 충돌(양쪽 모두 데이터) 시 3지 선택 **클라우드 받기 / 이 기기 올리기 / 병합하기**.
  - 병합: 운동 기록은 `ts` 합집합 · 최고 기록은 운동별 높은 점수 · 루틴·직접 추가 운동·제외 운동은 id 합집합(이 기기 우선) · 맞춤 설계는 내용 있는 쪽 · 진행 중 운동은 이 기기 우선.
- **Firestore 보안 규칙**: 규칙이 `match /users/{uid}/{document=**}` 처럼 하위 경로 전체를 허용하면 **추가 변경 없이** 바로 동작한다.
  `app` 경로만 허용하는 규칙이라면 아래 두 블록을 추가해 게시한다(설정 탭 → 고급 → 규칙 블록에도 같은 안내).

```
match /users/{uid}/jaeyunworkout/{doc} {
  allow read, write: if request.auth != null && request.auth.uid == uid;
}
match /users/{uid}/jaeyunworkout_chunks/{doc} {
  allow read, write: if request.auth != null && request.auth.uid == uid;
}
```

- 승인된 도메인에 `jaeyunhandsome.github.io`가 이미 있으므로(jaeyunstudy·jaeyunai와 같은 프로젝트) Google 로그인도 그대로 쓸 수 있다.
- 권한 오류(`permission-denied`)가 나면 동기화 카드에 위 규칙 블록이 인라인으로 크게 표시된다.

## JSON 백업 · 복원

- 설정 → 백업 · 복원 → `⬇ JSON 백업 내보내기` → `jaeyunworkout-backup-YYYYMMDD-HHMM.json`
  (`{ app: 'JaeyunWorkout', schema: 1, exportedAt, data: { routines, customEx, excluded, goal, restSec, active, logs, prs } }`).
- `⬆ JSON 백업 가져오기` → 검증·보정(`JWBackup.sanitizeSnapshot`) 후 확인 모달 → 이 브라우저 데이터를 백업 내용으로 교체.
- 계정 정보·비밀 키·Firebase 설정·AI 코치 API 키와 대화는 백업에 들어가지 않는다.

## PWA

- `manifest.webmanifest` — 이름 `JaeyunWorkout — 홈트 플랜`, `#090c10`, 아이콘 192/512(any + maskable).
- `sw.js` — `jaeyunworkout-v12`, network-first 앱 셸 캐시. Firebase(Auth/Firestore) 요청·비-GET·외부 출처는 가로채지도 캐시하지도 않는다.
- 아이콘: `icon.svg` + `favicon-32.png` · `apple-touch-icon.png` · `icon-192.png` · `icon-512.png` (`tools/make_jaeyunworkout_icons.py`로 생성).

## 배포

```bash
cd websites/jaeyunworkout
git add -A && git commit -m "…"
git push origin main
git push origin main:gh-pages --force
```

GitHub Pages는 `gh-pages` 브랜치 `/` 에서 서비스한다: https://jaeyunhandsome.github.io/jaeyunworkout/

## 테스트

```bash
python3 tools/test_jaeyunworkout.py   # esprima + QuickJS DOM-shim + 가짜 Firebase SDK
```

정적(테마·a11y·반응형·자산), 72종 운동 · 유튜브 직링크 1:1, 자동 시작 없음, 세트·휴식·완료 기록, 제외 운동(시드 포함),
루틴 빌더, JSON 백업/복원, 동기화 순수 로직(격리 경로·청크·병합·초기 결정), 앱 동기화(로그인·에코·충돌 3지·권한 오류·청크·설정)까지 검증한다.
