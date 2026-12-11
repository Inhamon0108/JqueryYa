const { randomBytes, createHash } = require('node:crypto');
const jwt = require('jsonwebtoken');
const normalizeId = require('../utils/id');
const { accessSeconds } = require('./rules');
const issuer = 'aiaia-turn-rpg-kakao';

function key() {
    const secret = process.env.JWT_SECRET;
    if (!secret || Buffer.byteLength(secret) < 32)
        throw Error('JWT_SECRET requires at least 32 bytes');
    return secret;
}

// 서명 기술과 원문 토큰 생성은 이 어댑터가 맡습니다.
const tokens = Object.freeze({
    key,
    sign(userId, sessionId) {
        return jwt.sign({ sid: sessionId }, key(), {
            algorithm: 'HS256',
            issuer,
            subject: userId,
            expiresIn: accessSeconds
        });
    },
    verify(token) {
        const secret = key();

        try {
            const claims = jwt.verify(token, secret, {
                algorithms: ['HS256'],
                issuer,
                maxAge: accessSeconds
            });
            const id = normalizeId(claims.sub);
            const sessionId = normalizeId(claims.sid);
            return id && sessionId ? { id, sessionId } : null;
        } catch {
            return null;
        }
    },
    refresh: () => randomBytes(32).toString('hex'),
    digest: raw => createHash('sha256').update(raw).digest('hex')
});

module.exports = { tokens };
