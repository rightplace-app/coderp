//! The isolated-realm file branch of the TypeScript (`../src/methods/folder-files.ts`):
//! `ctx.sdk.resourceFiles.open({ profileId })` and its operations. The
//! absolute `path` / `basePath` of the method contract are only mapped to
//! root-relative paths; the grant Core holds for the Resource is the authority.

use crate::{to_js_string, truthy};
use rp_applet_guest::{Ctx, MethodError};
use serde_json::{json, Map, Value};

type R = Result<Value, MethodError>;

pub struct Folder<'a> {
    ctx: &'a Ctx,
    handle: Map<String, Value>,
    /// Prefix of the path errors (`local_folder`, `code`).
    prefix: &'static str,
}

/// `open(ctx)`: the file handle of the signed profile.
pub fn open<'a>(ctx: &'a Ctx, profile: &str, prefix: &'static str) -> Result<Folder<'a>, MethodError> {
    let opened = ctx.op("resourceFiles.open", json!({ "profileId": profile }))?;
    let mut handle = Map::new();
    handle.insert("profileId".into(), json!(profile));
    if let Some(grant) = opened.get("rootGrantId").filter(|g| truthy(g)) {
        handle.insert("rootGrantId".into(), grant.clone());
    }
    Ok(Folder { ctx, handle, prefix })
}

/// `String.prototype` / path components of an absolute path, `..` resolved.
fn components(path: &str) -> Option<Vec<String>> {
    let unified = path.replace('\\', "/");
    if !is_absolute(path) {
        return None;
    }
    let mut out: Vec<String> = Vec::new();
    for part in unified.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                out.pop();
            }
            other => out.push(other.to_owned()),
        }
    }
    Some(out)
}

fn is_absolute(path: &str) -> bool {
    let unified = path.replace('\\', "/");
    unified.starts_with('/') || unified.as_bytes().get(1) == Some(&b':')
}

/// `path.resolve(base)` as text: `/a/b` or `C:\a\b`.
fn render(base: &str, comps: &[String]) -> String {
    let unified = base.replace('\\', "/");
    if unified.starts_with('/') {
        format!("/{}", comps.join("/"))
    } else if comps.len() == 1 {
        format!("{}\\", comps[0])
    } else {
        comps.join("\\")
    }
}

impl Folder<'_> {
    /// `relativeTo(basePath, targetPath)`.
    pub fn relative_to(&self, base_path: &str, target_path: &str) -> Result<String, MethodError> {
        if !is_absolute(base_path) || !is_absolute(target_path) || base_path.contains('\0') || target_path.contains('\0') {
            return Err(MethodError::new(format!("{}_path_must_be_absolute", self.prefix)));
        }
        let (Some(base), Some(target)) = (components(base_path), components(target_path)) else {
            return Err(MethodError::new(format!("{}_path_must_be_absolute", self.prefix)));
        };
        let same = |a: &str, b: &str| if cfg!(windows) || a.contains(':') { a.eq_ignore_ascii_case(b) } else { a == b };
        if target.len() < base.len() || !base.iter().zip(&target).all(|(a, b)| same(a, b)) {
            return Err(MethodError::new(format!("{}_path_escapes_folder", self.prefix)));
        }
        Ok(target[base.len()..].join("/"))
    }

    fn call(&self, operation: &str, params: Value) -> R {
        let mut merged = self.handle.clone();
        if let Value::Object(fields) = params {
            merged.extend(fields);
        }
        Ok(self.ctx.op(&format!("resourceFiles.{operation}"), Value::Object(merged))?)
    }

    pub fn list(&self, dir: &str, options: Value) -> Result<Vec<Entry>, MethodError> {
        let raw = self.call("list", json!({ "path": dir, "options": options }))?;
        to_entries(&raw)
    }
    pub fn stat(&self, path: &str) -> R {
        self.call("stat", json!({ "path": path }))
    }
    pub fn read_text(&self, path: &str) -> R {
        self.call("readText", json!({ "path": path }))
    }
    pub fn read_binary_base64(&self, path: &str) -> R {
        self.call("readBinary", json!({ "path": path }))
    }
    pub fn write_text(&self, path: &str, content: &str, overwrite: bool) -> Result<(), MethodError> {
        self.call("writeText", json!({ "path": path, "content": content, "overwrite": overwrite }))?;
        Ok(())
    }
    pub fn write_binary(&self, path: &str, data: &[Value], overwrite: bool) -> Result<(), MethodError> {
        let bytes: Vec<u8> = data.iter().map(|n| to_uint8(n.as_f64().unwrap_or(0.0))).collect();
        self.call("writeBinary", json!({ "path": path, "dataBase64": base64(&bytes), "overwrite": overwrite }))?;
        Ok(())
    }
    pub fn mkdir(&self, path: &str) -> Result<(), MethodError> {
        self.call("mkdir", json!({ "path": path }))?;
        Ok(())
    }
    pub fn delete(&self, path: &str) -> Result<(), MethodError> {
        self.call("delete", json!({ "path": path, "options": { "directory": false } }))?;
        Ok(())
    }
    pub fn rename(&self, from: &str, to: &str) -> Result<(), MethodError> {
        self.call("rename", json!({ "path": from, "to": to }))?;
        Ok(())
    }
    pub fn copy_into(&self, sources: &[String], dest: &str) -> R {
        self.call("copyInto", json!({ "path": dest, "sources": sources }))
    }
    pub fn move_into(&self, sources: &[String], dest: &str) -> R {
        self.call("moveInto", json!({ "path": dest, "sources": sources }))
    }
    pub fn search(&self, dir: &str, query: &str, options: Value) -> R {
        self.call("search", json!({ "path": dir, "query": query, "options": options }))
    }

    /// `absolute(basePath, relative)` of each relative path a copy/move returned.
    pub fn absolute_list(&self, base_path: &str, created: &Value, variable: &str) -> R {
        let Some(items) = created.as_array() else {
            return Err(MethodError::new(format!("{variable}.map is not a function")));
        };
        Ok(Value::Array(items.iter().map(|rel| json!(absolute(base_path, &to_js_string(rel)))).collect()))
    }
}

/// `absolute(basePath, relative)`.
pub fn absolute(base_path: &str, relative: &str) -> String {
    let comps = components(base_path).unwrap_or_default();
    if relative.is_empty() {
        return render(base_path, &comps);
    }
    let mut joined = comps;
    joined.extend(relative.split('/').filter(|p| !p.is_empty() && *p != ".").map(str::to_owned));
    render(base_path, &joined)
}

/// A normalized `ResourceFileEntry` (`toEntries` of host-ctx.ts).
pub struct Entry {
    path: String,
    pub name: String,
    directory: bool,
    size: Option<Value>,
    modified_at: Option<Value>,
    pub ignored: bool,
    children: Option<Vec<Entry>>,
}

fn to_entries(raw: &Value) -> Result<Vec<Entry>, MethodError> {
    let Some(items) = raw.as_array() else {
        return Err(MethodError::new("raw.flatMap is not a function"));
    };
    let mut out = Vec::new();
    for entry in items {
        let directory = match entry.get("type").and_then(Value::as_str) {
            Some("file") => false,
            Some("folder") | Some("directory") => true,
            _ => continue,
        };
        let present = |key: &str| entry.get(key).filter(|v| !v.is_null()).cloned();
        out.push(Entry {
            path: entry.get("id").map(to_js_string).unwrap_or_default(),
            name: entry.get("name").map(to_js_string).unwrap_or_else(|| "undefined".into()),
            directory,
            size: present("size"),
            modified_at: present("modifiedAt"),
            ignored: entry.get("ignored").is_some_and(truthy),
            children: match entry.get("children").filter(|c| truthy(c)) {
                Some(children) => Some(to_entries(children)?),
                None => None,
            },
        });
    }
    Ok(out)
}

/// `toFsEntry`: the `cmd_fs_list_entries` shape with absolute ids.
pub fn to_fs_entry(base_path: &str, entry: &Entry) -> Value {
    let mut m = Map::new();
    m.insert("id".into(), json!(absolute(base_path, &entry.path)));
    m.insert("name".into(), json!(entry.name));
    m.insert("type".into(), json!(if entry.directory { "folder" } else { "file" }));
    if let Some(size) = &entry.size {
        m.insert("size".into(), size.clone());
    }
    if let Some(modified) = &entry.modified_at {
        m.insert("modifiedAt".into(), modified.clone());
    }
    if let Some(children) = &entry.children {
        m.insert("children".into(), Value::Array(children.iter().map(|c| to_fs_entry(base_path, c)).collect()));
    }
    Value::Object(m)
}

/// `Uint8Array.from([n])`: truncate, then modulo 256.
fn to_uint8(n: f64) -> u8 {
    if !n.is_finite() {
        return 0;
    }
    (n.trunc().rem_euclid(256.0)) as u8
}

fn base64(bytes: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::new();
    for chunk in bytes.chunks(3) {
        let n = (chunk[0] as u32) << 16 | (*chunk.get(1).unwrap_or(&0) as u32) << 8 | *chunk.get(2).unwrap_or(&0) as u32;
        out.push(T[(n >> 18) as usize & 63] as char);
        out.push(T[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if chunk.len() > 2 { T[n as usize & 63] as char } else { '=' });
    }
    out
}
