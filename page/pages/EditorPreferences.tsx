import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { CodeXml } from "lucide-react";
import {
  SettingsPanel, SettingsSection, SettingsRow, Input, Switch,
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
} from "@rightplace/ui";
import { useEditorPreferences, type EditorPreferences as Preferences } from "../state/editorPreferences";

export default function EditorPreferences({ ctx }: { ctx: AppletCtx }) {
  const { settings, save, writable, error } = useEditorPreferences(ctx);

  function update<K extends keyof Preferences>(key: K, value: Preferences[K]) {
    void save({ ...settings, [key]: value });
  }

  return (
    <SettingsPanel title="Editor" icon={<CodeXml size={18} />} className="page-code-editor-settings">
      {error && <p role="alert" className="page-code-editor-settings__error text-destructive">{error}</p>}
      <SettingsSection title="Typography" className="comp-local-editor-settings__typography">
        <SettingsRow
          label="Font size"
          className="comp-local-editor-settings__row-font-size"
          description="Editor font size in pixels"
        >
          <Input
            disabled={!writable}
            type="number"
            min={10}
            max={32}
            value={settings.fontSize}
            onChange={(e) => update("fontSize", Math.max(10, Math.min(32, Number(e.target.value) || 14)))}
            className="comp-local-editor-settings__number-input w-20"
          />
        </SettingsRow>
        <SettingsRow
          label="Tab size"
          className="comp-local-editor-settings__row-tab-size"
          description="Number of spaces per indentation level"
        >
          <Input
            disabled={!writable}
            type="number"
            min={1}
            max={8}
            value={settings.tabSize}
            onChange={(e) => update("tabSize", Math.max(1, Math.min(8, Number(e.target.value) || 2)))}
            className="comp-local-editor-settings__number-input w-20"
          />
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title="Display" className="comp-local-editor-settings__display">
        <SettingsRow
          label="Word wrap"
          className="comp-local-editor-settings__row-word-wrap"
          description="Wrap long lines instead of horizontal scrolling"
        >
          <Switch
            disabled={!writable}
            checked={settings.wordWrap === "on"}
            onCheckedChange={(checked) => update("wordWrap", checked ? "on" : "off")}
          />
        </SettingsRow>
        <SettingsRow
          label="Line numbers"
          className="comp-local-editor-settings__row-line-numbers"
          description="How line numbers are displayed"
        >
          <Select
            disabled={!writable}
            value={settings.lineNumbers}
            onValueChange={(v) => update("lineNumbers", v as Preferences["lineNumbers"])}
          >
            <SelectTrigger className="comp-local-editor-settings__line-numbers-select w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="on">On</SelectItem>
              <SelectItem value="off">Off</SelectItem>
              <SelectItem value="relative">Relative</SelectItem>
            </SelectContent>
          </Select>
        </SettingsRow>
        <SettingsRow
          label="Minimap"
          className="comp-local-editor-settings__row-minimap"
          description="Show a minimap overview of the file"
        >
          <Switch
            disabled={!writable}
            checked={settings.minimap}
            onCheckedChange={(checked) => update("minimap", checked)}
          />
        </SettingsRow>
      </SettingsSection>

    </SettingsPanel>
  );
}
