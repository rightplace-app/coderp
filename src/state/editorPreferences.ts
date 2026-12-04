import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";

export interface EditorPreferences {
  fontSize: number;
  tabSize: number;
  wordWrap: "on" | "off";
  lineNumbers: "on" | "off" | "relative";
  minimap: boolean;
}

const defaults: EditorPreferences = {
  fontSize: 14,
  tabSize: 2,
  wordWrap: "on",
  lineNumbers: "on",
  minimap: true,
};
const globalPreferences = { scopeKey: "editor-preferences", resourceId: "", projectId: "", tabId: "" };
const changeEvent = "rightplace:code-preferences-changed";

export function useEditorPreferences(ctx: AppletCtx) {
  const state = ctx.sdk.appletState;
  const [settings, setSettings] = useState(defaults);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const stored = await state?.get(globalPreferences);
        // Desktop Core stored this preference before the Applet owned it.
        const raw = stored ?? await invoke<string | null>("cmd_appcache_get", {
          namespace: "app_prefs", key: "rp:editor-settings",
        }).catch(() => null);
        if (active) {
          setSettings(raw ? { ...defaults, ...JSON.parse(raw) } : defaults);
          setReady(!!state);
          setError("");
        }
      } catch {
        if (active) setError("Could not load editor preferences.");
      }
    }
    void load();
    window.addEventListener(changeEvent, load);
    return () => {
      active = false;
      window.removeEventListener(changeEvent, load);
    };
  }, [state]);

  async function save(next: EditorPreferences) {
    if (!state || !ready || saving) return;
    setSaving(true);
    setError("");
    try {
      await state.set({ ...globalPreferences, valueJson: JSON.stringify(next) });
      setSettings(next);
      window.dispatchEvent(new Event(changeEvent));
    } catch {
      setError("Could not save editor preferences.");
    } finally {
      setSaving(false);
    }
  }

  return { settings, save, writable: ready && !saving, error };
}
