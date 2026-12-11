// 도메인은 오류 의미만 결정하고 HTTP 계층이 상태 코드로 변환합니다.
class Fault extends Error {
    constructor(code, message) {
        super(message);
        this.name = 'Fault';
        this.code = code;
    }
}

const fault = (code, message) => new Fault(code, message);

module.exports = { Fault, fault };
