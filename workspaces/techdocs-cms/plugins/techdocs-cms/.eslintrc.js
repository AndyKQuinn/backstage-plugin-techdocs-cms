module.exports = require('@backstage/cli/config/eslint-factory')(__dirname, {
  rules: {
    // The frontend must never pull in backend code.
    'no-restricted-imports': [
      'error',
      {
        patterns: [
          {
            group: [
              '@backstage-community/plugin-techdocs-cms-backend*',
              '@backstage-community/plugin-techdocs-cms-node*',
            ],
            message: 'Frontend code must not import backend packages.',
          },
        ],
      },
    ],
  },
});
