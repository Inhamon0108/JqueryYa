const Sequelize = require('sequelize');

// activity_players 테이블의 컬럼과 인덱스를 정의합니다.
module.exports = class ActivityPlayer extends Sequelize.Model {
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
                user_id: {
                    type: Sequelize.BIGINT.UNSIGNED,
                    allowNull: false,
                    primaryKey: true,
                    references: { model: 'users', key: 'id' },
                    onDelete: 'CASCADE'
                },
                join_order: { type: Sequelize.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
                hp: Sequelize.INTEGER.UNSIGNED,
                max_hp: Sequelize.INTEGER.UNSIGNED,
                attack: Sequelize.INTEGER.UNSIGNED,
                defense: Sequelize.INTEGER.UNSIGNED,
                heal: Sequelize.INTEGER.UNSIGNED,
                counter_chance: Sequelize.INTEGER.UNSIGNED,
                last_seen_at: {
                    type: Sequelize.DATE(3),
                    allowNull: false,
                    defaultValue: Sequelize.NOW
                }
            },
            {
                sequelize,
                modelName: 'ActivityPlayer',
                tableName: 'activity_players',
                timestamps: false,
                engine: 'InnoDB',
                charset: 'utf8mb4',
                collate: 'utf8mb4_unicode_ci',
                indexes: [{ fields: ['last_seen_at'], unique: false }]
            }
        );
    }
};
