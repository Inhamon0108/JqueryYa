const normalizeId = require('./id');
const { fault } = require('./fault');

// 요청 검증은 컨트롤러에서 사용하고 도메인은 이 모듈에 의존하지 않습니다.
const invalid = label => fault('INVALID_INPUT', `${label} 값이 올바르지 않습니다.`);
function id(value, label = 'ID') {
    const parsed = normalizeId(value);
    if (!parsed) throw invalid(label);
    return parsed;
}

function integer(value, label, max = 4_294_967_295) {
    const out = Number(id(value, label));
    if (out > max) throw invalid(label);
    return out;
}

function string(value, { key, min, max, trim = true }) {
    if (typeof value !== 'string') throw invalid(key);
    const normalized = trim ? value.trim() : value;
    const length = [...normalized].length;
    if (length < min || length > max) throw invalid(key);
    return normalized;
}

function choice(value, choices, label) {
    if (!choices.includes(value)) throw invalid(label);
    return value;
}

function page(query) {
    const page = integer(query.page ?? 1, 'page', 1_000_000);
    const limit = integer(query.limit ?? 20, 'limit', 100);
    return { page, limit, offset: (page - 1) * limit };
}

module.exports = { id, integer, string, choice, page };
