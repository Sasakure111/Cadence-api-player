// Windows 发行版不弹控制台窗口（开发期保留，便于看日志）。
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::net::{TcpStream, ToSocketAddrs};
use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::sync::Mutex;
use std::time::Duration;

use tauri::{Manager, RunEvent};

/// 由本 app 拉起的后端子进程句柄；退出时统一终止。
/// 只收纳「我们自己启动的」进程——若端口已被用户手动起的服务占用，则跳过、也不去杀它。
struct Backends(Mutex<Vec<Child>>);

/// 探测本机端口是否已有服务在监听（已在跑就不重复拉起）。
fn port_open(port: u16) -> bool {
    let Ok(mut addrs) = format!("127.0.0.1:{port}").to_socket_addrs() else {
        return false;
    };
    let Some(addr) = addrs.next() else {
        return false;
    };
    TcpStream::connect_timeout(&addr, Duration::from_millis(300)).is_ok()
}

/// 选择 Python 解释器：优先用环境变量 PLAYER_PYTHON，未配置时回退到 PATH 上的 `python`。
fn python_cmd() -> String {
    std::env::var("PLAYER_PYTHON")
        .ok()
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| "python".to_string())
}

/// 仓库根（worker/）：编译期由 src-tauri 目录上溯两级得到。
/// api-player/src-tauri -> api-player -> worker。开发版专用，路径在本机编译时固化。
fn worker_root() -> PathBuf {
    let src_tauri = Path::new(env!("CARGO_MANIFEST_DIR"));
    src_tauri
        .parent() // api-player
        .and_then(Path::parent) // worker
        .map(Path::to_path_buf)
        .unwrap_or_else(|| src_tauri.to_path_buf())
}

/// 按需拉起 api-enhanced(:3000) 与 backend(:18848)。端口已占用则跳过。
fn spawn_backends() -> Vec<Child> {
    let worker = worker_root();
    let api_player = worker.join("api-player");
    let mut children: Vec<Child> = Vec::new();

    // 1) 网易云引擎 api-enhanced（Node）。backend 依赖它取址/搜索。
    if port_open(3000) {
        eprintln!("[backends] :3000 already in use, skip api-enhanced");
    } else {
        let dir = worker.join("api-enhanced");
        match Command::new("node").arg("app.js").current_dir(&dir).spawn() {
            Ok(child) => {
                eprintln!("[backends] api-enhanced started (pid {})", child.id());
                children.push(child);
            }
            Err(err) => eprintln!("[backends] failed to start api-enhanced: {err}"),
        }
    }

    // 2) 应用后端 FastAPI（Python）。端口由 backend/.env 的 PLAYER_BACKEND_PORT 决定（默认 18848）。
    if port_open(18848) {
        eprintln!("[backends] :18848 already in use, skip backend");
    } else {
        let dir = api_player.join("backend");
        match Command::new(python_cmd())
            .arg("main.py")
            .current_dir(&dir)
            .spawn()
        {
            Ok(child) => {
                eprintln!("[backends] backend started (pid {})", child.id());
                children.push(child);
            }
            Err(err) => eprintln!("[backends] failed to start backend: {err}"),
        }
    }

    children
}

/// 终止本 app 拉起的全部后端子进程（退出时调用）。
fn kill_backends(app: &tauri::AppHandle) {
    if let Some(state) = app.try_state::<Backends>() {
        if let Ok(mut children) = state.0.lock() {
            for child in children.iter_mut() {
                let _ = child.kill();
                let _ = child.wait();
            }
            children.clear();
        }
    }
}

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_shell::init())
        .manage(Backends(Mutex::new(Vec::new())))
        .setup(|app| {
            // 开发版：随窗口一起把本地后端拉起来，省去手动跑 bat。
            let children = spawn_backends();
            if let Some(state) = app.try_state::<Backends>() {
                if let Ok(mut guard) = state.0.lock() {
                    *guard = children;
                }
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app_handle, event| {
        // 主窗口关闭 / 进程退出时，回收我们拉起的后端，避免遗留 node/python 进程。
        if let RunEvent::Exit = event {
            kill_backends(app_handle);
        }
    });
}
