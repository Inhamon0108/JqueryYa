// BIGINT 식별자를 숫자로 축소하지 않고 정규화된 문자열로 검증합니다.
function normalizeId(value) {
    if (typeof value === 'number' && Number.isSafeInteger(value)) value = String(value);
    if (typeof value !== 'string' || !/^\d{1,20}$/.test(value)) return null;

    const parsed = BigInt(value);
    return parsed >= 1n && parsed <= 18_446_744_073_709_551_615n ? String(parsed) : null;
}

module.exports = normalizeId;
