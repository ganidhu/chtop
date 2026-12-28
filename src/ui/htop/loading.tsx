// The first sample takes a moment; the wordmark rides a dot matrix while it lands.
import { Box } from "@zenbu-labs/pixel";
import type { Color } from "@zenbu-labs/pixel";
import { useEffect, useState } from "react";
import type { Rgb } from "../../core/types";
import { FAINT, LEFT_RGB, MUTED, RIGHT_RGB, SOFT, T, rgba } from "../app";
import type { Metrics } from "./meters";

const FRAME_MS = 55;

const GLYPHS: Record<string, readonly string[]> = {
  g: ["01110", "10001", "10000", "10111", "10001", "10001", "01110"],
  t: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  o: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  p: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
};

const WORD = "gtop";
const ROWS = 7;

function matrixRows(): string[] {
  return Array.from({ length: ROWS }, (_, row) =>
    [...WORD].map((letter) => GLYPHS[letter][row]).join("0"),
  );
}

const MATRIX = matrixRows();
const COLS = MATRIX[0].length;

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

function twinkle(x: number, row: number, time: number): number {
  return 0.5 + 0.5 * Math.sin(x * 0.62 - time * 4.4 + row * 0.55);
}

export function LoadingScreen({ m, width, height }: { m: Metrics; width: number; height: number }) {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setFrame((n) => (n + 1) % 100000), FRAME_MS);
    return () => clearInterval(timer);
  }, []);
  const time = (frame * FRAME_MS) / 1000;

  const dot = Math.max(2, Math.round(m.fs * 0.44));
  const gap = Math.max(1, Math.round(m.fs * 0.18));
  const step = dot + gap;
  const gridWidth = COLS * step - gap;
  const runnerCount = Math.max(8, Math.min(34, Math.floor((Math.min(width, 72) - 4) / 2)));
  // A bright scan sweeps the wordmark, the unlit cells keep a faint pulse.
  const sweep = ((time * 14) % (COLS + 12)) - 6;

  if (gridWidth > width * m.cw - 2 * m.cw) {
    // Very narrow terminal: skip the matrix, keep the wordmark and the motion.
    return (
      <Box style={{ width: "100%", flexGrow: 1, flexBasis: 0, flexShrink: 1, flexDirection: "column", alignItems: "center", justifyContent: "center", gap: m.rh }}>
        <Box style={{ gap: m.cw * 2 }}>
          <T fs={m.fs * 2} bold color={rgba(LEFT_RGB, 1)}>gtop</T>
          <T fs={m.fs} color={SOFT}>{".".repeat(1 + (frame % 3))}</T>
        </Box>
        <T fs={m.fs} color={MUTED}>Ganidhu's htop · graphical top</T>
        <T fs={m.fs} color={FAINT}>reading processes</T>
      </Box>
    );
  }

  const rows = MATRIX.slice(0, Math.min(ROWS, Math.max(3, Math.floor((height - 8) / (m.rh * 0.82)))));
  const runnerLit = (i: number) => {
    const head = (time * 11) % runnerCount;
    const behind = (head - i + runnerCount) % runnerCount;
    return behind < 6 ? 1 - behind / 6 : 0;
  };

  return (
    <Box style={{ width: "100%", flexGrow: 1, flexBasis: 0, flexShrink: 1, flexDirection: "column", alignItems: "center", justifyContent: "center", gap: m.fs * 1.4 }}>
      <Box style={{ flexDirection: "column", gap }}>
        {rows.map((row, r) => (
          <Box key={r} style={{ gap }}>
            {Array.from({ length: COLS }, (_, c) => {
              const on = row[c] === "1";
              const x = c + 0.5;
              const glow = Math.exp(-((x - sweep) * (x - sweep)) / 7);
              const breathe = 0.16 + 0.14 * twinkle(x, r, time);
              const intensity = clamp01(breathe + glow * 0.95);
              const tint = mix(LEFT_RGB, RIGHT_RGB, COLS > 1 ? c / (COLS - 1) : 0);
              const color: Color = !on
                ? rgba(mix(LEFT_RGB, RIGHT_RGB, 0.5), 0.06 + glow * 0.1)
                : glow > 0.78
                  ? rgba([255, 255, 255], 1)
                  : rgba(mix(tint, [255, 255, 255], intensity * 0.3), 0.28 + intensity * 0.72);
              return <Box key={c} style={{ width: dot, height: dot, cornerRadius: dot / 2, background: color }} />;
            })}
          </Box>
        ))}
      </Box>
      <Box style={{ gap }}>
        {Array.from({ length: runnerCount }, (_, i) => {
          const lit = runnerLit(i);
          const tint = mix(LEFT_RGB, RIGHT_RGB, runnerCount > 1 ? i / (runnerCount - 1) : 0);
          const color: Color = lit > 0 ? rgba(tint, 0.25 + lit * 0.75) : rgba(tint, 0.1);
          return <Box key={i} style={{ width: dot, height: dot, cornerRadius: dot / 2, background: color }} />;
        })}
      </Box>
      <T fs={m.fs} color={MUTED}>Ganidhu's htop · graphical top</T>
      <Box style={{ gap: m.cw * 2, alignItems: "center" }}>
        <T fs={m.fs} color={SOFT}>reading processes</T>
        <T fs={m.fs} color={MUTED}>{".".repeat(1 + (frame % 3))}</T>
        <T fs={m.fs} color={FAINT}>{" ".repeat(3 - (frame % 3))}</T>
      </Box>
    </Box>
  );
}
