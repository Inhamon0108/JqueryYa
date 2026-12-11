require('dotenv').config();
const { Sequelize, Transaction } = require('sequelize');

// 앱과 DB 명령은 같은 연결 설정을 사용하고 기본 격리 수준을 유지합니다.
const database = process.env.DB_NAME || 'sample';
const connect = (name = database) =>
    new Sequelize(name, process.env.DB_USER || 'root', process.env.DB_PASSWORD ?? '1234', {
        dialect: 'mysql',
        logging: false,
        isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED,
        host: process.env.DB_HOST || '127.0.0.1',
        port: Number(process.env.DB_PORT || 3306)
    });

module.exports = { database, connect, sequelize: connect() };
