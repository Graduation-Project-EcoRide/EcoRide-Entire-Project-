module.exports = {
  testEnvironment: 'node',
  globalSetup: './tests/global-setup.js',
  testTimeout: 60000,
  maxWorkers: 1, // every test file shares one test database, so files must never run in parallel
  testMatch: ['<rootDir>/tests/**/*.test.js'],
  collectCoverageFrom: [
    'src/services/**/*.js', 'src/db/**/*.js', 'src/jobs/**/*.js',
    'src/lib/**/*.js', 'src/middleware/**/*.js', 'src/controllers/**/*.js', 'src/routes/**/*.js',
    'src/notifications/**/*.js', 'src/sockets/**/*.js', 'src/integrations/**/*.js', 'src/serializers/**/*.js',
  ],
  // NFR05 / O8: business rules need at least 60% line coverage, overall AND in the service layer on its own. `npm run test:coverage` fails below either.
  coverageThreshold: { global: { lines: 60 }, './src/services/': { lines: 60 } },
};
