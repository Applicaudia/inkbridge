/**
 * inkbridge Expo example: the full capture/replay surface as living docs.
 *
 * Demonstrates: pen tones (color), tool switching (pen / whole-stroke eraser /
 * area eraser), undo/clear gated by onStrokeCountChange, palm rejection with
 * pen-seen gating (the finger-drawing toggle only appears once a real pen is
 * seen), InkView replay beside the canvas, PNG export with the typed
 * InkRenderError path, codec round-trip import (paste an encoded page),
 * captureArm readout, einkMode + a theme switcher proving styling is
 * injected, and ~30 lines of honest session persistence through AsyncStorage.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  InkCanvas,
  InkPageValidationError,
  InkRenderError,
  InkView,
  InkVisionCaptureHost,
  decodeInkPage,
  encodeInkPage,
  findStrokeIdAtPoint,
  renderInkPageToPng,
  type InkCaptureTool,
  type InkPageData,
  type InkStroke,
  type InkThemeConfig,
} from '@applicaudia/inkbridge';

const STORAGE_KEY = 'inkbridge-example/session-v1';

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
    pageShadow: {
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.4,
      shadowRadius: 6,
      elevation: 4,
    },
  },
};

/** Honest session persistence: load on mount, save on every page change. */
function usePersistedPageData(): [InkPageData | null, (page: InkPageData | null) => void, boolean] {
  const [pageData, setPageData] = useState<InkPageData | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (!active) return;
        if (raw !== null) {
          try {
            setPageData(decodeInkPage(raw));
          } catch {
            // A stale or invalid stored page starts empty; the codec error
            // class names the reason if diagnostics are wanted.
          }
        }
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
    return () => {
      active = false;
    };
  }, []);

  const update = useCallback((page: InkPageData | null) => {
    setPageData(page);
    const raw = page === null ? null : encodeInkPage(page);
    if (raw === null) {
      AsyncStorage.removeItem(STORAGE_KEY).catch(() => undefined);
    } else {
      AsyncStorage.setItem(STORAGE_KEY, raw).catch(() => undefined);
    }
  }, []);

  return [pageData, update, loaded];
}

export default function App(): React.JSX.Element {
  const [pageData, setPageData, loaded] = usePersistedPageData();
  const [tool, setTool] = useState<InkCaptureTool>('pen');
  const [color, setColor] = useState(TONE_SWATCHES[0]);
  const [strokeSize] = useState(6);
  const [fingerDrawingEnabled, setFingerDrawingEnabled] = useState(false);
  const [penSeen, setPenSeen] = useState(false);
  const [strokeCount, setStrokeCount] = useState(0);
  const [themeName, setThemeName] = useState<keyof typeof THEMES>('neutral');
  const [exportedPng, setExportedPng] = useState<string | null>(null);
  const [importText, setImportText] = useState('');
  const [armSetting, setArmSetting] = useState<'auto' | 'rngh' | 'glfbr'>('auto');
  const [einkMode, setEinkMode] = useState<'auto' | 'on' | 'off'>('auto');
  const [disabled, setDisabled] = useState(false);

  const theme = THEMES[themeName];

  const onStrokeCommit = useCallback(
    (stroke: InkStroke) => {
      const page = pageData === null ? { strokes: [stroke] } : { strokes: [...pageData.strokes, stroke] };
      setPageData(page);
    },
    [pageData, setPageData],
  );

  // Whole-stroke eraser wiring: resolve the nearest stroke from the page
  // point (shared core hit test) and remove it; a miss is a no-op.
  const onDeleteStrokeAt = useCallback(
    (pageX: number, pageY: number) => {
      const nearest = findStrokeIdAtPoint(pageX, pageY, pageData?.strokes ?? []);
      if (nearest === null || pageData === null) return;
      setPageData({ strokes: pageData.strokes.filter((stroke) => stroke.id !== nearest) });
    },
    [pageData, setPageData],
  );

  const exportPng = useCallback(async () => {
    try {
      const page = await renderInkPageToPng(pageData?.strokes ?? []);
      setExportedPng(page.base64);
    } catch (error) {
      if (error instanceof InkRenderError) {
        // Typed degradation: the demo shows the reason instead of crashing.
        Alert.alert('Render skipped', `InkRenderError: ${error.reason}`);
      } else {
        Alert.alert('Render failed', String(error));
      }
    }
  }, [pageData]);

  const importPage = useCallback(() => {
    try {
      setPageData(decodeInkPage(importText));
      setImportText('');
    } catch (error) {
      if (error instanceof InkPageValidationError) {
        Alert.alert('Import rejected', `reason: ${error.reason}${error.detail ? ` (${error.detail})` : ''}`);
      } else {
        Alert.alert('Import failed', String(error));
      }
    }
  }, [importText, setPageData]);

  const armReadout = useMemo(() => {
    const apiLevel = Platform.OS === 'android' ? String(Platform.Version) : 'n/a';
    const effectiveArm = Platform.OS === 'android' && Number(Platform.Version) >= 29 && armSetting !== 'rngh'
      ? 'glfbr (wet-ink)'
      : 'rngh (gesture-handler + svg)';
    return `${Platform.OS} API ${apiLevel} | captureArm=${armSetting} -> ${effectiveArm} | einkMode=${einkMode}`;
  }, [armSetting, einkMode]);

  return (
    <GestureHandlerRootView style={styles.root}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>inkbridge example</Text>
        <Text style={styles.readout}>{armReadout}</Text>
        {loaded ? null : <ActivityIndicator style={styles.loader} />}

        <View style={styles.row}>
          {TONE_SWATCHES.map((swatch) => (
            <Pressable
              key={swatch}
              onPress={() => setColor(swatch)}
              style={[styles.swatch, { backgroundColor: swatch }, color === swatch && styles.swatchActive]}
              accessibilityLabel={`ink tone ${swatch}`}
            />
          ))}
          {(['pen', 'eraser', 'areaEraser'] as const).map((t) => (
            <Pressable key={t} onPress={() => setTool(t)} style={[styles.button, tool === t && styles.buttonActive]}>
              <Text style={styles.buttonText}>{t}</Text>
            </Pressable>
          ))}
        </View>

        <View style={styles.row}>
          <Pressable
            onPress={() => setStrokeCountByUndo(setPageData, pageData)}
            disabled={strokeCount === 0}
            style={[styles.button, strokeCount === 0 && styles.buttonDisabled]}
          >
            <Text style={styles.buttonText}>undo</Text>
          </Pressable>
          <Pressable
            onPress={() => setPageData(null)}
            disabled={strokeCount === 0}
            style={[styles.button, strokeCount === 0 && styles.buttonDisabled]}
          >
            <Text style={styles.buttonText}>clear</Text>
          </Pressable>
          <Pressable onPress={() => setDisabled((d) => !d)} style={[styles.button, disabled && styles.buttonActive]}>
            <Text style={styles.buttonText}>{disabled ? 'disabled' : 'enabled'}</Text>
          </Pressable>
          {penSeen && (
            <Pressable onPress={() => setFingerDrawingEnabled((f) => !f)} style={[styles.button, fingerDrawingEnabled && styles.buttonActive]}>
              <Text style={styles.buttonText}>finger {fingerDrawingEnabled ? 'on' : 'off'}</Text>
            </Pressable>
          )}
        </View>

        <View style={styles.row}>
          {(Object.keys(THEMES) as Array<keyof typeof THEMES>).map((name) => (
            <Pressable key={name} onPress={() => setThemeName(name)} style={[styles.button, themeName === name && styles.buttonActive]}>
              <Text style={styles.buttonText}>{name}</Text>
            </Pressable>
          ))}
          <Pressable onPress={exportPng} style={styles.button}>
            <Text style={styles.buttonText}>export PNG</Text>
          </Pressable>
        </View>

        <Text style={styles.readout}>strokes: {strokeCount} | arm testID suffixes: -glfbr / -rngh</Text>

        <View style={styles.canvasBox}>
          <InkCanvas
            pageData={pageData}
            onStrokeCommit={onStrokeCommit}
            onDeleteStrokeAt={onDeleteStrokeAt}
            tool={tool}
            color={color}
            strokeSize={strokeSize}
            disabled={disabled}
            fingerDrawingEnabled={fingerDrawingEnabled}
            onPenSeen={() => setPenSeen(true)}
            onStrokeCountChange={setStrokeCount}
            captureArm={armSetting}
            einkMode={einkMode}
            theme={theme}
            accessibilityLabel="Example ink capture canvas"
            testID="example-ink-canvas"
          />
        </View>

        <View style={styles.replayRow}>
          <View style={styles.replayBox}>
            <Text style={styles.sectionTitle}>InkView replay</Text>
            <InkView pageData={pageData} theme={theme} accessibilityLabel="Replay of stored strokes" testID="example-ink-view" />
          </View>
          <View style={styles.replayBox}>
            <Text style={styles.sectionTitle}>PNG export</Text>
            {exportedPng !== null ? (
              <Image source={{ uri: `data:image/png;base64,${exportedPng}` }} style={styles.exportImage} />
            ) : (
              <Text style={styles.readout}>press "export PNG"</Text>
            )}
          </View>
        </View>

        <View style={styles.row}>
          {(['auto', 'rngh', 'glfbr'] as const).map((arm) => (
            <Pressable key={arm} onPress={() => setArmSetting(arm)} style={[styles.button, armSetting === arm && styles.buttonActive]}>
              <Text style={styles.buttonText}>arm {arm}</Text>
            </Pressable>
          ))}
          {(['auto', 'on', 'off'] as const).map((mode) => (
            <Pressable key={mode} onPress={() => setEinkMode(mode)} style={[styles.button, einkMode === mode && styles.buttonActive]}>
              <Text style={styles.buttonText}>eink {mode}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.sectionTitle}>codec round-trip import (paste an encoded page)</Text>
        <TextInput
          value={importText}
          onChangeText={setImportText}
          placeholder='{"strokes": [...]}'
          style={styles.input}
          autoCapitalize="none"
          multiline
        />
        <Pressable onPress={importPage} style={styles.button}>
          <Text style={styles.buttonText}>import page</Text>
        </Pressable>
        <Pressable
          onPress={() => setImportText(pageData === null ? '' : encodeInkPage(pageData))}
          style={styles.button}
        >
          <Text style={styles.buttonText}>show encoded page</Text>
        </Pressable>

        {/* Vision PNG render host: mounted once; renderInkPageToPng uses it. */}
        <InkVisionCaptureHost theme={theme} />
      </ScrollView>
    </GestureHandlerRootView>
  );
}

function setStrokeCountByUndo(
  setPageData: (page: InkPageData | null) => void,
  pageData: InkPageData | null,
): void {
  if (pageData === null || pageData.strokes.length === 0) return;
  setPageData({ strokes: pageData.strokes.slice(0, -1) });
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: 16, gap: 8, backgroundColor: '#F3F4F6' },
  title: { fontSize: 20, fontWeight: '700' },
  sectionTitle: { fontSize: 14, fontWeight: '600', marginTop: 8 },
  readout: { fontSize: 11, color: '#374151' },
  loader: { marginVertical: 8 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  swatch: { width: 32, height: 32, borderRadius: 16, borderWidth: 2, borderColor: 'transparent' },
  swatchActive: { borderColor: '#111827' },
  button: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#E5E7EB',
  },
  buttonActive: { backgroundColor: '#111827' },
  buttonDisabled: { opacity: 0.4 },
  buttonText: { color: '#111827', fontSize: 12 },
  canvasBox: { height: 420, marginTop: 8 },
  replayRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  replayBox: { flex: 1, gap: 4 },
  exportImage: { width: '100%', aspectRatio: 1240 / 1754, resizeMode: 'contain' },
  input: {
    borderWidth: 1,
    borderColor: '#9CA3AF',
    borderRadius: 8,
    padding: 8,
    minHeight: 48,
    fontSize: 11,
  },
});
