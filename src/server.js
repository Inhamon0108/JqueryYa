const app = require('./app');
const { sequelize } = require('./models');
const initDatabase = require('./models/setup/init-db');
const migrateDatabase = require('./models/setup/migrate-db');
const seedDatabase = require('./models/setup/seed-db');
const { tokens } = require('./auth/tokens');
const { startCleanup } = require('./game/cleanup');

// 테스트용 app.js와 실제 서버 시작 코드를 분리합니다.
async function start() {
    tokens.key();

    // 첫 실행에 필요한 DB, 테이블과 초기 데이터를 서버 시작 전에 준비합니다.
    try {
        await sequelize.authenticate();
    } catch (err) {
        if (err.original?.code !== 'ER_BAD_DB_ERROR') throw err;
        await initDatabase();
    }
    await migrateDatabase();
    await seedDatabase();

    const server = app.listen(app.get('port'), process.env.AIAIA_BIND_HOST, () => {
        console.log(`AIAIA 대기 중 (포트 ${server.address().port})`);
    });
    const stop = startCleanup();
    server.once('close', stop);
    for (const signal of ['SIGINT', 'SIGTERM'])
        process.once(signal, () => {
            stop();
            server.close(() => sequelize.close());
        });
}
start().catch(async err => {
    console.error(
        err.name === 'IncompatibleSchema'
            ? err.message
            : err.name + ': 서버 설정이나 MySQL 연결을 확인하세요.'
    );
    process.exitCode = 1;
    await sequelize.close();
});
