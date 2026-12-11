const { stageOf } = require('./difficulty');
const { actions } = require('./rules');

const toPoints = units => Number(units) / 4;
const activitySummary = gameSession => ({
    activityId: gameSession.id,
    status: gameSession.status,
    hostId: gameSession.hostId
});
const battleIds = battle => ({ battleId: battle.id, activityId: battle.activityId });

// 공개 DTO를 명시해 DB 컬럼과 미선택 방의 내용을 응답에서 숨깁니다.
function playersView(gameSession, names) {
    return gameSession.players.map(player => {
        const identity = {
            userId: player.userId,
            nickname: names.get(player.userId) ?? null,
            isHost: player.userId === gameSession.hostId
        };
        return gameSession.status === 'FINISHED' ? identity : { ...player.snapshot(), ...identity };
    });
}

function activityView(gameSession, names) {
    return {
        ...activitySummary(gameSession),
        name: gameSession.name,
        floor: gameSession.floor,
        stage: gameSession.floor ? stageOf(gameSession.floor) : null,
        score: toPoints(gameSession.score.units),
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
        ...battleIds(battle),
        floor: battle.floor,
        stage: stageOf(battle.floor),
        multiplier: toPoints(battle.multiplierUnits),
        status: battle.status,
        roundNumber: battle.roundNumber,
        monster: battle.monster,
        version: gameSession.version,
        players: battle.players.map(player => ({
            ...player,
            submitted: Object.hasOwn(round.actions, player.userId)
        })),
        myAction: round.actions[userId] ?? null,
        availableActions:
            battle.status === 'ACTIVE' &&
            round.expectedUsers.includes(userId) &&
            !round.actions[userId]
                ? actions
                : [],
        submittedCount: round.submittedCount,
        requiredCount: round.expectedUsers.length
    };
}

function actionView(gameSession, battle, round, transition) {
    const base = { ...battleIds(battle), accepted: true, roundNumber: round.number };
    const { outcome, move, gained } = transition;
    if (!outcome) {
        return {
            ...base,
            resolved: false,
            submittedCount: round.submittedCount,
            requiredCount: round.expectedUsers.length
        };
    }

    const response = {
        ...base,
        resolved: true,
        battleStatus: outcome.status,
        nextRoundNumber: gameSession.changes.nextRound?.number ?? null,
        result: {
            events: outcome.events,
            monsterAction: move,
            actions: round.actions,
            monsterHp: outcome.monster.hp,
            players: outcome.players.map(({ userId, hp, alive }) => ({ userId, hp, alive }))
        }
    };
    if (outcome.status === 'WON')
        Object.assign(response, {
            gainedScore: toPoints(gained),
            score: toPoints(gameSession.score.units)
        });
    if (outcome.status === 'LOST') response.recordId = gameSession.recordId;
    response.activityStatus = gameSession.status;
    return response;
}

module.exports = { toPoints, activitySummary, activityView, playersView, battleView, actionView };
