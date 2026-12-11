const { randomUUID } = require('node:crypto');
const assert = require('chai').assert;
const request = require('supertest');
require('dotenv').config();

// 실행마다 로컬 MySQL에 고유한 테스트 DB를 준비합니다.
const testDatabase = 'aiaia_class_test_' + randomUUID().replaceAll('-', '');
Object.assign(process.env, {
    DB_NAME: testDatabase,
    DB_HOST: '127.0.0.1',
    DB_PORT: process.env.RPG_TEST_MYSQL_PORT || process.env.DB_PORT || '3306',
    DB_USER: process.env.RPG_TEST_MYSQL_USER || process.env.DB_USER || 'root',
    DB_PASSWORD: process.env.RPG_TEST_MYSQL_PASSWORD ?? process.env.DB_PASSWORD ?? '1234',
    JWT_SECRET: 'class-test-signing-secret-at-least-32-characters',
    KAKAO_REST_API_KEY: 'class-test-key',
    KAKAO_REDIRECT_URI: 'http://127.0.0.1:3200/api/auth/kakao/callback'
});

const app = require('../../src/app');
const models = require('../../src/models');
const { connect, database } = require('../../src/models/database');
const { kakao } = require('../../src/routes/helpers');
const { tokens } = require('../../src/auth/tokens');
const initDatabase = require('../../src/models/setup/init-db');
const migrateDatabase = require('../../src/models/setup/migrate-db');
const seedDatabase = require('../../src/models/setup/seed-db');

const originalProfile = kakao.profile;
let created = false;
let kakaoId = 10000;

async function prepareDatabase() {
    assert.equal(database, testDatabase, '임시 테스트 DB 확인');
    await initDatabase();
    created = true;
    await migrateDatabase();
    await seedDatabase();

    // 카카오에서 받는 응답만 대체하고 로그인 경로와 세션 저장은 검증합니다.
    kakao.profile = async code => ({ kakaoId: code, nickname: code });
}

async function removeDatabase() {
    kakao.profile = originalProfile;
    try {
        await models.sequelize.close();
    } finally {
        if (created) {
            assert.equal(database, testDatabase, '정리 대상은 이번 테스트의 DB');
            const connection = connect(null);
            try {
                await connection.getQueryInterface().dropDatabase(testDatabase);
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

const get = (path, user) =>
    request(app)
        .get('/api' + path)
        .auth(user.token, { type: 'bearer' });

const post = (path, user, body = {}) =>
    request(app)
        .post('/api' + path)
        .auth(user.token, { type: 'bearer' })
        .send(body);

const kakaoStart = agent => agent.get('/api/auth/kakao').set('Host', kakao.host);
const callback = (agent, query) => agent.get('/api/auth/kakao/callback').query(query);
const loginState = response => new URL(response.headers.location).searchParams.get('state');
const nextCode = () => String(++kakaoId);

function credentials(agent, response) {
    const cookie = response.headers['set-cookie'].find(value =>
        value.startsWith('aiaia_kakao_access=')
    );
    const token = cookie.split(';')[0].split('=')[1];
    const { id, sessionId } = tokens.verify(token);
    return { agent, token, id, sessionId };
}

async function login(code = nextCode()) {
    const agent = request.agent(app);
    const state = loginState(await kakaoStart(agent).expect(302));
    const response = await callback(agent, { code, state }).expect(303);
    return credentials(agent, response);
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
    return { ...game, battleId, battle: '/battles/' + battleId };
}

async function easyBattle(withGuest = false) {
    const game = await battle(withGuest);
    // 실제 전투 판정에서 첫 라운드에 승리하도록 테스트 몬스터 상태를 조정합니다.
    const row = await models.Battle.findByPk(game.battleId);
    await row.update({
        monster_state: { ...row.monster_state, hp: 1, maxHp: 1, defense: 0, counterChance: 0 }
    });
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
    return { ...game, recordId };
}

module.exports = {
    app, models, kakao, prepareDatabase, removeDatabase, data, get, post,
    kakaoStart, callback, loginState, nextCode, credentials, login,
    waitingRoom, exploration, roomInput, battle, easyBattle, wonBattle, finishedGame
};

