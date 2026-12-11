const Sequelize = require('sequelize');

// activities 테이블의 컬럼과 인덱스를 정의합니다.
module.exports = class Activity extends Sequelize.Model {
    static init(sequelize) {
        return super.init(
            {
                id: { type: Sequelize.BIGINT.UNSIGNED, primaryKey: true, autoIncrement: true },
                host_id: {
                    type: Sequelize.BIGINT.UNSIGNED,
                    allowNull: false,
                    primaryKey: false,
                    references: { model: 'users', key: 'id' },
                    onDelete: 'CASCADE'
                },
                name: { type: Sequelize.STRING(40), allowNull: false, unique: false },
                player_count: {
                    type: Sequelize.INTEGER.UNSIGNED,
                    allowNull: false,
                    defaultValue: 1
                },
                status: {
                    type: Sequelize.ENUM(
                        'WAITING',
                        'ROOM_SELECTION',
                        'IN_BATTLE',
                        'REWARD_SELECTION',
                        'FINISHED'
                    ),
                    allowNull: false,
                    defaultValue: 'WAITING'
                },
                floor: Sequelize.INTEGER.UNSIGNED,
                score_units: { type: Sequelize.BIGINT.UNSIGNED, allowNull: false, defaultValue: 0 },
                cleared_floors: {
                    type: Sequelize.INTEGER.UNSIGNED,
                    allowNull: false,
                    defaultValue: 0
                },
                current_battle_id: Sequelize.BIGINT.UNSIGNED,
                selected_room_id: Sequelize.BIGINT.UNSIGNED,
                record_id: Sequelize.BIGINT.UNSIGNED,
                version: { type: Sequelize.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1 },
                started_at: Sequelize.DATE(3),
                ended_at: Sequelize.DATE(3),
                end_reason: Sequelize.STRING(24),
                purged_at: Sequelize.DATE(3)
            },
            {
                sequelize,
                modelName: 'Activity',
                tableName: 'activities',
                timestamps: false,
                engine: 'InnoDB',
                charset: 'utf8mb4',
                collate: 'utf8mb4_unicode_ci',
                indexes: [
                    { fields: ['status', 'player_count'], unique: false },
                    { fields: ['ended_at', 'purged_at'], unique: false }
                ]
            }
        );
    }
};
