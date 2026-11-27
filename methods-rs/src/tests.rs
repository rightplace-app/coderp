//! TS-vs-Rust parity. `parity.json` was recorded by running the TypeScript
//! handlers (`../src/methods/*.ts`) with a fake ctx whose `invoke` and
//! `sdk.*` record the operation and params `host-ctx.ts` sends (a command is
//! `core.invoke`) and replay scripted replies. Each case is replayed here:
//! the exact operation requests must match, and so must the result or the
//! error message.

use super::*;
use rp_applet_guest::testing::{set_op_handler, set_realm};
use std::cell::RefCell;
use std::rc::Rc;

fn ctx() -> Ctx {
    Ctx { applet_id: APPLET_ID.to_owned(), resource_id: None }
}

#[test]
fn replays_every_recorded_typescript_case() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("../parity.json")).unwrap();
    assert!(cases.len() >= 100);
    // Both realms of every file method are recorded.
    for verb in ["listEntries", "readText", "stat", "gitIgnoredPaths", "searchContent", "writeText", "writeBinary", "createFile", "createFolder", "rename", "copyFiles", "moveFiles", "remove"] {
        for isolated in [true, false] {
            assert!(cases.iter().any(|c| c["verb"] == verb && c["isolated"] == isolated), "{verb} isolated={isolated} has no recorded case");
        }
    }
    for case in cases {
        let name = case["name"].as_str().unwrap().to_owned();
        let verb = case["verb"].as_str().unwrap();
        let replies: Vec<Value> = case["replies"].as_array().unwrap().clone();
        let seen: Rc<RefCell<Vec<Value>>> = Rc::default();
        let queue = Rc::new(RefCell::new(replies.into_iter()));
        let (seen_in, queue_in) = (seen.clone(), queue.clone());
        set_op_handler(move |op, params| {
            seen_in.borrow_mut().push(json!({ "op": op, "params": params }));
            match queue_in.borrow_mut().next() {
                Some(reply) if reply.get("err").is_some() => Err(("failed".into(), reply["err"].as_str().unwrap().into())),
                Some(reply) => Ok(reply["ok"].clone()),
                None => Ok(Value::Null),
            }
        });
        // The realm the recording ran in (isolated: a granted
        // `native:capabilities` for a listed method; shared otherwise).
        set_realm(if case["isolated"] == true { rp_applet_guest::Realm::Isolated } else { rp_applet_guest::Realm::Shared });
        let handler = RP_METHODS.iter().find(|(v, _)| *v == verb).unwrap().1;
        let outcome = handler(&ctx(), case["params"].clone());
        assert_eq!(Value::Array(seen.borrow().clone()), case["calls"], "{name}: operation requests");
        match (&case["error"], outcome) {
            (Value::Null, Ok(result)) => assert_eq!(result, case["result"], "{name}: result"),
            (Value::String(message), Err(err)) => assert_eq!(&err.message, message, "{name}: error"),
            (expected, got) => panic!("{name}: expected {expected:?}, got {got:?}"),
        }
    }
}

#[test]
fn health_matches_the_documented_shape() {
    let out = health(&ctx(), json!({})).unwrap();
    assert_eq!(out["ok"], true);
    assert_eq!(out["appletId"], APPLET_ID);
    assert_eq!(out["pid"], 0);
    assert_eq!(out["nodeVersion"], "unknown");
    assert!(out["serverTs"].is_i64());
    let anon = health(&Ctx::default(), json!({})).unwrap();
    assert_eq!(anon["appletId"], APPLET_ID);
}

#[test]
fn missing_or_mistyped_params_are_invalid() {
    for result in [
        read_text(&ctx(), json!({ "path": "a" })),
        list_entries(&ctx(), json!({ "path": "a", "basePath": "b", "depth": "1" })),
        write_binary(&ctx(), json!({ "path": "a", "basePath": "b", "data": ["x"] })),
    ] {
        assert_eq!(result.unwrap_err().code.as_deref(), Some("invalid_params"));
    }
}

#[test]
fn absolute_paths_follow_node_path() {
    assert_eq!(files::absolute("/r//", ""), "/r");
    assert_eq!(files::absolute("/r/x/..", "a/b"), "/r/a/b");
    assert_eq!(files::absolute("/", "a"), "/a");
}
