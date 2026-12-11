const { Profile, Record, RecordPlayer, ActiveMembership } = require('../models');
const state = require('./state');
const { toPoints } = require('./views');

// 게임 종료와 전적 저장은 호출한 라우터의 트랜잭션 안에서 함께 처리합니다.
async function recordFinished(gameSession, transaction) {
    const event = gameSession.changes.finished;
    if (!event) return gameSession.recordId;

    const profiles = await Profile.findAll({
        where: { user_id: event.participants.map(player => player.userId) },
        transaction
    });
    const names = new Map(profiles.map(row => [String(row.user_id), row.nickname]));
    const snapshot = event.withNicknames(names);
    const record = await Record.create(
        {
            activity_id: snapshot.activityId,
            score_units: snapshot.scoreUnits,
            reached_floor: snapshot.reachedFloor,
            cleared_floors: snapshot.clearedFloors,
            played_at: new Date(snapshot.playedAt),
            end_reason: snapshot.endReason
        },
        { transaction }
    );
    await RecordPlayer.bulkCreate(
        snapshot.participants.map(player => ({
            record_id: record.id,
            user_id: player.userId,
            nickname_snapshot: player.nickname,
            join_order: player.joinOrder
        })),
        { transaction }
    );
    gameSession.attachRecord(String(record.id));
    await ActiveMembership.destroy({ where: { activity_id: gameSession.id }, transaction });
    return String(record.id);
}

async function leaveActivity(gameSession, userId, transaction) {
    if (gameSession.status === 'WAITING') {
        const result = gameSession.leaveLobby(userId);
        if (result === 'LEFT')
            await ActiveMembership.destroy({
                where: { activity_id: gameSession.id, user_id: userId },
                transaction
            });
        await state.save(transaction, gameSession);
        return { activityId: gameSession.id, result };
    }
    gameSession.finish('PLAYER_LEFT', Date.now());
    const recordId = await recordFinished(gameSession, transaction);
    await state.save(transaction, gameSession);
    return {
        activityId: gameSession.id,
        result: 'FINISHED',
        recordId,
        score: toPoints(gameSession.score.units)
    };
}
module.exports = { recordFinished, leaveActivity };
