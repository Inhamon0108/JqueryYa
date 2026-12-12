const passport = require('passport');
const assert = require('chai').assert;
const request = require('supertest');
require('dotenv').config();

// 실행마다 로컬 MySQL에 고유한 테스트 DB를 준비합니다.
const testDatabase = 'aiaia_class_test_' + Date.now() + '_' + process.pid;
process.env.DB_NAME = testDatabase;
process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = process.env.RPG_TEST_MYSQL_PORT || process.env.DB_PORT || '3306';
process.env.DB_USER = process.env.RPG_TEST_MYSQL_USER || process.env.DB_USER || 'root';
if (process.env.RPG_TEST_MYSQL_PASSWORD !== undefined)
    process.env.DB_PASSWORD = process.env.RPG_TEST_MYSQL_PASSWORD;
process.env.COOKIE_SECRET = 'class-test-signing-secret-at-least-32-characters';
process.env.KAKAO_REST_API_KEY = 'class-test-key';
process.env.KAKAO_REDIRECT_URI = 'http://127.0.0.1:3200/api/auth/kakao/callback';

const app = require('../../src/app');
const models = require('../../src/models');
const { connect, database } = require('../../src/models/database');
const { kakao, findUser } = require('../../src/passport/kakao');
const migrateDatabase = require('../../src/models/setup/migrate-db');
const seedDatabase = require('../../src/models/setup/seed-db');

// 테스트에서만 로그인 성공을 재현합니다. 실제 인가 URL과 잘못된 state는 별도로 확인합니다.
const testKakao = {
    async authenticate(req) {
        if (!req.query.code) {
            const state = String(++stateId);
            req.session.testState = state;
            return this.redirect('/test-login?state=' + state);
        }
        if (!req.session.testState || req.query.state !== req.session.testState) return this.fail();
        delete req.session.testState;
        try {
            const user = await findUser({ id: req.query.code, username: req.query.code });
            if (!user) return this.fail();
            this.success(user);
        } catch (error) {
            this.error(error);
        }
    }
};
let stateId = 0;
let created = false;
let kakaoId = 10000;

async function prepareDatabase() {
    assert.equal(database, testDatabase, '임시 테스트 DB 확인');
    const connection = connect(null);
    try {
        await connection.query('CREATE DATABASE `' + testDatabase + '`');
        created = true;
    } finally {
        await connection.close();
    }
    await migrateDatabase();
    await seedDatabase();
    passport.use('kakao', testKakao);
}

async function removeDatabase() {
    passport.use(kakao);
    try {
        await models.sequelize.close();
    } finally {
        if (created) {
            assert.equal(database, testDatabase, '정리 대상은 이번 테스트의 DB');
            const connection = connect(null);
            try {
                await connection.query('DROP DATABASE `' + testDatabase + '`');
            } finally {
                await connection.close();
            }
        }
    }
}

function data(response) {
    assert.isTrue(response.body.ok);
    return response.body.data;
}

const get = (path, user) => user.agent.get('/api' + path);
const post = (path, user, body = {}) =>
    user.agent.post('/api' + path).set('X-AIAIA-Request', '1').send(body);

const kakaoStart = agent => agent.get('/api/auth/kakao').set('Host', '127.0.0.1:3200');
const callback = (agent, query) => agent.get('/api/auth/kakao/callback').query(query);
const loginState = response => new URL(response.headers.location, 'http://127.0.0.1:3200').searchParams.get('state');
const nextCode = () => String(++kakaoId);

async function login(code = nextCode()) {
    const agent = request.agent(app);
    const state = loginState(await kakaoStart(agent).expect(302));
    await callback(agent, { code, state }).expect(302).expect('Location', '/');
    const me = data(await agent.get('/api/auth/me').expect(200));
    return { agent, id: me.userId };
}

async function waitingRoom(withGuest = false) {
    const host = await login();
    const { activityId } = data(await post('/lobbies', host).expect(201));
    const lobby = '/lobbies/' + activityId;
    const activity = '/activities/' + activityId;
    const game = { host, activityId, lobby, activity };

    if (withGuest) {
        game.guest = await login();
        await post(lobby + '/join', game.guest).expect(200);
    }

    return game;
}

async function exploration(withGuest = false) {
    const game = await waitingRoom(withGuest);
    await post(game.lobby + '/start', game.host).expect(200);
    return game;
}

async function roomInput(game) {
    const { floor, rooms } = data(await get(game.activity + '/map', game.host).expect(200));
    return { floor, roomId: rooms[0].roomId };
}

async function battle(withGuest = false) {
    const game = await exploration(withGuest);
    const input = await roomInput(game);
    const { battleId } = data(
        await post(game.activity + '/rooms/select', game.host, input).expect(200)
    );
    game.battleId = battleId;
    game.battle = '/battles/' + battleId;
    return game;
}

async function easyBattle(withGuest = false) {
    const game = await battle(withGuest);
    // 실제 전투 판정에서 첫 라운드에 승리하도록 테스트 몬스터 상태를 조정합니다.
    const row = await models.Battle.findByPk(game.battleId);
    const monster = row.monster_state;
    monster.hp = 1;
    monster.maxHp = 1;
    monster.defense = 0;
    monster.counterChance = 0;
    await models.Battle.update({ monster_state: monster }, { where: { id: game.battleId } });
    return game;
}

async function wonBattle(withGuest = false) {
    const game = await easyBattle(withGuest);
    const input = { roundNumber: 1, action: 'ATTACK' };
    const actions = game.battle + '/actions';
    let result = data(await post(actions, game.host, input).expect(200));
    if (game.guest) result = data(await post(actions, game.guest, input).expect(200));
    assert.equal(result.battleStatus, 'WON');
    return game;
}

async function finishedGame(withGuest = false) {
    const game = await exploration(withGuest);
    const { recordId } = data(await post(game.activity + '/leave', game.host).expect(200));
    game.recordId = recordId;
    return game;
}

module.exports = {
    app, models, testKakao, kakao, passport, prepareDatabase, removeDatabase, data, get, post,
    kakaoStart, callback, loginState, nextCode, login,
    waitingRoom, exploration, roomInput, battle, easyBattle, wonBattle, finishedGame
};

