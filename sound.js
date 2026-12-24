// 게임 소리. 녹음한 비명에 합성한 충격음을 겹쳐 미리 만들어 두고, 등장 순간에 지연 없이 튼다.
// file://로 열어도 돌아가야 하므로 모듈이 아닌 일반 스크립트로 두고 globalThis.gameSound로 내보낸다.
(() => {
  'use strict';

  const AUDIO_DIR = 'resource/audio/scare';
  // 기다리는 동안 어둠 속에서 가끔 들리는 소리
  const WAIT_SOUNDS = ['wait-whisper-1', 'wait-whisper-2', 'wait-creak-1', 'wait-creak-2', 'wait-breath'];
  // 귀신 없이 소리만 나는 헛기척
  const FAKE_SOUNDS = ['fake-door', 'fake-iron', 'fake-metal', 'fake-knock'];
  // 등 뒤에서 다가오는 발소리
  const STEP_SOUNDS = ['step-1', 'step-2', 'step-3'];
  const PEAK_VOLUME = 0.9; // 이보다 키우면 이어폰에서 귀가 다칠 수 있다
  const MUSIC_VOLUME = 0.8;
  // 기다리는 동안의 음악. 판마다 정해지는 크기(game.js의 LOUDNESS)와 곱한다.
  const DREAD_MUSIC_VOLUME = 0.6;
  const SAMPLE_RATE = 44_100;

  // 휴대폰 스피커는 200Hz 아래를 거의 못 내므로 낮은 소리에 높은 음을 겹쳐 들리게 한다.
  const isSmallSpeaker = matchMedia('(pointer: coarse)').matches;

  const music = document.getElementById('background-music');
  const between = (min, max) => min + Math.random() * (max - min);
  const pick = (list) => list[Math.floor(Math.random() * list.length)];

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
      const press = new WaveShaperNode(context, { curve: distortionCurve(2.6), oversample: '2x' });
      // 반응하기 전인 첫 0.4초에 가장 세게 때리고 그 뒤로는 조금 내려와, 처음 한 방이 더 크게 느껴지게 한다.
      const punch = new GainNode(context);
      envelope(punch.gain, [
        [0, 1],
        [0.4, 1],
        [0.8, 0.8],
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

  // 심장 소리에 겹치는, 가슴을 두드리는 듯한 음
  function addKnock(context, output, at) {
    const knock = new OscillatorNode(context, { type: 'triangle' });
    envelope(knock.frequency, [
      [at, 420],
      [at + 0.1, 210],
    ]);
    knock.connect(new GainNode(context, { gain: 0.8 })).connect(output);
    knock.start(at);
    knock.stop(at + 0.22);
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
        if (isSmallSpeaker) addKnock(context, level, at);
        thump.start(at);
        thump.stop(at + 0.22);
      }
    });
    return normalize(buffer);
  }

  const sounds = { screams: new Map(), waits: [], fakes: [], steps: [], breaths: [] };
  const loadAll = async (names) => {
    const recordings = await Promise.all(names.map((name) => loadRecording(name)));
    return recordings.filter(Boolean);
  };

  async function prepare(screamNames) {
    const loadScream = async (name) => sounds.screams.set(name, await renderScream(await loadRecording(name)));
    const [heartbeat, waits, fakes, steps, breaths] = await Promise.all([
      renderHeartbeat(),
      loadAll(WAIT_SOUNDS),
      loadAll(FAKE_SOUNDS),
      loadAll(STEP_SOUNDS),
      loadAll(['near-breath']),
      ...[...new Set(screamNames)].map((name) => loadScream(name)),
    ]);
    Object.assign(sounds, { heartbeat, waits, fakes, steps, breaths });
  }

  let speaker;
  let room; // 기다리는 동안의 소리가 모두 지나는 곳. 여기서 크기를 한꺼번에 바꾼다.
  const playing = new Set();

  // 아이폰은 <audio>의 volume을 바꿔도 듣지 않으므로 음악도 Web Audio를 거쳐 크기를 바꾼다.
  // index.html을 file://로 열면 브라우저가 그 길을 막아 소리가 끊기므로 그때만 volume을 쓴다.
  let musicLevel;
  let musicVolume = MUSIC_VOLUME;
  function setMusicVolume(volume) {
    musicVolume = volume;
    if (musicLevel) musicLevel.gain.value = volume;
    else music.volume = volume;
  }

  function routeMusic() {
    if (location.protocol === 'file:') return;
    musicLevel = new GainNode(speaker, { gain: musicVolume });
    new MediaElementAudioSourceNode(speaker, { mediaElement: music }).connect(musicLevel).connect(speaker.destination);
    music.volume = 1;
  }

  // 브라우저는 키를 누르거나 터치한 뒤에만 소리를 허락하므로 판을 시작할 때 부른다.
  function unlockAudio() {
    if (!speaker) {
      speaker = new AudioContext({ latencyHint: 'interactive' });
      routeMusic();
      room = new GainNode(speaker);
      // 여러 소리가 겹쳐 커져도 찢어지지 않고, 가장 큰 순간도 비명보다 작게 묶는다.
      const limiter = new WaveShaperNode(speaker, { curve: distortionCurve(1.8) });
      const ceiling = new GainNode(speaker, { gain: 0.7 });
      room.connect(limiter).connect(ceiling).connect(speaker.destination);
    }
    if (speaker.state !== 'running') speaker.resume().catch(() => {});
    music.play().catch(() => {});
  }

  function track(source, effects, volume = 1, output = room) {
    const level = new GainNode(speaker, { gain: volume });
    let last = source;
    for (const node of [...effects, level, output]) last = last.connect(node);
    const sound = { source, level };
    playing.add(sound);
    source.addEventListener('ended', () => playing.delete(sound));
    source.start();
  }

  // side: -1은 왼쪽 귀, 1은 오른쪽 귀. rate: 높낮이를 조금씩 바꿔 같은 소리도 다르게 들리게 한다.
  // cutoff: 이 높이(Hz) 위의 소리를 깎아 벽 너머나 먼 곳에서 나는 것처럼 들리게 한다.
  function playSound(buffer, { side = 0, rate = 1, volume = 1, cutoff, output } = {}) {
    if (!speaker || !buffer) return;
    const source = new AudioBufferSourceNode(speaker, { buffer, playbackRate: rate });
    // 가운데 소리를 좌우 배치에 통과시키면 30% 작아지므로 한쪽 귀 소리만 거친다.
    const effects = side === 0 ? [] : [new StereoPannerNode(speaker, { pan: side })];
    if (cutoff) effects.unshift(new BiquadFilterNode(speaker, { type: 'lowpass', frequency: cutoff }));
    track(source, effects, volume, output);
  }

  // 귀보다 몸으로 느껴지는 낮은 울림. 두 음이 살짝 어긋나 웅웅거리며, 기다릴수록 커진다.
  function playDrone() {
    if (!speaker) return;
    const pitches = isSmallSpeaker ? [220, 233, 330] : [55, 58.5, 82.6];
    for (const frequency of pitches) {
      const swell = new GainNode(speaker, { gain: 0.001 });
      swell.gain.exponentialRampToValueAtTime(0.08, speaker.currentTime + 5);
      track(new OscillatorNode(speaker, { type: 'triangle', frequency }), [swell]);
    }
  }

  // 지금 나는 소리를 끊지 않고 멀어지게 한다.
  function fadeSounds(seconds) {
    for (const { level } of playing) level.gain.setTargetAtTime(0, speaker.currentTime, seconds / 3);
  }

  let musicFade;
  function fadeMusic(target, seconds) {
    clearInterval(musicFade);
    const from = musicVolume;
    const startedAt = performance.now();
    musicFade = setInterval(() => {
      const progress = Math.min(1, (performance.now() - startedAt) / (seconds * 1000));
      setMusicVolume(from + (target - from) * progress);
      if (progress === 1) clearInterval(musicFade);
    }, 40);
  }

  // 음악과 기다리는 소리를 다 같이 키우거나 줄인다.
  function setLoudness(level, seconds) {
    fadeMusic(Math.min(1, DREAD_MUSIC_VOLUME * level), seconds);
    room?.gain.setTargetAtTime(level, speaker.currentTime, seconds / 3);
  }

  function silenceSounds() {
    for (const { source, level } of playing) {
      level.gain.setTargetAtTime(0, speaker.currentTime, 0.012);
      source.stop(speaker.currentTime + 0.08);
    }
    playing.clear();
  }

  globalThis.gameSound = {
    prepare,
    unlock: unlockAudio,
    calmMusic: () => fadeMusic(MUSIC_VOLUME, 1.5),
    startDread(loudness) {
      setLoudness(loudness, 1);
      playDrone();
    },
    swell: setLoudness,
    driftAway(seconds) {
      fadeMusic(0, seconds);
      fadeSounds(seconds);
    },
    beat: () => playSound(sounds.heartbeat, { volume: 0.7 }),
    // 한쪽 귀 멀리서 들린다.
    murmur: () => playSound(pick(sounds.waits), { side: pick([-0.8, 0.8]), rate: between(0.8, 1), volume: 0.75 }),
    // 움찔할 만큼 크지만 비명보다는 작다.
    fake: () =>
      playSound(pick(sounds.fakes), {
        side: pick([-0.6, 0.6]),
        rate: between(0.85, 1.05),
        volume: 0.85,
        output: speaker.destination,
      }),
    // closeness: 0은 복도 끝, 1은 바로 등 뒤. 가까울수록 크고 또렷하다.
    step: (closeness, side) =>
      playSound(pick(sounds.steps), {
        side: side * (0.8 - 0.4 * closeness),
        rate: between(0.78, 0.9),
        volume: 0.25 + 0.6 * closeness,
        cutoff: 450 * 14 ** closeness,
      }),
    // 귀 바로 옆에서 내쉬는 숨
    nearBreath: (side) => playSound(pick(sounds.breaths), { side, rate: between(0.75, 0.9), volume: 0.85 }),
    scream(name) {
      clearInterval(musicFade);
      setMusicVolume(0);
      silenceSounds();
      playSound(sounds.screams.get(name), { rate: between(0.93, 1.06), output: speaker.destination });
    },
    silence: silenceSounds,
    pauseMusic: () => music.pause(),
    resumeMusic: () => music.play().catch(() => {}),
  };

  setMusicVolume(MUSIC_VOLUME);
  music.play().catch(() => {}); // 막히면 판을 시작할 때 다시 튼다.
})();
