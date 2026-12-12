const assert = require('chai').assert;
const request = require('supertest');
const {
    app, models, testKakao, kakao, passport, prepareDatabase, removeDatabase, data, get, post,
    kakaoStart, callback, loginState, nextCode, login,
    waitingRoom, exploration, roomInput, battle, easyBattle, wonBattle, finishedGame
} = require('./support/api');
const { rewards } = require('../src/game/rules');
const { recordFinished } = require('../src/game/finish');
const { loadSession } = require('../src/game/state');
const { runCleanup } = require('../src/game/cleanup');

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
    this.timeout(30000);
    let exchanges;
    let checks;

    before(prepareDatabase);
    after(removeDatabase);
    beforeEach(() => {
        exchanges = [];
        checks = [];
    });
    afterEach(function () {
        if (!exchanges.length) return;
        const test = this.currentTest;
        const label = test.parent.title === '핵심 API' ? '핵심 API' : 'API';
        console.log('\n[' + label + '] ' + test.title);
        for (const { method, path, input, status, body } of exchanges) {
            console.log('\n' + method + ' ' + path);
            console.log('Request:\n' + JSON.stringify(input, null, 2));
            console.log('\nHTTP Status: ' + status);
            console.log('\nResponse:\n' + JSON.stringify(body, null, 2));
        }
        if (checks.length) console.log('\n' + checks.map(text => '✔ ' + text).join('\n'));
    });

    // 대상 API의 응답만 기록하고 데이터 준비 요청은 출력에서 생략합니다.
    async function observe(query, status, input = null) {
        const response = await query;
        const { method, path } = response.req;
        const body = response.headers.location
            ? { location: response.headers.location }
            : response.body;
        exchanges.push({ method, path, input, status: response.status, body });
        assert.equal(response.status, status, method + ' ' + path);
        return response;
    }

    it('라우터 5개의 29개 메서드와 경로를 HTTP 요청으로 확인한다', async () => {
        const { agent } = await login();
        assert.lengthOf(Object.keys(routes), 5);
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
            passport.use(kakao);
            let response;
            try {
                response = await observe(kakaoStart(request.agent(app)), 302);
            } finally {
                passport.use('kakao', testKakao);
            }
            assert.equal(new URL(response.headers.location).hostname, 'kauth.kakao.com');
            assert.isNotEmpty(loginState(response));
        });

        it('카카오 콜백 - 계정·세션 생성 및 중복 방지 검증 (GET /api/auth/kakao/callback)', async () => {
            const agent = request.agent(app);
            const state = loginState(await kakaoStart(agent).expect(302));
            const input = { code: nextCode(), state };
            const response = await observe(callback(agent, input), 302, input);
            assert.equal(response.headers.location, '/');

            const me = data(await agent.get('/api/auth/me').expect(200));
            assert.equal(me.nickname, input.code);
            await login(input.code);
            await callback(agent, input).expect(302).expect('Location', '/?login=state');
            assert.equal(await models.User.count({ where: { kakao_id: input.code } }), 1);
        });

        it('내 계정 조회 - 로그인 사용자와 활동 정보 검증 (GET /api/auth/me)', async () => {
            const code = nextCode();
            const user = await login(code);
            const me = data(await observe(get('/auth/me', user), 200));
            assert.equal(me.userId, user.id);
            assert.equal(me.nickname, code);
            assert.isNull(me.activeActivityId);
        });

        it('로그아웃 - 활동 이탈 및 세션 폐기 검증 (POST /api/auth/logout)', async () => {
            const { host, activityId } = await exploration();
            const query = host.agent.post('/api/auth/logout')
                .set('X-AIAIA-Request', '1');
            assert.isTrue(data(await observe(query, 200)).loggedOut);
            assert.equal((await models.Activity.findByPk(activityId)).status, 'FINISHED');
            await get('/auth/me', host).expect(401);
        });

        it('닉네임 수정 - 본인 정보 수정과 입력 검증 (POST /api/auth/update)', async () => {
            const user = await login();
            await request(app).post('/api/auth/update').expect(401);
            await user.agent.post('/api/auth/update').expect(403);
            await post('/auth/update', user, { nickname: '   ' }).expect(400);
            await post('/auth/update', user, { nickname: '가'.repeat(41) }).expect(400);
            const input = { nickname: '탐험가', userId: '999999' };
            const result = data(await observe(post('/auth/update', user, input), 200, input));
            assert.equal(result.nickname, input.nickname);
            const me = data(await get('/auth/me', user).expect(200));
            assert.include(me, { userId: user.id, nickname: input.nickname });
        });
    });

    describe('대기방', () => {
        it('대기방 생성 - 이름 저장 및 중복 참가 방지 검증 (POST /api/lobbies)', async () => {
            const host = await login();
            const input = { name: '평가용 대기방' };
            const created = data(await observe(post('/lobbies', host, input), 201, input));
            assert.equal(created.status, 'WAITING');
            assert.equal(created.hostId, host.id);
            assert.equal((await models.Activity.findByPk(created.activityId)).name, input.name);
            await observe(post('/lobbies', host), 409, {});
        });

        it('대기방 목록 - 참가 가능한 방과 페이징 검증 (GET /api/lobbies)', async () => {
            const { host, activityId } = await waitingRoom();
            const result = data(await observe(get('/lobbies?page=1&limit=10', host), 200));
            const listed = result.items.find(item => item.activityId === activityId);
            assert.include(listed, { hostId: host.id, playerCount: 1, maxPlayers: 2 });
            assert.include(result, { page: 1, limit: 10 });
        });

        it('대기방 참가 - 동시 요청의 정원 제한 검증 (POST /api/lobbies/:activityId/join)', async () => {
            const { host, lobby, activity } = await waitingRoom();
            const guests = await Promise.all([login(), login()]);
            const responses = await Promise.all(guests.map(guest => post(lobby + '/join', guest)));
            responses.sort((a, b) => a.status - b.status);
            await observe(responses[0], 200, {});
            await observe(responses[1], 409, {});
            assert.lengthOf(data(await get(activity, host).expect(200)).players, 2);
        });

        it('대기방 이탈 - 참가 해제, 재참가와 방장 퇴장을 검증한다 (POST /api/lobbies/:activityId/leave)', async () => {
            const { host, guest, lobby, activity, activityId } = await waitingRoom(true);
            const leave = lobby + '/leave';
            await request(app).post('/api' + leave).expect(401);
            await post('/lobbies/invalid/leave', host).expect(400);

            const left = data(await observe(post(leave, guest), 200, {}));
            assert.deepEqual(left, { activityId, result: 'LEFT' });
            assert.isNull(data(await get('/auth/me', guest).expect(200)).activeActivityId);
            assert.lengthOf(data(await get(activity, host).expect(200)).players, 1);
            await post(leave, guest).expect(403);
            assert.isNull(await models.ActiveMembership.findByPk(guest.id));
            await post(lobby + '/join', guest).expect(200);

            const cancelled = data(await observe(post(leave, host), 200, {}));
            assert.deepEqual(cancelled, { activityId, result: 'CANCELLED' });
            await post(leave, host).expect(404);
            for (const user of [host, guest])
                assert.isNull(data(await get('/auth/me', user).expect(200)).activeActivityId);
        });

        it('게임 시작 - 방장 권한 및 첫 층 준비 검증 (POST /api/lobbies/:activityId/start)', async () => {
            const { host, guest, lobby, activityId, activity } = await waitingRoom(true);
            await observe(post(lobby + '/start', guest), 403, {});
            const started = data(await observe(post(lobby + '/start', host), 200, {}));
            assert.include(started, { activityId, status: 'ROOM_SELECTION', floor: 1 });
            const rejected = await observe(post(lobby + '/leave', host), 409, {});
            assert.equal(rejected.body.error.code, 'INVALID_STATE');
            assert.equal(data(await get(activity, host).expect(200)).status, 'ROOM_SELECTION');
        });
    });

    describe('활동', () => {
        it('활동 상세 - 대기방 공개 및 시작 후 접근 제한 검증 (GET /api/activities/:activityId)', async () => {
            const { host, activityId, activity, lobby } = await waitingRoom();
            const outsider = await login();
            const waiting = data(await observe(get(activity, outsider), 200));
            assert.include(waiting, { activityId, status: 'WAITING' });
            await post(lobby + '/start', host).expect(200);
            await observe(get(activity, outsider), 403);
        });

        it('활동 이탈 - 참가 해제 및 전투기록 저장 검증 (POST /api/activities/:activityId/leave)', async () => {
            const { host, activityId, activity } = await exploration();
            const left = data(await observe(post(activity + '/leave', host), 200, {}));
            assert.isNotNull(left.recordId);
            assert.equal((await models.Activity.findByPk(activityId)).status, 'FINISHED');
            assert.isNull(await models.ActiveMembership.findByPk(host.id));
            assert.equal((await models.Record.findByPk(left.recordId)).end_reason, 'PLAYER_LEFT');
        });

        it('능력치 조회 - 참가자와 초기 체력 검증 (GET /api/activities/:activityId/players)', async () => {
            const { host, activity } = await exploration();
            const { players } = data(await observe(get(activity + '/players', host), 200));
            assert.lengthOf(players, 1);
            assert.include(players[0], { userId: host.id, hp: 100, isHost: true });
        });

        it('지도 조회 - 현재 층의 탐험 방 구성 검증 (GET /api/activities/:activityId/map)', async () => {
            const { host, activity } = await exploration();
            const map = data(await observe(get(activity + '/map', host), 200));
            assert.equal(map.floor, 1);
            assert.lengthOf(map.rooms, 3);
            assert.isNull(map.selectedRoomId);
        });

        it('보상 선택지 조회 - 선택지와 제출 현황 검증 (GET /api/activities/:activityId/rewards)', async () => {
            const { host, activity } = await wonBattle();
            const offer = data(await observe(get(activity + '/rewards', host), 200));
            assert.include(offer, { floor: 1, pickCount: 1, submittedCount: 0, requiredCount: 1 });
            assert.lengthOf(offer.options, 3);
            assert.isNull(offer.mySelection);
        });
    });

    describe('전투', () => {
        it('몬스터 도감 - 초기 몬스터 목록 검증 (GET /api/battles/monsters)', async () => {
            const user = await login();
            const { items } = data(await observe(get('/battles/monsters', user), 200));
            assert.lengthOf(items, 5);
            assert.include(items.map(item => item.monsterId), 'slime');
        });

        it('몬스터 상세 - 능력치와 미등록 ID 검증 (GET /api/battles/monsters/:monsterId)', async () => {
            const user = await login();
            const monster = data(await observe(get('/battles/monsters/slime', user), 200));
            assert.equal(monster.monsterId, 'slime');
            assert.isAbove(monster.maxHp, 0);
            await observe(get('/battles/monsters/missing', user), 404);
        });

        it('현재 전투 조회 - 방 선택 전후의 전투 ID 검증 (GET /api/battles/active)', async () => {
            const game = await exploration();
            const query = '/battles/active?activityId=' + game.activityId;
            assert.isNull(data(await observe(get(query, game.host), 200)).battleId);

            const input = await roomInput(game);
            const selected = data(
                await post(game.activity + '/rooms/select', game.host, input).expect(200)
            );
            const active = data(await observe(get(query, game.host), 200));
            assert.deepEqual(active, { activityId: game.activityId, battleId: selected.battleId });
        });

        it('전투 상태 - 참여자 조회와 비참가자 거절 검증 (GET /api/battles/:battleId)', async () => {
            const game = await battle();
            const view = data(await observe(get(game.battle, game.host), 200));
            assert.include(view, { battleId: game.battleId, roundNumber: 1, status: 'ACTIVE' });
            assert.lengthOf(view.players, 1);
            await observe(get(game.battle, await login()), 403);
        });

        it('라운드 결과 - 확정 전 대기 및 저장된 결과 검증 (GET /api/battles/:battleId/rounds/:roundNumber)', async () => {
            const game = await easyBattle();
            const round = game.battle + '/rounds/1';
            await observe(get(round, game.host), 409);

            const input = { roundNumber: 1, action: 'ATTACK' };
            const resolved = data(await post(game.battle + '/actions', game.host, input).expect(200));
            assert.isTrue(resolved.resolved);
            assert.deepEqual(data(await observe(get(round, game.host), 200)), resolved);
        });
    });

    describe('전투기록', () => {
        it('전투기록 목록 - 기록 포함 및 페이지 입력 검증 (GET /api/records)', async () => {
            const { host, recordId } = await finishedGame();
            const records = data(await observe(get('/records?page=1&limit=10', host), 200));
            assert.include(records.items.map(item => item.recordId), recordId);
            assert.include(records, { page: 1, limit: 10 });
            await observe(get('/records?page=0', host), 400);
        });

        it('내 전투기록 - 참가 기록 필터 검증 (GET /api/records/me)', async () => {
            const { guest, recordId } = await finishedGame(true);
            const mine = data(await observe(get('/records/me', guest), 200));
            assert.deepEqual(mine.items.map(item => item.recordId), [recordId]);
            const outsider = data(await observe(get('/records/me', await login()), 200));
            assert.equal(outsider.total, 0);
        });

        it('사용자별 전투기록 - 지정한 사용자의 참가 기록 검증 (GET /api/records/users/:userId)', async () => {
            const { host, guest, recordId } = await finishedGame(true);
            const result = data(await observe(get('/records/users/' + guest.id, host), 200));
            assert.deepEqual(result.items.map(item => item.recordId), [recordId]);
        });

        it('전체 랭킹 - 기록 순위와 순서 검증 (GET /api/records/rankings)', async () => {
            const { host, recordId } = await finishedGame();
            // 예전 배율 점수가 더 커도 클리어한 방 수가 순위를 결정합니다.
            await models.Record.update({ score_units: 999, cleared_floors: 2, reached_floor: 3 },
                { where: { id: recordId } });
            const room = data(await post('/lobbies', host).expect(201));
            await post('/lobbies/' + room.activityId + '/start', host).expect(200);
            const other = data(await post('/activities/' + room.activityId + '/leave', host).expect(200));
            await models.Record.update({ score_units: 3, cleared_floors: 3, reached_floor: 4 },
                { where: { id: other.recordId } });
            const ranking = data(await observe(get('/records/rankings?limit=100', host), 200));
            const older = ranking.items.find(item => item.recordId === recordId);
            const newer = ranking.items.find(item => item.recordId === other.recordId);
            assert.equal(older.score, 2);
            assert.equal(newer.score, 3);
            assert.isBelow(newer.rank, older.rank);
            const second = data(await get('/records/rankings/me?page=2&limit=1', host).expect(200));
            assert.include(second.items[0], { recordId, score: 2, rank: older.rank });
            assert.include(ranking.items.map(item => item.recordId), recordId);
            assert.deepEqual(ranking.items.map(item => item.rank), ranking.items.map((_, i) => i + 1));
        });

        it('내 랭킹 - 전체 순위를 유지한 참가 기록 검증 (GET /api/records/rankings/me)', async () => {
            const { host, recordId } = await finishedGame();
            const mine = data(await observe(get('/records/rankings/me', host), 200));
            const all = data(await get('/records/rankings?limit=100', host).expect(200));
            const expected = all.items.find(item => item.recordId === recordId);
            assert.lengthOf(mine.items, 1);
            assert.include(mine.items[0], { recordId, rank: expected.rank });
        });

        it('전투기록 상세 - 참가자와 종료 사유 및 404 검증 (GET /api/records/:recordId)', async () => {
            const { host, guest, recordId } = await finishedGame(true);
            const record = data(await observe(get('/records/' + recordId, host), 200));
            assert.include(record, { recordId, endReason: 'PLAYER_LEFT' });
            assert.sameMembers(record.participants.map(user => user.userId), [host.id, guest.id]);
            await observe(get('/records/999999', host), 404);
        });
    });

    describe('핵심 API', () => {
        it('전투 행동 제출 - 전원 제출 및 재전송 검증 (POST /api/battles/:battleId/actions)', async () => {
            const game = await easyBattle(true);
            const path = game.battle + '/actions';
            const input = { roundNumber: 1, action: 'ATTACK' };
            const first = data(await observe(post(path, game.host, input), 200, input));
            assert.include(first, { resolved: false, submittedCount: 1, requiredCount: 2 });
            checks.push('첫 참가자 행동 접수 및 전원 제출 대기 검증');

            const duplicate = { roundNumber: input.roundNumber, action: 'HEAL' };
            const denied = await observe(post(path, game.host, duplicate), 409, duplicate);
            assert.equal(denied.body.error.code, 'ACTION_ALREADY_SUBMITTED');

            const resolved = data(await observe(post(path, game.guest, input), 200, input));
            assert.include(resolved, { resolved: true, battleStatus: 'WON', gainedScore: 1, score: 1 });
            assert.isObject(resolved.result);
            checks.push('전원 제출 후 라운드 확정 및 전투 결과 반환 검증');

            const replay = data(await observe(post(path, game.host, input), 200, input));
            assert.deepEqual(replay, resolved);
            checks.push('다른 행동의 중복 거절 및 같은 행동의 재전송 응답 검증');
        });

        it('방 선택 - 방장 권한 및 전투 생성 검증 (POST /api/activities/:activityId/rooms/select)', async () => {
            const game = await exploration(true);
            const path = game.activity + '/rooms/select';
            const input = await roomInput(game);
            const forbidden = await observe(post(path, game.guest, input), 403, input);
            assert.equal(forbidden.body.error.code, 'HOST_ONLY');
            checks.push('일반 참가자의 선택 거절 및 방장 권한 검증');

            const invalid = { floor: input.floor, roomId: '999999999' };
            const stale = await observe(post(path, game.host, invalid), 409, invalid);
            assert.equal(stale.body.error.code, 'STALE_ROOM');
            assert.equal(await models.Battle.count({ where: { activity_id: game.activityId } }), 0);
            checks.push('존재하지 않는 방의 선택 거절 검증');

            const selected = data(await observe(post(path, game.host, input), 200, input));
            assert.include(selected, { activityId: game.activityId, status: 'IN_BATTLE', floor: 1 });
            const view = data(await get('/battles/' + selected.battleId, game.host).expect(200));
            assert.include(view, { battleId: selected.battleId, status: 'ACTIVE', roundNumber: 1 });
            assert.equal(await models.Battle.count({ where: { activity_id: game.activityId } }), 1);
            checks.push('전투 한 건 생성 및 IN_BATTLE 상태 전환 검증');
        });

        it('보상 선택 - 능력치 반영 및 다음 층 진행 검증 (POST /api/activities/:activityId/rewards/select)', async () => {
            const { host, guest, activity } = await wonBattle(true);
            const path = activity + '/rewards/select';
            const offer = data(await get(activity + '/rewards', host).expect(200));
            const option = offer.options[0];
            const [field] = rewards[option.code];
            const input = { floor: 1, choices: [option.code] };
            const playersBefore = data(await get(activity + '/players', host).expect(200)).players;

            const invalid = { floor: 1, choices: ['MISSING_REWARD'] };
            const rejected = await observe(post(path, host, invalid), 422, invalid);
            assert.equal(rejected.body.error.code, 'INVALID_REWARD');
            checks.push('제공되지 않은 보상 선택 거절 검증');

            const first = data(await observe(post(path, host, input), 200, input));
            assert.include(first, { accepted: true, status: 'REWARD_SELECTION', floor: 1 });
            const pending = data(await get(activity + '/rewards', host).expect(200));
            assert.include(pending, { submittedCount: 1, requiredCount: 2 });
            assert.deepEqual(pending.mySelection, input.choices);
            const playersAfter = data(await get(activity + '/players', host).expect(200)).players;
            assert.equal(playersAfter[0][field], playersBefore[0][field] + option.amount);
            assert.equal(playersAfter[1][field], playersBefore[1][field]);
            checks.push(field + ' 능력치 반영 및 한 명 제출 시 1층 유지 검증');

            const completed = data(await observe(post(path, guest, input), 200, input));
            assert.include(completed, { accepted: true, status: 'ROOM_SELECTION', floor: 2 });
            assert.equal(data(await get(activity + '/map', host).expect(200)).floor, 2);
            const players = data(await get(activity + '/players', host).expect(200)).players;
            assert.equal(players[0][field], playersBefore[0][field] + option.amount);
            assert.equal(players[1][field], playersBefore[1][field] + option.amount);
            checks.push('전원 선택 완료 및 2층 진행 검증');
        });
    });

    describe('게임 기록 보호', () => {
        it('전적 생성 실패 시 전투와 참가 정보 유지 검증', async () => {
            const game = await battle(true);
            const where = { activity_id: game.activityId };
            const duplicate = await models.Record.create({
                activity_id: game.activityId, score_units: 0, end_reason: 'PLAYER_LEFT'
            });
            await observe(post(game.activity + '/leave', game.host), 409, {});
            assert.equal((await models.Activity.findByPk(game.activityId)).status, 'IN_BATTLE');
            assert.equal(await models.ActiveMembership.count({ where }), 2);
            await duplicate.destroy();

            // 참가자를 중복 저장하면 복합 기본키 제약으로 두 번째 저장이 실패합니다.
            const session = await loadSession(game.activityId);
            session.finish('PLAYER_LEFT', Date.now());
            const participants = session.changes.finished.participants;
            participants[1].userId = participants[0].userId;
            try {
                await recordFinished(session);
                assert.fail('같은 참가자를 두 번 저장할 수 없습니다.');
            } catch (err) {
                assert.equal(err.name, 'SequelizeUniqueConstraintError');
            }
            assert.equal(await models.Record.count({ where }), 0);
            assert.equal(await models.ActiveMembership.count({ where }), 2);
            await post(game.activity + '/leave', game.host).expect(200);
            assert.equal(await models.Record.count({ where }), 1);
        });

        it('활동 상세 정리 - 접근 제한 및 전적 보존 검증', async () => {
            const { host, activityId, activity, recordId } = await finishedGame();
            const outsider = await login();
            await models.Activity.update(
                { ended_at: new Date(Date.now() - 601000) },
                { where: { id: activityId } }
            );
            await runCleanup();
            assert.isNotNull((await models.Activity.findByPk(activityId)).purged_at);
            await observe(get(activity, host), 410);
            await observe(get(activity, outsider), 403);
            await observe(get('/records/' + recordId, host), 200);
        });
    });
});

