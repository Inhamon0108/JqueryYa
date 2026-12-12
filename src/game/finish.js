const { Profile, Record, RecordPlayer, ActiveMembership } = require('../models');
const state = require('./state');

// 게임 종료와 전적 저장은 순서대로 처리합니다.
async function recordFinished(gameSession) {
    const event = gameSession.changes.finished;
    if (!event) return gameSession.recordId;

    const profiles = await Profile.findAll({
        where: { user_id: event.participants.map(player => player.userId) }
    });
    const names = {};
    for (const row of profiles) names[row.user_id] = row.nickname;
    const record = await Record.create(
        {
            activity_id: event.activityId,
            score_units: event.clearedFloors,
            reached_floor: event.reachedFloor,
            cleared_floors: event.clearedFloors,
            played_at: new Date(event.playedAt),
            end_reason: event.endReason
        }
    );
    try {
        for (const player of event.participants) {
            await RecordPlayer.create({
                record_id: record.id,
                user_id: player.userId,
                nickname_snapshot: names[player.userId] || player.userId,
                join_order: player.joinOrder
            });
        }
    } catch (err) {
        // 전적에 참가자가 일부만 저장되면 이번에 만든 전적을 취소합니다.
        await Record.destroy({ where: { id: record.id } });
        throw err;
    }
    gameSession.attachRecord(String(record.id));
    return String(record.id);
}

async function leaveActivity(gameSession, userId) {
    if (gameSession.status === 'WAITING') {
        const result = gameSession.leaveLobby(userId);
        if (result === 'LEFT')
            await ActiveMembership.destroy({
                where: { activity_id: gameSession.id, user_id: userId }
            });
        await state.save(gameSession);
        return { activityId: gameSession.id, result };
    }
    gameSession.finish('PLAYER_LEFT', Date.now());
    const recordId = await recordFinished(gameSession);
    await state.save(gameSession);
    return {
        activityId: gameSession.id,
        result: 'FINISHED',
        recordId,
        score: gameSession.clearedFloors
    };
}
module.exports = { recordFinished, leaveActivity };
