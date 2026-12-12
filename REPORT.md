# AIAIA 턴제 탐험 RPG 프로젝트 보고서 · API 설계

전체 API는 5개 라우터에 걸쳐 29개로 구성된다. 인증 5개, 대기방 5개, 활동 7개, 전투 6개, 전투기록 6개다. 각 경로 앞에는 공통 접두사 `/api`가 붙는다.

## 전체 API 목록

| 라우터 | 메서드 | 경로 | 기능 |
| --- | --- | --- | --- |
| 인증 | GET | `/auth/kakao` | 카카오 로그인 시작 |
| 인증 | GET | `/auth/kakao/callback` | 카카오 인증 콜백 |
| 인증 | GET | `/auth/me` | 내 계정과 활성 활동 |
| 인증 | POST | `/auth/logout` | 로그아웃과 활동 이탈 |
| 인증 | POST | `/auth/refresh` | 쿠키 갱신 토큰 회전 |
| 대기방 | POST | `/lobbies` | 대기방 생성 |
| 대기방 | GET | `/lobbies` | 참가 가능한 대기방 목록 |
| 대기방 | POST | `/lobbies/:activityId/join` | 대기방 참가 |
| 대기방 | POST | `/lobbies/:activityId/leave` | 참가자 이탈 또는 방장의 대기방 취소 |
| 대기방 | POST | `/lobbies/:activityId/start` | 방장 게임 시작 |
| 활동 | GET | `/activities/:activityId` | 활동 상태 |
| 활동 | POST | `/activities/:activityId/leave` | 대기방 또는 게임 이탈 |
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

## 대기방 이탈

로그인한 참가자는 `POST /api/lobbies/:activityId/leave`로 대기방에서 나간다. 경로에 활동 ID를 지정하고 게임 쿠키 또는 Bearer 토큰으로 인증한다. 요청 본문에 별도 입력값은 필요하지 않다.

| 요청자 | 처리 결과 | HTTP 200 응답의 `data.result` |
| --- | --- | --- |
| 일반 참가자 | 해당 참가자만 나간다. 빈자리에 다시 참가할 수 있다. | `LEFT` |
| 방장 | 대기방을 삭제하고 모든 참가자의 활동 연결을 해제한다. | `CANCELLED` |

활동 ID가 12인 대기방에서 일반 참가자가 나가면 다음과 같이 응답한다.

```json
{"ok":true,"data":{"activityId":"12","result":"LEFT"}}
```

잘못된 ID는 400, 미인증 요청은 401, 비참가자의 요청은 403, 존재하지 않는 방은 404를 반환한다. 서버는 트랜잭션 안에서 활동 행을 잠근 뒤 대기 상태를 확인한다. 게임 시작이 먼저 처리되면 이탈 요청은 409(`INVALID_STATE`)로 거부되고 게임은 계속된다. 게임 시작 후 화면에서 나가기를 선택하면 기존 `POST /api/activities/:activityId/leave`가 탐험을 종료하고 전적을 저장한다.
