// 게임 소리. 녹음한 비명에 합성한 충격음을 겹쳐 미리 만들어 두고, 등장 순간에 지연 없이 튼다.
// file://로 열어도 돌아가야 하므로 모듈이 아닌 일반 스크립트로 두고 globalThis.gameSound로 내보낸다.
(() => {
  'use strict';

  const AUDIO_DIR = 'resource/audio/scare';
  // 기다리는 동안 어둠 속에서 가끔 들리는 소리
  const WAIT_SOUNDS = ['wait-whisper-1', 'wait-whisper-2', 'wait-creak-1', 'wait-creak-2', 'wait-breath'];
  // 귀신 없이 소리만 나는 헛기척
  const FAKE_SOUNDS = ['fake-door', 'fake-iron', 'fake-metal', 'fake-knock'];
  const PEAK_VOLUME = 0.9; // 이보다 키우면 이어폰에서 귀가 다칠 수 있다
  const MUSIC_VOLUME = 0.4;
  // 기다리는 동안은 작게 깔아 두어야 비명이 터질 때 확 커진다.
  const DREAD_MUSIC_VOLUME = 0.07;
  const SAMPLE_RATE = 44_100;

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

  const sounds = { screams: new Map(), waits: [], fakes: [] };
  const loadAll = async (names) => {
    const recordings = await Promise.all(names.map((name) => loadRecording(name)));
    return recordings.filter(Boolean);
  };

  async function prepare(screamNames) {
    const loadScream = async (name) => sounds.screams.set(name, await renderScream(await loadRecording(name)));
    const [heartbeat, waits, fakes] = await Promise.all([
      renderHeartbeat(),
      loadAll(WAIT_SOUNDS),
      loadAll(FAKE_SOUNDS),
      ...[...new Set(screamNames)].map((name) => loadScream(name)),
    ]);
    Object.assign(sounds, { heartbeat, waits, fakes });
  }

  let speaker;
  const playing = new Set();

  // 브라우저는 키를 누른 뒤에만 소리를 허락하므로 Enter를 누를 때 부른다.
  function unlockAudio() {
    speaker ??= new AudioContext({ latencyHint: 'interactive' });
    if (speaker.state !== 'running') speaker.resume().catch(() => {});
    music.play().catch(() => {});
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
    const from = music.volume;
    const startedAt = performance.now();
    musicFade = setInterval(() => {
      const progress = Math.min(1, (performance.now() - startedAt) / (seconds * 1000));
      music.volume = from + (target - from) * progress;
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

  globalThis.gameSound = {
    prepare,
    unlock: unlockAudio,
    calmMusic: () => fadeMusic(MUSIC_VOLUME, 1.5),
    startDread() {
      fadeMusic(DREAD_MUSIC_VOLUME, 1.2);
      playDrone();
    },
    driftAway(seconds) {
      fadeMusic(0, seconds);
      fadeSounds(seconds);
    },
    beat: () => playSound(sounds.heartbeat, { volume: 0.16 }),
    // 한쪽 귀 멀리서 들린다.
    murmur: () => playSound(pick(sounds.waits), { side: pick([-0.8, 0.8]), rate: between(0.8, 1), volume: 0.3 }),
    // 움찔할 만큼 크지만 비명보다는 작다.
    fake: () => playSound(pick(sounds.fakes), { side: pick([-0.6, 0.6]), rate: between(0.85, 1.05), volume: 0.75 }),
    scream(name) {
      clearInterval(musicFade);
      music.volume = 0;
      silenceSounds();
      playSound(sounds.screams.get(name), { rate: between(0.93, 1.06) });
    },
    silence: silenceSounds,
  };

  music.volume = MUSIC_VOLUME;
  music.play().catch(() => {}); // 막히면 Enter를 누를 때 다시 튼다.
})();
