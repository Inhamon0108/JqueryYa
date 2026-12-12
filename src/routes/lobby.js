const express = require('express');
const { Op } = require('sequelize');
const { sequelize, Activity, ActiveMembership, Profile, Monster } = require('../models');
const { isLoggedIn, loadActivity } = require('./helpers');
const { id, page, string } = require('../utils/validate');
const { fault } = require('../utils/fault');
const { sessionFrom } = require('../game/mappers');
const { leaveActivity } = require('../game/finish');
const { conflict } = require('../game/game-session');
const state = require('../game/state');
const { activitySummary } = require('../game/views');
const { maxPlayers } = require('../game/rules');
const generateRooms = require('../game/map-generator');

const router = express.Router();
router.use(isLoggedIn);

// 대기방 생성부터 탐험 종료까지 동일한 activityId를 사용합니다.
router.route('/')
    // 대기방 생성
    .post(async (req, res, next) => {
        try {
            const name =
                req.body?.name === undefined
                    ? undefined
                    : string(req.body.name, { key: 'name', min: 1, max: 40 });

            const data = await sequelize.transaction(async transaction => {
                const profile = await Profile.findByPk(req.user.id, { transaction });
                const fallback =
                    [...(profile?.nickname || '플레이어')].slice(0, 36).join('') + '의 방';
                if (await ActiveMembership.findByPk(req.user.id, { transaction }))
                    throw fault('ALREADY_IN_ACTIVITY', '이미 참가 중인 활동이 있습니다.');

                const row = await Activity.create(
                    { host_id: req.user.id, name: name ?? fallback },
                    { transaction }
                );
                const gameSession = sessionFrom(row);
                await ActiveMembership.create(
                    { activity_id: row.id, user_id: req.user.id },
                    { transaction }
                );
                gameSession.open(Date.now());
                await state.save(transaction, gameSession);

                return activitySummary(gameSession);
            });

            res.status(201).json({ ok: true, data });
        } catch (err) {
            next(err);
        }
    })
    // 참가 가능한 대기방 목록
    .get(async (req, res, next) => {
        try {
            const { page: current, limit, offset } = page(req.query);

            const { rows, count } = await Activity.findAndCountAll({
                where: { status: 'WAITING', player_count: { [Op.lt]: maxPlayers } },
                order: [['id', 'DESC']],
                limit,
                offset
            });

            const items = rows.map(row => ({
                activityId: String(row.id),
                name: row.name,
                hostId: String(row.host_id),
                playerCount: row.player_count,
                maxPlayers
            }));
            res.json({ ok: true, data: { items, page: current, limit, total: count } });
        } catch (err) {
            next(err);
        }
    });

// 대기방 참가
router.post('/:activityId/join', async (req, res, next) => {
    try {
        const activityId = id(req.params.activityId, 'activityId');

        const data = await sequelize.transaction(async transaction => {
            const gameSession = await state.lockSession(transaction, activityId);
            if (!gameSession) throw fault('NOT_FOUND', '활동을 찾을 수 없습니다.');

            gameSession.joinLobby(req.user.id, Date.now());
            if (await ActiveMembership.findByPk(req.user.id, { transaction }))
                throw fault('ALREADY_IN_ACTIVITY', '이미 참가 중인 활동이 있습니다.');

            await ActiveMembership.create(
                { activity_id: activityId, user_id: req.user.id },
                { transaction }
            );
            await state.save(transaction, gameSession);

            return { ...activitySummary(gameSession), playerCount: gameSession.playerCount };
        });

        res.json({ ok: true, data });
    } catch (err) {
        next(err);
    }
});

// 게임 시작과 이탈이 겹쳐도 대기방 이탈 요청으로 진행 중인 게임을 끝내지 않습니다.
router.post('/:activityId/leave', async (req, res, next) => {
    try {
        const activityId = id(req.params.activityId, 'activityId');
        const data = await sequelize.transaction(async transaction => {
            const gameSession = await loadActivity(activityId, req.user.id, transaction);
            if (gameSession.status !== 'WAITING') throw conflict();
            return leaveActivity(gameSession, req.user.id, transaction);
        });

        res.json({ ok: true, data });
    } catch (err) {
        next(err);
    }
});

// 방장이 게임 시작
router.post('/:activityId/start', async (req, res, next) => {
    try {
        const activityId = id(req.params.activityId, 'activityId');

        const data = await sequelize.transaction(async transaction => {
            const gameSession = await loadActivity(activityId, req.user.id, transaction);
            gameSession.requireStart(req.user.id);

            const catalogue = await Monster.findAll({
                order: [['id', 'ASC']],
                attributes: ['id', 'name'],
                transaction
            });

            gameSession.startGame(
                req.user.id,
                floor => generateRooms(floor, catalogue, Math.random),
                Date.now
            );
            await state.save(transaction, gameSession);

            return { ...activitySummary(gameSession), floor: 1, stage: 1, score: 0 };
        });

        res.json({ ok: true, data });
    } catch (err) {
        next(err);
    }
});
module.exports = router;
