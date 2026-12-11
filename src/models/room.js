const Sequelize = require('sequelize');

// activity_rooms 테이블의 컬럼과 인덱스를 정의합니다.
module.exports = class Room extends Sequelize.Model {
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
                floor: { type: Sequelize.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
                room_index: { type: Sequelize.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
                monster_id: {
                    type: Sequelize.STRING(20),
                    allowNull: false,
                    references: { model: 'monsters', key: 'id' }
                },
                multiplier_units: {
                    type: Sequelize.INTEGER.UNSIGNED,
                    allowNull: false,
                    defaultValue: 0
                }
            },
            {
                sequelize,
                modelName: 'Room',
                tableName: 'activity_rooms',
                timestamps: false,
                engine: 'InnoDB',
                charset: 'utf8mb4',
                collate: 'utf8mb4_unicode_ci',
                indexes: [{ fields: ['activity_id', 'floor', 'room_index'], unique: true }]
            }
        );
    }
};
