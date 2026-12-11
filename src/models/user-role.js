const Sequelize = require('sequelize');

// user_roles 테이블의 컬럼과 인덱스를 정의합니다.
module.exports = class UserRole extends Sequelize.Model {
    static init(sequelize) {
        return super.init(
            {
                user_id: {
                    type: Sequelize.BIGINT.UNSIGNED,
                    allowNull: false,
                    primaryKey: true,
                    references: { model: 'users', key: 'id' },
                    onDelete: 'CASCADE'
                },
                role_id: {
                    type: Sequelize.BIGINT.UNSIGNED,
                    allowNull: false,
                    primaryKey: true,
                    references: { model: 'roles', key: 'id' },
                    onDelete: 'CASCADE'
                }
            },
            {
                sequelize,
                modelName: 'UserRole',
                tableName: 'user_roles',
                timestamps: false,
                engine: 'InnoDB',
                charset: 'utf8mb4',
                collate: 'utf8mb4_unicode_ci',
                indexes: []
            }
        );
    }
};
