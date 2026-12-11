const { User, RefreshToken, RecordPlayer, ActivityPlayer } = require('../models');
const { tokens } = require('../auth/tokens');
const { createKakao, callbackPath } = require('../auth/kakao');
const browserSession = require('../auth/cookies');
const { fault } = require('../utils/fault');
const state = require('../game/state');
const { retentionMs } = require('../game/settings');
const { mapDatabaseError } = require('../utils/database-error');
const http = require('../utils/http');

const kakao = createKakao();
const browser = browserSession({ origin: kakao.origin, secure: kakao.secure, callbackPath });

// 쿠키 또는 Bearer 토큰을 검사하여 로그인 사용자를 req.user에 저장합니다.
async function isLoggedIn(req, res, next) {
    try {
        res.set('Cache-Control', 'no-store');

        const authorization = req.get('Authorization');
        const useCookie = authorization === undefined;
        const token = useCookie ? browser.access(req) : authorization.match(/^Bearer (\S+)$/i)?.[1];
        if (!token) throw fault('AUTH_REQUIRED', '유효한 인증이 필요합니다.');

        if (useCookie && !['GET', 'HEAD', 'OPTIONS'].includes(req.method))
            browser.verifyMutation(req);

        const user = tokens.verify(token);
        if (!user) throw fault('AUTH_REQUIRED', '유효한 인증이 필요합니다.');

        const [session, account] = await Promise.all([
            RefreshToken.findByPk(user.sessionId),
            User.findByPk(user.id)
        ]);
        if (
            !session ||
            String(session.user_id) !== user.id ||
            session.revoked_at ||
            session.expires_at.getTime() <= Date.now() ||
            account?.status !== 'ACTIVE'
        )
            throw fault('AUTH_REQUIRED', '유효한 인증이 필요합니다.');

        req.user = user;
        next();
    } catch (err) {
        next(err);
    }
}

// 활동 행을 잠근 후 참가 권한, 임시 데이터 보존 기간과 연결 상태를 검사합니다.
async function loadActivity(
    activityId,
    userId,
    transaction,
    { allowLobbySpectators = false } = {}
) {
    const gameSession = await state.lockSession(transaction, activityId);
    if (!gameSession) throw fault('NOT_FOUND', '활동을 찾을 수 없습니다.');

    const forbidden = () => fault('FORBIDDEN', '활동 참가자만 접근할 수 있습니다.');
    if (gameSession.purgedAt) {
        const member = await RecordPlayer.findOne({
            where: { record_id: gameSession.recordId, user_id: userId },
            transaction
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
                where: { activity_id: gameSession.id, user_id: userId },
                transaction
            }
        );

    return gameSession;
}

function errors(err, req, res, next) {
    return http.errors(mapDatabaseError(err), req, res, next);
}
module.exports = { isLoggedIn, loadActivity, errors, browser, kakao };
