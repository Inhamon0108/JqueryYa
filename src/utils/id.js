// 긴 회원번호는 숫자로 바꾸지 않고 자릿수와 문자열을 비교합니다.
module.exports = function normalizeId(value) {
    if (typeof value === 'number' && value > 9007199254740991) return null;
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    const raw = String(value);
    if (!/^\d{1,20}$/.test(raw)) return null;
    const id = raw.replace(/^0+/, '');
    if (!id || (id.length === 20 && id > '18446744073709551615')) return null;
    return id;
};
