const { actions, pickRandom } = require('./rules');
const { fault } = require('../errors');

const stale = () => fault('STALE_ROUND', '현재 라운드가 아닙니다.');

// 라운드는 참가자 스냅샷과 첫 제출을 보존합니다.
class BattleRound {
    constructor({ number, expectedUsers, actions = {}, result = null, resolvedAt = null }) {
        this.number = number;
        this.expectedUsers = expectedUsers;
        this.actions = actions;
        this.result = result;
        this.resolvedAt = resolvedAt;
    }

    canAct(userId) {
        for (const id of this.expectedUsers) if (id === userId) return true;
        return false;
    }

    previous(userId, action) {
        const previous = this.actions[userId];
        if (previous && previous !== action)
            throw fault('ACTION_ALREADY_SUBMITTED', '다른 행동을 이미 제출했습니다.');
        return previous;
    }

    submit(player, action) {
        if (!player || !player.stats || player.stats.hp <= 0 || !this.canAct(player.userId))
            throw fault('PLAYER_DEAD', '사망한 플레이어는 행동할 수 없습니다.');
        this.actions[player.userId] = action;
    }

    submittedCount() {
        return Object.keys(this.actions).length;
    }

    ready() {
        return this.submittedCount() >= this.expectedUsers.length;
    }
}

// 새 라운드는 현재 살아 있는 참가자의 행동만 기다립니다.
function newRound(battle) {
    const expectedUsers = [];
    for (const player of battle.players) {
        if (player.alive) expectedUsers.push(player.userId);
    }
    return new BattleRound({ number: battle.roundNumber, expectedUsers });
}

function chooseMonsterAction(floor, rng) {
    if (floor % 5 === 0) return pickRandom(actions, rng);
    return 'ATTACK';
}

function resolveRound(inputPlayers, inputMonster, choices, monsterAction, rng) {
    // 이번 라운드에 바뀌는 체력을 원본과 구분합니다.
    const players = JSON.parse(JSON.stringify(inputPlayers));
    const monster = JSON.parse(JSON.stringify(inputMonster));
    const events = [];

    function heal(actor) {
        const before = actor.hp;
        actor.hp = Math.min(actor.maxHp, before + actor.heal);
        const id = actor.userId || 'monster';
        events.push({ type: 'HEAL', sourceId: id, targetId: id, amount: actor.hp - before });
    }

    function attack(source, target, defenseAction) {
        const sourceId = source.userId || 'monster';
        const targetId = target.userId || 'monster';
        if (defenseAction === 'COUNTER' && rng() < target.counterChance / 100) {
            source.hp = Math.max(0, source.hp - target.attack);
            events.push({ type: 'COUNTER', sourceId: targetId, targetId: sourceId, amount: target.attack });
            return;
        }
        let amount = Math.max(1, source.attack - target.defense);
        if (defenseAction === 'DEFEND') amount = Math.max(1, Math.floor(amount / 2));
        target.hp = Math.max(0, target.hp - amount);
        events.push({ type: 'DAMAGE', sourceId, targetId, amount });
    }

    // 회복을 먼저 처리하고 참가 순서대로 공격한 뒤 몬스터가 행동합니다.
    for (const player of players) {
        if (player.hp > 0 && choices[player.userId] === 'HEAL') heal(player);
    }
    if (monster.hp > 0 && monsterAction === 'HEAL') heal(monster);
    for (const player of players) {
        if (player.hp > 0 && monster.hp > 0 && choices[player.userId] === 'ATTACK')
            attack(player, monster, monsterAction);
    }
    const livingPlayers = [];
    for (const player of players) if (player.hp > 0) livingPlayers.push(player);
    if (monster.hp > 0 && livingPlayers.length && monsterAction === 'ATTACK') {
        const target = pickRandom(livingPlayers, rng);
        attack(monster, target, choices[target.userId]);
    }
    let survivors = 0;
    for (const player of players) {
        player.alive = player.hp > 0;
        if (player.alive) survivors++;
    }
    let status = 'ACTIVE';
    if (survivors === 0) status = 'LOST';
    else if (monster.hp === 0) status = 'WON';
    return { players, monster, events, status };
}

module.exports = { BattleRound, newRound, stale, chooseMonsterAction, resolveRound };
