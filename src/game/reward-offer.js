const { rewards } = require('./rules');
const { fault } = require('../utils/fault');

// 보상 선택지는 서버가 뽑고 동일 요청이 다시 와도 한 번만 반영합니다.
class RewardOffer {
    constructor({ floor, options, pickCount, selections = {}, completedAt = null }) {
        this.floor = floor;
        this.options = options;
        this.pickCount = pickCount;
        this.selections = {};
        for (const id of Object.keys(selections)) this.selections[id] = selections[id].slice();
        this.completedAt = completedAt;
    }

    static generate(floor, rng) {
        const special = floor % 5 === 0;
        const remaining = Object.keys(rewards);
        const options = [];
        for (let i = 0; i < 3; i++) {
            const [code] = remaining.splice(Math.floor(rng() * remaining.length), 1);
            options.push({ code, amount: rewards[code][1] * (special ? 2 : 1) });
        }
        return new RewardOffer({ floor, options, pickCount: special ? 2 : 1 });
    }

    select(userId, choices) {
        if (
            !Array.isArray(choices) ||
            choices.length !== this.pickCount ||
            choices.some((code, index) => choices.indexOf(code) !== index) ||
            !choices.every(code => this.options.some(row => row.code === code))
        ) {
            throw fault('INVALID_REWARD', '제공된 보상 중 필요한 개수를 선택하세요.');
        }

        const chosen = choices.slice().sort();
        const previous = this.selections[userId];
        if (previous) {
            if (previous.join(',') !== chosen.join(','))
                throw fault('REWARD_ALREADY_SELECTED', '이미 보상을 선택했습니다.');
            return null;
        }

        this.selections[userId] = chosen;
        return this.options.filter(row => chosen.includes(row.code));
    }

    allSelected(players) {
        return Object.keys(this.selections).length === players.length;
    }
}

module.exports = RewardOffer;
