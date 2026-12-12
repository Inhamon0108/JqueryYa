const { sequelize } = require('..');

// step5처럼 기존 테이블을 유지하고 없는 테이블만 만듭니다.
async function migrate() {
    await sequelize.sync({ force: false });
}

if (require.main === module)
    migrate()
        .then(() => console.log('테이블 마이그레이션 완료'))
        .catch(err => {
            console.error(err.name);
            process.exitCode = 1;
        })
        .finally(() => sequelize.close());

module.exports = migrate;
