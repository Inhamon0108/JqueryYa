const { fault } = require('../errors');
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
            const { stat } = rewards[option.code];
            stats[stat] += option.amount;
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
        const snapshot = { userId: this.userId, alive: Boolean(this.stats && this.stats.hp > 0) };
        for (const key of ['hp', 'maxHp', 'attack', 'defense', 'heal', 'counterChance'])
            snapshot[key] = this.stats ? this.stats[key] : null;
        return snapshot;
    }
}

// 보상 선택지는 서버가 뽑고 동일 요청이 다시 와도 한 번만 반영합니다.
class RewardOffer {
    constructor({ floor, options, pickCount, selections = {}, completedAt = null }) {
        this.floor = floor;
        this.options = options;
        this.pickCount = pickCount;
        this.selections = selections;
        this.completedAt = completedAt;
    }

    static generate(floor, rng) {
        const isSpecialFloor = floor % 5 === 0;
        const remaining = Object.keys(rewards);
        const options = [];
        for (let i = 0; i < 3; i++) {
            // 같은 보상이 두 번 나오지 않도록 뽑은 자리를 남은 후보 중 마지막 항목으로 채웁니다.
            const end = remaining.length - 1 - i;
            const index = Math.floor(rng() * (end + 1));
            const code = remaining[index];
            remaining[index] = remaining[end];
            options.push({ code, amount: rewards[code].baseAmount * (isSpecialFloor ? 2 : 1) });
        }
        return new RewardOffer({ floor, options, pickCount: isSpecialFloor ? 2 : 1 });
    }

    select(userId, choices) {
        const invalid = () => fault('INVALID_REWARD', '제공된 보상 중 필요한 개수를 선택하세요.');
        if (!Array.isArray(choices) || choices.length !== this.pickCount) throw invalid();

        // 화면에 나온 순서로 담으면 같은 두 보상을 반대로 제출해도 결과가 같습니다.
        const selected = [];
        for (const option of this.options) {
            if (option.code === choices[0] || option.code === choices[1]) selected.push(option);
        }
        if (selected.length !== this.pickCount) throw invalid();

        const codes = selected.map(option => option.code);
        const previous = this.selections[userId];
        if (previous) {
            for (const code of codes) {
                if (code !== previous[0] && code !== previous[1])
                    throw fault('REWARD_ALREADY_SELECTED', '이미 보상을 선택했습니다.');
            }
            return null;
        }
        this.selections[userId] = codes;
        return selected;
    }

    allSelected(players) {
        return Object.keys(this.selections).length === players.length;
    }
}

module.exports = { Player, PlayerStats, RewardOffer };
