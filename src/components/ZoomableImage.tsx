import React, { useEffect, useMemo, useState } from 'react';
import { Image, LayoutChangeEvent, StyleProp, View, ViewStyle } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withDecay, withTiming } from 'react-native-reanimated';

const MAX_SCALE = 6;
const DOUBLE_TAP_SCALE = 2.5;

type Size = { w: number; h: number };

/**
 * Keeps one axis of the photo covering the frame: centred when the photo is
 * smaller than the frame, otherwise no gap at either edge.
 * `center` is where the photo's centre sits in the frame before any move.
 */
function clampAxis(t: number, scale: number, baseLen: number, frameLen: number, center: number): number {
  'worklet';
  const len = baseLen * scale;
  if (len <= frameLen) return frameLen / 2 - center;
  const min = frameLen - len / 2 - center;
  const max = len / 2 - center;
  return Math.min(max, Math.max(min, t));
}

function axisRange(scale: number, baseLen: number, frameLen: number, center: number): [number, number] {
  'worklet';
  const len = baseLen * scale;
  if (len <= frameLen) {
    const fixed = frameLen / 2 - center;
    return [fixed, fixed];
  }
  return [frameLen - len / 2 - center, len / 2 - center];
}

/**
 * A photo you can pinch to zoom, drag, and double-tap.
 * fit "width": the photo fills the frame's width and starts at its top, so a
 * long receipt is read by dragging up and down. fit "contain": the whole photo shows.
 */
export function ZoomableImage(props: {
  uri: string;
  fit: 'width' | 'contain';
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  const [natural, setNatural] = useState<Size | null>(null);
  const [frame, setFrame] = useState<Size | null>(null);

  useEffect(() => {
    let alive = true;
    Image.getSize(
      props.uri,
      (w, h) => {
        if (alive) setNatural({ w, h });
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [props.uri]);

  // Size and centre of the photo before any zoom.
  const base = useMemo(() => {
    if (!natural || !frame || !natural.w || !natural.h) return null;
    const ratio =
      props.fit === 'width' ? frame.w / natural.w : Math.min(frame.w / natural.w, frame.h / natural.h);
    const w = natural.w * ratio;
    const h = natural.h * ratio;
    return { w, h, cx: frame.w / 2, cy: h > frame.h ? h / 2 : frame.h / 2 };
  }, [natural, frame, props.fit]);

  const scale = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const dims = useSharedValue({ bw: 0, bh: 0, fw: 0, fh: 0, cx: 0, cy: 0 });
  // Starting state of the gesture in progress.
  const start = useSharedValue({ scale: 1, tx: 0, ty: 0, fx: 0, fy: 0 });
  const panBase = useSharedValue({ x: 0, y: 0 });
  const pinching = useSharedValue(false);

  // When the frame changes size (keyboard, hide/show), keep the photo where it was, within bounds.
  useEffect(() => {
    if (!base || !frame) return;
    const d = { bw: base.w, bh: base.h, fw: frame.w, fh: frame.h, cx: base.cx, cy: base.cy };
    const firstLayout = dims.value.bw === 0;
    dims.value = d;
    if (firstLayout) {
      scale.value = 1;
      tx.value = 0;
      ty.value = 0;
    }
    tx.value = clampAxis(tx.value, scale.value, d.bw, d.fw, d.cx);
    ty.value = clampAxis(ty.value, scale.value, d.bh, d.fh, d.cy);
  }, [base, frame, dims, scale, tx, ty]);

  const gesture = useMemo(() => {
    const pinch = Gesture.Pinch()
      .onStart((e) => {
        pinching.value = true;
        start.value = { scale: scale.value, tx: tx.value, ty: ty.value, fx: e.focalX, fy: e.focalY };
      })
      .onUpdate((e) => {
        const d = dims.value;
        const st = start.value;
        const next = Math.min(MAX_SCALE, Math.max(1, st.scale * e.scale));
        // The point that was under the fingers when the pinch began stays under them.
        const px = (st.fx - d.cx - st.tx) / st.scale;
        const py = (st.fy - d.cy - st.ty) / st.scale;
        scale.value = next;
        tx.value = clampAxis(e.focalX - d.cx - next * px, next, d.bw, d.fw, d.cx);
        ty.value = clampAxis(e.focalY - d.cy - next * py, next, d.bh, d.fh, d.cy);
      })
      .onFinalize(() => {
        pinching.value = false;
      });

    const pan = Gesture.Pan()
      .averageTouches(true)
      .onStart(() => {
        panBase.value = { x: tx.value, y: ty.value };
      })
      .onUpdate((e) => {
        if (pinching.value) {
          // The pinch moves the photo; carry on smoothly from wherever it leaves it.
          panBase.value = { x: tx.value - e.translationX, y: ty.value - e.translationY };
          return;
        }
        const d = dims.value;
        tx.value = clampAxis(panBase.value.x + e.translationX, scale.value, d.bw, d.fw, d.cx);
        ty.value = clampAxis(panBase.value.y + e.translationY, scale.value, d.bh, d.fh, d.cy);
      })
      .onEnd((e) => {
        if (pinching.value) return;
        const d = dims.value;
        tx.value = withDecay({ velocity: e.velocityX, clamp: axisRange(scale.value, d.bw, d.fw, d.cx) });
        ty.value = withDecay({ velocity: e.velocityY, clamp: axisRange(scale.value, d.bh, d.fh, d.cy) });
      });

    const doubleTap = Gesture.Tap()
      .numberOfTaps(2)
      .onEnd((e) => {
        const d = dims.value;
        const from = scale.value;
        const to = from > 1.05 ? 1 : DOUBLE_TAP_SCALE;
        // Zoom in on the tapped point; zoom out around the middle of the frame.
        const ax = to > 1 ? e.x : d.fw / 2;
        const ay = to > 1 ? e.y : d.fh / 2;
        const px = (ax - d.cx - tx.value) / from;
        const py = (ay - d.cy - ty.value) / from;
        scale.value = withTiming(to, { duration: 220 });
        tx.value = withTiming(clampAxis(ax - d.cx - to * px, to, d.bw, d.fw, d.cx), { duration: 220 });
        ty.value = withTiming(clampAxis(ay - d.cy - to * py, to, d.bh, d.fh, d.cy), { duration: 220 });
      });

    return Gesture.Simultaneous(pinch, pan, doubleTap);
  }, [dims, panBase, pinching, scale, start, tx, ty]);

  const animated = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: scale.value }],
  }));

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setFrame((old) => (old && old.w === width && old.h === height ? old : { w: width, h: height }));
  };

  return (
    <GestureDetector gesture={gesture}>
      <View
        collapsable={false}
        accessibilityRole="image"
        accessibilityLabel={props.accessibilityLabel}
        onLayout={onLayout}
        style={[{ overflow: 'hidden' }, props.style]}
      >
        {base ? (
          <Animated.Image
            source={{ uri: props.uri }}
            style={[
              {
                position: 'absolute',
                left: base.cx - base.w / 2,
                top: base.cy - base.h / 2,
                width: base.w,
                height: base.h,
              },
              animated,
            ]}
          />
        ) : null}
      </View>
    </GestureDetector>
  );
}
