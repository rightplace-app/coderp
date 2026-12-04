import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ConfirmProvider, ToastProvider } from "@rightplace/ui";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import CodePage from "./pages/CodePage";
import EditorPreferences from "./pages/EditorPreferences";
import CodeSettingsPage from "./pages/CodeSettingsPage";
import { setViewStateBackend } from "@rightplace/applet-host-compat/compat/useViewState";
import { TabParamsProvider } from "@rightplace/applet-host-compat/compat/useTabParams";
import { AppletCtxProvider } from "@rightplace/applet-host-compat/compat/appletCtx";

const APPLET_ID = "@rightplace/code";

export interface MountReturn {
  unmount: () => void;
}

interface MountCtxLike extends AppletCtx {
  tabPath?: string;
}

interface ViewStateApi {
  get?(key: string): Promise<unknown>;
  set?(key: string, value: unknown): Promise<void>;
}

export function mount(container: HTMLElement, ctx: MountCtxLike): MountReturn {
  const onUnhandled = (e: PromiseRejectionEvent) => {
    const r = e.reason;
    if (r instanceof Error) {
      console.error(`[${APPLET_ID}] unhandled rejection:`, r.message, r.stack);
    } else {
      console.error(`[${APPLET_ID}] unhandled rejection (non-Error):`, r);
    }
  };
  window.addEventListener("unhandledrejection", onUnhandled);

  const vs = (ctx.sdk as unknown as { viewState?: ViewStateApi } | undefined)?.viewState;
  const disposeViewState =
    vs && typeof vs.get === "function" && typeof vs.set === "function"
      ? setViewStateBackend({
          get: (key) => vs.get!(key),
          set: (key, value) => vs.set!(key, value),
        })
      : () => {};

  const tabParams: Record<string, string> = {};
  if (ctx.resourceId) tabParams.resourceId = ctx.resourceId;

  const isSettings = ctx.tabPath === "settings";

  const root: Root = createRoot(container);
  root.render(
    createElement(
      ConfirmProvider,
      null,
      createElement(
        ToastProvider,
        null,
        createElement(
          AppletCtxProvider,
          { value: ctx },
          createElement(
            TabParamsProvider,
            { value: tabParams },
            ctx.tabPath === "/settings/code-editor"
              ? createElement(EditorPreferences, { ctx })
              : isSettings
                ? createElement(CodeSettingsPage, { ctx })
                : createElement(CodePage),
          ),
        ),
      ),
    ),
  );

  return {
    unmount: () => {
      window.removeEventListener("unhandledrejection", onUnhandled);
      disposeViewState();
      root.unmount();
    },
  };
}
