const { rewards } = require('./rules');

class PlayerStats {
    constructor(stats) {
        this.hp = stats.hp;
        this.maxHp = stats.maxHp;
        this.attack = stats.attack;
        this.defense = stats.defense;
        this.heal = stats.heal;
        this.counterChance = stats.counterChance;
        if (this.hp < 0 || this.hp > this.maxHp || this.maxHp < 1 || this.attack < 1 ||
            this.defense < 0 || this.heal < 0 || this.counterChance < 0 || this.counterChance > 100)
            throw RangeError('잘못된 플레이어 능력치');
    }

    withHp(hp) {
        const stats = new PlayerStats(this);
        stats.hp = Math.max(0, Math.min(stats.maxHp, hp));
        return stats;
    }

    reward(options) {
        const stats = new PlayerStats(this);
        for (const option of options) {
            const field = rewards[option.code][0];
            stats[field] += option.amount;
        }
        stats.counterChance = Math.min(100, stats.counterChance);
        return stats;
    }

    nextFloor(clearedFloor) {
        if (this.hp === 0) return this.withHp(this.maxHp);
        if (clearedFloor % 10 === 0) return this.withHp(this.hp + Math.floor(this.maxHp * 0.7));
        return this;
    }
}

class Player {
    constructor({ userId, joinOrder, lastSeenAt, stats }) {
        this.userId = userId;
        this.joinOrder = joinOrder;
        this.lastSeenAt = lastSeenAt;
        this.stats = stats ? new PlayerStats(stats) : null;
    }

    snapshot() {
        const data = { userId: this.userId, alive: Boolean(this.stats && this.stats.hp > 0) };
        for (const key of ['hp', 'maxHp', 'attack', 'defense', 'heal', 'counterChance'])
            data[key] = this.stats ? this.stats[key] : null;
        return data;
    }
}

module.exports = { Player, PlayerStats };
