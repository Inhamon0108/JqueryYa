const { randomBytes, timingSafeEqual } = require('node:crypto');
const { fault } = require('../utils/fault');
const { accessSeconds, refreshMs } = require('./rules');

const names = {
    state: 'aiaia_kakao_state',
    access: 'aiaia_kakao_access',
    refresh: 'aiaia_kakao_refresh'
};
const validState = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

function readCookie(req, name) {
    const cookies = req.get('Cookie')?.split(';') ?? [];
    const value = cookies.map(part => part.trim()).find(part => part.startsWith(name + '='));
    return value?.slice(name.length + 1);
}

// OAuth 상태와 게임 인증 쿠키는 브라우저 코드에서 읽을 수 없게 설정합니다.
function browserSession({ origin, secure, callbackPath }) {
    const flags = { httpOnly: true, sameSite: 'lax', secure };
    const stateCookie = { ...flags, path: callbackPath };
    const accessCookie = { ...flags, path: '/api' };
    const refreshCookie = { ...flags, path: '/api/auth' };

    return {
        begin(res) {
            const state = randomBytes(32).toString('hex');
            res.cookie(names.state, state, { ...stateCookie, maxAge: 10 * 60_000 });
            return state;
        },
        consume(req, res) {
            const saved = readCookie(req, names.state);
            const state = req.query.state;
            if (
                !validState(saved) ||
                !validState(state) ||
                !timingSafeEqual(Buffer.from(saved), Buffer.from(state))
            ) {
                throw fault('KAKAO_STATE', '로그인 상태를 확인할 수 없습니다.');
            }

            res.clearCookie(names.state, stateCookie);
        },
        access: req => readCookie(req, names.access),
        refresh: req => readCookie(req, names.refresh),
        save(res, tokens) {
            res.cookie(names.access, tokens.accessToken, {
                ...accessCookie,
                maxAge: accessSeconds * 1000
            });
            res.cookie(names.refresh, tokens.refreshToken, { ...refreshCookie, maxAge: refreshMs });
        },
        clear(res) {
            res.clearCookie(names.access, accessCookie);
            res.clearCookie(names.refresh, refreshCookie);
        },
        verifyMutation(req) {
            if (req.get('Origin') !== origin || req.get('X-AIAIA-Request') !== '1')
                throw fault('FORBIDDEN', '게임 화면에서 다시 요청하세요.');
        }
    };
}

module.exports = browserSession;
