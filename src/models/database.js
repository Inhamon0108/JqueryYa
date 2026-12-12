require('dotenv').config();
const { Sequelize } = require('sequelize');

// 앱과 DB 명령은 같은 연결 설정을 사용합니다.
const database = process.env.DB_NAME || 'sample';
const connect = (name = database) =>
    new Sequelize(name, process.env.DB_USER || 'root', process.env.DB_PASSWORD === undefined ? '1234' : process.env.DB_PASSWORD, {
        dialect: 'mysql',
        logging: false,
        host: process.env.DB_HOST || '127.0.0.1',
        port: Number(process.env.DB_PORT || 3306)
    });

module.exports = { database, connect, sequelize: connect() };
