import { homedir } from 'node:os';
import { pathToFileURL } from 'node:url';

const kit = await import(pathToFileURL(`${homedir()}/.config/eslint-kit/base.js`).href);

export default [
  ...kit.presets,
  {
    files: ['game.js', 'sound.js', 'stage.js'],
    languageOptions: { sourceType: 'script', globals: kit.globals.browser },
    rules: {
      // index.html을 file://로 바로 열 수 있어야 해서 모듈로 만들 수 없다.
      'unicorn/prefer-module': 'off',
      'unicorn/prefer-top-level-await': 'off',
      // 반복문 번호 i, j는 그대로 읽힌다.
      'unicorn/name-replacements': ['error', { replacements: { i: false, j: false } }],
      // id로만 찾는다.
      'unicorn/prefer-query-selector': 'off',
      // 재생이 막혀도 게임은 이어져야 해서 결과를 기다리지 않는다.
      'unicorn/prefer-await': 'off',
      // 게임 연출용 난수라 보안과 관계없다.
      'sonarjs/pseudo-random': 'off',
      // 모듈이 아니라서 sound.js와 stage.js는 전역 객체 하나씩(gameSound, gameStage)으로 내보낸다.
      'unicorn/no-global-object-property-assignment': 'off',
      complexity: ['error', 10],
      'max-lines': ['error', { max: 450, skipBlankLines: true, skipComments: true }],
    },
  },
  kit.configFileOverrides,
  kit.prettier,
];
