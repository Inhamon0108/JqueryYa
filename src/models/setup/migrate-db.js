const { sequelize, ...models } = require('..');
const mysqlTypes = { STRING: 'VARCHAR', INTEGER: 'INT', DATE: 'DATETIME' };

async function checkTables() {
    const query = sequelize.getQueryInterface();
    const existing = new Set(await query.showAllTables());

    for (const model of Object.values(models)) {
        if (!existing.has(model.tableName)) continue;
        const columns = await query.describeTable(model.tableName);
        const attrs = model.getAttributes();
        const missing = Object.keys(attrs).some(name => !Object.hasOwn(columns, name));
        const wrongType = Object.entries(attrs).some(([name, attr]) => {
            if (!columns[name]) return false;
            const expected = mysqlTypes[attr.type.key] || attr.type.key;
            const actual = columns[name].type.toUpperCase();
            return (
                !actual.startsWith(expected) ||
                (attr.type.options?.unsigned && !actual.includes('UNSIGNED'))
            );
        });
        const requiredExtra = Object.entries(columns).some(
            ([name, column]) =>
                !Object.hasOwn(attrs, name) &&
                !column.allowNull &&
                column.defaultValue == null &&
                !column.autoIncrement
        );

        if (missing || wrongType || requiredExtra) {
            const error = Error(
                `호환되지 않는 테이블 ${model.tableName} · 별도 빈 DB를 지정하세요.`
            );
            error.name = 'IncompatibleSchema';
            throw error;
        }
    }
}

// 기존 스키마를 검사한 뒤 빠진 테이블만 추가합니다.
async function migrate() {
    await checkTables();
    for (const model of Object.values(models)) await model.sync();
}

if (require.main === module)
    migrate()
        .then(() => console.log('테이블 마이그레이션 완료'))
        .catch(err => {
            console.error(err.name === 'IncompatibleSchema' ? err.message : err.name);
            process.exitCode = 1;
        })
        .finally(() => sequelize.close());

module.exports = migrate;
