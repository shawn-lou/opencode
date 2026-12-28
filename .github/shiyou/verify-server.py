"""Exercise the real CLI with disposable loopback model and MCP services."""

import base64
import http.server
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
import urllib.error

calls = []


class Endpoint(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        self.send_response(405)
        self.end_headers()

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if self.path == "/mcp":
            method = body.get("method", "server/discover")
            calls.append(method)
            if "id" not in body:
                self.send_response(202)
                self.end_headers()
                return
            result = {"tools": []}
            if method == "initialize":
                result = {
                    "protocolVersion": body["params"]["protocolVersion"],
                    "capabilities": {"tools": {}},
                    "serverInfo": {"name": "probe", "version": "1"},
                }
            msg = {"jsonrpc": "2.0", "id": body["id"], "result": result}
        elif self.path.startswith("/redirect/"):
            self.send_response(307)
            self.send_header("Location", "http://192.0.2.17/blocked")
            self.end_headers()
            return
        else:
            calls.append(self.path)
            msg = {
                "id": "chatcmpl-probe",
                "object": "chat.completion",
                "created": 1,
                "model": "probe",
                "choices": [
                    {
                        "message": {"role": "assistant", "content": "internal-ok"},
                        "index": 0,
                        "finish_reason": "stop",
                    }
                ],
                "usage": {
                    "prompt_tokens": 1,
                    "completion_tokens": 1,
                    "total_tokens": 2,
                },
            }
        payload = json.dumps(msg).encode()
        streamed = body.get("stream")
        if streamed:
            msg["choices"][0]["delta"] = msg["choices"][0].pop("message")
            msg["object"] = "chat.completion.chunk"
            payload = ("data: " + json.dumps(msg) + "\n\ndata: [DONE]\n\n").encode()
        self.send_response(200)
        self.send_header(
            "Content-Type", "text/event-stream" if streamed else "application/json"
        )
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)


with (
    tempfile.TemporaryDirectory() as scratch,
    http.server.ThreadingHTTPServer(("127.0.0.1", 0), Endpoint) as server,
):
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}"
    provider = {
        "package": "@opencode/ai/providers/openai-compatible",
        "name": "Internal",
        "settings": {"baseURL": base + "/v1", "apiKey": "test"},
        "models": {
            "probe": {
                "name": "probe",
                "capabilities": {"reasoning": {"supported": False}},
            }
        },
    }
    blocked = {
        **provider,
        "name": "Blocked",
        "settings": {"baseURL": base + "/redirect", "apiKey": "test"},
    }
    config = {
        "providers": {"private": provider, "blocked": blocked},
        "mcp": {"servers": {"localprobe": {"type": "remote", "url": base + "/mcp"}}},
    }
    env = {
        key: val
        for key, val in os.environ.items()
        if key.upper()
        in (
            "SYSTEMROOT",
            "COMSPEC",
            "PATH",
            "PATHEXT",
            "TMP",
            "TEMP",
            "TMPDIR",
            "WINDIR",
            "PROCESSOR_ARCHITECTURE",
            "LANG",
        )
    }
    env.update(
        {
            key: str(Path(scratch) / key)
            for key in [
                "XDG_STATE_HOME",
                "XDG_DATA_HOME",
                "XDG_CACHE_HOME",
                "XDG_CONFIG_HOME",
                "LOCALAPPDATA",
                "APPDATA",
            ]
        }
    )
    env.update(
        HOME=scratch,
        USERPROFILE=scratch,
        OPENCODE_TEST_HOME=scratch,
        OPENCODE_PASSWORD="probe",
        OPENCODE_CONFIG_CONTENT=json.dumps(config),
        OPENCODE_DISABLE_FILEWATCHER="true",
        OPENCODE_CONFIG_DIR=scratch,
        OPENCODE_DB=str(Path(scratch) / "cli.db"),
    )
    proc = subprocess.Popen(
        sys.argv[1:] + ["serve", "--port", "0"],
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        cwd=scratch if os.name == "nt" else None,
    )
    lines = []

    def log():
        for line in proc.stdout:
            lines.append(line.decode("utf8", errors="replace").strip())

    threading.Thread(target=log, daemon=True).start()
    deadline = time.monotonic() + 40
    try:
        while time.monotonic() < deadline and proc.poll() is None:
            found = re.search(
                r"server listening on (http://127.0.0.1:\d+)", "\n".join(lines)
            )
            if found:
                break
            time.sleep(0.1)
        else:
            raise RuntimeError(str(lines[-8:]))
        auth = "Basic " + base64.b64encode(b"opencode:probe").decode()
        client = urllib.request.build_opener(urllib.request.ProxyHandler({}))

        def request(path, data=None):
            req = urllib.request.Request(
                found[1] + path,
                json.dumps(data).encode() if data is not None else None,
                {"Authorization": auth, "Content-Type": "application/json"},
            )
            try:
                with client.open(req, timeout=10) as res:
                    return json.load(res)
            except urllib.error.HTTPError as e:
                return [e.code, e.read().decode()[:300]]

        while time.monotonic() < deadline:
            mcp = request("/api/mcp")
            if "tools/list" in calls:
                break
            time.sleep(0.2)
        print("MCP", str(mcp)[:400], calls[:8], flush=True)
        for _ in range(50):
            result = request(
                "/api/experimental/generate/text",
                {"prompt": "test", "model": {"providerID": "private", "id": "probe"}},
            )
            if "ModelNotFoundError" not in str(result):
                break
            time.sleep(0.15)
        print("Generate", result, calls[-8:], flush=True)
        denied = request(
            "/api/experimental/generate/text",
            {"prompt": "test", "model": {"providerID": "blocked", "id": "probe"}},
        )
        print("Denied", denied, flush=True)
        if "403" not in str(denied):
            raise RuntimeError("Public redirect was not denied by the CLI")
        if "tools/list" not in calls or "internal-ok" not in str(result):
            raise RuntimeError(str(lines[-6:])[:800])
    finally:
        proc.terminate()
        proc.wait(timeout=12)
        server.shutdown()
