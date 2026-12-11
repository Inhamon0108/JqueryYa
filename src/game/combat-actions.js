const { CounterChance } = require('./player');

// 전략은 필요한 턴 단계에만 참여하고 전체 처리 순서는 resolver가 정합니다.
const defaultActions = Object.freeze({
    ATTACK: {
        onAttack({ source, target, strike }) {
            const defender = target();
            if (defender) strike(source, defender);
        }
    },
    DEFEND: {
        onIncomingStrike({ damage }) {
            return { damage: Math.max(1, Math.floor(damage / 2)) };
        }
    },
    COUNTER: {
        onIncomingStrike({ target, rng }) {
            if (new CounterChance(target.counterChance).succeeds(rng))
                return { counter: target.attack };
        }
    },
    HEAL: {
        onHeal({ actor, restore }) {
            restore(actor);
        }
    }
});

module.exports = defaultActions;
