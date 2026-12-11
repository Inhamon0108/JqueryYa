// 게임 세션의 접근 토큰과 갱신 토큰 수명입니다.
module.exports = Object.freeze({
    accessSeconds: 900,
    refreshMs: 7 * 24 * 60 * 60_000
});
