const express = require('express');
const passport = require('passport');
const { rateLimit } = require('express-rate-limit');
const { Profile, ActiveMembership } = require('../models');
const { isLoggedIn, loadActivity } = require('./helpers');
const { string } = require('../validate');
const { fault } = require('../errors');
const { leaveActivity } = require('../game/finish');
const { inOrder } = require('../game/state');
const router = express.Router();
const limited = rateLimit({
    windowMs: 15 * 60000,
    limit: 100,
    handler: (req, res, next) => next(fault('RATE_LIMITED', '요청이 너무 많습니다.'))
});

router.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    next();
});

function configured(req, res, next) {
    if (!(process.env.KAKAO_REST_API_KEY || '').trim()) return res.redirect('/?login=config');
    next();
}

router.get('/kakao', limited, configured, (req, res, next) => {
    // 로그인 시작과 콜백에서 같은 호스트의 세션 쿠키를 사용합니다.
    if (process.env.KAKAO_REDIRECT_URI) {
        const url = new URL(process.env.KAKAO_REDIRECT_URI);
        if (req.get('Host') !== url.host) return res.redirect(url.origin + '/api/auth/kakao');
    }
    next();
}, passport.authenticate('kakao'));

router.get('/kakao/callback', limited, configured, (req, res, next) => {
    if (req.query.error)
        return res.redirect(req.query.error === 'access_denied' ? '/?login=cancelled' : '/?login=failed');
    if (!req.query.code || !req.query.state) return res.redirect('/?login=state');
    next();
}, passport.authenticate('kakao', { failureRedirect: '/?login=state' }),
    (req, res) => res.redirect('/'));

router.get('/me', isLoggedIn, async (req, res, next) => {
    try {
        const profile = await Profile.findOne({ where: { user_id: req.user.id } });
        const membership = await ActiveMembership.findOne({ where: { user_id: req.user.id } });
        res.json({ ok: true, data: {
            userId: req.user.id,
            nickname: profile.nickname,
            activeActivityId: membership ? String(membership.activity_id) : null
        } });
    } catch (err) {
        next(err);
    }
});

// step5의 사용자 정보 수정처럼 로그인한 본인의 정보만 변경합니다.
router.post('/update', isLoggedIn, async (req, res, next) => {
    try {
        const nickname = string(req.body.nickname, { key: 'nickname', min: 1, max: 40 });
        await Profile.update({ nickname }, { where: { user_id: req.user.id } });
        res.json({ ok: true, data: { nickname } });
    } catch (err) {
        next(err);
    }
});

router.post('/logout', isLoggedIn, async (req, res, next) => {
    try {
        await inOrder(async () => {
            const membership = await ActiveMembership.findOne({ where: { user_id: req.user.id } });
            if (membership) {
                const game = await loadActivity(String(membership.activity_id), req.user.id);
                if (game.status !== 'FINISHED') await leaveActivity(game, req.user.id);
            }
        });
        req.logout(err => {
            if (err) return next(err);
            req.session.destroy(error => {
                if (error) return next(error);
                res.clearCookie('session-cookie');
                res.json({ ok: true, data: { loggedOut: true } });
            });
        });
    } catch (err) {
        next(err);
    }
});

router.use((err, req, res, next) => {
    if (req.path === '/kakao/callback' && err.code !== 'RATE_LIMITED')
        return res.redirect('/?login=failed');
    next(err);
});

module.exports = router;
