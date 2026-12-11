const normalizeId = require('../utils/id');
const { fault } = require('../utils/fault');

const callbackPath = '/api/auth/kakao/callback';
const localAddresses = new Set(['127.0.0.1', 'localhost', '[::1]']);
const unavailable = () => fault('KAKAO_UNAVAILABLE', '카카오 로그인 요청을 완료할 수 없습니다.');

// 고정된 카카오 REST 주소로 요청하고 제공자 응답에서 서비스에 필요한 값만 사용합니다.
async function request(fetcher, url, options, parse = JSON.parse) {
    try {
        const response = await fetcher(url, {
            ...options,
            redirect: 'error',
            signal: AbortSignal.timeout(8000)
        });
        if (!response.ok) throw unavailable();

        return parse(await response.text());
    } catch {
        throw unavailable();
    }
}

function redirectAddress(value) {
    const url = new URL(value);

    if (
        url.pathname !== callbackPath ||
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        (url.protocol !== 'https:' &&
            !(url.protocol === 'http:' && localAddresses.has(url.hostname)))
    ) {
        throw Error('KAKAO_REDIRECT_URI의 주소 또는 경로가 올바르지 않습니다.');
    }
    return url;
}

function readProfile(body) {
    // 회원번호는 Long이므로 JSON에 담긴 숫자의 원문을 보존합니다.
    const value = JSON.parse(body, (key, item, context) => {
        if (key !== 'id' || typeof item !== 'number') return item;

        return context?.source ?? (Number.isSafeInteger(item) ? String(item) : null);
    });
    const kakaoId = normalizeId(value?.id);
    if (!kakaoId) throw unavailable();

    const name = value.kakao_account?.profile?.nickname;
    const nickname = typeof name === 'string' ? [...name.trim()].slice(0, 40).join('') : '';
    return { kakaoId, nickname };
}

function createKakao({
    restKey = process.env.KAKAO_REST_API_KEY,
    clientSecret = process.env.KAKAO_CLIENT_SECRET,
    redirectUri = process.env.KAKAO_REDIRECT_URI ||
        'http://127.0.0.1:' + (process.env.PORT || 3200) + callbackPath,
    fetcher = globalThis.fetch
} = {}) {
    const redirect = redirectAddress(redirectUri);

    const credentials = () => {
        if (!restKey?.trim()) throw fault('KAKAO_CONFIG', '카카오 로그인 서버 설정을 확인하세요.');

        return { client_id: restKey.trim(), redirect_uri: redirect.href };
    };

    function authorize(state) {
        const url = new URL('https://kauth.kakao.com/oauth/authorize');
        url.search = new URLSearchParams({
            ...credentials(),
            response_type: 'code',
            state
        });
        return url.href;
    }

    async function profile(code) {
        const params = new URLSearchParams({
            ...credentials(),
            grant_type: 'authorization_code',
            code
        });
        if (clientSecret?.trim()) params.set('client_secret', clientSecret.trim());

        const token = await request(fetcher, 'https://kauth.kakao.com/oauth/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' },
            body: params
        });
        if (typeof token?.access_token !== 'string' || !token.access_token) throw unavailable();

        const url = new URL('https://kapi.kakao.com/v2/user/me');
        url.searchParams.set('property_keys', JSON.stringify(['kakao_account.profile']));
        return request(
            fetcher,
            url.href,
            {
                headers: { Authorization: 'Bearer ' + token.access_token }
            },
            readProfile
        );
    }

    return {
        authorize,
        profile,
        origin: redirect.origin,
        host: redirect.host,
        secure: redirect.protocol === 'https:'
    };
}

module.exports = { createKakao, callbackPath };
