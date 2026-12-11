const rules = require('./rules');

// 반격 확률은 정수 백분율로 저장하고 증가량을 100으로 제한합니다.
class CounterChance {
    constructor(value) {
        if (!Number.isInteger(value) || value < 0 || value > 100)
            throw RangeError('잘못된 반격 확률');
        this.value = value;
        Object.freeze(this);
    }

    increase(amount) {
        return new CounterChance(Math.min(100, this.value + amount));
    }

    succeeds(rng) {
        return rng() < this.value / 100;
    }
}

class PlayerStats {
    constructor({ hp, maxHp, attack, defense, heal, counterChance }) {
        if (
            ![hp, maxHp, attack, defense, heal].every(Number.isSafeInteger) ||
            hp < 0 ||
            hp > maxHp ||
            maxHp < 1 ||
            attack < 1 ||
            defense < 0 ||
            heal < 0
        ) {
            throw RangeError('잘못된 플레이어 능력치');
        }

        Object.assign(this, {
            hp,
            maxHp,
            attack,
            defense,
            heal,
            counterChance: new CounterChance(counterChance).value
        });
        Object.freeze(this);
    }

    get alive() {
        return this.hp > 0;
    }

    withHp(hp) {
        return new PlayerStats({ ...this, hp: Math.max(0, Math.min(this.maxHp, hp)) });
    }

    reward(options) {
        const values = { ...this };

        for (const { code, amount } of options) {
            const [field] = rules.rewards[code];
            values[field] =
                field === 'counterChance'
                    ? new CounterChance(values[field]).increase(amount).value
                    : values[field] + amount;
        }
        return new PlayerStats(values);
    }

    nextFloor(clearedFloor) {
        // 사망자는 부활하고 10층 단위로 생존자의 체력을 회복합니다.
        if (!this.alive) return this.withHp(this.maxHp);
        if (clearedFloor % 10 === 0) return this.withHp(this.hp + Math.floor(this.maxHp * 0.7));
        return this;
    }
}

class Player {
    constructor({ userId, joinOrder, lastSeenAt, stats = null }) {
        Object.assign(this, {
            userId,
            joinOrder,
            lastSeenAt,
            stats: stats ? new PlayerStats(stats) : null
        });
    }

    get alive() {
        return this.stats?.alive ?? false;
    }

    snapshot() {
        const values = this.stats ?? {
            hp: null,
            maxHp: null,
            attack: null,
            defense: null,
            heal: null,
            counterChance: null
        };
        return { userId: this.userId, ...values, alive: this.alive };
    }
}

module.exports = { Player, PlayerStats, CounterChance };
