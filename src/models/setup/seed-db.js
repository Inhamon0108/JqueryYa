const { sequelize, Role, Monster } = require('..');
const { monsters } = require('../../game/rules');

// 기본 권한과 몬스터를 여러 번 실행해도 한 번씩만 추가합니다.
async function seed() {
    for (const name of ['USER', 'MODERATOR', 'ADMIN', 'SUPER_ADMIN'])
        if (!await Role.findOne({ where: { name } })) await Role.create({ name });

    for (const [id, name, max_hp, attack, defense, heal, counter_chance] of monsters)
        if (!await Monster.findByPk(id))
            await Monster.create({ id, name, max_hp, attack, defense, heal, counter_chance });
}

if (require.main === module)
    seed()
        .then(() => console.log('몬스터 및 기본 권한 시드 완료'))
        .catch(err => {
            console.error(err.name);
            process.exitCode = 1;
        })
        .finally(() => sequelize.close());

module.exports = seed;
