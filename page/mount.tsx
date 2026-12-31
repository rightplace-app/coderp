import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ConfirmProvider, ToastProvider } from "@rightplace/ui";
import { appletOpenedAs, type AppletCtx } from "@rightplace/applet-sdk/v2";
import CodePage from "./pages/CodePage";
import EditorPreferences from "./pages/EditorPreferences";
import CodeSettingsPage from "./pages/CodeSettingsPage";
import CodeFileTool from "./tool/CodeFileTool";
import WidgetPanel from "./components/WidgetPanel";
import { setCodeCtx } from "./host.js";
import { setFrameCtx } from "./host-stubs/frame-ctx.js";
import { setViewStateBackend } from "./compat/useViewState.js";
import { TabParamsProvider } from "./compat/useTabParams.js";
import { AppletCtxProvider } from "./compat/appletCtx.js";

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
  setCodeCtx(ctx);
  setFrameCtx(ctx);
  const onUnhandled = (e: PromiseRejectionEvent) => {
    const r = e.reason;
    // Closing or reloading a file ends work the editor still had running, reported as a rejection named
    // "Canceled". It is no error, and the page must not count as failing for it.
    if (r?.name === "Canceled" || r?.message === "Canceled") {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (r instanceof Error) {
      console.error(`[${APPLET_ID}] unhandled rejection:`, r.message, r.stack);
    } else {
      console.error(`[${APPLET_ID}] unhandled rejection (non-Error):`, r);
    }
  };
  window.addEventListener("unhandledrejection", onUnhandled, true);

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
  const asTool = (ctx.openedAs ?? appletOpenedAs(ctx.resourceId)) === "tool";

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
            ctx.tabPath === "panel/code-widget"
              ? createElement(WidgetPanel)
              : ctx.tabPath === "/settings/code-editor"
              ? createElement(EditorPreferences, { ctx })
              : isSettings
                ? createElement(CodeSettingsPage, { ctx })
                : asTool
                  ? createElement(CodeFileTool, { ctx })
                  : createElement(CodePage),
          ),
        ),
      ),
    ),
  );

  return {
    unmount: () => {
      window.removeEventListener("unhandledrejection", onUnhandled, true);
      disposeViewState();
      root.unmount();
    },
  };
}
