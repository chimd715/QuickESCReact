// 게임 화면. 기다리는 동안의 장소와 어둠 속 얼굴, 귀신이 튀어나오는 움직임을 맡는다.
// file://로 열어도 돌아가야 하므로 모듈이 아닌 일반 스크립트로 두고 globalThis.gameStage로 내보낸다.
(() => {
  'use strict';

  const IMAGE_DIR = 'resource/img-clean';

  // 장면마다 얼굴 위치(가로 %, 세로 %)와 얼굴이 화면을 채우는 배율, 어두운 장면의 밝기, 소리 이름. 순서가 파일 번호(1.jpg~)다.
  const WIDE_SCENES = [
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
  const WIDE_PLACES = [
    ['house', 50, 59, 0.1],
    ['hallway', 50, 50, 0.12],
    ['window', 50, 40, 0.22],
    ['stairs', 50, 42, 0.2],
    ['closet', 51, 45, 0.2],
    ['forest', 50, 45, 0.18],
  ];
  // 휴대폰 세로 화면용. 앞에 파일 이름이 붙고, 배율은 얼굴 너비가 화면 너비에 꼭 차는 값이다.
  // tall/은 세로로 만든 그림이고, 숫자는 위 가로 그림 가운데 얼굴이 크게 나오는 것만 골랐다.
  const TALL_SCENES = [
    ['tall/1', 50, 48, 0.88, 1.2, 'woman-1'],
    ['tall/2', 50, 47, 0.9, 1.1, 'laugh'],
    ['tall/3', 50, 48, 0.88, 1.1, 'roar-2'],
    ['tall/4', 50, 48, 0.86, 1.5, 'roar-1'],
    ['tall/5', 50, 50, 1, 1.2, 'woman-4'],
    ['tall/6', 51, 45, 1, 1.1, 'roar-3'],
    ['tall/7', 50, 44, 1, 1.1, 'shriek'],
    ['tall/8', 50, 49, 0.86, 1.2, 'roar-4'],
    ['3', 55, 40, 1, 1.2, 'woman-2'],
    ['5', 57, 34, 1.9, 1.2, 'woman-3'],
    ['7', 54, 48, 1.02, 1.2, 'woman-3'],
    ['8', 52, 45, 1, 1.2, 'man-1'],
    ['11', 58, 42, 1.9, 1.2, 'man-2'],
  ];
  const TALL_PLACES = [
    ['house', 47, 47, 0.22],
    ['hallway', 50, 45, 0.22],
    ['window', 50, 42, 0.32],
    ['stairs', 49, 45, 0.28],
    ['closet', 50, 47, 0.26],
    ['forest', 50, 45, 0.3],
  ];
  const STAGE_MARGIN = 0.1; // index.html의 .image-container가 화면 밖으로 나간 만큼(vmax)

  const byId = (id) => document.getElementById(id);
  const stage = byId('image-container');
  const flash = byId('flash');
  const lurker = byId('lurker');
  const place = byId('place');
  const calmMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const between = (min, max) => min + Math.random() * (max - min);

  function createImage(file) {
    const image = document.createElement('img');
    image.className = 'test-image';
    image.alt = '';
    image.dataset.src = `${IMAGE_DIR}/${file}.jpg`;
    stage.append(image);
    return image;
  }

  function toSet(sceneRows, placeRows, placeFolder, isTall) {
    return {
      isTall,
      scenes: sceneRows.map(([file, x, y, zoom, brightness, sound]) => ({
        image: createImage(file),
        face: [x, y, zoom],
        brightness,
        sound,
        isWideInTall: isTall && !file.startsWith('tall/'),
      })),
      places: placeRows.map(([name, ...spot]) => ({ image: createImage(`${placeFolder}/${name}`), spot })),
      sceneDeck: [],
      placeDeck: [],
    };
  }

  const wideSet = toSet(
    WIDE_SCENES.map((row, index) => [String(index + 1), ...row]),
    WIDE_PLACES,
    'place',
    false,
  );
  const tallSet = toSet(TALL_SCENES, TALL_PLACES, 'tall', true);
  const currentSet = () => (innerHeight > innerWidth * 1.2 ? tallSet : wideSet);

  // 그림은 쓸 때 내려받고, 연결이 끊겨 실패하면 한 번 더 받는다.
  async function load({ image }) {
    if (!image.src) image.src = image.dataset.src;
    try {
      await image.decode();
    } catch {
      image.src = `${image.dataset.src}?retry`;
      await image.decode();
    }
  }

  // 지금 화면 방향에 쓰는 그림만 하나씩 미리 받는다. 한꺼번에 받으면 휴대폰에서 빠지는 그림이 생긴다.
  async function preload() {
    const set = currentSet();
    for (const item of [...set.scenes, ...set.places]) {
      if (set !== currentSet()) return;
      // 일부러 차례로 받는다.
      await load(item).catch(() => {});
    }
  }

  // 섞어서 한 바퀴 다 보여 준 뒤에 다시 섞는다. 바퀴가 바뀔 때도 같은 것이 잇달아 나오지 않게 한다.
  function draw(deck, items, last) {
    if (deck.length === 0) {
      deck.push(...items);
      for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const swapped = deck[i];
        deck[i] = deck[j];
        deck[j] = swapped;
      }
      if (deck.at(-1) === last) deck.reverse();
    }
    return deck.pop();
  }

  // 받지 못한 그림은 건너뛴다. 비명만 나고 화면이 까만 판이 없게 한다.
  let lastScene;
  async function drawScene() {
    const { sceneDeck, scenes } = currentSet();
    for (let tries = 0; tries < 4; tries++) {
      lastScene = draw(sceneDeck, scenes, lastScene);
      try {
        // 실패했을 때만 다음 것을 받는다.
        await load(lastScene);
        break;
      } catch {
        // 다음 그림으로 넘어간다.
      }
    }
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
  function emergeFrom([left, top, size], { focus, zoom, isTall }) {
    const [x, y] = focus;
    const margin = STAGE_MARGIN * Math.max(innerWidth, innerHeight);
    const inStage = (percent, length) => ((margin + (percent / 100) * length) / (length + 2 * margin)) * 100;
    const shift = `translate(${inStage(left, innerWidth) - x}%, ${inStage(top, innerHeight) - y}%)`;
    return {
      ...(isTall ? TALL_RUSH : ENTRANCES.rush),
      start: `${shift} rotate(0deg) scale(${size}) translate(0%, 0%) rotate(0deg) scale(${zoom})`,
    };
  }

  // 휴대폰은 화면이 작아 멀리 있는 얼굴이 보이지 않으므로 더 가까이서 시작한다.
  const TALL_RUSH = { ...ENTRANCES.rush, from: 'translate(0%, 0%) rotate(0deg) scale(0.35)', arrive: 0.05 };

  let lastEntrance = 'front';
  function drawEntrance() {
    const names = Object.keys(ENTRANCES).filter((name) => name !== lastEntrance);
    lastEntrance = names[Math.floor(Math.random() * names.length)];
    return lastEntrance === 'rush' && currentSet().isTall ? TALL_RUSH : ENTRANCES[lastEntrance];
  }

  // 얼굴이 그림의 어디에 있고 얼마나 확대할지 정한다.
  // 세로 화면에서 가로 그림은 옆이 잘리므로, 얼굴이 가운데 오도록 자르는 자리를 옮긴다.
  function aim(style, { face, isWideInTall }, margin) {
    const [x, y, zoom] = face;
    const { isTall } = currentSet();
    let focusX = x;
    let position = x;
    if (isWideInTall) {
      const width = innerWidth + 2 * margin;
      const imageWidth = (innerHeight + 2 * margin) * 1.5;
      position = Math.min(100, Math.max(0, ((width / 2 - (x / 100) * imageWidth) / (width - imageWidth)) * 100));
      focusX = (((position / 100) * (width - imageWidth) + (x / 100) * imageWidth) / width) * 100;
    }
    style.objectPosition = `${position}% ${y}%`;
    style.transformOrigin = `${focusX}% ${y}%`;
    // 배율은 390x664 화면에서 맞췄다. 더 길쭉한 화면에서는 얼굴 옆이 잘리지 않게 줄인다.
    const fit = isTall ? Math.min(1.1, innerWidth / innerHeight / 0.587) ** 0.5 : 1;
    return { focus: [focusX, y], zoom: zoom * fit, isTall };
  }

  // 얼굴을 화면 가운데로 옮기되 이미지 가장자리가 드러나지 않는 만큼만 옮긴다.
  function faceTransform({ focus, zoom: fullZoom, isTall }, closeness, isTurned = false) {
    const [x, y] = focus;
    const zoom = isTall ? fullZoom * (0.5 + 0.5 * closeness) : 1 + (fullZoom - 1) * closeness;
    const shift = (at) => {
      if (zoom < 1) return 50 - at;
      const before = zoom * (isTurned ? 100 - at : at);
      const after = zoom * 100 - before;
      return Math.min(before - at, Math.max(100 - at - after, 50 - at));
    };
    return `translate(${shift(x)}%, ${shift(y)}%) rotate(${isTurned ? 180 : 0}deg) scale(${zoom})`;
  }

  // 사진의 네모난 가장자리를 어둠에 녹인다. 녹는 폭은 화면 밖으로 나간 여백만큼이라 다 다가오면 보이지 않는다.
  function edgeMask() {
    const margin = STAGE_MARGIN * Math.max(innerWidth, innerHeight);
    const melt = (direction, length) => {
      const width = (margin / (length + 2 * margin)) * 100;
      return `linear-gradient(${direction}, transparent, #000 ${width}%, #000 ${100 - width}%, transparent)`;
    };
    return `${melt('to right', innerWidth)}, ${melt('to bottom', innerHeight)}`;
  }

  // 얼굴 둘레만 남긴다.
  function faceMask({ focus, zoom }, size, solid) {
    const [x, y] = focus;
    return `radial-gradient(${size / zoom}% ${size / zoom}% at ${x}% ${y}%, #000 ${solid}%, transparent), ${edgeMask()}`;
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
    const { isTall } = scene;
    const { start = `${from} ${faceTransform(scene, near, isTurned)}` } = entrance;
    // 작게 보일 때 사진 테두리가 드러나지 않게 한다. 세로 화면에서는 배율이 1보다 작은 그림도 있어 늘 녹인다.
    image.style.maskImage = isTall ? edgeMask() : '';
    if (isFloating) image.style.maskImage = faceMask(scene, isTall ? 85 : 62, 45);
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
      stage.animate(shakeFrames(isTall ? 13 : 8, 24), { duration: 750 }),
      stage.animate([...shakeFrames(0.7, 8), { transform: 'none' }], {
        duration: 420,
        delay: 750,
        iterations: Infinity,
      }),
      // 번쩍임은 광과민성 위험 때문에 한 번만 넣는다.
      flash.animate([{ opacity: 0.85 }, { opacity: 0 }], { duration: 110 }),
    ];
  }

  function showScene(scene) {
    const { image, brightness } = scene;
    const aimed = aim(image.style, scene, STAGE_MARGIN * Math.max(innerWidth, innerHeight));
    image.style.filter = `contrast(1.15) brightness(${brightness})`;
    image.style.transform = faceTransform(aimed, 1);
    image.classList.add('shown');
    stage.classList.add('shown');
    if (calmMotion.matches) return;
    stage.classList.toggle('open', Boolean(currentPlace));
    lunge(image, aimed, currentPlace ? emergeFrom(currentPlace.spot, aimed) : drawEntrance());
  }

  // ---------- 장소 ----------

  let currentPlace;
  let placeMotion;

  // 어둠이 걷히며 장소가 보이고, 그 안의 어두운 곳으로 천천히 다가간다.
  // 다가가는 빠르기가 늘 같아서 언제 튀어나올지는 알 수 없다.
  async function enterPlace() {
    const { placeDeck, places } = currentSet();
    const next = draw(placeDeck, places);
    try {
      await load(next);
    } catch {
      return; // 그림을 못 읽으면 까만 화면으로 이어 간다.
    }
    const [left, top] = next.spot;
    place.src = next.image.src;
    place.style.objectPosition = `${left}% ${top}%`;
    place.style.transformOrigin = `${left}% ${top}%`;
    return next;
  }

  function showPlace(entered) {
    currentPlace = entered;
    if (!entered) return;
    place.classList.add('shown');
    if (calmMotion.matches) return;
    // 세로 화면은 폭이 좁아 많이 다가가면 문틀과 벽이 화면 밖으로 나간다.
    const closest = currentSet().isTall ? 1.25 : 1.7;
    placeMotion = place.animate([{ transform: 'scale(1)' }, { transform: `scale(${closest})` }], {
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
    for (const image of stage.children) image.classList.remove('shown');
  }

  // 어둠 속 얼굴. size는 처음 크기의 몇 배인지, [left, top]은 얼굴이 떠 있는 화면 위치(%)다.
  // 장소가 보이면 그곳의 어두운 데서, 아니면 화면 한쪽에서 나타난다.
  function placeLurker(except) {
    // 아직 받지 못한 그림이 뒤늦게 뜨지 않게 받은 것 가운데서 고른다.
    const others = currentSet().scenes.filter((scene) => scene !== except && scene.image.naturalWidth > 0);
    const scene = others[Math.floor(Math.random() * others.length)] ?? except;
    const { style } = lurker;
    const aside = Math.random() < 0.5 ? between(18, 34) : between(66, 82);
    const [left, top, opening = 0.13] = currentPlace?.spot ?? [aside, between(36, 52)];
    lurker.src = scene.image.src;
    const aimed = aim(style, scene, 0);
    const [x, y] = aimed.focus;
    style.maskImage = faceMask(aimed, aimed.isTall ? 75 : 52, 30);
    style.filter = `grayscale(0.7) brightness(${scene.brightness * 0.55})`;
    const largest = aimed.isTall ? 0.55 : 0.36;
    return (size, opacity) => {
      lurker.hidden = false;
      style.transform = `translate(${left - x}%, ${top - y}%) scale(${aimed.zoom * Math.min(largest, size * opening)})`;
      style.opacity = opacity;
    };
  }

  function hideLurker() {
    lurker.hidden = true;
  }

  preload();
  // 휴대폰을 돌리면 그 방향의 그림을 받는다.
  let preloadedSet = currentSet();
  addEventListener('resize', () => {
    if (currentSet() === preloadedSet) return;
    preloadedSet = currentSet();
    preload();
  });

  globalThis.gameStage = {
    sounds: [...wideSet.scenes, ...tallSet.scenes].map((scene) => scene.sound),
    drawScene,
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
