const assert = require('chai').assert;
const { GameSession } = require('../src/game/game-session');
const { stageOf } = require('../src/game/difficulty');
const { resolve } = require('../src/game/combat');
const { activitySummary } = require('../src/game/views');
const { sequelize, ...models } = require('../src/models');

// 수업처럼 describe와 it 안에서 결과를 직접 비교합니다.
function lobby() {
    const gameSession = new GameSession({
        id: '1',
        hostId: '1',
        status: 'WAITING',
        playerCount: 1,
        version: 1,
        scoreUnits: '0',
        clearedFloors: 0
    });
    gameSession.open(1000);
    return gameSession;
}

describe('게임 규칙', () => {
    it('게임 시작 - 활동 ID 유지 검증', () => {
        const gameSession = lobby();
        assert.equal(activitySummary(gameSession).activityId, '1');
        gameSession.startGame(
            '1',
            () => [],
            () => 1000
        );
        assert.equal(gameSession.id, '1');
        assert.equal(gameSession.status, 'ROOM_SELECTION');
        assert.equal(gameSession.players[0].stats.maxHp, 100);
    });
    it('대기방 - 2인 정원과 방장 권한 검증', () => {
        const gameSession = lobby();
        gameSession.joinLobby('2', 1000);
        assert.throws(() => gameSession.joinLobby('3', 1000));
        assert.throws(() =>
            gameSession.startGame(
                '2',
                () => [],
                () => 1000
            )
        );
        assert.equal(gameSession.playerCount, 2);
    });
    it('대기방 이탈 - 참가자 이탈과 방장 취소 구분 검증', () => {
        const gameSession = lobby();
        gameSession.joinLobby('2', 1000);
        assert.equal(gameSession.leaveLobby('2'), 'LEFT');
        assert.equal(gameSession.leaveLobby('1'), 'CANCELLED');
    });
    it('난이도 단계 - 10층 단위 전환 검증', () => {
        assert.deepEqual([1, 10, 11, 20, 21].map(stageOf), [1, 1, 2, 2, 3]);
    });
    it('체력 회복 - 최대 HP 상한 검증', () => {
        const player = {
            userId: '1',
            hp: 95,
            maxHp: 100,
            attack: 10,
            defense: 5,
            heal: 10,
            counterChance: 0
        };
        const monster = { hp: 20, maxHp: 30, attack: 10, defense: 5, heal: 5, counterChance: 0 };
        assert.equal(resolve([player], monster, { 1: 'HEAL' }, 'HEAL', () => 0).players[0].hp, 100);
    });
});

describe('Sequelize 모델', () => {
    it('Sequelize 모델 - 테이블 14개와 고유 제약 검증', () => {
        assert.lengthOf(Object.keys(models), 14);
        assert.equal(models.Activity.tableName, 'activities');
        assert.equal(models.ActiveMembership.primaryKeyAttribute, 'user_id');
        assert.isTrue(models.Record.getAttributes().activity_id.unique);
        assert.equal(models.User.getAttributes().kakao_id.type.key, 'BIGINT');
    });
});
