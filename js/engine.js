/*
 * engine.js — 게임의 "두뇌" (화면/DOM과 무관한 순수 로직)
 *
 * 이 파일은 브라우저와 Node.js 양쪽에서 동작합니다.
 *  - 브라우저: <script src="js/engine.js"> 로 불러오면 window.Engine 으로 사용
 *  - Node.js : const Engine = require('./js/engine.js')  (테스트용)
 *
 * AI 호출 흐름:
 *   1) buildSystemPrompt / buildUserPrompt  → 프롬프트(문자열) 만들기
 *   2) buildGeminiRequest                   → Gemini REST API 요청 body 만들기
 *   3) (app.js 에서 fetch 로 전송)
 *   4) extractTextFromGeminiResponse        → 응답에서 텍스트 꺼내기
 *   5) parseModelJson + validateTurn        → JSON 파싱 & 검증/보정
 *   6) applyUpdates                         → 게임 상태(HP, 골드, 인벤토리...)에 반영
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Engine = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ───────────────────────────── 설정값 ─────────────────────────────
  const SAVE_VERSION = 1;
  const DEFAULT_MODEL = 'gemini-3.5-flash-lite'; // 빠르고 저렴한 모델 (설정에서 변경 가능)
  const API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';
  const MAX_RECENT_TURNS = 4;   // 프롬프트에 그대로 넣을 최근 턴 수
  const MAX_MEMORY_CHARS = 600; // 누적 요약(memory) 최대 길이
  const MAX_INPUT_CHARS = 200;  // 플레이어 자유 입력 최대 길이
  const MAX_INVENTORY = 20;

  // ───────────────────────────── 직업(클래스) ─────────────────────────────
  // 새 직업을 추가하고 싶다면 여기에 항목을 하나 더 만들면 됩니다. (README 연습문제 1)
  const CLASSES = {
    warrior: {
      name: '전사', emoji: '⚔️',
      desc: '튼튼한 체력과 강한 힘. 정면 돌파가 특기.',
      stats: { maxHp: 120, str: 8, int: 3, agi: 4 },
      gold: 20,
      items: ['낡은 장검', '나무 방패', '치유 물약'],
      promptHint: '힘과 체력이 뛰어나 전투와 위협에 강하지만, 마법 지식은 부족하다.'
    },
    mage: {
      name: '마법사', emoji: '🔮',
      desc: '체력은 약하지만 지식과 마법이 강력함.',
      stats: { maxHp: 80, str: 3, int: 9, agi: 4 },
      gold: 25,
      items: ['참나무 지팡이', '마법서', '마나 물약'],
      promptHint: '지능이 높아 마법·고대 문자·수수께끼에 강하지만, 몸싸움에 약하다.'
    },
    rogue: {
      name: '도적', emoji: '🗡️',
      desc: '민첩하고 영리함. 잠입·자물쇠 따기·흥정의 달인.',
      stats: { maxHp: 95, str: 5, int: 5, agi: 9 },
      gold: 40,
      items: ['단검', '자물쇠 따개', '연막탄'],
      promptHint: '민첩성이 높아 잠입·함정 해제·소매치기·흥정에 강하지만, 정면 전투는 피하는 편이다.'
    }
  };

  // 세계관 설정 — 바꾸면 AI가 다른 세계의 이야기를 만듭니다. (README 연습문제 2)
  const WORLD = {
    name: '엘도라 왕국',
    setting: '마왕의 저주로 안개에 잠긴 중세 판타지 왕국. 숲, 폐허가 된 성, 고블린 동굴, 드래곤의 산이 있다.',
    mainQuest: '안개의 근원인 "검은 수정"을 찾아 파괴하라'
  };

  // ───────────────────────────── 유틸 ─────────────────────────────
  function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }
  function toInt(v, fallback) {
    const n = Number(v);
    return Number.isFinite(n) ? Math.round(n) : fallback;
  }
  function cleanStr(v, maxLen) {
    if (typeof v !== 'string') return '';
    return v.replace(/\s+/g, ' ').trim().slice(0, maxLen);
  }
  function deepClone(o) { return JSON.parse(JSON.stringify(o)); }

  // ───────────────────────────── 게임 상태 ─────────────────────────────
  /** 새 캐릭터로 게임 상태를 만든다. mode: 'ai' | 'demo' */
  function createInitialState(name, classId, mode) {
    const cls = CLASSES[classId];
    if (!cls) throw new Error('알 수 없는 직업: ' + classId);
    const playerName = cleanStr(name, 12) || '이름없는 모험가';
    return {
      version: SAVE_VERSION,
      mode: mode === 'demo' ? 'demo' : 'ai',
      player: {
        name: playerName,
        classId: classId,
        hp: cls.stats.maxHp,
        maxHp: cls.stats.maxHp,
        str: cls.stats.str,
        int: cls.stats.int,
        agi: cls.stats.agi,
        gold: cls.gold
      },
      inventory: cls.items.slice(),
      location: '안개 낀 마을 입구',
      quest: { title: WORLD.mainQuest, progress: 0 },
      turn: 0,
      memory: '',        // AI가 매 턴 갱신하는 "지금까지의 줄거리 요약"
      recent: [],        // 최근 몇 턴의 {action, narration} (토큰 절약을 위해 짧게 유지)
      log: [],           // 화면에 보여줄 전체 기록 [{type:'narration'|'action'|'system', text}]
      choices: [],
      demoNode: null,
      gameOver: false,
      ending: ''
    };
  }

  // ───────────────────────────── 프롬프트 ─────────────────────────────
  /** 시스템 프롬프트: AI의 "역할과 규칙"을 정해주는 지시문 (README 연습문제 3) */
  function buildSystemPrompt(state) {
    const cls = CLASSES[state.player.classId];
    return [
      '너는 한국어 판타지 텍스트 어드벤처 게임의 게임 마스터(GM)다.',
      `세계관: ${WORLD.name} — ${WORLD.setting}`,
      `메인 퀘스트: ${WORLD.mainQuest}`,
      `플레이어: ${state.player.name} (${cls.name}). ${cls.promptHint}`,
      '',
      '규칙:',
      '1. narration은 한국어로 2~5문장, 생생하고 분위기 있게 쓴다. 2인칭("당신은...")을 사용한다.',
      '2. choices는 플레이어가 다음에 할 수 있는 행동 2~4개를 짧은 한국어 문장으로 제시한다.',
      '3. 플레이어 직업과 능력치(힘/지능/민첩)를 고려해 성공·실패를 공정하게 판정한다.',
      '4. updates에는 이번 턴의 변화만 넣는다: hpChange(-30~+30), goldChange(-50~+100), addItems, removeItems, location(바뀌었을 때만), questProgress(0~100의 현재 진행도).',
      '5. 플레이어가 가지고 있지 않은 아이템은 사용할 수 없다. 불가능한 행동은 이야기 속에서 자연스럽게 거절한다.',
      '6. memory에는 지금까지의 핵심 줄거리를 300자 이내로 요약해 갱신한다 (중요 인물, 단서, 약속 등).',
      '7. HP가 0이 되거나 메인 퀘스트를 완수하면 gameOver를 true로 하고 ending에 엔딩 이름을 쓴다.',
      '8. 반드시 지정된 JSON 형식으로만 답한다. 성인/잔혹한 묘사는 피하고 모험물 수준을 유지한다.'
    ].join('\n');
  }

  /** 유저 프롬프트: 현재 상태 + 요약 + 최근 기록 + 이번 행동 */
  function buildUserPrompt(state, action) {
    const p = state.player;
    const lines = [];
    lines.push('[현재 상태]');
    lines.push(`HP ${p.hp}/${p.maxHp}, 골드 ${p.gold}, 힘 ${p.str}, 지능 ${p.int}, 민첩 ${p.agi}`);
    lines.push(`위치: ${state.location}`);
    lines.push(`인벤토리: ${state.inventory.length ? state.inventory.join(', ') : '(없음)'}`);
    lines.push(`퀘스트: ${state.quest.title} (진행도 ${state.quest.progress}%)`);
    lines.push(`턴: ${state.turn}`);
    if (state.memory) {
      lines.push('');
      lines.push('[지금까지의 줄거리 요약]');
      lines.push(state.memory);
    }
    if (state.recent.length) {
      lines.push('');
      lines.push('[최근 진행]');
      state.recent.forEach(function (r) {
        lines.push(`- 행동: ${r.action}`);
        lines.push(`  결과: ${r.narration}`);
      });
    }
    lines.push('');
    if (state.turn === 0 && !action) {
      lines.push('[요청] 모험의 시작 장면을 묘사하고 첫 선택지를 제시하라.');
    } else {
      lines.push(`[플레이어의 행동] ${cleanStr(action, MAX_INPUT_CHARS)}`);
    }
    return lines.join('\n');
  }

  /** 모델이 따라야 할 JSON 스키마 (Gemini structured output) */
  const RESPONSE_SCHEMA = {
    type: 'object',
    properties: {
      narration: { type: 'string', description: '이번 턴의 이야기 (한국어)' },
      choices: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 4 },
      updates: {
        type: 'object',
        properties: {
          hpChange: { type: 'integer' },
          goldChange: { type: 'integer' },
          addItems: { type: 'array', items: { type: 'string' } },
          removeItems: { type: 'array', items: { type: 'string' } },
          location: { type: 'string' },
          questProgress: { type: 'integer' }
        }
      },
      memory: { type: 'string', description: '지금까지의 줄거리 요약 (300자 이내)' },
      gameOver: { type: 'boolean' },
      ending: { type: 'string' }
    },
    required: ['narration', 'choices', 'updates', 'memory', 'gameOver']
  };

  /** Gemini generateContent 요청 정보(url, headers, body)를 만든다. 실제 전송은 하지 않음. */
  function buildGeminiRequest(state, action, apiKey, model) {
    const m = cleanStr(model, 80) || DEFAULT_MODEL;
    return {
      url: API_BASE + encodeURIComponent(m) + ':generateContent',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey // URL(?key=)이 아니라 헤더로 보내야 기록에 덜 남는다
      },
      body: {
        systemInstruction: { parts: [{ text: buildSystemPrompt(state) }] },
        // 마지막 턴은 반드시 user 여야 함 (model 턴으로 끝나면 최신 모델은 400 에러)
        contents: [{ role: 'user', parts: [{ text: buildUserPrompt(state, action) }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseJsonSchema: RESPONSE_SCHEMA,
          maxOutputTokens: 2048
        }
      }
    };
  }

  // ───────────────────────────── 응답 파싱 ─────────────────────────────
  /** Gemini 응답 JSON에서 모델이 쓴 텍스트를 꺼낸다. */
  function extractTextFromGeminiResponse(data) {
    if (!data || typeof data !== 'object') throw new GameError('EMPTY', '응답이 비어 있습니다.');
    if (data.promptFeedback && data.promptFeedback.blockReason) {
      throw new GameError('BLOCKED_CONTENT', '안전 필터에 의해 요청이 차단되었습니다. 다른 행동을 입력해 보세요.');
    }
    const cand = Array.isArray(data.candidates) ? data.candidates[0] : null;
    if (!cand) throw new GameError('EMPTY', 'AI가 답을 생성하지 못했습니다. 다시 시도해 주세요.');
    const parts = (cand.content && Array.isArray(cand.content.parts)) ? cand.content.parts : [];
    // thought(생각) 파트는 제외하고 실제 답변 텍스트만 합친다
    const text = parts.filter(function (pt) { return typeof pt.text === 'string' && !pt.thought; })
      .map(function (pt) { return pt.text; }).join('');
    if (!text) {
      if (cand.finishReason === 'SAFETY') {
        throw new GameError('BLOCKED_CONTENT', '안전 필터에 의해 답변이 차단되었습니다. 다른 행동을 입력해 보세요.');
      }
      if (cand.finishReason === 'MAX_TOKENS') {
        throw new GameError('PARSE', '답변이 너무 길어 잘렸습니다. 다시 시도해 주세요.');
      }
      throw new GameError('EMPTY', 'AI 답변이 비어 있습니다. 다시 시도해 주세요.');
    }
    return text;
  }

  /** 모델 텍스트 → JSON 객체. ```json 코드블록이나 앞뒤 잡담이 섞여도 최대한 살린다. */
  function parseModelJson(text) {
    if (typeof text !== 'string') throw new GameError('PARSE', 'AI 응답 형식이 올바르지 않습니다.');
    let t = text.trim();
    const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence) t = fence[1].trim();
    try {
      return JSON.parse(t);
    } catch (e) {
      const start = t.indexOf('{');
      const end = t.lastIndexOf('}');
      if (start !== -1 && end > start) {
        try { return JSON.parse(t.slice(start, end + 1)); } catch (e2) { /* 아래에서 처리 */ }
      }
      throw new GameError('PARSE', 'AI 응답을 해석하지 못했습니다. 다시 시도해 주세요.');
    }
  }

  function cleanItemList(arr) {
    if (!Array.isArray(arr)) return [];
    return arr.map(function (x) { return cleanStr(x, 30); }).filter(Boolean).slice(0, 5);
  }

  /** 파싱된 객체를 검증하고 안전한 값으로 보정한다. (AI는 가끔 실수하므로 믿지 않는다!) */
  function validateTurn(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      throw new GameError('PARSE', 'AI 응답이 객체 형식이 아닙니다.');
    }
    const narration = typeof obj.narration === 'string' ? obj.narration.trim().slice(0, 2000) : '';
    if (!narration) throw new GameError('PARSE', 'AI 응답에 이야기(narration)가 없습니다.');

    let choices = Array.isArray(obj.choices) ? obj.choices.map(function (c) {
      return cleanStr(typeof c === 'object' && c ? (c.text || '') : c, 80);
    }).filter(Boolean) : [];
    choices = choices.filter(function (c, i) { return choices.indexOf(c) === i; }).slice(0, 4);

    const u = (obj.updates && typeof obj.updates === 'object') ? obj.updates : {};
    const updates = {
      hpChange: clamp(toInt(u.hpChange, 0), -50, 50),
      goldChange: clamp(toInt(u.goldChange, 0), -200, 200),
      addItems: cleanItemList(u.addItems),
      removeItems: cleanItemList(u.removeItems),
      location: cleanStr(u.location, 40),
      questProgress: u.questProgress === undefined || u.questProgress === null
        ? null : clamp(toInt(u.questProgress, 0), 0, 100)
    };
    const gameOver = obj.gameOver === true;
    if (!gameOver && choices.length < 2) {
      // 선택지가 부족하면 기본 선택지로 채운다 (자유 입력은 항상 가능)
      const fillers = ['주변을 자세히 살펴본다', '조심스럽게 앞으로 나아간다'];
      fillers.forEach(function (f) { if (choices.length < 2 && choices.indexOf(f) === -1) choices.push(f); });
    }
    return {
      narration: narration,
      choices: gameOver ? [] : choices,
      updates: updates,
      memory: cleanStr(obj.memory, MAX_MEMORY_CHARS),
      gameOver: gameOver,
      ending: cleanStr(obj.ending, 40)
    };
  }

  // ───────────────────────────── 상태 갱신 ─────────────────────────────
  /**
   * updates를 상태에 반영한 "새 상태"를 반환한다. (원본은 바꾸지 않음 = 불변성)
   * AI 모드와 데모 모드가 같은 함수를 사용한다.
   */
  function applyUpdates(state, updates) {
    const s = deepClone(state);
    const u = updates || {};
    const p = s.player;
    p.hp = clamp(p.hp + toInt(u.hpChange, 0), 0, p.maxHp);
    p.gold = Math.max(0, p.gold + toInt(u.goldChange, 0));

    (u.removeItems || []).forEach(function (item) {
      const idx = s.inventory.indexOf(item);
      if (idx !== -1) s.inventory.splice(idx, 1);
    });
    (u.addItems || []).forEach(function (item) {
      if (item && s.inventory.length < MAX_INVENTORY) s.inventory.push(item);
    });
    if (u.location) s.location = u.location;
    if (u.questProgress !== null && u.questProgress !== undefined) {
      s.quest.progress = clamp(toInt(u.questProgress, s.quest.progress), 0, 100);
    }
    if (p.hp <= 0) {
      s.gameOver = true;
      if (!s.ending) s.ending = '쓰러진 모험가';
    }
    return s;
  }

  /** AI 한 턴의 결과(검증된 turn)를 상태에 반영 + 기록/요약 관리 */
  function applyAiTurn(state, action, turn) {
    let s = applyUpdates(state, turn.updates);
    s.turn += 1;
    if (action) s.log.push({ type: 'action', text: action });
    s.log.push({ type: 'narration', text: turn.narration });
    s.choices = turn.choices.slice();
    if (turn.memory) s.memory = turn.memory;
    s = compactHistory(s, action || '(시작)', turn.narration);
    if (turn.gameOver) {
      s.gameOver = true;
      s.ending = turn.ending || s.ending || '모험의 끝';
    }
    if (s.gameOver) s.choices = [];
    return s;
  }

  /** 최근 기록은 MAX_RECENT_TURNS개만 유지하고, 각 항목도 짧게 자른다 → 토큰 절약 */
  function compactHistory(state, action, narration) {
    const s = state;
    s.recent.push({ action: cleanStr(action, 100), narration: cleanStr(narration, 300) });
    while (s.recent.length > MAX_RECENT_TURNS) {
      const old = s.recent.shift();
      // AI가 memory를 안 줬을 때를 대비해 아주 짧은 요약을 직접 붙여 둔다
      if (!s.memory) s.memory = cleanStr(old.narration, 150);
    }
    if (s.memory.length > MAX_MEMORY_CHARS) s.memory = s.memory.slice(-MAX_MEMORY_CHARS);
    if (s.log.length > 200) s.log = s.log.slice(-200);
    return s;
  }

  // ───────────────────────────── 에러 처리 ─────────────────────────────
  function GameError(code, message) {
    this.name = 'GameError';
    this.code = code;
    this.message = message;
  }
  GameError.prototype = Object.create(Error.prototype);
  GameError.prototype.constructor = GameError;

  /**
   * HTTP 상태코드/응답 body/네트워크 오류를 한국어 메시지로 바꾼다.
   * info: { status, body(객체 또는 문자열), networkError(bool), timeout(bool) }
   */
  function classifyApiError(info) {
    info = info || {};
    if (info.timeout) {
      return new GameError('TIMEOUT', '응답 시간이 초과되었습니다. 네트워크가 느리거나 서버가 바쁩니다. 잠시 후 다시 시도하세요.');
    }
    if (info.networkError) {
      return new GameError('NETWORK',
        'Gemini 서버에 연결할 수 없습니다. 인터넷 연결을 확인하세요. 사지방 등에서 사이트가 차단된 경우일 수 있습니다 → "데모 모드"로 플레이해 보세요.');
    }
    const status = info.status || 0;
    let msg = '';
    let reason = '';
    const body = info.body;
    if (body && typeof body === 'object' && body.error) {
      msg = String(body.error.message || '');
      const details = Array.isArray(body.error.details) ? body.error.details : [];
      details.forEach(function (d) { if (d && d.reason) reason = d.reason; });
      if (!reason && body.error.status) reason = String(body.error.status);
    } else if (typeof body === 'string') {
      msg = body;
    }
    const all = (msg + ' ' + reason).toUpperCase();

    if (all.indexOf('API_KEY_INVALID') !== -1 || all.indexOf('API KEY NOT VALID') !== -1 ||
        (status === 400 && all.indexOf('API KEY') !== -1)) {
      return new GameError('BAD_KEY', 'API 키가 올바르지 않습니다. 설정에서 키를 다시 확인하세요 (앞뒤 공백 주의).');
    }
    if (status === 401 || status === 403) {
      return new GameError('BAD_KEY', 'API 키 권한이 없습니다. 키가 만료·삭제되었거나 Gemini API 사용이 허용되지 않은 키입니다.');
    }
    if (status === 429 || all.indexOf('RESOURCE_EXHAUSTED') !== -1) {
      return new GameError('QUOTA', '사용 한도(무료 할당량)를 초과했습니다. 1분 정도 기다렸다가 다시 시도하거나, 내일 다시 이용하세요.');
    }
    if (status === 404) {
      return new GameError('BAD_MODEL', '모델을 찾을 수 없습니다. 설정에서 모델 이름을 확인하세요 (예: ' + DEFAULT_MODEL + ').');
    }
    if (status === 400) {
      return new GameError('BAD_REQUEST', '요청 형식 오류(400)입니다. 모델 이름을 바꿔 보거나 다시 시도하세요. ' + (msg ? '(' + msg.slice(0, 120) + ')' : ''));
    }
    if (status >= 500) {
      return new GameError('SERVER', 'Gemini 서버가 일시적으로 불안정합니다(' + status + '). 잠시 후 다시 시도하세요.');
    }
    return new GameError('UNKNOWN', '알 수 없는 오류가 발생했습니다' + (status ? ' (' + status + ')' : '') + '. 다시 시도하세요.');
  }

  // ───────────────────────────── 저장/불러오기 ─────────────────────────────
  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  function base64ToUtf8(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  /** 세이브 데이터가 올바른지 검사하고 누락된 값은 채워서 반환. 이상하면 에러. */
  function validateSave(obj) {
    if (!obj || typeof obj !== 'object') throw new GameError('BAD_SAVE', '세이브 데이터가 올바르지 않습니다.');
    if (obj.version !== SAVE_VERSION) throw new GameError('BAD_SAVE', '지원하지 않는 세이브 버전입니다.');
    const p = obj.player;
    if (!p || typeof p !== 'object' || !CLASSES[p.classId]) {
      throw new GameError('BAD_SAVE', '세이브 데이터의 캐릭터 정보가 손상되었습니다.');
    }
    const base = createInitialState(p.name, p.classId, obj.mode);
    const s = Object.assign(base, obj);
    s.player = Object.assign(base.player, p);
    s.player.maxHp = Math.max(1, toInt(s.player.maxHp, 100));
    s.player.hp = clamp(toInt(s.player.hp, s.player.maxHp), 0, s.player.maxHp);
    s.player.gold = Math.max(0, toInt(s.player.gold, 0));
    s.inventory = Array.isArray(s.inventory) ? s.inventory.map(function (x) { return cleanStr(x, 30); }).filter(Boolean).slice(0, MAX_INVENTORY) : [];
    s.recent = Array.isArray(s.recent) ? s.recent.slice(-MAX_RECENT_TURNS) : [];
    s.log = Array.isArray(s.log) ? s.log.slice(-200) : [];
    s.choices = Array.isArray(s.choices) ? s.choices.slice(0, 4) : [];
    s.memory = typeof s.memory === 'string' ? s.memory.slice(0, MAX_MEMORY_CHARS) : '';
    if (!s.quest || typeof s.quest !== 'object') s.quest = base.quest;
    return s;
  }

  /** 상태 → 복사/붙여넣기 가능한 세이브 코드 문자열 */
  function encodeSave(state) {
    return 'ATA1.' + utf8ToBase64(JSON.stringify(state));
  }
  /** 세이브 코드 또는 JSON 문자열 → 상태 */
  function decodeSave(text) {
    if (typeof text !== 'string' || !text.trim()) throw new GameError('BAD_SAVE', '세이브 코드가 비어 있습니다.');
    const t = text.trim();
    let obj;
    try {
      if (t.charAt(0) === '{') obj = JSON.parse(t);
      else obj = JSON.parse(base64ToUtf8(t.replace(/^ATA1\./, '').replace(/\s+/g, '')));
    } catch (e) {
      throw new GameError('BAD_SAVE', '세이브 코드를 읽을 수 없습니다. 전체를 정확히 복사했는지 확인하세요.');
    }
    return validateSave(obj);
  }

  return {
    SAVE_VERSION: SAVE_VERSION,
    DEFAULT_MODEL: DEFAULT_MODEL,
    API_BASE: API_BASE,
    MAX_RECENT_TURNS: MAX_RECENT_TURNS,
    MAX_INPUT_CHARS: MAX_INPUT_CHARS,
    CLASSES: CLASSES,
    WORLD: WORLD,
    RESPONSE_SCHEMA: RESPONSE_SCHEMA,
    GameError: GameError,
    createInitialState: createInitialState,
    buildSystemPrompt: buildSystemPrompt,
    buildUserPrompt: buildUserPrompt,
    buildGeminiRequest: buildGeminiRequest,
    extractTextFromGeminiResponse: extractTextFromGeminiResponse,
    parseModelJson: parseModelJson,
    validateTurn: validateTurn,
    applyUpdates: applyUpdates,
    applyAiTurn: applyAiTurn,
    compactHistory: compactHistory,
    classifyApiError: classifyApiError,
    validateSave: validateSave,
    encodeSave: encodeSave,
    decodeSave: decodeSave
  };
});
