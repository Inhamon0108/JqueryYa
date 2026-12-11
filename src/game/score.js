const { stageOf } = require('./difficulty');

// 누적 점수는 1/4점 정수 단위로 저장하며 덧셈에서 Number를 사용하지 않습니다.
class Score {
    constructor(units = 0n) {
        this.units = BigInt(units);
        if (this.units < 0n) throw RangeError('누적 점수는 음수일 수 없습니다');
        Object.freeze(this);
    }

    add(units) {
        return new Score(this.units + BigInt(units));
    }
}

const gainedUnits = (floor, units) => BigInt(stageOf(floor)) * BigInt(units);

module.exports = { Score, gainedUnits };
