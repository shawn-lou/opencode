// shiyou: whether there is no model to use at all: none on the app's own server, and none in the window's own list.

const LOCAL = Object.freeze({ server: "local", timeout: 20 });

// The server starts with the app and loads its plugins after that. Until then it lists no plugins, and an empty model
// list means nothing.
const ATTEMPTS = 40;
const DELAY_SECONDS = 1;

async function read(Server, path) {
    const response = await Server.RequestAsync("GET", path, undefined, LOCAL);
    const body = response.json;
    return response.ok && body != null && Array.isArray(body.data) ? body.data : null;
}

// True only when two reads in a row found no model, so a list caught while it fills doesn't count. False when there is
// one, or when the server never got as far as to say.
async function missing(Server, Models) {
    let empty = 0;
    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
        const plugins = await read(Server, "/api/plugin");
        const models = plugins != null && plugins.length > 0 ? await read(Server, "/api/model") : null;
        if (models != null && models.length > 0) {
            return false;
        }
        // The window's list may be of another server. It also starts as the one from the app's last run, so models in it
        // only put the answer off.
        empty = models == null || Models.List().length > 0 ? 0 : empty + 1;
        if (empty === 2) {
            return true;
        }
        await task.wait(DELAY_SECONDS);
    }
    return false;
}

module.exports = { missing };
