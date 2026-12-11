// 난이도와 보상 수치는 리팩터링 전과 동일합니다.
const monsters = [
    ['slime', '슬라임', 30, 8, 2, 5, 10],
    ['goblin', '고블린', 25, 12, 1, 3, 20],
    ['skeleton', '스켈레톤', 35, 10, 3, 3, 20],
    ['orc', '오크', 45, 15, 2, 5, 10],
    ['golem', '골렘', 50, 8, 5, 3, 10]
];

module.exports = Object.freeze({
    maxPlayers: 2,
    roomCount: 3,
    initial: Object.freeze({
        hp: 100,
        maxHp: 100,
        attack: 10,
        defense: 5,
        heal: 10,
        counterChance: 30
    }),
    actions: Object.freeze(['ATTACK', 'DEFEND', 'COUNTER', 'HEAL']),
    multipliers: Object.freeze([
        [0.1, 2],
        [0.3, 3],
        [0.7, 4],
        [0.9, 5],
        [0.98, 6],
        [1, 8]
    ]),
    rewards: Object.freeze({
        MAX_HP: ['maxHp', 10],
        ATTACK: ['attack', 2],
        DEFENSE: ['defense', 1],
        HEAL: ['heal', 2],
        COUNTER_CHANCE: ['counterChance', 5]
    }),
    monsters
});
