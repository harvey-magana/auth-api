
const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  {
    ignores: [
      'node_modules/**',
      'coverage/**',
      'logger/logs/**'
    ]
  },

  js.configs.recommended,

  {
    files: ['**/*.js', '**/*.cjs'],

    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      globals: {
        ...globals.node
      }
    },

    rules: {
      indent: ['error', 'tab'],
      'linebreak-style': ['error', 'unix'],
      quotes: ['error', 'single'],
      semi: ['error', 'always']
    }
  },

  {
    files: [
      '**/*.test.js',
      '**/*.spec.js'
    ],

    languageOptions: {
      globals: {
        ...globals.jest
      }
    }
  }
];
