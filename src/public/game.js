'use strict';

const $ = selector => document.querySelector(selector);
const view = $('#view');
const auth = $('#auth');
const game = $('#game');
const labels = { ATTACK: '공격', DEFEND: '방어', COUNTER: '반격', HEAL: '회복' };
const statLabels = { MAX_HP: '최대 HP', DEFENSE: '방어력', COUNTER_CHANCE: '반격 확률', ATTACK: '공격력', HEAL: '회복력' };
const reasons = { DEFEAT: '패배', PLAYER_LEFT: '참가자 이탈', DISCONNECTED: '연결 종료' };
const prefixes = { all: '/records', me: '/records/me', rankings: '/records/rankings', myRanks: '/records/rankings/me' };
let activityId, version = -1, poll, generation = 0, busy = false, screen = 'play';
let currentUserId = null;
let lastSignature = '', renderedPhase = '', recordMode = 'me', recordPage = 1;
const selectedRewardCodes = new Set();
let rewardFloor = 0;
let selectedAction = '';
let shownRound = '';
let previousHp = {};
let lobbyPageNumber = 1;
let lobbyName = '';

// 화면은 서버가 확인한 계정 정보를 표시합니다.
function showAccount(account) {
    currentUserId = account ? account.userId : null;
    const signedIn = Boolean(currentUserId);
    $('#loading').hidden = true;
    $('#menu').hidden = !signedIn;
    $('#rename').hidden = !signedIn;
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
    const focusKey = document.activeElement.dataset.key;
    const cursor = document.activeElement.selectionStart;
    view.innerHTML = '';
    append(view, sections);
    if (focusKey) {
        for (const control of view.querySelectorAll('[data-key]')) {
            if (control.dataset.key === focusKey) {
                control.focus({ preventScroll: true });
                if (cursor != null) control.setSelectionRange(cursor, cursor);
            }
        }
    }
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
    control.dataset.key = text;
    control.addEventListener('click', onClick);
    return control;
}

function clearView() {
    lastSignature = '';
    view.className = '';
    view.innerHTML = '';
}

function selectActivity(id) {
    activityId = id;
    version = -1;
    renderedPhase = '';
    selectedRewardCodes.clear();
    rewardFloor = 0;
    shownRound = '';
    previousHp = {};
    lobbyPageNumber = 1;
    clearView();
}

async function command(work) {
    if (busy) return;
    busy = true;
    view.setAttribute('aria-busy', 'true');
    notice();
    pause();

    try {
        await work();
    } catch (err) {
        notice(err.message, true);
    } finally {
        busy = false;
        view.setAttribute('aria-busy', 'false');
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
    $('#nav-play').setAttribute('aria-pressed', screen === 'play');
    $('#nav-records').setAttribute('aria-pressed', screen === 'records');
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

function pagination(page, changePage) {
    const pages = node('div', null, 'pages');
    const previous = button('이전', () => changePage(page.page - 1), true);
    const next = button('다음', () => changePage(page.page + 1), true);
    previous.disabled = page.page <= 1;
    next.disabled = page.page * page.limit >= page.total;
    append(pages, [previous, node('span', page.page), next]);
    return pages;
}

async function lobbies(serial) {
    const page = await request('/lobbies?page=' + lobbyPageNumber);
    if (serial !== generation || lastSignature === JSON.stringify(page)) return;
    if (!page.items.length && lobbyPageNumber > 1) {
        lobbyPageNumber--;
        return loop();
    }
    lastSignature = JSON.stringify(page);
    const section = node('section', null, 'lobby');
    const form = node('form');
    const input = node('input');
    input.placeholder = '대기방 이름 (선택)';
    input.setAttribute('aria-label', '대기방 이름');
    input.dataset.key = 'lobbyName';
    input.value = lobbyName;
    input.maxLength = 40;
    // 목록이 갱신돼도 작성 중인 방 이름은 유지합니다.
    input.addEventListener('input', () => { lobbyName = input.value; });
    append(form, [input, node('button', '방 만들기')]);
    form.addEventListener('submit', event => {
        event.preventDefault();
        command(async () => {
            const lobby = await request('/lobbies', lobbyName.trim() ? { name: lobbyName } : {});
            lobbyName = '';
            selectActivity(lobby.activityId);
        });
    });
    append(section, [node('h1', '대기방'), node('p', '방을 만들면 혼자 시작하거나 동료 한 명을 기다릴 수 있어요.'), form,
        node('h2', '참가 가능한 방 · ' + page.total)]);
    for (const lobby of page.items) {
        const row = node('div', null, 'line');
        const join = button('참가', () => command(async () => {
            await request('/lobbies/' + lobby.activityId + '/join', {});
            selectActivity(lobby.activityId);
        }), true);
        join.dataset.key = 'join' + lobby.activityId;
        join.setAttribute('aria-label', lobby.name + ' 참가');
        append(row, [node('strong', lobby.name), node('span', lobby.playerCount + ' / ' + lobby.maxPlayers + '명'), join]);
        section.appendChild(row);
    }
    if (!page.items.length) section.appendChild(node('p', '아직 열린 방이 없습니다.', 'empty'));
    if (page.total > page.limit) section.appendChild(pagination(page, number => { lobbyPageNumber = number; loop(); }));
    render([section]);
}

function fighterView(fighter, events, actions) {
    const enemy = Boolean(fighter.monsterId);
    const id = enemy ? 'monster' : String(fighter.userId);
    const title = enemy ? fighter.name : fighter.nickname || id;
    const panel = node('div', null, enemy ? 'enemy' : 'player');
    if (!enemy) {
        const portrait = node('img');
        portrait.src = '/assets/hero.png';
        portrait.alt = '';
        panel.appendChild(portrait);
    }
    const heading = node('div', null, 'line');
    append(heading, [node('strong', title + (fighter.isHost ? ' · 방장' : ''))]);
    panel.appendChild(heading);
    if (fighter.hp == null) return panel;
    heading.appendChild(node('span', fighter.hp + ' / ' + fighter.maxHp + ' HP'));
    const bar = node('div', null, 'health');
    const fill = node('div');
    const startHp = previousHp[id] == null ? fighter.hp : previousHp[id];
    fill.style.width = 100 * startHp / fighter.maxHp + '%';
    bar.appendChild(fill);
    requestAnimationFrame(() => requestAnimationFrame(() => {
        fill.style.width = 100 * fighter.hp / fighter.maxHp + '%';
    }));
    previousHp[id] = fighter.hp;
    append(panel, [bar, node('small', '공격 ' + fighter.attack + ' · 방어 ' + fighter.defense +
        ' · 회복 ' + fighter.heal + ' · 반격 ' + fighter.counterChance + '%')]);
    if (actions[id] === 'DEFEND') panel.appendChild(node('b', '방어', 'float DEFENSE'));
    for (const event of events) {
        if (String(event.targetId) === id && event.type !== 'HEAL') panel.classList.add('hit');
    }
    return panel;
}

// 화면 효과는 판정이 끝난 라운드만 사용합니다. 피해량과 행동 순서는 서버가 결정합니다.
function battlefield(players, monster, events, actions) {
    const hall = node('div', null, 'hall');
    hall.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 4; i++) hall.appendChild(node('span', null, 'torch'));
    for (const fighter of players.concat(monster)) {
        const enemy = Boolean(fighter.monsterId);
        const id = enemy ? 'monster' : String(fighter.userId);
        const actor = node('div', null, enemy ? 'actor monster' : 'actor hero');
        const sprite = node('img');
        sprite.alt = '';
        sprite.src = '/assets/' + (enemy ? fighter.monsterId : 'hero') + '.png';
        actor.appendChild(sprite);
        if (actions[id] === 'DEFEND') actor.classList.add('act-DEFEND');
        let delay = 0;
        for (const event of events) {
            const source = String(event.sourceId) === id;
            const target = String(event.targetId) === id;
            if (source) {
                if (event.type === 'COUNTER') actor.classList.add('riposte');
                else if (event.type === 'HEAL') actor.classList.add('act-HEAL');
                else actor.classList.add('act-ATTACK');
                actor.style.animationDelay = delay + 'ms';
            }
            delay += 200;
            if (!target) continue;
            const healing = event.type === 'HEAL';
            if (!healing) {
                actor.classList.add('hurt');
                sprite.style.animationDelay = delay + 'ms';
                const impact = node('span', null, 'impact');
                impact.style.animationDelay = delay + 'ms';
                actor.appendChild(impact);
            }
            const amount = node('b', (healing ? '+' : '−') + event.amount, 'float ' + event.type);
            amount.style.animationDelay = delay + 'ms';
            actor.appendChild(amount);
        }
        if (!fighter.hp) actor.classList.add('fallen');
        hall.appendChild(actor);
    }
    // 마지막 타격이 보인 뒤에 보상 카드를 엽니다.
    if (!monster.hp) hall.style.animationDelay = (events.length * 200 + 120) + 'ms';
    return hall;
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
    const changedPhase = renderedPhase !== state.status;
    version = state.version;
    renderedPhase = state.status;
    const panel = node('section', null, 'summary');
    const host = currentUserId === state.hostId;
    const title = state.status === 'WAITING' ? state.name : '지하 ' + state.floor + '층';
    append(panel, [node('h1', title), node('span', state.status === 'WAITING'
        ? state.players.length + ' / 2명' : state.score + '점')]);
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
    const sections = [panel];
    view.className = 'dungeon ' + state.status;
    const party = node('div', null, 'party');
    // 제출 상태만 바뀐 응답에는 직전 라운드의 피해 효과를 다시 재생하지 않습니다.
    const roundKey = lastRound ? battle.battleId + ':' + lastRound.roundNumber : '';
    const fresh = roundKey && roundKey !== shownRound;
    const events = fresh ? lastRound.result.events : [];
    const actions = fresh ? lastRound.result.actions : {};
    // 동료가 먼저 제출해도 같은 라운드에서 고른 행동은 유지합니다.
    if (changedPhase || fresh || (battle && battle.myAction)) selectedAction = '';
    if (fresh) {
        shownRound = roundKey;
        actions.monster = lastRound.result.monsterAction;
    }
    for (const player of state.players) party.appendChild(fighterView(player, events, actions));
    if (state.status === 'IN_BATTLE') {
        if (changedPhase) delete previousHp.monster;
        const enemy = fighterView(battle.monster, events, actions);
        if (changedPhase) enemy.classList.add('arrive');
        sections.push(battlefield(state.players, battle.monster, events, actions), enemy);
    }
    if (state.status === 'REWARD_SELECTION') {
        if (fresh && changedPhase) {
            const defeated = battlefield(state.players, battle.monster, events, actions);
            defeated.classList.add('defeated');
            sections.push(defeated);
        }
        const rewards = reward(path, rewardOffer, changedPhase);
        if (fresh) rewards.style.setProperty('--reveal', (events.length * 200 + 420) + 'ms');
        sections.push(rewards);
    }
    if (floorMap) {
        const { map, guide } = rooms(path, floorMap, host);
        sections.push(map, party, guide);
    } else sections.push(party);
    if (state.status === 'WAITING') sections.push(node('p', host ? '혼자서도 시작할 수 있어요.' : '방장이 게임을 시작하면 탐험에 참가합니다.'));
    if (state.status === 'IN_BATTLE') sections.push(battleActions(battle));
    if (lastRound) sections.push(roundLog(lastRound, state.players, battle.monster.name));
    render(sections);
    if (changedPhase && screen === 'play') {
        view.focus();
        window.scrollTo(0, 0);
    }
}

function rooms(path, floorMap, host) {
    const map = node('section', null, 'roadmap');
    const floor = floorMap.floor;
    const first = floor - (floor - 1) % 5;
    const heading = node('h2', '던전 탐험');
    map.appendChild(heading);

    // 다음 층은 아직 서버가 방을 만들지 않았으므로 도달 여부만 그립니다.
    for (let level = first + 4; level >= first; level--) {
        const row = node('div', null, 'level');
        const label = node('strong', '지하 ' + level + '층');
        if (level === floor) {
            row.classList.add('current');
            label.setAttribute('aria-current', 'step');
            const choices = node('div', null, 'doors');
            for (const room of floorMap.rooms) {
                const door = button('방 ' + room.index, () => command(() =>
                    request(path + '/rooms/select', { floor, roomId: room.roomId })));
                door.disabled = !host;
                choices.appendChild(door);
            }
            append(row, [choices, label]);
        } else {
            row.classList.add(level < floor ? 'cleared' : 'locked');
            label.textContent += level < floor ? '  ✓' : '';
            label.setAttribute('aria-label', label.textContent + (level < floor ? ' 통과' : ' 잠김'));
            row.appendChild(label);
        }
        map.appendChild(row);
    }
    const guide = node('div', null, 'guide');
    append(guide, [node('h2', host ? '진입할 방 선택' : '방장의 선택을 기다리는 중'),
        node('p', host ? '지도에서 이번 층의 방을 하나 고르세요.' : '방장이 방을 고르면 함께 전투를 시작합니다.')]);
    const special = first + 4;
    guide.appendChild(node('p', '지하 ' + special + '층 · 몬스터 능력치 ' +
        (special % 10 === 0 ? 3 : 2) + '배 · 보상 2개', 'special'));
    return { map, guide };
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
    const actionButtons = node('div', null, 'moves');
    const submit = node('button', '행동을 선택하세요', 'confirm');
    submit.disabled = true;

    function chooseAction(action) {
        selectedAction = action;
        for (const move of actionButtons.children) {
            move.setAttribute('aria-pressed', move.dataset.action === action);
        }
        submit.disabled = false;
        submit.textContent = labels[action] + ' 제출';
    }

    for (const action of battle.availableActions) {
        const control = button(labels[action], () => chooseAction(action));
        control.dataset.action = action;
        control.setAttribute('aria-pressed', 'false');
        control.classList.add(action);
        actionButtons.appendChild(control);
    }
    if (battle.availableActions.includes(selectedAction)) chooseAction(selectedAction);
    submit.addEventListener('click', () => command(() =>
        request('/battles/' + battle.battleId + '/actions', { roundNumber: battle.roundNumber, action: selectedAction })));
    panel.classList.add('battle');
    if (battle.availableActions.length) append(panel, [actionButtons, submit]);
    return panel;
}

const effects = {
    ATTACK: '공격 시 더 큰 피해를 줍니다.',
    MAX_HP: '최대 체력이 늘어납니다. 현재 체력은 그대로입니다.',
    DEFENSE: '공격으로 받는 피해를 줄입니다.',
    HEAL: '회복 행동으로 더 많은 체력을 회복합니다.',
    COUNTER_CHANCE: '반격에 성공할 확률이 높아집니다.'
};

function reward(path, offer, entering) {
    if (rewardFloor !== offer.floor || offer.mySelection) {
        selectedRewardCodes.clear();
        rewardFloor = offer.floor;
        if (offer.mySelection) {
            for (const code of offer.mySelection) selectedRewardCodes.add(code);
        }
    }
    const panel = node('section', null, entering ? 'rewards entering' : 'rewards');
    const cards = node('div', null, 'deck');
    const count = node('p');
    count.setAttribute('aria-live', 'polite');
    const save = button('보상 확정', () => command(async () => {
        const choices = [];
        for (const code of selectedRewardCodes) choices.push(code);
        const progress = await request(path + '/rewards/select', { floor: offer.floor, choices });
        if (progress.floor > offer.floor) {
            save.disabled = true;
            save.textContent = '다음 층으로 이동 중…';
            for (const card of cards.children) card.disabled = true;
            panel.classList.add('claimed');
        }
    }));
    save.className = 'confirm';
    function updateSelection() {
        for (const card of cards.children) {
            const checked = selectedRewardCodes.has(card.dataset.key);
            card.setAttribute('aria-pressed', checked);
            card.disabled = Boolean(offer.mySelection);
        }
        save.disabled = Boolean(offer.mySelection) || selectedRewardCodes.size !== offer.pickCount;
        count.textContent = '획득할 보상을 선택하세요.  ' + selectedRewardCodes.size + ' / ' + offer.pickCount;
        if (offer.mySelection) {
            count.textContent = '동료의 보상 선택을 기다리는 중 · ' + offer.submittedCount + ' / ' + offer.requiredCount;
            save.textContent = '선택 완료';
        }
    }
    for (const option of offer.options) {
        const code = option.code;
        const card = button('', () => {
            if (selectedRewardCodes.has(code)) selectedRewardCodes.delete(code);
            else {
                if (offer.pickCount === 1) selectedRewardCodes.clear();
                if (selectedRewardCodes.size === offer.pickCount) {
                    count.textContent = '선택한 보상을 하나 해제한 뒤 바꿀 수 있어요.';
                    return;
                }
                selectedRewardCodes.add(code);
            }
            updateSelection();
        });
        card.dataset.key = code;
        card.className = 'reward ' + code;
        const amount = '+' + option.amount + (code === 'COUNTER_CHANCE' ? '%p' : '');
        append(card, [node('span', null, 'art'), node('strong', statLabels[code] + ' ' + amount), node('small', effects[code])]);
        cards.appendChild(card);
    }
    append(panel, [node('h2', '전투 승리'), count, cards, save]);
    updateSelection();
    return panel;
}

function roundLog(lastRound, players, monster) {
    const panel = node('section', undefined, 'panel round-log');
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

    const table = node('table');
    const heading = node('tr');
    const ranking = recordMode === 'rankings' || recordMode === 'myRanks';
    if (ranking) heading.appendChild(node('th', '순위'));
    append(heading, [node('th', '참가자'), node('th', '도달 층'), node('th', '점수')]);
    table.appendChild(heading);
    for (const record of recordList.items) {
        const row = node('tr');
        if (ranking) row.appendChild(node('td', record.rank + '위'));
        for (const player of record.participants) {
            if (player.userId === currentUserId) row.className = 'mine';
        }
        append(row, [node('td', record.participants.map(member => member.nickname).join(' · ')),
            node('td', record.reachedFloor + '층'), node('td', record.score + '점')]);
        table.appendChild(row);
    }
    if (recordList.items.length) panel.appendChild(table);
    else panel.appendChild(node('p', '전투 기록이 없습니다.', 'empty'));
    if (recordList.total > recordList.limit) panel.appendChild(pagination(recordList, number => { recordPage = number; loop(); }));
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
