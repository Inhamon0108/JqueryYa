const assert = require('chai').assert;
const { GameSession } = require('../src/game/game-session');
const { stageOf, rollMultiplier } = require('../src/game/rules');
const { resolveRound, newRound } = require('../src/game/battle');
const { activitySummary, actionView } = require('../src/game/views');
const { Player } = require('../src/game/player');
const models = require('../src/models');

function lobby() {
    const host = new Player({ userId: '1', joinOrder: 1 });
    return new GameSession({
        id: '1', host_id: '1', status: 'WAITING', player_count: 1, version: 1, cleared_floors: 0
    }, [host]);
}

describe('게임 규칙', () => {
    it('게임을 시작해도 대기방의 활동 ID를 유지한다', () => {
        const gameSession = lobby();
        assert.equal(activitySummary(gameSession).activityId, '1');
        gameSession.startGame('1');
        assert.equal(gameSession.id, '1');
        assert.equal(gameSession.status, 'ROOM_SELECTION');
        assert.equal(gameSession.players[0].stats.maxHp, 100);
    });

    it('대기방은 두 명까지 참가할 수 있고 방장만 시작할 수 있다', () => {
        const gameSession = lobby();
        gameSession.joinLobby('2');
        assert.throws(() => gameSession.joinLobby('3'));
        assert.throws(() => gameSession.startGame('2'));
        assert.equal(gameSession.playerCount, 2);
    });

    it('일반 참가자는 퇴장하고 방장이 나가면 대기방을 취소한다', () => {
        const gameSession = lobby();
        gameSession.joinLobby('2');
        assert.equal(gameSession.leaveLobby('2'), 'LEFT');
        assert.equal(gameSession.leaveLobby('1'), 'CANCELLED');
    });

    it('10층을 통과할 때마다 난이도가 한 단계 오른다', () => {
        assert.deepEqual([1, 10, 11, 20, 21].map(stageOf), [1, 1, 2, 2, 3]);
    });

    it('일반층과 특수층 승리 시 각각 1점만 얻고 특수층에서 보상 2개를 고른다', () => {
        for (const floor of [1, 5, 10, 11]) {
            const game = lobby();
            game.startGame('1');
            game.floor = floor;
            game.clearedFloors = floor - 1;
            const multiplierUnits = rollMultiplier(floor, () => 0);
            if (floor === 5) assert.equal(multiplierUnits, 8);
            if (floor === 10) assert.equal(multiplierUnits, 12);
            const room = { id: '1', floor, multiplier_units: multiplierUnits };
            const monster = { id: '1', name: '슬라임', maxHp: 1, attack: 1, defense: 0, heal: 0, counterChance: 0 };
            const battle = game.selectRoom('1', floor, room, monster);
            battle.id = '1';
            game.currentBattleId = battle.id;
            const round = newRound(battle);
            const submission = game.submitAction(battle, round, '1', 'ATTACK', () => 0);
            assert.include(actionView(game, battle, round, submission), { gainedScore: 1, score: floor });
            const offer = submission.reward;
            assert.equal(offer.pickCount, floor % 5 === 0 ? 2 : 1);
            if (offer.pickCount === 2) {
                const code = offer.options[0].code;
                assert.throws(() => offer.select('1', [code, code]));
            }
        }
    });

    it('10층 통과 시 최대 HP의 70%를 회복하고 사망자는 다음 층에서 부활한다', () => {
        const game = lobby();
        game.startGame('1');
        const stats = game.players[0].stats.withHp(15);
        assert.equal(stats.nextFloor(9).hp, 15);
        assert.equal(stats.nextFloor(10).hp, 85);
        assert.equal(stats.withHp(0).nextFloor(5).hp, 100);
    });

    it('최대 HP 보상은 최대치만 올리고 부활할 때 새 최대치를 적용한다', () => {
        const game = lobby();
        game.startGame('1');
        const stats = game.players[0].stats;
        const options = [{ code: 'MAX_HP', amount: 10 }];
        const alive = stats.reward(options).nextFloor(1);
        assert.equal(alive.maxHp, 110);
        assert.equal(alive.hp, 100);
        const revived = stats.withHp(0).reward(options).nextFloor(1);
        assert.equal(revived.hp, 110);
    });

    it('방어는 피해를 절반으로 줄이고 반격 성공 시 공격한 몬스터가 피해를 받는다', () => {
        const player = { userId: '1', hp: 50, attack: 10, defense: 5, counterChance: 30 };
        const monster = { hp: 30, attack: 15 };
        const defend = resolveRound([player], monster, { 1: 'DEFEND' }, 'ATTACK', () => 0);
        assert.equal(defend.players[0].hp, 45);
        const counter = resolveRound([player], monster, { 1: 'COUNTER' }, 'ATTACK', () => 0);
        assert.equal(counter.players[0].hp, 50);
        assert.equal(counter.monster.hp, 20);
        const missed = resolveRound([player], monster, { 1: 'COUNTER' }, 'ATTACK', () => 0.5);
        assert.equal(missed.players[0].hp, 40);
    });

    it('회복 후 체력은 최대 HP를 넘지 않는다', () => {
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
        assert.equal(resolveRound([player], monster, { 1: 'HEAL' }, 'HEAL', () => 0).players[0].hp, 100);
    });
});

describe('Sequelize 모델', () => {
    it('게임에 사용하는 테이블 14개가 등록된다', () => {
        const names = ['User', 'Profile', 'Role', 'UserRole', 'Monster', 'Activity',
            'ActivityPlayer', 'ActiveMembership', 'Room', 'Battle', 'Round', 'Reward',
            'Record', 'RecordPlayer'];
        for (const name of names) assert.exists(models[name]);
        assert.equal(Object.keys(models).length, names.length + 1);
        assert.exists(models.sequelize);
    });
});
