const { stageOf, actions } = require('./rules');

const activitySummary = gameSession => ({
    activityId: gameSession.id,
    status: gameSession.status,
    hostId: gameSession.hostId
});

// 화면에 필요한 참가자 정보만 돌려줍니다.
function playersView(gameSession, nicknames) {
    return gameSession.players.map(player => {
        const playerView = gameSession.status === 'FINISHED' ? { userId: player.userId } : player.snapshot();
        playerView.nickname = nicknames[player.userId] || null;
        playerView.isHost = player.userId === gameSession.hostId;
        return playerView;
    });
}

function activityView(gameSession, nicknames) {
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
        players: playersView(gameSession, nicknames)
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
            const playerView = {};
            for (const key of Object.keys(player)) playerView[key] = player[key];
            playerView.submitted = Boolean(round.actions[player.userId]);
            return playerView;
        }),
        myAction: round.actions[userId] || null,
        availableActions:
            battle.status === 'ACTIVE' &&
            round.canAct(userId) &&
            !round.actions[userId]
                ? actions
                : [],
        submittedCount: round.submittedCount(),
        requiredCount: round.expectedUsers.length
    };
}

function actionView(gameSession, battle, round, submission) {
    const { outcome, monsterAction } = submission;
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
    response.nextRoundNumber = battle.status === 'ACTIVE' ? battle.roundNumber : null;
    response.battleStatus = outcome.status;
    response.result = {
        events: outcome.events,
        monsterAction,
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
