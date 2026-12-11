const Sequelize = require('sequelize');

// battle_rounds 테이블의 컬럼과 인덱스를 정의합니다.
module.exports = class Round extends Sequelize.Model {
    static init(sequelize) {
        return super.init(
            {
                battle_id: {
                    type: Sequelize.BIGINT.UNSIGNED,
                    allowNull: false,
                    primaryKey: true,
                    references: { model: 'battles', key: 'id' },
                    onDelete: 'CASCADE'
                },
                round_number: {
                    ...{ type: Sequelize.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
                    primaryKey: true
                },
                expected_users: { type: Sequelize.JSON, allowNull: false },
                actions: { type: Sequelize.JSON, allowNull: false },
                result: Sequelize.JSON,
                resolved_at: Sequelize.DATE(3)
            },
            {
                sequelize,
                modelName: 'Round',
                tableName: 'battle_rounds',
                timestamps: false,
                engine: 'InnoDB',
                charset: 'utf8mb4',
                collate: 'utf8mb4_unicode_ci',
                indexes: []
            }
        );
    }
};
