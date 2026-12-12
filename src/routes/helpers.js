const { RecordPlayer, ActivityPlayer } = require('../models');
const { fault } = require('../utils/fault');
const state = require('../game/state');
const { retentionMs } = require('../game/settings');
const { mapDatabaseError } = require('../utils/database-error');
const http = require('../utils/http');

function isLoggedIn(req, res, next) {
    res.set('Cache-Control', 'no-store');
    if (!req.isAuthenticated()) return next(fault('AUTH_REQUIRED', '로그인이 필요합니다.'));
    if (req.method === 'POST' && req.get('X-AIAIA-Request') !== '1')
        return next(fault('FORBIDDEN', '게임 화면에서 다시 요청하세요.'));
    next();
}

async function loadActivity(
    activityId,
    userId,
    { allowLobbySpectators = false } = {}
) {
    const gameSession = await state.loadSession(activityId);
    if (!gameSession) throw fault('NOT_FOUND', '활동을 찾을 수 없습니다.');

    const forbidden = () => fault('FORBIDDEN', '활동 참가자만 접근할 수 있습니다.');
    if (gameSession.purgedAt) {
        const member = await RecordPlayer.findOne({
            where: { record_id: gameSession.recordId, user_id: userId }
        });
        if (!member) throw forbidden();
        throw fault('DATA_EXPIRED', '임시 진행 데이터 보존 기간이 지났습니다.');
    }

    const member = gameSession.member(userId);
    if (!member && !(allowLobbySpectators && gameSession.status === 'WAITING')) throw forbidden();
    if (gameSession.endedAt && gameSession.endedAt.getTime() <= Date.now() - retentionMs)
        throw fault('DATA_EXPIRED', '임시 진행 데이터 보존 기간이 지났습니다.');

    if (member && gameSession.status !== 'FINISHED')
        await ActivityPlayer.update(
            { last_seen_at: new Date() },
            {
                where: { activity_id: gameSession.id, user_id: userId }
            }
        );

    return gameSession;
}

function errors(err, req, res, next) {
    return http.errors(mapDatabaseError(err), req, res, next);
}
module.exports = { isLoggedIn, loadActivity, errors };
