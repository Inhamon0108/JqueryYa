const { multipliers } = require('./rules');

// 특수층을 먼저 판정해야 10층이 5층 보정에 가려지지 않습니다.
function stageOf(floor) {
    if (!Number.isSafeInteger(floor) || floor < 1) throw RangeError('층은 양의 정수여야 합니다');
    return Math.floor((floor - 1) / 10) + 1;
}

function rollMultiplier(floor, rng) {
    if (floor % 10 === 0) return 12;
    if (floor % 5 === 0) return 8;

    const draw = rng();
    return multipliers.find(([cutoff]) => draw < cutoff)[1];
}

function scale(monster, floor, units) {
    const scaled = (value, min = 0) =>
        Math.max(min, Math.round((value * stageOf(floor) * units) / 4));
    const maxHp = scaled(monster.maxHp, 1);
    return {
        monsterId: monster.id,
        name: monster.name,
        hp: maxHp,
        maxHp,
        attack: scaled(monster.attack, 1),
        defense: scaled(monster.defense),
        heal: scaled(monster.heal),
        counterChance: Math.min(100, scaled(monster.counterChance))
    };
}

const pick = (list, rng) => list[Math.floor(rng() * list.length)];

module.exports = { stageOf, rollMultiplier, scale, pick };
