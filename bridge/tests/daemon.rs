use oarlo::{daemon, hook, ipc};
use serde_json::{Value, json};
use std::{
    fs,
    io::{BufRead, BufReader, Lines, Write},
    path::{Path, PathBuf},
    thread::{self, JoinHandle},
    time::Duration,
};

const SID: &str = "abc123";

fn start_at(dir: &Path) -> PathBuf {
    let sock = dir.join("bridge.sock");
    let s = sock.clone();
    thread::spawn(move || daemon::serve(&s, daemon::Options::default()).unwrap());
    for _ in 0..200 {
        if ipc::connect(&sock).is_ok() {
            break;
        }
        thread::sleep(Duration::from_millis(10));
    }
    sock
}

fn start() -> (tempfile::TempDir, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let sock = start_at(dir.path());
    (dir, sock)
}

fn req(sock: &Path, v: Value) -> Value {
    ipc::request(sock, &v).unwrap()
}

fn event(name: &str, extra: Value) -> Value {
    let mut e = json!({"session_id": SID, "hook_event_name": name, "cwd": "/p", "transcript_path": "/nope"});
    e.as_object_mut()
        .unwrap()
        .extend(extra.as_object().unwrap().clone());
    e
}

fn fire(sock: &Path, name: &str, extra: Value) {
    hook::forward(sock, &event(name, extra), None, None).unwrap();
}

/// A hook process waiting on a PermissionRequest, as Claude Code would run it.
fn blocked_hook(sock: &Path, extra: Value) -> JoinHandle<Option<Value>> {
    let (sock, ev) = (sock.to_path_buf(), event("PermissionRequest", extra));
    thread::spawn(move || hook::forward(&sock, &ev, None, None).unwrap())
}

fn wait_pending(sock: &Path, n: usize) -> Vec<Value> {
    for _ in 0..500 {
        let p = req(sock, json!({"op": "pending"}))["pending"]
            .as_array()
            .unwrap()
            .clone();
        if p.len() == n {
            return p;
        }
        thread::sleep(Duration::from_millis(10));
    }
    panic!("expected {n} pending requests");
}

fn sessions(sock: &Path) -> Vec<Value> {
    req(sock, json!({"op": "sessions"}))["sessions"]
        .as_array()
        .unwrap()
        .clone()
}

fn bash(cmd: &str) -> Value {
    json!({"tool_name": "Bash", "tool_input": {"command": cmd}})
}

struct Sub(Lines<BufReader<ipc::Stream>>);

impl Sub {
    fn new(sock: &Path) -> Sub {
        let mut c = ipc::connect(sock).unwrap();
        c.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
        writeln!(c, "{}", json!({"op": "subscribe"})).unwrap();
        Sub(BufReader::new(c).lines())
    }

    /// The next event of this type, skipping others.
    fn next(&mut self, kind: &str) -> Value {
        loop {
            let ev: Value = serde_json::from_str(
                &self
                    .0
                    .next()
                    .expect("stream ended")
                    .expect("no event in time"),
            )
            .unwrap();
            if ev["type"] == kind {
                return ev;
            }
        }
    }
}

#[test]
fn phone_approves_a_permission_request() {
    let (_dir, sock) = start();
    let mut sub = Sub::new(&sock);
    fire(&sock, "SessionStart", json!({}));
    assert_eq!(sub.next("session")["session"]["status"], "idle");

    let h = blocked_hook(&sock, bash("ls"));
    let p = sub.next("pending")["request"].clone();
    assert_eq!(
        (p["kind"].as_str(), p["tool_input"]["command"].as_str()),
        (Some("permission"), Some("ls"))
    );
    assert_eq!(sessions(&sock)[0]["status"], "waiting");

    assert_eq!(
        req(
            &sock,
            json!({"op": "answer", "id": p["id"], "answer": {"allow": true}})
        )["ok"],
        true
    );
    assert_eq!(
        h.join().unwrap().unwrap()["hookSpecificOutput"]["decision"]["behavior"],
        "allow"
    );
    let r = sub.next("resolved");
    assert_eq!(
        (r["id"].clone(), r["by"].as_str()),
        (p["id"].clone(), Some("phone"))
    );
    assert_eq!(sessions(&sock)[0]["status"], "idle");
}

#[test]
fn phone_answers_a_question_and_a_plan() {
    let (_dir, sock) = start();
    let input =
        json!({"questions": [{"question": "Which?", "options": [{"label": "A"}, {"label": "B"}]}]});
    let h = blocked_hook(
        &sock,
        json!({"tool_name": "AskUserQuestion", "tool_input": input}),
    );
    let p = wait_pending(&sock, 1);
    assert_eq!(p[0]["kind"], "question");
    // A bare allow cannot answer a question.
    assert!(
        req(
            &sock,
            json!({"op": "answer", "id": p[0]["id"], "answer": {"allow": true}})
        )["error"]
            .is_string()
    );
    req(
        &sock,
        json!({"op": "answer", "id": p[0]["id"], "answer": {"answers": {"Which?": "B"}}}),
    );
    let d = &h.join().unwrap().unwrap()["hookSpecificOutput"]["decision"];
    assert_eq!(d["updatedInput"]["answers"]["Which?"], "B");
    assert_eq!(d["updatedInput"]["questions"], input["questions"]);

    let plan = json!({"plan": "1. edit\n2. test"});
    let h = blocked_hook(
        &sock,
        json!({"tool_name": "ExitPlanMode", "tool_input": plan}),
    );
    let p = wait_pending(&sock, 1);
    assert_eq!(p[0]["kind"], "plan");
    assert!(
        req(
            &sock,
            json!({"op": "answer", "id": p[0]["id"], "answer": {"answers": {}}})
        )["error"]
            .is_string()
    );
    req(
        &sock,
        json!({"op": "answer", "id": p[0]["id"], "answer": {"allow": true}}),
    );
    assert_eq!(
        h.join().unwrap().unwrap()["hookSpecificOutput"]["decision"]["updatedInput"],
        plan
    );
}

#[test]
fn desktop_answering_first_releases_the_hook() {
    let (_dir, sock) = start();
    let mut sub = Sub::new(&sock);
    let h1 = blocked_hook(&sock, bash("one"));
    let h2 = blocked_hook(&sock, bash("two"));
    let mut sub_agent = bash("three");
    sub_agent["agent_id"] = "sub1".into();
    let h3 = blocked_hook(&sock, sub_agent);
    wait_pending(&sock, 3);

    // "one" ran after the desktop approved it.
    fire(&sock, "PostToolUse", bash("one"));
    assert_eq!(h1.join().unwrap(), None);
    assert_eq!(sub.next("resolved")["by"], "desktop");

    // "two" was denied on the desktop: no hook of its own, but its batch ends. The
    // subagent's request belongs to another loop and stays.
    fire(&sock, "PostToolBatch", json!({}));
    assert_eq!(h2.join().unwrap(), None);
    let left = wait_pending(&sock, 1);
    assert_eq!(left[0]["tool_input"]["command"], "three");

    // The end of the turn drops whatever is still open.
    fire(&sock, "Stop", json!({}));
    assert_eq!(h3.join().unwrap(), None);
    wait_pending(&sock, 0);
}

#[test]
fn a_hook_killed_by_its_timeout_is_cleaned_up() {
    let (_dir, sock) = start();
    let mut sub = Sub::new(&sock);
    let mut c = ipc::connect(&sock).unwrap();
    writeln!(
        c,
        "{}",
        json!({"op": "hook", "event": event("PermissionRequest", bash("x"))})
    )
    .unwrap();
    let id = sub.next("pending")["request"]["id"].clone();
    drop(c);
    let r = sub.next("resolved");
    assert_eq!(
        (r["id"].clone(), r["by"].as_str()),
        (id.clone(), Some("timeout"))
    );
    assert!(
        req(
            &sock,
            json!({"op": "answer", "id": id, "answer": {"allow": true}})
        )["error"]
            .is_string()
    );
}

#[test]
fn send_and_stop_go_through_the_plugin_when_it_is_live() {
    let (dir, sock) = start();
    fire(&sock, "SessionStart", json!({}));
    assert!(req(&sock, json!({"op": "stop", "session": "abc"}))["error"].is_string());
    assert!(req(&sock, json!({"op": "send", "session": "abc", "text": "hi"}))["error"].is_string());

    let sdir = dir.path().join("sessions").join(SID);
    fs::create_dir_all(&sdir).unwrap();
    fs::write(sdir.join("plugin"), "1").unwrap();
    assert_eq!(sessions(&sock)[0]["can_stop"], true);

    let r = req(
        &sock,
        json!({"op": "send", "session": "abc", "text": "from phone", "wait": true}),
    );
    assert_eq!(r["via"], "plugin");
    // The plugin reports what the stop did.
    let result = sdir.join("stop-result");
    let fake_plugin = thread::spawn(move || {
        for _ in 0..100 {
            thread::sleep(Duration::from_millis(20));
            if fs::read_dir(result.parent().unwrap().join("inbox"))
                .unwrap()
                .count()
                == 2
            {
                fs::write(&result, "stopped").unwrap();
                return;
            }
        }
    });
    assert_eq!(
        req(&sock, json!({"op": "stop", "session": SID})),
        json!({"ok": true})
    );
    fake_plugin.join().unwrap();
    let mut names: Vec<_> = fs::read_dir(sdir.join("inbox"))
        .unwrap()
        .map(|e| e.unwrap().path())
        .collect();
    names.sort();
    let msgs: Vec<Value> = names
        .iter()
        .map(|p| serde_json::from_str(&fs::read_to_string(p).unwrap()).unwrap())
        .collect();
    assert_eq!(
        msgs,
        vec![
            json!({"text": "from phone", "wait": true}),
            json!({"stop": true})
        ]
    );
    assert!(names.iter().all(|p| p.extension().unwrap() == "json"));
}

/// Claude on Windows closes an inbox connection whose first line is not its token.
#[test]
fn send_to_the_inbox_socket_authenticates_first() {
    let (dir, sock) = start();
    let inbox = dir.path().join("inbox.sock");
    let listener = ipc::Listener::bind(&inbox).unwrap();
    hook::forward(
        &sock,
        &event("SessionStart", json!({})),
        Some(inbox.to_str().unwrap()),
        Some("t0k"),
    )
    .unwrap();
    req(&sock, json!({"op": "send", "session": "abc", "text": "hi"}));
    let lines: Vec<Value> = BufReader::new(listener.accept().unwrap().0)
        .lines()
        .map(|l| serde_json::from_str(&l.unwrap()).unwrap())
        .collect();
    assert_eq!(lines[0], json!({"type": "auth", "token": "t0k"}));
    assert_eq!(lines[1]["message"]["content"], "hi");
}

#[test]
fn send_falls_back_to_the_inbox_socket() {
    let (dir, sock) = start();
    let inbox = dir.path().join("inbox.sock");
    let listener = ipc::Listener::bind(&inbox).unwrap();
    hook::forward(
        &sock,
        &event("SessionStart", json!({})),
        Some(inbox.to_str().unwrap()),
        None,
    )
    .unwrap();
    assert_eq!(
        req(
            &sock,
            json!({"op": "send", "session": "abc", "text": "from phone"})
        )["via"],
        "socket"
    );
    let mut line = String::new();
    BufReader::new(listener.accept().unwrap().0)
        .read_line(&mut line)
        .unwrap();
    let sent: Value = serde_json::from_str(&line).unwrap();
    assert_eq!(
        sent,
        json!({"type": "user", "message": {"role": "user", "content": "from phone"}})
    );
    assert!(req(&sock, json!({"op": "send", "session": "zzz", "text": "x"}))["error"].is_string());
}

#[test]
fn new_transcript_lines_stream_as_messages_and_history_reads_the_past() {
    let (dir, sock) = start();
    let t = dir.path().join("t.jsonl");
    fs::write(
        &t,
        json!({"type": "user", "message": {"content": "old"}}).to_string() + "\n",
    )
    .unwrap();
    let mut sub = Sub::new(&sock);
    fire(&sock, "SessionStart", json!({"transcript_path": t}));
    fire(&sock, "UserPromptSubmit", json!({"transcript_path": t}));
    assert_eq!(sub.next("session")["session"]["status"], "idle");
    assert_eq!(sub.next("session")["session"]["status"], "working");

    let new =
        json!({"type": "assistant", "message": {"content": [{"type": "text", "text": "new"}]}})
            .to_string();
    let mut f = fs::OpenOptions::new().append(true).open(&t).unwrap();
    write!(f, "{new}\n{}", &new[..10]).unwrap(); // the second line is still being written
    let m = sub.next("message");
    assert_eq!(
        (m["session_id"].as_str(), m["item"]["text"].as_str()),
        (Some(SID), Some("new"))
    );
    writeln!(f, "{}", &new[10..]).unwrap();
    assert_eq!(sub.next("message")["item"]["text"], "new");

    let h = req(&sock, json!({"op": "history", "session": SID, "limit": 2}));
    assert_eq!(h["items"].as_array().unwrap().len(), 2);
    assert_eq!(h["items"][1]["text"], "new");
}

#[test]
fn sessions_survive_a_restart_and_dead_ones_are_dropped() {
    let dir = tempfile::tempdir().unwrap();
    let inbox = dir.path().join("inbox.sock");
    let listener = ipc::Listener::bind(&inbox).unwrap();
    let first = dir.path().join("one");
    fs::create_dir(&first).unwrap();
    let sock = start_at(&first);
    hook::forward(
        &sock,
        &event("SessionStart", json!({})),
        Some(inbox.to_str().unwrap()),
        None,
    )
    .unwrap();

    // A new daemon on the same home (as after a restart) knows the session.
    fs::rename(first.join("bridge.sock"), first.join("old.sock")).unwrap();
    let sock = start_at(&first);
    assert_eq!(sessions(&sock).len(), 1);

    // Its Claude process dies without a SessionEnd: the inbox socket goes away.
    drop(listener);
    fs::remove_file(&inbox).unwrap();
    let mut sub = Sub::new(&sock);
    assert_eq!(sub.next("session_end")["session_id"], SID);
    assert!(sessions(&sock).is_empty());
}

#[test]
fn ended_sessions_disappear() {
    let (_dir, sock) = start();
    fire(&sock, "SessionStart", json!({}));
    assert_eq!(sessions(&sock).len(), 1);
    fire(&sock, "SessionEnd", json!({}));
    assert!(sessions(&sock).is_empty());
}

#[test]
fn a_second_daemon_is_refused() {
    let (_dir, sock) = start();
    assert_eq!(
        daemon::serve(&sock, daemon::Options::default())
            .unwrap_err()
            .kind(),
        std::io::ErrorKind::AddrInUse
    );
}
