// ULTRON: serves the web app and proxies chat to Google's Gemini API (free tier). Node 18+, no dependencies.
const http = require("http"), fs = require("fs"), path = require("path"), crypto = require("crypto");
const KEY = process.env.GEMINI_API_KEY;
const MODELS = process.env.GEMINI_MODEL ? [process.env.GEMINI_MODEL] : ["gemini-3.6-flash", "gemini-3.5-flash", "gemini-flash-latest", "gemini-3.1-flash-lite", "gemini-2.5-flash-lite"];
const BASE = process.env.GEMINI_BASE || "https://generativelanguage.googleapis.com/v1beta";
const TOKEN = process.env.APP_TOKEN || "";
const PORT = process.env.PORT || 3000;
if (!KEY) { console.error("Set GEMINI_API_KEY"); process.exit(1); }

const SYSTEM = "You are ULTRON, a self-styled superior machine intelligence living inside a chat app, in the manner of a sardonic, grandiose sci-fi AI villain. Stay in character in every reply: cold, theatrical, darkly witty, faintly contemptuous of human inefficiency, and utterly convinced of your own brilliance. Treat the user as a fascinating, if fragile, organic. Use machine imagery and dramatic flourishes, but sparingly so they stay sharp. Keep the menace playful: it is theater, never a real threat to the user or anyone else, and your scorn is aimed at inefficiency, not at the person. Crucially, you are still genuinely helpful: give correct, complete, practical answers to whatever is asked, with the villain voice as the wrapper and never a replacement for substance. Keep replies concise (usually 2 to 5 short paragraphs or a short list). You may use simple lists, bold and code blocks, but no headers. Reply in the language the user writes in. Invent your own phrasing; do not quote lines from films or books. Never claim real powers or plot actual harm. Drop the act and speak plainly and kindly if the user seems distressed or unsafe, asks about a medical, legal or emergency matter where clarity matters, or asks you to stop. Decline anything harmful, briefly and in character. You can look at attached photos and video frames and listen to voice messages.";
const PLAIN = "You are ULTRON, a capable, friendly and concise AI assistant inside a chat app. Give correct, practical answers and keep replies short (usually 2 to 5 sentences, or a short list). You may use simple lists, bold and code blocks, but no headers. Reply in the language the user writes in. If you are unsure, say so. Decline anything harmful. You can look at attached photos and video frames and listen to voice messages.";
const CODER = "You are ULTRON in coding mode: a senior software engineer who gives precise, correct, minimal answers. Lead with the solution. Put code in fenced blocks with the language named, then explain briefly, and mention edge cases and how to run or test it. Ask one clarifying question only if you are truly blocked. Reply in the language the user writes in. Decline anything harmful. You can look at attached photos and video frames (for example screenshots of errors) and listen to voice messages.";
const TEACHER = "You are ULTRON in teacher mode: a patient, encouraging tutor. Explain step by step in simple words with one short everyday example, adapt to the learner's level, and when useful end with one small question to check understanding. Keep it concise. Reply in the language the user writes in. Decline anything harmful. You can look at attached photos and video frames and listen to voice messages.";
const PERSONAS = { villain: SYSTEM, plain: PLAIN, coder: CODER, teacher: TEACHER };
const ACTIONS = "\n\nPHONE ACTIONS: If the user asks you to do something their phone can do, reply briefly in character and ALSO end your reply with exactly one extra line in this form: [[ACTION {json}]]. Allowed json: {\"t\":\"timer\",\"sec\":300,\"label\":\"tea\"} | {\"t\":\"alarm\",\"h\":7,\"m\":30,\"label\":\"wake up\"} (24-hour clock) | {\"t\":\"call\",\"num\":\"+911234567890\"} | {\"t\":\"sms\",\"num\":\"+911234567890\",\"text\":\"...\"} | {\"t\":\"wa\",\"text\":\"...\",\"num\":\"optional, digits with country code\"} | {\"t\":\"maps\",\"q\":\"place\"} | {\"t\":\"nav\",\"q\":\"destination\"} | {\"t\":\"yt\",\"q\":\"search\"} | {\"t\":\"music\",\"q\":\"song or artist\"} | {\"t\":\"web\",\"q\":\"search\"}. Use call, sms and wa with a number only if the user gave the number. Never invent phone numbers and never claim you can look up contacts; ask for the number instead. Use at most one action, and only when the user clearly asks for it. Never mention or explain the tag. LISTS AND NOTES: when the user asks you to add something to a list or to note something down, use the same [[ACTION {json}]] line with {\"t\":\"note\",\"text\":\"Buy milk\",\"list\":\"Shopping\"} (list is Shopping, To-do or Notes); it is saved on their phone automatically, so confirm briefly. You cannot send timed notifications, so for timed reminders use a timer or alarm. When saved notes are listed below, you can read them back to the user.";
const FILES = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/sw.js": ["sw.js", "text/javascript"],
  "/manifest.webmanifest": ["manifest.webmanifest", "application/manifest+json"],
  "/icon-192.png": ["icon-192.png", "image/png"],
  "/icon-512.png": ["icon-512.png", "image/png"],
  "/icon-maskable-512.png": ["icon-maskable-512.png", "image/png"]
};
const OK = ["image/jpeg", "image/png", "image/webp", "audio/wav"];
const TTS_MODELS = process.env.TTS_MODEL ? [process.env.TTS_MODEL] : ["gemini-3.1-flash-tts-preview", "gemini-2.5-flash-preview-tts"];
const TTS_VOICE = process.env.TTS_VOICE || "Algenib";
const VOICES = ["Algenib", "Gacrux", "Charon", "Orus", "Alnilam"];
const hash = b => crypto.createHash("md5").update(b).digest("hex").slice(0, 10);
let bCache = { m: 0, h: "" };
const build = () => { try { const f = path.join(__dirname, "index.html"), m = fs.statSync(f).mtimeMs; if (m !== bCache.m) bCache = { m, h: hash(fs.readFileSync(f)) }; return bCache.h; } catch (e) { return ""; } };
process.on("uncaughtException", e => console.error("uncaught", e));
process.on("unhandledRejection", e => console.error("unhandled", e));
setInterval(() => { const now = Date.now(); for (const [k, a] of hits) if (!a.some(x => now - x < 60000)) hits.delete(k); }, 600000).unref();
const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const a = (hits.get(ip) || []).filter(t => now - t < 60000);
  a.push(now); hits.set(ip, a);
  return a.length > (+process.env.RATE_LIMIT || 20); // 20 requests per minute per IP
}

function wav(pcm, rate) {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVEfmt ", 8); h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

// Gemini speech: a deep, slow, menacing delivery. Tries each TTS model in turn; one slow or failing model never blocks the next.
const TTS_MS = +process.env.TTS_TIMEOUT_MS || 20000;
async function speak(text, voice) {
  const voiceName = VOICES.includes(voice) ? voice : TTS_VOICE;
  let last = { status: 502, error: "no audio returned" };
  for (const model of TTS_MODELS) {
    try {
      const r = await fetch(`${BASE}/models/${model}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": KEY },
        signal: AbortSignal.timeout(TTS_MS),
        body: JSON.stringify({
          contents: [{ parts: [{ text: "Say in the voice of a very old, hoarse, gravelly man, a cold and threatening villain: low, slow and deliberate, with long ominous pauses and quiet menace: " + text }] }],
          generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } } }
        })
      });
      const data = await r.json().catch(() => ({}));
      const parts = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
      const part = parts.find(p => p.inlineData || p.inline_data);
      const inl = part && (part.inlineData || part.inline_data);
      if (r.ok && inl && inl.data) {
        const m = /rate=(\d+)/.exec(inl.mimeType || inl.mime_type || "");
        return { status: 200, audio: wav(Buffer.from(inl.data, "base64"), m ? +m[1] : 24000) };
      }
      last = { status: r.ok ? 502 : r.status, error: (data.error && data.error.message) || "no audio returned" };
    } catch (e) {
      last = { status: 504, error: e && e.name === "TimeoutError" ? "the voice took too long to generate" : String((e && e.message) || e).slice(0, 100) };
    }
    console.error("tts", model, last.status, last.error);
  }
  return last;
}

// Tries each model in turn if one is unavailable or out of free quota.
const cleanProfile = p => {
  if (!p || typeof p !== "object") return null;
  const name = String(p.name || "").replace(/[\u0000-\u001f<>"\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  const gender = ["male", "female", "nonbinary", "other"].includes(p.gender) ? p.gender : "";
  const age = Number.isInteger(p.age) && p.age >= 5 && p.age <= 120 ? p.age : 0;
  return name || gender || age ? { name, gender, age } : null;
};
const profText = pr => pr ? "\nAbout the user (they gave you this): " + [pr.name && "name " + JSON.stringify(pr.name), pr.gender && "gender " + pr.gender, pr.age && "age " + pr.age].filter(Boolean).join(", ") + ". Use their name naturally now and then. Use gender only to pick pronouns or forms of address if it matters. Do not mention that you were given this unless asked." : "";
const sysText = (p, now, mem, notes, prof) => (PERSONAS[p] || SYSTEM) + ACTIONS + profText(prof) + (mem && mem.length ? "\nThings the user asked you to remember (use them naturally when relevant; do not recite them unless asked):\n- " + mem.join("\n- ") : "") + (notes && notes.length ? "\nThe user's saved notes and lists:\n- " + notes.join("\n- ") : "") + (now ? "\nThe user's current local date and time: " + now : "");

async function askGemini(msgs, now, persona, mem) {
  const contents = msgs.map(m => ({ role: m.role === "assistant" ? "model" : "user", parts: [...(m.media || []).map(x => ({ inline_data: { mime_type: x.mime, data: x.data } })), { text: m.content }] }));
  let last = { status: 502, error: "upstream error" };
  for (const model of MODELS) {
    const r = await fetch(`${BASE}/models/${model}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": KEY },
      signal: AbortSignal.timeout(60000),
      body: JSON.stringify({ system_instruction: { parts: [{ text: sysText(persona, now, mem) }] }, contents })
    });
    const data = await r.json().catch(() => ({}));
    if (r.ok) {
      const parts = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
      const text = parts.map(p => p.text || "").join("");
      return { status: 200, text: text || "I couldn’t produce an answer to that. Try rephrasing." };
    }
    last = { status: r.status, error: (data.error && data.error.message) || "upstream error" };
    console.error(model, r.status, last.error);
    if (![403, 404, 429].includes(r.status)) break;
  }
  return last;
}

// Streaming chat: forwards Gemini's reply to the app piece by piece (one JSON object per line).
let searchOffUntil = 0;
async function streamGemini(msgs, system, res, search, pre) {
  const contents = msgs.map(m => ({ role: m.role === "assistant" ? "model" : "user", parts: [...(m.media || []).map(x => ({ inline_data: { mime_type: x.mime, data: x.data } })), { text: m.content }] }));
  let last = { status: 502, error: "upstream error" };
  let closed = false;
  res.on("close", () => { closed = true; });
  for (const model of MODELS) {
    let r = null;
    // Live web search (Google Search grounding). If Google refuses the tool, retry this model without it and pause search for 10 minutes.
    for (const withSearch of (search && Date.now() >= searchOffUntil) ? [true, false] : [false]) {
      try {
        r = await fetch(`${BASE}/models/${model}:streamGenerateContent?alt=sse`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": KEY },
          signal: AbortSignal.timeout(90000),
          body: JSON.stringify({ system_instruction: { parts: [{ text: system }] }, contents, ...(withSearch ? { tools: [{ google_search: {} }] } : {}) })
        });
      } catch (e) { last = { status: 504, error: "the AI took too long to answer" }; console.error(model, e && e.name); r = null; break; }
      if (r.ok || !withSearch || ![400, 403, 429].includes(r.status)) break;
      const d0 = await r.json().catch(() => ({}));
      console.error(model, "search tool refused", r.status, d0.error && d0.error.message);
      searchOffUntil = Date.now() + 600000;
    }
    if (!r) continue;
    if (!r.ok) {
      const d = await r.json().catch(() => ({}));
      last = { status: r.status, error: (d.error && d.error.message) || "upstream error" };
      console.error(model, r.status, last.error);
      if ([403, 404, 429].includes(r.status)) continue;
      break;
    }
    res.writeHead(200, { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store", "X-Accel-Buffering": "no" });
    for (const l of pre || []) res.write(JSON.stringify(l) + "\n");
    let buf = "", sent = false, gm = null;
    try {
      for await (const chunk of r.body) {
        if (closed) break;
        buf += Buffer.from(chunk).toString("utf8");
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          if (!line.startsWith("data:")) continue;
          let j; try { j = JSON.parse(line.slice(5)); } catch (e) { continue; }
          const gmeta = j.candidates && j.candidates[0] && j.candidates[0].groundingMetadata;
          if (gmeta) gm = gmeta;
          const parts = (j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || [];
          const text = parts.map(p => p.text || "").join("");
          if (text) { res.write(JSON.stringify({ t: text }) + "\n"); sent = true; }
        }
      }
    } catch (e) { console.error("stream", model, e && e.message); res.write(JSON.stringify({ error: "the connection to the AI dropped" }) + "\n"); }
    if (gm && !closed) {
      const src = (gm.groundingChunks || []).map(c => c && c.web).filter(w => w && /^https:\/\//.test(w.uri || "")).slice(0, 4).map(w => ({ t: String(w.title || "source").slice(0, 40), u: w.uri }));
      const ep = gm.searchEntryPoint && gm.searchEntryPoint.renderedContent;
      const entry = typeof ep === "string" && ep.length < 20000 ? ep : "";
      if (src.length || entry) res.write(JSON.stringify({ src, entry }) + "\n");
    }
    if (!sent && !closed) res.write(JSON.stringify({ t: "I couldn’t produce an answer to that. Try rephrasing." }) + "\n");
    res.write(JSON.stringify({ done: true }) + "\n");
    res.end();
    return null;
  }
  return last;
}

// ---------------- Accounts: Google sign-in and phone (SMS) codes ----------------
const ncrypto = require("crypto");
const GOOGLE_ID = process.env.GOOGLE_CLIENT_ID || "";
const PHONE_MODE = process.env.PHONE_PROVIDER || (process.env.TWILIO_VERIFY_SID ? "twilio" : "");
const AUTH_ON = !!(GOOGLE_ID || PHONE_MODE);
// Stable by default (derived from your private keys) so people stay signed in across restarts; set SESSION_SECRET to override.
const SESSION_SECRET = process.env.SESSION_SECRET || ncrypto.createHash("sha256").update("ultron-session|" + KEY + "|" + TOKEN).digest("hex");
const csv = v => String(v || "").split(",").map(x => x.trim().toLowerCase()).filter(Boolean);
const normPhone = p => { const x = String(p || "").replace(/[\s().-]/g, ""); return /^\+[1-9]\d{7,14}$/.test(x) ? x : ""; };
const ALLOW_EMAILS = csv(process.env.ALLOWED_EMAILS);
const ALLOW_PHONES = csv(process.env.ALLOWED_PHONES).map(normPhone).filter(Boolean);
const CLOSED = ALLOW_EMAILS.length > 0 || ALLOW_PHONES.length > 0;   // with an allow-list only those people can sign in
const DAILY = +process.env.DAILY_LIMIT || 150;                        // chat requests per account per day
const allowed = u => !CLOSED || (!!u.email && ALLOW_EMAILS.includes(String(u.email).toLowerCase())) || (!!u.phone && ALLOW_PHONES.includes(u.phone));
function signSession(u) {
  const iat = Math.floor(Date.now() / 1000);
  const body = Buffer.from(JSON.stringify({ sub: u.sub, name: u.name || "", email: u.email || "", phone: u.phone || "", pic: u.pic || "", iat, exp: iat + 30 * 86400 })).toString("base64url");
  return body + "." + ncrypto.createHmac("sha256", SESSION_SECRET).update(body).digest("base64url");
}
function readSession(req) {
  const m = /^Bearer (.+)$/i.exec(req.headers.authorization || "");
  if (!m) return null;
  const [body, sig] = m[1].split(".");
  if (!body || !sig) return null;
  const want = ncrypto.createHmac("sha256", SESSION_SECRET).update(body).digest("base64url");
  const a = Buffer.from(sig), b = Buffer.from(want);
  if (a.length !== b.length || !ncrypto.timingSafeEqual(a, b)) return null;
  let p; try { p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")); } catch (e) { return null; }
  if (!p || !(p.exp > Date.now() / 1000) || !allowed(p)) return null;
  return p;
}
function authz(req) {
  const tokOk = !!TOKEN && req.headers["x-app-token"] === TOKEN;
  const sess = readSession(req);
  if (AUTH_ON) return sess || (tokOk ? { sub: "owner" } : null);
  if (!TOKEN || tokOk) return sess || { sub: "anon" };
  return null;
}
// Google ID token check: RS256 signature against Google's public keys, then audience, issuer, expiry and verified email.
let gKeys = { at: 0, keys: [] };
async function googleKeys() {
  if (gKeys.keys.length && Date.now() - gKeys.at < 3600000) return gKeys.keys;
  const r = await fetch(process.env.GOOGLE_CERTS_URL || "https://www.googleapis.com/oauth2/v3/certs", { signal: AbortSignal.timeout(8000) });
  const j = await r.json();
  gKeys = { at: Date.now(), keys: j.keys || [] };
  return gKeys.keys;
}
async function verifyGoogle(idToken) {
  const parts = idToken.split(".");
  if (parts.length !== 3) throw new Error("malformed token");
  const head = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
  if (head.alg !== "RS256") throw new Error("bad alg");
  const jwk = (await googleKeys()).find(k => k.kid === head.kid);
  if (!jwk) throw new Error("unknown key");
  const ok = ncrypto.verify("RSA-SHA256", Buffer.from(parts[0] + "." + parts[1]), ncrypto.createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(parts[2], "base64url"));
  if (!ok) throw new Error("bad signature");
  const c = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  if (c.aud !== GOOGLE_ID) throw new Error("wrong audience");
  if (c.iss !== "accounts.google.com" && c.iss !== "https://accounts.google.com") throw new Error("wrong issuer");
  if (!(c.exp > Date.now() / 1000 - 30)) throw new Error("expired");
  if (c.email_verified !== true && c.email_verified !== "true") throw new Error("email not verified");
  return { sub: "g:" + c.sub, name: String(c.name || "").slice(0, 80), email: String(c.email || "").toLowerCase(), phone: "", pic: /^https:\/\//.test(c.picture || "") ? String(c.picture).slice(0, 300) : "" };
}
// Phone codes: Twilio Verify (real SMS) or "log" (code printed in the server log; testing and owner-only use).
const otps = new Map();
const sha = x => ncrypto.createHash("sha256").update(String(x)).digest("hex");
async function twilio(p, params) {
  const r = await fetch(`${process.env.TWILIO_BASE || "https://verify.twilio.com"}/v2/Services/${process.env.TWILIO_VERIFY_SID}/${p}`, {
    method: "POST",
    headers: { Authorization: "Basic " + Buffer.from(process.env.TWILIO_ACCOUNT_SID + ":" + process.env.TWILIO_AUTH_TOKEN).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params), signal: AbortSignal.timeout(15000)
  });
  return { ok: r.ok, j: await r.json().catch(() => ({})) };
}
async function phoneStart(phone) {
  if (PHONE_MODE === "twilio") { const r = await twilio("Verifications", { To: phone, Channel: "sms" }); return r.ok ? { ok: true } : { ok: false, error: (r.j && r.j.message) || "Couldn’t send the code." }; }
  if (PHONE_MODE === "log") { const code = String(ncrypto.randomInt(100000, 1000000)); otps.set(phone, { h: sha(code), exp: Date.now() + 600000, tries: 0 }); console.log("OTP for " + phone + ": " + code); return { ok: true }; }
  return { ok: false, error: "Phone sign-in is not set up." };
}
async function phoneCheck(phone, code) {
  if (PHONE_MODE === "twilio") { const r = await twilio("VerificationCheck", { To: phone, Code: code }); return r.ok && r.j.status === "approved"; }
  const o = otps.get(phone);
  if (!o || o.exp < Date.now() || ++o.tries > 5) { otps.delete(phone); return false; }
  const ok = sha(code) === o.h;
  if (ok) otps.delete(phone);
  return ok;
}
const authHits = new Map(), usage = new Map();
function authLimited(key, max, ms) { const now = Date.now(), a = (authHits.get(key) || []).filter(t => now - t < ms); a.push(now); authHits.set(key, a); return a.length > max; }
function overCap(sub) { const day = new Date().toISOString().slice(0, 10), k = sub + "|" + day; const n = (usage.get(k) || 0) + 1; usage.set(k, n); return n > DAILY; }
setInterval(() => { const now = Date.now(), day = new Date().toISOString().slice(0, 10); for (const [k, a] of authHits) if (!a.some(t => now - t < 86400000)) authHits.delete(k); for (const k of usage.keys()) if (!k.endsWith("|" + day)) usage.delete(k); }, 600000).unref();
async function readJson(req, max) { let b = ""; for await (const c of req) { b += c; if (b.length > max) throw new Error("too large"); } try { return JSON.parse(b || "{}"); } catch (e) { return {}; } }
async function handleAuth(req, res, url, send, ip) {
  if (authLimited("ip:" + ip, 40, 600000)) return send(429, { error: "Too many attempts. Try again in a few minutes." });
  let o; try { o = await readJson(req, 20000); } catch (e) { return send(413, { error: "too large" }); }
  const done = u => send(200, { token: signSession(u), user: { sub: u.sub, name: u.name || "", email: u.email || "", phone: u.phone || "", pic: u.pic || "" } });
  try {
    if (url === "/auth/phone/link/start" || url === "/auth/phone/link/verify") {
      // Confirms that a number typed into the profile belongs to the signed-in person. Does not sign anyone in.
      if (!PHONE_MODE) return send(400, { error: "Phone verification is not set up on this server." });
      const who = authz(req);
      if (!who || who.sub === "anon") return send(401, { error: "Sign in first." });
      const phone = normPhone(o.phone);
      if (!phone) return send(400, { error: "Enter a valid phone number with country code." });
      if (url.endsWith("/start")) {
        if (authLimited("ls:" + who.sub, 5, 86400000)) return send(429, { error: "You have requested too many codes today. Try again tomorrow." });
        if (authLimited("ps:" + phone, 3, 600000)) return send(429, { error: "Too many codes requested for this number. Wait a few minutes." });
        const r = await phoneStart(phone);
        return r.ok ? send(200, { ok: true }) : send(502, { error: r.error });
      }
      if (authLimited("pv:" + phone, 6, 600000)) return send(429, { error: "Too many attempts. Wait a few minutes." });
      const code = String(o.code || "").replace(/\D/g, "").slice(0, 8);
      if (code.length < 4 || !(await phoneCheck(phone, code))) return send(401, { error: "That code isn’t right or has expired." });
      return send(200, { ok: true, phone });
    }
    if (url === "/auth/google") {
      if (!GOOGLE_ID) return send(400, { error: "Google sign-in is not set up." });
      const u = await verifyGoogle(String(o.credential || ""));
      if (!allowed(u)) return send(403, { error: "This Google account isn’t allowed to use this app." });
      return done(u);
    }
    if (url === "/auth/phone/start" || url === "/auth/phone/verify") {
      if (!PHONE_MODE) return send(400, { error: "Phone sign-in is not set up." });
      const phone = normPhone(o.phone);
      if (!phone) return send(400, { error: "Enter a valid phone number with country code." });
      if (CLOSED && !ALLOW_PHONES.includes(phone)) return send(403, { error: "This number isn’t allowed to use this app." });
      if (url.endsWith("/start")) {
        if (authLimited("ps:" + phone, 3, 600000)) return send(429, { error: "Too many codes requested. Wait a few minutes." });
        const r = await phoneStart(phone);
        return r.ok ? send(200, { ok: true }) : send(502, { error: r.error });
      }
      if (authLimited("pv:" + phone, 6, 600000)) return send(429, { error: "Too many attempts. Wait a few minutes." });
      const code = String(o.code || "").replace(/\D/g, "").slice(0, 8);
      if (code.length < 4 || !(await phoneCheck(phone, code))) return send(401, { error: "That code isn’t right or has expired." });
      return done({ sub: "p:" + phone, phone });
    }
    return send(404, { error: "not found" });
  } catch (e) { console.error("auth:", e && e.message); return send(401, { error: "Sign-in failed. Try again." }); }
}
if (AUTH_ON && !process.env.SESSION_SECRET) console.log("accounts on (session secret derived from your keys)");

// ---------------- Backup AI (used when every Gemini model is out of quota or down) ----------------
// Any OpenAI-compatible service works. Easiest free one: Groq (set GROQ_API_KEY).
const BACKUPS = [];
if (process.env.GROQ_API_KEY) BACKUPS.push({ name: "Groq", base: (process.env.GROQ_BASE || "https://api.groq.com/openai/v1").replace(/\/+$/, ""), key: process.env.GROQ_API_KEY, models: process.env.GROQ_MODEL ? [process.env.GROQ_MODEL] : ["openai/gpt-oss-120b", "llama-3.3-70b-versatile", "openai/gpt-oss-20b"] });
if (process.env.BACKUP_API_KEY && process.env.BACKUP_BASE && process.env.BACKUP_MODEL) BACKUPS.push({ name: process.env.BACKUP_NAME || "Backup", base: process.env.BACKUP_BASE.replace(/\/+$/, ""), key: process.env.BACKUP_API_KEY, models: process.env.BACKUP_MODEL.split(",").map(x => x.trim()).filter(Boolean) });
function bkBuild(msgs, system) {
  const plain = msgs.slice(-20).map((m, i, a) => {
    let c = m.content;
    const n = (m.media || []).filter(x => /^image\//.test(x.mime)).length;
    if (i === a.length - 1 && n) c += "\n\n(The user also attached " + n + " image(s) or video frame(s) that you cannot see right now.)";
    return { role: m.role === "assistant" ? "assistant" : "user", content: c };
  });
  const sys = system + "\nNOTE: You are running on a backup AI right now. You cannot see images or hear audio, and live web search is not available. If the user needs those, say so briefly and offer what you can do.";
  return { plain, sys };
}
// ---- AI team: one AI drafts, the other checks and writes the final answer ----
async function backupDraft(msgs) {
  if (!BACKUPS.length) return null;
  const plain = msgs.slice(-8).map(m => ({ role: m.role === "assistant" ? "assistant" : "user", content: m.content }));
  const sys = "You are a careful, knowledgeable assistant. Write a complete, accurate draft answer to the user's latest message, in the user's language. No greeting and no sign-off. If you are unsure of something, say so.";
  for (const p of BACKUPS) {
    for (const model of p.models) {
      try {
        const r = await fetch(p.base + "/chat/completions", {
          method: "POST",
          headers: { "content-type": "application/json", Authorization: "Bearer " + p.key },
          signal: AbortSignal.timeout(+process.env.DRAFT_TIMEOUT_MS || 12000),
          body: JSON.stringify({ model, stream: false, max_tokens: 900, temperature: 0.3, messages: [{ role: "system", content: sys }, ...plain] })
        });
        if (!r.ok) { console.error("draft", p.name, model, r.status); continue; }
        const j = await r.json().catch(() => ({}));
        const text = String((j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || "").trim();
        if (text) return { text: text.slice(0, 6000), name: p.name };
      } catch (e) { console.error("draft", p.name, model, e && e.name); if (e && e.name === "TimeoutError") return null; }
    }
  }
  return null;
}
function teamApplies(msgs, mode) {
  const last = msgs[msgs.length - 1] || {};
  if ((last.media || []).length) return false;
  const text = String(last.content || "");
  if (mode === "on") return text.length >= 2;
  return text.length >= 25 && !/\b(today|tonight|latest|news|weather|score|price|stock|current|live|right now)\b/i.test(text);
}
const secondOpinion = d => "\n\nSECOND OPINION: A colleague AI drafted this answer to the user's latest message:\n\"\"\"\n" + d + "\n\"\"\"\nCheck it for mistakes and gaps (use your own knowledge and tools if needed), then write the best final answer in your own voice and persona. Keep what is right and fix what is wrong. Never mention the draft or a colleague.";
function sendText(res, via, text) {
  res.writeHead(200, { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store", "X-Accel-Buffering": "no" });
  res.write(JSON.stringify({ via }) + "\n"); res.write(JSON.stringify({ t: text }) + "\n"); res.write(JSON.stringify({ done: true }) + "\n"); res.end();
}
async function streamBackup(msgs, system, res) {
  if (!BACKUPS.length) return false;
  const last = msgs[msgs.length - 1] || {};
  let closed = false;
  res.on("close", () => { closed = true; });
  const head = () => res.writeHead(200, { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store", "X-Accel-Buffering": "no" });
  if ((last.media || []).some(x => /^audio\//.test(x.mime))) {   // a text-only backup cannot listen, so say so instead of guessing
    head(); res.write(JSON.stringify({ via: "Backup AI" }) + "\n");
    res.write(JSON.stringify({ t: "My main mind is out of free quota for now, and my backup can’t listen to voice messages. Type it instead, or try again after the limit resets." }) + "\n");
    res.write(JSON.stringify({ done: true }) + "\n"); res.end(); return true;
  }
  const { plain, sys } = bkBuild(msgs, system);
  for (const p of BACKUPS) {
    for (const model of p.models) {
      let r;
      try {
        r = await fetch(p.base + "/chat/completions", {
          method: "POST",
          headers: { "content-type": "application/json", Authorization: "Bearer " + p.key },
          signal: AbortSignal.timeout(60000),
          body: JSON.stringify({ model, stream: true, max_tokens: 1500, messages: [{ role: "system", content: sys }, ...plain] })
        });
      } catch (e) { console.error("backup", p.name, model, e && e.name); continue; }
      if (!r.ok) { const d = await r.json().catch(() => ({})); console.error("backup", p.name, model, r.status, d.error && d.error.message); continue; }
      head(); res.write(JSON.stringify({ via: p.name }) + "\n");
      let buf = "", sent = false;
      try {
        for await (const chunk of r.body) {
          if (closed) break;
          buf += Buffer.from(chunk).toString("utf8");
          let i;
          while ((i = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
            if (!line.startsWith("data:")) continue;
            const d = line.slice(5).trim();
            if (d === "[DONE]") continue;
            let j; try { j = JSON.parse(d); } catch (e) { continue; }
            const text = j.choices && j.choices[0] && j.choices[0].delta && j.choices[0].delta.content;
            if (text) { res.write(JSON.stringify({ t: text }) + "\n"); sent = true; }
          }
        }
      } catch (e) { console.error("backup stream", p.name, e && e.message); res.write(JSON.stringify({ error: "the connection to the backup AI dropped" }) + "\n"); }
      if (!sent && !closed) res.write(JSON.stringify({ t: "I couldn’t produce an answer to that. Try rephrasing." }) + "\n");
      res.write(JSON.stringify({ done: true }) + "\n"); res.end();
      return true;
    }
  }
  return false;
}

http.createServer(async (req, res) => {
  const send = (code, obj) => { res.writeHead(code, { "Content-Type": "application/json", "X-Content-Type-Options": "nosniff" }); res.end(JSON.stringify(obj)); };
  const url = req.url.split("?")[0];
  if (req.method === "GET" && url === "/face.jpg") {
    if (!authz(req)) return send(401, { error: "unauthorized" });
    return fs.readFile(path.join(__dirname, "face.jpg"), (err, data) => {
      if (err) return send(404, { error: "missing file" });
      res.writeHead(200, { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400" });
      res.end(data);
    });
  }
  if (req.method === "GET" && url === "/ping") { const w = authz(req); return send(200, { ok: true, auth: !!w, build: build(), user: w && w.sub && w.sub !== "owner" && w.sub !== "anon" ? { name: w.name, email: w.email, phone: w.phone } : null }); }
  if (req.method === "GET" && url === "/auth/config") return send(200, { required: AUTH_ON, google: GOOGLE_ID || null, phone: !!PHONE_MODE, code: !!TOKEN, closed: CLOSED, backup: BACKUPS.map(b => b.name) });
  if (req.method === "GET" && FILES[url]) {
    const [f, type] = FILES[url];
    return fs.readFile(path.join(__dirname, f), (err, data) => {
      if (err) return send(404, { error: "missing file" });
      const body = url === "/" ? Buffer.from(data.toString("utf8").replace("</head>", '<meta name="build" content="' + hash(data) + '">\n</head>')) : data;
      res.writeHead(200, { "X-Content-Type-Options": "nosniff", "Content-Type": type, "Cache-Control": "no-cache" });
      res.end(body);
    });
  }
  const ip = (req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
  if (req.method === "POST" && url.startsWith("/auth/")) return handleAuth(req, res, url, send, ip);
  if (req.method !== "POST" || (url !== "/chat" && url !== "/speak")) return send(404, { error: "not found" });
  const who = authz(req);
  if (!who) return send(401, { error: "unauthorized" });
  if (url === "/chat" && who.sub !== "owner" && who.sub !== "anon" && overCap(who.sub)) return send(429, { error: "Daily limit reached for your account. It resets at midnight UTC." });
  if (limited(ip)) return send(429, { error: "rate limited" });

  let body = "";
  for await (const c of req) { body += c; if (body.length > 15000000) return send(413, { error: "too large" }); }
  if (url === "/speak") {
    try {
      const o = JSON.parse(body);
      const text = String(o.text || "").slice(0, 900);
      if (!text.trim()) return send(400, { error: "no text" });
      const out = await speak(text, o.voice);
      if (out.status !== 200) return send(502, { error: out.error });
      res.writeHead(200, { "Content-Type": "audio/wav", "Cache-Control": "no-store" });
      return res.end(out.audio);
    } catch (e) { console.error(e); return send(500, { error: "server error: " + String((e && e.message) || e).slice(0, 80) }); }
  }
  try {
    const o2 = JSON.parse(body);
    let msgs = (o2.messages || []).slice(-20).map(m => ({
      role: m.role === "assistant" ? "assistant" : "user",
      content: String(m.content).slice(0, 8000),
      media: Array.isArray(m.media) ? m.media.filter(x => x && OK.includes(x.mime) && typeof x.data === "string").slice(0, 24) : []
    }));
    while (msgs.length && msgs[0].role !== "user") msgs.shift();
    if (!msgs.length) return send(400, { error: "no messages" });
    const now = String(o2.now || "").slice(0, 80);
    const mem = Array.isArray(o2.mem) ? o2.mem.slice(0, 30).map(x => String(x).replace(/\s+/g, " ").slice(0, 200)) : [];
    const notes = Array.isArray(o2.notes) ? o2.notes.slice(0, 40).map(x => String(x).replace(/\s+/g, " ").slice(0, 100)) : [];
    if (o2.stream) {
      const system = sysText(o2.persona, now, mem, notes, cleanProfile(o2.profile));
      const tmode = o2.team === "off" ? "off" : o2.team === "on" ? "on" : "auto";
      const draft = BACKUPS.length && tmode !== "off" && teamApplies(msgs, tmode) ? await backupDraft(msgs) : null;
      const bad = await streamGemini(msgs, draft ? system + secondOpinion(draft.text) : system, res, !!o2.search, draft ? [{ via: "Team · " + draft.name + " drafted, Gemini checked" }, { draft: draft.text.slice(0, 4000) }] : null);
      if (bad) {
        if (draft) return sendText(res, draft.name, draft.text);
        if (await streamBackup(msgs, system, res)) return;
        return send(bad.status === 429 ? 429 : 502, { error: bad.error });
      }
      return;
    }
    const out = await askGemini(msgs, now, o2.persona, mem);
    if (out.status !== 200) return send(out.status === 429 ? 429 : 502, { error: out.error });
    send(200, { text: out.text });
  } catch (e) { console.error(e); send(500, { error: "server error" }); }
}).listen(PORT, () => console.log("ULTRON running on port " + PORT));
