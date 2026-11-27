//! `@rightplace/code` methods in Rust (profile `portable-wasm-v1`).
//!
//! A port of the Node sidecar methods in `../src/methods/`. Every Tauri
//! command the sidecar reached with `ctx.invoke(cmd, args)` goes through the
//! `core.invoke` command bridge (desktop-design.md section 23.1) with the same
//! args object; the commands are declared in `applet.json`
//! `portable.commands`.
//!
//! The 13 file methods in `nativeCapabilities.isolatedMethods` branch on the
//! realm Core computes with the Node rule (`ctx.realm()`), as `file-ops.ts`
//! branched on `isolatedFolder(ctx)`: isolated (a granted
//! `native:capabilities`) uses `ctx.sdk.resourceFiles` on the `code-root`
//! profile (`files.rs`, Core refuses `core.invoke` there); shared calls the
//! same `cmd_fs_*` / `cmd_git_ignored_paths` command with the same args
//! through `core.invoke`.
//! `getResourceContext`, `collectTsProject` and `loadPackageTypes` ran on the
//! shared sidecar and keep their `cmd_*` / `resource.get` calls through
//! `core.invoke`.
//! The nine `frontend` methods of `applet.json` have no backend body.
//!
//! The Zod params schemas of the TypeScript dropped unknown keys before the
//! body ran, so the args here contain only the keys the schema declares.

mod files;
mod js;

use js::{to_js_string, truthy};
use rp_applet_guest::{Ctx, MethodError, Realm};
use serde_json::{json, Map, Value};

const APPLET_ID: &str = "@rightplace/code";

rp_applet_guest::methods! {
    health => health,
    getResourceContext => get_resource_context,
    listEntries => list_entries,
    readText => read_text,
    stat => stat,
    gitIgnoredPaths => git_ignored_paths,
    searchContent => search_content,
    writeText => write_text,
    writeBinary => write_binary,
    createFile => create_file,
    createFolder => create_folder,
    rename => rename,
    copyFiles => copy_files,
    moveFiles => move_files,
    remove => remove,
    collectTsProject => collect_ts_project,
    loadPackageTypes => load_package_types,
}

type R = Result<Value, MethodError>;

/// The JSON kind a Zod schema field accepted.
#[derive(Clone, Copy)]
enum Kind {
    Str,
    Num,
    Bool,
    Object,
    StrArray,
    NumArray,
}

impl Kind {
    fn accepts(self, v: &Value) -> bool {
        match self {
            Kind::Str => v.is_string(),
            Kind::Num => v.is_number(),
            Kind::Bool => v.is_boolean(),
            Kind::Object => v.is_object(),
            Kind::StrArray => v.as_array().is_some_and(|a| a.iter().all(Value::is_string)),
            Kind::NumArray => v.as_array().is_some_and(|a| a.iter().all(Value::is_number)),
        }
    }
}

/// Copy the declared keys; a missing or mistyped required key (or a mistyped
/// optional key) is the params validation failure the Zod schema raised
/// (`Validation failed for params`).
fn pick(params: &Value, required: &[(&str, Kind)], optional: &[(&str, Kind)]) -> Result<Map<String, Value>, MethodError> {
    let object = params.as_object();
    let mut out = Map::new();
    for (key, kind) in required {
        match object.and_then(|o| o.get(*key)) {
            Some(v) if kind.accepts(v) => {
                out.insert((*key).to_owned(), v.clone());
            }
            Some(_) => return Err(MethodError::invalid("Validation failed for params")),
            None => return Err(MethodError::invalid("Validation failed for params")),
        }
    }
    for (key, kind) in optional {
        match object.and_then(|o| o.get(*key)) {
            Some(v) if kind.accepts(v) => {
                out.insert((*key).to_owned(), v.clone());
            }
            Some(_) => return Err(MethodError::invalid("Validation failed for params")),
            None => {}
        }
    }
    Ok(out)
}

/// `ctx.invoke(cmd, args)` of the Node sidecar.
fn invoke(ctx: &Ctx, cmd: &str, args: Value) -> R {
    Ok(ctx.op("core.invoke", json!({ "cmd": cmd, "args": args }))?)
}

/// `isolatedFolder(ctx) == null` of `file-ops.ts`: the shared sidecar.
fn shared(ctx: &Ctx) -> bool {
    ctx.realm() == Realm::Shared
}

fn health(ctx: &Ctx, _: Value) -> R {
    let applet = if ctx.applet_id.is_empty() { APPLET_ID.to_owned() } else { ctx.applet_id.clone() };
    Ok(json!({ "ok": true, "appletId": applet, "pid": 0, "nodeVersion": "unknown", "serverTs": rp_applet_guest::now_ms() as i64 }))
}

const PATH_BASE: &[(&str, Kind)] = &[("path", Kind::Str), ("basePath", Kind::Str)];
const PROFILE: &str = "code-root";
const PREFIX: &str = "code";

/// The two strings of a `{ path, basePath }` params object.
fn path_base(args: &Map<String, Value>) -> (String, String) {
    let text = |key: &str| args[key].as_str().unwrap_or_default().to_owned();
    (text("path"), text("basePath"))
}

fn list_entries(ctx: &Ctx, params: Value) -> R {
    let args = pick(&params, PATH_BASE, &[("depth", Kind::Num), ("foldersOnly", Kind::Bool)])?;
    if shared(ctx) {
        return invoke(ctx, "cmd_fs_list_entries", Value::Object(args));
    }
    let (path, base) = path_base(&args);
    let folder = files::open(ctx, PROFILE, PREFIX)?;
    let mut options = Map::new();
    for key in ["depth", "foldersOnly"] {
        if let Some(v) = args.get(key) {
            options.insert(key.into(), v.clone());
        }
    }
    let entries = folder.list(&folder.relative_to(&base, &path)?, Value::Object(options))?;
    Ok(Value::Array(entries.iter().map(|e| files::to_fs_entry(&base, e)).collect()))
}
fn read_text(ctx: &Ctx, params: Value) -> R {
    let args = pick(&params, PATH_BASE, &[])?;
    if shared(ctx) {
        return invoke(ctx, "cmd_fs_read_file", Value::Object(args));
    }
    let (path, base) = path_base(&args);
    let folder = files::open(ctx, PROFILE, PREFIX)?;
    Ok(json!({ "content": folder.read_text(&folder.relative_to(&base, &path)?)? }))
}
fn stat(ctx: &Ctx, params: Value) -> R {
    let args = pick(&params, PATH_BASE, &[])?;
    if shared(ctx) {
        return invoke(ctx, "cmd_fs_stat", Value::Object(args));
    }
    let (path, base) = path_base(&args);
    let folder = files::open(ctx, PROFILE, PREFIX)?;
    folder.stat(&folder.relative_to(&base, &path)?)
}
fn git_ignored_paths(ctx: &Ctx, params: Value) -> R {
    let args = pick(&params, PATH_BASE, &[])?;
    if shared(ctx) {
        return invoke(ctx, "cmd_git_ignored_paths", Value::Object(args));
    }
    let (path, base) = path_base(&args);
    let folder = files::open(ctx, PROFILE, PREFIX)?;
    let entries = folder.list(&folder.relative_to(&base, &path)?, json!({ "markIgnored": true }))?;
    Ok(Value::Array(entries.iter().filter(|e| e.ignored).map(|e| json!(e.name)).collect()))
}
fn search_content(ctx: &Ctx, params: Value) -> R {
    let args = pick(
        &params,
        &[("folderPath", Kind::Str), ("basePath", Kind::Str), ("query", Kind::Str)],
        &[("caseSensitive", Kind::Bool), ("wholeWord", Kind::Bool), ("extensions", Kind::StrArray), ("exclude", Kind::StrArray)],
    )?;
    if shared(ctx) {
        return invoke(ctx, "cmd_fs_search_content", Value::Object(args));
    }
    let text = |key: &str| args[key].as_str().unwrap_or_default().to_owned();
    let base = text("basePath");
    let folder = files::open(ctx, PROFILE, PREFIX)?;
    let mut options = Map::new();
    for key in ["caseSensitive", "wholeWord", "extensions", "exclude"] {
        if let Some(v) = args.get(key) {
            options.insert(key.into(), v.clone());
        }
    }
    let found = folder.search(&folder.relative_to(&base, &text("folderPath"))?, &text("query"), Value::Object(options))?;
    let Some(found_map) = found.as_object() else {
        return Err(MethodError::new("Cannot read properties of null (reading 'files')"));
    };
    // `{ ...found, files: (found.files ?? []).map(...) }`
    let rows: Vec<Value> = match found_map.get("files") {
        None | Some(Value::Null) => Vec::new(),
        Some(Value::Array(items)) => items.clone(),
        Some(_) => return Err(MethodError::new("(found.files ?? []).map is not a function")),
    };
    let mapped: Vec<Value> = rows
        .iter()
        .map(|file| {
            let mut file = file.as_object().cloned().unwrap_or_default();
            let rel = file.get("filePath").map(js::to_js_string).unwrap_or_else(|| "undefined".into());
            file.insert("filePath".into(), json!(files::absolute(&base, &rel)));
            Value::Object(file)
        })
        .collect();
    let mut out = found_map.clone();
    out.insert("files".into(), Value::Array(mapped));
    Ok(Value::Object(out))
}
fn write_text(ctx: &Ctx, params: Value) -> R {
    let args = pick(&params, &[("path", Kind::Str), ("basePath", Kind::Str), ("content", Kind::Str)], &[])?;
    if shared(ctx) {
        return invoke(ctx, "cmd_fs_write_file", Value::Object(args));
    }
    let (path, base) = path_base(&args);
    let folder = files::open(ctx, PROFILE, PREFIX)?;
    folder.write_text(&folder.relative_to(&base, &path)?, args["content"].as_str().unwrap_or_default(), true)?;
    Ok(Value::Null)
}
fn write_binary(ctx: &Ctx, params: Value) -> R {
    let args = pick(&params, &[("path", Kind::Str), ("basePath", Kind::Str), ("data", Kind::NumArray)], &[])?;
    if shared(ctx) {
        return invoke(ctx, "cmd_fs_write_binary", Value::Object(args));
    }
    let (path, base) = path_base(&args);
    let folder = files::open(ctx, PROFILE, PREFIX)?;
    let data = args["data"].as_array().cloned().unwrap_or_default();
    folder.write_binary(&folder.relative_to(&base, &path)?, &data, true)?;
    Ok(Value::Null)
}
fn create_file(ctx: &Ctx, params: Value) -> R {
    let args = pick(&params, PATH_BASE, &[])?;
    if shared(ctx) {
        return invoke(ctx, "cmd_fs_create_file", Value::Object(args));
    }
    let (path, base) = path_base(&args);
    let folder = files::open(ctx, PROFILE, PREFIX)?;
    folder.write_text(&folder.relative_to(&base, &path)?, "", false)?;
    Ok(Value::Null)
}
fn create_folder(ctx: &Ctx, params: Value) -> R {
    let args = pick(&params, PATH_BASE, &[])?;
    if shared(ctx) {
        return invoke(ctx, "cmd_fs_create_folder", Value::Object(args));
    }
    let (path, base) = path_base(&args);
    let folder = files::open(ctx, PROFILE, PREFIX)?;
    folder.mkdir(&folder.relative_to(&base, &path)?)?;
    Ok(Value::Null)
}
fn rename(ctx: &Ctx, params: Value) -> R {
    let args = pick(&params, &[("oldPath", Kind::Str), ("newPath", Kind::Str), ("basePath", Kind::Str)], &[])?;
    if shared(ctx) {
        return invoke(ctx, "cmd_fs_rename", Value::Object(args));
    }
    let text = |key: &str| args[key].as_str().unwrap_or_default().to_owned();
    let folder = files::open(ctx, PROFILE, PREFIX)?;
    let from = folder.relative_to(&text("basePath"), &text("oldPath"))?;
    let to = folder.relative_to(&text("basePath"), &text("newPath"))?;
    folder.rename(&from, &to)?;
    Ok(Value::Null)
}

/// `copyFiles` / `moveFiles`: the relative results come back as absolute paths.
fn into_dir(ctx: &Ctx, params: &Value, copy: bool) -> R {
    let args = pick(params, &[("sources", Kind::StrArray), ("destDir", Kind::Str), ("basePath", Kind::Str)], &[])?;
    if shared(ctx) {
        let cmd = if copy { "cmd_fs_copy_files" } else { "cmd_fs_move_files" };
        return invoke(
            ctx,
            cmd,
            json!({ "sourcePaths": args["sources"], "destDir": args["destDir"], "basePath": args["basePath"] }),
        );
    }
    let base = args["basePath"].as_str().unwrap_or_default().to_owned();
    let folder = files::open(ctx, PROFILE, PREFIX)?;
    let mut sources = Vec::new();
    for source in args["sources"].as_array().into_iter().flatten() {
        sources.push(folder.relative_to(&base, source.as_str().unwrap_or_default())?);
    }
    let dest = folder.relative_to(&base, args["destDir"].as_str().unwrap_or_default())?;
    let done = if copy { folder.copy_into(&sources, &dest)? } else { folder.move_into(&sources, &dest)? };
    folder.absolute_list(&base, &done, if copy { "created" } else { "moved" })
}
fn copy_files(ctx: &Ctx, params: Value) -> R {
    into_dir(ctx, &params, true)
}
fn move_files(ctx: &Ctx, params: Value) -> R {
    into_dir(ctx, &params, false)
}
fn remove(ctx: &Ctx, params: Value) -> R {
    let args = pick(&params, PATH_BASE, &[])?;
    if shared(ctx) {
        return invoke(ctx, "cmd_fs_delete", Value::Object(args));
    }
    let (path, base) = path_base(&args);
    let folder = files::open(ctx, PROFILE, PREFIX)?;
    folder.delete(&folder.relative_to(&base, &path)?)?;
    Ok(Value::Null)
}
fn collect_ts_project(ctx: &Ctx, params: Value) -> R {
    let args = pick(&params, &[("folderPath", Kind::Str)], &[("page", Kind::Object)])?;
    invoke(ctx, "cmd_fs_collect_ts_project", Value::Object(args))
}
fn load_package_types(ctx: &Ctx, params: Value) -> R {
    let args = pick(&params, &[("folderPath", Kind::Str), ("packageName", Kind::Str)], &[("page", Kind::Object)])?;
    invoke(ctx, "cmd_fs_load_package_types", Value::Object(args))
}

fn get_resource_context(ctx: &Ctx, params: Value) -> R {
    let args = pick(&params, &[("resourceId", Kind::Str)], &[("projectId", Kind::Str), ("folderPath", Kind::Str)])?;
    let resource_id = args["resourceId"].as_str().unwrap_or_default().to_owned();

    let mut resource: Value = Value::Null;
    let mut root_path: Value = Value::Null;
    // The TS called `ctx.invoke("resource.get", ...)`; a failure is swallowed.
    if let Ok(row) = invoke(ctx, "resource.get", json!({ "resourceId": resource_id })) {
        resource = row;
        if truthy(&resource["config_json"]) {
            // Parse and property read share one try block in the TS: a parse
            // failure or a `null` config leaves rootPath unset.
            if let Some(cfg) = resource["config_json"].as_str().and_then(|s| serde_json::from_str::<Value>(s).ok()) {
                if !cfg.is_null() && !cfg["rootPath"].is_null() {
                    root_path = cfg["rootPath"].clone();
                }
            }
        }
    }

    let mut lines: Vec<String> = vec!["# Code Editor".into(), String::new(), format!("- **Resource:** `{resource_id}`")];
    if truthy(&resource["name"]) {
        lines.push(format!("- **Name:** {}", to_js_string(&resource["name"])));
    }
    if truthy(&root_path) {
        lines.push(format!("- **Project Folder:** `{}`", to_js_string(&root_path)));
    } else {
        lines.push("- **Project Folder:** _(not configured)_".into());
    }
    lines.push(String::new());

    if truthy(&root_path) {
        let listed = invoke(
            ctx,
            "cmd_fs_list_entries",
            json!({ "path": root_path, "basePath": root_path, "depth": 1, "foldersOnly": false }),
        );
        match listed {
            Ok(entries) => {
                if list_top_level(&entries, &mut lines).is_err() {
                    lines.push("_(unable to list folder entries)_".into());
                }
            }
            Err(_) => lines.push("_(unable to list folder entries)_".into()),
        }
    }

    Ok(json!({ "markdown": format!("{}\n", lines.join("\n")) }))
}

/// The body of the TS `try` around the listing. `Err` is a thrown TypeError
/// (the comparator reading `name.localeCompare` of a non-string name); lines
/// pushed before it stay.
fn list_top_level(entries: &Value, lines: &mut Vec<String>) -> Result<(), ()> {
    let list: &[Value] = entries.as_array().map(Vec::as_slice).unwrap_or(&[]);
    if list.is_empty() {
        lines.push("_(folder empty)_".into());
        return Ok(());
    }
    lines.push("## Top-level entries".into());
    lines.push(String::new());
    // A comparator runs only with two or more entries.
    if list.len() >= 2 && list.iter().any(|e| !e["name"].is_string()) {
        return Err(());
    }
    let mut sorted: Vec<&Value> = list.iter().collect();
    sorted.sort_by(|a, b| locale_compare(a["name"].as_str().unwrap_or_default(), b["name"].as_str().unwrap_or_default()));
    for e in sorted.iter().take(50) {
        let marker = if e["type"] == "folder" { "/" } else { "" };
        lines.push(format!("- `{}{}`", js_name(e.get("name")), marker));
    }
    if sorted.len() > 50 {
        lines.push(format!("- _(+{} more)_", sorted.len() - 50));
    }
    Ok(())
}

/// `${e.name}` where a missing property is `undefined`.
fn js_name(v: Option<&Value>) -> String {
    match v {
        None => "undefined".to_owned(),
        Some(v) => to_js_string(v),
    }
}

/// An approximation of `String.prototype.localeCompare` under ICU's root
/// collation for the names a folder holds: punctuation sorts before digits,
/// digits before letters; letters compare case-insensitively first, then a
/// lowercase letter sorts before its uppercase form.
fn locale_compare(a: &str, b: &str) -> std::cmp::Ordering {
    const PUNCT: &str = "_-,;:!?.'\"()[]{}@*/\\&#%`^+<=>|~$";
    fn primary(c: char) -> u32 {
        if c.is_whitespace() {
            1
        } else if let Some(i) = PUNCT.find(c) {
            2 + i as u32
        } else if c.is_ascii_digit() {
            100 + (c as u32 - '0' as u32)
        } else {
            let lower = c.to_lowercase().next().unwrap_or(c);
            1000 + lower as u32
        }
    }
    let ka: Vec<u32> = a.chars().map(primary).collect();
    let kb: Vec<u32> = b.chars().map(primary).collect();
    ka.cmp(&kb).then_with(|| {
        let ta: Vec<bool> = a.chars().map(char::is_uppercase).collect();
        let tb: Vec<bool> = b.chars().map(char::is_uppercase).collect();
        ta.cmp(&tb)
    })
}

#[cfg(test)]
mod tests;
