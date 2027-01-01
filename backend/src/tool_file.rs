//! One text file of a Local Folder, opened with Code as a tool ("Open with > Code"). The Local Folder
//! Applet reads and writes it: it holds the person's grant for that folder and refuses a path outside
//! it. The manifest asks the caller of these methods for the folder's permission (`local_folder:*`), so
//! Code's own permission opens nothing here, and they reach only the kinds of file the tool opens.

use rp_applet_guest::{Ctx, MethodError};
use serde_json::{json, Value};

type R = Result<Value, MethodError>;

const HOLDER: &str = "@rightplace/local-folder";
/// The same kinds as `TEXTS` in `page/tool/tool-file.ts`.
const TEXTS: &[&str] = &[
    "txt", "md", "markdown", "html", "htm", "ts", "tsx", "js", "jsx", "mjs", "cjs", "json", "css", "scss", "py", "rs", "go",
    "php", "rb", "java", "c", "cpp", "h", "hpp", "swift", "kt", "lua", "r", "sql", "sh", "bash", "yaml", "yml", "xml", "toml",
    "ini", "cfg", "conf", "csv", "tsv", "log", "env", "gitignore", "dockerignore", "makefile", "cmake", "gradle",
];

/// What follows the last dot of the name, or the whole name (`Makefile`).
fn kind(path: &str) -> String {
    let name = path.rsplit(['/', '\\']).next().unwrap_or_default();
    name.rsplit('.').next().unwrap_or_default().to_ascii_lowercase()
}

/// The page names the folder's Resource `hostUuid`: the `resourceId` of its call is the view it runs in.
fn call(ctx: &Ctx, params: &Value, method: &str, more: &[&str]) -> R {
    let text = |key: &str| params[key].as_str().filter(|v| !v.is_empty()).ok_or_else(|| MethodError::invalid(format!("{key} is required")));
    let (folder_id, folder, path) = (text("hostUuid")?, text("folder")?, text("path")?);
    if !TEXTS.contains(&kind(path).as_str()) {
        return Err(MethodError::invalid("Code does not open this kind of file"));
    }
    // A folder open in a Local Folder tool tab is no Resource: Core answers for it, and only while that tab has it.
    let in_tool_tab = folder_id.starts_with(&format!("tool:{HOLDER}:"));
    let rows = if in_tool_tab { Value::Null } else { ctx.op("resources.listByType", json!({ "resourceType": "folder" }))? };
    if !in_tool_tab && !rows.as_array().is_some_and(|list| list.iter().any(|row| row["id"] == folder_id)) {
        return Err(MethodError::new("The Local Folder of this file is not available to this account"));
    }
    let mut asked = json!({ "resourceId": folder_id, "basePath": folder, "path": path });
    for key in more {
        if params[*key].is_string() {
            asked[*key] = params[*key].clone();
        }
    }
    Ok(ctx.op("methods.invoke", json!({ "name": format!("{HOLDER}.{method}"), "params": asked }))?)
}

pub fn read_tool_file(ctx: &Ctx, params: Value) -> R {
    call(ctx, &params, "readFile", &[])
}

pub fn write_tool_file(ctx: &Ctx, params: Value) -> R {
    // A save always says which text it replaces.
    for key in ["content", "expectedSha256"] {
        if !params[key].is_string() {
            return Err(MethodError::invalid(format!("{key} is required")));
        }
    }
    call(ctx, &params, "writeFile", &["content", "expectedSha256"])?;
    Ok(Value::Null)
}

#[cfg(test)]
mod tests {
    use super::*;
    use rp_applet_guest::testing::set_op_handler;

    #[test]
    fn reaches_only_text_files_of_a_folder_of_this_account() {
        set_op_handler(|op, args| {
            Ok(match op {
                "resources.listByType" => json!([{ "id": "F1" }]),
                _ => args.clone(),
            })
        });
        let ctx = Ctx { applet_id: "@rightplace/code".to_owned(), resource_id: None };
        let file = |path: &str| json!({ "hostUuid": "F1", "folder": "/w", "path": path, "content": "x", "expectedSha256": "00" });
        assert_eq!(read_tool_file(&ctx, file("/w/a.TS")).unwrap()["name"], "@rightplace/local-folder.readFile");
        assert!(read_tool_file(&ctx, file("/w/Makefile")).is_ok());
        assert!(read_tool_file(&ctx, file("/w/.env")).is_ok());
        assert!(read_tool_file(&ctx, file("/w/key.pem")).is_err());
        assert!(write_tool_file(&ctx, file("/w/a.ts/run")).is_err());
        assert!(write_tool_file(&ctx, file("/w/a.ts")).is_ok());
        let mut blind = file("/w/a.ts");
        blind.as_object_mut().unwrap().remove("expectedSha256");
        assert!(write_tool_file(&ctx, blind).is_err());
        let mut other = file("/w/a.ts");
        let mut tab = file("/w/a.ts");
        tab["hostUuid"] = json!("tool:@rightplace/local-folder:t1");
        assert_eq!(read_tool_file(&ctx, tab.clone()).unwrap()["params"]["resourceId"], "tool:@rightplace/local-folder:t1");
        tab["hostUuid"] = json!("tool:@acme/other:t1");
        assert!(read_tool_file(&ctx, tab).is_err());
        other["hostUuid"] = json!("F2");
        assert!(write_tool_file(&ctx, other).is_err());
    }
}
