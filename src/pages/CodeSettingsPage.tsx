import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open as openFolderDialog } from "@tauri-apps/plugin-dialog";
import { Button, Label } from "@rightplace/ui";
import { FolderOpen, Loader2, Save } from "lucide-react";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";

interface Resource {
  id: string;
  projectId: string;
  configJson: string;
}

interface CodeConfig {
  rootPath?: string;
  [key: string]: unknown;
}

export default function CodeSettingsPage({ ctx }: { ctx: AppletCtx }) {
  const resourceId = ctx.resourceId ?? "";
  const [resource, setResource] = useState<Resource | null>(null);
  const [rootPath, setRootPath] = useState("");
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    if (!resourceId) return;
    invoke<Resource>("cmd_get_resource", { id: resourceId })
      .then((r) => {
        setResource(r);
        try {
          const config: CodeConfig = JSON.parse(r.configJson);
          setRootPath(config.rootPath ?? "");
        } catch { /* ignore */ }
      })
      .catch(() => setResource(null));
  }, [resourceId]);

  const handleBrowse = useCallback(async () => {
    const selected = await openFolderDialog({ directory: true, multiple: false });
    if (selected) {
      setRootPath(selected);
      setDirty(true);
      setSuccess(false);
      setError(null);
    }
  }, []);

  const handleSave = useCallback(async () => {
    if (!resource) return;
    setSaving(true);
    setError(null);
    setSuccess(false);
    try {
      let existing: CodeConfig = {};
      try { existing = JSON.parse(resource.configJson); } catch { /* ignore */ }
      const updated = { ...existing, rootPath };
      await invoke("cmd_update_resource", {
        id: resource.id,
        params: { configJson: JSON.stringify(updated) },
      });
      setResource({ ...resource, configJson: JSON.stringify(updated) });
      setDirty(false);
      setSuccess(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }, [resource, rootPath]);

  if (!resource) {
    return (
      <div className="page-code-settings flex h-full items-center justify-center bg-background opacity-70">
        Loading...
      </div>
    );
  }

  return (
    <div className="page-code-settings flex h-full flex-col bg-background">
      <div className="page-code-settings__body flex-1 overflow-y-auto px-6 py-5 space-y-5">
        <div className="space-y-1.5">
          <Label>Project Folder</Label>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" onClick={handleBrowse}>
              <FolderOpen size={14} />
              Choose Folder
            </Button>
            {rootPath && (
              <span className="page-code-settings__folder-path truncate opacity-70">{rootPath}</span>
            )}
            {!rootPath && (
              <span className="page-code-settings__folder-path--empty opacity-70">No folder selected</span>
            )}
          </div>
        </div>

        {error && (
          <p className="page-code-settings__error rounded-md bg-destructive/10 px-3 py-2 text-destructive">{error}</p>
        )}
        {success && (
          <p className="page-code-settings__success rounded-md bg-green-500/10 px-3 py-2 text-green-600">Saved</p>
        )}
      </div>

      <div className="page-code-settings__footer flex gap-2 px-6 py-4">
        <Button onClick={handleSave} disabled={saving || !dirty || !rootPath}>
          {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
          {saving ? "Saving..." : "Save"}
        </Button>
      </div>
    </div>
  );
}
