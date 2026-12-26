/**
 * inkbridge web demo: pointer/pen capture through the web entry, the
 * disabled state, and a theme switch proving styling is injected. The
 * package resolves BY NAME via the workspace dependency.
 */

import React, { useCallback, useState } from 'react';
import {
  InkCanvas,
  InkView,
  decodeInkPage,
  encodeInkPage,
  findStrokeIdAtPoint,
  type InkCaptureTool,
  type InkPageData,
  type InkStroke,
  type InkThemeConfig,
} from '@applicaudia/inkbridge';

const TONE_SWATCHES = ['#1A1A1A', '#0D6EFD', '#B91C1C', '#15803D', '#7C3AED'];

const THEMES: Record<string, InkThemeConfig> = {
  neutral: {},
  sepia: {
    pageBackground: '#FDF6E3',
    pageBorder: '#DEB887',
    hostBackground: '#F5EFE0',
    pageShadow: null,
  },
  slate: {
    pageBackground: '#E2E8F0',
    pageBorder: '#64748B',
    hostBackground: '#475569',
  },
};

export function App(): React.JSX.Element {
  const [pageData, setPageData] = useState<InkPageData | null>(null);
  const [tool, setTool] = useState<InkCaptureTool>('pen');
  const [color, setColor] = useState(TONE_SWATCHES[0]);
  const [disabled, setDisabled] = useState(false);
  const [themeName, setThemeName] = useState<keyof typeof THEMES>('neutral');
  const [lastPointer, setLastPointer] = useState('—');

  const theme = THEMES[themeName];

  const onStrokeCommit = useCallback((stroke: InkStroke) => {
    setPageData((page) => (page === null ? { strokes: [stroke] } : { strokes: [...page.strokes, stroke] }));
    setLastPointer(`stroke ${stroke.id.slice(0, 8)} committed`);
  }, []);

  const onDeleteStrokeAt = useCallback(
    (pageX: number, pageY: number) => {
      setPageData((page) => {
        if (page === null) return page;
        const nearest = findStrokeIdAtPoint(pageX, pageY, page.strokes);
        if (nearest === null) return page;
        return { strokes: page.strokes.filter((stroke) => stroke.id !== nearest) };
      });
    },
    [],
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 24, fontFamily: 'system-ui, sans-serif' }}>
      <h1 style={{ margin: 0, fontSize: 20 }}>inkbridge web demo</h1>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        {TONE_SWATCHES.map((swatch) => (
          <button
            key={swatch}
            onClick={() => setColor(swatch)}
            style={{
              width: 28,
              height: 28,
              borderRadius: 14,
              backgroundColor: swatch,
              border: color === swatch ? '2px solid #111827' : '2px solid transparent',
              cursor: 'pointer',
            }}
            aria-label={`ink tone ${swatch}`}
          />
        ))}
        {(['pen', 'eraser', 'areaEraser'] as const).map((t) => (
          <button key={t} onClick={() => setTool(t)} style={{ fontWeight: tool === t ? 700 : 400 }}>
            {t}
          </button>
        ))}
        <button onClick={() => setDisabled((d) => !d)} style={{ fontWeight: disabled ? 700 : 400 }}>
          {disabled ? 'disabled (replay only)' : 'enabled'}
        </button>
        {(Object.keys(THEMES) as Array<keyof typeof THEMES>).map((name) => (
          <button key={name} onClick={() => setThemeName(name)} style={{ fontWeight: themeName === name ? 700 : 400 }}>
            {name}
          </button>
        ))}
        <button onClick={() => setPageData(null)}>clear</button>
        <button onClick={() => setPageData((page) => (page === null ? page : { strokes: page.strokes.slice(0, -1) }))}>undo</button>
        <button onClick={() => navigator.clipboard?.writeText(pageData === null ? '' : encodeInkPage(pageData))}>copy encoded page</button>
        <span style={{ fontSize: 12, color: '#374151' }}>strokes: {pageData?.strokes.length ?? 0} | last: {lastPointer} | pen draws with pressure (try a stylus)</span>
      </div>

      <div style={{ height: 520, display: 'flex', gap: 16 }}>
        <div style={{ flex: 2, display: 'flex' }}>
          <InkCanvas
            pageData={pageData}
            onStrokeCommit={onStrokeCommit}
            onDeleteStrokeAt={onDeleteStrokeAt}
            tool={tool}
            color={color}
            disabled={disabled}
            fingerDrawingEnabled={false}
            onPenSeen={() => setLastPointer('pen seen')}
            theme={theme}
            accessibilityLabel="Demo ink capture canvas"
            testID="web-demo-canvas"
          />
        </div>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <strong style={{ fontSize: 13 }}>InkView replay</strong>
          <InkView pageData={pageData} theme={theme} accessibilityLabel="Replay of stored strokes" testID="web-demo-view" />
          <button
            onClick={() => {
              const raw = pageData === null ? '' : encodeInkPage(pageData);
              setPageData(raw === '' ? null : decodeInkPage(raw));
            }}
          >
            codec round-trip
          </button>
        </div>
      </div>
    </div>
  );
}
