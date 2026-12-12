/* AI 비서실 대시보드 — 로그인 게이트 · 비서실 지시 · 에이전트 채팅방 */
(() => {
  'use strict';

  const CFG = window.AI_OFFICE_CONFIG || {};
  const RELAY_URL = String(CFG.RELAY_URL || '').trim().replace(/\/+$/, '');
  const CLIENT_ID = String(CFG.GOOGLE_CLIENT_ID || '').trim();

  const SESSION_KEY = 'aiOffice.session';
  const TARGET_KEY = 'aiOffice.target';
  const MODE_KEY = 'aiOffice.mode';
  const TURNS_KEY = 'aiOffice.turns';

  const ORDER_POLL_MS = 25000;
  const FEED_POLL_MS = 28000;
  const TURN_CHOICES = [4, 6, 8];

  const TARGET_LABEL = { pickle: '피클 AI', muse: '메타 뮤즈' };
  const AGENT_OF_SOURCE = { pickle: 'pickle', web: 'muse', 'agent-room': 'muse' };
  const NAME_OF_AGENT = { pickle: '피클 AI', muse: '메타 뮤즈' };

  const $ = (selector) => document.querySelector(selector);

  const nodes = {
    loginView: $('#loginView'),
    appView: $('#appView'),
    who: $('#who'),
    whoEmail: $('#whoEmail'),
    signOutBtn: $('#signOutBtn'),
    previewBanner: $('#previewBanner'),
    gsiSlot: $('#gsiButton'),
    googleFallbackBtn: $('#googleFallbackBtn'),
    loginNote: $('#loginNote'),
    tabs: Array.from(document.querySelectorAll('.tab')),
    statusDot: $('#statusDot'),
    statusText: $('#statusText'),
    panelOrder: $('#panelOrder'),
    panelChat: $('#panelChat'),
    targetChips: $('#targetChips'),
    targetHint: $('#targetHint'),
    orderEmpty: $('#orderEmpty'),
    orderItems: $('#orderItems'),
    orderForm: $('#orderForm'),
    orderInput: $('#orderInput'),
    orderSendBtn: $('#orderSendBtn'),
    chatEmpty: $('#chatEmpty'),
    chatMessages: $('#chatMessages'),
    chatForm: $('#chatForm'),
    chatInput: $('#chatInput'),
    chatSendBtn: $('#chatSendBtn'),
    modeToggle: $('#modeToggle'),
    turnsPills: $('#turnsPills'),
    chatHint: $('#chatHint'),
    chatScroll: $('#chatScroll'),
    tidyBtn: $('#tidyBtn'),
    undoBtn: $('#undoBtn'),
    toast: $('#toast'),
  };

  const state = {
    tab: 'order',
    target: readStore(TARGET_KEY) === 'muse' ? 'muse' : 'pickle',
    mode: readStore(MODE_KEY) === 'meeting' ? 'meeting' : 'single',
    turns: TURN_CHOICES.includes(Number(readStore(TURNS_KEY))) ? Number(readStore(TURNS_KEY)) : 4,
    orders: [],
    orderTimer: null,
    feedTimer: null,
    feed: [],
    lastSync: null,
    preview: false,
    tidy: false,
    sending: false,
  };

  // ---------------------------------------------------------------- storage

  function readStore(key) {
    try {
      return sessionStorage.getItem(key);
    } catch (error) {
      return null;
    }
  }

  function writeStore(key, value) {
    try {
      sessionStorage.setItem(key, value);
    } catch (error) {
      /* 사파리 프라이빗 모드 등 — 저장 실패는 무시 */
    }
  }

  function clearStore(key) {
    try {
      sessionStorage.removeItem(key);
    } catch (error) {
      /* ignore */
    }
  }

  function readSession() {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (error) {
      return null;
    }
  }

  function saveSession(session) {
    writeStore(SESSION_KEY, JSON.stringify(session));
  }

  function sessionIsValid(session) {
    return Boolean(session && session.token && session.expiresAtMs && session.expiresAtMs > Date.now() + 5000);
  }

  // ---------------------------------------------------------------- utils

  function fmtTime(iso) {
    if (!iso) return '';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
  }

  function makeEl(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  let toastTimer = null;
  function toast(message) {
    nodes.toast.textContent = message;
    nodes.toast.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      nodes.toast.hidden = true;
    }, 3200);
  }

  function setStatus(kind, text) {
    nodes.statusDot.className = 'status-dot' + (kind ? ` is-${kind}` : '');
    nodes.statusText.textContent = text;
  }

  function autosize(textarea) {
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight || 44, 120)}px`;
  }

  function scrollToBottom() {
    window.requestAnimationFrame(() => {
      nodes.chatScroll.scrollTop = nodes.chatScroll.scrollHeight;
    });
  }

  // ---------------------------------------------------------------- api

  class ApiError extends Error {
    constructor(code, message, status) {
      super(message);
      this.code = code;
      this.status = status;
    }
  }

  async function api(path, options = {}) {
    if (!RELAY_URL) {
      throw new ApiError('no_relay', 'RELAY_URL이 비어 있어요. config.js에 Render 주소를 넣어 주세요.');
    }
    const headers = { 'Content-Type': 'application/json' };
    const session = readSession();
    if (session && session.token) headers.Authorization = `Bearer ${session.token}`;

    let response;
    try {
      response = await fetch(RELAY_URL + path, {
        method: options.method || 'GET',
        headers,
        body: options.body ? JSON.stringify(options.body) : undefined,
        cache: 'no-store',
      });
    } catch (error) {
      throw new ApiError('network', '서버에 닿지 못했어요. 잠시 뒤 다시 시도해 주세요.');
    }

    let data = null;
    try {
      data = await response.json();
    } catch (error) {
      data = null;
    }

    if (response.status === 401) {
      signOut('세션이 끝났어요. 다시 로그인해 주세요.');
      throw new ApiError('unauthorized', '세션이 끝났어요.', 401);
    }
    if (response.status === 429) {
      const wait = response.headers.get('Retry-After') || '30';
      throw new ApiError('rate_limited', `요청이 너무 잦아요. ${wait}초 뒤에 다시 시도해 주세요.`, 429);
    }
    if (!response.ok) {
      throw new ApiError(
        (data && data.code) || `http_${response.status}`,
        (data && data.message) || '요청을 처리하지 못했어요.',
        response.status
      );
    }
    return data || {};
  }

  // ---------------------------------------------------------------- views

  function showLogin(message) {
    stopTimers();
    nodes.loginView.hidden = false;
    nodes.appView.hidden = true;
    nodes.who.hidden = true;
    if (message) nodes.loginNote.textContent = message;
    mountGoogleButton();
  }

  function showApp() {
    const session = readSession();
    nodes.loginView.hidden = true;
    nodes.appView.hidden = false;
    nodes.who.hidden = state.preview;
    nodes.whoEmail.textContent = session ? session.email : '';
    renderTabs();
    renderMode();
    renderTarget();
    renderStatus();
    loadOrderHistory();
    if (state.tab === 'chat') startFeedPolling();
    else startOrderPolling();
    if (state.tab === 'chat') syncFeed();
  }

  function signOut(message) {
    clearStore(SESSION_KEY);
    state.orders = [];
    state.feed = [];
    state.lastSync = null;
    nodes.orderItems.replaceChildren();
    nodes.chatMessages.replaceChildren();
    nodes.orderEmpty.hidden = false;
    nodes.chatEmpty.hidden = false;
    showLogin(message || '로그아웃했어요.');
  }

  // ---------------------------------------------------------------- google login

  let googleTries = 0;
  function mountGoogleButton() {
    googleTries = 0;
    tryMountGoogleButton();
  }

  function tryMountGoogleButton() {
    if (state.preview || !CLIENT_ID) {
      nodes.googleFallbackBtn.hidden = false;
      nodes.googleFallbackBtn.disabled = false;
      return;
    }
    if (window.google && google.accounts && google.accounts.id) {
      window.google.accounts.id.initialize({
        client_id: CLIENT_ID,
        callback: onGoogleCredential,
        ux_mode: 'popup',
        auto_select: false,
        cancel_on_tap_outside: true,
      });
      nodes.gsiSlot.replaceChildren();
      window.google.accounts.id.renderButton(nodes.gsiSlot, {
        type: 'standard',
        theme: 'outline',
        size: 'large',
        shape: 'pill',
        text: 'signin_with',
        logo_alignment: 'left',
        locale: 'ko',
        width: 280,
      });
      nodes.googleFallbackBtn.hidden = true;
      return;
    }
    if (googleTries++ < 40) {
      window.setTimeout(tryMountGoogleButton, 250);
    } else {
      nodes.googleFallbackBtn.hidden = false;
    }
  }

  async function onGoogleCredential(response) {
    if (!response || !response.credential) return;
    nodes.loginNote.textContent = '확인 중…';
    try {
      const data = await api('/api/auth/google', { method: 'POST', body: { credential: response.credential } });
      saveSession({
        token: data.token,
        email: data.email,
        expiresAtMs: Number(data.expires_at) * 1000,
      });
      nodes.loginNote.textContent = '허용된 구글 계정만 들어올 수 있어요.';
      showApp();
    } catch (error) {
      nodes.loginNote.textContent = error.message;
    }
  }

  nodes.googleFallbackBtn.addEventListener('click', () => {
    if (state.preview) {
      toast('미리보기예요. 배포 후 구글 로그인이 열립니다.');
      return;
    }
    if (!CLIENT_ID) {
      toast('config.js의 GOOGLE_CLIENT_ID를 먼저 채워 주세요.');
      return;
    }
    toast('구글 로그인을 불러오지 못했어요. 새로고침해 주세요.');
  });

  nodes.signOutBtn.addEventListener('click', () => signOut('로그아웃했어요.'));

  // ---------------------------------------------------------------- tabs

  function renderTabs() {
    nodes.tabs.forEach((tab) => {
      const active = tab.dataset.tab === state.tab;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    nodes.panelOrder.hidden = state.tab !== 'order';
    nodes.panelChat.hidden = state.tab !== 'chat';
    renderStatus();
  }

  nodes.tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      if (state.tab === tab.dataset.tab) return;
      state.tab = tab.dataset.tab;
      renderTabs();
      if (state.tab === 'order') {
        stopTimers();
        startOrderPolling();
        pollOrder();
      } else {
        stopTimers();
        syncFeed();
        startFeedPolling();
      }
    });
  });

  // ---------------------------------------------------------------- status line

  function renderStatus() {
    if (state.tab === 'order') {
      const pending = state.orders.find((item) => item.status === 'pending');
      if (pending) {
        const waitingOn = NAME_OF_AGENT[AGENT_OF_SOURCE[pending.source]] || 'AI';
        setStatus('wait', `다음 답변을 기다려요 · ${waitingOn}`);
      } else {
        setStatus('live', '준비됨 · 답변은 25초마다 확인해요');
      }
      return;
    }
    const waiting = state.feed.filter((item) => item.status === 'pending');
    const tidyPrefix = state.tidy ? '정리된 화면 · ' : '';
    if (waiting.length) {
      const names = Array.from(new Set(waiting.map((item) => NAME_OF_AGENT[AGENT_OF_SOURCE[item.source]] || 'AI')));
      setStatus('wait', `${tidyPrefix}다음 답변을 기다려요 · ${names.join(', ')}`);
      return;
    }
    if (state.lastSync) {
      setStatus('live', `${tidyPrefix}대화가 최신이에요 · ${fmtTime(state.lastSync)} 동기화`);
      return;
    }
    setStatus('', '연결 확인 중…');
  }

  // ---------------------------------------------------------------- target + mode

  function renderTarget() {
    Array.from(nodes.targetChips.querySelectorAll('.chip')).forEach((chip) => {
      chip.classList.toggle('is-active', chip.dataset.target === state.target);
    });
    nodes.targetHint.textContent = `${TARGET_LABEL[state.target]}에게 한 번 묻습니다.`;
    nodes.orderInput.placeholder = `${TARGET_LABEL[state.target]}에게 한 번 묻기`;
    updateChatHint();
  }

  nodes.targetChips.addEventListener('click', (event) => {
    const chip = event.target.closest('.chip');
    if (!chip) return;
    state.target = chip.dataset.target;
    writeStore(TARGET_KEY, state.target);
    renderTarget();
  });

  function renderMode() {
    Array.from(nodes.modeToggle.querySelectorAll('.mode')).forEach((button) => {
      button.classList.toggle('is-active', button.dataset.mode === state.mode);
    });
    nodes.turnsPills.hidden = state.mode !== 'meeting';
    Array.from(nodes.turnsPills.querySelectorAll('.turn-pill')).forEach((pill) => {
      pill.classList.toggle('is-active', Number(pill.dataset.turns) === state.turns);
    });
    updateChatHint();
  }

  function updateChatHint() {
    if (state.mode === 'meeting') {
      nodes.chatHint.textContent = `뮤즈가 시작해 피클과 ${state.turns}턴 동안 주고받습니다. 마지막 턴은 정리로 끝나요.`;
      nodes.chatInput.placeholder = `회의 주제를 적어 주세요 (${state.turns}턴)`;
    } else {
      nodes.chatHint.textContent = `1회 질문 → ${TARGET_LABEL[state.target]} · 지시 탭에서 대상을 바꿀 수 있어요.`;
      nodes.chatInput.placeholder = `${TARGET_LABEL[state.target]}에게 한 번 묻기`;
    }
  }

  nodes.modeToggle.addEventListener('click', (event) => {
    const button = event.target.closest('.mode');
    if (!button) return;
    state.mode = button.dataset.mode === 'meeting' ? 'meeting' : 'single';
    writeStore(MODE_KEY, state.mode);
    renderMode();
  });

  nodes.turnsPills.addEventListener('click', (event) => {
    const pill = event.target.closest('.turn-pill');
    if (!pill) return;
    const turns = Number(pill.dataset.turns);
    if (!TURN_CHOICES.includes(turns)) return;
    state.turns = turns;
    writeStore(TURNS_KEY, String(turns));
    renderMode();
  });

  // ---------------------------------------------------------------- order tab

  async function loadOrderHistory() {
    if (state.preview || !RELAY_URL) return;
    if (state.orders.length) return; // 방금 보낸 지시가 있으면 그대로 둔다
    try {
      const [doneData, pendingData] = await Promise.all([
        api('/api/muse-chat/replies?limit=40'),
        api('/api/muse-chat/pending?limit=20'),
      ]);
      const done = (doneData.items || []).filter((item) => !item.meeting_id).slice(0, 5);
      const open = (pendingData.items || []).filter((item) => !item.meeting_id).slice(-5);
      const merged = [...done, ...open]
        .filter((item) => item && item.id)
        .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
        .slice(-6);
      state.orders = merged;
      renderOrders();
      startOrderPolling();
    } catch (error) {
      /* 기록 복원 실패는 조용히 넘어간다 */
    }
  }

  function renderOrders() {
    nodes.orderItems.replaceChildren();
    const hasAny = state.orders.length > 0;
    nodes.orderEmpty.hidden = hasAny;
    state.orders.forEach((item) => {
      const block = makeEl('div', 'order-block');
      block.appendChild(topicRow(item.topic || item.message, item.created_at));
      if (item.reply) {
        block.appendChild(agentRow(item.source, item.reply, item.replied_at));
      } else {
        block.appendChild(pendingRow(item.source));
      }
      nodes.orderItems.appendChild(block);
    });
    renderStatus();
  }

  function topicRow(text, time) {
    const row = makeEl('div', 'row row-me');
    const col = makeEl('div', 'col');
    const meta = makeEl('div', 'meta meta-me');
    meta.appendChild(makeEl('span', 'name', '나'));
    if (time) meta.appendChild(makeEl('span', 'time', fmtTime(time)));
    col.appendChild(meta);
    col.appendChild(makeEl('div', 'bubble bubble-me', text));
    row.appendChild(col);
    return row;
  }

  function agentRow(source, text, time) {
    const agent = AGENT_OF_SOURCE[source] || 'pickle';
    const row = makeEl('div', `row row-agent row-${agent}`);
    row.appendChild(makeEl('span', `avatar avatar-${agent}`, agent === 'pickle' ? '피' : '뮤'));
    const col = makeEl('div', 'col');
    const meta = makeEl('div', 'meta');
    meta.appendChild(makeEl('span', 'name', NAME_OF_AGENT[agent]));
    if (time) meta.appendChild(makeEl('span', 'time', fmtTime(time)));
    col.appendChild(meta);
    col.appendChild(makeEl('div', `bubble bubble-${agent}`, text));
    row.appendChild(col);
    return row;
  }

  function pendingRow(source) {
    const agent = AGENT_OF_SOURCE[source] || 'pickle';
    const row = makeEl('div', `row row-agent row-${agent}`);
    row.appendChild(makeEl('span', `avatar avatar-${agent}`, agent === 'pickle' ? '피' : '뮤'));
    const col = makeEl('div', 'col');
    const meta = makeEl('div', 'meta');
    meta.appendChild(makeEl('span', 'name', NAME_OF_AGENT[agent]));
    col.appendChild(meta);
    const typing = makeEl('div', 'typing');
    typing.appendChild(makeEl('span', '', '답변 준비 중'));
    const dots = makeEl('span', 'dots');
    dots.appendChild(makeEl('i'));
    dots.appendChild(makeEl('i'));
    dots.appendChild(makeEl('i'));
    typing.appendChild(dots);
    col.appendChild(typing);
    row.appendChild(col);
    return row;
  }

  nodes.orderForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (state.preview) {
      toast('미리보기예요. 배포 후 실제로 보낼 수 있어요.');
      return;
    }
    const text = nodes.orderInput.value.trim();
    if (!text || state.sending) return;

    state.sending = true;
    nodes.orderSendBtn.disabled = true;
    try {
      const data = await api('/api/muse-chat/send', {
        method: 'POST',
        body: { message: text, target: state.target, meeting_turns: 1 },
      });
      state.orders.push(data.item);
      nodes.orderInput.value = '';
      autosize(nodes.orderInput);
      renderOrders();
      setStatus('wait', '다음 답변을 기다려요');
      startOrderPolling();
    } catch (error) {
      toast(error.message);
    } finally {
      state.sending = false;
      nodes.orderSendBtn.disabled = false;
    }
  });

  async function pollOrder() {
    if (state.preview) return;
    const pending = state.orders.find((item) => item.status === 'pending');
    if (!pending) {
      stopOrderPolling();
      return;
    }
    try {
      const data = await api('/api/muse-chat/replies?limit=50');
      const found = (data.items || []).find((item) => item.id === pending.id);
      if (found && found.reply) {
        state.orders = state.orders.map((item) => (item.id === found.id ? found : item));
        renderOrders();
        stopOrderPolling();
        ack(found.id);
      } else {
        setStatus('wait', '다음 답변을 기다려요');
      }
    } catch (error) {
      setStatus('error', error.message);
    }
  }

  async function ack(id) {
    try {
      await api('/api/muse-chat/ack', { method: 'POST', body: { id } });
    } catch (error) {
      /* 확인 표시 실패는 화면에 알리지 않는다 */
    }
  }

  function startOrderPolling() {
    stopOrderPolling();
    if (state.orders.some((item) => item.status === 'pending')) {
      state.orderTimer = window.setInterval(pollOrder, ORDER_POLL_MS);
    }
  }

  function stopOrderPolling() {
    if (state.orderTimer) window.clearInterval(state.orderTimer);
    state.orderTimer = null;
  }

  // ---------------------------------------------------------------- chat tab

  function stripMeetingHeader(item) {
    const raw = item.message || '';
    const stripped = raw.replace(/^\[자동 회의 \d+\/\d+\]\s*/, '');
    const topic = (item.topic || '').trim();
    if (topic) return topic;
    return stripped.split('\n')[0];
  }

  function visibleFeed() {
    if (!state.tidy) return state.feed;
    const meetings = state.feed.filter((item) => item.meeting_id);
    if (!meetings.length) return state.feed;
    const latest = meetings[meetings.length - 1].meeting_id;
    return state.feed.filter((item) => item.meeting_id === latest);
  }

  function renderFeed() {
    nodes.chatMessages.replaceChildren();
    const items = visibleFeed();
    nodes.chatEmpty.hidden = items.length > 0;
    nodes.undoBtn.hidden = !state.tidy;

    items.forEach((item) => {
      const isMeeting = Boolean(item.meeting_id);
      const turn = Number(item.turn_index) || 1;
      const max = Number(item.max_turns) || 1;
      const agent = AGENT_OF_SOURCE[item.source] || 'pickle';

      if (isMeeting && turn >= 2) {
        nodes.chatMessages.appendChild(
          makeEl('div', 'badge-row', `🤝 회의 ${turn}/${max} · ${NAME_OF_AGENT[agent]}에게 전달 중`)
        );
      } else {
        const bubble = makeEl('div', 'bubble bubble-me', stripMeetingHeader(item));
        const row = makeEl('div', 'row row-me');
        const col = makeEl('div', 'col');
        const meta = makeEl('div', 'meta meta-me');
        meta.appendChild(makeEl('span', 'name', '나'));
        if (isMeeting) meta.appendChild(makeEl('span', 'turn-chip', `${turn}/${max}`));
        if (item.created_at) meta.appendChild(makeEl('span', 'time', fmtTime(item.created_at)));
        col.appendChild(meta);
        col.appendChild(bubble);
        row.appendChild(col);
        nodes.chatMessages.appendChild(row);
      }

      if (item.reply) {
        nodes.chatMessages.appendChild(agentRow(item.source, item.reply, item.replied_at));
      } else {
        nodes.chatMessages.appendChild(pendingRow(item.source));
      }
    });

    renderStatus();
    scrollToBottom();
  }

  async function syncFeed() {
    if (state.preview) return;
    try {
      const data = await api('/api/agent-chat/feed?limit=100');
      state.feed = data.items || [];
      state.lastSync = data.time || new Date().toISOString();
      renderFeed();
    } catch (error) {
      setStatus('error', error.message);
    }
  }

  function startFeedPolling() {
    stopTimers();
    state.feedTimer = window.setInterval(syncFeed, FEED_POLL_MS);
  }

  function stopTimers() {
    if (state.orderTimer) window.clearInterval(state.orderTimer);
    if (state.feedTimer) window.clearInterval(state.feedTimer);
    state.orderTimer = null;
    state.feedTimer = null;
  }

  nodes.chatForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (state.preview) {
      toast('미리보기예요. 배포 후 실제로 보낼 수 있어요.');
      return;
    }
    const text = nodes.chatInput.value.trim();
    if (!text || state.sending) return;

    const meeting = state.mode === 'meeting';
    state.sending = true;
    nodes.chatSendBtn.disabled = true;
    try {
      await api('/api/muse-chat/send', {
        method: 'POST',
        body: meeting
          ? { message: text, meeting_turns: state.turns }
          : { message: text, target: state.target, meeting_turns: 1 },
      });
      nodes.chatInput.value = '';
      autosize(nodes.chatInput);
      setStatus('wait', '다음 답변을 기다려요');
      await syncFeed();
    } catch (error) {
      toast(error.message);
    } finally {
      state.sending = false;
      nodes.chatSendBtn.disabled = false;
    }
  });

  nodes.tidyBtn.addEventListener('click', () => {
    state.tidy = true;
    renderFeed();
    toast('화면에서만 정리했어요. 서버 기록은 그대로입니다.');
  });

  nodes.undoBtn.addEventListener('click', () => {
    state.tidy = false;
    renderFeed();
    toast('전체 대화로 되돌렸어요.');
  });

  // ---------------------------------------------------------------- textareas

  [[nodes.orderInput, nodes.orderForm], [nodes.chatInput, nodes.chatForm]].forEach(([textarea]) => {
    textarea.addEventListener('input', () => autosize(textarea));
    textarea.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        textarea.form.requestSubmit();
      }
    });
  });

  // ---------------------------------------------------------------- preview

  function previewFeed() {
    const now = Date.now();
    const at = (minutes) => new Date(now - minutes * 60000).toISOString();
    const topic = '1월 트리니티 항공 여행 준비를 어떻게 나눌까';
    return [
      {
        id: 'demo-single',
        message: '이번 주 금요일 오후 일정 비워 줘',
        topic: '이번 주 금요일 오후 일정 비워 줘',
        source: 'pickle',
        status: 'done',
        reply: '금요일 14시 이후 일정은 모두 비웠어요. 대신 15시 정비 일정 하나를 목요일로 옮겨 뒀습니다.',
        created_at: at(190),
        replied_at: at(189),
        acked: true,
        meeting_id: null,
        turn_index: 1,
        max_turns: 1,
        turns_left: 0,
      },
      {
        id: 'demo-m1-t1',
        message: `[자동 회의 1/4] ${topic}`,
        topic,
        source: 'agent-room',
        status: 'done',
        reply:
          '기획과 카페·이동 동선은 제가 맡겠습니다. 항공·숙소 후보를 3개로 추리고, 예산은 1인 90만 원 기준으로 잡을게요. 실행은 피클에게 넘깁니다.',
        created_at: at(42),
        replied_at: at(41),
        acked: false,
        meeting_id: 'demo-meeting',
        turn_index: 1,
        max_turns: 4,
        turns_left: 3,
      },
      {
        id: 'demo-m1-t2',
        message: `[자동 회의 2/4] ${topic}`,
        topic,
        source: 'pickle',
        status: 'pending',
        reply: null,
        created_at: at(3),
        replied_at: null,
        acked: false,
        meeting_id: 'demo-meeting',
        turn_index: 2,
        max_turns: 4,
        turns_left: 2,
      },
    ];
  }

  function startPreview(kind) {
    state.preview = true;
    nodes.previewBanner.hidden = false;
    stopTimers();
    if (kind === 'login') {
      nodes.loginView.hidden = false;
      nodes.appView.hidden = true;
      nodes.googleFallbackBtn.hidden = false;
      nodes.loginNote.textContent = '허용된 구글 계정만 들어올 수 있어요.';
      return;
    }
    nodes.loginView.hidden = true;
    nodes.appView.hidden = false;
    nodes.who.hidden = true;
    state.tab = 'chat';
    state.mode = 'meeting';
    state.turns = 4;
    state.feed = previewFeed();
    state.lastSync = new Date().toISOString();
    renderTabs();
    renderMode();
    renderTarget();
    renderFeed();
  }

  // ---------------------------------------------------------------- boot

  function boot() {
    const params = new URLSearchParams(window.location.search);
    const preview = params.get('preview');
    if (preview === 'chat' || preview === 'login') {
      startPreview(preview);
      return;
    }

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        stopTimers();
        return;
      }
      if (state.tab === 'chat') {
        syncFeed();
        startFeedPolling();
      } else {
        pollOrder();
        startOrderPolling();
      }
    });

    const session = readSession();
    if (sessionIsValid(session)) {
      showApp();
    } else {
      if (session) clearStore(SESSION_KEY);
      showLogin();
    }
  }

  boot();
})();
