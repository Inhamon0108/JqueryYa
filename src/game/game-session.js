const { fault } = require('../errors');
const { maxPlayers, initial, scale } = require('./rules');
const { Player, PlayerStats, RewardOffer } = require('./player');
const { stale, monsterMove, resolve } = require('./battle');

const conflict = () => fault('INVALID_STATE', '현재 상태에서는 실행할 수 없습니다.');
const playing = status => status === 'ROOM_SELECTION' || status === 'IN_BATTLE' || status === 'REWARD_SELECTION';

// 활동 한 건과 참가자 목록으로 현재 게임을 불러옵니다.
class GameSession {
    constructor(row, players = []) {
        this.id = String(row.id);
        this.hostId = String(row.host_id);
        this.name = row.name;
        this.status = row.status;
        this.version = row.version;
        this.playerCount = row.player_count;
        this.players = players;
        this.floor = row.floor;
        this.clearedFloors = row.cleared_floors;
        this.selectedRoomId = row.selected_room_id ? String(row.selected_room_id) : null;
        this.currentBattleId = row.current_battle_id ? String(row.current_battle_id) : null;
        this.recordId = row.record_id ? String(row.record_id) : null;
        this.endReason = row.end_reason;
        this.startedAt = row.started_at;
        this.endedAt = row.ended_at;
        this.purgedAt = row.purged_at;
    }

    member(userId) {
        for (const player of this.players) if (player.userId === userId) return player;
    }

    requireHost(userId) {
        if (this.hostId !== userId) throw fault('HOST_ONLY', '방장만 실행할 수 있습니다.');
    }

    joinLobby(userId) {
        if (this.status !== 'WAITING') throw conflict();
        if (this.playerCount >= maxPlayers) throw fault('ACTIVITY_FULL', '대기방이 가득 찼습니다.');
        if (this.member(userId))
            throw fault('ALREADY_IN_ACTIVITY', '이미 참가 중인 활동이 있습니다.');

        this.playerCount++;
        this.players.push(new Player({ userId, joinOrder: this.playerCount }));
    }

    leaveLobby(userId) {
        if (this.status !== 'WAITING') throw conflict();
        if (!this.member(userId)) throw fault('FORBIDDEN', '활동 참가자만 접근할 수 있습니다.');

        if (userId === this.hostId) return 'CANCELLED';
        this.players = [this.member(this.hostId)];
        this.playerCount = 1;
        return 'LEFT';
    }

    startGame(userId) {
        this.requireHost(userId);
        if (this.status !== 'WAITING' || !this.players.length || this.players.length > maxPlayers)
            throw conflict();
        for (const player of this.players) player.stats = new PlayerStats(initial);
        this.status = 'ROOM_SELECTION';
        this.floor = 1;
        this.startedAt = new Date();
    }

    selectRoom(userId, floor, room, monster) {
        this.requireHost(userId);
        this.requireFloor('ROOM_SELECTION', floor);
        if (!room || room.floor !== floor || !monster)
            throw fault('STALE_ROOM', '현재 층의 방을 선택해야 합니다.');

        this.status = 'IN_BATTLE';
        this.selectedRoomId = String(room.id);
        return {
            activityId: this.id, floor, status: 'ACTIVE', roundNumber: 1,
            multiplierUnits: room.multiplier_units,
            monster: scale(monster, floor, room.multiplier_units),
            players: this.players.map(player => player.snapshot())
        };
    }

    submitAction(battle, round, userId, action, rng = Math.random) {
        if (!round) throw stale();

        // 과거 라운드의 재전송도 첫 행동을 검사한 뒤 저장된 결과를 돌려줍니다.
        const previous = round.previous(userId, action);
        if (round.resolvedAt && previous === action) return { replay: round.result };
        if (
            this.status !== 'IN_BATTLE' ||
            this.currentBattleId !== battle.id ||
            battle.status !== 'ACTIVE'
        )
            throw conflict();

        if (round.number !== battle.roundNumber) throw stale();
        if (previous) return { duplicate: true };
        round.submit(this.member(userId), action);
        if (!round.ready()) return {};

        const move = monsterMove(this.floor, rng);
        const outcome = resolve(
            this.players.map(player => player.snapshot()),
            battle.monster,
            round.actions,
            move,
            rng
        );
        round.resolvedAt = new Date();
        battle.status = outcome.status;
        battle.monster = outcome.monster;
        battle.players = outcome.players;
        if (outcome.status === 'ACTIVE') battle.roundNumber++;
        else battle.endedAt = round.resolvedAt;
        for (let i = 0; i < this.players.length; i++) {
            const player = this.players[i];
            player.stats = player.stats.withHp(outcome.players[i].hp);
        }

        const result = { move, outcome };
        if (battle.status === 'WON') {
            this.status = 'REWARD_SELECTION';
            this.clearedFloors++;
            result.reward = RewardOffer.generate(this.floor, rng);
        } else if (battle.status === 'LOST') {
            this.finish('DEFEAT', round.resolvedAt);
        }
        return result;
    }

    requireFloor(status, floor = this.floor) {
        if (this.status !== status || this.floor !== floor) throw conflict();
    }

    selectReward(userId, offer, choices) {
        const player = this.member(userId);
        if (!player) throw fault('FORBIDDEN', '활동 참가자만 접근할 수 있습니다.');
        const chosen = offer.select(userId, choices);
        if (!chosen) return false;
        player.stats = player.stats.reward(chosen);

        // 전원이 골랐을 때만 체력 회복과 다음 층 이동을 처리합니다.
        if (offer.allSelected(this.players)) {
            for (const member of this.players) member.stats = member.stats.nextFloor(this.floor);
            offer.completedAt = new Date();
            this.floor++;
            this.status = 'ROOM_SELECTION';
            this.currentBattleId = null;
            this.selectedRoomId = null;
        }
        return true;
    }

    finish(reason, time = new Date()) {
        if (!playing(this.status)) throw conflict();
        this.status = 'FINISHED';
        this.endReason = reason;
        this.endedAt = time;
    }
}

module.exports = { GameSession, conflict };
