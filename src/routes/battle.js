const express = require('express');
const { sequelize, Monster, Battle, Round } = require('../models');
const { isLoggedIn, loadActivity } = require('./helpers');
const { id, integer, choice, string } = require('../utils/validate');
const { fault } = require('../utils/fault');
const { actions } = require('../game/rules');
const { monsterFrom, battleFrom, roundFrom } = require('../game/mappers');
const { battleView, actionView } = require('../game/views');
const { resolve } = require('../game/combat');
const { recordFinished } = require('../game/finish');
const state = require('../game/state');

const router = express.Router();
router.use(isLoggedIn);

// 전투의 활동 행을 먼저 잠근 다음 전투 소속을 다시 확인합니다.
async function loadBattle(battleId, userId, transaction) {
    const row = await Battle.findByPk(battleId, { attributes: ['activity_id'], transaction });
    if (!row) throw fault('NOT_FOUND', '전투를 찾을 수 없습니다.');

    const gameSession = await loadActivity(String(row.activity_id), userId, transaction);
    const battle = battleFrom(
        await Battle.findOne({ where: { id: battleId, activity_id: gameSession.id }, transaction })
    );
    if (!battle) throw fault('NOT_FOUND', '전투를 찾을 수 없습니다.');
    return { gameSession, battle };
}

// 몬스터 도감 목록
router.get('/monsters', async (req, res, next) => {
    try {
        const rows = await Monster.findAll({ order: [['id', 'ASC']], attributes: ['id', 'name'] });

        res.json({
            ok: true,
            data: { items: rows.map(row => ({ monsterId: row.id, name: row.name })) }
        });
    } catch (err) {
        next(err);
    }
});

// 몬스터 기본 능력치
router.get('/monsters/:monsterId', async (req, res, next) => {
    try {
        const monsterId = string(req.params.monsterId, { key: 'monsterId', min: 1, max: 20 });

        const monster = monsterFrom(await Monster.findByPk(monsterId));
        if (!monster) throw fault('NOT_FOUND', '몬스터를 찾을 수 없습니다.');

        const { id: key, ...stats } = monster;
        res.json({ ok: true, data: { monsterId: key, ...stats } });
    } catch (err) {
        next(err);
    }
});

// 게임 활동의 현재 전투
router.get('/active', async (req, res, next) => {
    try {
        const activityId = id(req.query.activityId, 'activityId');

        const data = await sequelize.transaction(async transaction => {
            const gameSession = await loadActivity(activityId, req.user.id, transaction);
            return gameSession.status === 'IN_BATTLE'
                ? { battleId: gameSession.currentBattleId, activityId }
                : { battleId: null };
        });

        res.json({ ok: true, data });
    } catch (err) {
        next(err);
    }
});

// 전투 상태 조회
router.get('/:battleId', async (req, res, next) => {
    try {
        const battleId = id(req.params.battleId, 'battleId');

        const data = await sequelize.transaction(async transaction => {
            const { gameSession, battle } = await loadBattle(battleId, req.user.id, transaction);
            const round = roundFrom(
                await Round.findOne({
                    where: { battle_id: battleId, round_number: battle.roundNumber },
                    transaction
                })
            );

            return battleView(gameSession, battle, round, req.user.id);
        });

        res.json({ ok: true, data });
    } catch (err) {
        next(err);
    }
});

// 생존 참가자 모두가 제출하면 라운드 처리
router.post('/:battleId/actions', async (req, res, next) => {
    try {
        const battleId = id(req.params.battleId, 'battleId');
        const roundNumber = integer(req.body?.roundNumber, 'roundNumber');
        const action = choice(req.body?.action, actions, 'action');

        const data = await sequelize.transaction(async transaction => {
            const { gameSession, battle } = await loadBattle(battleId, req.user.id, transaction);
            const round = roundFrom(
                await Round.findOne({
                    where: { battle_id: battleId, round_number: roundNumber },
                    transaction
                })
            );

            const transition = gameSession.submitAction(
                battle,
                round,
                req.user.id,
                action,
                resolve,
                Math.random,
                Date.now
            );
            if (Object.hasOwn(transition, 'replay')) return transition.replay;

            await recordFinished(gameSession, transaction);
            const result = actionView(gameSession, battle, round, transition);
            await state.save(transaction, gameSession, {
                roundResult: round.resolvedAt ? result : null
            });

            return result;
        });

        res.json({ ok: true, data });
    } catch (err) {
        next(err);
    }
});

// 처리된 라운드 결과 조회
router.get('/:battleId/rounds/:roundNumber', async (req, res, next) => {
    try {
        const battleId = id(req.params.battleId, 'battleId');
        const roundNumber = integer(req.params.roundNumber, 'roundNumber');

        const data = await sequelize.transaction(async transaction => {
            await loadBattle(battleId, req.user.id, transaction);
            const round = await Round.findOne({
                where: { battle_id: battleId, round_number: roundNumber },
                transaction
            });
            if (!round) throw fault('NOT_FOUND', '라운드를 찾을 수 없습니다.');
            if (!round.resolved_at) throw fault('ROUND_PENDING', '라운드 처리 대기 중입니다.');

            return round.result;
        });

        res.json({ ok: true, data });
    } catch (err) {
        next(err);
    }
});
module.exports = router;
