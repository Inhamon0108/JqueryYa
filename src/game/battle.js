const { fault } = require('../utils/fault');

const stale = () => fault('STALE_ROUND', '현재 라운드가 아닙니다.');

// 라운드는 참가자 스냅샷과 첫 제출을 보존합니다.
class Round {
    constructor({ number, expectedUsers, actions = {}, result = null, resolvedAt = null }) {
        this.number = number;
        this.expectedUsers = expectedUsers.slice();
        this.actions = {};
        for (const id of Object.keys(actions)) this.actions[id] = actions[id];
        this.result = result;
        this.resolvedAt = resolvedAt;
    }

    previous(userId, action) {
        const previous = this.actions[userId];
        if (previous && previous !== action)
            throw fault('ACTION_ALREADY_SUBMITTED', '다른 행동을 이미 제출했습니다.');
        return previous;
    }

    submit(player, action) {
        if (!player || !player.stats || player.stats.hp <= 0 || !this.expectedUsers.includes(player.userId))
            throw fault('PLAYER_DEAD', '사망한 플레이어는 행동할 수 없습니다.');
        const previous = this.previous(player.userId, action);
        if (previous) return false;
        this.actions[player.userId] = action;
        return true;
    }

    submittedCount() {
        return Object.keys(this.actions).length;
    }

    ready() {
        return this.submittedCount() >= this.expectedUsers.length;
    }
}

class Battle {
    constructor({
        id = null,
        activityId,
        roomId,
        floor,
        multiplierUnits,
        status = 'ACTIVE',
        roundNumber = 1,
        monster,
        players,
        endedAt = null
    }) {
        this.id = id;
        this.activityId = activityId;
        this.roomId = roomId;
        this.floor = floor;
        this.multiplierUnits = multiplierUnits;
        this.status = status;
        this.roundNumber = roundNumber;
        this.endedAt = endedAt;
        this.monster = monster;
        this.players = players;
    }

    firstRound() {
        return new Round({
            number: this.roundNumber,
            expectedUsers: this.players.filter(row => row.alive).map(row => row.userId)
        });
    }

    requireCurrent(round) {
        if (!round || round.number !== this.roundNumber) throw stale();
    }

    applyOutcome(outcome, now) {
        this.monster = outcome.monster;
        this.players = outcome.players;
        this.status = outcome.status;

        if (outcome.status === 'ACTIVE') {
            this.roundNumber++;
            return this.firstRound();
        }

        this.endedAt = new Date(now);
        return null;
    }
}

module.exports = { Battle, Round, stale };
