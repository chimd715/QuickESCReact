// file://로 열어도 돌아가야 하므로 모듈이 아닌 일반 스크립트로 둔다.
(() => {
  'use strict';

  const sound = globalThis.gameSound; // sound.js

  const IMAGE_DIR = 'resource/img-clean';

  // 장면마다 얼굴 위치(가로 %, 세로 %)와 얼굴이 화면을 채우는 배율, 어두운 장면의 밝기, 소리 이름. 순서가 파일 번호(1.jpg~)다.
  const SCENES = [
    [57, 33, 2, 1.2, 'woman-1'],
    [70, 43, 1.5, 1.2, 'strings'],
    [55, 35, 1.35, 1.2, 'woman-4'],
    [50, 42, 1.3, 1.2, 'laugh'],
    [57, 33, 1.9, 1.2, 'woman-2'],
    [50, 47, 1.6, 1.2, 'shriek'],
    [54, 48, 1.35, 1.2, 'woman-3'],
    [52, 43, 1.4, 1.2, 'man-1'],
    [50, 36, 4, 1.7, 'roar-2'],
    [58, 42, 2.3, 2.2, 'strings'],
    [58, 43, 2.2, 1.2, 'woman-1'],
    [50, 35, 7, 2.4, 'shriek'],
    [74, 30, 2, 1.2, 'laugh'],
    [64, 45, 1.8, 1.7, 'roar-1'],
    [51, 44, 3.6, 1.8, 'roar-3'],
    [53, 45, 2.6, 1.6, 'roar-4'],
    [68, 26, 3.4, 1.2, 'woman-4'],
    [48, 36, 3.2, 1.8, 'man-2'],
  ];

  const MIN_WAIT = 2000;
  const MAX_WAIT = 7000;
  const FAKE_CHANCE = 0.4;

  const byId = (id) => document.getElementById(id);
  const ui = {
    card: byId('main-container'),
    instruction: byId('instruction'),
    result: byId('result'),
    resetButton: byId('reset-btn'),
    history: byId('history'),
    historyList: byId('history-list'),
    average: byId('average-time'),
    stage: byId('image-container'),
    flash: byId('flash'),
  };
  const calmMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const between = (min, max) => min + Math.random() * (max - min);

  // ---------- 장면 ----------

  const images = SCENES.map((_, index) => {
    const image = document.createElement('img');
    image.src = `${IMAGE_DIR}/${index + 1}.jpg`;
    image.className = 'test-image';
    image.alt = '';
    ui.stage.append(image);
    return image;
  });

  // 18장을 섞어 한 바퀴 다 보여 준 뒤에 다시 섞는다. 바퀴가 바뀔 때도 같은 장면이 잇달아 나오지 않게 한다.
  let deck = [];
  let lastScene = -1;
  function drawScene() {
    if (deck.length === 0) {
      deck = SCENES.map((_, index) => index);
      for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const swapped = deck[i];
        deck[i] = deck[j];
        deck[j] = swapped;
      }
      if (deck.at(-1) === lastScene) deck.reverse();
    }
    lastScene = deck.pop();
    return lastScene;
  }

  // 등장 방식. from은 얼굴에 덧붙는 시작 위치, near는 시작할 때 얼굴이 다가온 정도다.
  const SMOOTH = 'cubic-bezier(.1,.9,.2,1)';
  const SWEEP = { near: 0.9, easing: 'cubic-bezier(.35,.45,.5,1)', arrive: 0.065 }; // 어느 쪽에서 오는지 보일 만큼만 늦춘다
  const ENTRANCES = {
    front: { near: 0.45 },
    left: { ...SWEEP, from: 'translate(-105%, 6%) rotate(-16deg) scale(1)' },
    right: { ...SWEEP, from: 'translate(105%, 6%) rotate(16deg) scale(1)' },
    below: { ...SWEEP, from: 'translate(0%, 105%) rotate(5deg) scale(1)' },
    // 천장에서 거꾸로 떨어진다.
    above: { ...SWEEP, from: 'translate(0%, -105%) rotate(-4deg) scale(1)', isTurned: true },
    // 멀리 작게 떠 있다가 점점 빨라지며 코앞까지 온다.
    rush: {
      from: 'translate(0%, 0%) rotate(0deg) scale(0.12)',
      near: 0.9,
      easing: 'cubic-bezier(.6,0,.9,.4)',
      arrive: 0.075,
      isFloating: true,
    },
  };
  const IN_PLACE = 'translate(0%, 0%) rotate(0deg) scale(1)';

  let lastEntrance = 'front';
  function drawEntrance() {
    const names = Object.keys(ENTRANCES).filter((name) => name !== lastEntrance);
    lastEntrance = names[Math.floor(Math.random() * names.length)];
    return lastEntrance;
  }

  // 얼굴을 화면 가운데로 옮기되 이미지 가장자리가 드러나지 않는 만큼만 옮긴다.
  function faceTransform([x, y, fullZoom], closeness, isTurned = false) {
    const zoom = 1 + (fullZoom - 1) * closeness;
    const shift = (focus) => {
      const before = zoom * (isTurned ? 100 - focus : focus);
      const after = zoom * 100 - before;
      return Math.min(before - focus, Math.max(100 - focus - after, 50 - focus));
    };
    return `translate(${shift(x)}%, ${shift(y)}%) rotate(${isTurned ? 180 : 0}deg) scale(${zoom})`;
  }

  function shakeFrames(size, count) {
    return Array.from({ length: count }, (_, i) => {
      const power = size * (1 - i / count);
      return {
        transform: `translate(${between(-power, power)}vmin, ${between(-power, power)}vmin) rotate(${between(-power, power) / 3}deg)`,
      };
    });
  }

  let motions = [];
  function lunge(image, scene) {
    const { from = IN_PLACE, near, isTurned, isFloating, easing = SMOOTH, arrive = 0.04 } = ENTRANCES[drawEntrance()];
    const [x, y, zoom] = scene;
    // 작게 보일 때 사진 테두리가 드러나지 않게 얼굴 둘레를 어둠에 녹인다.
    const faceSize = `${62 / zoom}% ${62 / zoom}%`;
    image.style.maskImage = isFloating ? `radial-gradient(${faceSize} at ${x}% ${y}%, #000 45%, transparent)` : '';
    const face = (closeness) => `${IN_PLACE} ${faceTransform(scene, closeness, isTurned)}`;
    // 눈에 들어올 틈 없이 달려들고, Esc를 누를 때까지 계속 다가온다.
    motions = [
      image.animate(
        [
          { transform: `${from} ${faceTransform(scene, near, isTurned)}`, easing },
          { transform: face(1.4), offset: arrive },
          { transform: face(1), offset: arrive + 0.05 },
          { transform: face(1.9) },
        ],
        { duration: 2600, fill: 'forwards' },
      ),
      ui.stage.animate(shakeFrames(8, 24), { duration: 750 }),
      ui.stage.animate([...shakeFrames(0.7, 8), { transform: 'none' }], {
        duration: 420,
        delay: 750,
        iterations: Infinity,
      }),
      // 번쩍임은 광과민성 위험 때문에 한 번만 넣는다.
      ui.flash.animate([{ opacity: 0.85 }, { opacity: 0 }], { duration: 110 }),
    ];
  }

  function showScene(index) {
    const image = images[index];
    const scene = SCENES[index];
    image.style.objectPosition = `${scene[0]}% ${scene[1]}%`;
    image.style.transformOrigin = `${scene[0]}% ${scene[1]}%`;
    image.style.filter = `contrast(1.15) brightness(${scene[3]})`;
    image.style.transform = faceTransform(scene, 1);
    image.classList.add('shown');
    ui.stage.classList.add('shown');
    if (!calmMotion.matches) lunge(image, scene);
  }

  function hideScene() {
    for (const motion of motions) motion.cancel();
    motions = [];
    ui.stage.classList.remove('shown');
    for (const image of images) image.classList.remove('shown');
  }

  // ---------- 진행 ----------

  const soundReady = sound.prepare(SCENES.map((scene) => scene[4]));

  let state = 'waiting'; // waiting(시작 전), ready(기다리는 중), testing(귀신 등장)
  let startTime = 0;
  let roundId = 0;
  let timers = [];
  let wasFaked = false;
  const reactionTimes = [];

  function later(action, delay) {
    timers.push(setTimeout(action, delay));
  }

  // 심장 소리는 갈수록 빨라지고 귀신이 덮칠 때까지 이어진다.
  function planHeartbeats(wait) {
    for (let at = 0; at < wait - 150; at += Math.max(400, 950 - at * 0.13)) later(sound.beat, at);
  }

  // 귀신 없이 문이 쾅 닫히는 소리만 난다. 속아서 Esc를 누르면 너무 일찍 누른 것이 된다.
  // 진짜 등장과는 1.1초 넘게 띄워, 헛기척에 놀란 손이 우연히 맞아떨어지지 않게 한다.
  function planFake(wait) {
    if (wait < 2600 || Math.random() > FAKE_CHANCE) return false;
    later(
      () => {
        wasFaked = true;
        sound.fake();
      },
      between(1200, wait - 1100),
    );
    return true;
  }

  // 음악과 울림이 서서히 멀어지고 심장 소리만 남는다. 셋 중 한 번은 가라앉지 않은 채 덮쳐서 때를 짐작할 수 없다.
  function planLull(wait) {
    if (Math.random() < 1 / 3) return;
    const length = Math.min(wait - 400, between(1200, 2800));
    later(() => sound.driftAway(length / 1000), wait - length);
  }

  function scare(scene) {
    state = 'testing';
    showScene(scene);
    sound.scream(SCENES[scene][4]);
    startTime = performance.now();
    // 실제로 화면에 그려진 때로 기준을 맞춘다.
    const round = roundId;
    requestAnimationFrame(() => {
      requestAnimationFrame((paintedAt) => {
        if (round === roundId && state === 'testing') startTime = paintedAt;
      });
    });
  }

  async function startRound() {
    state = 'ready';
    roundId += 1;
    const round = roundId;
    wasFaked = false;
    sound.unlock();
    ui.card.hidden = true;
    document.body.classList.add('dread');

    const scene = drawScene();
    // 이미지와 소리가 준비되지 않은 채로 등장하면 놀라는 순간이 어긋난다.
    await Promise.allSettled([images[scene].decode(), soundReady]);
    if (round !== roundId || state !== 'ready') return;

    const wait = between(MIN_WAIT, MAX_WAIT);
    sound.startDread();
    planHeartbeats(wait);
    planLull(wait);
    // 속삭임이나 삐걱거림은 한 판에 한 번쯤, 등장 시점과 상관없이 들린다. 헛기척과는 겹치지 않는다.
    if (!planFake(wait) && Math.random() < 0.75) later(sound.murmur, between(500, wait - 700));
    later(() => scare(scene), wait);
  }

  function endRound(message) {
    state = 'waiting';
    roundId += 1;
    for (const timer of timers) clearTimeout(timer);
    timers = [];
    sound.silence();
    hideScene();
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
    endRound('Enter 키를 누르면 다시 시작합니다.');
    reactionTimes.push(reactionTime);
    ui.result.textContent = `반응 시간: ${reactionTime}ms`;
    ui.resetButton.hidden = false;
    showHistory();
  }

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      // 버튼에 초점이 있으면 Enter가 클릭까지 일으켜 두 번 시작한다.
      event.preventDefault();
      if (state === 'waiting' && !event.repeat) startRound();
    } else if (event.key === 'Escape') {
      if (state === 'testing') {
        finishRound(event.timeStamp);
      } else if (state === 'ready') {
        ui.result.textContent = '';
        endRound(
          wasFaked
            ? '헛기척에 속았습니다! Enter 키를 다시 누르세요.'
            : '너무 일찍 눌렀습니다! Enter 키를 다시 누르세요.',
        );
      }
    }
  });

  ui.resetButton.addEventListener('click', () => {
    if (state === 'waiting') startRound();
  });

  // 다른 탭에 가 있는 동안 비명이 터지지 않게 한다.
  document.addEventListener('visibilitychange', () => {
    if (state !== 'waiting' && document.hidden) endRound('화면을 벗어나 멈췄습니다. Enter 키를 다시 누르세요.');
  });
})();
