// Right-pane widget for the code applet. Mirrors the native
// EditorPanel/DatabasePanel pattern from
// apps/rightplace-core/src/components/widgets — header + slot for
// future contributions. Mounted inside the host React tree via
// applet.json::widgetPanels[] + cmd_list_registered_applets.

export default function WidgetPanel() {
  return (
    <div className="comp-code-widget h-full flex flex-col">
      <div className="comp-code-widget__header shrink-0 px-3 py-2 border-b border-border/30">
        <h4 className="font-medium tracking-tight">Editor</h4>
      </div>
    </div>
  );
}
