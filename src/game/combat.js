const { actions } = require('./rules');
const { pick } = require('./difficulty');

function monsterMove(floor, rng) {
    if (floor % 5 === 0) return pick(actions, rng);
    return 'ATTACK';
}

function resolve(inputPlayers, inputMonster, choices, monsterAction, rng) {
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
    const targets = players.filter(player => player.hp > 0);
    if (monster.hp > 0 && targets.length && monsterAction === 'ATTACK') {
        const target = pick(targets, rng);
        attack(monster, target, choices[target.userId]);
    }
    for (const player of players) player.alive = player.hp > 0;
    let status = 'ACTIVE';
    if (players.every(player => !player.alive)) status = 'LOST';
    else if (monster.hp === 0) status = 'WON';
    return { players, monster, events, status };
}

module.exports = { resolve, monsterMove };
