import { useState, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open as openFolderDialog } from "@tauri-apps/plugin-dialog";
import { Modal, Button, Label } from "@rightplace/ui";
import { FolderOpen, Loader2, Check } from "lucide-react";
import { NameEnvironmentRow, type Environment } from "@/components/resource/NameEnvironmentRow";

interface AddCodeFormProps {
  open: boolean;
  onClose: () => void;
  projectId: string;
  onCreated: (info?: { id: string; resourceType: string; name: string }) => void;
  embedded?: boolean;
}

export default function AddCodeForm({
  open,
  onClose,
  projectId,
  onCreated,
  embedded = false,
}: AddCodeFormProps) {
  const [name, setName] = useState("");
  const [folderPath, setFolderPath] = useState("");
  const [environment, setEnvironment] = useState<Environment>("none");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = useCallback(() => {
    setName("");
    setFolderPath("");
    setEnvironment("none");
    setError(null);
    setSubmitting(false);
  }, []);

  const handleClose = useCallback(() => {
    reset();
    onClose();
  }, [reset, onClose]);

  const handleBrowse = useCallback(async () => {
    const selected = await openFolderDialog({ directory: true, multiple: false });
    if (selected) {
      setFolderPath(selected);
      setError(null);
      if (!name) {
        const parts = selected.replace(/[/\\]+$/, "").split(/[/\\]/);
        setName(parts[parts.length - 1] || "");
      }
    }
  }, [name]);

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!folderPath) { setError("Please select a folder"); return; }
    if (!trimmedName) { setError("Name is required"); return; }

    setSubmitting(true);
    setError(null);
    try {
      const resource = await invoke<{ id: string }>("cmd_create_resource", {
        params: {
          projectId,
          name: trimmedName,
          resourceType: "code_editor",
          provider: "local",
          environment,
          status: "active",
          configJson: JSON.stringify({ rootPath: folderPath }),
          origin: "core/add_code_editor",
        },
      });
      reset();
      onCreated({ id: resource.id, resourceType: "code_editor", name: trimmedName });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }, [name, folderPath, environment, projectId, reset, onCreated]);

  if (!open) return null;

  const formContent = (
    <form onSubmit={handleSubmit} className={embedded ? "comp-add-code-form flex flex-1 flex-col" : "comp-add-code-form flex h-[400px] flex-col"}>
      <div className="flex-1 overflow-y-auto px-5 py-5 space-y-4">
        {/* Folder Path */}
        <div className="space-y-1.5">
          <Label>Project Folder</Label>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" onClick={handleBrowse} className="shrink-0">
              <FolderOpen size={14} />
              Choose Folder
            </Button>
            {folderPath && (
              <span className="comp-add-code-form__folder-path truncate opacity-70">{folderPath}</span>
            )}
          </div>
        </div>

        {/* Name + Environment */}
        <NameEnvironmentRow
          name={name}
          onNameChange={setName}
          environment={environment}
          onEnvironmentChange={setEnvironment}
          namePlaceholder="e.g. My Project"
        />

        {/* Error */}
        {error && (
          <p className="comp-add-code-form__error rounded-md bg-destructive/10 px-3 py-2 text-destructive">
            {error}
          </p>
        )}
      </div>

      {/* Footer */}
      <div className="flex gap-2 px-5 py-4">
        <Button
          type="button"
          variant="outline"
          size="lg"
          onClick={handleClose}
          disabled={submitting}
          className="flex-1"
        >
          Cancel
        </Button>
        <Button
          type="submit"
          size="lg"
          disabled={submitting || !folderPath}
          className="flex-1"
        >
          {submitting ? (
            <Loader2 size={14} className="animate-spin" />
          ) : (
            <Check size={14} />
          )}
          {submitting ? "Creating..." : "Add Code Editor"}
        </Button>
      </div>
    </form>
  );

  if (embedded) return formContent;

  return (
    <Modal open={open} onClose={handleClose}>
      <Modal.Header>Add Code Editor</Modal.Header>
      <Modal.Body>{formContent}</Modal.Body>
    </Modal>
  );
}
