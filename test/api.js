const assert = require('chai').assert;
const request = require('supertest');
const {
    app, models, prepareDatabase, removeDatabase, responseData, get, post,
    kakaoStart, callback, loginState, nextCode, login,
    waitingRoom, exploration, roomInput, battle, setMonster, easyBattle, wonBattle, finishedGame
} = require('./setup');
const { rewards } = require('../src/game/rules');
const { recordFinished, runCleanup } = require('../src/game/finish');
const { loadSession } = require('../src/game/state');

const routes = {
    '/api/auth': ['GET /kakao', 'GET /kakao/callback', 'GET /me', 'POST /logout', 'POST /update'],
    '/api/lobbies': ['POST /', 'GET /', 'POST /:activityId/join', 'POST /:activityId/leave', 'POST /:activityId/start'],
    '/api/activities': [
        'GET /:activityId', 'POST /:activityId/leave', 'GET /:activityId/players',
        'GET /:activityId/map', 'POST /:activityId/rooms/select', 'GET /:activityId/rewards',
        'POST /:activityId/rewards/select'
    ],
    '/api/battles': [
        'GET /monsters', 'GET /monsters/:monsterId', 'GET /active', 'GET /:battleId',
        'POST /:battleId/actions', 'GET /:battleId/rounds/:roundNumber'
    ],
    '/api/records': [
        'GET /', 'GET /me', 'GET /users/:userId', 'GET /rankings', 'GET /rankings/me',
        'GET /:recordId'
    ]
};

describe('API 등록과 인증', () => {
    for (const path of [
        '/api/auth/me', '/api/lobbies', '/api/activities/1', '/api/battles/monsters', '/api/records'
    ]) {
        it('인증 보호 - 비인증 401 검증 (GET ' + path + ')', async () => {
            const response = await request(app).get(path).expect(401);
            assert.equal(response.body.error.code, 'AUTH_REQUIRED');
        });
    }

    it('정적 파일 - 게임 화면과 JavaScript 제공 검증', async () => {
        await request(app).get('/').expect(200).expect('Content-Type', /html/);
        await request(app).get('/vendor/axios.min.js').expect(200).expect('Content-Type', /javascript/);
        await request(app).get('/game.js').expect(200).expect('Content-Type', /javascript/);
    });

    it('미등록 경로 - 404 응답 검증 (GET /api/unknown)', async () => {
        await request(app).get('/api/unknown').expect(404);
    });

    it('요청 본문 - 잘못된 JSON의 400 응답 검증 (POST /api/auth/update)', async () => {
        await request(app)
            .post('/api/auth/update')
            .set('Content-Type', 'application/json')
            .send('{')
            .expect(400);
    });

    it('카카오 콜백 - 잘못된 state의 안내 이동 검증 (GET /api/auth/kakao/callback)', async () => {
        await request(app)
            .get('/api/auth/kakao/callback')
            .query({ code: 'fake', state: 'wrong' })
            .expect(302)
            .expect('Location', '/?login=state');
    });
});

describe('API 테스트', function () {
    before(prepareDatabase);
    after(removeDatabase);

    // step5처럼 HTTP 상태를 검사하고 요청과 응답을 출력합니다.
    async function expectResponse(httpRequest, status, requestBody = null) {
        const response = await httpRequest.expect(status);
        console.log(response.req.method, response.req.path, response.status);
        console.log('요청', requestBody);
        console.log('응답', JSON.stringify(response.headers.location || response.body, null, 2));
        return response;
    }

    it('라우터 5개의 29개 메서드와 경로를 HTTP 요청으로 확인한다', async () => {
        const { agent } = await login();
        assert.equal(Object.keys(routes).length, 5);
        let count = 0;
        for (const prefix of Object.keys(routes)) {
            const paths = routes[prefix];
            count += paths.length;
            for (const entry of paths) {
                const [method, path] = entry.split(' ');
                const url = prefix + path.replace(/:\w+/g, '1');
                const response = await agent.options(url).expect(200);
                assert.include(response.headers.allow.split(/, */), method, entry);
            }
        }
        assert.equal(count, 29);
    });

    describe('인증', () => {
        it('카카오 로그인 - 인가 URL 및 state 생성 검증 (GET /api/auth/kakao)', async () => {
            const response = await expectResponse(kakaoStart(request.agent(app)), 302);
            assert.equal(new URL(response.headers.location).hostname, 'kauth.kakao.com');
            assert.exists(loginState(response));
        });

        it('카카오 콜백 - 취소 및 다른 세션의 state 거부 검증 (GET /api/auth/kakao/callback)', async () => {
            const agent = request.agent(app);
            const state = loginState(await kakaoStart(agent).expect(302));
            await callback(agent, { error: 'access_denied' }).expect(302).expect('Location', '/?login=cancelled');
            await callback(request.agent(app), { code: 'invalid', state })
                .expect(302).expect('Location', '/?login=state');
            await agent.get('/api/auth/me').expect(401);
            await request(app).post('/login').send({ id: '1' }).expect(404);
        });

        it('같은 카카오 회원번호로 로그인하면 계정 한 개만 생성한다', async () => {
            const code = nextCode();
            const first = await login(code);
            const second = await login(code);
            assert.equal(first.id, second.id);
            const users = await models.User.findAll({ where: { kakao_id: code } });
            assert.equal(users.length, 1);
        });

        it('내 계정 조회 - 로그인 사용자와 활동 정보 검증 (GET /api/auth/me)', async () => {
            const code = nextCode();
            const user = await login(code);
            const me = responseData(await expectResponse(get('/auth/me', user), 200));
            assert.equal(me.userId, user.id);
            assert.equal(me.nickname, code);
            assert.equal(me.activeActivityId, null);
        });

        it('로그아웃 - 활동 이탈 및 세션 폐기 검증 (POST /api/auth/logout)', async () => {
            const { host, activityId } = await exploration();
            const query = host.agent.post('/api/auth/logout')
                .set('X-AIAIA-Request', '1');
            assert.equal(responseData(await expectResponse(query, 200)).loggedOut, true);
            assert.equal((await models.Activity.findOne({ where: { id: activityId } })).status, 'FINISHED');
            await get('/auth/me', host).expect(401);
        });

        it('닉네임 수정 - 본인 정보 수정과 입력 검증 (POST /api/auth/update)', async () => {
            const user = await login();
            await request(app).post('/api/auth/update').expect(401);
            await user.agent.post('/api/auth/update').expect(403);
            await post('/auth/update', user, { nickname: '   ' }).expect(400);
            await post('/auth/update', user, { nickname: '가나다라마바사아자차가나다라마바사아자차가나다라마바사아자차가나다라마바사아자차가' }).expect(400);
            const input = { nickname: '탐험가', userId: '999999' };
            const updatedProfile = responseData(await expectResponse(post('/auth/update', user, input), 200, input));
            assert.equal(updatedProfile.nickname, input.nickname);
            const me = responseData(await get('/auth/me', user).expect(200));
            assert.include(me, { userId: user.id, nickname: input.nickname });
        });
    });

    describe('대기방', () => {
        it('대기방 생성 - 이름 저장 및 중복 참가 방지 검증 (POST /api/lobbies)', async () => {
            const host = await login();
            const input = { name: '평가용 대기방' };
            const created = responseData(await expectResponse(post('/lobbies', host, input), 201, input));
            assert.equal(created.status, 'WAITING');
            assert.equal(created.hostId, host.id);
            assert.equal((await models.Activity.findOne({ where: { id: created.activityId } })).name, input.name);
            await expectResponse(post('/lobbies', host), 409, {});
        });

        it('대기방 목록 - 참가 가능한 방과 페이징 검증 (GET /api/lobbies)', async () => {
            const { host, activityId } = await waitingRoom();
            const lobbyPage = responseData(await expectResponse(get('/lobbies?page=1&limit=10', host), 200));
            const lobby = lobbyPage.items[0];
            assert.equal(lobby.activityId, activityId);
            assert.include(lobby, { hostId: host.id, playerCount: 1, maxPlayers: 2 });
            assert.include(lobbyPage, { page: 1, limit: 10 });
        });

        it('대기방 참가 - 동시 요청의 정원 제한 검증 (POST /api/lobbies/:activityId/join)', async () => {
            const { host, lobby, activity } = await waitingRoom();
            const guests = await Promise.all([login(), login()]);
            const responses = await Promise.all(guests.map(guest => post(lobby + '/join', guest)));
            const first = responses[0].status;
            const second = responses[1].status;
            assert.equal(first === 200 || first === 409, true);
            assert.equal(second, first === 200 ? 409 : 200);
            assert.equal(responseData(await get(activity, host).expect(200)).players.length, 2);
        });

        it('대기방 이탈 - 참가 해제, 재참가와 방장 퇴장을 검증한다 (POST /api/lobbies/:activityId/leave)', async () => {
            const { host, guest, lobby, activity, activityId } = await waitingRoom(true);
            const leave = lobby + '/leave';
            await request(app).post('/api' + leave).expect(401);
            await post('/lobbies/invalid/leave', host).expect(400);

            await post(activity + '/leave', host).expect(409);
            const left = responseData(await expectResponse(post(leave, guest), 200, {}));
            assert.deepEqual(left, { activityId, result: 'LEFT' });
            assert.equal(responseData(await get('/auth/me', guest).expect(200)).activeActivityId, null);
            assert.equal(responseData(await get(activity, host).expect(200)).players.length, 1);
            await post(leave, guest).expect(403);
            assert.equal(await models.ActiveMembership.findOne({ where: { user_id: guest.id } }), null);
            await post(lobby + '/join', guest).expect(200);

            const cancelled = responseData(await expectResponse(post(leave, host), 200, {}));
            assert.deepEqual(cancelled, { activityId, result: 'CANCELLED' });
            await post(leave, host).expect(404);
            for (const user of [host, guest])
                assert.equal(responseData(await get('/auth/me', user).expect(200)).activeActivityId, null);
        });

        it('게임 시작 - 방장 권한 및 첫 층 준비 검증 (POST /api/lobbies/:activityId/start)', async () => {
            const { host, guest, lobby, activityId, activity } = await waitingRoom(true);
            await expectResponse(post(lobby + '/start', guest), 403, {});
            const started = responseData(await expectResponse(post(lobby + '/start', host), 200, {}));
            assert.include(started, { activityId, status: 'ROOM_SELECTION', floor: 1 });
            const rejected = await expectResponse(post(lobby + '/leave', host), 409, {});
            assert.equal(rejected.body.error.code, 'INVALID_STATE');
            assert.equal(responseData(await get(activity, host).expect(200)).status, 'ROOM_SELECTION');
        });
    });

    describe('활동', () => {
        it('활동 상세 - 대기방 공개 및 시작 후 접근 제한 검증 (GET /api/activities/:activityId)', async () => {
            const { host, activityId, activity, lobby } = await waitingRoom();
            const outsider = await login();
            const waiting = responseData(await expectResponse(get(activity, outsider), 200));
            assert.include(waiting, { activityId, status: 'WAITING' });
            await post(lobby + '/start', host).expect(200);
            await expectResponse(get(activity, outsider), 403);
        });

        it('활동 이탈 - 참가 해제 및 전투기록 저장 검증 (POST /api/activities/:activityId/leave)', async () => {
            const { host, activityId, activity } = await exploration();
            const left = responseData(await expectResponse(post(activity + '/leave', host), 200, {}));
            assert.exists(left.recordId);
            assert.equal((await models.Activity.findOne({ where: { id: activityId } })).status, 'FINISHED');
            assert.equal(await models.ActiveMembership.findOne({ where: { user_id: host.id } }), null);
            assert.equal((await models.Record.findOne({ where: { id: left.recordId } })).end_reason, 'PLAYER_LEFT');
        });

        it('능력치 조회 - 참가자와 초기 체력 검증 (GET /api/activities/:activityId/players)', async () => {
            const { host, activity } = await exploration();
            const { players } = responseData(await expectResponse(get(activity + '/players', host), 200));
            assert.equal(players.length, 1);
            assert.include(players[0], { userId: host.id, hp: 100, isHost: true });
        });

        it('지도 조회 - 현재 층의 탐험 방 구성 검증 (GET /api/activities/:activityId/map)', async () => {
            const { host, activity } = await exploration();
            const map = responseData(await expectResponse(get(activity + '/map', host), 200));
            assert.equal(map.floor, 1);
            assert.equal(map.rooms.length, 3);
            assert.equal(map.selectedRoomId, null);
        });

        it('보상 선택지 조회 - 선택지와 제출 현황 검증 (GET /api/activities/:activityId/rewards)', async () => {
            const { host, activity } = await wonBattle();
            const offer = responseData(await expectResponse(get(activity + '/rewards', host), 200));
            assert.include(offer, { floor: 1, pickCount: 1, submittedCount: 0, requiredCount: 1 });
            assert.equal(offer.options.length, 3);
            assert.equal(offer.mySelection, null);
        });
    });

    describe('전투', () => {
        it('몬스터 도감 - 초기 몬스터 목록 검증 (GET /api/battles/monsters)', async () => {
            const user = await login();
            const { items } = responseData(await expectResponse(get('/battles/monsters', user), 200));
            assert.equal(items.length, 5);
            assert.include(items.map(item => item.monsterId), 'slime');
        });

        it('몬스터 상세 - 능력치와 미등록 ID 검증 (GET /api/battles/monsters/:monsterId)', async () => {
            const user = await login();
            const monster = responseData(await expectResponse(get('/battles/monsters/slime', user), 200));
            assert.equal(monster.monsterId, 'slime');
            assert.equal(monster.maxHp > 0, true);
            await expectResponse(get('/battles/monsters/missing', user), 404);
        });

        it('현재 전투 조회 - 방 선택 전후의 전투 ID 검증 (GET /api/battles/active)', async () => {
            const game = await exploration();
            const query = '/battles/active?activityId=' + game.activityId;
            assert.equal(responseData(await expectResponse(get(query, game.host), 200)).battleId, null);

            const input = await roomInput(game);
            const selected = responseData(
                await post(game.activity + '/rooms/select', game.host, input).expect(200)
            );
            const active = responseData(await expectResponse(get(query, game.host), 200));
            assert.deepEqual(active, { activityId: game.activityId, battleId: selected.battleId });
        });

        it('전투 상태 - 참여자 조회와 비참가자 거절 검증 (GET /api/battles/:battleId)', async () => {
            const game = await battle();
            const view = responseData(await expectResponse(get(game.battle, game.host), 200));
            assert.include(view, { battleId: game.battleId, roundNumber: 1, status: 'ACTIVE' });
            assert.equal(view.players.length, 1);
            await expectResponse(get(game.battle, await login()), 403);
        });

        it('라운드 결과 - 확정 전 대기 및 저장된 결과 검증 (GET /api/battles/:battleId/rounds/:roundNumber)', async () => {
            const game = await easyBattle();
            const round = game.battle + '/rounds/1';
            await expectResponse(get(round, game.host), 409);

            const input = { roundNumber: 1, action: 'ATTACK' };
            const resolved = responseData(await post(game.battle + '/actions', game.host, input).expect(200));
            assert.equal(resolved.resolved, true);
            assert.deepEqual(responseData(await expectResponse(get(round, game.host), 200)), resolved);
        });
    });

    describe('전투기록', () => {
        function findRecord(items, id) {
            for (const item of items) if (item.recordId === id) return item;
        }

        it('전투기록 목록 - 기록 포함 및 페이지 입력 검증 (GET /api/records)', async () => {
            const { host, recordId } = await finishedGame();
            const records = responseData(await expectResponse(get('/records?page=1&limit=10', host), 200));
            assert.include(records.items.map(item => item.recordId), recordId);
            assert.include(records, { page: 1, limit: 10 });
            await expectResponse(get('/records?page=0', host), 400);
        });

        it('내 전투기록 - 참가 기록 필터 검증 (GET /api/records/me)', async () => {
            const { guest, recordId } = await finishedGame(true);
            const mine = responseData(await expectResponse(get('/records/me', guest), 200));
            assert.deepEqual(mine.items.map(item => item.recordId), [recordId]);
            const outsider = responseData(await expectResponse(get('/records/me', await login()), 200));
            assert.equal(outsider.total, 0);
        });

        it('사용자별 전투기록 - 지정한 사용자의 참가 기록 검증 (GET /api/records/users/:userId)', async () => {
            const { host, guest, recordId } = await finishedGame(true);
            const userRecords = responseData(await expectResponse(get('/records/users/' + guest.id, host), 200));
            assert.deepEqual(userRecords.items.map(record => record.recordId), [recordId]);
        });

        it('전체 랭킹 - 기록 순위와 순서 검증 (GET /api/records/rankings)', async () => {
            const { host, recordId } = await finishedGame();
            // 예전 배율 점수가 더 커도 클리어한 방 수가 순위를 결정합니다.
            await models.Record.update({ score_units: 999, cleared_floors: 2, reached_floor: 3 },
                { where: { id: recordId } });
            const room = responseData(await post('/lobbies', host).expect(201));
            await post('/lobbies/' + room.activityId + '/start', host).expect(200);
            const other = responseData(await post('/activities/' + room.activityId + '/leave', host).expect(200));
            await models.Record.update({ score_units: 3, cleared_floors: 3, reached_floor: 4 },
                { where: { id: other.recordId } });
            const ranking = responseData(await expectResponse(get('/records/rankings?limit=100', host), 200));
            const older = findRecord(ranking.items, recordId);
            const newer = findRecord(ranking.items, other.recordId);
            assert.equal(older.score, 2);
            assert.equal(newer.score, 3);
            assert.equal(newer.rank < older.rank, true);
            const second = responseData(await get('/records/rankings/me?page=2&limit=1', host).expect(200));
            assert.include(second.items[0], { recordId, score: 2, rank: older.rank });
            assert.include(ranking.items.map(item => item.recordId), recordId);
            assert.deepEqual(ranking.items.map(item => item.rank), ranking.items.map((_, i) => i + 1));
        });

        it('내 랭킹 - 전체 순위를 유지한 참가 기록 검증 (GET /api/records/rankings/me)', async () => {
            const { host, recordId } = await finishedGame();
            const mine = responseData(await expectResponse(get('/records/rankings/me', host), 200));
            const all = responseData(await get('/records/rankings?limit=100', host).expect(200));
            const expected = findRecord(all.items, recordId);
            assert.equal(mine.items.length, 1);
            assert.include(mine.items[0], { recordId, rank: expected.rank });
        });

        it('전투기록 상세 - 참가자와 종료 사유 및 404 검증 (GET /api/records/:recordId)', async () => {
            const { host, guest, recordId } = await finishedGame(true);
            const record = responseData(await expectResponse(get('/records/' + recordId, host), 200));
            assert.include(record, { recordId, endReason: 'PLAYER_LEFT' });
            assert.deepEqual(record.participants.map(user => user.userId), [host.id, guest.id]);
            await expectResponse(get('/records/999999', host), 404);
        });
    });

    describe('핵심 API', () => {
        it('전투 행동 제출 - 전원이 제출하면 한 번 판정하고 재전송에는 같은 결과를 반환한다 (POST /api/battles/:battleId/actions)', async () => {
            const game = await easyBattle(true);
            const path = game.battle + '/actions';
            const attack = { roundNumber: 1, action: 'ATTACK' };
            const pendingRound = responseData(await expectResponse(post(path, game.host, attack), 200, attack));
            assert.include(pendingRound, { resolved: false, submittedCount: 1, requiredCount: 2 });
            const repeatedAttack = responseData(await post(path, game.host, attack).expect(200));
            assert.deepEqual(repeatedAttack, pendingRound);

            const changedAction = { roundNumber: attack.roundNumber, action: 'HEAL' };
            const rejection = await expectResponse(post(path, game.host, changedAction), 409, changedAction);
            assert.equal(rejection.body.error.code, 'ACTION_ALREADY_SUBMITTED');

            const resolved = responseData(await expectResponse(post(path, game.guest, attack), 200, attack));
            assert.include(resolved, { resolved: true, battleStatus: 'WON', gainedScore: 1, score: 1 });
            assert.exists(resolved.result.events);
            console.log('전원 제출 후 라운드 확정 및 전투 결과 반환 검증');

            const replay = responseData(await expectResponse(post(path, game.host, attack), 200, attack));
            assert.deepEqual(replay, resolved);
            console.log('다른 행동의 중복 거절 및 같은 행동의 재전송 응답 검증');
        });

        it('방 선택 - 방장이 현재 층의 방을 고르면 전투가 한 건 생성된다 (POST /api/activities/:activityId/rooms/select)', async () => {
            const game = await exploration(true);
            const path = game.activity + '/rooms/select';
            const roomChoice = await roomInput(game);
            const forbidden = await expectResponse(post(path, game.guest, roomChoice), 403, roomChoice);
            assert.equal(forbidden.body.error.code, 'HOST_ONLY');
            console.log('일반 참가자의 선택 거절 및 방장 권한 검증');

            const missingRoom = { floor: roomChoice.floor, roomId: '999999999' };
            const stale = await expectResponse(post(path, game.host, missingRoom), 409, missingRoom);
            assert.equal(stale.body.error.code, 'STALE_ROOM');
            const where = { activity_id: game.activityId };
            const battlesBefore = await models.Battle.findAll({ where });
            assert.equal(battlesBefore.length, 0);
            console.log('존재하지 않는 방의 선택 거절 검증');

            const battleStart = responseData(await expectResponse(post(path, game.host, roomChoice), 200, roomChoice));
            assert.include(battleStart, { activityId: game.activityId, status: 'IN_BATTLE', floor: 1 });
            const activeBattle = responseData(await get('/battles/' + battleStart.battleId, game.host).expect(200));
            assert.include(activeBattle, { battleId: battleStart.battleId, status: 'ACTIVE', roundNumber: 1 });
            const battlesAfter = await models.Battle.findAll({ where });
            assert.equal(battlesAfter.length, 1);
            console.log('전투 한 건 생성 및 IN_BATTLE 상태 전환 검증');
        });

        it('보상 선택 - 개인별로 능력치를 한 번 적용하고 전원이 고르면 다음 층으로 이동한다 (POST /api/activities/:activityId/rewards/select)', async () => {
            const { host, guest, activity } = await wonBattle(true);
            const path = activity + '/rewards/select';
            const offer = responseData(await get(activity + '/rewards', host).expect(200));
            const option = offer.options[0];
            const { stat } = rewards[option.code];
            const rewardChoice = { floor: 1, choices: [option.code] };
            const playersBefore = responseData(await get(activity + '/players', host).expect(200)).players;

            const missingReward = { floor: 1, choices: ['MISSING_REWARD'] };
            const rejected = await expectResponse(post(path, host, missingReward), 422, missingReward);
            assert.equal(rejected.body.error.code, 'INVALID_REWARD');
            console.log('제공되지 않은 보상 선택 거절 검증');

            const hostSelection = responseData(await expectResponse(post(path, host, rewardChoice), 200, rewardChoice));
            assert.include(hostSelection, { accepted: true, status: 'REWARD_SELECTION', floor: 1 });
            const repeatedChoice = responseData(await post(path, host, rewardChoice).expect(200));
            assert.deepEqual(repeatedChoice, hostSelection);
            const pending = responseData(await get(activity + '/rewards', host).expect(200));
            assert.include(pending, { submittedCount: 1, requiredCount: 2 });
            assert.deepEqual(pending.mySelection, rewardChoice.choices);
            const playersAfter = responseData(await get(activity + '/players', host).expect(200)).players;
            assert.equal(playersAfter[0][stat], playersBefore[0][stat] + option.amount);
            assert.equal(playersAfter[1][stat], playersBefore[1][stat]);
            console.log(stat + ' 능력치 반영 및 한 명 제출 시 1층 유지 검증');

            const nextFloor = responseData(await expectResponse(post(path, guest, rewardChoice), 200, rewardChoice));
            assert.include(nextFloor, { accepted: true, status: 'ROOM_SELECTION', floor: 2 });
            assert.equal(responseData(await get(activity + '/map', host).expect(200)).floor, 2);
            const changedChoice = { floor: 1, choices: [offer.options[1].code] };
            await post(path, guest, changedChoice).expect(409);
            const retry = responseData(await post(path, guest, rewardChoice).expect(200));
            assert.deepEqual(retry, nextFloor);
            const players = responseData(await get(activity + '/players', host).expect(200)).players;
            assert.equal(players[0][stat], playersBefore[0][stat] + option.amount);
            assert.equal(players[1][stat], playersBefore[1][stat] + option.amount);
            console.log('전원 선택 완료 및 2층 진행 검증');
        });
    });

    describe('탐험 진행', () => {
        it('1층부터 10층까지 승리하면 11층에서 난이도 2단계와 10점이 된다', async () => {
            const { activity, host } = await exploration();
            for (let floor = 1; floor <= 10; floor++) {
                const room = await roomInput({ activity, host });
                assert.equal(room.floor, floor);
                const selected = responseData(await post(activity + '/rooms/select', host, room).expect(200));
                const path = '/battles/' + selected.battleId;
                const current = responseData(await get(path, host).expect(200));
                if (floor === 5) assert.equal(current.multiplier, 2);
                if (floor === 10) assert.equal(current.multiplier, 3);

                // 특수층의 방어까지 고려해 한 번에 쓰러지는 상대를 준비합니다.
                await setMonster(selected.battleId, 1, 1);
                const input = { roundNumber: 1, action: 'ATTACK' };
                const roundResult = responseData(await post(path + '/actions', host, input).expect(200));
                assert.equal(roundResult.score, floor);

                const offer = responseData(await get(activity + '/rewards', host).expect(200));
                const choices = [offer.options[0].code];
                if (floor % 5 === 0) choices.push(offer.options[1].code);
                assert.equal(offer.pickCount, choices.length);
                const reward = { floor, choices };
                const next = responseData(await post(activity + '/rewards/select', host, reward).expect(200));
                assert.equal(next.floor, floor + 1);
                if (floor % 5 === 0) {
                    const reversed = { floor, choices: [choices[1], choices[0]] };
                    const retry = await post(activity + '/rewards/select', host, reversed).expect(200);
                    assert.deepEqual(responseData(retry), next);
                }
            }
            const state = responseData(await get(activity, host).expect(200));
            assert.include(state, { floor: 11, stage: 2, score: 10, clearedFloors: 10 });
            const end = responseData(await post(activity + '/leave', host).expect(200));
            const record = responseData(await get('/records/' + end.recordId, host).expect(200));
            assert.include(record, { score: 10, reachedFloor: 11, clearedFloors: 10 });
        });

        it('쓰러진 참가자는 행동하지 않고 동료 승리 후 보상을 고르면 부활한다', async () => {
            const game = await battle(true);
            const { host, guest, activity } = game;
            await setMonster(game.battleId, 1, 200);
            const path = game.battle + '/actions';
            const heal = { roundNumber: 1, action: 'HEAL' };
            await post(path, host, heal).expect(200);
            const first = responseData(await post(path, guest, heal).expect(200));
            assert.equal(first.battleStatus, 'ACTIVE');
            const dead = first.result.players[0].alive ? guest : host;
            const alive = dead === host ? guest : host;
            const view = responseData(await get(game.battle, dead).expect(200));
            assert.equal(view.requiredCount, 1);
            assert.equal(view.availableActions.length, 0);
            const attack = { roundNumber: 2, action: 'ATTACK' };
            await post(path, dead, attack).expect(409);
            const win = responseData(await post(path, alive, attack).expect(200));
            assert.equal(win.battleStatus, 'WON');
            const offer = responseData(await get(activity + '/rewards', dead).expect(200));
            const reward = { floor: 1, choices: [offer.options[0].code] };
            await post(activity + '/rewards/select', alive, reward).expect(200);
            await post(activity + '/rewards/select', dead, reward).expect(200);
            const next = responseData(await get(activity, dead).expect(200));
            assert.equal(next.floor, 2);
            for (const player of next.players) {
                if (player.userId === dead.id) assert.equal(player.hp, player.maxHp);
                else assert.equal(player.hp, 100);
            }
        });

        it('전멸 시 한 번만 기록하고 재전송에도 같은 결과를 돌려준다', async () => {
            const game = await battle();
            await setMonster(game.battleId, 30, 200);
            const path = game.battle + '/actions';
            const input = { roundNumber: 1, action: 'HEAL' };
            const loss = responseData(await post(path, game.host, input).expect(200));
            assert.include(loss, { battleStatus: 'LOST', activityStatus: 'FINISHED' });
            assert.exists(loss.recordId);
            const replay = responseData(await post(path, game.host, input).expect(200));
            assert.deepEqual(replay, loss);
            await get(game.activity + '/rewards', game.host).expect(409);
            const records = responseData(await get('/records/me', game.host).expect(200));
            assert.equal(records.total, 1);
            assert.include(records.items[0], { score: 0, endReason: 'DEFEAT' });
            assert.equal(responseData(await get('/auth/me', game.host).expect(200)).activeActivityId, null);
        });

        it('접속이 끊긴 참가자가 있으면 탐험을 종료하고 두 사람의 참가 정보를 해제한다', async () => {
            const { host, guest, activity } = await exploration(true);
            await models.ActivityPlayer.update({ last_seen_at: new Date(Date.now() - 130000) },
                { where: { user_id: guest.id } });
            await runCleanup();
            const state = responseData(await get(activity, host).expect(200));
            assert.include(state, { status: 'FINISHED', endReason: 'DISCONNECTED' });
            for (const user of [host, guest])
                assert.equal(responseData(await get('/auth/me', user).expect(200)).activeActivityId, null);
        });
    });

    describe('게임 기록 보호', () => {
        it('전적 생성 실패 시 전투와 참가 정보 유지 검증', async () => {
            const game = await battle(true);
            const where = { activity_id: game.activityId };
            const duplicate = await models.Record.create({
                activity_id: game.activityId, score_units: 0, end_reason: 'PLAYER_LEFT'
            });
            await expectResponse(post(game.activity + '/leave', game.host), 409, {});
            assert.equal((await models.Activity.findOne({ where: { id: game.activityId } })).status, 'IN_BATTLE');
            assert.equal((await models.ActiveMembership.findAll({ where })).length, 2);
            await duplicate.destroy();

            // 참가자를 중복 저장하면 복합 기본키 제약으로 두 번째 저장이 실패합니다.
            const session = await loadSession(game.activityId);
            session.finish('PLAYER_LEFT');
            const participants = session.players;
            participants[1].userId = participants[0].userId;
            try {
                await recordFinished(session);
                assert.fail('같은 참가자를 두 번 저장할 수 없습니다.');
            } catch (err) {
                assert.equal(err.name, 'SequelizeUniqueConstraintError');
            }
            assert.equal((await models.Record.findAll({ where })).length, 0);
            assert.equal((await models.ActiveMembership.findAll({ where })).length, 2);
            await post(game.activity + '/leave', game.host).expect(200);
            assert.equal((await models.Record.findAll({ where })).length, 1);
        });

        it('활동 상세 정리 - 접근 제한 및 전적 보존 검증', async () => {
            const { host, activityId, activity, recordId } = await finishedGame();
            const outsider = await login();
            await models.Activity.update(
                { ended_at: new Date(Date.now() - 601000) },
                { where: { id: activityId } }
            );
            await runCleanup();
            assert.exists((await models.Activity.findOne({ where: { id: activityId } })).purged_at);
            await expectResponse(get(activity, host), 410);
            await expectResponse(get(activity, outsider), 403);
            await expectResponse(get('/records/' + recordId, host), 200);
        });
    });
});

