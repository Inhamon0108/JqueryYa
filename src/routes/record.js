const { inOrder } = require('../game/state');
const express = require('express');
const { Record, RecordPlayer } = require('../models');
const { isLoggedIn } = require('./helpers');
const { id, page } = require('../validate');
const { fault } = require('../errors');

const router = express.Router();
router.use(isLoggedIn);

const rankingOrder = [
    ['cleared_floors', 'DESC'],
    ['played_at', 'ASC'],
    ['id', 'ASC']
];
const recentOrder = [
    ['played_at', 'DESC'],
    ['id', 'DESC']
];

async function participants(ids) {
    if (!ids.length) return {};

    const rows = await RecordPlayer.findAll({
        where: { record_id: ids },
        order: [['join_order', 'ASC']]
    });

    const grouped = {};
    for (const row of rows) {
        const key = String(row.record_id);
        if (!grouped[key]) grouped[key] = [];
        grouped[key].push({ userId: String(row.user_id), nickname: row.nickname_snapshot });
    }

    return grouped;
}

function summary(row, players) {
    return {
        recordId: String(row.id),
        participants: players,
        score: row.cleared_floors,
        reachedFloor: row.reached_floor,
        clearedFloors: row.cleared_floors,
        playedAt: row.played_at.toISOString(),
        endReason: row.end_reason
    };
}

// 전체 랭킹에서의 위치를 정한 다음 내 기록만 골라냅니다.
async function listRecords(paging, userId, ranking) {
    return inOrder(async () => {
        const { page: current, limit, offset } = paging;
        const options = { order: ranking ? rankingOrder : recentOrder };
        if (userId) {
            options.include = [{ model: RecordPlayer, attributes: [], where: { user_id: userId } }];
        }
        const ids = await Record.findAll({
            attributes: ['id'], include: options.include
        });
        options.limit = limit;
        options.offset = offset;
        const rows = await Record.findAll(options);
        const grouped = await participants(rows.map(row => row.id));
        const ranks = {};
        if (ranking && userId) {
            const all = await Record.findAll({ attributes: ['id'], order: rankingOrder });
            for (let i = 0; i < all.length; i++) ranks[all[i].id] = i + 1;
        }
        const items = [];
        for (const row of rows) {
            const item = summary(row, grouped[row.id] || []);
            if (ranking) item.rank = userId ? ranks[row.id] : offset + items.length + 1;
            items.push(item);
        }
        return { items, page: current, limit, total: ids.length };
    });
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

        const data = await inOrder(async () => {
            const row = await Record.findOne({ where: { id: recordId } });
            if (!row) throw fault('NOT_FOUND', '전투기록을 찾을 수 없습니다.');

            const grouped = await participants([recordId]);
            return summary(row, grouped[recordId] || []);
        });

        res.json({ ok: true, data });
    } catch (err) {
        next(err);
    }
});
module.exports = router;
