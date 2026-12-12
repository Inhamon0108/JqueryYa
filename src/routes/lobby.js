const express = require('express');
const { Activity, ActivityPlayer, ActiveMembership, Profile } = require('../models');
const { isLoggedIn, loadActivity } = require('./helpers');
const { id, page, string, shortName } = require('../validate');
const { fault } = require('../errors');
const { leaveActivity } = require('../game/finish');
const { GameSession, conflict } = require('../game/game-session');
const state = require('../game/state');
const { activitySummary } = require('../game/views');
const { maxPlayers } = require('../game/rules');

const router = express.Router();
router.use(isLoggedIn);

async function addPlayer(activityId, userId, joinOrder) {
    await ActivityPlayer.create({
        activity_id: activityId, user_id: userId, join_order: joinOrder, last_seen_at: new Date()
    });
}

// 대기방 생성부터 탐험 종료까지 동일한 activityId를 사용합니다.
router.route('/')
    // 대기방 생성
    .post(async (req, res, next) => {
        try {
            const name =
                req.body.name === undefined
                    ? undefined
                    : string(req.body.name, { key: 'name', min: 1, max: 40 });

            const data = await state.inOrder(async () => {
                const profile = await Profile.findOne({ where: { user_id: req.user.id } });
                const fallback =
                    shortName((profile && profile.nickname) || '플레이어', 36) + '의 방';
                if (await ActiveMembership.findOne({ where: { user_id: req.user.id } }))
                    throw fault('ALREADY_IN_ACTIVITY', '이미 참가 중인 활동이 있습니다.');

                const row = await Activity.create(
                    { host_id: req.user.id, name: name || fallback }
                );
                const gameSession = new GameSession(row);
                try {
                    await ActiveMembership.create({ activity_id: row.id, user_id: req.user.id });
                    await addPlayer(row.id, req.user.id, 1);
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

            const where = { status: 'WAITING', player_count: 1 };
            const available = await Activity.findAll({ where, attributes: ['id'] });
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
            res.json({ ok: true, data: { items, page: current, limit, total: available.length } });
        } catch (err) {
            next(err);
        }
    });

// 대기방 참가
router.post('/:activityId/join', async (req, res, next) => {
    try {
        const activityId = id(req.params.activityId, 'activityId');

        const data = await state.inOrder(async () => {
            const gameSession = await state.loadSession(activityId);
            if (!gameSession) throw fault('NOT_FOUND', '활동을 찾을 수 없습니다.');

            gameSession.joinLobby(req.user.id);
            if (await ActiveMembership.findOne({ where: { user_id: req.user.id } }))
                throw fault('ALREADY_IN_ACTIVITY', '이미 참가 중인 활동이 있습니다.');

            const where = { activity_id: activityId, user_id: req.user.id };
            await ActiveMembership.create(where);
            try {
                await addPlayer(activityId, req.user.id, gameSession.playerCount);
                await state.saveActivity(gameSession);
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
        const data = await state.inOrder(async () => {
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

        const data = await state.inOrder(async () => {
            const gameSession = await loadActivity(activityId, req.user.id);
            gameSession.startGame(req.user.id);
            await state.savePlayers(gameSession);
            await state.createRooms(gameSession);
            await state.saveActivity(gameSession);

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
