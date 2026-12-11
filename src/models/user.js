const Sequelize = require('sequelize');

// users 테이블의 컬럼과 인덱스를 정의합니다.
module.exports = class User extends Sequelize.Model {
    static init(sequelize) {
        return super.init(
            {
                id: { type: Sequelize.BIGINT.UNSIGNED, primaryKey: true, autoIncrement: true },
                kakao_id: { type: Sequelize.BIGINT.UNSIGNED, allowNull: false, unique: true },
                status: {
                    type: Sequelize.ENUM('ACTIVE', 'SUSPENDED'),
                    allowNull: false,
                    defaultValue: 'ACTIVE'
                }
            },
            {
                sequelize,
                modelName: 'User',
                tableName: 'users',
                timestamps: false,
                engine: 'InnoDB',
                charset: 'utf8mb4',
                collate: 'utf8mb4_unicode_ci',
                indexes: []
            }
        );
    }
};
