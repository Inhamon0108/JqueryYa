const { UniqueConstraintError } = require('sequelize');
const { fault } = require('./fault');

// 드라이버의 오류는 공개 오류 의미로 변환합니다.
function mapDatabaseError(err) {
    const code = err.original && err.original.code;
    if (code === 'ER_LOCK_DEADLOCK' || code === 'ER_LOCK_WAIT_TIMEOUT')
        return fault('DB_CONFLICT', '다른 요청이 처리 중입니다. 다시 시도하세요.');
    if (err instanceof UniqueConstraintError) return fault('DUPLICATE', '이미 등록된 정보입니다.');
    return err;
}

module.exports = { mapDatabaseError };
