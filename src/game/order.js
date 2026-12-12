// 한 서버에서 앞 요청의 저장이 끝난 뒤 다음 요청이 상태를 읽습니다.
// 앞 요청이 실패해도 다음 요청은 실행하고 오류는 해당 라우터로 전달합니다.
let previous = Promise.resolve();
module.exports = function inOrder(work) {
    const result = previous.then(work);
    previous = result.catch(() => {});
    return result;
};
