const { fault } = require('./errors');

// 긴 회원번호는 숫자로 바꾸지 않고 자릿수와 문자열을 비교합니다.
function normalizeId(value) {
    if (typeof value === 'number' && value > 9007199254740991) return null;
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    const raw = String(value);
    if (!/^\d{1,20}$/.test(raw)) return null;
    const id = raw.replace(/^0+/, '');
    if (!id || (id.length === 20 && id > '18446744073709551615')) return null;
    return id;
}

// 라우터에서 사용할 입력값 검사
const invalid = label => fault('INVALID_INPUT', `${label} 값이 올바르지 않습니다.`);
function id(value, label = 'ID') {
    const parsed = normalizeId(value);
    if (!parsed) throw invalid(label);
    return parsed;
}

function integer(value, label, max = 4294967295) {
    const out = Number(id(value, label));
    if (out > max) throw invalid(label);
    return out;
}

function string(value, { key, min, max, trim = true }) {
    if (typeof value !== 'string') throw invalid(key);
    const normalized = trim ? value.trim() : value;
    let length = 0;
    for (const character of normalized) length++;
    if (length < min || length > max) throw invalid(key);
    return normalized;
}

function choice(value, choices, label) {
    for (const option of choices) if (option === value) return value;
    throw invalid(label);
}

function page(query) {
    const page = integer(query.page === undefined ? 1 : query.page, 'page', 1000000);
    const limit = integer(query.limit === undefined ? 20 : query.limit, 'limit', 100);
    return { page, limit, offset: (page - 1) * limit };
}

function shortName(value, limit) {
    let result = '';
    let count = 0;
    for (const character of value) {
        if (count === limit) break;
        result += character;
        count++;
    }
    return result;
}

module.exports = { normalizeId, shortName, id, integer, string, choice, page };
