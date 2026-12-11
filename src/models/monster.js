const Sequelize = require('sequelize');

// monsters 테이블의 컬럼과 인덱스를 정의합니다.
module.exports = class Monster extends Sequelize.Model {
    static init(sequelize) {
        return super.init(
            {
                id: { type: Sequelize.STRING(20), primaryKey: true },
                name: { type: Sequelize.STRING(40), allowNull: false, unique: false },
                max_hp: { type: Sequelize.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
                attack: { type: Sequelize.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
                defense: { type: Sequelize.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
                heal: { type: Sequelize.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
                counter_chance: {
                    type: Sequelize.INTEGER.UNSIGNED,
                    allowNull: false,
                    defaultValue: 0
                }
            },
            {
                sequelize,
                modelName: 'Monster',
                tableName: 'monsters',
                timestamps: false,
                engine: 'InnoDB',
                charset: 'utf8mb4',
                collate: 'utf8mb4_unicode_ci',
                indexes: []
            }
        );
    }
};
