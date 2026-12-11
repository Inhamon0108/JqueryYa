const { monsters, roomCount } = require('./rules');
const { pick, rollMultiplier } = require('./difficulty');

// 방마다 몬스터를 먼저 추첨해 기존 난수 호출 순서를 유지합니다.
function generateRooms(floor, catalogue, rng) {
    if (catalogue.length !== monsters.length) throw Error('몬스터 시드 확인 필요');

    return Array.from({ length: roomCount }, (_, index) =>
        Object.freeze({
            floor,
            index: index + 1,
            monsterId: pick(catalogue, rng).id,
            multiplierUnits: rollMultiplier(floor, rng)
        })
    );
}

module.exports = generateRooms;
