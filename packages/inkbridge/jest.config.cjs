module.exports = {
  preset: 'react-native',
  testMatch: ['<rootDir>/src/**/*.test.ts?(x)'],
  setupFiles: ['<rootDir>/jest/setup.cjs'],
  moduleNameMapper: {
    // react-native-svg components need the native SVG renderer; stub Svg/Path
    // so the ink replay view renders in jest (see jest/mocks/react-native-svg).
    '^react-native-svg$': '<rootDir>/jest/mocks/react-native-svg.tsx',
    // react-native-view-shot needs the native snapshot renderer; stub
    // captureRef so renderInkPageToPng tests drive the orchestration
    // contract (see jest/mocks/react-native-view-shot).
    '^react-native-view-shot$': '<rootDir>/jest/mocks/react-native-view-shot.ts',
  },
  transformIgnorePatterns: ['node_modules/(?!((jest-)?react-native|@react-native(-community)?)/)'],
};
