# ⚔️ 엘도라 연대기 — AI 판타지 텍스트 어드벤처

Google Gemini API를 브라우저에서 직접 호출해 즐기는 **한국어 판타지 텍스트 어드벤처 게임**이자, **AI API 연동 기초를 코드로 배우기 위한 학습 프로젝트**입니다.

- **바로 플레이 (GitHub Pages):** https://jrbravo2.github.io/ai-text-adventure/
- **설치·빌드·외부 CDN 없음:** 순수 HTML / CSS / Vanilla JS만으로 제작되어 사지방(사이버지식정보방)이나 스마트폰 브라우저에서도 가볍게 동작합니다.

---

## ✨ 주요 기능

1. **두 가지 플레이 모드**
   - **📖 데모 모드 (API 키 불필요):** 16개 분기 노드와 4가지 엔딩(여명의 영웅 / 안개를 거둔 현자 / 검은 왕좌의 계승자 / 살아남은 정찰병)이 담긴 완성된 스토리. 사지방에서 외부 API가 차단되어 있어도 바로 플레이할 수 있습니다.
   - **✨ AI 모드 (Gemini API):** 내 API 키를 입력하면 AI 게임 마스터(GM)가 매 턴 이야기를 생성합니다. 제시된 2~4개 선택지뿐 아니라 **자유 입력**으로 어떤 행동이든 시도할 수 있습니다.
2. **캐릭터 생성 & RPG 상태창**
   - 이름과 직업(**전사 / 마법사 / 도적**)을 고르면 체력(HP), 힘/지능/민첩, 골드, 시작 아이템이 달라지고 AI 판정에도 반영됩니다.
   - AI가 **Structured JSON** 형식으로 응답하므로 HP 증감, 골드, 인벤토리, 위치 이동, 퀘스트 진행도(0~100%)가 자동으로 게임 상태에 반영됩니다.
   - 최근 4턴 + 누적 줄거리 요약(`memory`)만 프롬프트에 보내 **토큰 사용량을 절약**합니다.
3. **사지방 맞춤형 저장 / 불러오기**
   - 브라우저 자동 저장(`localStorage`)
   - **JSON 파일 내보내기 / 불러오기**
   - **세이브 코드(`ATA1....`) 복사 / 붙여넣기** — PC가 재부팅되어도 메모장이나 메일에 코드만 붙여두면 다음 날 그대로 이어서 플레이할 수 있습니다.

---

## 🎮 플레이 방법

1. [라이브 사이트](https://jrbravo2.github.io/ai-text-adventure/)에 접속합니다.
2. **데모 모드** 또는 **AI 모드**를 고르고, 캐릭터 이름과 직업을 선택한 뒤 **모험 시작하기**를 누릅니다.
3. 선택지 버튼(또는 키보드 숫자 `1`~`4`)을 누르거나 하단 입력창에 원하는 행동을 자유롭게 입력합니다.
4. 인벤토리의 아이템 태그를 클릭하면 `"아이템을(를) 사용한다"` 문구가 입력창에 자동으로 채워집니다.
5. 자리를 비우기 전에 우측 상단 **💾 저장/불러오기**에서 **세이브 코드 복사** 또는 **JSON 다운로드**로 진행 상황을 백업하세요.

---

## 🔑 무료 Gemini API 키 발급 방법 (약 1분)

1. [Google AI Studio (aistudio.google.com/apikey)](https://aistudio.google.com/apikey)에 접속해 Google 계정으로 로그인합니다.
2. **Create API key (API 키 만들기)** 버튼을 누릅니다.
3. 생성된 `AIza...` 형태의 키를 복사합니다.
4. 게임 화면 우측 상단 **⚙️ API 설정**에 붙여넣고 **설정 적용**을 누릅니다.
   - 기본 추천 모델: `gemini-3.5-flash-lite` (무료 티어 지원, 가장 빠르고 가벼움 — 설정에서 `gemini-3.6-flash`, `gemini-4-hydrogen` 등으로 변경 가능)

### ⚠️ API 키 보안 주의사항 (꼭 읽어주세요!)

- **사지방 등 공용 PC에서는 `'이 기기에 저장'` 체크박스를 켜지 마세요!**
  - 기본값은 **꺼짐(OFF)**이며, 이 상태에서는 키가 브라우저 메모리에만 잠시 머물다 탭을 닫으면 즉시 사라집니다.
- **세이브 파일/코드에는 API 키가 절대 포함되지 않습니다.**
- 이 앱은 백엔드 서버 없이 브라우저에서 Google 서버(`generativelanguage.googleapis.com`)로 직접 요청을 보냅니다. 키는 오직 본인 브라우저와 Google 사이에서만 오갑니다.
- 코드를 직접 수정해 GitHub에 올릴 때 **소스 코드 안에 API 키를 절대 적어 커밋하지 마세요.** 만약 실수로 노출되었다면 Google AI Studio에서 즉시 해당 키를 삭제(Delete)하고 새로 발급받으세요.

---

## 📚 코드 공부 가이드 (코딩 복습용)

이 프로젝트는 **"화면 코드"와 "게임 로직/AI 연동 코드"를 분리**해 두어서, 코딩을 오랜만에 다시 보는 분도 차근차근 읽어보기 좋습니다.

### 1. 파일 구조

```text
ai-text-adventure/
├── index.html          # 화면 뼈대 (캐릭터 생성, 게임 UI, 설정/저장 모달)
├── css/
│   └── style.css       # 다크 판타지 테마 & 모바일 반응형 스타일 (외부 라이브러리 0개)
├── js/
│   ├── engine.js       # ★ 핵심! 프롬프트 생성, Gemini 요청 조립, JSON 파싱/검증, 상태 갱신, 세이브
│   ├── demo-story.js   # API 키 없이 동작하는 16개 노드 분기형 데모 스토리
│   └── app.js          # 화면(DOM) 이벤트 처리 및 fetch()로 Gemini API 호출
├── tests/
│   └── engine.test.js  # Node.js 내장 테스트 (외부 API 호출 없이 로직만 검증)
└── README.md
```

### 2. AI 호출 흐름 한눈에 보기

AI 모드에서 플레이어가 행동을 입력하면 아래 순서로 동작합니다 (`js/app.js`의 `runAiTurn` → `js/engine.js`):

```text
[플레이어 행동]
   │
   ▼ 1. 프롬프트 만들기 (engine.js: buildSystemPrompt, buildUserPrompt)
   │    - 시스템 프롬프트: GM 역할, 세계관, 직업 특성, 규칙
   │    - 유저 프롬프트: 현재 HP/골드/인벤토리 + 줄거리 요약(memory) + 최근 4턴 + 이번 행동
   │
   ▼ 2. HTTP 요청 조립 & 전송 (engine.js: buildGeminiRequest → app.js: fetch)
   │    - 엔드포인트: https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent
   │    - 헤더에 x-goog-api-key 로 키 전달 (URL에 넣지 않음!)
   │    - generationConfig.responseMimeType = "application/json"
   │    - generationConfig.responseJsonSchema = RESPONSE_SCHEMA (Structured Output)
   │
   ▼ 3. 응답 추출 & JSON 파싱/검증 (engine.js: extractTextFromGeminiResponse → parseModelJson → validateTurn)
   │    - AI는 가끔 실수하므로 숫자를 허용 범위로 클램프(clamp)하고 누락 필드를 안전하게 보정
   │
   ▼ 4. 게임 상태에 반영 (engine.js: applyAiTurn → applyUpdates)
   │    - 원본 객체를 건드리지 않고 새 상태 객체를 생성(불변성)
   │    - 최근 턴 기록을 4개로 유지(compactHistory)해 토큰 폭증 방지
   │
   ▼ 5. 화면 렌더링 (app.js: renderGame)
```

### 3. 테스트 실행해 보기

Node.js(v18 이상)만 있으면 별도 패키지 설치(`npm install`) 없이 바로 테스트를 돌릴 수 있습니다.

```bash
node --test tests/engine.test.js
```

실제 API를 호출하지 않고 가짜 응답 데이터로 파싱·검증·상태 갱신·세이브/로드·데모 스토리 무결성을 1초 안에 확인합니다.

---

### 🛠️ 직접 해보는 미니 연습문제 (4단계)

코드를 직접 고쳐보며 감각을 되살려 보세요!

1. **연습 1 — 새 직업 추가하기 (난이도 ★☆☆)**
   - `js/engine.js`의 `CLASSES` 객체에 `paladin`(성기사) 또는 `archer`(궁수)를 추가해 보세요.
   - `app.js`가 `CLASSES`를 자동으로 읽어 카드를 그리므로 `engine.js`만 고쳐도 화면에 바로 나타납니다!
2. **연습 2 — 세계관 바꾸기 (난이도 ★☆☆)**
   - `js/engine.js`의 `WORLD` 객체(`name`, `setting`, `mainQuest`)를 **사이버펑크 서울**, **조선시대 퇴마록**, **우주선 탈출기** 등으로 바꿔보세요.
   - AI 모드에서 완전히 다른 장르의 게임이 됩니다.
3. **연습 3 — 시스템 프롬프트 튜닝하기 (난이도 ★★☆)**
   - `js/engine.js`의 `buildSystemPrompt()` 규칙을 수정해 보세요.
   - 예: `"NPC 대사에는 반드시 말투 개성을 살려라"`, `"전투는 주사위(1~20) 굴림 결과를 괄호로 표시하라"` 등을 추가하고 AI 응답이 어떻게 바뀌는지 관찰해 보세요.
4. **연습 4 — 데모 스토리에 비밀 방 추가하기 (난이도 ★★☆)**
   - `js/demo-story.js`의 `NODES`에 새 노드를 하나 만들고 기존 선택지에서 연결해 보세요.
   - 수정 후 `node --test tests/engine.test.js`를 실행하면 끊어진 링크(`next`)가 없는지 자동으로 검사해 줍니다!
