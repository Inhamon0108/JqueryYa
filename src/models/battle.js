const Sequelize = require('sequelize');

// battles 테이블의 컬럼과 인덱스를 정의합니다.
module.exports = class Battle extends Sequelize.Model {
    static init(sequelize) {
        return super.init(
            {
                id: { type: Sequelize.BIGINT.UNSIGNED, primaryKey: true, autoIncrement: true },
                activity_id: {
                    type: Sequelize.BIGINT.UNSIGNED,
                    allowNull: false,
                    primaryKey: false,
                    references: { model: 'activities', key: 'id' },
                    onDelete: 'CASCADE'
                },
                room_id: {
                    ...{
                        type: Sequelize.BIGINT.UNSIGNED,
                        allowNull: false,
                        primaryKey: false,
                        references: { model: 'activity_rooms', key: 'id' },
                        onDelete: 'CASCADE'
                    },
                    allowNull: true,
                    unique: true
                },
                floor: { type: Sequelize.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
                multiplier_units: {
                    type: Sequelize.INTEGER.UNSIGNED,
                    allowNull: false,
                    defaultValue: 0
                },
                status: {
                    type: Sequelize.ENUM('ACTIVE', 'WON', 'LOST', 'CANCELLED'),
                    allowNull: false,
                    defaultValue: 'ACTIVE'
                },
                round_number: {
                    type: Sequelize.INTEGER.UNSIGNED,
                    allowNull: false,
                    defaultValue: 1
                },
                monster_state: Sequelize.JSON,
                player_state: Sequelize.JSON,
                created_at: {
                    type: Sequelize.DATE(3),
                    allowNull: false,
                    defaultValue: Sequelize.NOW
                },
                ended_at: Sequelize.DATE(3)
            },
            {
                sequelize,
                modelName: 'Battle',
                tableName: 'battles',
                timestamps: false,
                engine: 'InnoDB',
                charset: 'utf8mb4',
                collate: 'utf8mb4_unicode_ci',
                indexes: [{ fields: ['activity_id', 'floor'], unique: true }]
            }
        );
    }
};
