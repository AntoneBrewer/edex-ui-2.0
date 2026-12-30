const {randomBytes, timingSafeEqual} = require("node:crypto");

function capability() { return randomBytes(32).toString("hex"); }

function authorize(info, expected, clients) {
    if (clients >= 1 || !info || (info.origin !== "file://" && info.origin !== "null")) return false;
    try {
        const supplied = new URL(info.req.url, "http://127.0.0.1").searchParams.get("token");
        return typeof supplied === "string" && /^[a-f0-9]{64}$/.test(supplied)
            && timingSafeEqual(Buffer.from(supplied), Buffer.from(expected));
    } catch (_) { return false; }
}
module.exports = {capability, authorize};
