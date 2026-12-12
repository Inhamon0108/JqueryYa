require('dotenv').config();
const express = require('express');
const path = require('node:path');
const session = require('express-session');
const passport = require('passport');
const passportConfig = require('./passport');
const authRouter = require('./routes/auth');
const lobbyRouter = require('./routes/lobby');
const activityRouter = require('./routes/activity');
const battleRouter = require('./routes/battle');
const recordRouter = require('./routes/record');
const { requestId } = require('./utils/http');
const { errors } = require('./routes/helpers');
const { fault } = require('./utils/fault');

// 수업 예제처럼 앱 설정과 라우터 연결을 한 파일에서 확인합니다.
const app = express();
app.set('port', Number(process.env.PORT || 3200));
app.disable('x-powered-by');
app.use(requestId, express.json({ limit: '16kb' }));
if (!process.env.COOKIE_SECRET) throw Error('.env의 COOKIE_SECRET을 설정하세요.');
passportConfig();
app.use(session({
    name: 'session-cookie',
    secret: process.env.COOKIE_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'lax' }
}));
app.use(passport.initialize());
app.use(passport.session());
app.use('/api/auth', authRouter);
app.use('/api/lobbies', lobbyRouter);
app.use('/api/activities', activityRouter);
app.use('/api/battles', battleRouter);
app.use('/api/records', recordRouter);
app.use('/api', (req, res, next) => next(fault('NOT_FOUND', '경로를 찾을 수 없습니다.')));
app.use('/vendor', express.static(path.join(__dirname, '../node_modules/axios/dist')));
app.use(express.static(path.join(__dirname, 'public')));
app.use((req, res, next) => next(fault('NOT_FOUND', '경로를 찾을 수 없습니다.')));
app.use(errors);

// Supertest에서 서버 포트를 열지 않고 앱을 불러올 수 있습니다.
module.exports = app;
