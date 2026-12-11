const { actions } = require('./rules');
const { pick } = require('./difficulty');
const defaultActions = require('./combat-actions');

const normalDamage = (attacker, target) => Math.max(1, attacker.attack - target.defense);
const monsterMove = (floor, rng) => (floor % 5 === 0 ? pick(actions, rng) : 'ATTACK');
const heal = actor => Math.min(actor.maxHp, actor.hp + actor.heal);

// 난수와 행동 전략을 바꿔도 생존 확인과 이벤트 순서를 한곳에서 유지합니다.
function createResolver(registry = defaultActions) {
    return (inputPlayers, inputMonster, choices, monsterAction, rng) => {
        const players = inputPlayers.map(row => ({ ...row }));
        const monster = { ...inputMonster };
        const events = [];
        const id = actor => actor.userId || 'monster';
        const strategy = actor => registry[actor.userId ? choices[actor.userId] : monsterAction];

        function strike(source, target) {
            const damage = normalDamage(source, target);
            const effect = strategy(target)?.onIncomingStrike?.({ source, target, damage, rng });
            if (effect?.counter !== undefined) {
                source.hp = Math.max(0, source.hp - effect.counter);
                events.push({
                    type: 'COUNTER',
                    sourceId: id(target),
                    targetId: id(source),
                    amount: effect.counter
                });
                return;
            }

            const amount = effect?.damage ?? damage;
            target.hp = Math.max(0, target.hp - amount);
            events.push({ type: 'DAMAGE', sourceId: id(source), targetId: id(target), amount });
        }

        function restore(actor) {
            const hp = heal(actor);
            events.push({
                type: 'HEAL',
                sourceId: id(actor),
                targetId: id(actor),
                amount: hp - actor.hp
            });
            actor.hp = hp;
        }

        // 먼저 회복한 뒤 참가 순서로 공격하고, 마지막에 몬스터가 행동합니다.
        for (const actor of [...players, monster]) {
            if (actor.hp > 0) strategy(actor)?.onHeal?.({ actor, restore });
        }

        for (const actor of players) {
            if (actor.hp > 0 && monster.hp > 0)
                strategy(actor)?.onAttack?.({ source: actor, strike, target: () => monster });
        }

        const targets = players.filter(actor => actor.hp > 0);
        if (monster.hp > 0 && targets.length)
            strategy(monster)?.onAttack?.({
                source: monster,
                strike,
                target: () => pick(targets, rng)
            });

        const status = players.every(row => row.hp === 0)
            ? 'LOST'
            : monster.hp === 0
              ? 'WON'
              : 'ACTIVE';
        return {
            players: players.map(row => ({ ...row, alive: row.hp > 0 })),
            monster,
            events,
            status
        };
    };
}

module.exports = { normalDamage, monsterMove, createResolver, resolve: createResolver() };
