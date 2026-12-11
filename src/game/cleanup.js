const { Op } = require('sequelize');
const { sequelize, Activity, ActivityPlayer } = require('../models');
const state = require('./state');
const { playing } = require('./game-session');
const { recordFinished, leaveActivity } = require('./finish');
const { heartbeatMs, scanMs, retentionMs } = require('./settings');

// 연결이 끊긴 활동은 잠금 뒤 다시 검사하고, 종료 상세 데이터는 보존 기간 뒤 정리합니다.
async function runCleanup() {
    const now = Date.now();
    const stale = await ActivityPlayer.findAll({
        attributes: ['activity_id'],
        group: ['activity_id'],
        limit: 100,
        where: { last_seen_at: { [Op.lte]: new Date(now - heartbeatMs) } },
        include: [
            { association: 'activity', attributes: [], where: { status: { [Op.ne]: 'FINISHED' } } }
        ],
        raw: true
    });
    const finished = await Activity.findAll({
        attributes: ['id'],
        limit: 100,
        where: { ended_at: { [Op.lte]: new Date(now - retentionMs) }, purged_at: null }
    });
    for (const candidate of stale) {
        try {
            await sequelize.transaction(async transaction => {
                const gameSession = await state.lockSession(
                    transaction,
                    String(candidate.activity_id)
                );
                if (!gameSession || gameSession.status === 'FINISHED') return;
                const lost = gameSession.players.filter(
                    player => player.lastSeenAt.getTime() <= Date.now() - heartbeatMs
                );
                if (!lost.length) return;
                if (playing(gameSession.status)) {
                    gameSession.finish('DISCONNECTED', Date.now());
                    await recordFinished(gameSession, transaction);
                    await state.save(transaction, gameSession);
                } else {
                    const player = lost.find(row => row.userId === gameSession.hostId) ?? lost[0];
                    await leaveActivity(gameSession, player.userId, transaction);
                }
            });
        } catch (err) {
            console.error(
                JSON.stringify({
                    job: 'expire',
                    activityId: String(candidate.activity_id),
                    name: err.name
                })
            );
        }
    }
    for (const candidate of finished) {
        try {
            await sequelize.transaction(async transaction => {
                const gameSession = await state.lockSession(transaction, String(candidate.id), {
                    includePlayers: false
                });
                if (gameSession?.purge(Date.now() - retentionMs, Date.now))
                    await state.save(transaction, gameSession);
            });
        } catch (err) {
            console.error(
                JSON.stringify({ job: 'purge', activityId: String(candidate.id), name: err.name })
            );
        }
    }
}

function startCleanup() {
    let timer;
    let stopped = false;
    const tick = async () => {
        try {
            await runCleanup();
        } catch (err) {
            console.error(JSON.stringify({ job: 'cleanup', name: err.name }));
        }
        if (!stopped) timer = setTimeout(tick, scanMs).unref();
    };
    tick();
    return () => {
        stopped = true;
        clearTimeout(timer);
    };
}
module.exports = { runCleanup, startCleanup };
