// 몬스터 기본 능력치와 층별 보상
const monsters = [
    { id: 'slime', name: '슬라임', max_hp: 30, attack: 8, defense: 2, heal: 5, counter_chance: 10 },
    { id: 'goblin', name: '고블린', max_hp: 25, attack: 12, defense: 1, heal: 3, counter_chance: 20 },
    { id: 'skeleton', name: '스켈레톤', max_hp: 35, attack: 10, defense: 3, heal: 3, counter_chance: 20 },
    { id: 'orc', name: '오크', max_hp: 45, attack: 15, defense: 2, heal: 5, counter_chance: 10 },
    { id: 'golem', name: '골렘', max_hp: 50, attack: 8, defense: 5, heal: 3, counter_chance: 10 }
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
        MAX_HP: { stat: 'maxHp', baseAmount: 10 },
        ATTACK: { stat: 'attack', baseAmount: 2 },
        DEFENSE: { stat: 'defense', baseAmount: 1 },
        HEAL: { stat: 'heal', baseAmount: 2 },
        COUNTER_CHANCE: { stat: 'counterChance', baseAmount: 5 }
    }
};

function stageOf(floor) {
    if (Math.floor(floor) !== floor || floor < 1) throw RangeError('층은 양의 정수여야 합니다');
    return Math.floor((floor - 1) / 10) + 1;
}

// 배율은 0.25배 단위로 저장합니다. 10층은 5의 배수이기도 하므로 3배를 먼저 판정합니다.
function rollMultiplier(floor, rng) {
    if (floor % 10 === 0) return 12;
    if (floor % 5 === 0) return 8;

    const draw = rng();
    for (const [cutoff, multiplierUnits] of rules.multipliers) {
        if (draw < cutoff) return multiplierUnits;
    }
    return 8;
}

function scaleMonster(monster, floor, multiplierUnits) {
    const stage = stageOf(floor);
    const scaled = (value, min = 0) =>
        Math.max(min, Math.round((value * stage * multiplierUnits) / 4));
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

const pickRandom = (list, rng) => list[Math.floor(rng() * list.length)];

function generateRooms(floor, catalogue, rng = Math.random) {
    if (catalogue.length !== monsters.length) throw Error('몬스터 시드 확인 필요');
    const rooms = [];
    for (let index = 1; index <= rules.roomCount; index++) {
        const monster = pickRandom(catalogue, rng);
        rooms.push({ floor, index, monsterId: monster.id, multiplierUnits: rollMultiplier(floor, rng) });
    }
    return rooms;
}

module.exports = {
    maxPlayers: rules.maxPlayers, initial: rules.initial, rewards: rules.rewards,
    actions: rules.actions, monsters, stageOf, rollMultiplier, scaleMonster, pickRandom, generateRooms
};
