const { Op } = require('sequelize');
const { playing } = require('./game-session');
const { Activity, ActivityPlayer, Profile, Record, RecordPlayer, ActiveMembership } = require('../models');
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
const heartbeatMs = 120000;
const scanMs = 15000;
const retentionMs = 600000;

// 연결이 끊긴 활동은 처리 직전에 다시 검사하고, 종료 상세 데이터는 보존 기간 뒤 정리합니다.
async function runCleanup() {
    const now = Date.now();
    const stale = await ActivityPlayer.findAll({
        attributes: ['activity_id', 'user_id'],
        where: { last_seen_at: { [Op.lte]: new Date(now - heartbeatMs) } },
        include: [{ model: Activity, attributes: [], where: { purged_at: null, ended_at: null } }],
        limit: 100
    });
    const finished = await Activity.findAll({
        attributes: ['id'],
        limit: 100,
        where: { ended_at: { [Op.lte]: new Date(now - retentionMs) }, purged_at: null }
    });
    for (const candidate of stale) {
        try {
            await state.inOrder(async () => {
                const gameSession = await state.loadSession(String(candidate.activity_id));
                if (!gameSession || gameSession.status === 'FINISHED') return;
                let lost;
                for (const player of gameSession.players) {
                    if (player.lastSeenAt.getTime() <= Date.now() - heartbeatMs) {
                        lost = player;
                        if (player.userId === gameSession.hostId) break;
                    }
                }
                if (!lost) return;
                if (playing(gameSession.status)) {
                    gameSession.finish('DISCONNECTED', Date.now());
                    await recordFinished(gameSession);
                    await state.save(gameSession);
                } else {
                    await leaveActivity(gameSession, lost.userId);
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
            await state.inOrder(async () => {
                const gameSession = await state.loadSession(String(candidate.id), {
                    includePlayers: false
                });
                if (gameSession && gameSession.purge(Date.now() - retentionMs))
                    await state.save(gameSession);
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
        if (!stopped) timer = setTimeout(tick, scanMs);
    };
    tick();
    return () => {
        stopped = true;
        clearTimeout(timer);
    };
}

module.exports = { recordFinished, leaveActivity, runCleanup, startCleanup, retentionMs };
