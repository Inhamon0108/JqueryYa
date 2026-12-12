const { monsters, roomCount } = require('./rules');
const { pick, rollMultiplier } = require('./difficulty');

function generateRooms(floor, catalogue, rng) {
    if (catalogue.length !== monsters.length) throw Error('몬스터 시드 확인 필요');
    const rooms = [];
    for (let index = 1; index <= roomCount; index++) {
        const monster = pick(catalogue, rng);
        rooms.push({ floor, index, monsterId: monster.id, multiplierUnits: rollMultiplier(floor, rng) });
    }
    return rooms;
}

module.exports = generateRooms;
