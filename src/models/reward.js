const Sequelize = require('sequelize');

// activity_rewards 테이블의 컬럼과 인덱스를 정의합니다.
module.exports = class Reward extends Sequelize.Model {
    static init(sequelize) {
        return super.init(
            {
                activity_id: {
                    type: Sequelize.BIGINT.UNSIGNED,
                    allowNull: false,
                    primaryKey: true,
                    references: { model: 'activities', key: 'id' },
                    onDelete: 'CASCADE'
                },
                floor: {
                    ...{ type: Sequelize.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
                    primaryKey: true
                },
                options: { type: Sequelize.JSON, allowNull: false },
                pick_count: { type: Sequelize.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
                selections: { type: Sequelize.JSON, allowNull: false },
                completed_at: Sequelize.DATE(3)
            },
            {
                sequelize,
                modelName: 'Reward',
                tableName: 'activity_rewards',
                timestamps: false,
                engine: 'InnoDB',
                charset: 'utf8mb4',
                collate: 'utf8mb4_unicode_ci',
                indexes: []
            }
        );
    }
};
