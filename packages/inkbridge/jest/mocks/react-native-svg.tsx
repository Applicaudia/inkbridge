/**
 * Jest stand-ins for the react-native-svg exports (default Svg, Svg, Path,
 * Rect). The real package requires the native SVG renderer, which jest does
 * not have; ink tests only need to observe the props the components receive
 * (viewBox, d, fill). Svg forwards its ref so the react-native-gesture-
 * handler GestureDetector (ink capture canvas host) can attach to the mocked
 * element the same way it attaches to the real RNSVGSvgView.
 */

import React from 'react';

/** Jest stand-in for Metro's react-native-svg-transformer component output. */
const SvgMock = React.forwardRef(function SvgMock(props: object, ref: React.Ref<unknown>) {
  return React.createElement('Svg', { ...props, ref });
});

export default SvgMock;

export const Svg = React.forwardRef(function Svg(props: object, ref: React.Ref<unknown>) {
  return React.createElement('Svg', { ...props, ref });
});

export function Path(props: object) {
  return React.createElement('Path', props);
}

export function Rect(props: object) {
  return React.createElement('Rect', props);
}
