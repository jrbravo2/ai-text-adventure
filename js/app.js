/*
 * app.js — 화면(DOM)과 사용자 입력, Gemini API 호출(fetch)을 담당하는 메인 스크립트
 *
 * 순수 게임 로직은 js/engine.js 에, 데모 스토리는 js/demo-story.js 에 분리되어 있습니다.
 * 이 파일은 버튼을 누르거나 입력을 받았을 때 Engine / DemoStory 를 호출해 화면을 갱신합니다.
 */
(function () {
  'use strict';

  const STORAGE_SAVE_KEY = 'eldora_save_v1';
  const STORAGE_API_KEY = 'eldora_gemini_api_key';
  const STORAGE_MODEL_KEY = 'eldora_gemini_model';
  const API_TIMEOUT_MS = 30000;

  // ───────────────────────────── 앱 상태 ─────────────────────────────
  let gameState = null;
  let selectedMode = 'demo';
  let selectedClass = 'warrior';
  let apiKey = '';           // 기본: 메모리에만 보관 (새로고침/창 닫기 시 소멸)
  let saveKeyLocally = false;
  let modelName = Engine.DEFAULT_MODEL;
  let isLoading = false;
  let lastPendingAction = null; // 에러 발생 시 "다시 시도"용
  let toastTimer = null;

  // ───────────────────────────── 안전한 localStorage ─────────────────────────────
  function storageGet(k) {
    try { return window.localStorage.getItem(k); } catch (e) { return null; }
  }
  function storageSet(k, v) {
    try { window.localStorage.setItem(k, v); return true; } catch (e) { return false; }
  }
  function storageRemove(k) {
    try { window.localStorage.removeItem(k); } catch (e) { /* ignore */ }
  }

  // ───────────────────────────── DOM 헬퍼 ─────────────────────────────
  const $ = function (id) { return document.getElementById(id); };

  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.add('hidden'); }, 2600);
  }

  function openModal(id) {
    $(id).classList.remove('hidden');
  }
  function closeModal(id) {
    $(id).classList.add('hidden');
  }

  // ───────────────────────────── 초기화 ─────────────────────────────
  function init() {
    // 저장된 모델 이름 & (옵트인한 경우만) API 키 불러오기
    const savedModel = storageGet(STORAGE_MODEL_KEY);
    if (savedModel) modelName = savedModel;

    const savedKey = storageGet(STORAGE_API_KEY);
    if (savedKey) {
      apiKey = savedKey;
      saveKeyLocally = true;
      selectedMode = 'ai';
    }

    renderClassCards();
    updateModeUI();
    refreshContinueBanner();
    bindEvents();
  }

  function renderClassCards() {
    const grid = $('class-grid');
    grid.innerHTML = '';
    Object.keys(Engine.CLASSES).forEach(function (classId) {
      const cls = Engine.CLASSES[classId];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'class-card' + (classId === selectedClass ? ' selected' : '');
      btn.dataset.classId = classId;

      btn.innerHTML =
        '<div class="class-card-head"><span>' + cls.emoji + '</span><span>' + escapeHtml(cls.name) + '</span></div>' +
        '<p class="class-card-desc">' + escapeHtml(cls.desc) + '</p>' +
        '<div class="class-stats-mini">' +
          '<span>HP ' + cls.stats.maxHp + '</span>' +
          '<span>힘 ' + cls.stats.str + '</span>' +
          '<span>지능 ' + cls.stats.int + '</span>' +
          '<span>민첩 ' + cls.stats.agi + '</span>' +
          '<span>골드 ' + cls.gold + '</span>' +
        '</div>' +
        '<div class="class-items-mini">시작 장비: ' + escapeHtml(cls.items.join(', ')) + '</div>';

      btn.addEventListener('click', function () {
        selectedClass = classId;
        grid.querySelectorAll('.class-card').forEach(function (c) {
          c.classList.toggle('selected', c.dataset.classId === classId);
        });
      });
      grid.appendChild(btn);
    });
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function updateModeUI() {
    document.querySelectorAll('.mode-card').forEach(function (card) {
      card.classList.toggle('selected', card.dataset.mode === selectedMode);
    });
    const note = $('setup-key-note');
    const settingsBtn = $('btn-setup-settings');
    if (selectedMode === 'ai') {
      if (apiKey) {
        note.textContent = '✓ Gemini API 키 준비됨 (모델: ' + modelName + ')';
        note.className = 'key-status-note ok';
        settingsBtn.classList.add('hidden');
      } else {
        note.textContent = 'AI 모드를 시작하려면 먼저 Gemini API 키를 입력해 주세요.';
        note.className = 'key-status-note';
        settingsBtn.classList.remove('hidden');
      }
    } else {
      note.textContent = '데모 모드: API 키 없이 즉시 플레이할 수 있습니다.';
      note.className = 'key-status-note ok';
      settingsBtn.classList.add('hidden');
    }
  }

  function refreshContinueBanner() {
    const raw = storageGet(STORAGE_SAVE_KEY);
    const banner = $('continue-banner');
    if (!raw) {
      banner.classList.add('hidden');
      return;
    }
    try {
      const saved = Engine.decodeSave(raw);
      const cls = Engine.CLASSES[saved.player.classId];
      $('continue-summary').textContent =
        saved.player.name + ' (' + cls.name + ') · ' +
        (saved.mode === 'ai' ? 'AI 모드' : '데모 모드') +
        ' · ' + saved.location + ' (턴 ' + saved.turn + ')';
      banner.classList.remove('hidden');
    } catch (e) {
      banner.classList.add('hidden');
    }
  }

  // ───────────────────────────── 이벤트 바인딩 ─────────────────────────────
  function bindEvents() {
    // 모드 선택 카드
    document.querySelectorAll('.mode-card').forEach(function (card) {
      card.addEventListener('click', function () {
        selectedMode = card.dataset.mode;
        updateModeUI();
      });
    });

    // 게임 시작 / 이어하기 / 새 모험
    $('btn-start-game').addEventListener('click', startNewGame);
    $('btn-setup-settings').addEventListener('click', openSettingsModal);
    $('btn-continue-game').addEventListener('click', continueFromLocalSave);
    $('btn-clear-autosave').addEventListener('click', function () {
      storageRemove(STORAGE_SAVE_KEY);
      refreshContinueBanner();
      showToast('브라우저 자동 저장 기록을 삭제했습니다.');
    });
    $('btn-new-game').addEventListener('click', function () {
      if (isLoading) return;
      if (!gameState || gameState.gameOver || window.confirm('현재 모험을 종료하고 캐릭터 생성 화면으로 돌아갈까요? (브라우저 저장은 유지됩니다)')) {
        showSetupScreen();
      }
    });
    $('btn-ending-new').addEventListener('click', showSetupScreen);
    $('btn-ending-save').addEventListener('click', openSaveModal);

    // 모바일 상태 패널 접기/펼치기
    $('btn-toggle-status').addEventListener('click', function () {
      const panel = $('status-panel');
      const collapsed = panel.classList.toggle('collapsed');
      $('btn-toggle-status').setAttribute('aria-expanded', String(!collapsed));
      $('mobile-status-arrow').textContent = collapsed ? '▶' : '▼';
    });

    // 자유 입력 폼
    const freeInput = $('free-input');
    freeInput.addEventListener('input', function () {
      $('input-char-count').textContent = freeInput.value.length + ' / ' + Engine.MAX_INPUT_CHARS;
    });
    $('free-input-form').addEventListener('submit', function (e) {
      e.preventDefault();
      if (isLoading || !gameState || gameState.gameOver) return;
      const text = freeInput.value.trim();
      if (!text) return;
      freeInput.value = '';
      $('input-char-count').textContent = '0 / ' + Engine.MAX_INPUT_CHARS;
      handlePlayerAction(text, null);
    });

    // 에러 박스 버튼들
    $('btn-retry').addEventListener('click', function () {
      if (isLoading || !gameState) return;
      hideError();
      runAiTurn(lastPendingAction);
    });
    $('btn-error-settings').addEventListener('click', openSettingsModal);
    $('btn-switch-demo').addEventListener('click', switchToDemoMode);

    // 설정 모달
    $('btn-open-settings').addEventListener('click', openSettingsModal);
    $('btn-toggle-key-vis').addEventListener('click', function () {
      const input = $('input-api-key');
      const isPwd = input.type === 'password';
      input.type = isPwd ? 'text' : 'password';
      $('btn-toggle-key-vis').textContent = isPwd ? '숨기기' : '보기';
    });
    document.querySelectorAll('.preset-chip').forEach(function (chip) {
      chip.addEventListener('click', function () {
        $('input-model-name').value = chip.dataset.model;
      });
    });
    $('btn-save-settings').addEventListener('click', saveSettings);
    $('btn-clear-key').addEventListener('click', function () {
      apiKey = '';
      saveKeyLocally = false;
      storageRemove(STORAGE_API_KEY);
      $('input-api-key').value = '';
      $('chk-save-key').checked = false;
      updateModeUI();
      showToast('API 키를 삭제했습니다.');
    });

    // 저장/불러오기 모달
    $('btn-open-save').addEventListener('click', openSaveModal);
    $('btn-export-json').addEventListener('click', exportJsonFile);
    $('btn-import-json-trigger').addEventListener('click', function () {
      $('input-import-file').click();
    });
    $('input-import-file').addEventListener('change', importJsonFile);
    $('btn-copy-code').addEventListener('click', copySaveCode);
    $('btn-load-code').addEventListener('click', loadFromSaveCode);
    $('btn-local-save-now').addEventListener('click', function () {
      if (!gameState) { showToast('저장할 진행 중인 게임이 없습니다.'); return; }
      persistLocalSave();
      updateLocalSaveStatus();
      showToast('브라우저에 저장했습니다.');
    });
    $('btn-local-delete').addEventListener('click', function () {
      storageRemove(STORAGE_SAVE_KEY);
      updateLocalSaveStatus();
      refreshContinueBanner();
      showToast('브라우저 저장 데이터를 삭제했습니다.');
    });

    // 모달 닫기 버튼 & 배경 클릭
    document.querySelectorAll('[data-close-modal]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        closeModal(btn.dataset.closeModal);
      });
    });
    document.querySelectorAll('.modal-backdrop').forEach(function (backdrop) {
      backdrop.addEventListener('click', function (e) {
        if (e.target === backdrop) backdrop.classList.add('hidden');
      });
    });

    // 키보드 단축키 (1~4 선택지, ESC 모달 닫기)
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        closeModal('modal-settings');
        closeModal('modal-save');
        return;
      }
      const tag = (e.target && e.target.tagName) ? e.target.tagName.toUpperCase() : '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (!$('modal-settings').classList.contains('hidden') || !$('modal-save').classList.contains('hidden')) return;
      if (!gameState || gameState.gameOver || isLoading) return;
      if (e.key >= '1' && e.key <= '4') {
        const idx = Number(e.key) - 1;
        if (gameState.choices[idx]) {
          handlePlayerAction(gameState.choices[idx], idx);
        }
      }
    });
  }

  // ───────────────────────────── 화면 전환 ─────────────────────────────
  function showSetupScreen() {
    $('setup-screen').classList.remove('hidden');
    $('game-screen').classList.add('hidden');
    $('header-mode-badge').classList.add('hidden');
    $('btn-new-game').classList.add('hidden');
    refreshContinueBanner();
    updateModeUI();
  }

  function showGameScreen() {
    $('setup-screen').classList.add('hidden');
    $('game-screen').classList.remove('hidden');
    $('header-mode-badge').classList.remove('hidden');
    $('btn-new-game').classList.remove('hidden');
    renderGame();
  }

  // ───────────────────────────── 게임 시작 / 진행 ─────────────────────────────
  function startNewGame() {
    if (selectedMode === 'ai' && !apiKey) {
      showToast('AI 모드를 사용하려면 먼저 Gemini API 키를 입력해 주세요.');
      openSettingsModal();
      return;
    }
    const name = $('input-player-name').value;
    gameState = Engine.createInitialState(name, selectedClass, selectedMode);
    hideError();

    if (selectedMode === 'demo') {
      const res = DemoStory.startDemo(gameState);
      gameState = res.state;
      persistLocalSave();
      showGameScreen();
    } else {
      showGameScreen();
      runAiTurn('');
    }
  }

  function continueFromLocalSave() {
    const raw = storageGet(STORAGE_SAVE_KEY);
    if (!raw) return;
    try {
      gameState = Engine.decodeSave(raw);
      hideError();
      showGameScreen();
      showToast('이전 모험을 불러왔습니다.');
    } catch (e) {
      showToast('저장 데이터를 불러오지 못했습니다: ' + e.message);
    }
  }

  function handlePlayerAction(actionText, choiceIndex) {
    if (!gameState || gameState.gameOver || isLoading) return;
    hideError();

    if (gameState.mode === 'demo') {
      const prev = gameState;
      const res = DemoStory.stepDemo(gameState, actionText, choiceIndex);
      gameState = res.state;
      if (res.matched) {
        appendDiffEntry(prev, gameState);
      }
      persistLocalSave();
      renderGame();
    } else {
      if (!apiKey) {
        showError('Gemini API 키가 설정되지 않았습니다. ⚙️ API 설정에서 키를 입력해 주세요.');
        return;
      }
      runAiTurn(actionText);
    }
  }

  /** 상태 변화를 요약한 배지 항목을 로그에 추가한다. */
  function appendDiffEntry(prev, next) {
    const pills = [];
    const hpDiff = next.player.hp - prev.player.hp;
    if (hpDiff !== 0) {
      pills.push({
        cls: hpDiff > 0 ? 'pos' : 'neg',
        text: 'HP ' + (hpDiff > 0 ? '+' : '') + hpDiff
      });
    }
    const goldDiff = next.player.gold - prev.player.gold;
    if (goldDiff !== 0) {
      pills.push({
        cls: goldDiff > 0 ? 'pos' : 'neg',
        text: '골드 ' + (goldDiff > 0 ? '+' : '') + goldDiff
      });
    }
    // 추가/제거된 아이템 계산
    const prevCounts = countItems(prev.inventory);
    const nextCounts = countItems(next.inventory);
    Object.keys(nextCounts).forEach(function (item) {
      const diff = nextCounts[item] - (prevCounts[item] || 0);
      for (let i = 0; i < diff; i++) pills.push({ cls: 'pos', text: '+ ' + item });
    });
    Object.keys(prevCounts).forEach(function (item) {
      const diff = prevCounts[item] - (nextCounts[item] || 0);
      for (let i = 0; i < diff; i++) pills.push({ cls: 'neg', text: '- ' + item });
    });
    if (next.location !== prev.location) {
      pills.push({ cls: 'info', text: '📍 ' + next.location });
    }
    if (next.quest.progress !== prev.quest.progress) {
      pills.push({ cls: 'info', text: '퀘스트 ' + next.quest.progress + '%' });
    }
    if (pills.length) {
      next.log.push({ type: 'diff', pills: pills });
    }
  }

  function countItems(list) {
    const map = {};
    (list || []).forEach(function (x) { map[x] = (map[x] || 0) + 1; });
    return map;
  }

  // ───────────────────────────── Gemini API 호출 ─────────────────────────────
  async function runAiTurn(actionText) {
    isLoading = true;
    lastPendingAction = actionText;
    setLoadingUI(true);

    const req = Engine.buildGeminiRequest(gameState, actionText, apiKey, modelName);
    const controller = new AbortController();
    const timer = setTimeout(function () { controller.abort(); }, API_TIMEOUT_MS);

    try {
      const response = await fetch(req.url, {
        method: 'POST',
        headers: req.headers,
        body: JSON.stringify(req.body),
        signal: controller.signal
      });
      clearTimeout(timer);

      let data = null;
      let rawText = '';
      try {
        rawText = await response.text();
        data = rawText ? JSON.parse(rawText) : null;
      } catch (e) {
        data = rawText;
      }

      if (!response.ok) {
        throw Engine.classifyApiError({ status: response.status, body: data });
      }

      const text = Engine.extractTextFromGeminiResponse(data);
      const parsed = Engine.parseModelJson(text);
      const turn = Engine.validateTurn(parsed);

      const prev = gameState;
      gameState = Engine.applyAiTurn(gameState, actionText, turn);
      appendDiffEntry(prev, gameState);
      persistLocalSave();
      lastPendingAction = null;
      renderGame();
    } catch (err) {
      clearTimeout(timer);
      let gameErr;
      if (err && err.name === 'GameError') {
        gameErr = err;
      } else if (err && err.name === 'AbortError') {
        gameErr = Engine.classifyApiError({ timeout: true });
      } else {
        gameErr = Engine.classifyApiError({ networkError: true });
      }
      showError(gameErr.message);
    } finally {
      isLoading = false;
      setLoadingUI(false);
    }
  }

  function switchToDemoMode() {
    if (!gameState) return;
    hideError();
    const fresh = Engine.createInitialState(gameState.player.name, gameState.player.classId, 'demo');
    const res = DemoStory.startDemo(fresh);
    gameState = res.state;
    persistLocalSave();
    renderGame();
    showToast('데모 모드로 전환했습니다.');
  }

  // ───────────────────────────── 화면 렌더링 ─────────────────────────────
  function renderGame() {
    if (!gameState) return;
    const p = gameState.player;
    const cls = Engine.CLASSES[p.classId];

    // 헤더 배지
    const modeBadge = $('header-mode-badge');
    if (gameState.mode === 'ai') {
      modeBadge.textContent = '✨ AI 모드';
      modeBadge.className = 'badge badge-ai';
    } else {
      modeBadge.textContent = '📖 데모 모드';
      modeBadge.className = 'badge badge-demo';
    }

    // 상태 패널
    $('stat-name').textContent = p.name;
    $('stat-class').textContent = cls.emoji + ' ' + cls.name;
    $('stat-turn').textContent = '턴 ' + gameState.turn;
    $('stat-hp-text').textContent = p.hp + ' / ' + p.maxHp;

    const hpPct = Math.round((p.hp / Math.max(1, p.maxHp)) * 100);
    const hpBar = $('stat-hp-bar');
    hpBar.style.width = hpPct + '%';
    hpBar.className = 'bar-fill ' + (hpPct > 55 ? 'hp-high' : hpPct > 25 ? 'hp-mid' : 'hp-low');

    $('stat-gold').textContent = p.gold;
    $('stat-str').textContent = p.str;
    $('stat-int').textContent = p.int;
    $('stat-agi').textContent = p.agi;
    $('stat-location').textContent = gameState.location;
    $('stat-quest-title').textContent = gameState.quest.title;
    $('stat-quest-pct').textContent = gameState.quest.progress + '%';
    $('stat-quest-bar').style.width = gameState.quest.progress + '%';

    $('mobile-status-summary').textContent =
      cls.emoji + ' ' + p.name + ' · HP ' + p.hp + '/' + p.maxHp + ' · ' + p.gold + 'G · ' + gameState.location;

    // 인벤토리
    $('stat-inv-count').textContent = gameState.inventory.length + '/20';
    const invList = $('inv-list');
    invList.innerHTML = '';
    if (!gameState.inventory.length) {
      const empty = document.createElement('span');
      empty.className = 'inv-empty';
      empty.textContent = '소지한 아이템이 없습니다.';
      invList.appendChild(empty);
    } else {
      gameState.inventory.forEach(function (item) {
        const tag = document.createElement('button');
        tag.type = 'button';
        tag.className = 'inv-tag';
        tag.textContent = item;
        tag.title = '클릭하면 행동 입력창에 채워집니다';
        tag.addEventListener('click', function () {
          const input = $('free-input');
          input.value = item + '을(를) 사용한다';
          $('input-char-count').textContent = input.value.length + ' / ' + Engine.MAX_INPUT_CHARS;
          input.focus();
        });
        invList.appendChild(tag);
      });
    }

    // 스토리 로그
    const logEl = $('story-log');
    logEl.innerHTML = '';
    gameState.log.forEach(function (entry) {
      const div = document.createElement('div');
      if (entry.type === 'action') {
        div.className = 'log-entry log-action';
        div.textContent = entry.text;
      } else if (entry.type === 'narration') {
        div.className = 'log-entry log-narration';
        div.textContent = entry.text;
      } else if (entry.type === 'diff' && Array.isArray(entry.pills)) {
        div.className = 'log-entry diff-badges';
        entry.pills.forEach(function (pill) {
          const span = document.createElement('span');
          span.className = 'diff-pill ' + (pill.cls || 'info');
          span.textContent = pill.text;
          div.appendChild(span);
        });
      } else {
        div.className = 'log-entry log-system';
        div.textContent = entry.text || '';
      }
      logEl.appendChild(div);
    });
    logEl.scrollTop = logEl.scrollHeight;

    // 엔딩 vs 행동 패널
    if (gameState.gameOver) {
      $('ending-card').classList.remove('hidden');
      $('action-panel').classList.add('hidden');
      $('ending-title').textContent = '🏆 엔딩: ' + (gameState.ending || '모험의 끝');
      $('ending-summary').textContent =
        p.name + ' (' + cls.name + ') · 총 ' + gameState.turn + '턴 · 남은 HP ' + p.hp + '/' + p.maxHp +
        ' · 골드 ' + p.gold + ' · 퀘스트 ' + gameState.quest.progress + '%';
    } else {
      $('ending-card').classList.add('hidden');
      $('action-panel').classList.remove('hidden');

      const choicesEl = $('choices-list');
      choicesEl.innerHTML = '';
      (gameState.choices || []).forEach(function (choice, idx) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'choice-btn';
        btn.disabled = isLoading;
        btn.innerHTML =
          '<span class="choice-num">' + (idx + 1) + '</span>' +
          '<span>' + escapeHtml(choice) + '</span>';
        btn.addEventListener('click', function () {
          handlePlayerAction(choice, idx);
        });
        choicesEl.appendChild(btn);
      });

      $('input-mode-hint').textContent = gameState.mode === 'ai'
        ? '숫자키 1~4 또는 자유 입력으로 어떤 행동이든 시도해 보세요.'
        : '데모 모드: 선택지 버튼(1~' + gameState.choices.length + ')이나 핵심 단어를 입력하세요.';
    }
  }

  function setLoadingUI(loading) {
    $('loading-box').classList.toggle('hidden', !loading);
    $('free-input').disabled = loading;
    $('btn-send-action').disabled = loading;
    $('choices-list').querySelectorAll('button').forEach(function (b) { b.disabled = loading; });
  }

  function showError(msg) {
    $('error-message').textContent = msg;
    $('error-box').classList.remove('hidden');
  }
  function hideError() {
    $('error-box').classList.add('hidden');
  }

  // ───────────────────────────── 설정 모달 ─────────────────────────────
  function openSettingsModal() {
    $('input-api-key').value = apiKey;
    $('input-api-key').type = 'password';
    $('btn-toggle-key-vis').textContent = '보기';
    $('chk-save-key').checked = saveKeyLocally;
    $('input-model-name').value = modelName;
    openModal('modal-settings');
  }

  function saveSettings() {
    const newKey = $('input-api-key').value.trim();
    const shouldSave = $('chk-save-key').checked;
    const newModel = $('input-model-name').value.trim() || Engine.DEFAULT_MODEL;

    apiKey = newKey;
    saveKeyLocally = shouldSave;
    modelName = newModel;

    storageSet(STORAGE_MODEL_KEY, modelName);
    if (shouldSave && apiKey) {
      storageSet(STORAGE_API_KEY, apiKey);
    } else {
      // 체크가 꺼져 있으면 기존 저장된 키도 즉시 삭제
      storageRemove(STORAGE_API_KEY);
    }

    updateModeUI();
    closeModal('modal-settings');
    showToast(apiKey
      ? (shouldSave ? '설정을 적용하고 키를 이 기기에 저장했습니다.' : '설정을 적용했습니다. (키는 메모리에만 임시 보관)')
      : '설정을 적용했습니다.');
  }

  // ───────────────────────────── 저장 / 불러오기 ─────────────────────────────
  function persistLocalSave() {
    if (!gameState) return;
    storageSet(STORAGE_SAVE_KEY, Engine.encodeSave(gameState));
  }

  function openSaveModal() {
    const area = $('textarea-save-code');
    area.value = gameState ? Engine.encodeSave(gameState) : '';
    updateLocalSaveStatus();
    openModal('modal-save');
  }

  function updateLocalSaveStatus() {
    const raw = storageGet(STORAGE_SAVE_KEY);
    const el = $('local-save-status');
    if (!raw) {
      el.textContent = '현재 이 브라우저에 저장된 기록이 없습니다.';
      return;
    }
    try {
      const s = Engine.decodeSave(raw);
      const cls = Engine.CLASSES[s.player.classId];
      el.textContent = '저장됨: ' + s.player.name + ' (' + cls.name + ') · ' + s.location + ' · 턴 ' + s.turn;
    } catch (e) {
      el.textContent = '저장 데이터가 손상되었습니다.';
    }
  }

  function exportJsonFile() {
    if (!gameState) { showToast('내보낼 진행 중인 게임이 없습니다.'); return; }
    const json = JSON.stringify(gameState, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'eldora-save-' + gameState.player.name + '-turn' + gameState.turn + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('JSON 세이브 파일을 다운로드했습니다.');
  }

  function importJsonFile(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function () {
      try {
        const loaded = Engine.decodeSave(String(reader.result || ''));
        gameState = loaded;
        persistLocalSave();
        hideError();
        closeModal('modal-save');
        showGameScreen();
        showToast('세이브 파일을 불러왔습니다!');
      } catch (err) {
        showToast('불러오기 실패: ' + err.message);
      }
    };
    reader.readAsText(file, 'utf-8');
  }

  function copySaveCode() {
    if (!gameState) { showToast('복사할 진행 중인 게임이 없습니다.'); return; }
    const code = Engine.encodeSave(gameState);
    $('textarea-save-code').value = code;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(code).then(function () {
        showToast('세이브 코드를 클립보드에 복사했습니다!');
      }).catch(function () {
        fallbackCopy($('textarea-save-code'));
      });
    } else {
      fallbackCopy($('textarea-save-code'));
    }
  }

  function fallbackCopy(textarea) {
    textarea.select();
    try {
      document.execCommand('copy');
      showToast('세이브 코드를 복사했습니다!');
    } catch (e) {
      showToast('텍스트 상자에서 직접 Ctrl+C로 복사해 주세요.');
    }
  }

  function loadFromSaveCode() {
    const code = $('textarea-save-code').value;
    try {
      const loaded = Engine.decodeSave(code);
      gameState = loaded;
      persistLocalSave();
      hideError();
      closeModal('modal-save');
      showGameScreen();
      showToast('세이브 코드를 불러왔습니다!');
    } catch (err) {
      showToast('불러오기 실패: ' + err.message);
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
