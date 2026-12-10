// Shows the editor's status in the host's global footer (the bar under the content area) instead of a
// footer of the Applet's own. The host call is `ctx.sdk.workspaces.setFooter` (own page only; the host
// draws and sanitizes it). A host without it is left alone, so the package can ship before that Core UI.

import { useEffect, useRef } from "react";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";

export interface GlobalFooterItem {
  text: string;
  title?: string;
  icon?: string;
  tone?: "default" | "muted" | "attention";
}

export interface GlobalFooter {
  label?: string;
  items?: GlobalFooterItem[];
}

type SetFooter = (footer: GlobalFooter | null) => unknown;
type CtxWithFooter = { sdk?: { workspaces?: { setFooter?: SetFooter } } };

/** Cursor moves arrive on every keystroke; the footer only needs a few updates a second. */
export const FOOTER_SEND_DELAY_MS = 100;

function send(ctx: CtxWithFooter | undefined, footer: GlobalFooter | null): void {
  const set = ctx?.sdk?.workspaces?.setFooter;
  if (typeof set !== "function") return;
  try {
    const result = set.call(ctx?.sdk?.workspaces, footer);
    if (result && typeof (result as Promise<unknown>).catch === "function") (result as Promise<unknown>).catch(() => {});
  } catch {
    // A footer that cannot be shown is not worth interrupting the editor.
  }
}

/**
 * Keeps this page's global footer equal to `footer` (`null` clears it). Sends only changes, at most once
 * per FOOTER_SEND_DELAY_MS, and clears the footer when the page unmounts.
 */
export function useGlobalFooter(ctx: Pick<AppletCtx, "sdk"> | undefined | null, footer: GlobalFooter | null): void {
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;
  const lastSent = useRef<string | null>(null);
  const key = footer ? JSON.stringify(footer) : "null";

  useEffect(() => {
    if (key === lastSent.current) return;
    const timer = window.setTimeout(() => {
      lastSent.current = key;
      send(ctxRef.current as CtxWithFooter, footer);
    }, FOOTER_SEND_DELAY_MS);
    return () => window.clearTimeout(timer);
    // `key` carries every change of `footer`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => () => {
    if (lastSent.current !== null && lastSent.current !== "null") send(ctxRef.current as CtxWithFooter, null);
  }, []);
}
