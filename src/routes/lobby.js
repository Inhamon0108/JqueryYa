const inOrder = require('../game/order');
const express = require('express');
const { Op } = require('sequelize');
const { Activity, ActivityPlayer, ActiveMembership, Profile, Monster } = require('../models');
const { isLoggedIn, loadActivity } = require('./helpers');
const { id, page, string, shortName } = require('../utils/validate');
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
                req.body.name === undefined
                    ? undefined
                    : string(req.body.name, { key: 'name', min: 1, max: 40 });

            const data = await inOrder(async () => {
                const profile = await Profile.findByPk(req.user.id);
                const fallback =
                    shortName((profile && profile.nickname) || '플레이어', 36) + '의 방';
                if (await ActiveMembership.findByPk(req.user.id))
                    throw fault('ALREADY_IN_ACTIVITY', '이미 참가 중인 활동이 있습니다.');

                const row = await Activity.create(
                    { host_id: req.user.id, name: name || fallback }
                );
                const gameSession = sessionFrom(row);
                try {
                    await ActiveMembership.create({ activity_id: row.id, user_id: req.user.id });
                    gameSession.open(Date.now());
                    await state.save(gameSession);
                } catch (err) {
                    await Activity.destroy({ where: { id: row.id } });
                    throw err;
                }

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

            const where = { status: 'WAITING', player_count: { [Op.lt]: maxPlayers } };
            const count = await Activity.count({ where });
            const rows = await Activity.findAll({
                where,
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

        const data = await inOrder(async () => {
            const gameSession = await state.loadSession(activityId);
            if (!gameSession) throw fault('NOT_FOUND', '활동을 찾을 수 없습니다.');

            gameSession.joinLobby(req.user.id, Date.now());
            if (await ActiveMembership.findByPk(req.user.id))
                throw fault('ALREADY_IN_ACTIVITY', '이미 참가 중인 활동이 있습니다.');

            const where = { activity_id: activityId, user_id: req.user.id };
            await ActiveMembership.create(where);
            try {
                await state.save(gameSession);
            } catch (err) {
                await ActivityPlayer.destroy({ where });
                await ActiveMembership.destroy({ where });
                throw err;
            }

            const result = activitySummary(gameSession);
            result.playerCount = gameSession.playerCount;
            return result;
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
        const data = await inOrder(async () => {
            const gameSession = await loadActivity(activityId, req.user.id);
            if (gameSession.status !== 'WAITING') throw conflict();
            return leaveActivity(gameSession, req.user.id);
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

        const data = await inOrder(async () => {
            const gameSession = await loadActivity(activityId, req.user.id);
            gameSession.requireStart(req.user.id);

            const catalogue = await Monster.findAll({
                order: [['id', 'ASC']],
                attributes: ['id', 'name']
            });

            gameSession.startGame(
                req.user.id,
                floor => generateRooms(floor, catalogue, Math.random),
                Date.now
            );
            await state.save(gameSession);

            const result = activitySummary(gameSession);
            result.floor = 1;
            result.stage = 1;
            result.score = 0;
            return result;
        });

        res.json({ ok: true, data });
    } catch (err) {
        next(err);
    }
});
module.exports = router;
