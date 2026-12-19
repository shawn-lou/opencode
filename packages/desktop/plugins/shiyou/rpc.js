// shiyou: calls to the RPCs shiyou's server plugins register (`packages/shiyou`). They always go to the app's own
// server, whose files these settings edit, whichever server the window shows.

const LOCAL = Object.freeze({ server: "local", timeout: 20 });

// The server loads plugins after it starts and after a plugin file changes; until then it answers "unavailable".
const ATTEMPTS = 20;
const DELAY_SECONDS = 0.5;

// `{ ok: true, output }`, or `{ ok: false, type, message, data }` with the RPC's own error or the request's.
async function call(Server, id, method, input) {
    for (let attempt = 1; ; attempt++) {
        const response = await Server.RpcAsync(id, method, input, LOCAL);
        const body = response.json;
        if (response.ok) {
            return { ok: true, output: body != null ? body.output : undefined };
        }
        const type = body != null && typeof body.type === "string" ? body.type : "request";
        const starting = type === "rpc.unavailable" || response.status === 0;
        if (!starting || attempt === ATTEMPTS) {
            const message = body != null && typeof body.message === "string" ? body.message : response.error;
            return { ok: false, type, message: message || `HTTP ${response.status}`, data: body != null ? body.data : undefined };
        }
        await task.wait(DELAY_SECONDS);
    }
}

// The `data` list a GET of the app's own server answers with, or null.
async function data(Server, path) {
    const response = await Server.RequestAsync("GET", path, undefined, LOCAL);
    return response.ok && response.json != null && Array.isArray(response.json.data) ? response.json.data : null;
}

module.exports = { call, data };
