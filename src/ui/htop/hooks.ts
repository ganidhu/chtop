import type { EngineKeyEvent, Root } from "@zenbu-labs/pixel";
import type { ComponentType } from "react";
import type { HtopSnapshot } from "../../core/htop";
import type { ProcessRow } from "../../core/processes";
import type { HtopStore } from "./store";

/** Full-screen views that open over the process table. */
export type OverlayKind = "help" | "setup" | "inspect" | "signal" | "renice";

export type NoticeTone = "info" | "good" | "bad";

/** What every overlay component is given. */
export interface OverlayProps {
  /** Font size in pixels, the same value the main screen uses. */
  fs: number;
  onClose: () => void;
  root: Root;
  store: HtopStore;
  /** The latest sample. It keeps updating while the overlay is open. */
  snapshot: HtopSnapshot | null;
  /**
   * The process the overlay was opened for, fixed at that moment so a refresh
   * cannot swap it. Null when the table was empty.
   */
  target: ProcessRow | null;
  /** The same as a list, for actions that work on several processes. */
  targets: readonly ProcessRow[];
  /** Shows a short message in the footer, for example the outcome of a signal. */
  notify: (text: string, tone?: NoticeTone) => void;
}

/**
 * Overlays by kind. A missing one falls back to what the main screen can do
 * itself: a key list for help, an inline confirmation for signal, and a notice
 * for the rest.
 */
export type HtopSlots = Partial<Record<OverlayKind, ComponentType<OverlayProps>>>;

/** Everything the main screen can be extended with. */
export interface HtopHooks {
  slots?: HtopSlots;
  /** Sees every key before the main screen. Return true to consume it. */
  onKey?: (event: EngineKeyEvent) => boolean;
  /** Called with every sample, for example to record history. */
  onSample?: (snapshot: HtopSnapshot) => void;
}
