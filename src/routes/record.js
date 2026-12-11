const express = require('express');
const { Op, Transaction } = require('sequelize');
const { sequelize, Record, RecordPlayer } = require('../models');
const { isLoggedIn } = require('./helpers');
const { id, page } = require('../utils/validate');
const { fault } = require('../utils/fault');

const router = express.Router();
router.use(isLoggedIn);

const rankingOrder = [
    ['score_units', 'DESC'],
    ['played_at', 'ASC'],
    ['id', 'ASC']
];
const recentOrder = [
    ['played_at', 'DESC'],
    ['id', 'DESC']
];

async function participants(ids, transaction) {
    if (!ids.length) return new Map();

    const rows = await RecordPlayer.findAll({
        where: { record_id: ids },
        order: [['join_order', 'ASC']],
        transaction
    });

    const grouped = new Map();
    for (const row of rows) {
        const key = String(row.record_id);
        if (!grouped.has(key)) grouped.set(key, []);
        grouped.get(key).push({ userId: String(row.user_id), nickname: row.nickname_snapshot });
    }

    return grouped;
}

function summary(row, players) {
    return {
        recordId: String(row.id),
        participants: players,
        score: Number(row.score_units) / 4,
        reachedFloor: row.reached_floor,
        clearedFloors: row.cleared_floors,
        playedAt: row.played_at.toISOString(),
        endReason: row.end_reason
    };
}

// 내 랭킹도 전체 순위를 먼저 계산한 뒤 사용자의 기록만 표시합니다.
async function rank(row, transaction) {
    const preceding = rankingOrder.map(([column, direction], index) => ({
        ...Object.fromEntries(
            rankingOrder.slice(0, index).map(([before]) => [before, row[before]])
        ),
        [column]: { [direction === 'DESC' ? Op.gt : Op.lt]: row[column] }
    }));

    return 1 + (await Record.count({ where: { [Op.or]: preceding }, transaction }));
}

// 목록, 건수와 순위는 같은 DB 스냅샷에서 조회합니다.
async function listRecords(paging, userId, ranking) {
    return sequelize.transaction(
        { isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ },
        async transaction => {
            const { page: current, limit, offset } = paging;
            const include = userId
                ? [{ association: 'players', attributes: [], where: { user_id: userId } }]
                : [];

            const { count, rows } = await Record.findAndCountAll({
                include,
                distinct: true,
                limit,
                offset,
                order: ranking ? rankingOrder : recentOrder,
                transaction
            });
            const grouped = await participants(
                rows.map(row => row.id),
                transaction
            );

            const items = [];
            for (const row of rows) {
                const item = summary(row, grouped.get(String(row.id)) || []);
                if (ranking)
                    item.rank = userId ? await rank(row, transaction) : offset + items.length + 1;
                items.push(item);
            }

            return { items, page: current, limit, total: count };
        }
    );
}

// 전체 전적
router.get('/', async (req, res, next) => {
    try {
        res.json({ ok: true, data: await listRecords(page(req.query), undefined, false) });
    } catch (err) {
        next(err);
    }
});

// 내 전적
router.get('/me', async (req, res, next) => {
    try {
        res.json({ ok: true, data: await listRecords(page(req.query), req.user.id, false) });
    } catch (err) {
        next(err);
    }
});

// 특정 회원 전적
router.get('/users/:userId', async (req, res, next) => {
    try {
        res.json({
            ok: true,
            data: await listRecords(page(req.query), id(req.params.userId, 'userId'), false)
        });
    } catch (err) {
        next(err);
    }
});

// 전체 랭킹
router.get('/rankings', async (req, res, next) => {
    try {
        res.json({ ok: true, data: await listRecords(page(req.query), undefined, true) });
    } catch (err) {
        next(err);
    }
});

// 전체 순위가 포함된 내 랭킹
router.get('/rankings/me', async (req, res, next) => {
    try {
        res.json({ ok: true, data: await listRecords(page(req.query), req.user.id, true) });
    } catch (err) {
        next(err);
    }
});

// 전적 상세는 고정 경로보다 뒤에 등록합니다.
router.get('/:recordId', async (req, res, next) => {
    try {
        const recordId = id(req.params.recordId, 'recordId');

        const data = await sequelize.transaction(async transaction => {
            const row = await Record.findByPk(recordId, { transaction });
            if (!row) throw fault('NOT_FOUND', '전투기록을 찾을 수 없습니다.');

            const grouped = await participants([recordId], transaction);
            return summary(row, grouped.get(recordId) || []);
        });

        res.json({ ok: true, data });
    } catch (err) {
        next(err);
    }
});
module.exports = router;
