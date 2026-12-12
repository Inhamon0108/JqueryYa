const { Op } = require('sequelize');
const {
    Activity, ActivityPlayer, ActiveMembership, Profile, Record, RecordPlayer,
    Battle, Round, Reward, Room
} = require('../models');
const state = require('./state');

// 게임 종료와 전적 저장은 순서대로 처리합니다.
async function recordFinished(gameSession) {
    if (gameSession.recordId) return gameSession.recordId;

    const profiles = await Profile.findAll({
        where: { user_id: gameSession.players.map(player => player.userId) }
    });
    // 닉네임을 바꿔도 지난 전적에는 당시 이름이 남아야 합니다.
    const nicknames = {};
    for (const profile of profiles) nicknames[profile.user_id] = profile.nickname;
    const record = await Record.create({
        activity_id: gameSession.id,
        score_units: gameSession.clearedFloors,
        reached_floor: gameSession.floor,
        cleared_floors: gameSession.clearedFloors,
        played_at: gameSession.endedAt,
        end_reason: gameSession.endReason
    });
    try {
        for (const player of gameSession.players) {
            await RecordPlayer.create({
                record_id: record.id,
                user_id: player.userId,
                nickname_snapshot: nicknames[player.userId] || player.userId,
                join_order: player.joinOrder
            });
        }
    } catch (err) {
        // 전적에 참가자가 일부만 저장되면 이번에 만든 전적을 취소합니다.
        await Record.destroy({ where: { id: record.id } });
        throw err;
    }
    gameSession.recordId = String(record.id);
    return gameSession.recordId;
}

async function leaveActivity(gameSession, userId, reason = 'PLAYER_LEFT') {
    const activityId = gameSession.id;
    if (gameSession.status === 'WAITING') {
        const result = gameSession.leaveLobby(userId);
        if (result === 'CANCELLED') {
            await Activity.destroy({ where: { id: activityId } });
        } else {
            const where = { activity_id: activityId, user_id: userId };
            await ActiveMembership.destroy({ where });
            await ActivityPlayer.destroy({ where });
            await state.saveActivity(gameSession);
        }
        return { activityId, result };
    }

    if (gameSession.status !== 'FINISHED') {
        gameSession.finish(reason);
        await recordFinished(gameSession);
        if (gameSession.currentBattleId) {
            await Battle.update(
                { status: 'CANCELLED', ended_at: gameSession.endedAt },
                { where: { id: gameSession.currentBattleId, status: 'ACTIVE' } }
            );
        }
        await state.saveActivity(gameSession);
    }
    return {
        activityId: gameSession.id,
        result: 'FINISHED',
        recordId: gameSession.recordId,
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
                if (lost) await leaveActivity(gameSession, lost.userId, 'DISCONNECTED');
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
                await purgeDetails(candidate.id, now);
            });
        } catch (err) {
            console.error(
                JSON.stringify({ job: 'purge', activityId: String(candidate.id), name: err.name })
            );
        }
    }
}

// 종료된 활동의 상세 정보만 지우고 전적은 남깁니다.
async function purgeDetails(id, now) {
    const activity = await Activity.findOne({ where: { id, status: 'FINISHED', purged_at: null } });
    if (!activity || !activity.ended_at || activity.ended_at.getTime() > now - retentionMs) return;
    const where = { activity_id: id };
    const battles = await Battle.findAll({ where, attributes: ['id'] });
    await Round.destroy({ where: { battle_id: battles.map(battle => battle.id) } });
    await Battle.update({ monster_state: null, player_state: null, room_id: null }, { where });
    await Reward.destroy({ where });
    await Room.destroy({ where });
    await ActivityPlayer.destroy({ where });
    await Activity.update({
        purged_at: new Date(), current_battle_id: null,
        selected_room_id: null, version: activity.version + 1
    }, { where: { id } });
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
