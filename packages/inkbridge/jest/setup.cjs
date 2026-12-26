// react-native-gesture-handler registers its jest matchers/handlers here so
// the Pan gesture in the capture-canvas tests drives through
// fireGestureHandler/getByGestureTestId.
require('react-native-gesture-handler/jestSetup');
