const session = require('express-session');
const passport = require('passport');
const { kakao } = require('./kakao');
const { User } = require('../models');

passport.serializeUser((user, done) => done(null, String(user.id)));
passport.deserializeUser(async (id, done) => {
    try {
        const user = await User.findOne({ where: { id, status: 'ACTIVE' } });
        done(null, user ? { id: String(user.id) } : false);
    } catch (err) {
        done(err);
    }
});
if (kakao) passport.use(kakao);

if (!process.env.COOKIE_SECRET) throw Error('.env의 COOKIE_SECRET을 설정하세요.');
const sessionMiddleware = session({
    name: 'session-cookie',
    secret: process.env.COOKIE_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'lax' }
});
module.exports = sessionMiddleware;
