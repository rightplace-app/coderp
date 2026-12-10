import { useState, useEffect, useCallback } from "react";
import { chooseRootFolder } from "../host.js";
import { Button, Label } from "@rightplace/ui";
import { FolderOpen } from "lucide-react";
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
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    if (!resourceId) return;
    (ctx.sdk.resources!.get(resourceId) as Promise<Resource>)
      .then((r) => {
        setResource(r);
        try {
          const config: CodeConfig = JSON.parse(r.configJson);
          setRootPath(config.rootPath ?? "");
        } catch { /* ignore */ }
      })
      .catch(() => setResource(null));
  }, [resourceId]);

  // Choosing a folder saves it at once, together with its folder grant.
  const handleBrowse = useCallback(async () => {
    setError(null);
    setSuccess(false);
    try {
      const chosen = await chooseRootFolder(resourceId);
      if (!chosen) return;
      setRootPath(chosen);
      setSuccess(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [resourceId]);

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

    </div>
  );
}
