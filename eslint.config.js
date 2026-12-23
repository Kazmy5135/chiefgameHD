import js from '@eslint/js';
import tseslint from 'typescript-eslint';

/**
 * 分层规则：engine 不认识插件，插件只能用引擎的公共入口，插件之间互不引用。
 * 只有一处例外：骨架、通道、动作这套东西由 creatures 写、猎手也用，只从 `creatures/kit.ts` 引。
 */
const pluginNames = [
  'lighting-gi',
  'water-rain',
  'materials',
  'creatures',
  'vfx',
  'world',
  'hunter',
  'audio',
];
const allowed = { hunter: ['!**/creatures/kit.ts'] };
const pluginBoundaries = pluginNames.map((name) => ({
  files: [`src/plugins/${name}/**/*.ts`],
  rules: {
    'no-restricted-imports': [
      'error',
      {
        patterns: [
          { group: ['**/engine/**'], message: '插件只能从 #engine 引入。' },
          {
            group: ['**/play/**', '**/app/**'],
            message: '插件不认识玩法的实现和界面，从 #game 读状态和事件。',
          },
          {
            group: [
              ...pluginNames.filter((other) => other !== name).map((other) => `**/${other}/**`),
              ...(allowed[name] ?? []),
            ],
            message: '插件之间不能互相引用，经过引擎交换数据。',
          },
        ],
      },
    ],
  },
}));

export default tseslint.config(
  { ignores: ['dist', 'output', 'public', 'node_modules', 'tools/modeling'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/explicit-function-return-type': ['error', { allowExpressions: true }],
      'max-lines': ['error', { max: 350, skipBlankLines: true, skipComments: true }],
      'max-lines-per-function': ['error', { max: 80, skipBlankLines: true, skipComments: true }],
      complexity: ['error', 14],
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: '用 engine 的 Random，截图才能重现。' },
      ],
    },
  },
  {
    files: ['src/engine/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['**/plugins/**', '**/app/**'], message: 'engine 不能依赖插件或 app。' }] },
      ],
    },
  },
  {
    files: ['src/game/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/engine/**', '**/plugins/**', '**/play/**', '**/app/**'],
              message: '#game 只有约定，只依赖 #engine。',
            },
          ],
        },
      ],
    },
  },
  { files: ['tests/**/*.ts'], rules: { 'max-lines-per-function': 'off' } },
  ...pluginBoundaries,
);
