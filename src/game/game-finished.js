// 종료 사실은 시간·점수·참가자만 담은 불변 스냅샷으로 전달합니다.
class GameFinished {
    constructor({
        activityId,
        scoreUnits,
        reachedFloor,
        clearedFloors,
        playedAt,
        endReason,
        participants
    }) {
        Object.assign(this, {
            activityId,
            scoreUnits,
            reachedFloor,
            clearedFloors,
            playedAt,
            endReason
        });
        this.participants = Object.freeze(participants.map(player => Object.freeze({ ...player })));
        Object.freeze(this);
    }

    withNicknames(names) {
        return new GameFinished({
            ...this,
            participants: this.participants.map(player => ({
                userId: player.userId,
                nickname: names.get(player.userId) || player.userId,
                joinOrder: player.joinOrder
            }))
        });
    }
}

module.exports = GameFinished;
