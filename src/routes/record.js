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

async function loadParticipants(recordIds) {
    if (!recordIds.length) return {};

    const participants = await RecordPlayer.findAll({
        where: { record_id: recordIds },
        order: [['join_order', 'ASC']]
    });

    const playersByRecord = {};
    for (const participant of participants) {
        const recordId = String(participant.record_id);
        if (!playersByRecord[recordId]) playersByRecord[recordId] = [];
        playersByRecord[recordId].push({ userId: String(participant.user_id), nickname: participant.nickname_snapshot });
    }

    return playersByRecord;
}

function recordSummary(record, players) {
    return {
        recordId: String(record.id),
        participants: players,
        score: record.cleared_floors,
        reachedFloor: record.reached_floor,
        clearedFloors: record.cleared_floors,
        playedAt: record.played_at.toISOString(),
        endReason: record.end_reason
    };
}

async function listRecords(paging, userId, ranking) {
    return inOrder(async () => {
        const { page: current, limit, offset } = paging;
        const recordQuery = { order: ranking ? rankingOrder : recentOrder };
        if (userId) {
            recordQuery.include = [{ model: RecordPlayer, attributes: [], where: { user_id: userId } }];
        }
        const matchingRecords = await Record.findAll({
            attributes: ['id'], include: recordQuery.include
        });
        recordQuery.limit = limit;
        recordQuery.offset = offset;
        const records = await Record.findAll(recordQuery);
        const playersByRecord = await loadParticipants(records.map(record => record.id));
        const rankByRecord = {};
        // 내 기록만 조회해도 순위는 전체 참가 기록을 기준으로 표시합니다.
        if (ranking && userId) {
            const rankedRecords = await Record.findAll({ attributes: ['id'], order: rankingOrder });
            for (let i = 0; i < rankedRecords.length; i++) rankByRecord[rankedRecords[i].id] = i + 1;
        }
        const items = [];
        for (const record of records) {
            const entry = recordSummary(record, playersByRecord[record.id] || []);
            if (ranking) entry.rank = userId ? rankByRecord[record.id] : offset + items.length + 1;
            items.push(entry);
        }
        return { items, page: current, limit, total: matchingRecords.length };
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

        const recordDetails = await inOrder(async () => {
            const record = await Record.findOne({ where: { id: recordId } });
            if (!record) throw fault('NOT_FOUND', '전투기록을 찾을 수 없습니다.');

            const playersByRecord = await loadParticipants([recordId]);
            return recordSummary(record, playersByRecord[recordId] || []);
        });

        res.json({ ok: true, data: recordDetails });
    } catch (err) {
        next(err);
    }
});
module.exports = router;
