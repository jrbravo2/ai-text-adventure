/*
 * demo-story.js — API 키 없이도 바로 즐길 수 있는 분기형 데모 스토리
 *
 * AI 모드와 완전히 같은 게임 상태(HP, 골드, 인벤토리, 위치, 퀘스트 진행도)를 사용합니다.
 * 사지방 등에서 외부 API가 차단되었거나, 먼저 게임을 체험해 보고 싶을 때 사용하세요.
 *
 * 구조:
 *   NODES[nodeId] = {
 *     location: '위치 이름',
 *     questProgress: 0~100,
 *     narration: '이야기 텍스트' (또는 state를 받는 함수),
 *     ending: '엔딩 이름' (엔딩 노드일 때만),
 *     choices: [
 *       {
 *         text: '선택지 문장',
 *         next: '다음 노드 ID',
 *         condition: (state) => boolean,        // 선택사항: 조건 충족 시에만 표시
 *         updates: { hpChange, goldChange, addItems, removeItems, ... } // 또는 함수
 *       }
 *     ]
 *   }
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./engine.js'));
  } else {
    root.DemoStory = factory(root.Engine);
  }
})(typeof self !== 'undefined' ? self : this, function (Engine) {
  'use strict';

  function hasItem(state, name) {
    return Array.isArray(state.inventory) && state.inventory.indexOf(name) !== -1;
  }

  const NODES = {
    start: {
      location: '안개 낀 마을 입구',
      questProgress: 5,
      narration: function (state) {
        const cls = Engine.CLASSES[state.player.classId];
        return `차가운 잿빛 안개가 엘도라 왕국의 국경 마을을 감싸고 있습니다. ${state.player.name} ${cls.name}님, 낡은 목재 표지판 아래 서 있던 마을 노파가 떨리는 손으로 당신의 소매를 붙잡습니다. "북쪽 폐허의 성에서 '검은 수정'이 깨어난 뒤로 낮에도 해가 뜨지 않소… 제발 이 안개를 거두어 주시오."`;
      },
      choices: [
        {
          text: '마을 여관 "잿빛 등불"로 들어가 소문을 수집한다',
          next: 'tavern',
          updates: { questProgress: 15 }
        },
        {
          text: '안개 마을 상점가에 들러 장비를 정비한다',
          next: 'market',
          updates: { questProgress: 15 }
        },
        {
          text: '지체할 시간이 없다. 곧장 북쪽 안개 숲으로 향한다',
          next: 'mist_forest',
          updates: { questProgress: 30 }
        }
      ]
    },

    tavern: {
      location: "여관 '잿빛 등불'",
      questProgress: 15,
      narration: '촛불 몇 자루만 흔들리는 어두운 여관 안. 구석 자리의 부상당한 정찰병이 성의 비밀 통로 지도를 만지작거리고 있고, 난롯가의 음유시인은 고대 엘도라의 정화 노래를 낮게 읊조리고 있습니다.',
      choices: [
        {
          text: '정찰병에게 10골드를 건네고 지하수로 지도를 산다 (-10골드)',
          next: 'tavern_map',
          condition: function (s) { return s.player.gold >= 10; },
          updates: { goldChange: -10, addItems: ['지하수로 지도'], questProgress: 25 }
        },
        {
          text: '음유시인의 노래에 귀 기울여 고대 정화 문구를 익힌다',
          next: 'tavern_lore',
          updates: { addItems: ['정화의 문구'], questProgress: 25 }
        },
        {
          text: '충분한 정보를 얻었다. 북쪽 숲으로 출발한다',
          next: 'mist_forest',
          updates: { questProgress: 30 }
        }
      ]
    },

    tavern_map: {
      location: "여관 '잿빛 등불'",
      questProgress: 25,
      narration: '정찰병이 양피지 지도를 건네며 속삭입니다. "정문은 저주받은 돌 골렘이 지키고 있소. 이 지도대로 북쪽 숲 갈림길에서 지하수로로 들어가면 성 내부로 곧장 숨어들 수 있을 거요." 당신은 지도를 품에 소중히 넣었습니다.',
      choices: [
        {
          text: '출발 전 마을 상점가에 들러 물자를 챙긴다',
          next: 'market'
        },
        {
          text: '지도를 믿고 곧바로 북쪽 안개 숲으로 향한다',
          next: 'mist_forest',
          updates: { questProgress: 35 }
        }
      ]
    },

    tavern_lore: {
      location: "여관 '잿빛 등불'",
      questProgress: 25,
      narration: function (s) {
        const bonus = s.player.classId === 'mage'
          ? '마법사인 당신은 노래 속에 숨겨진 고대 룬 문자의 발음까지 완벽하게 해독해 냈습니다!'
          : '당신은 음유시인이 불러준 오래된 빛의 시구를 수첩에 꼼꼼히 받아 적었습니다.';
        return bonus + ' "검은 수정을 부수는 것 외에도, 본래의 빛으로 정화하는 길이 있다고 전해지오." 음유시인이 의미심장하게 미소 짓습니다.';
      },
      choices: [
        {
          text: '출발 전 마을 상점가에 들른다',
          next: 'market'
        },
        {
          text: '고대의 단서를 품고 북쪽 안개 숲으로 향한다',
          next: 'mist_forest',
          updates: { questProgress: 35 }
        }
      ]
    },

    market: {
      location: '안개 마을 상점가',
      questProgress: 20,
      narration: '안개 속에서 유일하게 등불을 켜 둔 떠돌이 상인이 수레를 펼치고 있습니다. 선반 위에는 붉은 치유 물약과 은은하게 빛나는 은빛 부적이 놓여 있습니다. "성으로 가신다면 저주를 막아줄 물건 하나쯤은 챙기시죠."',
      choices: [
        {
          text: '치유 물약을 구매한다 (-15골드)',
          next: 'mist_forest',
          condition: function (s) { return s.player.gold >= 15; },
          updates: { goldChange: -15, addItems: ['치유 물약'], questProgress: 35 }
        },
        {
          text: '고대의 은빛 부적을 구매한다 (-20골드)',
          next: 'mist_forest',
          condition: function (s) { return s.player.gold >= 20; },
          updates: { goldChange: -20, addItems: ['은빛 부적'], questProgress: 35 }
        },
        {
          text: '[도적 특기] 상인의 약점을 짚어 반값에 은빛 부적을 흥정한다 (-10골드)',
          next: 'mist_forest',
          condition: function (s) { return s.player.classId === 'rogue' && s.player.gold >= 10; },
          updates: { goldChange: -10, addItems: ['은빛 부적'], questProgress: 35 }
        },
        {
          text: '골드를 아끼고 곧바로 북쪽 안개 숲으로 향한다',
          next: 'mist_forest',
          updates: { questProgress: 35 }
        }
      ]
    },

    mist_forest: {
      location: '안개 낀 북쪽 숲',
      questProgress: 35,
      narration: '뒤틀린 고목들 사이로 발목까지 차오르는 안개가 흐릅니다. 얼마 지나지 않아 숲길 한가운데에서 고블린 약탈자 셋이 버려진 왕실 보급 마차를 뒤지고 있는 장면이 눈에 들어옵니다!',
      choices: [
        {
          text: '정면으로 돌격해 고블린들을 물리친다',
          next: 'forest_crossroad',
          updates: function (s) {
            const dmg = s.player.classId === 'warrior' ? -8 : -18;
            return { hpChange: dmg, goldChange: 25, addItems: ['성수'], questProgress: 50 };
          }
        },
        {
          text: '나무 그림자에 숨어 마차 뒤편의 보급품만 몰래 챙긴다',
          next: 'forest_crossroad',
          updates: function (s) {
            const dmg = s.player.classId === 'rogue' ? 0 : -10;
            return { hpChange: dmg, addItems: ['성수'], questProgress: 50 };
          }
        },
        {
          text: '마법의 섬광으로 고블린들을 혼비백산 쫓아낸다',
          next: 'forest_crossroad',
          updates: function (s) {
            const dmg = s.player.classId === 'mage' ? -3 : -14;
            return { hpChange: dmg, goldChange: 20, questProgress: 50 };
          }
        }
      ]
    },

    forest_crossroad: {
      location: '숲의 갈림길',
      questProgress: 50,
      narration: '안개가 잠시 걷히자 절벽 위에 솟은 폐허의 성이 붉은 달빛 아래 모습을 드러냅니다. 왼편에는 고블린들이 보물을 숨겨 둔 듯한 어두운 동굴이, 오른편에는 성 정문으로 이어지는 돌계단이 보입니다.',
      choices: [
        {
          text: '왼편 고블린 동굴을 탐색해 유용한 장비를 찾아본다',
          next: 'goblin_cave',
          updates: { questProgress: 60 }
        },
        {
          text: '오른편 돌계단을 올라 폐허의 성 정문으로 향한다',
          next: 'ruined_gate',
          updates: { questProgress: 65 }
        },
        {
          text: '[비밀 경로] 지하수로 지도를 따라 성벽 아래 수로로 잠입한다',
          next: 'secret_sewer',
          condition: function (s) { return hasItem(s, '지하수로 지도') || s.player.classId === 'rogue'; },
          updates: { questProgress: 70 }
        }
      ]
    },

    goblin_cave: {
      location: '고블린 동굴',
      questProgress: 60,
      narration: '축축한 동굴 깊숙한 곳, 거대한 동굴 오우거가 코를 골며 잠들어 있습니다. 그 옆의 낡은 보물상자 틈새로 황금빛 검자루와 동전들이 반짝이고 있습니다.',
      choices: [
        {
          text: '숨을 죽이고 상자에서 빛의 검과 금화를 챙긴다',
          next: 'ruined_gate',
          updates: function (s) {
            const dmg = s.player.classId === 'rogue' ? -5 : -12;
            return { hpChange: dmg, goldChange: 35, addItems: ['빛의 검'], questProgress: 65 };
          }
        },
        {
          text: '치유 물약을 마셔 상처를 회복한 뒤 성 정문으로 향한다',
          next: 'ruined_gate',
          condition: function (s) { return hasItem(s, '치유 물약'); },
          updates: { hpChange: 35, removeItems: ['치유 물약'], questProgress: 65 }
        },
        {
          text: '오우거를 깨우기 전에 조용히 나와 성 정문으로 이동한다',
          next: 'ruined_gate',
          updates: { questProgress: 65 }
        }
      ]
    },

    secret_sewer: {
      location: '성 지하 비밀 수로',
      questProgress: 70,
      narration: '차가운 지하수를 건너 쇠창살을 빠져나오자, 경비가 전혀 없는 성 지하 통로가 나타납니다! 벽면에는 선대 국왕이 남긴 벽화가 새겨져 있습니다. "검은 수정은 본래 왕국의 수호석이었으나 마왕의 원념에 물들었다…"',
      choices: [
        {
          text: '벽화의 비밀을 머릿속에 새기고 성 대강당으로 올라간다',
          next: 'castle_hall',
          updates: { addItems: ['수정의 약점 기록'], questProgress: 80 }
        },
        {
          text: '잠시 숨을 고르며 체력을 회복한 뒤 대강당으로 이동한다 (+15 HP)',
          next: 'castle_hall',
          updates: { hpChange: 15, questProgress: 80 }
        }
      ]
    },

    ruined_gate: {
      location: '폐허가 된 성 정문',
      questProgress: 65,
      narration: '무너진 성문 앞을 3미터 높이의 저주받은 돌 골렘이 가로막고 있습니다. 붉게 빛나는 두 눈이 당신을 포착하자, 거대한 돌주먹이 지면을 울리며 치켜올려집니다!',
      choices: [
        {
          text: '정면에서 맞서 싸워 돌 골렘의 핵을 부순다',
          next: 'castle_hall',
          updates: function (s) {
            const hasSword = hasItem(s, '빛의 검');
            const dmg = hasSword ? -10 : (s.player.classId === 'warrior' ? -15 : -25);
            return { hpChange: dmg, goldChange: 30, questProgress: 80 };
          }
        },
        {
          text: '은빛 부적의 빛으로 골렘의 저주를 무력화한다',
          next: 'castle_hall',
          condition: function (s) { return hasItem(s, '은빛 부적'); },
          updates: { hpChange: -5, removeItems: ['은빛 부적'], questProgress: 80 }
        },
        {
          text: '골렘의 둔한 움직임을 노려 성문 틈새로 재빨리 돌파한다',
          next: 'castle_hall',
          updates: function (s) {
            const dmg = s.player.classId === 'rogue' ? -5 : -15;
            return { hpChange: dmg, questProgress: 80 };
          }
        }
      ]
    },

    castle_hall: {
      location: '안개 성의 대강당',
      questProgress: 80,
      narration: '부서진 스테인드글라스 사이로 안개가 폭포처럼 쏟아져 내립니다. 지하 제단으로 내려가는 계단 앞, 칠흑 같은 갑옷을 입은 "어둠의 수호기사"가 검을 겨누며 낮게 말합니다. "이 앞은 살아 돌아갈 수 없는 곳이다."',
      choices: [
        {
          text: '무기를 고쳐 쥐고 어둠의 수호기사와 결투를 벌인다',
          next: 'crystal_chamber',
          updates: function (s) {
            let dmg = s.player.classId === 'warrior' ? -18 : -28;
            if (hasItem(s, '빛의 검')) dmg += 10;
            if (hasItem(s, '수정의 약점 기록')) dmg += 5;
            return { hpChange: Math.min(-5, dmg), addItems: ['수호자의 인장'], questProgress: 95 };
          }
        },
        {
          text: '치유 물약을 마셔 전열을 가다듬고 빈틈을 돌파한다',
          next: 'crystal_chamber',
          condition: function (s) { return hasItem(s, '치유 물약'); },
          updates: { hpChange: 20, removeItems: ['치유 물약'], questProgress: 95 }
        },
        {
          text: '왕국의 백성들을 이야기하며 기사의 남아 있는 명예를 일깨운다',
          next: 'crystal_chamber',
          updates: function (s) {
            const hasLore = hasItem(s, '정화의 문구') || hasItem(s, '수정의 약점 기록');
            return { hpChange: hasLore ? -5 : -15, questProgress: 95 };
          }
        }
      ]
    },

    crystal_chamber: {
      location: '검은 수정의 제단',
      questProgress: 95,
      narration: '지하 제단의 중앙에서 거대한 검은 수정이 심장처럼 맥동하며 짙은 안개를 뿜어내고 있습니다. 당신이 다가가자 머릿속에 달콤하고도 서늘한 속삭임이 울려 퍼집니다. "나를 부수면 모든 것이 끝나지만… 나를 받아들이면 엘도라의 불멸의 왕이 되리라."',
      choices: [
        {
          text: '온 힘을 모아 검은 수정을 산산조각 낸다!',
          next: 'ending_hero',
          updates: { questProgress: 100 }
        },
        {
          text: '[정화] 성수·정화의 문구·빛의 힘으로 수정을 본래의 모습으로 되돌린다',
          next: 'ending_sage',
          condition: function (s) {
            return hasItem(s, '정화의 문구') || hasItem(s, '성수') || hasItem(s, '수정의 약점 기록') || s.player.classId === 'mage';
          },
          updates: { questProgress: 100 }
        },
        {
          text: '속삭임에 손을 뻗어 검은 수정의 힘을 받아들인다',
          next: 'ending_dark',
          updates: { questProgress: 100 }
        },
        {
          text: '혼자서는 무리다. 수정의 위치만 기록하고 마을로 퇴각한다',
          next: 'ending_retreat',
          updates: { questProgress: 75 }
        }
      ]
    },

    ending_hero: {
      location: '여명이 밝아오는 성',
      questProgress: 100,
      ending: '여명의 영웅',
      narration: function (s) {
        return `거대한 굉음과 함께 검은 수정이 수천 개의 파편으로 부서졌습니다! 제단을 감싸던 저주가 흩어지며, 수년간 엘도라 왕국을 덮고 있던 잿빛 안개가 눈 녹듯 사라집니다. 붉은 구름 너머로 황금빛 아침 해가 떠오르고, 마을 사람들은 영웅 ${s.player.name}의 이름을 오래도록 노래할 것입니다.`;
      },
      choices: []
    },

    ending_sage: {
      location: '빛나는 수호석의 제단',
      questProgress: 100,
      ending: '안개를 거둔 현자',
      narration: function (s) {
        return `당신이 고대의 지혜와 성스러운 빛을 집중하자, 검은 수정의 어두운 껍질이 벗겨지며 눈부신 푸른 수호석이 모습을 드러냅니다! 저주받은 수호기사마저 무릎을 꿇고 감사를 표한 뒤 평온히 안식에 듭니다. ${s.player.name}님은 파괴가 아닌 치유로 엘도라 왕국을 구원한 전설의 현자로 기록되었습니다.`;
      },
      choices: []
    },

    ending_dark: {
      location: '안개 군주의 왕좌',
      questProgress: 100,
      ending: '검은 왕좌의 계승자',
      narration: function (s) {
        return `손끝이 수정에 닿는 순간, 차갑고도 압도적인 마력이 온몸으로 밀려듭니다. 안개는 걷히지 않았습니다—대신 이제 안개는 당신의 뜻대로 움직입니다. 폐허의 성 왕좌에 앉은 새로운 군주 ${s.player.name}. 엘도라 왕국에는 또 다른 전설이자 공포의 시대가 막을 올렸습니다.`;
      },
      choices: []
    },

    ending_retreat: {
      location: '안개 낀 마을 입구',
      questProgress: 75,
      ending: '살아남은 정찰병',
      narration: function (s) {
        return `당신은 무리한 싸움 대신 지혜로운 후퇴를 택했습니다. 마을로 무사히 돌아와 성의 구조와 검은 수정의 정체를 왕국 기사단에 알렸습니다. 비록 오늘 안개를 걷어내지는 못했지만, ${s.player.name}님이 가져온 결정적 정보 덕분에 머지않아 진정한 토벌대가 출정할 것입니다.`;
      },
      choices: []
    }
  };

  /** 현재 상태에 맞춰 특정 노드의 화면 데이터를 계산한다. */
  function getNodeView(nodeId, state) {
    const node = NODES[nodeId];
    if (!node) throw new Error('알 수 없는 데모 노드: ' + nodeId);
    const narration = typeof node.narration === 'function' ? node.narration(state) : node.narration;
    const availableChoices = (node.choices || []).filter(function (c) {
      return !c.condition || c.condition(state);
    });
    return {
      id: nodeId,
      location: node.location,
      questProgress: node.questProgress,
      narration: narration,
      ending: node.ending || '',
      gameOver: Boolean(node.ending),
      choices: availableChoices
    };
  }

  /** 데모 모드 시작 상태를 만든다. */
  function startDemo(state) {
    const view = getNodeView('start', state);
    const s = Engine.applyUpdates(state, {
      location: view.location,
      questProgress: view.questProgress
    });
    s.mode = 'demo';
    s.demoNode = 'start';
    s.turn = 1;
    s.log.push({ type: 'narration', text: view.narration });
    s.choices = view.choices.map(function (c) { return c.text; });
    return { state: s, updates: { location: view.location, questProgress: view.questProgress } };
  }

  /** 데모 모드에서 선택지 인덱스(또는 자유 입력 텍스트)를 처리한다. */
  function stepDemo(state, actionText, choiceIndex) {
    const currentId = state.demoNode || 'start';
    const currentView = getNodeView(currentId, state);
    if (currentView.gameOver || state.gameOver) {
      return { state: state, updates: {}, matched: false };
    }

    let picked = null;
    if (typeof choiceIndex === 'number' && currentView.choices[choiceIndex]) {
      picked = currentView.choices[choiceIndex];
    } else if (typeof actionText === 'string' && actionText.trim()) {
      const q = actionText.trim();
      // 숫자 입력 ("1", "2"...) 지원
      const num = parseInt(q, 10);
      if (String(num) === q && currentView.choices[num - 1]) {
        picked = currentView.choices[num - 1];
      } else {
        // 선택지 문장과 일치하거나 핵심 단어가 포함된 경우 자동 매칭
        picked = currentView.choices.find(function (c) {
          return c.text === q || c.text.indexOf(q) !== -1 || q.indexOf(c.text) !== -1;
        });
        if (!picked) {
          const words = q.split(/\s+/).filter(function (w) { return w.length >= 2; });
          picked = currentView.choices.find(function (c) {
            return words.some(function (w) { return c.text.indexOf(w) !== -1; });
          });
        }
      }
    }

    if (!picked) {
      // 데모 모드에서 매칭되지 않은 자유 입력일 때 친절히 안내
      const s = Engine.applyUpdates(state, {});
      s.log.push({ type: 'action', text: actionText });
      s.log.push({
        type: 'system',
        text: '데모 모드에서는 미리 준비된 선택지(1~' + currentView.choices.length + ')를 고르거나 선택지의 핵심 단어를 입력해 주세요. 완전한 자유 행동은 ⚙️ 설정에서 Gemini API 키를 입력해 AI 모드로 즐길 수 있습니다!'
      });
      return { state: s, updates: {}, matched: false };
    }

    const rawUpdates = typeof picked.updates === 'function' ? picked.updates(state) : (picked.updates || {});
    const nextNode = NODES[picked.next];
    const combinedUpdates = Object.assign({}, rawUpdates, {
      location: rawUpdates.location || nextNode.location,
      questProgress: rawUpdates.questProgress !== undefined ? rawUpdates.questProgress : nextNode.questProgress
    });

    let s = Engine.applyUpdates(state, combinedUpdates);
    s.turn += 1;
    s.log.push({ type: 'action', text: picked.text });

    if (s.gameOver) {
      // HP가 0이 되어 쓰러진 경우
      s.log.push({
        type: 'narration',
        text: '치명적인 상처를 입고 말았습니다… 차가운 안개 속에서 시야가 서서히 어두워집니다. (' + s.ending + ')'
      });
      s.choices = [];
      return { state: s, updates: combinedUpdates, matched: true };
    }

    const nextView = getNodeView(picked.next, s);
    s.demoNode = picked.next;
    s.log.push({ type: 'narration', text: nextView.narration });
    if (nextView.gameOver) {
      s.gameOver = true;
      s.ending = nextView.ending;
      s.choices = [];
    } else {
      s.choices = nextView.choices.map(function (c) { return c.text; });
    }
    return { state: s, updates: combinedUpdates, matched: true };
  }

  return {
    NODES: NODES,
    getNodeView: getNodeView,
    startDemo: startDemo,
    stepDemo: stepDemo
  };
});
