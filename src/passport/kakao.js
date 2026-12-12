const { shortName } = require('../utils/validate');
const { Strategy } = require('passport-kakao');
const { User, Profile, Role, UserRole } = require('../models');
const inOrder = require('../game/order');
const normalizeId = require('../utils/id');

async function findUser(profile) {
    const kakaoId = normalizeId(profile.id);
    if (!kakaoId) throw Error('카카오 회원번호를 확인하세요.');
    let user = await User.findOne({ where: { kakao_id: kakaoId } });
    if (user && user.status !== 'ACTIVE') return false;
    const role = await Role.findOne({ where: { name: 'USER' } });
    if (!role) throw Error('기본 권한 시드 확인 필요');
    if (!user) user = await User.create({ kakao_id: kakaoId });
    const userId = user.id;
    // 첫 로그인 중 저장이 끊겼다면 다음 로그인에서 빠진 정보만 채웁니다.
    if (!await Profile.findByPk(userId)) {
        const nickname = shortName((profile.username || '').trim(), 40);
        await Profile.create({ user_id: userId, nickname: nickname || '모험가 ' + userId });
    }
    const membership = { user_id: userId, role_id: role.id };
    if (!await UserRole.findOne({ where: membership })) await UserRole.create(membership);
    return user;
}

const clientID = (process.env.KAKAO_REST_API_KEY || '').trim();
const kakao = clientID ? new Strategy({
    clientID,
    clientSecret: process.env.KAKAO_CLIENT_SECRET,
    callbackURL: process.env.KAKAO_REDIRECT_URI || '/api/auth/kakao/callback',
    state: true
}, async (accessToken, refreshToken, profile, done) => {
    try {
        const user = await inOrder(() => findUser(profile));
        done(null, user);
    } catch (err) {
        done(err);
    }
}) : null;

module.exports = { kakao, findUser };
