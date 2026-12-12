const express = require('express');
const { Monster, Battle, Round, Reward } = require('../models');
const { isLoggedIn, loadActivity } = require('./helpers');
const { id, integer, choice, string } = require('../validate');
const { fault } = require('../errors');
const { actions } = require('../game/rules');
const { BattleRound } = require('../game/battle');
const { battleView, actionView } = require('../game/views');
const { recordFinished } = require('../game/finish');
const state = require('../game/state');

const router = express.Router();
router.use(isLoggedIn);

// 전투의 활동과 참가 권한을 확인합니다.
async function loadBattle(battleId, userId) {
    const row = await Battle.findOne({ where: { id: battleId } });
    if (!row) throw fault('NOT_FOUND', '전투를 찾을 수 없습니다.');

    const gameSession = await loadActivity(String(row.activity_id), userId);
    const battle = {
        id: battleId, activityId: gameSession.id, floor: row.floor,
        multiplierUnits: row.multiplier_units, status: row.status, roundNumber: row.round_number,
        monster: state.readState(row.monster_state), players: state.readState(row.player_state),
        endedAt: row.ended_at
    };
    return { gameSession, battle };
}

async function loadRound(battleId, number) {
    const row = await Round.findOne({ where: { battle_id: battleId, round_number: number } });
    if (!row) return null;
    return new BattleRound({
        number, expectedUsers: state.readState(row.expected_users),
        actions: state.readState(row.actions), result: state.readState(row.result),
        resolvedAt: row.resolved_at
    });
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

        const monster = await state.loadMonster(monsterId);
        if (!monster) throw fault('NOT_FOUND', '몬스터를 찾을 수 없습니다.');

        monster.monsterId = monster.id;
        delete monster.id;
        res.json({ ok: true, data: monster });
    } catch (err) {
        next(err);
    }
});

// 게임 활동의 현재 전투
router.get('/active', async (req, res, next) => {
    try {
        const activityId = id(req.query.activityId, 'activityId');

        const data = await state.inOrder(async () => {
            const gameSession = await loadActivity(activityId, req.user.id);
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

        const data = await state.inOrder(async () => {
            const { gameSession, battle } = await loadBattle(battleId, req.user.id);
            const round = await loadRound(battleId, battle.roundNumber);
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
        const roundNumber = integer(req.body.roundNumber, 'roundNumber');
        const action = choice(req.body.action, actions, 'action');

        const data = await state.inOrder(async () => {
            const { gameSession, battle } = await loadBattle(battleId, req.user.id);
            const round = await loadRound(battleId, roundNumber);
            const turn = gameSession.submitAction(battle, round, req.user.id, action);
            if (turn.replay) return turn.replay;
            if (turn.duplicate) return actionView(gameSession, battle, round, turn);

            // 전원 제출 전에는 행동만 기록합니다.
            if (turn.outcome) {
                if (battle.status === 'LOST') await recordFinished(gameSession);
                await state.savePlayers(gameSession);
                await Battle.update({
                    monster_state: JSON.stringify(battle.monster),
                    player_state: JSON.stringify(battle.players),
                    status: battle.status, round_number: battle.roundNumber, ended_at: battle.endedAt
                }, { where: { id: battleId } });
                if (battle.status === 'ACTIVE') await state.createRound(battle);
                if (turn.reward) {
                    await Reward.create({
                        activity_id: gameSession.id, floor: gameSession.floor,
                        pick_count: turn.reward.pickCount,
                        options: JSON.stringify(turn.reward.options), selections: '{}'
                    });
                }
            }
            const result = actionView(gameSession, battle, round, turn);
            await Round.update({
                actions: JSON.stringify(round.actions),
                result: round.resolvedAt ? JSON.stringify(result) : null,
                resolved_at: round.resolvedAt
            }, { where: { battle_id: battleId, round_number: roundNumber } });
            await state.saveActivity(gameSession);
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

        const data = await state.inOrder(async () => {
            await loadBattle(battleId, req.user.id);
            const round = await loadRound(battleId, roundNumber);
            if (!round) throw fault('NOT_FOUND', '라운드를 찾을 수 없습니다.');
            if (!round.resolvedAt) throw fault('ROUND_PENDING', '라운드 처리 대기 중입니다.');

            return round.result;
        });

        res.json({ ok: true, data });
    } catch (err) {
        next(err);
    }
});
module.exports = router;
