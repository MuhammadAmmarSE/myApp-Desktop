// A Redline server for the desktop tests: the real myapp-backend (from REDLINE_BACKEND_DIR, by
// default ../myapp-backend) on a test database, with stand-ins for DeepSeek and ElevenLabs, so
// nothing leaves this machine. It answers Capture with a fixed set of things to save, and the assistant with a
// short script: a harmless command, then one that needs your yes, then an answer (or, asked to
// tell "my website session" something, sends it to that saved Claude session). Anything heard
// through the (fake) microphone is written down as "Read me something short".
//   TEST_DB_USER=... TEST_DB_PASSWORD=... node test/e2e/server.js [port] [--seed] [--keep]
// The test database (its name must contain "test") is emptied every time it starts, unless
// --keep is given (a restart in the middle of a test: same database, same account).
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");

const dbName = process.env.TEST_DB_NAME || "redline_desktop_test";
if (!/test/.test(dbName)) {
  console.error("TEST_DB_NAME must contain 'test' (it is emptied).");
  process.exit(1);
}
const backend = path.resolve(process.env.REDLINE_BACKEND_DIR || path.join(__dirname, "../../../myapp-backend"));
const args = process.argv.slice(2);
const port = Number(args.find((a) => /^\d+$/.test(a)) || process.env.PORT || 4100);
// --seed fills the account with sample records (test/e2e/seed.js)
const seed = args.includes("--seed") || process.env.REDLINE_E2E_SEED === "1";
const keep = args.includes("--keep");
const work = fs.mkdtempSync(path.join(os.tmpdir(), "redline-e2e-"));
const github = require(path.join(backend, "test", "fixtures", "github.js"));
Object.assign(process.env, {
  REDLINE_DB_HOST: process.env.TEST_DB_HOST || "127.0.0.1",
  REDLINE_DB_USER: process.env.TEST_DB_USER || "redline",
  REDLINE_DB_PASSWORD: process.env.TEST_DB_PASSWORD || "redline-test-pw",
  REDLINE_DB_NAME: dbName,
  DEEPSEEK_API_KEY: "test-key",
  DEEPSEEK_MODEL: "text-model",
  DEEPSEEK_VISION_MODEL: "vision-model",
  REDLINE_OPERATOR: "on",
  REDLINE_WORKDIR: work,
  REDLINE_UPLOADS_DIR: path.join(work, "uploads"),
  REDLINE_PUBLIC_IP: "203.0.113.7",
  ELEVENLABS_API_KEY: "stand-in-eleven-key",
  // Claude Code's command line: the backend's stand-in (it says a message was delivered, and a few
  // seconds later reports back to the address the message gave, as Claude is asked to)
  CLAUDE_BIN: path.join(backend, "test", "fixtures", "bin", "claude"),
  FAKE_CLAUDE_LOG: path.join(work, "claude.log"),
  FAKE_CLAUDE_REPORT: "done",
  FAKE_CLAUDE_REPORT_MS: "6000",
  // the shop session's turns, for the to and fro (written below)
  FAKE_CLAUDE_PLAN: path.join(work, "claude-plan.json"),
  // where Claude reports back to (on a real server, its public https address)
  REDLINE_PUBLIC_URL: `http://127.0.0.1:${port}`,
  // GitHub: the backend's stand-in (o/shop with pull requests 7 and 8; merges go to github.log)
  GITHUB_TOKEN: github.TOKEN,
  // no websites are set up on this machine
  REDLINE_NGINX_DIR: path.join(work, "nginx"),
});

fs.writeFileSync(
  process.env.FAKE_CLAUDE_PLAN,
  JSON.stringify({
    session_01ShopAbcd: [
      { expect: "checkout page", reports: [{ status: "needs_you", summary: "Checkout is built and the tests pass. May I push it to main?", after_ms: 1500 }] },
      { expect: "^Yes, push it to main\\.$", reports: [{ status: "needs_you", summary: "Pushed to main. May I delete the old branch feature/cart?", after_ms: 1500 }] },
      { expect: "open a pull request", reports: [{ status: "done", summary: "Kept feature/cart and opened a pull request for the cleanup.", pull_request: "https://github.com/example/shop/pull/12", after_ms: 1500 }] },
    ],
  })
);

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const day = (n) => iso(new Date(Date.now() + n * 86400000));

// ---- DeepSeek stand-in
const call = (name, args) => ({ id: `c${Math.random().toString(36).slice(2, 8)}`, type: "function", function: { name, arguments: JSON.stringify(args) } });
function operatorTurn(body) {
  const msgs = body.messages || [];
  const steps = msgs.filter((m) => m.role === "assistant").length;
  const first = (msgs.find((m) => m.role === "user") || {}).content;
  const text = Array.isArray(first) ? first.map((p) => p.text || "").join(" ") : String(first || "");
  // a file: says what's in it (the first line of its text), so the scenario knows it arrived
  const file = /\[File “([^”]+)”[^\n]*\n"""\n([^\n]*)/.exec(text);
  if (file) return { content: `I read ${file[1]}. It says: ${file[2]}` };
  if (/photo/i.test(text) || Array.isArray(first)) return { content: "I can see the photo you sent." };
  // a sign-in address far longer than the chat is wide, in a sentence and as a markdown link
  if (/long link/i.test(text)) {
    const url = `https://accounts.example.com/o/oauth2/auth?response_type=code&client_id=${"0123456789abcdef".repeat(14)}&redirect_uri=https%3A%2F%2Fsdk.example.com%2Fauthcode.html&scope=${"openid+email+profile+".repeat(10)}`;
    return { content: `Open this, approve, and send me the code it shows: ${url} Then I'll finish it.\n\nOr [the same link](${url}), and a word that never breaks: ${"x".repeat(240)}` };
  }
  // "send me December as files": a CSV it writes, a picture in the chat's folder (a command would
  // have made it), a file already in the work folder, which asks first, and one that never goes
  if (/^send me .* as files/i.test(text)) {
    if (steps === 0) {
      const out = /into this chat's folder, (\S+), then/.exec(String(msgs[0].content))[1];
      fs.mkdirSync(out, { recursive: true });
      fs.copyFileSync(path.join(__dirname, "../../resources/icon.png"), path.join(out, "chart.png"));
      fs.writeFileSync(path.join(process.env.REDLINE_WORKDIR, "shop-sales.csv"), "day,total\n1,500\n");
      fs.writeFileSync(path.join(process.env.REDLINE_WORKDIR, ".env"), "SHOP_KEY=not-a-real-one\n");
      return { tool_calls: [call("send_file", { name: "december-spending.csv", content: "category,total\nFuel,9000\nGroceries,21500\n" }), call("send_file", { path: path.join(out, "chart.png") }), call("send_file", { path: ".env" }), call("send_file", { path: "shop-sales.csv", why: "you asked for the shop's own sales" })] };
    }
    return { content: "December's spending, its chart and the shop's sales are here." };
  }
  // "remind me to …": a nudge for a minute ago, so it's waiting on Today straight away
  if (/^remind me to /i.test(text)) {
    if (steps === 0) {
      const t = new Date(Date.now() - 60000);
      const pad = (x) => String(x).padStart(2, "0");
      const what = text.replace(/^remind me to /i, "").replace(/^\w/, (c) => c.toUpperCase());
      return { tool_calls: [call("propose_changes", { why: "So it comes up when it should", changes: [{ op: "create", kind: "nudge", data: { text: what, kind: "reminder", date: `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`, time: `${pad(t.getHours())}:${pad(t.getMinutes())}`, priority: "high", reason: "You asked me to remind you." } }] })] };
    }
    return { content: "Okay, I'll bring it up." };
  }
  // what the fake microphone "said" (the ElevenLabs stand-in writes it down as this)
  if (/read me something short/i.test(text)) return { content: "Here is something short: the kettle is on." };
  // what the newest message is: a note from the app about Claude's reports, or a tool's result
  const newest = msgs[msgs.length - 1] || {};
  const note = newest.role === "user" && /^\(From the app, not typed by the owner\) Reports from/.test(String(newest.content || "")) ? newest.content : "";
  const result = newest.role === "tool" ? String(newest.content || "") : "";
  // "tell my website session to …": sends it to the saved Claude session called website; its
  // report wakes the chat, which says so
  if (/website session/i.test(text)) {
    if (steps === 0) return { tool_calls: [call("claude_send", { session: "website", message: "Add a contact page to the site, then commit and push." })] };
    if (/“website” finished/.test(note)) return { content: "Claude finished: the contact page is in pull request 7." };
    return { content: "Sent it to your website session. Claude's answer will be in the session." };
  }
  // "have my shop session …": the to and fro. Claude asks to push (it drafts yes: you approve), asks
  // to delete a branch (it drafts yes: you say no and what instead, so it drafts that), then finishes
  if (/shop session/i.test(text)) {
    if (steps === 0) return { tool_calls: [call("claude_send", { session: "shop", message: "In o/shop build the checkout page, run the tests, and push to main when they pass." })] };
    if (result && /"not_done":true/.test(result) && /open a pull request/.test(result))
      return { tool_calls: [call("claude_send", { session: "shop", message: "Don't delete feature/cart; open a pull request for the cleanup instead.", why: "You said to keep the branch and open a pull request." })] };
    if (result && /"answered":true/.test(result)) return { content: "Told Claude." };
    if (/May I push it to main\?/.test(note)) return { tool_calls: [call("claude_send", { session: "shop", message: "Yes, push it to main.", why: "You asked for checkout to go to main once the tests pass." })] };
    if (/May I delete the old branch/.test(note)) return { tool_calls: [call("claude_send", { session: "shop", message: "Yes, delete feature/cart." })] };
    if (/“shop” finished/.test(note)) return { content: "Claude kept feature/cart and opened pull request 12." };
    return { content: "Sent it to your shop session; it will report back here." };
  }
  // "put pull request 7 live": looks at what runs where, then asks to merge it (the card shows what's
  // in it); told no, it leaves it
  const pr = /pull request (\d+) live/i.exec(text);
  if (pr) {
    if (steps === 0) return { tool_calls: [call("project_map", {})] };
    if (steps === 1) return { tool_calls: [call("github", { method: "PUT", path: `/repos/o/shop/pulls/${pr[1]}/merge`, body: { merge_method: "squash" }, why: "you asked for it to go live" })] };
    return { content: /"merged":\s*true/.test(result) ? `Pull request ${pr[1]} is merged.` : `I left pull request ${pr[1]} as it is.` };
  }
  // your records: looks up "my brother", then proposes his shoe size and a to-do to save
  if (/brother/i.test(text)) {
    if (steps === 0) return { tool_calls: [call("find_records", { query: "sibling", kinds: ["person"] })] };
    if (steps === 1) {
      const him = JSON.parse([...msgs].reverse().find((m) => m.role === "tool").content).records[0];
      return {
        tool_calls: [
          call("propose_changes", {
            why: `${him.data.name}'s shoe size, and a call`,
            changes: [
              { op: "update", id: him.id, set: { details: (him.data.details || []).concat([{ label: "Shoe size", value: "42" }]) } },
              { op: "create", kind: "todo", data: { title: `Call ${him.data.name}`, due: day(0) } },
            ],
          }),
        ],
      };
    }
    return { content: "Your brother is Jamie. His shoe size and a to-do are on a card for you to save." };
  }
  if (steps === 0) return { content: "Checking first.", tool_calls: [call("run_command", { command: "echo all-good", why: "look before changing anything" })] };
  if (steps === 1) return { tool_calls: [call("run_command", { command: `rm -f ${path.join(work, "scratch.txt")}`, why: "tidy up the scratch file" })] };
  const last = [...msgs].reverse().find((m) => m.role === "tool");
  const said = String((last && last.content) || "");
  return { content: /said no/i.test(said) ? "Understood, I left it as it is." : "Done. **Everything** is tidy:\n\n- checked the server\n- removed the scratch file" };
}
function captureTurn(body) {
  const user = (body.messages || []).filter((m) => m.role === "user").pop();
  const text = String((user && user.content) || "");
  if (/what can you do/i.test(text)) return { summary: "", reply: "I keep your to-dos, lists, plans, money and dates.", assistant: false, actions: [] };
  // "doodh aur anday", said out loud: read back with a question; "aur chai bhi" said about it adds tea
  const sys = String((body.messages && body.messages[0] && body.messages[0].content) || "");
  if (/They said this out loud/.test(sys) && /doodh aur anday/i.test(text)) {
    const tea = /aur chai bhi/.test(text);
    return {
      summary: tea ? "Doodh, anday aur chai aaj ki list mein." : "Doodh aur anday aaj ki list mein.",
      speak: tea ? "Doodh, anday aur chai, aaj ki list mein. Save kar doon?" : "Doodh aur anday, aaj ki list mein. Save kar doon?",
      speak_done: "Ho gaya.",
      actions: ["Doodh", "Anday"].concat(tea ? ["Chai"] : []).map((name) => ({ type: "item", name, list: "grocery", mode: "store", today: true })),
    };
  }
  // "Mother gave me 5000 for groceries: atta and eggs": her money, with what to buy with it
  const given = text.match(/(\w+) gave me (\d+) for (\w+)(?::\s*(.+))?/i);
  if (given)
    return {
      summary: `${given[1]}'s money for ${given[3]}.`,
      actions: [
        { type: "fund", from: given[1], amount: Number(given[2]), purpose: given[3][0].toUpperCase() + given[3].slice(1) },
        ...String(given[4] || "")
          .split(/,| and /)
          .map((x) => x.trim())
          .filter(Boolean)
          .map((name) => ({ type: "item", name: name[0].toUpperCase() + name.slice(1), list: "grocery", mode: "store", today: true, from_fund: "new" })),
      ],
    };
  // "loan installment …": spending out of the Loan pot, money moved into it, and a new pot (the pots'
  // ids are in what the app sent, as the real AI sees them)
  if (/installment/i.test(text)) {
    const sys = String((body.messages && body.messages[0] && body.messages[0].content) || "");
    const potId = (name) => (sys.match(new RegExp(`id ([\\w-]+) = ${name} \\(`)) || [])[1];
    return {
      summary: "The loan installment from the Loan pot, 5,000 moved into it, and a pot for the wedding.",
      actions: [
        { type: "money", money_type: "expense", amount: 20000, category: "Loans & debt", note: "Loan installment", date: day(0), pot: potId("Loan") },
        { type: "pot_move", from: potId("Personal"), to: potId("Loan"), amount: 5000, date: day(0) },
        { type: "pot", name: "Wedding", pot_type: "save", target: 500000, rule: { kind: "percent", value: 10 } },
      ],
    };
  }
  // "lent Ali 20000 and took 10000 from Abu": a loan, and a step on the money Abu keeps (its id is
  // in what the app sent)
  if (/lent \w+ \d+/i.test(text)) {
    const sys = String((body.messages && body.messages[0] && body.messages[0].content) || "");
    const lent = text.match(/lent (\w+) (\d+)/i);
    const took = text.match(/took (\d+) from (\w+)/i);
    const owedId = (who) => (sys.match(new RegExp(`id ([\\w-]+) = ${who} keeps`)) || [])[1];
    return {
      summary: "A loan, and some of your money back.",
      actions: [{ type: "owed", owed_type: "loan", who: lent[1], amount: Number(lent[2]), date: day(0) }].concat(took ? [{ type: "owed_move", owed: owedId(took[2]), move: "back", amount: Number(took[1]), date: day(0) }] : []),
    };
  }
  // something you already have, changed or deleted: "spent 1500 on a Claude top-up" saves it;
  // "… make that 2000" changes it and "delete the Claude top-up" deletes it (its id is in what the
  // app sent, as the real AI sees it)
  const savedId = (title) => (sys.match(new RegExp(`id ([\\w-]+): Money · ${title}`)) || [])[1];
  if (/spent 1500 on a claude top-up/i.test(text)) return { summary: "Your Claude top-up.", actions: [{ type: "money", money_type: "expense", amount: 1500, category: "Bills", note: "Claude top-up", date: day(0) }] };
  if (/make that 2000/i.test(text)) return { summary: "The Claude top-up, 2,000 instead of 1,500.", actions: [{ type: "change", id: savedId("Claude top-up"), set: { amount: "2,000" } }] };
  if (/delete the claude top-up/i.test(text)) return { summary: "The Claude top-up, deleted.", actions: [{ type: "remove", id: savedId("Claude top-up") }] };
  // "Hina from work …": someone new, something to remember about her, practice, a payment and a plan
  // with her (the interest's and the project's ids are in what the app sent; the summary says the
  // time zone and the memories it was told); "Hina again" says some of it over
  const named = (name) => (sys.match(new RegExp(`id ([\\w-]+) = ${name}\\b`)) || [])[1];
  const hina = { type: "person", name: "Hina Shah", relation: "work", phone: "0301 2223334" };
  const beef = { type: "memory", text: "Hina doesn't eat beef", memory_type: "preference", person: "Hina Shah" };
  if (/hina from work/i.test(text))
    return {
      summary: `Zone ${(sys.match(/local time, ([\w/+-]+)\)/) || [])[1]}.`,
      actions: [
        beef,
        hina,
        { type: "practice", interest: named("Guitar"), minutes: 30, date: day(0) },
        { type: "practice", interest: "Pottery", minutes: 45, date: day(0) },
        { type: "work", project: named("Traders website"), work_type: "payment", amount: 25000, note: "milestone 2", date: day(0) },
        { type: "event", title: "Dinner with Hina", date: day(2), time: "20:00", person: "Hina Shah" },
      ],
    };
  if (/hina again/i.test(text)) return { summary: "Hina in People, and what she doesn't eat.", actions: [hina, beef] };
  if (/hina's number/i.test(text)) return { summary: "Hina's new number.", actions: [Object.assign({}, hina, { phone: "0345 9998887" })] };
  if (/various load/i.test(text)) return { summary: "What you paid.", actions: [{ type: "money", money_type: "expense", amount: 30000, category: "Other", note: "Paid to various load", date: day(0) }] };
  return {
    summary: "Two things to buy today, a reminder and what you paid.",
    actions: [
      { type: "item", name: "Milk", list: "grocery", mode: "store", today: true },
      { type: "item", name: "Bread", list: "grocery", mode: "store", today: true },
      { type: "reminder", text: "Call the bank", date: day(1), time: "11:00" },
      { type: "money", money_type: "expense", amount: 1200, category: "Fuel", note: "Fuel", date: day(0) },
    ],
  };
}
const standIn = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const body = JSON.parse(raw || "{}");
    const message = body.tools ? Object.assign({ role: "assistant", content: null }, operatorTurn(body)) : { role: "assistant", content: JSON.stringify(captureTurn(body)) };
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ choices: [{ message, finish_reason: message.tool_calls ? "tool_calls" : "stop" }], usage: { total_tokens: 100 } }));
  });
});

// ElevenLabs stand-in: two voices, and a short tone for anything read aloud; what was read, in
// which voice, goes to voice.log in the work folder for the tests to check
const TONE = fs.readFileSync(path.join(__dirname, "tone.mp3"));
const eleven = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const json = (o) => res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(o));
    if (req.headers["xi-api-key"] !== "stand-in-eleven-key") return res.writeHead(401, { "Content-Type": "application/json" }).end(JSON.stringify({ detail: { code: "invalid_api_key", message: "no" } }));
    if (req.url.startsWith("/v2/voices"))
      return json({
        voices: [
          { voice_id: "VoiceCalmCalmCalm001", name: "Calm one", category: "premade", labels: { gender: "female", accent: "british" }, preview_url: "" },
          { voice_id: "VoiceWarmWarmWarm002", name: "Warm one", category: "premade", labels: { gender: "male", accent: "american" }, preview_url: "" },
        ],
        has_more: false,
      });
    if (req.url.startsWith("/v1/user/subscription")) return json({ tier: "starter", character_count: 1200, character_limit: 30000 });
    // listening: whatever was recorded is "Read me something short"; what came, and as what, is logged
    if (req.url.startsWith("/v1/speech-to-text")) {
      const body = Buffer.concat(chunks);
      const type = (/Content-Type: (audio\/[\w.+-]+)/.exec(body.toString("latin1")) || [])[1] || "?";
      fs.appendFileSync(path.join(work, "voice.log"), `listen ${type} ${body.length}\n`);
      // a scenario can say what's "heard" next, one line each time (says.txt in the work folder)
      const says = path.join(work, "says.txt");
      let text = "Read me something short";
      if (fs.existsSync(says)) {
        const lines = fs.readFileSync(says, "utf8").split("\n").filter(Boolean);
        if (lines.length) {
          text = lines.shift();
          fs.writeFileSync(says, lines.join("\n"));
        }
      }
      return json({ text, language_code: "eng", audio_duration_secs: 2.4 });
    }
    const m = /^\/v1\/text-to-speech\/([^/?]+)/.exec(req.url);
    if (m) {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
      fs.appendFileSync(path.join(work, "voice.log"), `speak ${m[1]} ${body.text}\n`);
      return res.writeHead(200, { "Content-Type": "audio/mpeg" }).end(TONE);
    }
    res.writeHead(404).end();
  });
});

(async () => {
  await new Promise((r) => standIn.listen(0, "127.0.0.1", r));
  process.env.DEEPSEEK_BASE_URL = `http://127.0.0.1:${standIn.address().port}`;
  await new Promise((r) => eleven.listen(0, "127.0.0.1", r));
  process.env.ELEVENLABS_BASE_URL = `http://127.0.0.1:${eleven.address().port}`;
  const gh = github.createGithub({ log: path.join(work, "github.log") });
  await new Promise((r) => gh.listen(0, "127.0.0.1", r));
  process.env.GITHUB_API_URL = `http://127.0.0.1:${gh.address().port}`;
  const req = (m) => require(path.join(backend, "src", m));
  const db = req("db");
  const { hashPassword } = req("auth");
  const { createApp } = req("app");
  const pool = db.getPool();
  const now = Date.now();
  if (keep) await db.ensureSchema();
  else {
    const [tables] = await pool.query("SHOW TABLES");
    for (const t of tables.map((r) => Object.values(r)[0])) await pool.query(`DROP TABLE IF EXISTS \`${t}\``);
    await db.ensureSchema();
  }
  const [made] = keep ? [{ insertId: 0 }] : await pool.query("INSERT INTO users (email, name, password_hash, created_at) VALUES (?, ?, ?, ?)", ["me@example.com", "Sam Example", await hashPassword("correct horse battery"), now]);
  if (seed && !keep) {
    const r = await req("sync").push(made.insertId, require("./seed").seedRecords(now), "seed");
    if (r.rejected.length) throw new Error(`seed rejected: ${JSON.stringify(r.rejected[0])}`);
  }
  const server = createApp().listen(port, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  fs.writeFileSync(path.join(work, "scratch.txt"), "x");
  console.log(`WORKDIR ${work}`);
  console.log(`READY http://127.0.0.1:${port}/api`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
process.on("SIGTERM", () => process.exit(0));
