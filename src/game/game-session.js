const { fault } = require('../utils/fault');
const { maxPlayers, initial } = require('./rules');
const { Player, PlayerStats } = require('./player');
const { Score, gainedUnits } = require('./score');
const { Battle, stale } = require('./battle');
const { scale } = require('./difficulty');
const { monsterMove } = require('./combat');
const GameFinished = require('./game-finished');
const RewardOffer = require('./reward-offer');

const conflict = () => fault('INVALID_STATE', '현재 상태에서는 실행할 수 없습니다.');
const playing = status => ['ROOM_SELECTION', 'IN_BATTLE', 'REWARD_SELECTION'].includes(status);

// Activity는 대기부터 종료까지의 게임 활동이며 GameSession이 상태 전이와 저장할 변경을 관리합니다.
class GameSession {
    constructor(data, players = []) {
        const { scoreUnits, ...state } = data;
        Object.assign(this, state);
        this.score = new Score(scoreUnits);
        this.players = players;
        this.changes = { state: {}, players: new Map() };
    }

    change(values) {
        const changes = { ...values, version: this.version + 1 };
        Object.assign(this, changes);
        Object.assign(this.changes.state, changes);
    }

    member(userId) {
        return this.players.find(player => player.userId === userId);
    }

    requireHost(userId) {
        if (this.hostId !== userId) throw fault('HOST_ONLY', '방장만 실행할 수 있습니다.');
    }

    #addPlayer(userId, joinOrder, now) {
        const player = new Player({ userId, joinOrder, lastSeenAt: new Date(now) });
        this.players.push(player);
        this.changes.added = player;
    }

    open(now) {
        if (this.status !== 'WAITING' || this.players.length) throw conflict();
        this.#addPlayer(this.hostId, 1, now);
    }

    joinLobby(userId, now) {
        if (this.status !== 'WAITING') throw conflict();
        if (this.playerCount >= maxPlayers) throw fault('ACTIVITY_FULL', '대기방이 가득 찼습니다.');
        if (this.member(userId))
            throw fault('ALREADY_IN_ACTIVITY', '이미 참가 중인 활동이 있습니다.');

        this.#addPlayer(userId, this.playerCount + 1, now);
        this.change({ playerCount: this.playerCount + 1 });
    }

    leaveLobby(userId) {
        if (this.status !== 'WAITING') throw conflict();
        if (!this.member(userId)) throw fault('FORBIDDEN', '활동 참가자만 접근할 수 있습니다.');

        if (userId === this.hostId) {
            this.changes.deleteSession = true;
            return 'CANCELLED';
        }

        this.players = this.players.filter(player => player.userId !== userId);
        this.changes.removed = userId;
        this.change({ playerCount: this.playerCount - 1 });
        return 'LEFT';
    }

    requireStart(userId) {
        this.requireHost(userId);
        if (
            this.status !== 'WAITING' ||
            this.players.length < 1 ||
            this.players.length > maxPlayers
        )
            throw conflict();
    }

    startGame(userId, createRooms, now) {
        this.requireStart(userId);
        this.changes.rooms = createRooms(1);
        for (const player of this.players) this.setStats(player, new PlayerStats(initial));
        this.change({ status: 'ROOM_SELECTION', floor: 1, startedAt: new Date(now()) });
    }

    requireRoomSelection(userId, floor) {
        this.requireHost(userId);
        this.requireFloor('ROOM_SELECTION', floor);
    }

    selectRoom(userId, floor, selected) {
        this.requireRoomSelection(userId, floor);
        if (!selected || selected.floor !== floor)
            throw fault('STALE_ROOM', '현재 층의 방을 선택해야 합니다.');

        const { roomId, multiplierUnits, monster } = selected;
        const battle = new Battle({
            activityId: this.id,
            roomId,
            floor,
            multiplierUnits,
            monster: scale(monster, floor, multiplierUnits),
            players: this.players.map(player => player.snapshot())
        });

        this.changes.newBattle = battle;
        this.changes.nextRound = battle.firstRound();
        this.change({ status: 'IN_BATTLE', selectedRoomId: roomId });
        return battle;
    }

    submitAction(battle, round, userId, action, resolve, rng, now) {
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

        battle.requireCurrent(round);
        if (round.submit(this.member(userId), action)) this.changes.round = round;
        if (!round.ready) {
            if (!previous) this.change({});
            return {};
        }

        const move = monsterMove(this.floor, rng);
        const outcome = resolve(
            this.players.map(player => player.snapshot()),
            battle.monster,
            round.actions,
            move,
            rng
        );
        const time = now();

        round.resolvedAt = new Date(time);
        this.changes.round = round;
        this.changes.battle = battle;
        this.changes.nextRound = battle.applyOutcome(outcome, time);
        for (const [index, player] of this.players.entries()) {
            this.setStats(player, player.stats.withHp(outcome.players[index].hp));
        }

        const result = { move, outcome };
        if (battle.status === 'WON') {
            result.gained = gainedUnits(this.floor, battle.multiplierUnits);
            this.changes.newReward = RewardOffer.generate(this.floor, rng);
            this.score = this.score.add(result.gained);
            this.change({
                status: 'REWARD_SELECTION',
                scoreUnits: this.score.units.toString(),
                clearedFloors: this.clearedFloors + 1
            });
        } else if (battle.status === 'LOST') {
            this.finish('DEFEAT', now());
        } else {
            this.change({});
        }

        return result;
    }

    requireFloor(status, floor = this.floor) {
        if (this.status !== status || this.floor !== floor) throw conflict();
    }

    selectReward(userId, floor, offer, choices) {
        this.requireFloor('REWARD_SELECTION', floor);
        if (offer?.floor !== floor) throw conflict();
        const player = this.member(userId);
        if (!player) throw fault('FORBIDDEN', '활동 참가자만 접근할 수 있습니다.');

        const chosen = offer.select(userId, choices);
        if (!chosen) return false;

        this.setStats(player, player.stats.reward(chosen));
        this.changes.reward = offer;
        if (offer.allSelected(this.players)) return true;

        this.change({});
        return false;
    }

    advanceFloor(offer, createRooms, now) {
        this.requireFloor('REWARD_SELECTION', offer.floor);
        if (offer !== this.changes.reward || !offer.allSelected(this.players)) throw conflict();
        const nextFloor = this.floor + 1;
        for (const player of this.players)
            this.setStats(player, player.stats.nextFloor(this.floor));

        offer.completedAt = new Date(now());
        this.changes.rooms = createRooms(nextFloor);
        this.change({
            status: 'ROOM_SELECTION',
            floor: nextFloor,
            currentBattleId: null,
            selectedRoomId: null
        });
    }

    finish(reason, time) {
        if (this.status === 'FINISHED') return;
        if (!playing(this.status)) throw conflict();

        const endedAt = new Date(time);
        this.changes.cancelBattleId = this.currentBattleId;
        this.changes.finished = new GameFinished({
            activityId: this.id,
            scoreUnits: this.score.units.toString(),
            reachedFloor: this.floor,
            clearedFloors: this.clearedFloors,
            playedAt: endedAt.toISOString(),
            endReason: reason,
            participants: this.players.map(({ userId, joinOrder }) => ({ userId, joinOrder }))
        });
        this.change({ status: 'FINISHED', endReason: reason, endedAt });
    }

    attachRecord(id) {
        this.recordId = id;
        this.changes.state.recordId = id;
    }

    linkBattle(id) {
        this.currentBattleId = id;
        this.changes.state.currentBattleId = id;
    }

    purge(cutoff, now) {
        if (this.status !== 'FINISHED' || this.purgedAt || this.endedAt.getTime() > cutoff)
            return false;

        this.changes.purgeDetails = true;
        this.change({ purgedAt: new Date(now()), currentBattleId: null, selectedRoomId: null });
        return true;
    }

    setStats(player, stats) {
        player.stats = stats;
        this.changes.players.set(player.userId, stats);
    }
}

module.exports = { GameSession, conflict, playing };
