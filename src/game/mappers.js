const { GameSession } = require('./game-session');
const { Player, RewardOffer } = require('./player');
const { Battle, Round } = require('./battle');

// SQL 컬럼명과 숫자 ID의 문자열 변환은 이 모듈에서 처리합니다.
const activityFields = {
    playerCount: 'player_count',
    status: 'status',
    floor: 'floor',
    scoreUnits: 'score_units',
    clearedFloors: 'cleared_floors',
    currentBattleId: 'current_battle_id',
    selectedRoomId: 'selected_room_id',
    recordId: 'record_id',
    version: 'version',
    startedAt: 'started_at',
    endedAt: 'ended_at',
    endReason: 'end_reason',
    purgedAt: 'purged_at'
};
const statsFields = {
    hp: 'hp',
    maxHp: 'max_hp',
    attack: 'attack',
    defense: 'defense',
    heal: 'heal',
    counterChance: 'counter_chance'
};
function fromRow(row, fields) {
    const data = {};
    for (const key of Object.keys(fields)) data[key] = row[fields[key]];
    return data;
}

function toRow(data, fields) {
    const row = {};
    for (const key of Object.keys(fields)) {
        if (data[key] !== undefined) row[fields[key]] = data[key];
    }
    return row;
}
const nullableId = id => (id == null ? null : String(id));

function sessionFrom(row, players = []) {
    const values = fromRow(row, activityFields);
    for (const key of ['currentBattleId', 'selectedRoomId', 'recordId'])
        values[key] = nullableId(values[key]);

    values.id = String(row.id);
    values.hostId = String(row.host_id);
    values.name = row.name;
    return new GameSession(
        values,
        players.map(
            player =>
                new Player({
                    userId: String(player.user_id),
                    joinOrder: player.join_order,
                    lastSeenAt: player.last_seen_at,
                    stats: player.hp == null ? null : fromRow(player, statsFields)
                })
        )
    );
}

// 새 DB는 TEXT에 JSON 문자열을 저장합니다. 기존 JSON 컬럼은 객체로 조회될 수 있습니다.
function readState(value) {
    if (typeof value === 'string') return JSON.parse(value);
    return value;
}

const battleFrom = row =>
    row
        ? new Battle({
              id: String(row.id),
              activityId: String(row.activity_id),
              roomId: nullableId(row.room_id),
              floor: row.floor,
              multiplierUnits: row.multiplier_units,
              status: row.status,
              roundNumber: row.round_number,
              monster: readState(row.monster_state),
              players: readState(row.player_state),
              endedAt: row.ended_at
          })
        : null;

const roundFrom = row =>
    row
        ? new Round({
              number: row.round_number,
              expectedUsers: readState(row.expected_users),
              actions: readState(row.actions),
              result: readState(row.result),
              resolvedAt: row.resolved_at
          })
        : null;

const rewardFrom = row =>
    row
        ? new RewardOffer({
              floor: row.floor,
              pickCount: row.pick_count,
              options: readState(row.options),
              selections: readState(row.selections),
              completedAt: row.completed_at
          })
        : null;

const roomFrom = row =>
    row
        ? {
              roomId: String(row.id),
              index: row.room_index,
              floor: row.floor,
              monsterId: row.monster_id,
              multiplierUnits: row.multiplier_units
          }
        : null;

const monsterFrom = row =>
    row
        ? {
              id: row.id,
              name: row.name,
              maxHp: row.max_hp,
              attack: row.attack,
              defense: row.defense,
              heal: row.heal,
              counterChance: row.counter_chance
          }
        : null;
const activityTo = data => toRow(data, activityFields);
const statsTo = data => toRow(data, statsFields);

module.exports = {
    readState,
    sessionFrom,
    battleFrom,
    roundFrom,
    rewardFrom,
    roomFrom,
    monsterFrom,
    activityTo,
    statsTo
};
