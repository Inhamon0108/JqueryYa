const express = require('express');
const { Profile, Room, Battle, Reward } = require('../models');
const { isLoggedIn, loadActivity } = require('./helpers');
const { id, integer } = require('../validate');
const { activitySummary, activityView, playersView } = require('../game/views');
const { stageOf } = require('../game/rules');
const { conflict } = require('../game/game-session');
const state = require('../game/state');
const { RewardOffer } = require('../game/player');
const { leaveActivity } = require('../game/finish');

const router = express.Router();
router.use(isLoggedIn);

async function namesFor(gameSession) {
    const rows = await Profile.findAll({
        where: { user_id: gameSession.players.map(player => player.userId) }
    });

    const names = {};
    for (const row of rows) names[row.user_id] = row.nickname;
    return names;
}

// 대기부터 종료까지의 게임 활동 조회
router.get('/:activityId', async (req, res, next) => {
    try {
        const activityId = id(req.params.activityId, 'activityId');

        const data = await state.inOrder(async () => {
            const gameSession = await loadActivity(activityId, req.user.id, {
                allowLobbySpectators: true
            });

            return activityView(gameSession, await namesFor(gameSession));
        });

        res.json({ ok: true, data });
    } catch (err) {
        next(err);
    }
});

// 게임 시작 이후에만 탐험을 종료합니다. 대기방은 별도 이탈 경로를 사용합니다.
router.post('/:activityId/leave', async (req, res, next) => {
    try {
        const activityId = id(req.params.activityId, 'activityId');

        const data = await state.inOrder(async () => {
            const gameSession = await loadActivity(activityId, req.user.id);

            if (gameSession.status === 'WAITING') throw conflict();
            return leaveActivity(gameSession, req.user.id);
        });

        res.json({ ok: true, data });
    } catch (err) {
        next(err);
    }
});

// 플레이어 능력치 조회
router.get('/:activityId/players', async (req, res, next) => {
    try {
        const activityId = id(req.params.activityId, 'activityId');

        const data = await state.inOrder(async () => {
            const gameSession = await loadActivity(activityId, req.user.id);
            if (gameSession.status === 'FINISHED') throw conflict();

            return { players: playersView(gameSession, await namesFor(gameSession)) };
        });

        res.json({ ok: true, data });
    } catch (err) {
        next(err);
    }
});

// 현재 층의 탐험 방 목록 조회
router.get('/:activityId/map', async (req, res, next) => {
    try {
        const activityId = id(req.params.activityId, 'activityId');

        const data = await state.inOrder(async () => {
            const gameSession = await loadActivity(activityId, req.user.id);
            if (!gameSession.floor || gameSession.status === 'FINISHED') throw conflict();

            const rows = await Room.findAll({
                where: { activity_id: activityId, floor: gameSession.floor },
                order: [['room_index', 'ASC']],
                attributes: ['id', 'room_index']
            });

            return {
                floor: gameSession.floor,
                stage: stageOf(gameSession.floor),
                rooms: rows.map(row => ({ roomId: String(row.id), index: row.room_index })),
                selectedRoomId: gameSession.selectedRoomId
            };
        });

        res.json({ ok: true, data });
    } catch (err) {
        next(err);
    }
});

// 방장이 현재 층의 탐험 방 선택
router.post('/:activityId/rooms/select', async (req, res, next) => {
    try {
        const activityId = id(req.params.activityId, 'activityId');
        const floor = integer(req.body.floor, 'floor');
        const roomId = id(req.body.roomId, 'roomId');

        const data = await state.inOrder(async () => {
            const gameSession = await loadActivity(activityId, req.user.id);
            const room = await Room.findOne({ where: { id: roomId, activity_id: activityId, floor } });
            const monster = room ? await state.loadMonster(room.monster_id) : null;
            const battle = gameSession.selectRoom(req.user.id, floor, room, monster);
            const row = await Battle.create({
                activity_id: activityId, room_id: roomId, floor,
                multiplier_units: battle.multiplierUnits,
                monster_state: JSON.stringify(battle.monster),
                player_state: JSON.stringify(battle.players)
            });
            battle.id = String(row.id);
            gameSession.currentBattleId = battle.id;
            await state.createRound(battle);
            await state.saveActivity(gameSession);

            const result = activitySummary(gameSession);
            result.battleId = battle.id;
            result.floor = floor;
            return result;
        });

        res.json({ ok: true, data });
    } catch (err) {
        next(err);
    }
});

async function loadReward(activityId, floor) {
    const row = await Reward.findOne({ where: { activity_id: activityId, floor } });
    if (!row) throw conflict();
    return new RewardOffer({
        floor, pickCount: row.pick_count, completedAt: row.completed_at,
        options: state.readState(row.options), selections: state.readState(row.selections)
    });
}

// 현재 층의 보상 선택지 조회
router.get('/:activityId/rewards', async (req, res, next) => {
    try {
        const activityId = id(req.params.activityId, 'activityId');

        const data = await state.inOrder(async () => {
            const gameSession = await loadActivity(activityId, req.user.id);
            gameSession.requireFloor('REWARD_SELECTION');

            const reward = await loadReward(activityId, gameSession.floor);

            return {
                floor: gameSession.floor,
                pickCount: reward.pickCount,
                options: reward.options,
                mySelection: reward.selections[req.user.id] || null,
                submittedCount: Object.keys(reward.selections).length,
                requiredCount: gameSession.players.length
            };
        });

        res.json({ ok: true, data });
    } catch (err) {
        next(err);
    }
});

// 개인 보상 선택, 전원 선택 완료 시 다음 층으로 이동
router.post('/:activityId/rewards/select', async (req, res, next) => {
    try {
        const activityId = id(req.params.activityId, 'activityId');
        const floor = integer(req.body.floor, 'floor');

        const data = await state.inOrder(async () => {
            const gameSession = await loadActivity(activityId, req.user.id);
            // 마지막 선택의 응답을 받지 못해 다시 보내도 다음 층은 한 번만 엽니다.
            const retry = gameSession.status === 'ROOM_SELECTION' && gameSession.floor === floor + 1;
            if (!retry) gameSession.requireFloor('REWARD_SELECTION', floor);

            const reward = await loadReward(activityId, floor);
            if (retry) {
                if (!reward.completedAt || !reward.selections[req.user.id]) throw conflict();
                reward.select(req.user.id, req.body.choices);
            } else if (gameSession.selectReward(req.user.id, reward, req.body.choices)) {
                await state.savePlayers(gameSession);
                await Reward.update({
                    selections: JSON.stringify(reward.selections), completed_at: reward.completedAt
                }, { where: { activity_id: activityId, floor } });
                if (reward.completedAt) await state.createRooms(gameSession);
                await state.saveActivity(gameSession);
            }

            const result = { accepted: true, status: gameSession.status, floor: gameSession.floor };
            if (reward.completedAt) result.stage = stageOf(gameSession.floor);
            return result;
        });

        res.json({ ok: true, data });
    } catch (err) {
        next(err);
    }
});
module.exports = router;
