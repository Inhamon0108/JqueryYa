'use strict';

// 인증과 탐험 화면은 같은 API 응답을 사용합니다.
const $ = selector => document.querySelector(selector);
const view = $('#view');
const auth = $('#auth');
const game = $('#game');
const labels = { ATTACK: '공격', DEFEND: '방어', COUNTER: '반격', HEAL: '회복',
    MAX_HP: '최대 HP', DEFENSE: '방어력', COUNTER_CHANCE: '반격 확률' };
const statLabels = { MAX_HP: '최대 HP', DEFENSE: '방어력', COUNTER_CHANCE: '반격 확률', ATTACK: '공격력', HEAL: '회복력' };
const statuses = { WAITING: '대기방', ROOM_SELECTION: '방 선택', IN_BATTLE: '전투',
    REWARD_SELECTION: '보상 선택', FINISHED: '탐험 종료' };
const reasons = { DEFEAT: '패배', PLAYER_LEFT: '참가자 이탈', DISCONNECTED: '연결 종료' };
const prefixes = { all: '/records', me: '/records/me', rankings: '/records/rankings', myRanks: '/records/rankings/me' };
let activityId, version = -1, poll, generation = 0, busy = false, screen = 'play';
let currentUserId = null;
let lastSignature = '', renderedPhase = '', recordMode = 'me', recordPage = 1;
const selectedRewardCodes = new Set();
let rewardFloor = 0;

// 화면은 서버가 확인한 계정 정보를 표시합니다.
function showAccount(account) {
    currentUserId = account ? account.userId : null;
    const signedIn = Boolean(currentUserId);
    auth.hidden = signedIn;
    game.hidden = !signedIn;
    $('#logout').hidden = !signedIn;
    $('#identity').textContent = account ? account.nickname : '';
}

function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (className) element.className = className;
    return element;
}

function append(parent, children) {
    for (const child of children) parent.appendChild(child);
}

function render(sections) {
    view.innerHTML = '';
    append(view, sections);
}

function notice(message, error = false) {
    const element = $('#notice');
    element.textContent = message || '';
    element.hidden = !message;
    element.classList.toggle('error', error);
}

async function request(path, body) {
    try {
        let response;
        if (body === undefined) response = await axios.get('/api' + path);
        else response = await axios.post('/api' + path, body, { headers: { 'X-AIAIA-Request': '1' } });
        return response.data.data;
    } catch (error) {
        if (!error.response) throw error;
        const response = error.response;
        const err = Error(response.data && response.data.error ? response.data.error.message : error.message);
        err.status = response.status;
        if (err.status === 401 && currentUserId) {
            pause();
            showAccount(null);
            selectActivity(null);
            notice('로그인 세션이 만료되었습니다.', true);
        }
        throw err;
    }
}

function button(text, onClick, secondary = false) {
    const control = node('button', text, secondary ? 'secondary' : '');
    control.type = 'button';
    control.addEventListener('click', onClick);
    return control;
}

function clearView() {
    lastSignature = '';
    view.innerHTML = '';
}

function selectActivity(id) {
    activityId = id;
    version = -1;
    renderedPhase = '';
    selectedRewardCodes.clear();
    rewardFloor = 0;
    clearView();
}

async function command(work) {
    if (busy) return;
    busy = true;
    notice();
    pause();

    try {
        await work();
    } catch (err) {
        notice(err.message, true);
    } finally {
        busy = false;
        if (currentUserId) loop();
    }
}

function pause() {
    generation++;
    clearTimeout(poll);
}

// 화면을 전환하면 이전 폴링 응답을 버려 새 화면을 덮지 않게 합니다.
async function loop() {
    if (!currentUserId) return;
    const serial = ++generation;
    clearTimeout(poll);

    try {
        if (screen === 'records') {
            if (activityId && renderedPhase !== 'FINISHED') {
                const state = await request('/activities/' + activityId);
                if (serial !== generation) return;
                renderedPhase = state.status;
            }
            await records(serial);
        }
        else if (activityId) await activity(serial);
        else await lobbies(serial);
    } catch (err) {
        if (serial !== generation) return;
        if (activityId && (err.status === 403 || err.status === 404 || err.status === 410)) {
            selectActivity(null);
            notice(err.message, true);
            loop();
        } else notice(err.message, true);
    } finally {
        if (serial === generation && currentUserId && (screen === 'play' || activityId) && renderedPhase !== 'FINISHED')
            poll = setTimeout(loop, 2000);
    }
}

async function enter() {
    pause();
    selectActivity(null);
    screen = 'play';

    try {
        const me = await request('/auth/me');
        showAccount(me);
        selectActivity(me.activeActivityId);
        loop();
    } catch (err) {
        showAccount(null);
        if (err.status !== 401) notice(err.message, true);
    }
}

// 참가 가능한 대기방과 대기방 생성 양식을 그립니다.
async function lobbies(serial) {
    const lobbyPage = await request('/lobbies');
    if (serial !== generation || lastSignature === JSON.stringify(lobbyPage)) return;
    lastSignature = JSON.stringify(lobbyPage);
    const section = node('section', undefined, 'panel');
    const form = node('form');
    const input = node('input');
    input.placeholder = '대기방 이름';
    input.setAttribute('aria-label', '대기방 이름');
    input.maxLength = 40;

    const create = node('button', '대기방 만들기');
    append(form, [input, create]);
    form.addEventListener('submit', event => {
        event.preventDefault();
        command(async () => {
            const lobby = await request('/lobbies', input.value.trim() ? { name: input.value } : {});
            selectActivity(lobby.activityId);
        });
    });
    append(section, [node('h1', '대기방'), form]);
    const cards = node('div', undefined, 'cards');

    for (const lobby of lobbyPage.items) {
        const card = node('article');
        append(card, [node('h3', lobby.name), node('p', '참가자 ' + lobby.playerCount + '/2', 'muted'),
            button('참가', () => command(async () => {
                await request('/lobbies/' + lobby.activityId + '/join', {});
                selectActivity(lobby.activityId);
            }))]);
        append(cards, [card]);
    }
    if (!lobbyPage.items.length) append(cards, [node('p', '참가 가능한 대기방이 없습니다.', 'muted')]);
    render([section, cards]);
}

function fighters(players, monster) {
    const cards = node('div', undefined, 'cards');

    for (const fighter of monster ? players.concat([monster]) : players) {
        const card = node('article');
        const title = fighter.name || fighter.nickname || fighter.userId;
        append(card, [node('h3', title + (fighter.isHost ? ' · 방장' : ''))]);

        if (fighter.hp != null) {
            const hp = node('progress');
            hp.max = fighter.maxHp;
            hp.value = fighter.hp;
            hp.setAttribute('aria-label', title + ' HP');
            append(card, [node('p', 'HP ' + fighter.hp + '/' + fighter.maxHp), hp,
                node('small', '공격 ' + fighter.attack + ' · 방어 ' + fighter.defense + ' · 회복 ' + fighter.heal +
                    ' · 반격 ' + fighter.counterChance + '%', 'muted')]);
        }
        append(cards, [card]);
    }
    return cards;
}

// 서버의 활동 단계에 맞춰 대기방, 맵, 전투, 보상 또는 종료 화면을 그립니다.
async function activity(serial) {
    const path = '/activities/' + activityId;
    const state = await request(path);
    if (serial !== generation || state.version < version) return;

    let floorMap, rewardOffer, battle, lastRound;
    if (state.status === 'ROOM_SELECTION') floorMap = await request(path + '/map');
    if (state.status === 'REWARD_SELECTION') rewardOffer = await request(path + '/rewards');
    if (state.status === 'IN_BATTLE' || state.status === 'REWARD_SELECTION') {
        battle = await request('/battles/' + state.currentBattleId);
        const lastRoundNumber = battle.status === 'ACTIVE' ? battle.roundNumber - 1 : battle.roundNumber;
        if (lastRoundNumber) lastRound = await request('/battles/' + state.currentBattleId + '/rounds/' + lastRoundNumber);
    }
    if (serial !== generation || state.version < version || (battle && battle.version !== state.version)) return;
    // 다른 참가자가 먼저 다음 층을 열면 이전 층의 화면과 새 선택지가 섞일 수 있습니다.
    if (floorMap && floorMap.floor !== state.floor) return;
    if (rewardOffer && rewardOffer.floor !== state.floor) return;
    if (state.version === version && renderedPhase === state.status && view.childElementCount) return;
    version = state.version;
    renderedPhase = state.status;

    const panel = node('section', undefined, 'panel');
    append(panel, [node('h1', statuses[state.status]), node('p', state.name + ' · 탐험 #' + activityId +
        ' · ' + (state.floor ? state.floor + '층 · ' : '') + state.score + '점', 'muted')]);
    const host = currentUserId === state.hostId;
    const controls = node('div', undefined, 'actions');

    if (state.status === 'FINISHED') {
        append(panel, [node('p', (reasons[state.endReason] || state.endReason) + ' · 클리어 ' + state.clearedFloors + '층')]);
        append(controls, [button('대기방으로', () => { selectActivity(null); loop(); }),
            button('내 전투기록', () => showRecords('me'), true)]);
    } else {
        const lobbyPath = '/lobbies/' + activityId;
        let leaveLabel = '탐험 종료';
        if (state.status === 'WAITING') leaveLabel = host ? '대기방 취소' : '대기방 나가기';
        append(controls, [button(leaveLabel, () => command(async () => {
            if (state.status !== 'WAITING' && state.players.length > 1 &&
                !confirm('탐험을 종료하면 동료의 탐험도 함께 끝납니다. 종료할까요?')) return;
            const leavePath = state.status === 'WAITING' ? lobbyPath : path;
            const departure = await request(leavePath + '/leave', {});
            if (departure.result !== 'FINISHED') selectActivity(null);
        }), true)]);

        if (state.status === 'WAITING' && host)
            append(controls, [button('게임 시작', () => command(() => request(lobbyPath + '/start', {})))]);
    }

    append(panel, [controls]);
    const sections = [panel, fighters(state.players, state.status === 'IN_BATTLE' ? battle.monster : null)];
    if (state.status === 'ROOM_SELECTION') sections.push(rooms(path, floorMap, host));
    if (state.status === 'IN_BATTLE') sections.push(battleActions(battle));
    if (state.status === 'REWARD_SELECTION') sections.push(reward(path, rewardOffer));
    if (lastRound) sections.push(roundLog(lastRound, state.players, battle.monster.name));
    render(sections);
}

function rooms(path, floorMap, host) {
    const panel = node('section', undefined, 'panel');
    const choices = node('div', undefined, 'actions');
    append(panel, [node('h2', host ? '다음 탐험 방 선택' : '방장의 선택을 기다리는 중')]);

    for (const room of floorMap.rooms) {
        const control = button('탐험 방 ' + room.index, () => command(() =>
            request(path + '/rooms/select', { floor: floorMap.floor, roomId: room.roomId })));
        control.disabled = !host;
        append(choices, [control]);
    }

    append(panel, [choices]);
    return panel;
}

// 서버가 허용한 행동을 표시하고 제출한 뒤에는 대기 상태를 보여줍니다.
function battleActions(battle) {
    const panel = node('section', undefined, 'panel');
    append(panel, [node('h2', '라운드 ' + battle.roundNumber)]);
    let message = '행동 제출 ' + battle.submittedCount + '/' + battle.requiredCount;
    if (battle.myAction) message = labels[battle.myAction] + ' 제출 완료 · 대기 중';
    else if (battle.availableActions.length === 0)
        message = '쓰러졌습니다. 동료가 승리하면 보상을 선택한 뒤 다음 층에서 부활합니다.';
    append(panel, [node('p', message)]);
    const actionButtons = node('div', undefined, 'actions');

    for (const action of ['ATTACK', 'DEFEND', 'COUNTER', 'HEAL']) {
        const control = button(labels[action], () => command(() =>
            request('/battles/' + battle.battleId + '/actions', { roundNumber: battle.roundNumber, action })));
        control.disabled = battle.availableActions.length === 0;
        append(actionButtons, [control]);
    }
    append(panel, [actionButtons]);
    return panel;
}

// 필요한 개수를 선택했을 때만 개인 보상 제출을 활성화합니다.
function reward(path, rewardOffer) {
    if (rewardFloor !== rewardOffer.floor) {
        selectedRewardCodes.clear();
        rewardFloor = rewardOffer.floor;
    }
    const panel = node('section', undefined, 'panel');
    append(panel, [node('h2', '보상 ' + rewardOffer.pickCount + '개 선택'),
        node('p', '선택 완료 ' + rewardOffer.submittedCount + '/' + rewardOffer.requiredCount, 'muted')]);
    const save = button('보상 제출', () => command(async () => {
        const codes = [];
        for (const code of selectedRewardCodes) codes.push(code);
        await request(path + '/rewards/select', { floor: rewardOffer.floor, choices: codes });
    }));
    function updateSubmitButton() {
        save.disabled = Boolean(rewardOffer.mySelection) || selectedRewardCodes.size !== rewardOffer.pickCount;
    }

    for (const option of rewardOffer.options) {
        const label = node('label', undefined, 'choice');
        const input = node('input');
        input.type = 'checkbox';
        input.checked = selectedRewardCodes.has(option.code);
        if (rewardOffer.mySelection)
            input.checked = option.code === rewardOffer.mySelection[0] || option.code === rewardOffer.mySelection[1];
        input.disabled = Boolean(rewardOffer.mySelection);
        input.addEventListener('change', () => {
            if (input.checked) selectedRewardCodes.add(option.code);
            else selectedRewardCodes.delete(option.code);
            updateSubmitButton();
        });
        append(label, [input, node('span', statLabels[option.code] + ' +' + option.amount)]);
        append(panel, [label]);
    }
    updateSubmitButton();
    append(panel, [save]);
    return panel;
}

function roundLog(lastRound, players, monster) {
    const panel = node('section', undefined, 'panel');
    const names = { monster };
    for (const player of players) names[player.userId] = player.nickname;
    const eventList = node('ul', undefined, 'events');
    const type = { DAMAGE: '피해', COUNTER: '반격 피해', HEAL: '회복' };
    for (const event of lastRound.result.events) append(eventList, [node('li',
        names[event.sourceId] + ' → ' + names[event.targetId] + ' · ' + type[event.type] + ' ' + event.amount)]);
    append(panel, [node('h2', '라운드 ' + lastRound.roundNumber + ' 결과'), eventList]);
    return panel;
}

function showRecords(mode) {
    screen = 'records';
    recordMode = mode;
    recordPage = 1;
    clearView();
    loop();
}

// 선택한 전적·랭킹 탭의 결과를 페이지 단위로 표시합니다.
async function records(serial) {
    const recordList = await request(prefixes[recordMode] + '?page=' + recordPage);
    if (serial !== generation || lastSignature === JSON.stringify(recordList)) return;
    lastSignature = JSON.stringify(recordList);
    const panel = node('section', undefined, 'panel');
    const nav = node('div', undefined, 'actions');
    for (const [mode, text] of [['me', '내 전적'], ['all', '전체 전적'], ['rankings', '전체 랭킹'], ['myRanks', '내 랭킹']])
        append(nav, [button(text, () => showRecords(mode), mode !== recordMode)]);
    append(panel, [node('h1', '전투기록'), nav]);

    for (const record of recordList.items) {
        const card = node('article');
        append(card, [node('h3', (record.rank ? record.rank + '위 · ' : '') + record.score + '점'),
            node('p', record.participants.map(member => member.nickname).join(' · ') + ' · ' + record.reachedFloor +
                '층 도달 · ' + record.clearedFloors + '층 클리어', 'muted')]);
        append(panel, [card]);
    }
    if (!recordList.items.length) append(panel, [node('p', '전투기록이 없습니다.', 'muted')]);
    const previous = button('이전', () => { recordPage = recordList.page - 1; loop(); }, true);
    const next = button('다음', () => { recordPage = recordList.page + 1; loop(); }, true);
    previous.disabled = recordList.page <= 1;
    next.disabled = recordList.page * recordList.limit >= recordList.total;
    append(panel, [previous, next]);
    render([panel]);
}

$('#rename').addEventListener('click', () => command(async () => {
    const nickname = prompt('새 닉네임을 입력하세요. (1~40자)', $('#identity').textContent);
    if (nickname === null) return;
    const profile = await request('/auth/update', { nickname });
    $('#identity').textContent = profile.nickname;
}));

// 로그아웃은 서버에서 활동 이탈과 세션 폐기가 끝난 뒤 화면에 반영합니다.
$('#logout').addEventListener('click', () => command(async () => {
    if (activityId && renderedPhase !== 'FINISHED' &&
        !confirm('로그아웃하면 대기방에서 나가거나 파티의 탐험이 종료됩니다. 계속할까요?')) return;
    await request('/auth/logout', {});
    showAccount(null);
    selectActivity(null);
}));
$('#nav-play').addEventListener('click', () => { screen = 'play'; clearView(); loop(); });
$('#nav-records').addEventListener('click', () => showRecords('me'));

const messages = {
    config: '서버의 카카오 로그인 설정을 확인하세요.',
    state: '로그인 상태가 만료되었습니다. 카카오로 다시 로그인하세요.',
    failed: '카카오 로그인에 실패했습니다. 앱 설정을 확인하고 다시 시도하세요.',
    cancelled: '카카오 로그인을 취소했습니다.'
};
const page = new URL(location.href);
const login = page.searchParams.get('login');
if (typeof messages[login] === 'string') {
    page.searchParams.delete('login');
    history.replaceState(null, '', page.pathname + page.search + page.hash);
    notice(messages[login], login !== 'cancelled');
}
enter();
