const Sequelize = require('sequelize');

// records 테이블의 컬럼과 인덱스를 정의합니다.
module.exports = class Record extends Sequelize.Model {
    static init(sequelize) {
        return super.init(
            {
                id: { type: Sequelize.BIGINT.UNSIGNED, primaryKey: true, autoIncrement: true },
                activity_id: { type: Sequelize.BIGINT.UNSIGNED, allowNull: false, unique: true },
                score_units: { type: Sequelize.BIGINT.UNSIGNED, allowNull: false },
                reached_floor: {
                    type: Sequelize.INTEGER.UNSIGNED,
                    allowNull: false,
                    defaultValue: 0
                },
                cleared_floors: {
                    type: Sequelize.INTEGER.UNSIGNED,
                    allowNull: false,
                    defaultValue: 0
                },
                played_at: {
                    type: Sequelize.DATE(3),
                    allowNull: false,
                    defaultValue: Sequelize.NOW
                },
                end_reason: { type: Sequelize.STRING(24), allowNull: false, unique: false }
            },
            {
                sequelize,
                modelName: 'Record',
                tableName: 'records',
                timestamps: false,
                engine: 'InnoDB',
                charset: 'utf8mb4',
                collate: 'utf8mb4_unicode_ci',
                indexes: [{ fields: ['cleared_floors', 'played_at', 'id'], unique: false }]
            }
        );
    }
};
