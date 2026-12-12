const assert = require('chai').assert;
const { GameSession } = require('../src/game/game-session');
const { stageOf, rollMultiplier } = require('../src/game/difficulty');
const { resolve } = require('../src/game/combat');
const { activitySummary, actionView } = require('../src/game/views');
const models = require('../src/models');

// 수업처럼 describe와 it 안에서 결과를 직접 비교합니다.
function lobby() {
    const gameSession = new GameSession({
        id: '1',
        hostId: '1',
        status: 'WAITING',
        playerCount: 1,
        version: 1,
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
    it('일반층과 특수층 승리 시 각각 1점만 얻고 특수층에서 보상 2개를 고른다', () => {
        for (const floor of [1, 5, 10, 11]) {
            const game = lobby();
            game.startGame('1', () => [], () => 1000);
            game.floor = floor;
            game.clearedFloors = floor - 1;
            const multiplierUnits = rollMultiplier(floor, () => 0);
            if (floor === 5) assert.equal(multiplierUnits, 8);
            if (floor === 10) assert.equal(multiplierUnits, 12);
            const battle = game.selectRoom('1', floor, {
                floor, roomId: '1', multiplierUnits,
                monster: { id: '1', name: '슬라임', maxHp: 1, attack: 1, defense: 0, heal: 0, counterChance: 0 }
            });
            battle.id = '1';
            game.linkBattle(battle.id);
            const round = battle.firstRound();
            const result = game.submitAction(battle, round, '1', 'ATTACK', resolve, () => 0, () => 1000);
            assert.include(actionView(game, battle, round, result), { gainedScore: 1, score: floor });
            const offer = game.changes.newReward;
            assert.equal(offer.pickCount, floor % 5 === 0 ? 2 : 1);
            if (offer.pickCount === 2) {
                const code = offer.options[0].code;
                assert.throws(() => offer.select('1', [code, code]));
            }
        }
    });
    it('10층 통과 시 최대 HP의 70%를 회복하고 사망자는 다음 층에서 부활한다', () => {
        const game = lobby();
        game.startGame('1', () => [], () => 1000);
        const stats = game.players[0].stats.withHp(15);
        assert.equal(stats.nextFloor(9).hp, 15);
        assert.equal(stats.nextFloor(10).hp, 85);
        assert.equal(stats.withHp(0).nextFloor(5).hp, 100);
    });
    it('방어는 피해를 절반으로 줄이고 반격 성공 시 공격한 몬스터가 피해를 받는다', () => {
        const player = { userId: '1', hp: 50, attack: 10, defense: 5, counterChance: 30 };
        const monster = { hp: 30, attack: 15 };
        const defend = resolve([player], monster, { 1: 'DEFEND' }, 'ATTACK', () => 0);
        assert.equal(defend.players[0].hp, 45);
        const counter = resolve([player], monster, { 1: 'COUNTER' }, 'ATTACK', () => 0);
        assert.equal(counter.players[0].hp, 50);
        assert.equal(counter.monster.hp, 20);
        const missed = resolve([player], monster, { 1: 'COUNTER' }, 'ATTACK', () => 0.5);
        assert.equal(missed.players[0].hp, 40);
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
        assert.lengthOf(Object.keys(models).filter(name => name !== 'sequelize'), 14);
        assert.equal(models.Activity.tableName, 'activities');
        assert.equal(models.ActiveMembership.primaryKeyAttribute, 'user_id');
        assert.isTrue(models.Record.getAttributes().activity_id.unique);
        assert.equal(models.User.getAttributes().kakao_id.type.key, 'BIGINT');
    });
});
