const { database, connect } = require('./database');
const { sequelize, Role, Monster } = require('./index');
const { monsters } = require('../game/rules');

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

// step5처럼 기존 테이블을 유지하고 없는 테이블만 만듭니다.
async function migrate() {
    await sequelize.sync({ force: false });
}

// 기본 권한과 몬스터를 여러 번 실행해도 한 번씩만 추가합니다.
async function seed() {
    for (const name of ['USER', 'MODERATOR', 'ADMIN', 'SUPER_ADMIN'])
        if (!await Role.findOne({ where: { name } })) await Role.create({ name });

    for (const [id, name, max_hp, attack, defense, heal, counter_chance] of monsters)
        if (!await Monster.findOne({ where: { id } }))
            await Monster.create({ id, name, max_hp, attack, defense, heal, counter_chance });
}

module.exports = { init, migrate, seed };

if (require.main === module) {
    const task = process.argv[2];
    module.exports[task]()
        .then(() => console.log('DB 준비 완료'))
        .catch(err => {
            console.error(err.name);
            process.exitCode = 1;
        })
        .finally(() => sequelize.close());
}
