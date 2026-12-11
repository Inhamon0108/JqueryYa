const { sequelize } = require('./database');
const User = require('./user');
const Profile = require('./profile');
const Role = require('./role');
const UserRole = require('./user-role');
const RefreshToken = require('./refresh-token');
const Monster = require('./monster');
const Activity = require('./activity');
const ActivityPlayer = require('./activity-player');
const ActiveMembership = require('./active-membership');
const Room = require('./room');
const Battle = require('./battle');
const Round = require('./round');
const Reward = require('./reward');
const Record = require('./record');
const RecordPlayer = require('./record-player');

// 모델을 한 번 초기화하고 조회에 필요한 관계를 연결합니다.
const models = {
    User,
    Profile,
    Role,
    UserRole,
    RefreshToken,
    Monster,
    Activity,
    ActivityPlayer,
    ActiveMembership,
    Room,
    Battle,
    Round,
    Reward,
    Record,
    RecordPlayer
};
for (const model of Object.values(models)) model.init(sequelize);
ActivityPlayer.belongsTo(Activity, {
    as: 'activity',
    foreignKey: 'activity_id',
    constraints: false
});
Record.hasMany(RecordPlayer, { as: 'players', foreignKey: 'record_id' });
module.exports = { sequelize, ...models };
