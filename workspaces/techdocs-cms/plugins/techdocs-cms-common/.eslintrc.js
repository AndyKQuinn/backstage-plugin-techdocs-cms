module.exports = require('@backstage/cli/config/eslint-factory')(__dirname, {
  rules: {
    // Common code runs in both the browser and Node.
    'no-restricted-imports': [
      'error',
      {
        paths: [
          'fs',
          'path',
          'os',
          'crypto',
          'child_process',
          'stream',
        ].flatMap(m => [m, `node:${m}`]),
        patterns: [
          {
            group: [
              '@backstage-community/plugin-techdocs-cms',
              '@backstage-community/plugin-techdocs-cms-backend*',
              '@backstage-community/plugin-techdocs-cms-node*',
              '@backstage/core-*',
              '@backstage/backend-*',
            ],
            message: 'Common code must stay isomorphic.',
          },
        ],
      },
    ],
  },
  overrides: [
    {
      // Tests run in Node and may read fixtures from disk.
      files: ['**/*.test.ts'],
      rules: { 'no-restricted-imports': 'off' },
    },
  ],
});
