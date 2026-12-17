/*
 * tests/engine.test.js — Node.js 내장 모듈(node:test, node:assert)로 실행하는 단위 테스트
 *
 * 실행 방법:
 *   node --test tests/engine.test.js
 *
 * 외부 API(Gemini)를 실제로 호출하지 않고, 프롬프트 생성·응답 파싱·검증·상태 갱신·
 * 에러 분류·세이브/로드·데모 스토리 그래프 무결성을 빠르게 검증합니다.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Engine = require('../js/engine.js');
const DemoStory = require('../js/demo-story.js');

// ───────────────────────────── 1. 캐릭터 생성 ─────────────────────────────
test('createInitialState: 각 직업별 초기 능력치·골드·인벤토리 설정', () => {
  const warrior = Engine.createInitialState('아린', 'warrior', 'ai');
  assert.equal(warrior.player.name, '아린');
  assert.equal(warrior.player.classId, 'warrior');
  assert.equal(warrior.player.hp, 120);
  assert.equal(warrior.player.maxHp, 120);
  assert.equal(warrior.player.str, 8);
  assert.equal(warrior.player.gold, 20);
  assert.ok(warrior.inventory.includes('낡은 장검'));
  assert.equal(warrior.mode, 'ai');

  const mage = Engine.createInitialState('  ', 'mage', 'demo');
  assert.equal(mage.player.name, '이름없는 모험가');
  assert.equal(mage.player.int, 9);
  assert.equal(mage.mode, 'demo');

  const rogue = Engine.createInitialState('아주긴이름테스트123456789', 'rogue', 'ai');
  assert.equal(rogue.player.name.length, 12);
  assert.equal(rogue.player.agi, 9);

  assert.throws(() => Engine.createInitialState('테스트', 'unknown_class', 'ai'), /알 수 없는 직업/);
});

// ───────────────────────────── 2. 프롬프트 & Gemini 요청 생성 ─────────────────────────────
test('buildSystemPrompt & buildUserPrompt: 직업 특성, 상태, 요약, 최근 기록 포함', () => {
  const state = Engine.createInitialState('카엘', 'mage', 'ai');
  state.memory = '마을 노파에게 검은 수정의 소문을 들었다.';
  state.recent.push({ action: '여관에 들어간다', narration: '어두운 여관에 정찰병이 앉아 있다.' });
  state.turn = 1;

  const sys = Engine.buildSystemPrompt(state);
  assert.ok(sys.includes('카엘'));
  assert.ok(sys.includes('마법사'));
  assert.ok(sys.includes(Engine.WORLD.name));

  const user = Engine.buildUserPrompt(state, '정찰병에게 말을 건다');
  assert.ok(user.includes('HP 80/80'));
  assert.ok(user.includes('마을 노파에게 검은 수정의 소문을 들었다.'));
  assert.ok(user.includes('여관에 들어간다'));
  assert.ok(user.includes('[플레이어의 행동] 정찰병에게 말을 건다'));
});

test('buildGeminiRequest: 헤더(x-goog-api-key), URL, structured output 스키마 구성', () => {
  const state = Engine.createInitialState('아린', 'warrior', 'ai');
  const req = Engine.buildGeminiRequest(state, '', 'TEST_FAKE_KEY_123', 'gemini-3.5-flash-lite');

  assert.equal(
    req.url,
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent'
  );
  // API 키는 URL 쿼리가 아니라 헤더에 들어가야 한다
  assert.equal(req.headers['x-goog-api-key'], 'TEST_FAKE_KEY_123');
  assert.ok(!req.url.includes('TEST_FAKE_KEY_123'));
  assert.equal(req.body.contents[0].role, 'user');
  assert.equal(req.body.generationConfig.responseMimeType, 'application/json');
  assert.deepEqual(req.body.generationConfig.responseJsonSchema, Engine.RESPONSE_SCHEMA);
});

// ───────────────────────────── 3. 응답 추출 & JSON 파싱 ─────────────────────────────
test('extractTextFromGeminiResponse: 정상 텍스트 추출 및 thought 파트 제외', () => {
  const mockResp = {
    candidates: [
      {
        finishReason: 'STOP',
        content: {
          parts: [
            { text: '내부 추론 내용...', thought: true },
            { text: '{"narration":"안개가 걷힌다."}' }
          ]
        }
      }
    ]
  };
  assert.equal(Engine.extractTextFromGeminiResponse(mockResp), '{"narration":"안개가 걷힌다."}');
});

test('extractTextFromGeminiResponse: 차단/빈 응답/MAX_TOKENS 에러 처리', () => {
  assert.throws(
    () => Engine.extractTextFromGeminiResponse({ promptFeedback: { blockReason: 'SAFETY' } }),
    (err) => err instanceof Engine.GameError && err.code === 'BLOCKED_CONTENT'
  );
  assert.throws(
    () => Engine.extractTextFromGeminiResponse({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [] } }] }),
    (err) => err instanceof Engine.GameError && err.code === 'PARSE'
  );
  assert.throws(
    () => Engine.extractTextFromGeminiResponse({ candidates: [] }),
    (err) => err instanceof Engine.GameError && err.code === 'EMPTY'
  );
});

test('parseModelJson: 순수 JSON, ```json 코드블록, 앞뒤 잡담 포함 케이스 파싱', () => {
  assert.deepEqual(Engine.parseModelJson('{"narration":"안녕"}'), { narration: '안녕' });
  assert.deepEqual(
    Engine.parseModelJson('여기 응답입니다:\n```json\n{"narration":"숲길"}\n```'),
    { narration: '숲길' }
  );
  assert.deepEqual(
    Engine.parseModelJson('설명 텍스트 {"narration":"동굴","gameOver":false} 끝!'),
    { narration: '동굴', gameOver: false }
  );
  assert.throws(
    () => Engine.parseModelJson('이건 JSON이 아닙니다'),
    (err) => err instanceof Engine.GameError && err.code === 'PARSE'
  );
});

// ───────────────────────────── 4. 턴 검증 & 보정 ─────────────────────────────
test('validateTurn: 범위 초과 보정, 중복 선택지 제거, 최소 선택지 보충', () => {
  const turn = Engine.validateTurn({
    narration: '  고블린이 나타났다!  ',
    choices: ['공격한다', '공격한다'], // 중복 제거 후 1개만 남음 → 기본 선택지 1개 보충
    updates: {
      hpChange: -999,       // -50으로 클램프
      goldChange: 5000,     // 200으로 클램프
      addItems: ['녹슨 열쇠', '', '   '],
      removeItems: ['낡은 장검'],
      location: '고블린 굴',
      questProgress: 150    // 100으로 클램프
    },
    memory: '고블린과 조우했다.',
    gameOver: false
  });

  assert.equal(turn.narration, '고블린이 나타났다!');
  assert.equal(turn.choices.length, 2);
  assert.equal(turn.choices[0], '공격한다');
  assert.equal(turn.updates.hpChange, -50);
  assert.equal(turn.updates.goldChange, 200);
  assert.deepEqual(turn.updates.addItems, ['녹슨 열쇠']);
  assert.deepEqual(turn.updates.removeItems, ['낡은 장검']);
  assert.equal(turn.updates.location, '고블린 굴');
  assert.equal(turn.updates.questProgress, 100);
});

test('validateTurn: gameOver=true 이면 choices를 빈 배열로 비운다', () => {
  const turn = Engine.validateTurn({
    narration: '검은 수정을 파괴했다!',
    choices: ['계속하기'],
    updates: { questProgress: 100 },
    memory: '모험 완료',
    gameOver: true,
    ending: '여명의 영웅'
  });
  assert.equal(turn.gameOver, true);
  assert.deepEqual(turn.choices, []);
  assert.equal(turn.ending, '여명의 영웅');
});

// ───────────────────────────── 5. 상태 갱신 & 히스토리 압축 ─────────────────────────────
test('applyUpdates: 불변성 유지, HP/골드/인벤토리/위치/퀘스트 반영 및 사망 판정', () => {
  const s0 = Engine.createInitialState('아린', 'warrior', 'ai');
  const s1 = Engine.applyUpdates(s0, {
    hpChange: -30,
    goldChange: -100, // 골드는 0 미만으로 내려가지 않음
    addItems: ['은빛 부적'],
    removeItems: ['치유 물약'],
    location: '북쪽 숲',
    questProgress: 40
  });

  // 원본 불변성 확인
  assert.equal(s0.player.hp, 120);
  assert.equal(s0.player.gold, 20);
  assert.ok(s0.inventory.includes('치유 물약'));

  // 새 상태 확인
  assert.equal(s1.player.hp, 90);
  assert.equal(s1.player.gold, 0);
  assert.ok(!s1.inventory.includes('치유 물약'));
  assert.ok(s1.inventory.includes('은빛 부적'));
  assert.equal(s1.location, '북쪽 숲');
  assert.equal(s1.quest.progress, 40);
  assert.equal(s1.gameOver, false);

  // HP가 0 이하가 되면 자동 gameOver
  const sDead = Engine.applyUpdates(s1, { hpChange: -200 });
  assert.equal(sDead.player.hp, 0);
  assert.equal(sDead.gameOver, true);
  assert.equal(sDead.ending, '쓰러진 모험가');
});

test('applyAiTurn & compactHistory: 최근 기록이 MAX_RECENT_TURNS로 제한됨', () => {
  let state = Engine.createInitialState('카엘', 'mage', 'ai');
  for (let i = 1; i <= 7; i++) {
    const turn = Engine.validateTurn({
      narration: `턴 ${i}의 이야기입니다.`,
      choices: ['앞으로 간다', '주변을 살핀다'],
      updates: { goldChange: 5 },
      memory: `턴 ${i}까지의 요약`,
      gameOver: false
    });
    state = Engine.applyAiTurn(state, `행동 ${i}`, turn);
  }
  assert.equal(state.turn, 7);
  assert.equal(state.recent.length, Engine.MAX_RECENT_TURNS);
  assert.equal(state.recent[0].action, '행동 4');
  assert.equal(state.recent[3].action, '행동 7');
  assert.equal(state.memory, '턴 7까지의 요약');
});

// ───────────────────────────── 6. API 에러 분류 ─────────────────────────────
test('classifyApiError: 잘못된 키, 할당량 초과, 404 모델, 네트워크/타임아웃 한국어 분류', () => {
  const badKey = Engine.classifyApiError({
    status: 400,
    body: { error: { message: 'API key not valid. Please pass a valid API key.', details: [{ reason: 'API_KEY_INVALID' }] } }
  });
  assert.equal(badKey.code, 'BAD_KEY');

  const quota = Engine.classifyApiError({ status: 429, body: { error: { status: 'RESOURCE_EXHAUSTED' } } });
  assert.equal(quota.code, 'QUOTA');

  const notFound = Engine.classifyApiError({ status: 404, body: {} });
  assert.equal(notFound.code, 'BAD_MODEL');

  const net = Engine.classifyApiError({ networkError: true });
  assert.equal(net.code, 'NETWORK');
  assert.ok(net.message.includes('데모 모드'));

  const timeout = Engine.classifyApiError({ timeout: true });
  assert.equal(timeout.code, 'TIMEOUT');
});

// ───────────────────────────── 7. 세이브 / 로드 ─────────────────────────────
test('encodeSave & decodeSave: 한글 포함 상태의 코드 및 JSON 왕복 테스트', () => {
  const s0 = Engine.createInitialState('홍길동', 'rogue', 'ai');
  const s1 = Engine.applyUpdates(s0, { hpChange: -15, goldChange: 30, addItems: ['비밀 열쇠'], location: '지하수로' });

  // 세이브 코드(ATA1.base64) 왕복
  const code = Engine.encodeSave(s1);
  assert.ok(code.startsWith('ATA1.'));
  const decodedFromCode = Engine.decodeSave(code);
  assert.equal(decodedFromCode.player.name, '홍길동');
  assert.equal(decodedFromCode.player.hp, 80);
  assert.equal(decodedFromCode.player.gold, 70);
  assert.equal(decodedFromCode.location, '지하수로');
  assert.ok(decodedFromCode.inventory.includes('비밀 열쇠'));

  // 순수 JSON 문자열 왕복
  const decodedFromJson = Engine.decodeSave(JSON.stringify(s1));
  assert.equal(decodedFromJson.player.name, '홍길동');

  // 잘못된 세이브 거부
  assert.throws(() => Engine.decodeSave('INVALID_DATA'), (e) => e.code === 'BAD_SAVE');
  assert.throws(() => Engine.decodeSave(JSON.stringify({ version: 999 })), (e) => e.code === 'BAD_SAVE');
});

// ───────────────────────────── 8. 데모 스토리 무결성 ─────────────────────────────
test('DemoStory: 12개 이상 노드, 다중 엔딩, 모든 next 포인터 유효성 검증', () => {
  const nodeIds = Object.keys(DemoStory.NODES);
  assert.ok(nodeIds.length >= 12, `노드 수가 부족함: ${nodeIds.length}`);

  const endings = nodeIds.filter((id) => Boolean(DemoStory.NODES[id].ending));
  assert.ok(endings.length >= 3, `엔딩 수가 부족함: ${endings.length}`);

  // 모든 선택지의 next 노드가 실제로 존재하는지 확인
  nodeIds.forEach((id) => {
    const node = DemoStory.NODES[id];
    (node.choices || []).forEach((c) => {
      assert.ok(DemoStory.NODES[c.next], `노드 ${id}의 선택지가 없는 노드(${c.next})를 가리킴`);
    });
  });

  // 실제 플레이 시뮬레이션 (시작 → 여관 → 지도 구매 → 숲 → 갈림길 → 비밀수로 → 대강당 → 제단 → 엔딩)
  let state = Engine.createInitialState('테스트', 'warrior', 'demo');
  state = DemoStory.startDemo(state).state;
  assert.equal(state.demoNode, 'start');
  assert.ok(state.choices.length >= 2);

  // 선택지 0: 여관
  state = DemoStory.stepDemo(state, state.choices[0], 0).state;
  assert.equal(state.demoNode, 'tavern');

  // 선택지 0: 지하수로 지도 구매 (-10골드)
  state = DemoStory.stepDemo(state, state.choices[0], 0).state;
  assert.equal(state.demoNode, 'tavern_map');
  assert.ok(state.inventory.includes('지하수로 지도'));
  assert.equal(state.player.gold, 10);

  // 끝까지 진행해서 엔딩 도달 확인 (무한 루프 방지 20턴 제한)
  let safety = 0;
  while (!state.gameOver && safety < 20) {
    state = DemoStory.stepDemo(state, state.choices[0], 0).state;
    safety++;
  }
  assert.equal(state.gameOver, true);
  assert.ok(state.ending.length > 0);
});
