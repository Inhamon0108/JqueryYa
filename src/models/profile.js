const Sequelize = require('sequelize');

// profiles 테이블의 컬럼과 인덱스를 정의합니다.
module.exports = class Profile extends Sequelize.Model {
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
                nickname: { type: Sequelize.STRING(40), allowNull: false, unique: false },
                avatar_url: Sequelize.STRING(500),
                bio: {
                    ...{ type: Sequelize.STRING(500), allowNull: false, unique: false },
                    defaultValue: ''
                },
                privacy: {
                    type: Sequelize.ENUM('PUBLIC', 'FRIENDS', 'PRIVATE'),
                    allowNull: false,
                    defaultValue: 'PUBLIC'
                }
            },
            {
                sequelize,
                modelName: 'Profile',
                tableName: 'profiles',
                timestamps: false,
                engine: 'InnoDB',
                charset: 'utf8mb4',
                collate: 'utf8mb4_unicode_ci',
                indexes: []
            }
        );
    }
};
