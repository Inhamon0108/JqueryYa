const Sequelize = require('sequelize');

// active_memberships 테이블의 컬럼과 인덱스를 정의합니다.
module.exports = class ActiveMembership extends Sequelize.Model {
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
                activity_id: {
                    type: Sequelize.BIGINT.UNSIGNED,
                    allowNull: false,
                    primaryKey: false,
                    references: { model: 'activities', key: 'id' },
                    onDelete: 'CASCADE'
                }
            },
            {
                sequelize,
                modelName: 'ActiveMembership',
                tableName: 'active_memberships',
                timestamps: false,
                engine: 'InnoDB',
                charset: 'utf8mb4',
                collate: 'utf8mb4_unicode_ci',
                indexes: []
            }
        );
    }
};
