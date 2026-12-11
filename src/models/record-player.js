const Sequelize = require('sequelize');

// record_players 테이블의 컬럼과 인덱스를 정의합니다.
module.exports = class RecordPlayer extends Sequelize.Model {
    static init(sequelize) {
        return super.init(
            {
                record_id: {
                    type: Sequelize.BIGINT.UNSIGNED,
                    allowNull: false,
                    primaryKey: true,
                    references: { model: 'records', key: 'id' },
                    onDelete: 'CASCADE'
                },
                user_id: {
                    type: Sequelize.BIGINT.UNSIGNED,
                    allowNull: false,
                    primaryKey: true,
                    references: { model: 'users', key: 'id' },
                    onDelete: 'CASCADE'
                },
                nickname_snapshot: { type: Sequelize.STRING(40), allowNull: false, unique: false },
                join_order: { type: Sequelize.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 }
            },
            {
                sequelize,
                modelName: 'RecordPlayer',
                tableName: 'record_players',
                timestamps: false,
                engine: 'InnoDB',
                charset: 'utf8mb4',
                collate: 'utf8mb4_unicode_ci',
                indexes: [{ fields: ['user_id', 'record_id'], unique: false }]
            }
        );
    }
};
