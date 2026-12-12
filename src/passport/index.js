const passport = require('passport');
const { kakao } = require('./kakao');
const { User } = require('../models');

module.exports = () => {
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
};
