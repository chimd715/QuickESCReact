// file://로 열어도 돌아가야 하므로 모듈이 아닌 일반 스크립트로 둔다.
(() => {
  'use strict';

  const IMAGE_DIR = 'resource/img-clean';
  const AUDIO_DIR = 'resource/audio/scare';
  // 기다리는 동안 어둠 속에서 가끔 들리는 소리
  const WAIT_SOUNDS = ['wait-whisper-1', 'wait-whisper-2', 'wait-creak-1', 'wait-creak-2', 'wait-breath'];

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
  const PEAK_VOLUME = 0.9; // 이보다 키우면 이어폰에서 귀가 다칠 수 있다
  const MUSIC_VOLUME = 0.4;
  // 기다리는 동안은 작게 깔아 두어야 비명이 터질 때 확 커진다.
  const DREAD_MUSIC_VOLUME = 0.07;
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

  // ---------- 소리: 녹음한 비명에 합성한 충격음을 겹쳐 미리 만들어 두고, 등장 순간에 지연 없이 튼다 ----------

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

  // 녹음 파일을 못 읽으면(index.html을 file://로 연 때 등) undefined를 돌려주고 합성음만 쓴다.
  async function loadRecording(name) {
    try {
      const response = await fetch(`${AUDIO_DIR}/${name}.mp3`);
      if (!response.ok) return;
      return await new OfflineAudioContext(1, 1, SAMPLE_RATE).decodeAudioData(await response.arrayBuffer());
    } catch {
      // 소리 하나가 빠져도 게임은 이어져야 한다.
    }
  }

  // 서서히 커지는 앞부분을 건너뛰고 이미 내지르고 있는 곳부터 튼다.
  function loudFrom(buffer) {
    return (
      Math.max(
        0,
        buffer.getChannelData(0).findIndex((sample) => Math.abs(sample) > 0.45),
      ) / SAMPLE_RATE
    );
  }

  async function renderScream(recording) {
    const buffer = await renderSound(3, (context) => {
      const press = new WaveShaperNode(context, { curve: distortionCurve(1.8), oversample: '2x' });
      // 반응하기 전인 첫 0.4초에 가장 세게 때리고 그 뒤로는 내려와, 처음 한 방이 더 크게 느껴지게 한다.
      const punch = new GainNode(context);
      envelope(punch.gain, [
        [0, 1],
        [0.4, 1],
        [0.8, 0.6],
      ]);
      press.connect(punch).connect(context.destination);
      const hit = new GainNode(context);
      envelope(hit.gain, [
        [0, 1.2],
        [0.5, recording ? 0.001 : 1],
      ]);
      hit.connect(press);
      addImpact(context, hit);
      // 녹음이 있으면 합성 비명은 첫 순간의 날카로움만 보탠다.
      const edge = new GainNode(context);
      envelope(edge.gain, [
        [0, recording ? 0.5 : 1],
        [0.35, recording ? 0.001 : 1],
      ]);
      edge.connect(press);
      addScreamVoices(context, edge);
      if (!recording) return;
      const voice = new AudioBufferSourceNode(context, { buffer: recording });
      voice.connect(new GainNode(context, { gain: 2 })).connect(press);
      voice.start(0, loudFrom(recording));
    });
    return normalize(buffer);
  }

  async function renderHeartbeat() {
    const buffer = await renderSound(0.6, (context) => {
      for (const at of [0, 0.2]) {
        const thump = new OscillatorNode(context, { type: 'triangle' });
        envelope(thump.frequency, [
          [at, 95],
          [at + 0.14, 42],
        ]);
        const level = new GainNode(context, { gain: 0 });
        envelope(level.gain, [
          [at, 0.001],
          [at + 0.012, at === 0 ? 1 : 0.7],
          [at + 0.2, 0.001],
        ]);
        thump.connect(level).connect(context.destination);
        thump.start(at);
        thump.stop(at + 0.22);
      }
    });
    return normalize(buffer);
  }

  const sounds = { screams: new Map(), waits: [] };
  const soundsReady = (async () => {
    const screamNames = [...new Set(SCENES.map((scene) => scene[4]))];
    const loadScream = async (name) => sounds.screams.set(name, await renderScream(await loadRecording(name)));
    const [heartbeat, waits] = await Promise.all([
      renderHeartbeat(),
      Promise.all(WAIT_SOUNDS.map((name) => loadRecording(name))),
      ...screamNames.map((name) => loadScream(name)),
    ]);
    Object.assign(sounds, { heartbeat, waits: waits.filter(Boolean) });
  })();

  let speaker;
  const playing = new Set();

  // 브라우저는 키를 누른 뒤에만 소리를 허락하므로 Enter를 누를 때 부른다.
  function unlockAudio() {
    speaker ??= new AudioContext({ latencyHint: 'interactive' });
    if (speaker.state !== 'running') speaker.resume().catch(() => {});
    ui.music.play().catch(() => {});
  }

  function track(source, output, volume = 1) {
    const level = new GainNode(speaker, { gain: volume });
    source.connect(output ?? level);
    output?.connect(level);
    level.connect(speaker.destination);
    const sound = { source, level };
    playing.add(sound);
    source.addEventListener('ended', () => playing.delete(sound));
    source.start();
  }

  // side: -1은 왼쪽 귀, 1은 오른쪽 귀. rate: 높낮이를 조금씩 바꿔 같은 소리도 다르게 들리게 한다.
  function playSound(buffer, { side = 0, rate = 1, volume = 1 } = {}) {
    if (!speaker || !buffer) return;
    const source = new AudioBufferSourceNode(speaker, { buffer, playbackRate: rate });
    // 가운데 소리를 좌우 배치에 통과시키면 30% 작아지므로 한쪽 귀 소리만 거친다.
    track(source, side === 0 ? undefined : new StereoPannerNode(speaker, { pan: side }), volume);
  }

  // 귀보다 몸으로 느껴지는 낮은 울림. 두 음이 살짝 어긋나 웅웅거리며, 기다릴수록 커진다.
  function playDrone() {
    if (!speaker) return;
    for (const frequency of [55, 58.5, 82.6]) {
      const swell = new GainNode(speaker, { gain: 0.001 });
      swell.gain.exponentialRampToValueAtTime(0.035, speaker.currentTime + 5);
      track(new OscillatorNode(speaker, { type: 'triangle', frequency }), swell);
    }
  }

  // 지금 나는 소리를 끊지 않고 멀어지게 한다.
  function fadeSounds(seconds) {
    for (const { level } of playing) level.gain.setTargetAtTime(0, speaker.currentTime, seconds / 3);
  }

  let musicFade;
  function fadeMusic(target, seconds) {
    clearInterval(musicFade);
    const from = ui.music.volume;
    const startedAt = performance.now();
    musicFade = setInterval(() => {
      const progress = Math.min(1, (performance.now() - startedAt) / (seconds * 1000));
      ui.music.volume = from + (target - from) * progress;
      if (progress === 1) clearInterval(musicFade);
    }, 40);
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
          { transform: faceTransform(scene, 0.45), easing: 'cubic-bezier(.1,.9,.2,1)' },
          { transform: faceTransform(scene, 1.4), offset: 0.04 },
          { transform: faceTransform(scene, 1), offset: 0.09 },
          { transform: faceTransform(scene, 1.9) },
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

  let state = 'waiting'; // waiting(시작 전), ready(기다리는 중), testing(귀신 등장)
  let startTime = 0;
  let roundId = 0;
  let timers = [];
  const reactionTimes = [];

  function later(action, delay) {
    timers.push(setTimeout(action, delay));
  }

  // 심장 소리는 갈수록 빨라지고 귀신이 덮칠 때까지 이어진다.
  function planHeartbeats(wait) {
    for (let at = 0; at < wait - 150; at += Math.max(400, 950 - at * 0.13)) {
      later(() => playSound(sounds.heartbeat, { volume: 0.16 }), at);
    }
  }

  // 한 판에 한 번쯤, 등장 시점과 상관없이 한쪽 귀 멀리서 들린다.
  function planWaitSound(wait) {
    if (sounds.waits.length === 0 || Math.random() < 0.25) return;
    const buffer = sounds.waits[Math.floor(Math.random() * sounds.waits.length)];
    const side = Math.random() < 0.5 ? -0.8 : 0.8;
    later(() => playSound(buffer, { side, rate: between(0.8, 1), volume: 0.3 }), between(500, wait - 700));
  }

  // 음악과 울림이 서서히 멀어지고 심장 소리만 남는다. 셋 중 한 번은 가라앉지 않은 채 덮쳐서 때를 짐작할 수 없다.
  function planLull(wait) {
    if (Math.random() < 1 / 3) return;
    const length = Math.min(wait - 400, between(1200, 2800));
    later(() => {
      fadeMusic(0, length / 1000);
      fadeSounds(length / 1000);
    }, wait - length);
  }

  function scare(scene) {
    state = 'testing';
    clearInterval(musicFade);
    ui.music.volume = 0;
    silenceSounds();
    showScene(scene);
    playSound(sounds.screams.get(SCENES[scene][4]), { rate: between(0.93, 1.06) });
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
    fadeMusic(DREAD_MUSIC_VOLUME, 1.2);
    playDrone();
    planHeartbeats(wait);
    planWaitSound(wait);
    planLull(wait);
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
    fadeMusic(MUSIC_VOLUME, 1.5);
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
