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

const app = require('../src/app');
const models = require('../src/models');
const { connect, database } = require('../src/models/database');
const { findUser } = require('../src/passport/kakao');
const { migrate, seed } = require('../src/models/setup');
const session = require('../src/passport');
const express = require('express');

// 테스트 전용 앱에서만 계정을 준비합니다. 실제 앱의 카카오 라우터는 그대로 둡니다.
const testApp = express();
testApp.post('/login', express.json(), session, passport.initialize(), async (req, res, next) => {
    try {
        const user = await findUser({ id: req.body.id, username: req.body.id });
        if (!user) return res.status(403).end();
        req.login(user, err => {
            if (err) return next(err);
            res.status(200).end();
        });
    } catch (err) {
        next(err);
    }
});
testApp.use(app);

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
    await migrate();
    await seed();
}

async function removeDatabase() {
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

function responseData(response) {
    assert.equal(response.body.ok, true);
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
    const agent = request.agent(testApp);
    await agent.post('/login').send({ id: code }).expect(200);
    const me = responseData(await agent.get('/api/auth/me').expect(200));
    return { agent, id: me.userId };
}

async function waitingRoom(withGuest = false) {
    const host = await login();
    const { activityId } = responseData(await post('/lobbies', host).expect(201));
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
    const { floor, rooms } = responseData(await get(game.activity + '/map', game.host).expect(200));
    return { floor, roomId: rooms[0].roomId };
}

async function battle(withGuest = false) {
    const game = await exploration(withGuest);
    const input = await roomInput(game);
    const { battleId } = responseData(
        await post(game.activity + '/rooms/select', game.host, input).expect(200)
    );
    game.battleId = battleId;
    game.battle = '/battles/' + battleId;
    return game;
}

// 무작위 몬스터의 수치만 바꾸며 실제 API의 전투 계산을 그대로 사용합니다.
async function setMonster(id, hp, attack) {
    const row = await models.Battle.findOne({ where: { id } });
    const monster = JSON.parse(row.monster_state);
    monster.hp = hp;
    monster.maxHp = hp;
    monster.attack = attack;
    monster.defense = 0;
    monster.counterChance = 0;
    await models.Battle.update({ monster_state: JSON.stringify(monster) }, { where: { id } });
}

async function easyBattle(withGuest = false) {
    const game = await battle(withGuest);
    await setMonster(game.battleId, 1, 1);
    return game;
}

async function wonBattle(withGuest = false) {
    const game = await easyBattle(withGuest);
    const attack = { roundNumber: 1, action: 'ATTACK' };
    const actions = game.battle + '/actions';
    let roundResult = responseData(await post(actions, game.host, attack).expect(200));
    if (game.guest) roundResult = responseData(await post(actions, game.guest, attack).expect(200));
    assert.equal(roundResult.battleStatus, 'WON');
    return game;
}

async function finishedGame(withGuest = false) {
    const game = await exploration(withGuest);
    const { recordId } = responseData(await post(game.activity + '/leave', game.host).expect(200));
    game.recordId = recordId;
    return game;
}

module.exports = {
    app, models, prepareDatabase, removeDatabase, responseData, get, post,
    kakaoStart, callback, loginState, nextCode, login,
    waitingRoom, exploration, roomInput, battle, setMonster, easyBattle, wonBattle, finishedGame
};

