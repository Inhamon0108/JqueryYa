const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { Op } = require('sequelize');
const {
    sequelize,
    User,
    Profile,
    Role,
    UserRole,
    RefreshToken,
    ActiveMembership
} = require('../models');
const { isLoggedIn, loadActivity, kakao, browser } = require('./helpers');
const { tokens } = require('../auth/tokens');
const { refreshMs } = require('../auth/rules');
const { fault } = require('../utils/fault');
const { leaveActivity } = require('../game/finish');

const router = express.Router();
router.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    next();
});
const limited = rateLimit({
    windowMs: 15 * 60000,
    limit: 100,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res, next) => next(fault('RATE_LIMITED', '요청이 너무 많습니다.'))
});

async function issueTokens(userId, transaction) {
    const refreshToken = tokens.refresh();
    const session = await RefreshToken.create(
        {
            user_id: userId,
            token_hash: tokens.digest(refreshToken),
            expires_at: new Date(Date.now() + refreshMs)
        },
        { transaction }
    );

    return { accessToken: tokens.sign(String(userId), String(session.id)), refreshToken };
}

async function lockRefresh(raw, transaction) {
    if (typeof raw !== 'string' || !/^[0-9a-f]{64}$/.test(raw))
        throw fault('INVALID_REFRESH_TOKEN', '유효한 갱신 토큰이 필요합니다.');

    const session = await RefreshToken.findOne({
        where: {
            token_hash: tokens.digest(raw),
            revoked_at: null,
            expires_at: { [Op.gt]: new Date() }
        },
        transaction,
        lock: transaction.LOCK.UPDATE
    });
    if (!session) throw fault('INVALID_REFRESH_TOKEN', '유효한 갱신 토큰이 필요합니다.');
    return session;
}

// 카카오 REST 인가 페이지로 이동합니다. 기존 state 쿠키 검증을 유지합니다.
router.get('/kakao', limited, (req, res, next) => {
    try {
        if (req.get('Host')?.toLowerCase() !== kakao.host.toLowerCase())
            return res.redirect(302, kakao.origin + '/api/auth/kakao');

        res.redirect(302, kakao.authorize(browser.begin(res)));
    } catch (err) {
        next(err);
    }
});

// 카카오 인가 코드로 프로필을 조회하고 게임 계정과 인증 세션을 생성합니다.
router.get('/kakao/callback', limited, async (req, res, next) => {
    try {
        browser.consume(req, res);

        if (req.query.error)
            return res.redirect(
                303,
                '/?login=' + (req.query.error === 'access_denied' ? 'cancelled' : 'failed')
            );

        const code = req.query.code;
        if (typeof code !== 'string' || !code || code.length > 2048)
            throw fault('KAKAO_STATE', '카카오 인가 코드를 확인할 수 없습니다.');

        const profile = await kakao.profile(code);

        const issued = await sequelize.transaction(async transaction => {
            const [user, created] = await User.findOrCreate({
                where: { kakao_id: profile.kakaoId },
                transaction
            });

            if (created) {
                const role = await Role.findOne({ where: { name: 'USER' }, transaction });
                if (!role) throw Error('기본 권한 시드 확인 필요');
                await Profile.create(
                    { user_id: user.id, nickname: profile.nickname || '모험가 ' + user.id },
                    { transaction }
                );
                await UserRole.create({ user_id: user.id, role_id: role.id }, { transaction });
            }

            if (user.status !== 'ACTIVE') throw fault('FORBIDDEN', '사용할 수 없는 게임 계정입니다.');

            return issueTokens(String(user.id), transaction);
        });

        browser.save(res, issued);
        res.redirect(303, '/');
    } catch (err) {
        next(err);
    }
});

// 내 계정과 대기 또는 진행 중인 활동 조회
router.get('/me', isLoggedIn, async (req, res, next) => {
    try {
        const [profile, membership] = await Promise.all([
            Profile.findByPk(req.user.id),
            ActiveMembership.findByPk(req.user.id)
        ]);

        res.json({
            ok: true,
            data: {
                userId: req.user.id,
                nickname: profile?.nickname ?? null,
                activeActivityId: membership ? String(membership.activity_id) : null
            }
        });
    } catch (err) {
        next(err);
    }
});

// 인증 세션 잠금, 게임 이탈과 인증 폐기를 같은 트랜잭션에서 처리합니다.
router.post('/logout', isLoggedIn, async (req, res, next) => {
    try {
        const raw =
            req.get('Authorization') === undefined ? browser.refresh(req) : req.body?.refreshToken;

        await sequelize.transaction(async transaction => {
            const session = await lockRefresh(raw, transaction);
            if (
                String(session.id) !== req.user.sessionId ||
                String(session.user_id) !== req.user.id
            )
                throw fault('INVALID_REFRESH_TOKEN', '유효한 갱신 토큰이 필요합니다.');

            const membership = await ActiveMembership.findByPk(req.user.id, { transaction });
            if (membership) {
                const gameSession = await loadActivity(
                    String(membership.activity_id),
                    req.user.id,
                    transaction
                );
                if (gameSession.status !== 'FINISHED')
                    await leaveActivity(gameSession, req.user.id, transaction);
            }

            await RefreshToken.update(
                { revoked_at: new Date() },
                { where: { id: session.id }, transaction }
            );
        });

        browser.clear(res);
        res.json({ ok: true, data: { loggedOut: true } });
    } catch (err) {
        next(err);
    }
});

// 브라우저 갱신 토큰을 회전하고 기존 인증 세션을 폐기합니다.
router.post('/refresh', limited, async (req, res, next) => {
    try {
        const raw = browser.refresh(req);
        if (!raw) throw fault('INVALID_REFRESH_TOKEN', '유효한 갱신 토큰이 필요합니다.');
        browser.verifyMutation(req);

        const issued = await sequelize.transaction(async transaction => {
            const session = await lockRefresh(raw, transaction);

            const user = await User.findByPk(session.user_id, { transaction });
            if (user?.status !== 'ACTIVE') throw fault('INVALID_REFRESH_TOKEN', '유효한 갱신 토큰이 필요합니다.');

            await RefreshToken.update(
                { revoked_at: new Date() },
                { where: { id: session.id }, transaction }
            );
            return issueTokens(String(user.id), transaction);
        });

        browser.save(res, issued);
        res.json({ ok: true, data: { refreshed: true } });
    } catch (err) {
        next(err);
    }
});

// 알려진 로그인 오류만 화면에 표시하고 다른 오류는 공통 처리기에 전달합니다.
router.use((err, req, res, next) => {
    const loginErrors = {
        KAKAO_CONFIG: 'config',
        KAKAO_STATE: 'state',
        KAKAO_UNAVAILABLE: 'failed',
        FORBIDDEN: 'blocked'
    };

    if (
        (req.path === '/kakao' || req.path === '/kakao/callback') &&
        Object.hasOwn(loginErrors, err.code)
    )
        return res.redirect(303, '/?login=' + loginErrors[err.code]);

    next(err);
});
module.exports = router;
