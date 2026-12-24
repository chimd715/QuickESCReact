// file://로 열어도 돌아가야 하므로 모듈이 아닌 일반 스크립트로 둔다.
(() => {
  'use strict';

  const sound = globalThis.gameSound; // sound.js
  const stage = globalThis.gameStage; // stage.js

  const MAX_WAIT = 11_000;
  // 놀라게 하는 것이 나온 뒤 진짜 등장까지 두는 틈. 헛것에 놀란 손이 우연히 맞아떨어지지 않게 한다.
  const SAFE_GAP = 1100;
  const FASTEST_REACTION = 100;
  const PLACE_MIN_WAIT = 3000; // 장소를 알아볼 시간

  const byId = (id) => document.getElementById(id);
  const ui = {
    card: byId('main-container'),
    instruction: byId('instruction'),
    result: byId('result'),
    resetButton: byId('reset-btn'),
    history: byId('history'),
    historyList: byId('history-list'),
    average: byId('average-time'),
  };
  const isTouch = matchMedia('(pointer: coarse)').matches;
  const AGAIN = isTouch ? '화면을 다시 터치하세요.' : 'Enter 키를 다시 누르세요.';
  // 판이 끝난 직후의 터치는 연달아 두드린 손이라 다음 판을 시작하지 않는다.
  const TAP_REST = 500;
  const between = (min, max) => min + Math.random() * (max - min);

  // ---------- 진행 ----------

  const soundReady = sound.prepare(stage.sounds);

  let state = 'waiting'; // waiting(시작 전), ready(기다리는 중), testing(귀신 등장)
  let screamedAt = 0;
  let startTime = 0;
  let roundId = 0;
  let timers = [];
  let fooledBy = ''; // 이 판에서 이미 나온 헛것
  const reactionTimes = [];

  function later(action, delay) {
    timers.push(setTimeout(action, delay));
  }

  function clearTimers() {
    for (const timer of timers) clearTimeout(timer);
    timers = [];
  }

  // 심장 소리는 갈수록 빨라지고 귀신이 덮칠 때까지 이어진다. 심장이 뛰는 시각들을 돌려준다.
  function planHeartbeats(wait) {
    const beats = [];
    for (let at = 0; at < wait - 150; at += Math.max(400, 950 - at * 0.09)) beats.push(at);
    for (const at of beats) later(sound.beat, at);
    return beats;
  }

  // 판마다 기다리는 동안 벌어지는 일. minWait보다 짧은 판에는 넣지 않는다.
  const PLOTS = {
    // 속삭임이나 삐걱거림만 가끔 들린다.
    quiet: {
      minWait: 1500,
      plan(wait) {
        if (Math.random() < 0.7) later(sound.murmur, between(400, wait - 700));
      },
    },
    // 귀신 없이 문이 쾅 닫히는 소리만 난다.
    fake: {
      minWait: 2600,
      plan(wait) {
        later(
          () => {
            fooledBy = '헛기척';
            sound.fake();
          },
          between(1200, wait - SAFE_GAP),
        );
      },
    },
    // 어둠 속 얼굴이 심장이 뛸 때마다 다가오다가 사라진다.
    lurker: {
      minWait: 5000,
      plan(wait, beats, scene) {
        const move = stage.placeLurker(scene);
        const looks = [
          [1, 0.5],
          [1.4, 0.55],
          [1.9, 0.6],
          [2.7, 0.75],
        ];
        const lastStart = beats.findLastIndex((at) => at < wait - SAFE_GAP) - looks.length;
        const first = Math.floor(between(1, lastStart + 1));
        for (const [i, look] of looks.entries()) {
          later(
            () => {
              fooledBy = '어둠 속 얼굴';
              move(...look);
            },
            beats[first + i],
          );
        }
        later(stage.hideLurker, beats[first + looks.length]);
      },
    },
    // 발소리가 등 뒤까지 다가온다. 그대로 덮치거나, 귓가에 숨만 내쉬고 한동안 조용하다.
    steps: {
      minWait: 5200,
      plan(wait) {
        const side = Math.random() < 0.5 ? -1 : 1;
        const gap = between(480, 600);
        const count = 6;
        const isAmbush = Math.random() < 0.45;
        const arrival = isAmbush ? wait : between(count * gap + 300, wait - SAFE_GAP);
        for (let i = 1; i <= count; i++) {
          later(
            () => {
              fooledBy = '발소리';
              sound.step(1 - (i - 1) / (count - 1), side);
            },
            arrival - i * gap,
          );
        }
        if (!isAmbush) later(() => sound.nearBreath(side), arrival);
      },
    },
  };

  let lastPlot = '';
  function drawPlot() {
    const names = Object.keys(PLOTS).filter((name) => name !== lastPlot);
    lastPlot = names[Math.floor(Math.random() * names.length)];
    return PLOTS[lastPlot];
  }

  // 음악과 울림이 서서히 멀어지고 심장 소리만 남는다. 셋 중 한 번은 가라앉지 않은 채 덮쳐서 때를 짐작할 수 없다.
  function planLull(wait) {
    if (Math.random() < 1 / 3) return wait;
    const length = Math.min(wait - 400, between(1200, 2800));
    later(() => sound.driftAway(length / 1000), wait - length);
    return wait - length;
  }

  // 조용한 판 다음에는 시끄러운 판이 오는 식으로 기다리는 소리의 크기가 판마다 바뀌고, 한 판 안에서도 밀려왔다 물러난다.
  const LOUDNESS = [0.4, 0.8, 1.3];
  let loudness = LOUDNESS[0];
  function planSwells(until) {
    const others = LOUDNESS.filter((level) => level !== loudness);
    loudness = others[Math.floor(Math.random() * others.length)];
    sound.startDread(loudness);
    let at = between(1000, 1800);
    let isRising = true;
    while (at < until) {
      const level = loudness * (isRising ? between(1.15, 1.4) : between(0.5, 0.8));
      const length = between(900, 1900);
      later(() => sound.swell(level, length / 1000), at);
      at += length;
      isRising = !isRising;
    }
  }

  function scare(scene) {
    state = 'testing';
    stage.showScene(scene);
    sound.scream(scene.sound);
    // 진동을 지원하는 휴대폰(안드로이드)에서는 손까지 놀라게 한다.
    if (isTouch) navigator.vibrate?.([500, 40, 700]);
    screamedAt = performance.now();
    startTime = screamedAt;
    // 실제로 화면에 그려진 때로 기준을 맞춘다.
    const round = roundId;
    requestAnimationFrame(() => {
      requestAnimationFrame((paintedAt) => {
        if (round === roundId && state === 'testing') startTime = paintedAt;
      });
    });
  }

  let isInPlace = false;
  async function startRound() {
    state = 'ready';
    roundId += 1;
    const round = roundId;
    fooledBy = '';
    sound.unlock();
    ui.card.hidden = true;
    document.body.classList.add('dread');

    // 까만 화면으로 기다리는 판은 셋 중 하나쯤이고 잇달아 나오지 않는다.
    isInPlace = !isInPlace || Math.random() < 0.5;
    // 이미지와 소리가 준비되지 않은 채로 등장하면 놀라는 순간이 어긋난다.
    const [place, scene] = await Promise.all([
      isInPlace ? stage.enterPlace() : undefined,
      stage.drawScene(),
      soundReady,
    ]);
    if (round !== roundId || state !== 'ready') return;

    const plot = drawPlot();
    // 짧은 판이 많고 가끔 아주 길어서, 익숙해진 때를 비켜 간다.
    const minWait = place ? Math.max(plot.minWait, PLACE_MIN_WAIT) : plot.minWait;
    const wait = minWait + (MAX_WAIT - minWait) * Math.random() ** 1.6;
    stage.showPlace(place);
    plot.plan(wait, planHeartbeats(wait), scene);
    planSwells(planLull(wait));
    later(() => scare(scene), wait);
  }

  function endRound(message) {
    state = 'waiting';
    roundId += 1;
    clearTimers();
    sound.silence();
    stage.clear();
    if (isTouch) navigator.vibrate?.(0);
    document.body.classList.remove('dread');
    sound.calmMusic();
    ui.instruction.textContent = message;
    ui.card.hidden = false;
  }

  function showHistory() {
    ui.history.hidden = false;
    ui.historyList.replaceChildren(
      ...reactionTimes.map((time, index) => {
        const item = document.createElement('li');
        item.textContent = `시도 ${index + 1}: ${time}ms`;
        return item;
      }),
    );
    ui.historyList.scrollTop = ui.historyList.scrollHeight;
    const sum = reactionTimes.reduce((total, time) => total + time, 0);
    ui.average.textContent = Math.round(sum / reactionTimes.length);
  }

  function finishRound(pressedAt) {
    const reactionTime = Math.max(0, Math.round(pressedAt - startTime));
    endRound(isTouch ? '화면을 터치하면 다시 시작합니다.' : 'Enter 키를 누르면 다시 시작합니다.');
    reactionTimes.push(reactionTime);
    ui.result.textContent = `반응 시간: ${reactionTime}ms`;
    ui.resetButton.hidden = false;
    showHistory();
  }

  function failRound() {
    const reason = fooledBy ? `${fooledBy}에 속았습니다!` : '너무 일찍 눌렀습니다!';
    ui.result.textContent = '';
    endRound(`${reason} ${AGAIN}`);
  }

  // Esc를 누르거나 화면을 터치한 때
  function react(pressedAt) {
    switch (state) {
      case 'testing': {
        // 사람이 보고 누를 수 없는 빠르기면 등장 전에 이미 누르던 손이다.
        if (pressedAt - screamedAt < FASTEST_REACTION) failRound();
        else finishRound(pressedAt);
        break;
      }
      case 'ready': {
        failRound();
        break;
      }
      default:
    }
  }

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      // 버튼에 초점이 있으면 Enter가 클릭까지 일으켜 두 번 시작한다.
      event.preventDefault();
      if (state === 'waiting' && !event.repeat) startRound();
    } else if (event.key === 'Escape' && !event.repeat) {
      react(event.timeStamp);
    }
  });

  // 손이 닿는 순간을 재야 하므로 손을 뗄 때 오는 click이 아니라 pointerdown을 쓴다.
  let endedByTapAt = -Infinity;
  let isReactingTap = false;
  document.addEventListener('pointerdown', (event) => {
    isReactingTap = event.pointerType !== 'mouse' && state !== 'waiting';
    if (!isReactingTap) return;
    react(event.timeStamp);
    endedByTapAt = event.timeStamp;
  });

  // 아이폰은 click에서만 소리를 허락한다. 마우스로는 버튼을 눌러야 시작한다.
  document.addEventListener('click', (event) => {
    if (state !== 'waiting' || isReactingTap || event.timeStamp - endedByTapAt < TAP_REST) return;
    // 주소창까지 덮어 귀신이 화면을 다 채우게 한다. 지원하지 않는 아이폰에서는 그냥 넘어간다.
    if (isTouch && !document.fullscreenElement) {
      document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
    }
    if (isTouch || event.target === ui.resetButton) startRound();
  });

  // 길게 누를 때 뜨는 메뉴가 화면을 가리지 않게 한다.
  document.addEventListener('contextmenu', (event) => {
    if (isTouch) event.preventDefault();
  });

  // 다른 탭에 가 있는 동안 비명이 터지지 않게 한다.
  document.addEventListener('visibilitychange', () => {
    if (state !== 'waiting' && document.hidden) endRound(`화면을 벗어나 멈췄습니다. ${AGAIN}`);
    if (!isTouch) return;
    // 휴대폰에서는 다른 앱으로 넘어가도 음악이 이어지므로 멈춘다.
    if (document.hidden) sound.pauseMusic();
    else sound.resumeMusic();
  });
})();
