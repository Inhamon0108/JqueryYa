// 몬스터 기본 능력치와 층별 보상
const monsters = [
    ['slime', '슬라임', 30, 8, 2, 5, 10],
    ['goblin', '고블린', 25, 12, 1, 3, 20],
    ['skeleton', '스켈레톤', 35, 10, 3, 3, 20],
    ['orc', '오크', 45, 15, 2, 5, 10],
    ['golem', '골렘', 50, 8, 5, 3, 10]
];

const rules = {
    maxPlayers: 2,
    roomCount: 3,
    initial: {
        hp: 100,
        maxHp: 100,
        attack: 10,
        defense: 5,
        heal: 10,
        counterChance: 30
    },
    actions: ['ATTACK', 'DEFEND', 'COUNTER', 'HEAL'],
    multipliers: [
        [0.1, 2],
        [0.3, 3],
        [0.7, 4],
        [0.9, 5],
        [0.98, 6],
        [1, 8]
    ],
    rewards: {
        MAX_HP: ['maxHp', 10],
        ATTACK: ['attack', 2],
        DEFENSE: ['defense', 1],
        HEAL: ['heal', 2],
        COUNTER_CHANCE: ['counterChance', 5]
    }
};

// 특수층을 먼저 판정해야 10층이 5층 보정에 가려지지 않습니다.
function stageOf(floor) {
    if (Math.floor(floor) !== floor || floor < 1) throw RangeError('층은 양의 정수여야 합니다');
    return Math.floor((floor - 1) / 10) + 1;
}

function rollMultiplier(floor, rng) {
    if (floor % 10 === 0) return 12;
    if (floor % 5 === 0) return 8;

    const draw = rng();
    for (const [cutoff, units] of rules.multipliers) {
        if (draw < cutoff) return units;
    }
    return 8;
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

function generateRooms(floor, catalogue, rng = Math.random) {
    if (catalogue.length !== monsters.length) throw Error('몬스터 시드 확인 필요');
    const rooms = [];
    for (let index = 1; index <= rules.roomCount; index++) {
        const monster = pick(catalogue, rng);
        rooms.push({ floor, index, monsterId: monster.id, multiplierUnits: rollMultiplier(floor, rng) });
    }
    return rooms;
}

module.exports = {
    maxPlayers: rules.maxPlayers, initial: rules.initial, rewards: rules.rewards,
    actions: rules.actions, monsters, stageOf, rollMultiplier, scale, pick, generateRooms
};
