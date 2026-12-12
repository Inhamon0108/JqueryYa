const { database, connect, sequelize } = require('../database');

// DB를 생성하고 초기화 작업에서만 쓰는 연결을 닫습니다.
async function init() {
    const server = connect(null);
    try {
        if (!/^[A-Za-z0-9_]+$/.test(database)) throw Error('DB 이름을 확인하세요.');
        await server.query('CREATE DATABASE IF NOT EXISTS `' + database + '`');
    } finally {
        await server.close();
    }
}

if (require.main === module)
    init()
        .then(() => console.log('DB 준비 완료'))
        .catch(err => {
            console.error(err.name);
            process.exitCode = 1;
        })
        .finally(() => sequelize.close());

module.exports = init;
