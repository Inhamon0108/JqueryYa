const express = require('express');
const { sequelize, Profile, Room, Monster, Reward } = require('../models');
const { isLoggedIn, loadActivity } = require('./helpers');
const { id, integer } = require('../utils/validate');
const { activitySummary, activityView, playersView } = require('../game/views');
const { stageOf } = require('../game/difficulty');
const { conflict } = require('../game/game-session');
const state = require('../game/state');
const { monsterFrom, roomFrom, rewardFrom } = require('../game/mappers');
const { leaveActivity } = require('../game/finish');
const generateRooms = require('../game/map-generator');

const router = express.Router();
router.use(isLoggedIn);

async function namesFor(gameSession, transaction) {
    const rows = await Profile.findAll({
        where: { user_id: gameSession.players.map(player => player.userId) },
        transaction
    });

    return new Map(rows.map(row => [String(row.user_id), row.nickname]));
}

// 대기부터 종료까지의 게임 활동 조회
router.get('/:activityId', async (req, res, next) => {
    try {
        const activityId = id(req.params.activityId, 'activityId');

        const data = await sequelize.transaction(async transaction => {
            const gameSession = await loadActivity(activityId, req.user.id, transaction, {
                allowLobbySpectators: true
            });

            return activityView(gameSession, await namesFor(gameSession, transaction));
        });

        res.json({ ok: true, data });
    } catch (err) {
        next(err);
    }
});

// 대기방 또는 진행 중인 게임에서 이탈
router.post('/:activityId/leave', async (req, res, next) => {
    try {
        const activityId = id(req.params.activityId, 'activityId');

        const data = await sequelize.transaction(async transaction => {
            const gameSession = await loadActivity(activityId, req.user.id, transaction);

            return leaveActivity(gameSession, req.user.id, transaction);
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

        const data = await sequelize.transaction(async transaction => {
            const gameSession = await loadActivity(activityId, req.user.id, transaction);
            if (gameSession.status === 'FINISHED') throw conflict();

            return { players: playersView(gameSession, await namesFor(gameSession, transaction)) };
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

        const data = await sequelize.transaction(async transaction => {
            const gameSession = await loadActivity(activityId, req.user.id, transaction);
            if (!gameSession.floor || gameSession.status === 'FINISHED') throw conflict();

            const rows = await Room.findAll({
                where: { activity_id: activityId, floor: gameSession.floor },
                order: [['room_index', 'ASC']],
                attributes: ['id', 'room_index'],
                transaction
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
        const floor = integer(req.body?.floor, 'floor');
        const roomId = id(req.body?.roomId, 'roomId');

        const data = await sequelize.transaction(async transaction => {
            const gameSession = await loadActivity(activityId, req.user.id, transaction);
            gameSession.requireRoomSelection(req.user.id, floor);

            const room = roomFrom(
                await Room.findOne({
                    where: { id: roomId, activity_id: activityId, floor },
                    transaction
                })
            );
            const monster = room
                ? monsterFrom(await Monster.findByPk(room.monsterId, { transaction }))
                : null;

            const battle = gameSession.selectRoom(
                req.user.id,
                floor,
                room ? { ...room, monster } : null
            );
            await state.save(transaction, gameSession);

            return { ...activitySummary(gameSession), battleId: battle.id, floor };
        });

        res.json({ ok: true, data });
    } catch (err) {
        next(err);
    }
});

// 현재 층의 보상 선택지 조회
router.get('/:activityId/rewards', async (req, res, next) => {
    try {
        const activityId = id(req.params.activityId, 'activityId');

        const data = await sequelize.transaction(async transaction => {
            const gameSession = await loadActivity(activityId, req.user.id, transaction);
            gameSession.requireFloor('REWARD_SELECTION');

            const reward = rewardFrom(
                await Reward.findOne({
                    where: { activity_id: activityId, floor: gameSession.floor },
                    transaction
                })
            );

            return {
                floor: gameSession.floor,
                pickCount: reward.pickCount,
                options: reward.options,
                mySelection: reward.selections[req.user.id] ?? null,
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
        const floor = integer(req.body?.floor, 'floor');

        const data = await sequelize.transaction(async transaction => {
            const gameSession = await loadActivity(activityId, req.user.id, transaction);
            gameSession.requireFloor('REWARD_SELECTION', floor);

            const reward = rewardFrom(
                await Reward.findOne({
                    where: { activity_id: activityId, floor: floor },
                    transaction
                })
            );

            const complete = gameSession.selectReward(
                req.user.id,
                floor,
                reward,
                req.body?.choices
            );
            if (complete) {
                const catalogue = await Monster.findAll({
                    order: [['id', 'ASC']],
                    attributes: ['id', 'name'],
                    transaction
                });

                gameSession.advanceFloor(
                    reward,
                    nextFloor => generateRooms(nextFloor, catalogue, Math.random),
                    Date.now
                );
            }
            await state.save(transaction, gameSession);

            const result = { accepted: true, status: gameSession.status, floor: gameSession.floor };
            return complete ? { ...result, stage: stageOf(gameSession.floor) } : result;
        });

        res.json({ ok: true, data });
    } catch (err) {
        next(err);
    }
});
module.exports = router;
