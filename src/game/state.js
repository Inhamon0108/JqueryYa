const models = require('../models');
const { sessionFrom, activityTo, statsTo } = require('./mappers');

// 게임 상태의 복원과 변경분 저장을 여러 API에서 공유합니다.
async function loadSession(id, { includePlayers = true } = {}) {
    const { Activity, ActivityPlayer } = models;
    const row = await Activity.findByPk(id);
    if (!row) return null;

    const players = includePlayers
        ? await ActivityPlayer.findAll({
              where: { activity_id: id },
              order: [['join_order', 'ASC']]
          })
        : [];
    return sessionFrom(row, players);
}

// 루트가 결정한 변경을 적용하며 이전 방·라운드 전체를 다시 저장하지 않습니다.
async function save(gameSession, { roundResult = null } = {}) {
    const { Activity, ActivityPlayer, Room } = models;
    const activityId = gameSession.id;
    const { changes } = gameSession;
    const where = { activity_id: activityId };

    if (changes.deleteSession) {
        await Activity.destroy({ where: { id: activityId } });
        return gameSession;
    }

    if (changes.added) {
        const { userId, joinOrder, lastSeenAt } = changes.added;
        await ActivityPlayer.create(
            { activity_id: activityId, user_id: userId, join_order: joinOrder, last_seen_at: lastSeenAt }
        );
    }
    if (changes.removed) {
        await ActivityPlayer.destroy({
            where: { activity_id: activityId, user_id: changes.removed }
        });
    }
    for (const userId of Object.keys(changes.players)) {
        const stats = changes.players[userId];
        await ActivityPlayer.update(statsTo(stats), {
            where: { activity_id: activityId, user_id: userId }
        });
    }

    await saveBattle(gameSession, roundResult);
    await saveReward(activityId, changes);
    if (changes.rooms) {
        for (const room of changes.rooms) {
            await Room.create({
                activity_id: activityId,
                floor: room.floor,
                room_index: room.index,
                monster_id: room.monsterId,
                multiplier_units: room.multiplierUnits
            });
        }
    }
    if (changes.purgeDetails) await purgeDetails(activityId);
    if (Object.keys(changes.state).length) {
        await Activity.update(activityTo(changes.state), {
            where: { id: activityId }
        });
    }
    if (changes.finished) await models.ActiveMembership.destroy({ where });
    return gameSession;
}

async function saveBattle(gameSession, result) {
    const { Battle, Round } = models;
    const { newBattle, battle, round, nextRound, cancelBattleId } = gameSession.changes;
    const current = newBattle || battle;

    if (newBattle) {
        const row = await Battle.create(
            {
                activity_id: gameSession.id,
                room_id: newBattle.roomId,
                floor: newBattle.floor,
                multiplier_units: newBattle.multiplierUnits,
                monster_state: newBattle.monster,
                player_state: newBattle.players
            }
        );
        newBattle.id = String(row.id);
        gameSession.linkBattle(newBattle.id);
    } else if (battle) {
        await Battle.update(
            {
                monster_state: battle.monster,
                player_state: battle.players,
                status: battle.status,
                round_number: battle.roundNumber,
                ended_at: battle.endedAt
            },
            { where: { id: battle.id } }
        );
    }

    if (round) {
        const values = { actions: round.actions };
        if (round.resolvedAt) {
            values.result = result;
            values.resolved_at = round.resolvedAt;
        }
        await Round.update(values, {
            where: { battle_id: gameSession.currentBattleId, round_number: round.number }
        });
    }
    if (nextRound) {
        await Round.create(
            {
                battle_id: current.id,
                round_number: nextRound.number,
                expected_users: nextRound.expectedUsers,
                actions: {}
            }
        );
    }
    if (cancelBattleId) {
        await Battle.update(
            { status: 'CANCELLED', ended_at: gameSession.endedAt },
            { where: { id: cancelBattleId, status: 'ACTIVE' } }
        );
    }
}

async function saveReward(activityId, { newReward, reward }) {
    const { Reward } = models;
    if (newReward) {
        await Reward.create(
            {
                activity_id: activityId,
                floor: newReward.floor,
                pick_count: newReward.pickCount,
                options: newReward.options,
                selections: {}
            }
        );
    }
    if (reward) {
        await Reward.update(
            { selections: reward.selections, completed_at: reward.completedAt },
            { where: { activity_id: activityId, floor: reward.floor } }
        );
    }
}

async function purgeDetails(activityId) {
    const { Battle, Round, Reward, Room, ActivityPlayer } = models;
    const where = { activity_id: activityId };
    const battles = await Battle.findAll({ where, attributes: ['id'] });
    await Round.destroy({ where: { battle_id: battles.map(battle => battle.id) } });
    await Battle.update(
        { monster_state: null, player_state: null, room_id: null },
        { where }
    );
    for (const model of [Reward, Room, ActivityPlayer]) await model.destroy({ where });
}

module.exports = {
    loadSession,
    save,
    saveBattle,
    saveReward,
    purgeDetails
};
