/**
 * Jest stand-in for react-native-view-shot: the real package requires the
 * native snapshot renderer, which jest does not have. The vision suite
 * overrides captureRef per test (resolve a base64 string, resolve '', or
 * reject) to cover the renderInkPageToPng paths; the default rejects so an
 * un-mocked call can never fake a successful capture.
 */
export const captureRef: jest.Mock<Promise<string>, []> = jest.fn(
  () => Promise.reject(new Error('react-native-view-shot captureRef: override captureRef in this test')),
);

export const releaseCapture: jest.Mock<void, [string]> = jest.fn();

export const captureScreen: jest.Mock<Promise<string>, []> = jest.fn(
  () => Promise.reject(new Error('react-native-view-shot captureScreen: not supported in jest')),
);
