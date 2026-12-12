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
    const profiles = await Profile.findAll({
        where: { user_id: gameSession.players.map(player => player.userId) }
    });

    const names = {};
    for (const profile of profiles) names[profile.user_id] = profile.nickname;
    return names;
}

// 대기부터 종료까지의 게임 활동 조회
router.get('/:activityId', async (req, res, next) => {
    try {
        const activityId = id(req.params.activityId, 'activityId');

        const activityDetails = await state.inOrder(async () => {
            const gameSession = await loadActivity(activityId, req.user.id, {
                allowLobbySpectators: true
            });

            return activityView(gameSession, await namesFor(gameSession));
        });

        res.json({ ok: true, data: activityDetails });
    } catch (err) {
        next(err);
    }
});

// 게임 시작 이후에만 탐험을 종료합니다. 대기방은 별도 이탈 경로를 사용합니다.
router.post('/:activityId/leave', async (req, res, next) => {
    try {
        const activityId = id(req.params.activityId, 'activityId');

        const leaveResult = await state.inOrder(async () => {
            const gameSession = await loadActivity(activityId, req.user.id);

            if (gameSession.status === 'WAITING') throw conflict();
            return leaveActivity(gameSession, req.user.id);
        });

        res.json({ ok: true, data: leaveResult });
    } catch (err) {
        next(err);
    }
});

// 플레이어 능력치 조회
router.get('/:activityId/players', async (req, res, next) => {
    try {
        const activityId = id(req.params.activityId, 'activityId');

        const party = await state.inOrder(async () => {
            const gameSession = await loadActivity(activityId, req.user.id);
            if (gameSession.status === 'FINISHED') throw conflict();

            return { players: playersView(gameSession, await namesFor(gameSession)) };
        });

        res.json({ ok: true, data: party });
    } catch (err) {
        next(err);
    }
});

// 현재 층의 탐험 방 목록 조회
router.get('/:activityId/map', async (req, res, next) => {
    try {
        const activityId = id(req.params.activityId, 'activityId');

        const floorMap = await state.inOrder(async () => {
            const gameSession = await loadActivity(activityId, req.user.id);
            if (!gameSession.floor || gameSession.status === 'FINISHED') throw conflict();

            const rooms = await Room.findAll({
                where: { activity_id: activityId, floor: gameSession.floor },
                order: [['room_index', 'ASC']],
                attributes: ['id', 'room_index']
            });

            return {
                floor: gameSession.floor,
                stage: stageOf(gameSession.floor),
                rooms: rooms.map(room => ({ roomId: String(room.id), index: room.room_index })),
                selectedRoomId: gameSession.selectedRoomId
            };
        });

        res.json({ ok: true, data: floorMap });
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

        const battleStart = await state.inOrder(async () => {
            const gameSession = await loadActivity(activityId, req.user.id);
            const room = await Room.findOne({ where: { id: roomId, activity_id: activityId, floor } });
            const monster = room ? await state.loadMonster(room.monster_id) : null;
            const battle = gameSession.selectRoom(req.user.id, floor, room, monster);
            const savedBattle = await Battle.create({
                activity_id: activityId, room_id: roomId, floor,
                multiplier_units: battle.multiplierUnits,
                monster_state: JSON.stringify(battle.monster),
                player_state: JSON.stringify(battle.players)
            });
            battle.id = String(savedBattle.id);
            gameSession.currentBattleId = battle.id;
            await state.createRound(battle);
            await state.saveActivity(gameSession);

            const summary = activitySummary(gameSession);
            summary.battleId = battle.id;
            summary.floor = floor;
            return summary;
        });

        res.json({ ok: true, data: battleStart });
    } catch (err) {
        next(err);
    }
});

async function loadReward(activityId, floor) {
    const savedReward = await Reward.findOne({ where: { activity_id: activityId, floor } });
    if (!savedReward) throw conflict();
    return new RewardOffer({
        floor, pickCount: savedReward.pick_count, completedAt: savedReward.completed_at,
        options: state.readState(savedReward.options), selections: state.readState(savedReward.selections)
    });
}

// 현재 층의 보상 선택지 조회
router.get('/:activityId/rewards', async (req, res, next) => {
    try {
        const activityId = id(req.params.activityId, 'activityId');

        const rewardOffer = await state.inOrder(async () => {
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

        res.json({ ok: true, data: rewardOffer });
    } catch (err) {
        next(err);
    }
});

// 개인 보상 선택, 전원 선택 완료 시 다음 층으로 이동
router.post('/:activityId/rewards/select', async (req, res, next) => {
    try {
        const activityId = id(req.params.activityId, 'activityId');
        const floor = integer(req.body.floor, 'floor');

        const rewardProgress = await state.inOrder(async () => {
            const gameSession = await loadActivity(activityId, req.user.id);
            // 마지막 선택의 응답을 받지 못해 다시 보내도 다음 층은 한 번만 엽니다.
            const alreadyAdvanced = gameSession.status === 'ROOM_SELECTION' && gameSession.floor === floor + 1;
            if (!alreadyAdvanced) gameSession.requireFloor('REWARD_SELECTION', floor);

            const reward = await loadReward(activityId, floor);
            if (alreadyAdvanced) {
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

            const progress = { accepted: true, status: gameSession.status, floor: gameSession.floor };
            if (reward.completedAt) progress.stage = stageOf(gameSession.floor);
            return progress;
        });

        res.json({ ok: true, data: rewardProgress });
    } catch (err) {
        next(err);
    }
});
module.exports = router;
