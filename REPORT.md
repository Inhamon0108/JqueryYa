# AIAIA 턴제 탐험 RPG 프로젝트 보고서 · API 설계

전체 API는 5개 라우터에 걸쳐 29개로 구성된다. 인증 5개, 대기방 5개, 활동 7개, 전투 6개, 전투기록 6개다. 각 경로 앞에는 공통 접두사 `/api`가 붙는다.

## 전체 API 목록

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

## 로그인 및 닉네임 수정

카카오 인증이 성공하면 Passport가 사용자 ID를 세션에 저장한다. 이후 요청마다 이 ID로 활성 계정을 조회한다. 로그인한 사용자의 POST 요청에는 세션 쿠키와 `X-AIAIA-Request: 1` 헤더를 사용한다.

`POST /api/auth/update`는 요청 본문에서 닉네임을 읽고 세션의 사용자 ID로 수정 대상을 결정한다. 양 끝 공백을 제외한 길이가 1~40자를 벗어나면 400, 로그인하지 않았으면 401, 요청 확인 헤더가 없으면 403을 반환한다. 성공하면 200과 함께 변경한 닉네임을 반환한다.

요청 본문 예시

```json
{"nickname":"탐험가"}
```

응답 예시

```json
{"ok":true,"data":{"nickname":"탐험가"}}
```

## 대기방 이탈

로그인한 참가자는 `POST /api/lobbies/:activityId/leave`로 대기방에서 나간다. 경로에 활동 ID를 지정하고 세션 쿠키로 인증한다. 요청 본문에 별도 입력값은 필요하지 않다.

| 요청자 | 처리 결과 | HTTP 200 응답의 `data.result` |
| --- | --- | --- |
| 일반 참가자 | 해당 참가자만 나간다. 빈자리에 다시 참가할 수 있다. | `LEFT` |
| 방장 | 대기방을 삭제하고 모든 참가자의 활동 연결을 해제한다. | `CANCELLED` |

활동 ID가 12인 대기방에서 일반 참가자가 나가면 다음과 같이 응답한다.

```json
{"ok":true,"data":{"activityId":"12","result":"LEFT"}}
```

잘못된 ID는 400, 미인증 요청은 401, 비참가자의 요청은 403, 존재하지 않는 방은 404를 반환한다. 서버는 앞선 게임 요청이 끝난 뒤 대기 상태를 다시 조회한다. 게임 시작이 먼저 처리되면 이탈 요청은 409(`INVALID_STATE`)로 거부되고 게임은 계속된다. 게임 시작 후 화면에서 ‘탐험 종료’를 선택하면 `POST /api/activities/:activityId/leave`가 탐험을 종료하고 전적을 저장한다.

## 탐험 상태와 예외 처리

| 상태 | 진행 조건 | 다음 상태 |
|---|---|---|
| 대기방 | 1~2명이 참가하고 방장이 시작한다. | 방 선택 |
| 방 선택 | 방장이 현재 층의 방 3개 중 하나를 선택한다. | 전투 |
| 전투 | 생존자가 모두 행동을 제출한다. | 전투 계속, 승리 시 보상 선택, 전멸 시 종료 |
| 보상 선택 | 쓰러진 참가자를 포함해 모두 보상을 선택한다. | 다음 층 방 선택 |
| 종료 | 전멸, 탐험 중 이탈·로그아웃 또는 연결 만료로 전적을 저장한다. | 새 대기방에 참가 가능 |

대기 중에는 탐험 종료 요청을 409로 거부한다. 대기방을 취소해도 전적은 생기지 않는다. 게임 시작 이후에는 한 명이 종료해도 파티 전체의 탐험이 끝난다. 마지막 접속으로부터 120초가 지나면 15초 주기의 검사에서 연결 만료를 처리한다. 종료 후 10분이 지나면 상세 데이터를 정리하고 전적은 보존한다.

## 주요 API 3개의 처리 과정

1. **방 선택** — `POST /api/activities/:activityId/rooms/select`는 방장과 현재 층을 확인하고 선택한 방의 몬스터로 전투를 시작한다. 5층마다 능력치 배율은 2배이며, 10층마다 3배를 우선 적용한다. 11층부터 난이도 단계가 오른다.
2. **전투 행동 제출** — `POST /api/battles/:battleId/actions`는 살아 있는 참가자의 행동을 한 번씩 받는다. 모두 제출하면 회복과 공격을 순서대로 처리하고 방어와 반격은 공격을 받을 때 판정한다. 승리한 방마다 1점을 얻으며 같은 행동을 다시 제출하면 저장한 결과를 돌려준다.
3. **보상 선택** — `POST /api/activities/:activityId/rewards/select`는 일반층에서 1개, 5의 배수 층에서 서로 다른 보상 2개를 받는다. 특수층의 보상 증가량은 일반층의 2배다. 전원이 선택하면 다음 층으로 넘어간다. 10층을 통과할 때마다 최대 HP의 70%를 회복한다. 쓰러진 동료는 파티가 승리하면 다음 층에서 최대 HP로 부활한다.

전체 랭킹은 클리어한 방 수가 많은 순서로 정한다. 동점이면 종료 시각이 빠른 기록, 전적 ID가 작은 기록을 앞에 둔다. 내 랭킹에서도 전체 순위를 표시한다.


## 테스트 방법

`npm test`는 임시 MySQL 데이터베이스에서 API 동작을 확인하고 게임 규칙의 단위 테스트를 실행한다. `npm run test-core`는 대표 API 3개의 요청과 응답을 출력한다. 카카오 인증은 인가 주소와 취소·오류 처리를 확인하며 게임 테스트에 필요한 계정은 테스트 앱에서 Passport 세션으로 연결한다.

1층부터 10층까지 승리한 뒤 11층에서 난이도 2단계와 누적 10점을 확인한다. 특수층에서 보상 두 개의 제출 순서가 바뀌어도 중복 적용하지 않는다. 2인 전투에서는 한 명이 쓰러지면 남은 한 사람의 행동만 기다린다. 전멸한 라운드를 재전송해도 전적은 한 건만 남는다.
