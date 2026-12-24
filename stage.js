// 게임 화면. 기다리는 동안의 장소와 어둠 속 얼굴, 귀신이 튀어나오는 움직임을 맡는다.
// file://로 열어도 돌아가야 하므로 모듈이 아닌 일반 스크립트로 두고 globalThis.gameStage로 내보낸다.
(() => {
  'use strict';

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

  // 장소 그림과 귀신이 튀어나올 어두운 곳의 위치(가로 %, 세로 %), 그 안에 얼굴이 들어갈 크기.
  const PLACES = [
    ['house', 50, 59, 0.1],
    ['hallway', 50, 50, 0.12],
    ['window', 50, 40, 0.22],
    ['stairs', 50, 42, 0.2],
    ['closet', 51, 45, 0.2],
    ['forest', 50, 45, 0.18],
  ];
  const STAGE_MARGIN = 0.1; // index.html의 .image-container가 화면 밖으로 나간 만큼(vmax)

  const byId = (id) => document.getElementById(id);
  const stage = byId('image-container');
  const flash = byId('flash');
  const lurker = byId('lurker');
  const place = byId('place');
  const calmMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const between = (min, max) => min + Math.random() * (max - min);

  const images = SCENES.map((_, index) => {
    const image = document.createElement('img');
    image.src = `${IMAGE_DIR}/${index + 1}.jpg`;
    image.className = 'test-image';
    image.alt = '';
    stage.append(image);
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

  // 장소의 어두운 곳에서 작게 나타나 코앞까지 달려든다. 장소가 계속 보이도록 얼굴 둘레만 그린다.
  function emergeFrom([, left, top, size], [x, y, zoom]) {
    const margin = STAGE_MARGIN * Math.max(innerWidth, innerHeight);
    const inStage = (percent, length) => ((margin + (percent / 100) * length) / (length + 2 * margin)) * 100;
    const shift = `translate(${inStage(left, innerWidth) - x}%, ${inStage(top, innerHeight) - y}%)`;
    return {
      ...ENTRANCES.rush,
      start: `${shift} rotate(0deg) scale(${size}) translate(0%, 0%) rotate(0deg) scale(${zoom})`,
    };
  }

  let lastEntrance = 'front';
  function drawEntrance() {
    const names = Object.keys(ENTRANCES).filter((name) => name !== lastEntrance);
    lastEntrance = names[Math.floor(Math.random() * names.length)];
    return ENTRANCES[lastEntrance];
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

  // 세로로 긴 화면에서는 같은 배율이면 얼굴이 양옆으로 넘치므로 덜 확대한다. 배율은 가로 화면에서 맞춘 값이다.
  function fitZoom(zoom) {
    const narrowness = Math.min(1, innerWidth / innerHeight);
    return Math.max(1, zoom * Math.max(0.7, narrowness ** 0.6));
  }

  // 얼굴 둘레만 남기고 어둠에 녹인다. 세로 화면에서는 사진 옆이 잘려 나가 얼굴이 화면 너비보다 넓어지므로 가로로 늘린다.
  function faceMask([x, y, zoom], size, solid) {
    const stretch = Math.max(1, (1.4 * innerHeight) / innerWidth);
    // 사진의 네모난 가장자리도 녹인다. 녹는 폭은 화면 밖으로 나간 여백만큼이라 다 다가오면 보이지 않는다.
    const margin = STAGE_MARGIN * Math.max(innerWidth, innerHeight);
    const melt = (direction, length) => {
      const width = (margin / (length + 2 * margin)) * 100;
      return `linear-gradient(${direction}, transparent, #000 ${width}%, #000 ${100 - width}%, transparent)`;
    };
    return [
      `radial-gradient(${(size / zoom) * stretch}% ${size / zoom}% at ${x}% ${y}%, #000 ${solid}%, transparent)`,
      melt('to right', innerWidth),
      melt('to bottom', innerHeight),
    ].join(', ');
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
  function lunge(image, scene, entrance) {
    const { from = IN_PLACE, near, isTurned, isFloating, easing = SMOOTH, arrive = 0.04 } = entrance;
    const { start = `${from} ${faceTransform(scene, near, isTurned)}` } = entrance;
    // 작게 보일 때 사진 테두리가 드러나지 않게 한다.
    image.style.maskImage = isFloating ? faceMask(scene, 62, 45) : '';
    const face = (closeness) => `${IN_PLACE} ${faceTransform(scene, closeness, isTurned)}`;
    // 눈에 들어올 틈 없이 달려들고, Esc를 누를 때까지 계속 다가온다.
    motions = [
      image.animate(
        [
          { transform: start, easing },
          { transform: face(1.4), offset: arrive },
          { transform: face(1), offset: arrive + 0.05 },
          { transform: face(1.9) },
        ],
        { duration: 2600, fill: 'forwards' },
      ),
      stage.animate(shakeFrames(8, 24), { duration: 750 }),
      stage.animate([...shakeFrames(0.7, 8), { transform: 'none' }], {
        duration: 420,
        delay: 750,
        iterations: Infinity,
      }),
      // 번쩍임은 광과민성 위험 때문에 한 번만 넣는다.
      flash.animate([{ opacity: 0.85 }, { opacity: 0 }], { duration: 110 }),
    ];
  }

  function showScene(index) {
    const image = images[index];
    const [x, y, zoom, brightness] = SCENES[index];
    const scene = [x, y, fitZoom(zoom)];
    image.style.objectPosition = `${x}% ${y}%`;
    image.style.transformOrigin = `${x}% ${y}%`;
    image.style.filter = `contrast(1.15) brightness(${brightness})`;
    image.style.transform = faceTransform(scene, 1);
    image.classList.add('shown');
    stage.classList.add('shown');
    if (calmMotion.matches) return;
    stage.classList.toggle('open', Boolean(currentPlace));
    lunge(image, scene, currentPlace ? emergeFrom(currentPlace, SCENES[index]) : drawEntrance());
  }

  // ---------- 장소 ----------

  let currentPlace;
  let placeDeck = [];
  let placeMotion;

  const placeImages = PLACES.map(([name]) => {
    const image = new Image();
    image.src = `${IMAGE_DIR}/place/${name}.jpg`;
    return image;
  });

  // 어둠이 걷히며 장소가 보이고, 그 안의 어두운 곳으로 천천히 다가간다.
  // 다가가는 빠르기가 늘 같아서 언제 튀어나올지는 알 수 없다.
  async function enterPlace() {
    if (placeDeck.length === 0) placeDeck = PLACES.map((_, index) => index).toSorted(() => Math.random() - 0.5);
    const index = placeDeck.pop();
    try {
      await placeImages[index].decode();
    } catch {
      return; // 그림을 못 읽으면 까만 화면으로 이어 간다.
    }
    const [, left, top] = PLACES[index];
    place.src = placeImages[index].src;
    place.style.objectPosition = `${left}% ${top}%`;
    place.style.transformOrigin = `${left}% ${top}%`;
    return PLACES[index];
  }

  function showPlace(entered) {
    currentPlace = entered;
    if (!entered) return;
    place.classList.add('shown');
    if (calmMotion.matches) return;
    placeMotion = place.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.7)' }], {
      duration: 12_000,
      fill: 'forwards',
    });
  }

  function leavePlace() {
    placeMotion?.cancel();
    place.classList.remove('shown');
    currentPlace = undefined;
  }

  function hideScene() {
    for (const motion of motions) motion.cancel();
    motions = [];
    stage.classList.remove('shown', 'open');
    for (const image of images) image.classList.remove('shown');
  }

  // 어둠 속 얼굴. size는 처음 크기의 몇 배인지, [left, top]은 얼굴이 떠 있는 화면 위치(%)다.
  // 장소가 보이면 그곳의 어두운 데서, 아니면 화면 한쪽에서 나타난다.
  function placeLurker(except) {
    const others = images.map((_, index) => index).filter((index) => index !== except);
    const index = others[Math.floor(Math.random() * others.length)];

    const [x, y, zoom, brightness] = SCENES[index];
    const { style } = lurker;
    const aside = Math.random() < 0.5 ? between(18, 34) : between(66, 82);
    const [, left, top, opening = 0.13] = currentPlace ?? ['', aside, between(36, 52)];
    lurker.src = images[index].src;
    style.objectPosition = `${x}% ${y}%`;
    style.transformOrigin = `${x}% ${y}%`;
    style.maskImage = faceMask([x, y, zoom], 52, 30);
    style.filter = `grayscale(0.7) brightness(${brightness * 0.55})`;
    return (size, opacity) => {
      lurker.hidden = false;
      style.transform = `translate(${left - x}%, ${top - y}%) scale(${zoom * Math.min(0.36, size * opening)})`;
      style.opacity = opacity;
    };
  }

  function hideLurker() {
    lurker.hidden = true;
  }

  globalThis.gameStage = {
    sounds: SCENES.map((scene) => scene[4]),
    drawScene,
    ready: (index) => images[index].decode(),
    enterPlace,
    showPlace,
    showScene,
    placeLurker,
    hideLurker,
    clear() {
      hideScene();
      hideLurker();
      leavePlace();
    },
  };
})();
