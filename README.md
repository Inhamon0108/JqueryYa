# JqueryYa

**AIAIA 턴제 탐험 RPG**는 1~2명이 대기방에서 파티를 만들고, 탐험 방을 선택해 전투와 보상 선택을 반복하는 웹 게임입니다. 카카오로 로그인하고 전투기록과 순위를 조회할 수 있습니다.

압축을 풀면 소스 폴더 `src`와 테스트 폴더 `test`가 있습니다. 모든 명령은 `package.json`이 있는 위치에서 실행합니다.

## 게임 진행

방장이 방을 고르면 전투가 시작됩니다. 살아 있는 참가자가 모두 행동을 제출하면 서버가 회복, 참가자 공격, 몬스터 행동 순으로 라운드를 처리합니다. 전투에서 승리하면 방 하나당 1점을 얻습니다. 같은 행동을 다시 보내도 점수는 한 번만 오릅니다.

5층은 몬스터 능력치가 2배, 10층은 3배입니다. 이 패턴은 10층마다 반복됩니다. 두 특수층에서는 보상 증가량도 2배이며 서로 다른 보상 2개를 고릅니다. 최대 HP 보상은 최대치만 올립니다. 전원이 선택하면 다음 층으로 이동합니다. 10층을 통과할 때마다 최대 HP의 70%를 회복하며, 전투에서 쓰러진 동료는 파티가 승리하면 다음 층에서 최대 HP로 부활합니다.

이전 전적도 클리어한 방 수(`cleared_floors`)로 점수와 순위를 계산합니다. 과거 `score_units` 값은 덮어쓰지 않습니다. 동점이면 먼저 종료한 기록, 그다음 전적 ID가 작은 기록이 앞섭니다.

## 실행

Node.js 20.19 이상, npm, MySQL을 준비합니다. 이 배포본은 로컬 MySQL의 jqueryya 데이터베이스와 같은 이름의 사용자를 예시로 사용합니다. KAKAO-SETUP.md도 확인하세요.

### 환경 설정

처음 실행할 때 `.env.example`을 `.env`로 복사합니다.

```powershell
Copy-Item -LiteralPath '.env.example' -Destination '.env'
```

`.env`의 `COOKIE_SECRET`에 32바이트 이상의 키를 입력합니다. 실제 카카오 로그인에는 `KAKAO_REST_API_KEY`와 카카오에 등록한 `KAKAO_REDIRECT_URI`가 필요합니다. 카카오 로그인용 클라이언트 시크릿이 활성화되어 있으면 `KAKAO_CLIENT_SECRET`도 입력합니다.

기존 설정을 사용한다면 세션 서명용 `COOKIE_SECRET`을 새로 설정하세요. 카카오 앱에 등록할 기본 주소는 `http://localhost:3200/api/auth/kakao/callback`입니다. 로그인 화면도 같은 호스트에서 여세요. 세션은 서버 메모리에 저장되므로 서버를 다시 시작하면 재로그인이 필요합니다. 두 명이 게임을 시연할 때는 별도 브라우저 프로필로 로그인합니다.

### 서버 실행

```powershell
npm ci
npm start
```

MySQL이 실행 중이면 서버가 빠진 데이터베이스, 테이블, 기본 권한과 몬스터 데이터를 준비합니다. 기존 데이터와 전적을 보존합니다. 기존 테이블 구조는 바꾸지 않으므로 처음에는 비어 있는 DB를 권장합니다. 새 DB에는 14개 테이블을 만듭니다. 전투와 보상에 쓰는 배열과 객체는 TEXT 컬럼에 JSON 문자열로 저장합니다. 이전 버전의 JSON 컬럼도 읽을 수 있도록 처리했습니다.

DB를 별도로 준비할 때는 `npm run db:init`, `npm run db:migrate`, `npm run db:seed` 순으로 실행합니다.

기본 게임 주소는 `http://localhost:3200`입니다.

## 테스트

수업의 step5 예제처럼 Mocha의 `describe`와 `it`으로 테스트를 묶고 Supertest와 Chai로 응답을 검증합니다. 라우터 5개의 API 29개를 경로별로 테스트합니다.

### 실행 명령어

```powershell
npm test                  # 전체 테스트
npm run test-api          # API 테스트
npm run test-unit         # 단위 테스트
npm run test-core         # 핵심 API 3개
npm run test-core:battle  # 전투 행동 제출
npm run test-core:room    # 방 선택
npm run test-core:reward  # 보상 선택
```

핵심 테스트는 필요한 계정, 대기방과 전투 데이터를 각자 준비합니다. 콘솔에서 요청 본문, HTTP 상태, 실제 응답과 검증 항목을 확인할 수 있습니다.

`-f` 옵션에 테스트 이름에 들어 있는 문자열을 지정합니다. 다음 명령은 `POST` 테스트만 실행합니다.

```powershell
npm run test-api -- -f POST
```

### 테스트용 데이터베이스

API 테스트 명령을 실행하면 로컬 MySQL에 `aiaia_class_test_`로 시작하는 임시 데이터베이스를 만들고 종료할 때 정리합니다. 테스트 계정에 데이터베이스 생성·삭제 권한이 필요합니다. 단위 테스트는 데이터베이스 연결 없이 실행합니다.

`.env`의 MySQL 계정과 포트를 사용할 수 있습니다. 별도 MySQL 포트가 23419라면 다음 명령으로 실행합니다.

```powershell
$env:RPG_TEST_MYSQL_PORT='23419'; npm run test-api
```

필요하면 `RPG_TEST_MYSQL_USER`와 `RPG_TEST_MYSQL_PASSWORD`도 지정합니다. 카카오 인가 URL, 로그인 취소와 잘못된 state 처리는 실제 라우터로 확인합니다. 게임 테스트는 `test/setup.js`에서만 만든 Express 앱에서 `req.login()`으로 세션을 준비합니다. 실행 서버에는 테스트 로그인 경로가 없습니다. 외부 토큰 교환과 프로필 수신은 실제 카카오 계정으로 확인해야 합니다.

전체 테스트는 API 관련 46개와 단위 테스트 10개입니다. 탐험 진행 테스트에서는 임시 DB의 몬스터 능력치를 정해 11층 도달, 부활, 전멸과 전적 저장을 확인합니다. 실제 게임의 몬스터 수치나 난수 분포는 바뀌지 않습니다.

## 수업 예제와 구현의 관계

| 수업 자료 | 프로젝트에서 적용한 부분 |
| --- | --- |
| REST 실습 | Axios로 GET·POST 요청, 응답을 받아 화면에 표시 |
| step3, 교안 7장 | Sequelize 모델과 조회·생성·수정·삭제, 초기 DB 준비용 SQL |
| step4·5의 passport 및 routes/auth.js | 카카오 인증과 세션에 사용자 ID 저장, 다음 요청에서 계정 조회 |
| step5의 routes/user.js | 로그인한 사용자의 닉네임 수정 |
| step5의 test 폴더 | Mocha, Chai, Supertest로 단위 테스트 및 HTTP 요청 확인 |
| 교안 11장 25쪽 | request.agent로 로그인 세션을 유지하며 요청 |
| 교안 2장과 10장 | Promise를 이용한 처리 순서 제어, 로그인 요청 횟수 제한 |

게임은 Node.js 서버 한 개로 실행합니다. 두 사람이 동시에 행동할 때 한 번만 판정하도록 `src/game/state.js`의 `inOrder`는 Promise의 `then`과 `catch`를 이용해 앞선 작업의 저장이 끝난 뒤 다음 게임 작업을 실행합니다. 서버가 여러 개라면 이 순서를 공유하지 않습니다. 대기방 생성·참가와 전적 참가자 저장에 실패하면 이번 요청에서 만든 관련 데이터를 삭제합니다. 서버가 중간에 종료되면 일부 데이터가 남을 수 있습니다.

## 프로젝트 구조

| 위치 | 역할 |
| --- | --- |
| `src/app.js`, `src/server.js` | Express 앱 설정과 서버 실행 |
| `src/routes/` | 인증, 대기방, 탐험, 전투, 전적 라우터와 로그인 검사 |
| `src/models/` | 14개 모델, DB 연결과 초기화 |
| `src/passport/` | 카카오 인증과 세션 처리 |
| `src/game/` | 게임 진행과 DB 저장 |
| `src/public/` | 화면, 스타일, Axios 요청 |
| `src/validate.js`, `src/errors.js` | 입력값 검사와 오류 응답 |
| `test/api.js` | API별 요청·응답과 탐험 진행 테스트 |
| `test/unit.js` | 전투 계산과 게임 규칙 테스트 |
| `test/setup.js` | 임시 DB, 로그인 세션과 테스트용 게임 준비 |

### 게임 코드를 읽는 순서

1. `routes/lobby.js`에서 게임을 시작하고 `routes/activity.js`에서 방을 선택합니다.
2. `game/game-session.js`에서 진행 단계를 확인합니다. 몬스터와 배율은 `game/rules.js`에 있습니다.
3. `routes/battle.js`에서 행동을 받고 `game/battle.js`에서 라운드와 전투 결과를 계산합니다.
4. `game/player.js`에서 보상과 능력치를 반영합니다. 종료와 전적 저장은 `game/finish.js`에서 처리합니다.
5. 방 선택 라우터에서 `Battle.create`, 행동 제출 라우터에서 `Round.update`, 보상 선택 라우터에서 `Reward.update`를 확인할 수 있습니다. 여러 라우터가 함께 쓰는 활동·참가자 저장 함수는 `game/state.js`, 응답을 만드는 함수는 `game/views.js`에 있습니다.

## API 목록

## API 목록

기본 경로는 `/api`입니다. 대기방 생성은 HTTP 201을 반환합니다. 다른 JSON 성공 응답은 HTTP 200이며 `{"ok":true,"data":...}` 형식을 사용합니다. 카카오 로그인 시작과 콜백은 리다이렉트로 처리합니다. 인증이 필요한 요청에는 세션 쿠키를 사용합니다.

| 라우터 | 메서드 | 경로 | 기능 |
| --- | --- | --- | --- |
| 인증 | GET | `/auth/kakao` | 카카오 로그인 시작 |
| 인증 | GET | `/auth/kakao/callback` | 카카오 인증 콜백 |
| 인증 | GET | `/auth/me` | 내 계정과 활성 활동 |
| 인증 | POST | `/auth/logout` | 로그아웃과 활동 이탈 |
| 인증 | POST | `/auth/update` | 내 닉네임 수정 |
| 대기방 | POST | `/lobbies` | 대기방 생성 |
| 대기방 | GET | `/lobbies` | 참가 가능한 대기방 목록 |
| 대기방 | POST | `/lobbies/:activityId/join` | 대기방 참가 |
| 대기방 | POST | `/lobbies/:activityId/leave` | 참가자 이탈 또는 방장의 대기방 취소 |
| 대기방 | POST | `/lobbies/:activityId/start` | 방장 게임 시작 |
| 활동 | GET | `/activities/:activityId` | 활동 상태 |
| 활동 | POST | `/activities/:activityId/leave` | 게임 시작 후 파티의 탐험 종료 |
| 활동 | GET | `/activities/:activityId/players` | 참가자 능력치 |
| 활동 | GET | `/activities/:activityId/map` | 현재 층 탐험 방 목록 |
| 활동 | POST | `/activities/:activityId/rooms/select` | 방장 탐험 방 선택 |
| 활동 | GET | `/activities/:activityId/rewards` | 보상 선택지 |
| 활동 | POST | `/activities/:activityId/rewards/select` | 개인 보상 선택 |
| 전투 | GET | `/battles/monsters` | 몬스터 목록 |
| 전투 | GET | `/battles/monsters/:monsterId` | 몬스터 능력치 |
| 전투 | GET | `/battles/active` | 쿼리의 `activityId`에 해당하는 현재 전투 |
| 전투 | GET | `/battles/:battleId` | 전투 상태 |
| 전투 | POST | `/battles/:battleId/actions` | 라운드 행동 제출 |
| 전투 | GET | `/battles/:battleId/rounds/:roundNumber` | 라운드 결과 |
| 전투기록 | GET | `/records` | 전체 전적 |
| 전투기록 | GET | `/records/me` | 내 전적 |
| 전투기록 | GET | `/records/users/:userId` | 특정 사용자 전적 |
| 전투기록 | GET | `/records/rankings` | 전체 랭킹 |
| 전투기록 | GET | `/records/rankings/me` | 전체 순위를 유지한 내 랭킹 |
| 전투기록 | GET | `/records/:recordId` | 전적 상세 |

라우터는 5개이며 API는 29개입니다. 인증 5개, 대기방 5개, 활동 7개, 전투 6개, 전투기록 6개입니다.

대기 중 ‘대기방 나가기’와 ‘대기방 취소’는 `POST /lobbies/:activityId/leave`를 사용합니다. 참가자가 나가면 `LEFT`, 방장이 방을 취소하면 `CANCELLED`를 반환합니다. 이미 게임이 시작됐다면 이 요청은 409로 거부됩니다. ‘탐험 종료’는 `POST /activities/:activityId/leave`를 사용하며 대기 중에는 409를 반환합니다. 탐험 중 한 명이 나가거나 로그아웃하면 파티 전체의 탐험이 끝납니다.

같은 라운드에 같은 행동을 다시 보내면 저장한 결과를 돌려줍니다. 보상은 모든 참가자가 선택해야 다음 층으로 넘어갑니다. 쓰러진 참가자도 보상을 고릅니다. 다음 층에서 방을 고르기 전까지는 직전 층의 같은 보상을 다시 제출해도 능력치가 중복으로 오르지 않습니다.

로그인 후 POST 요청에는 세션 쿠키와 `X-AIAIA-Request: 1` 헤더를 함께 보냅니다. 게임 화면에서는 자동으로 추가합니다. `POST /auth/update`는 본문에 `{"nickname":"탐험가"}`를 받습니다. 양 끝 공백을 제외한 1~40자만 허용합니다.

## 게임 용어

- **Activity(게임 활동)**는 대기방 생성부터 탐험 종료까지 이어지는 한 판입니다. 게임 시작 전후에 같은 `activityId`를 사용합니다.
- **GameSession**은 현재 층, 참가자와 진행 단계를 관리하는 클래스입니다. 코드에서는 `gameSession` 변수로 다룹니다.
- **Lobby(대기방)**는 게임 활동의 `WAITING` 상태이며 `activityId`로 식별합니다.
- **Room(탐험 방)**은 층마다 선택하는 전투 장소이며 `roomId`로 식별합니다.
- **Battle(전투)**는 선택한 탐험 방에서 진행하며 `battleId`로 식별합니다.
- **floor(층)**는 현재 탐험 층이고, **stage(난이도 단계)**는 10층 단위로 높아지는 난이도입니다.
- **activeActivityId**는 대기 중이거나 진행 중인 게임 활동 ID입니다.
- **allowLobbySpectators**는 로그인한 비참가자도 대기 중인 게임 활동의 상세를 조회할 수 있게 합니다.

## 화면 검수

Chromium에서 테스트 계정으로 혼자 탐험을 마친 뒤 전적과 랭킹을 조회했습니다. 두 계정으로는 5층에서 각자 보상 두 개를 확정하고 6층 진입을 확인했습니다. 빠른 반복을 위해 테스트 DB에서만 `test/setup.js`의 `setMonster`로 적의 능력치를 낮췄습니다. 카카오 실계정의 로그인 완료 여부는 [설정 안내](KAKAO-SETUP.md)에 따라 별도로 확인해야 합니다.

<details>
<summary>화면 검수 기준 35개</summary>

### 구조

- 로그인, 대기방, 탐험, 종료, 전적 조회의 순서를 유지한다.
- 기존 라우터 5개의 API 29개를 유지한다.
- 전투 판정과 보상 처리는 서버에 맡긴다.
- 기존 카카오 로그인 경로와 세션을 사용한다.
- 탐험과 전투 기록 메뉴는 같은 위치에 둔다.
- 제목, 폼, 버튼, 표를 용도에 맞게 쓴다.
- 화면 구분에 불필요한 요소를 줄인다.
- 같은 종류의 버튼과 상태 표시는 스타일을 공유한다.
- 새 패키지를 설치하지 않는다.
- 좁은 화면에서도 가로 스크롤 없이 선택지를 비교할 수 있다.

### 시각

- 제목 위에 장식용 영문 라벨을 넣지 않는다.
- 제목의 일부만 기울이지 않는다.
- 섹션에 장식용 번호를 붙이지 않는다.
- 대기방 목록과 전적은 행으로 구분한다.
- 버튼에 장식용 화살표를 붙이지 않는다.
- 첫 화면에서 게임 방식과 인원을 설명한다.
- 금색은 주요 행동과 선택 상태에 쓴다.
- 어두운 배경에서 본문과 보조 설명을 읽을 수 있다.
- 화면 제목과 세부 정보를 크기로 구분한다.
- 반복되는 선택지 사이의 간격을 맞춘다.
- 표의 숫자를 오른쪽에 맞춘다.
- 체력과 점수에는 폭이 일정한 숫자를 쓴다.
- 적과 동료의 체력은 색과 수치로 구분한다.
- 같은 라운드의 피해 연출을 반복하지 않고 동작 줄이기 설정을 반영한다.
- 로그인과 방 선택에 같은 던전 입구 그림을 쓴다.

### 사용성

- 첫 화면에서 카카오 로그인 버튼을 찾을 수 있다.
- 방장과 참가자, 현재 인원을 구분한다.
- 방 선택 권한과 특수층 규칙을 표시한다.
- 고른 행동을 제출 버튼에서도 확인할 수 있다.
- 요청 처리 중 중복 제출을 막는다.
- 동료의 제출을 기다리는 상태를 표시한다.
- 선택한 보상 수와 필요한 수를 함께 표시한다.
- 로딩과 오류 상태를 안내한다.
- 키보드로 버튼에 초점을 이동하고 선택할 수 있다.
- 브라우저 두 세션에서 같은 층으로 진행하는지 확인한다.

</details>
