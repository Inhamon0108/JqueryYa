const { stageOf } = require('./difficulty');
const { actions } = require('./rules');

const activitySummary = gameSession => ({
    activityId: gameSession.id,
    status: gameSession.status,
    hostId: gameSession.hostId
});

// 공개 DTO를 명시해 DB 컬럼과 미선택 방의 내용을 응답에서 숨깁니다.
function playersView(gameSession, names) {
    return gameSession.players.map(player => {
        const data = gameSession.status === 'FINISHED' ? { userId: player.userId } : player.snapshot();
        data.nickname = names[player.userId] || null;
        data.isHost = player.userId === gameSession.hostId;
        return data;
    });
}

function activityView(gameSession, names) {
    return {
        activityId: gameSession.id,
        status: gameSession.status,
        hostId: gameSession.hostId,
        name: gameSession.name,
        floor: gameSession.floor,
        stage: gameSession.floor ? stageOf(gameSession.floor) : null,
        score: gameSession.clearedFloors,
        clearedFloors: gameSession.clearedFloors,
        version: gameSession.version,
        currentBattleId: gameSession.currentBattleId,
        recordId: gameSession.recordId,
        endReason: gameSession.endReason,
        players: playersView(gameSession, names)
    };
}

function battleView(gameSession, battle, round, userId) {
    return {
        battleId: battle.id, activityId: battle.activityId,
        floor: battle.floor,
        stage: stageOf(battle.floor),
        multiplier: battle.multiplierUnits / 4,
        status: battle.status,
        roundNumber: battle.roundNumber,
        monster: battle.monster,
        version: gameSession.version,
        players: battle.players.map(player => {
            const data = {};
            for (const key of Object.keys(player)) data[key] = player[key];
            data.submitted = Boolean(round.actions[player.userId]);
            return data;
        }),
        myAction: round.actions[userId] || null,
        availableActions:
            battle.status === 'ACTIVE' &&
            round.expectedUsers.includes(userId) &&
            !round.actions[userId]
                ? actions
                : [],
        submittedCount: round.submittedCount(),
        requiredCount: round.expectedUsers.length
    };
}

function actionView(gameSession, battle, round, transition) {
    const { outcome, move } = transition;
    const response = {
        battleId: battle.id,
        activityId: battle.activityId,
        accepted: true,
        roundNumber: round.number,
        resolved: Boolean(outcome)
    };
    if (!outcome) {
        response.submittedCount = round.submittedCount();
        response.requiredCount = round.expectedUsers.length;
        return response;
    }
    const next = gameSession.changes.nextRound;
    response.nextRoundNumber = next ? next.number : null;
    response.battleStatus = outcome.status;
    response.result = {
        events: outcome.events,
        monsterAction: move,
        actions: round.actions,
        monsterHp: outcome.monster.hp,
        players: outcome.players.map(({ userId, hp, alive }) => ({ userId, hp, alive }))
    };
    if (outcome.status === 'WON') {
        response.gainedScore = 1;
        response.score = gameSession.clearedFloors;
    }
    if (outcome.status === 'LOST') response.recordId = gameSession.recordId;
    response.activityStatus = gameSession.status;
    return response;
}

module.exports = { activitySummary, activityView, playersView, battleView, actionView };
