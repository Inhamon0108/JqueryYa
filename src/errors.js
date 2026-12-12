const { UniqueConstraintError } = require('sequelize');

// 도메인은 오류 의미만 결정하고 HTTP 계층이 상태 코드로 변환합니다.
class Fault extends Error {
    constructor(code, message) {
        super(message);
        this.name = 'Fault';
        this.code = code;
    }
}

const fault = (code, message) => new Fault(code, message);

// 드라이버의 오류는 공개 오류 의미로 변환합니다.
function mapDatabaseError(err) {
    const code = err.original && err.original.code;
    if (code === 'ER_LOCK_DEADLOCK' || code === 'ER_LOCK_WAIT_TIMEOUT')
        return fault('DB_CONFLICT', '다른 요청이 처리 중입니다. 다시 시도하세요.');
    if (err instanceof UniqueConstraintError) return fault('DUPLICATE', '이미 등록된 정보입니다.');
    return err;
}

let requestNumber = 0;

// 업무 오류에서 나오는 기존 HTTP 상태와 응답 구조를 이곳에서만 결정합니다.
const statuses = {
    INVALID_INPUT: 400,
    INVALID_JSON: 400,
    AUTH_REQUIRED: 401,
    FORBIDDEN: 403,
    HOST_ONLY: 403,
    NOT_FOUND: 404,
    DUPLICATE: 409,
    DB_CONFLICT: 409,
    INVALID_STATE: 409,
    ALREADY_IN_ACTIVITY: 409,
    ACTIVITY_FULL: 409,
    STALE_ROOM: 409,
    ROUND_PENDING: 409,
    STALE_ROUND: 409,
    ACTION_ALREADY_SUBMITTED: 409,
    PLAYER_DEAD: 409,
    REWARD_ALREADY_SELECTED: 409,
    DATA_EXPIRED: 410,
    PAYLOAD_TOO_LARGE: 413,
    INVALID_REWARD: 422,
    RATE_LIMITED: 429
};

function requestId(req, res, next) {
    req.id = Date.now() + '-' + (++requestNumber);
    res.set('X-Request-Id', req.id);
    next();
}

function errors(err, req, res, next) {
    err = mapDatabaseError(err);
    if (res.headersSent) return next(err);
    if (err.type === 'entity.parse.failed') err = fault('INVALID_JSON', '잘못된 JSON입니다.');
    if (err.type === 'entity.too.large')
        err = fault('PAYLOAD_TOO_LARGE', '요청 본문이 너무 큽니다.');

    const status = err instanceof Fault ? statuses[err.code] : err.status;
    if (status >= 400 && status < 500)
        return res.status(status).json({
            ok: false,
            error: { code: err.code || 'REQUEST_ERROR', message: err.message }
        });

    // 요청 본문, 토큰, 드라이버의 SQL 문자열은 기록하지 않습니다.
    console.error(JSON.stringify({ requestId: req.id, name: err.name, code: err.code }));
    return res
        .status(500)
        .json({ ok: false, error: { code: 'INTERNAL_ERROR', message: '서버 내부 오류입니다.' } });
}

module.exports = { requestId, errors, fault };
