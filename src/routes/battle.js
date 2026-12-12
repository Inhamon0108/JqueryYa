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
    const savedBattle = await Battle.findOne({ where: { id: battleId } });
    if (!savedBattle) throw fault('NOT_FOUND', '전투를 찾을 수 없습니다.');

    const gameSession = await loadActivity(String(savedBattle.activity_id), userId);
    const battle = {
        id: battleId, activityId: gameSession.id, floor: savedBattle.floor,
        multiplierUnits: savedBattle.multiplier_units, status: savedBattle.status, roundNumber: savedBattle.round_number,
        monster: state.readState(savedBattle.monster_state), players: state.readState(savedBattle.player_state),
        endedAt: savedBattle.ended_at
    };
    return { gameSession, battle };
}

async function loadRound(battleId, number) {
    const savedRound = await Round.findOne({ where: { battle_id: battleId, round_number: number } });
    if (!savedRound) return null;
    return new BattleRound({
        number, expectedUsers: state.readState(savedRound.expected_users),
        actions: state.readState(savedRound.actions), result: state.readState(savedRound.result),
        resolvedAt: savedRound.resolved_at
    });
}

// 몬스터 도감 목록
router.get('/monsters', async (req, res, next) => {
    try {
        const monsters = await Monster.findAll({ order: [['id', 'ASC']], attributes: ['id', 'name'] });

        res.json({
            ok: true,
            data: { items: monsters.map(monster => ({ monsterId: monster.id, name: monster.name })) }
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

        const activeBattle = await state.inOrder(async () => {
            const gameSession = await loadActivity(activityId, req.user.id);
            return gameSession.status === 'IN_BATTLE'
                ? { battleId: gameSession.currentBattleId, activityId }
                : { battleId: null };
        });

        res.json({ ok: true, data: activeBattle });
    } catch (err) {
        next(err);
    }
});

// 전투 상태 조회
router.get('/:battleId', async (req, res, next) => {
    try {
        const battleId = id(req.params.battleId, 'battleId');

        const battleDetails = await state.inOrder(async () => {
            const { gameSession, battle } = await loadBattle(battleId, req.user.id);
            const round = await loadRound(battleId, battle.roundNumber);
            return battleView(gameSession, battle, round, req.user.id);
        });

        res.json({ ok: true, data: battleDetails });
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

        const actionResult = await state.inOrder(async () => {
            const { gameSession, battle } = await loadBattle(battleId, req.user.id);
            const round = await loadRound(battleId, roundNumber);
            const submission = gameSession.submitAction(battle, round, req.user.id, action);
            if (submission.replay) return submission.replay;
            if (submission.duplicate) return actionView(gameSession, battle, round, submission);

            // 모든 참가자가 같은 체력 기준으로 행동하도록 전원 제출 후에만 판정을 저장합니다.
            if (submission.outcome) {
                if (battle.status === 'LOST') await recordFinished(gameSession);
                await state.savePlayers(gameSession);
                await Battle.update({
                    monster_state: JSON.stringify(battle.monster),
                    player_state: JSON.stringify(battle.players),
                    status: battle.status, round_number: battle.roundNumber, ended_at: battle.endedAt
                }, { where: { id: battleId } });
                if (battle.status === 'ACTIVE') await state.createRound(battle);
                if (submission.reward) {
                    await Reward.create({
                        activity_id: gameSession.id, floor: gameSession.floor,
                        pick_count: submission.reward.pickCount,
                        options: JSON.stringify(submission.reward.options), selections: '{}'
                    });
                }
            }
            const response = actionView(gameSession, battle, round, submission);
            await Round.update({
                actions: JSON.stringify(round.actions),
                result: round.resolvedAt ? JSON.stringify(response) : null,
                resolved_at: round.resolvedAt
            }, { where: { battle_id: battleId, round_number: roundNumber } });
            await state.saveActivity(gameSession);
            return response;
        });

        res.json({ ok: true, data: actionResult });
    } catch (err) {
        next(err);
    }
});

// 처리된 라운드 결과 조회
router.get('/:battleId/rounds/:roundNumber', async (req, res, next) => {
    try {
        const battleId = id(req.params.battleId, 'battleId');
        const roundNumber = integer(req.params.roundNumber, 'roundNumber');

        const roundResult = await state.inOrder(async () => {
            await loadBattle(battleId, req.user.id);
            const round = await loadRound(battleId, roundNumber);
            if (!round) throw fault('NOT_FOUND', '라운드를 찾을 수 없습니다.');
            if (!round.resolvedAt) throw fault('ROUND_PENDING', '라운드 처리 대기 중입니다.');

            return round.result;
        });

        res.json({ ok: true, data: roundResult });
    } catch (err) {
        next(err);
    }
});
module.exports = router;
