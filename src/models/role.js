const Sequelize = require('sequelize');

// roles 테이블의 컬럼과 인덱스를 정의합니다.
module.exports = class Role extends Sequelize.Model {
    static init(sequelize) {
        return super.init(
            {
                id: { type: Sequelize.BIGINT.UNSIGNED, primaryKey: true, autoIncrement: true },
                name: { type: Sequelize.STRING(32), allowNull: false, unique: true }
            },
            {
                sequelize,
                modelName: 'Role',
                tableName: 'roles',
                timestamps: false,
                engine: 'InnoDB',
                charset: 'utf8mb4',
                collate: 'utf8mb4_unicode_ci',
                indexes: []
            }
        );
    }
};
