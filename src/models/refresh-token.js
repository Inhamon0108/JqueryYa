const Sequelize = require('sequelize');

// refresh_tokens 테이블의 컬럼과 인덱스를 정의합니다.
module.exports = class RefreshToken extends Sequelize.Model {
    static init(sequelize) {
        return super.init(
            {
                id: { type: Sequelize.BIGINT.UNSIGNED, primaryKey: true, autoIncrement: true },
                user_id: {
                    type: Sequelize.BIGINT.UNSIGNED,
                    allowNull: false,
                    primaryKey: false,
                    references: { model: 'users', key: 'id' },
                    onDelete: 'CASCADE'
                },
                token_hash: { type: Sequelize.STRING(64), allowNull: false, unique: true },
                expires_at: { type: Sequelize.DATE(3), allowNull: false },
                revoked_at: Sequelize.DATE(3)
            },
            {
                sequelize,
                modelName: 'RefreshToken',
                tableName: 'refresh_tokens',
                timestamps: false,
                engine: 'InnoDB',
                charset: 'utf8mb4',
                collate: 'utf8mb4_unicode_ci',
                indexes: [{ fields: ['user_id', 'revoked_at'], unique: false }]
            }
        );
    }
};
