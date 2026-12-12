const { Activity, ActivityPlayer, Monster, Room, Round, ActiveMembership } = require('../models');
const { GameSession } = require('./game-session');
const { newRound } = require('./battle');
const { Player } = require('./player');
const { generateRooms } = require('./rules');

// 동시 제출이 들어오면 앞 요청의 저장이 끝난 뒤 다음 요청을 처리합니다.
let previous = Promise.resolve();
function inOrder(work) {
    const result = previous.then(work);
    previous = result.catch(() => {});
    return result;
}

async function loadSession(id) {
    const row = await Activity.findOne({ where: { id } });
    if (!row) return null;
    const rows = await ActivityPlayer.findAll({
        where: { activity_id: id },
        order: [['join_order', 'ASC']]
    });
    const players = rows.map(p => new Player({
        userId: String(p.user_id),
        joinOrder: p.join_order,
        lastSeenAt: p.last_seen_at,
        stats: p.hp == null ? null : {
            hp: p.hp, maxHp: p.max_hp, attack: p.attack,
            defense: p.defense, heal: p.heal, counterChance: p.counter_chance
        }
    }));
    return new GameSession(row, players);
}

// 화면은 version이 바뀌었을 때 새 상태를 표시합니다.
async function saveActivity(game) {
    game.version++;
    await Activity.update({
        version: game.version,
        status: game.status,
        player_count: game.playerCount,
        floor: game.floor,
        cleared_floors: game.clearedFloors,
        score_units: game.clearedFloors,
        selected_room_id: game.selectedRoomId,
        current_battle_id: game.currentBattleId,
        record_id: game.recordId,
        end_reason: game.endReason,
        started_at: game.startedAt,
        ended_at: game.endedAt
    }, { where: { id: game.id } });
    if (game.status === 'FINISHED')
        await ActiveMembership.destroy({ where: { activity_id: game.id } });
}

async function savePlayers(game) {
    for (const player of game.players) {
        const stats = player.stats;
        await ActivityPlayer.update({
            hp: stats.hp, max_hp: stats.maxHp, attack: stats.attack,
            defense: stats.defense, heal: stats.heal, counter_chance: stats.counterChance
        }, { where: { activity_id: game.id, user_id: player.userId } });
    }
}

// 게임 시작과 보상 선택 완료 시에만 새 방을 만듭니다.
async function createRooms(game) {
    const monsters = await Monster.findAll({ attributes: ['id'], order: [['id', 'ASC']] });
    for (const room of generateRooms(game.floor, monsters)) {
        await Room.create({
            activity_id: game.id, floor: game.floor, room_index: room.index,
            monster_id: room.monsterId, multiplier_units: room.multiplierUnits
        });
    }
}

async function createRound(battle) {
    const round = newRound(battle);
    await Round.create({
        battle_id: battle.id,
        round_number: round.number,
        expected_users: JSON.stringify(round.expectedUsers),
        actions: '{}'
    });
}

// 이전 DB의 JSON 컬럼은 객체로, 새 DB의 TEXT 컬럼은 문자열로 읽힙니다.
function readState(value) {
    if (typeof value === 'string') return JSON.parse(value);
    return value;
}

async function loadMonster(id) {
    const row = await Monster.findOne({ where: { id } });
    if (!row) return null;
    return {
        id: row.id, name: row.name, maxHp: row.max_hp, attack: row.attack,
        defense: row.defense, heal: row.heal, counterChance: row.counter_chance
    };
}

module.exports = {
    inOrder, loadSession, saveActivity, savePlayers, createRooms, createRound, readState, loadMonster
};
