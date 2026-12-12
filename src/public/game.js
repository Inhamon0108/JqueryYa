'use strict';

// 인증과 탐험 화면은 같은 API 응답을 사용합니다.
const $ = selector => document.querySelector(selector);
const view = $('#view');
const auth = $('#auth');
const game = $('#game');
const labels = { ATTACK: '공격', DEFEND: '방어', COUNTER: '반격', HEAL: '회복',
    MAX_HP: '최대 HP', DEFENSE: '방어력', COUNTER_CHANCE: '반격 확률' };
const statLabels = { ...labels, ATTACK: '공격력', HEAL: '회복력' };
const statuses = { WAITING: '대기방', ROOM_SELECTION: '방 선택', IN_BATTLE: '전투',
    REWARD_SELECTION: '보상 선택', FINISHED: '탐험 종료' };
const reasons = { DEFEAT: '패배', PLAYER_LEFT: '참가자 이탈', DISCONNECTED: '연결 종료' };
const prefixes = { all: '/records', me: '/records/me', rankings: '/records/rankings', myRanks: '/records/rankings/me' };
let activityId, version = -1, poll, generation = 0, refresh, busy = false, screen = 'play';
let currentUserId = null, authRevision = 0;
let lastSignature = '', renderedPhase = '', recordMode = 'me', recordPage = 1;
const selected = new Set();

// 화면은 서버가 확인한 계정 정보를 표시합니다.
function showAccount(account) {
    currentUserId = account?.userId ?? null;
    const signedIn = Boolean(currentUserId);
    auth.hidden = signedIn;
    game.hidden = !signedIn;
    $('#logout').hidden = !signedIn;
    $('#identity').textContent = account?.nickname ?? '';
}

function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (className) element.className = className;
    return element;
}

function notice(message, error = false) {
    const element = $('#notice');
    element.textContent = message || '';
    element.hidden = !message;
    element.classList.toggle('error', error);
}

async function raw(path, body) {
    const headers = {};
    if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
        headers['X-AIAIA-Request'] = '1';
    }
    const res = await fetch('/api' + path, { method: body === undefined ? 'GET' : 'POST',
        credentials: 'same-origin', headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const result = await res.json();

    if (!res.ok) throw Object.assign(Error(result.error.message), { status: res.status });
    return result.data;
}

// 동시에 여러 요청이 만료되면 브라우저 세션 갱신을 공유합니다.
async function request(path, body) {
    const started = authRevision;
    try {
        return await raw(path, body);
    } catch (err) {
        if (err.status !== 401) throw err;

        if (started === authRevision) {
            refresh ??= raw('/auth/refresh', {})
                .then(() => { authRevision++; })
                .finally(() => { refresh = null; });

            try {
                await refresh;
            } catch (failure) {
                if (failure.status !== 401) throw failure;
                if (!currentUserId) throw err;
            }
        }

        try {
            return await raw(path, body);
        } catch (failure) {
            if (failure.status === 401 && currentUserId) {
                pause();
                showAccount(null);
                selectActivity(null);
                notice('로그인 세션이 만료되었습니다.', true);
            }
            throw failure;
        }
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
    view.replaceChildren();
}

function selectActivity(id) {
    activityId = id;
    version = -1;
    renderedPhase = '';
    selected.clear();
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
    if (!currentUserId || !['play', 'records'].includes(screen)) return;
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
        if (activityId && [403, 404, 410].includes(err.status)) {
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
    const data = await request('/lobbies');
    if (serial !== generation || lastSignature === JSON.stringify(data)) return;
    lastSignature = JSON.stringify(data);
    const section = node('section', undefined, 'panel');
    const form = node('form');
    const input = node('input');
    input.placeholder = '대기방 이름';
    input.setAttribute('aria-label', '대기방 이름');
    input.maxLength = 40;

    const create = node('button', '대기방 만들기');
    form.append(input, create);
    form.addEventListener('submit', event => {
        event.preventDefault();
        command(async () => {
            const row = await request('/lobbies', input.value.trim() ? { name: input.value } : {});
            selectActivity(row.activityId);
        });
    });
    section.append(node('h1', '대기방'), form);
    const cards = node('div', undefined, 'cards');

    for (const row of data.items) {
        const card = node('article');
        card.append(node('h3', row.name), node('p', '참가자 ' + row.playerCount + '/2', 'muted'),
            button('참가', () => command(async () => {
                await request('/lobbies/' + row.activityId + '/join', {});
                selectActivity(row.activityId);
            })));
        cards.append(card);
    }
    if (!data.items.length) cards.append(node('p', '참가 가능한 대기방이 없습니다.', 'muted'));
    view.replaceChildren(section, cards);
}

function fighters(rows, monster) {
    const cards = node('div', undefined, 'cards');

    for (const row of [...rows, ...(monster ? [monster] : [])]) {
        const card = node('article');
        const title = row.name || row.nickname || row.userId;
        card.append(node('h3', title + (row.isHost ? ' · 방장' : '')));

        if (row.hp != null) {
            const hp = node('progress');
            hp.max = row.maxHp;
            hp.value = row.hp;
            hp.setAttribute('aria-label', title + ' HP');
            card.append(node('p', 'HP ' + row.hp + '/' + row.maxHp), hp,
                node('small', '공격 ' + row.attack + ' · 방어 ' + row.defense + ' · 회복 ' + row.heal +
                    ' · 반격 ' + row.counterChance + '%', 'muted'));
        }
        cards.append(card);
    }
    return cards;
}

// 서버의 활동 단계에 맞춰 대기방, 맵, 전투, 보상 또는 종료 화면을 그립니다.
async function activity(serial) {
    const path = '/activities/' + activityId;
    const state = await request(path);
    if (serial !== generation || state.version < version) return;

    let data, battle, log;
    if (state.status === 'ROOM_SELECTION') data = await request(path + '/map');
    if (state.status === 'REWARD_SELECTION') data = await request(path + '/rewards');
    if (['IN_BATTLE', 'REWARD_SELECTION'].includes(state.status)) {
        battle = await request('/battles/' + state.currentBattleId);
        const last = battle.status === 'ACTIVE' ? battle.roundNumber - 1 : battle.roundNumber;
        if (last) log = await request('/battles/' + state.currentBattleId + '/rounds/' + last);
    }
    if (serial !== generation || state.version < version || (battle && battle.version !== state.version)) return;
    if (data?.floor && data.floor !== state.floor) return;
    if (state.version === version && renderedPhase === state.status && view.childElementCount) return;
    version = state.version;
    renderedPhase = state.status;

    const panel = node('section', undefined, 'panel');
    panel.append(node('h1', statuses[state.status]), node('p', state.name + ' · 탐험 #' + activityId +
        ' · ' + (state.floor ? state.floor + '층 · ' : '') + state.score + '점', 'muted'));
    const host = currentUserId === state.hostId;
    const controls = node('div', undefined, 'actions');

    if (state.status === 'FINISHED') {
        panel.append(node('p', (reasons[state.endReason] || state.endReason) + ' · 클리어 ' + state.clearedFloors + '층'));
        controls.append(button('대기방으로', () => { selectActivity(null); loop(); }),
            button('내 전투기록', () => showRecords('me'), true));
    } else {
        const lobbyPath = '/lobbies/' + activityId;
        controls.append(button('나가기', () => command(async () => {
            const leavePath = state.status === 'WAITING' ? lobbyPath : path;
            const result = await request(leavePath + '/leave', {});
            if (result.result !== 'FINISHED') selectActivity(null);
        }), true));

        if (state.status === 'WAITING' && host)
            controls.append(button('게임 시작', () => command(() => request(lobbyPath + '/start', {}))));
    }

    panel.append(controls);
    const sections = [panel, fighters(state.players, state.status === 'IN_BATTLE' ? battle.monster : null)];
    if (state.status === 'ROOM_SELECTION') sections.push(rooms(path, data, host));
    if (state.status === 'IN_BATTLE') sections.push(battleActions(battle));
    if (state.status === 'REWARD_SELECTION') sections.push(reward(path, data));
    if (log) sections.push(roundLog(log, state.players, battle.monster.name));
    view.replaceChildren(...sections);
}

function rooms(path, data, host) {
    selected.clear();
    const panel = node('section', undefined, 'panel');
    const choices = node('div', undefined, 'actions');
    panel.append(node('h2', host ? '다음 탐험 방 선택' : '방장의 선택을 기다리는 중'));

    for (const room of data.rooms) {
        const control = button('탐험 방 ' + room.index, () => command(() =>
            request(path + '/rooms/select', { floor: data.floor, roomId: room.roomId })));
        control.disabled = !host;
        choices.append(control);
    }

    panel.append(choices);
    return panel;
}

// 서버가 허용한 행동을 표시하고 제출한 뒤에는 대기 상태를 보여줍니다.
function battleActions(battle) {
    const panel = node('section', undefined, 'panel');
    panel.append(node('h2', '라운드 ' + battle.roundNumber));
    panel.append(node('p', battle.myAction ? labels[battle.myAction] + ' 제출 완료 · 대기 중' :
        '행동 제출 ' + battle.submittedCount + '/' + battle.requiredCount));
    const list = node('div', undefined, 'actions');

    for (const action of ['ATTACK', 'DEFEND', 'COUNTER', 'HEAL']) {
        const control = button(labels[action], () => command(() =>
            request('/battles/' + battle.battleId + '/actions', { roundNumber: battle.roundNumber, action })));
        control.disabled = !battle.availableActions.includes(action);
        list.append(control);
    }
    panel.append(list);
    return panel;
}

// 필요한 개수를 선택했을 때만 개인 보상 제출을 활성화합니다.
function reward(path, data) {
    const panel = node('section', undefined, 'panel');
    panel.append(node('h2', '보상 ' + data.pickCount + '개 선택'),
        node('p', '선택 완료 ' + data.submittedCount + '/' + data.requiredCount, 'muted'));
    const save = button('보상 제출', () => command(() =>
        request(path + '/rewards/select', { floor: data.floor, choices: [...selected] })));
    const update = () => { save.disabled = Boolean(data.mySelection) || selected.size !== data.pickCount; };

    for (const item of data.options) {
        const label = node('label', undefined, 'choice');
        const input = node('input');
        input.type = 'checkbox';
        input.checked = (data.mySelection || [...selected]).includes(item.code);
        input.disabled = Boolean(data.mySelection);
        input.addEventListener('change', () => {
            if (input.checked) selected.add(item.code);
            else selected.delete(item.code);
            update();
        });
        label.append(input, node('span', statLabels[item.code] + ' +' + item.amount));
        panel.append(label);
    }
    update();
    panel.append(save);
    return panel;
}

function roundLog(log, players, monster) {
    const panel = node('section', undefined, 'panel');
    const names = new Map(players.map(row => [row.userId, row.nickname]));
    names.set('monster', monster);
    const list = node('ul', undefined, 'events');
    const type = { DAMAGE: '피해', COUNTER: '반격 피해', HEAL: '회복' };
    for (const event of log.result.events) list.append(node('li',
        names.get(event.sourceId) + ' → ' + names.get(event.targetId) + ' · ' + type[event.type] + ' ' + event.amount));
    panel.append(node('h2', '라운드 ' + log.roundNumber + ' 결과'), list);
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
    const data = await request(prefixes[recordMode] + '?page=' + recordPage);
    if (serial !== generation || lastSignature === JSON.stringify(data)) return;
    lastSignature = JSON.stringify(data);
    const panel = node('section', undefined, 'panel');
    const nav = node('div', undefined, 'actions');
    for (const [mode, text] of [['me', '내 전적'], ['all', '전체 전적'], ['rankings', '전체 랭킹'], ['myRanks', '내 랭킹']])
        nav.append(button(text, () => showRecords(mode), mode !== recordMode));
    panel.append(node('h1', '전투기록'), nav);

    for (const row of data.items) {
        const card = node('article');
        card.append(node('h3', (row.rank ? row.rank + '위 · ' : '') + row.score + '점'),
            node('p', row.participants.map(member => member.nickname).join(' · ') + ' · ' + row.reachedFloor +
                '층 도달 · ' + row.clearedFloors + '층 클리어', 'muted'));
        panel.append(card);
    }
    if (!data.items.length) panel.append(node('p', '전투기록이 없습니다.', 'muted'));
    const previous = button('이전', () => { recordPage--; loop(); }, true);
    const next = button('다음', () => { recordPage++; loop(); }, true);
    previous.disabled = data.page <= 1;
    next.disabled = data.page * data.limit >= data.total;
    panel.append(previous, next);
    view.replaceChildren(panel);
}

// 로그아웃은 서버에서 활동 이탈과 세션 폐기가 끝난 뒤 화면에 반영합니다.
$('#logout').addEventListener('click', () => command(async () => {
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
    blocked: '사용할 수 없는 게임 계정입니다.',
    cancelled: '카카오 로그인을 취소했습니다.'
};
const page = new URL(location.href);
const login = page.searchParams.get('login');
if (Object.hasOwn(messages, login)) {
    page.searchParams.delete('login');
    history.replaceState(null, '', page.pathname + page.search + page.hash);
    notice(messages[login], login !== 'cancelled');
}
enter();
