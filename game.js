// file://로 열어도 돌아가야 하므로 모듈이 아닌 일반 스크립트로 둔다.
(() => {
  'use strict';

  const IMAGE_DIR = 'resource/img-clean';

  // 장면마다 얼굴 위치(가로 %, 세로 %)와 얼굴이 화면을 채우는 배율, 어두운 장면의 밝기(없으면 1.2). 순서가 파일 번호(1.jpg~)다.
  const SCENES = [
    [57, 33, 2],
    [70, 43, 1.5],
    [55, 35, 1.35],
    [50, 42, 1.3],
    [57, 33, 1.9],
    [50, 47, 1.6],
    [54, 48, 1.35],
    [52, 43, 1.4],
    [50, 36, 4, 1.7],
    [58, 42, 2.3, 2.2],
    [58, 43, 2.2],
    [50, 35, 7, 2.4],
    [74, 30, 2],
    [64, 45, 1.8, 1.7],
    [51, 44, 3.6, 1.8],
    [53, 45, 2.6, 1.6],
    [68, 26, 3.4],
    [48, 36, 3.2, 1.8],
  ];

  const MIN_WAIT = 2000;
  const MAX_WAIT = 7000;
  const PEAK_VOLUME = 0.75; // 1에 가까우면 이어폰에서 귀가 아프다
  const MUSIC_VOLUME = 0.45;
  const SAMPLE_RATE = 44_100;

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
    music: byId('background-music'),
  };
  const calmMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const between = (min, max) => min + Math.random() * (max - min);

  // ---------- 소리: 외부 음원 없이 미리 합성해 두고, 등장 순간에 지연 없이 튼다 ----------

  // 일부러 거칠게 찌그러뜨려 목이 찢어지는 소리를 만든다.
  function distortionCurve(amount) {
    return Float32Array.from({ length: 1024 }, (_, i) => Math.tanh((i / 511.5 - 1) * amount));
  }

  function noiseSource(context, seconds) {
    const buffer = context.createBuffer(1, Math.ceil(seconds * SAMPLE_RATE), SAMPLE_RATE);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return new AudioBufferSourceNode(context, { buffer });
  }

  // points: [시각, 값] 목록. 첫 값에서 시작해 차례로 이어 간다.
  function envelope(parameter, points) {
    const [[startTime, startValue], ...rest] = points;
    parameter.setValueAtTime(startValue, startTime);
    for (const [time, value] of rest) parameter.exponentialRampToValueAtTime(value, time);
  }

  function addScreamVoices(context, output) {
    const drive = new WaveShaperNode(context, { curve: distortionCurve(5), oversample: '2x' });
    const throat = new BiquadFilterNode(context, { type: 'peaking', frequency: 2600, Q: 1.2, gain: 12 });
    const thin = new BiquadFilterNode(context, { type: 'highpass', frequency: 450 });
    const level = new GainNode(context);
    envelope(level.gain, [
      [0, 0.5],
      [0.9, 0.42],
      [2.2, 0.001],
    ]);
    drive.connect(throat).connect(thin).connect(level).connect(output);

    // 서로 부딪치는 음정을 겹쳐 불협화음을 만들고, 빠르게 떨어 비명처럼 들리게 한다.
    for (const [index, ratio] of [1, 1.06, 1.41, 1.5, 2.13].entries()) {
      const voice = new OscillatorNode(context, { type: 'sawtooth' });
      envelope(voice.frequency, [
        [0, 520 * ratio],
        [0.07, 1250 * ratio],
        [0.8, 1080 * ratio],
        [2.2, 420 * ratio],
      ]);
      const tremble = new OscillatorNode(context, { frequency: 23 + index * 9 });
      const depth = new GainNode(context, { gain: 90 * ratio });
      tremble.connect(depth).connect(voice.frequency);
      voice.connect(new GainNode(context, { gain: 0.22 })).connect(drive);
      voice.start();
      tremble.start();
    }
  }

  function addImpact(context, output) {
    const boom = new OscillatorNode(context, { type: 'sine' });
    envelope(boom.frequency, [
      [0, 170],
      [0.12, 62],
      [1.2, 32],
    ]);
    const boomLevel = new GainNode(context);
    envelope(boomLevel.gain, [
      [0, 1],
      [0.25, 0.7],
      [1.4, 0.001],
    ]);
    boom.connect(boomLevel).connect(output);
    boom.start();

    const crash = noiseSource(context, 1.2);
    const crashTone = new BiquadFilterNode(context, { type: 'bandpass', frequency: 1900, Q: 0.5 });
    const crashLevel = new GainNode(context);
    envelope(crashLevel.gain, [
      [0, 1.4],
      [0.09, 0.55],
      [1.1, 0.001],
    ]);
    crash.connect(crashTone).connect(crashLevel).connect(output);
    crash.start();
  }

  function renderSound(seconds, build) {
    const context = new OfflineAudioContext(1, Math.ceil(seconds * SAMPLE_RATE), SAMPLE_RATE);
    build(context);
    return context.startRendering();
  }

  // 가장 큰 순간을 PEAK_VOLUME에 맞춘다.
  function normalize(buffer) {
    const data = buffer.getChannelData(0);
    let peak = 0;
    for (const sample of data) peak = Math.max(peak, Math.abs(sample));
    if (peak > 0) for (let i = 0; i < data.length; i++) data[i] *= PEAK_VOLUME / peak;
    return buffer;
  }

  async function renderScream() {
    const buffer = await renderSound(2.3, (context) => {
      const press = new WaveShaperNode(context, { curve: distortionCurve(1.8), oversample: '2x' });
      press.connect(context.destination);
      addScreamVoices(context, press);
      addImpact(context, press);
    });
    return normalize(buffer);
  }

  async function renderHeartbeat() {
    const buffer = await renderSound(0.6, (context) => {
      for (const [at, strength] of [
        [0, 1],
        [0.2, 0.7],
      ]) {
        const thump = new OscillatorNode(context, { type: 'triangle' });
        envelope(thump.frequency, [
          [at, 95],
          [at + 0.14, 42],
        ]);
        const level = new GainNode(context, { gain: 0 });
        envelope(level.gain, [
          [at, 0.001],
          [at + 0.012, strength],
          [at + 0.2, 0.001],
        ]);
        thump.connect(level).connect(context.destination);
        thump.start(at);
        thump.stop(at + 0.22);
      }
    });
    return normalize(buffer);
  }

  const sounds = {};
  const soundsReady = (async () => {
    const [scream, heartbeat] = await Promise.all([renderScream(), renderHeartbeat()]);
    Object.assign(sounds, { scream, heartbeat });
  })();

  let speaker;
  const playing = new Set();

  // 브라우저는 키를 누른 뒤에만 소리를 허락하므로 Enter를 누를 때 부른다.
  function unlockAudio() {
    speaker ??= new AudioContext({ latencyHint: 'interactive' });
    if (speaker.state !== 'running') speaker.resume().catch(() => {});
    ui.music.play().catch(() => {});
  }

  function playSound(buffer) {
    if (!speaker || !buffer) return;
    const source = new AudioBufferSourceNode(speaker, { buffer });
    const level = new GainNode(speaker);
    source.connect(level).connect(speaker.destination);
    const sound = { source, level };
    playing.add(sound);
    source.addEventListener('ended', () => playing.delete(sound));
    source.start();
  }

  function silenceSounds() {
    for (const { source, level } of playing) {
      level.gain.setTargetAtTime(0, speaker.currentTime, 0.012);
      source.stop(speaker.currentTime + 0.08);
    }
    playing.clear();
  }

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

  // 얼굴을 화면 가운데로 옮기되 이미지 가장자리가 드러나지 않는 만큼만 옮긴다.
  function faceTransform([x, y, fullZoom], closeness) {
    const zoom = 1 + (fullZoom - 1) * closeness;
    const shift = (focus) => {
      const most = (zoom - 1) * focus;
      const least = -(zoom - 1) * (100 - focus);
      return Math.min(most, Math.max(least, 50 - focus));
    };
    return `translate(${shift(x)}%, ${shift(y)}%) scale(${zoom})`;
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
    // 눈에 들어올 틈 없이 달려들고, Esc를 누를 때까지 계속 다가온다.
    motions = [
      image.animate(
        [
          { transform: faceTransform(scene, 0.25), easing: 'cubic-bezier(.1,.9,.2,1)' },
          { transform: faceTransform(scene, 1.15), offset: 0.06 },
          { transform: faceTransform(scene, 1), offset: 0.1 },
          { transform: faceTransform(scene, 1.6) },
        ],
        { duration: 2600, fill: 'forwards' },
      ),
      ui.stage.animate(shakeFrames(5, 22), { duration: 750 }),
      ui.stage.animate([...shakeFrames(0.7, 8), { transform: 'none' }], {
        duration: 420,
        delay: 750,
        iterations: Infinity,
      }),
      // 번쩍임은 광과민성 위험 때문에 한 번만 넣는다.
      ui.flash.animate([{ opacity: 0.9 }, { opacity: 0.9, offset: 0.4 }, { opacity: 0 }], { duration: 130 }),
    ];
  }

  function showScene(index) {
    const image = images[index];
    const scene = SCENES[index];
    image.style.objectPosition = `${scene[0]}% ${scene[1]}%`;
    image.style.transformOrigin = `${scene[0]}% ${scene[1]}%`;
    image.style.filter = `contrast(1.15) brightness(${scene[3] ?? 1.2})`;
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

  let state = 'waiting'; // waiting(시작 전), ready(기다리는 중), testing(귀신 등장)
  let startTime = 0;
  let roundId = 0;
  let timers = [];
  const reactionTimes = [];

  function later(action, delay) {
    timers.push(setTimeout(action, delay));
  }

  // 심장 소리는 갈수록 빨라진다. 중간에 가짜 정적이 섞여 정적만으로는 등장 시점을 알 수 없다.
  function planHeartbeats(quietFrom) {
    const hasFakeQuiet = quietFrom > 2500 && Math.random() < 0.45;
    const fakeAt = hasFakeQuiet ? between(1200, quietFrom - 1100) : Infinity;
    const fakeEnd = fakeAt + between(500, 1000);
    let at = 0;
    while (at < quietFrom - 350) {
      if (at < fakeAt || at > fakeEnd) later(() => playSound(sounds.heartbeat), at);
      at += Math.max(400, 950 - at * 0.13);
    }
  }

  function scare(scene) {
    state = 'testing';
    silenceSounds();
    showScene(scene);
    playSound(sounds.scream);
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
    unlockAudio();
    ui.card.hidden = true;
    document.body.classList.add('dread');

    const scene = drawScene();
    // 이미지와 소리가 준비되지 않은 채로 등장하면 놀라는 순간이 어긋난다.
    await Promise.allSettled([images[scene].decode(), soundsReady]);
    if (round !== roundId || state !== 'ready') return;

    const wait = between(MIN_WAIT, MAX_WAIT);
    const quietFrom = wait - between(350, 1200);
    planHeartbeats(quietFrom);
    ui.music.volume = MUSIC_VOLUME * 0.5;
    later(() => {
      ui.music.volume = 0;
      silenceSounds();
    }, quietFrom);
    later(() => scare(scene), wait);
  }

  function endRound(message) {
    state = 'waiting';
    roundId += 1;
    for (const timer of timers) clearTimeout(timer);
    timers = [];
    silenceSounds();
    hideScene();
    document.body.classList.remove('dread');
    ui.music.volume = MUSIC_VOLUME;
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
        endRound('너무 일찍 눌렀습니다! Enter 키를 다시 누르세요.');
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

  ui.music.volume = MUSIC_VOLUME;
  ui.music.play().catch(() => {}); // 막히면 Enter를 누를 때 다시 튼다.
})();
