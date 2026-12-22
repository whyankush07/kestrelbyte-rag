const $ = (id) => document.getElementById(id);
const chat = $("chat");
const empty = $("empty");

const EXAMPLES = [
  "How many leave days can I carry over?",
  "What's happening in the incidents channel?",
  "Which Jira issues are open for OPS?",
  "Create a Jira bug: dashboards load slowly in the EU region",
  "Look up our refund policy and post a short summary in #ask-finance",
];
const ROUTES = {
  doc_question: ["Company documents", "The answer should be in the handbook"],
  tool_task: ["Slack and Jira", "This needs live information or an action"],
  out_of_scope: ["Not about Kestrelbyte", "Nothing was searched"],
  blocked: ["Blocked", "Tries to change how the assistant works"],
};
const FIELDS = { channel: "Channel", text: "Text", project: "Project", type: "Type", summary: "Title", description: "Description", priority: "Priority", key: "Issue" };

const ORDER = ["channel", "project", "key", "type", "summary", "priority", "description", "text"];

let session = null;
let busy = false;

const PROBLEMS = {
  expired: "That sign-in took too long. Try again.",
  unverified: "Your account has no verified email address.",
  no_access: "Your account doesn't have access. Ask an administrator to add you to config/access.yaml.",
  failed: "Sign-in didn't work. Try again.",
};

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null));
  return node;
}

// ---------------------------------------------------------------- text

/** Bold, code and [1] citations. Everything goes in as text, never as HTML. */
function inline(text, openSource) {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[\d,\s]+\])/).filter(Boolean).flatMap((part) => {
    if (/^\*\*.+\*\*$/.test(part)) return [el("strong", {}, part.slice(2, -2))];
    if (/^`.+`$/.test(part)) return [el("code", {}, part.slice(1, -1))];
    if (/^\[[\d,\s]+\]$/.test(part)) {
      return part.match(/\d+/g).map((n) =>
        el("button", { type: "button", className: "cite", ariaLabel: `Show source ${n}`, onclick: () => openSource(n) }, n));
    }
    return [part];
  });
}

function formatted(text, openSource) {
  const out = [];
  let list = null;
  for (const line of text.split("\n")) {
    const item = /^\s*(?:[-*•]|\d+\.)\s+(.*)$/.exec(line);
    if (item) {
      if (!list) out.push((list = el("ul")));
      list.append(el("li", {}, ...inline(item[1], openSource)));
    } else {
      list = null;
      if (line.trim()) out.push(el("p", {}, ...inline(line.replace(/^#+\s+/, ""), openSource)));
    }
  }
  return out;
}

// ---------------------------------------------------------------- one turn

function createTurn(question) {
  const trail = el("ol", { className: "trail", ariaLabel: "How this was handled" });
  const reply = el("div", { className: "reply" });
  chat.append(el("article", { className: "turn" }, el("p", { className: "asked" }, question), reply, trail));
  const steps = new Map();

  function step(id, title, detail, state = "done") {
    const item = steps.get(id) ?? el("li");
    if (!steps.has(id)) trail.append(item);
    steps.set(id, item);
    item.dataset.state = state;
    item.replaceChildren(el("strong", {}, title), detail ? el("span", {}, detail) : "");
  }

  function show(event) {
    if (event.type === "route") step("route", ...ROUTES[event.route], event.route === "blocked" ? "failed" : "done");
    if (event.type === "hidden") {
      step("hidden", "Private data hidden", `${Object.entries(event.hidden).map(([kind, n]) => (n > 1 ? `${kind} (${n})` : kind)).join(", ")}. Gemini doesn't see it.`);
    }
    if (event.type === "rewritten") step("rewritten", "Understood as", event.question);
    if (event.type === "tool") {
      const about = event.detail ?? String(event.args.channel ?? event.args.key ?? event.args.query ?? event.args.summary ?? event.args.text ?? event.args.project ?? "");
      step(event.id, event.title, about, event.state);
    }
    if (event.type === "approval") showApproval(event);
    if (event.type === "answer") showAnswer(event);
    if (event.type === "error") reply.append(el("p", { className: "problem" }, event.text));
    reply.scrollIntoView({ block: "nearest" });
  }

  function showAnswer({ id, text, sources, cached }) {
    if (cached) step("cached", "Answered before", "Same question, same access: no new search needed");
    const details = new Map(sources.map((s) => [String(s.number), el("details", {},
      el("summary", {}, `${s.number}. ${s.title} `, s.section ? el("span", {}, s.section) : null),
      el("pre", {}, s.text))]));
    const open = (n) => {
      const source = details.get(n);
      if (!source) return;
      source.open = true;
      source.scrollIntoView({ block: "nearest" });
    };
    reply.append(...formatted(text, open));
    if (details.size) reply.append(el("div", { className: "sources" }, ...details.values()));
    reply.append(feedback(id));
  }

  function feedback(id) {
    const bar = el("div", { className: "feedback" }, "Was this helpful?");
    const vote = async (helpful) => {
      const response = await post("/api/feedback", { session, id, helpful }).catch(() => null);
      bar.replaceChildren(response?.ok ? "Thanks, noted." : "That couldn't be saved.");
    };
    bar.append(el("button", { type: "button", className: "quiet", onclick: () => vote(true) }, "Yes"),
      el("button", { type: "button", className: "quiet", onclick: () => vote(false) }, "No"));
    return bar;
  }

  function showApproval({ id, actions, restricted }) {
    const one = actions.length === 1;
    const heading = el("h3", {}, one ? `${actions[0].title}?` : `Make these ${actions.length} changes?`);
    const warning = restricted.length
      ? el("p", {}, `This chat has read restricted documents (${restricted.join(", ")}). Check that nothing private is in the text.`) : null;
    const buttons = el("div", { className: "buttons" });
    const card = el("section", { className: "approval" }, heading, warning, ...actions.map((a) =>
      el("dl", {}, ...(one ? [] : [el("dt", {}, "Action"), el("dd", {}, a.title)]),
        ...Object.entries(a.args).sort(([x], [y]) => ORDER.indexOf(x) - ORDER.indexOf(y)).flatMap(([name, value]) => [el("dt", {}, FIELDS[name] ?? name), el("dd", {}, String(value))]))),
      buttons);
    const decide = (approved) => {
      if (busy) return;
      card.classList.add("decided");
      heading.remove();
      warning?.remove();
      buttons.remove();
      step(id, approved ? "You approved it" : "You declined it", "");
      run("/api/decision", { id, approved }, turn);
    };
    const yes = el("button", { type: "button", onclick: () => decide(true) }, one ? actions[0].title : "Make all changes");
    buttons.append(yes, el("button", { type: "button", className: "quiet", onclick: () => decide(false) }, "Don't do it"));
    step(id, "Waiting for you", "Nothing has been changed yet", "waiting");
    reply.append(card);
    turn.expire = () => {
      if (!buttons.isConnected) return;
      buttons.remove();
      heading.textContent = "Not done";
      step(id, "Not done", "You moved on");
    };
    return yes;
  }

  const turn = { show, reply, expire: () => {} };
  return turn;
}

let lastTurn = null;

const post = (url, body) => fetch(url, {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});

/** Send a request and show its events as they arrive. */
async function run(url, body, turn) {
  setBusy(true);
  const working = el("p", { className: "working" }, "Working on it");
  turn.reply.append(working);
  const slow = setTimeout(() => (working.textContent = "Still working. Gemini's free tier can make this take a minute or more."), 12_000);
  try {
    const response = await post(url, { session, ...body });
    if (!response.ok) throw new Error((await response.json()).error);
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let rest = "";
    let finished = false;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const lines = (rest + value).split("\n");
      rest = lines.pop();
      for (const line of lines) {
        const event = JSON.parse(line);
        if (["answer", "approval", "error"].includes(event.type)) {
          finished = true;
          working.remove();
        }
        if (event.type === "waiting") {
          clearTimeout(slow);
          working.textContent = `Gemini is busy. Trying again in ${event.seconds} seconds.`;
        } else turn.show(event);
      }
    }
    if (!finished) throw new Error("The connection ended early. If you approved a change, check whether it was made.");
  } catch (e) {
    turn.show({ type: "error", text: e instanceof TypeError ? "Can't reach the app. Check that it's still running in the terminal." : e.message });
  } finally {
    clearTimeout(slow);
    working.remove();
    setBusy(false);
  }
}

function setBusy(value) {
  busy = value;
  $("send").disabled = $("user").disabled = $("new").disabled = value;
  for (const b of document.querySelectorAll(".approval button")) b.disabled = value;
}

async function send(message) {
  if (busy || !message.trim() || !session) return;
  empty.remove();
  lastTurn?.expire();
  lastTurn = createTurn(message.trim());
  $("message").value = "";
  await run("/api/chat", { message: message.trim() }, lastTurn);
  $("message").focus();
}

// ---------------------------------------------------------------- start

async function newChat() {
  const response = await post("/api/session", info.signIn ? {} : { user: $("user").value });
  if (!response.ok) return location.reload();
  session = (await response.json()).session;
  lastTurn = null;
  chat.replaceChildren(empty);
  $("message").focus();
}

const info = await (await fetch("/api/info")).json();
const { testUsers, live, maxLength } = info;
$("connections").textContent = live.slack && live.jira ? "Connected to Slack and Jira"
  : live.slack ? "Slack is connected, Jira shows demo data"
  : live.jira ? "Jira is connected, Slack shows demo data"
  : "Slack and Jira show demo data";
$("message").maxLength = maxLength;
$("user").append(...testUsers.map((u) => {
  const groups = u.access.filter((a) => a !== "all").join(", ") || "general access";
  return el("option", { value: u.name }, `${u.name} (${groups}, ${u.region ?? "no region"})`);
}));
$("examples").append(...EXAMPLES.map((text) => el("li", {}, el("button", { type: "button", onclick: () => send(text) }, text))));

$("form").addEventListener("submit", (e) => { e.preventDefault(); send($("message").value); });
$("message").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(e.target.value); }
});
$("user").addEventListener("change", newChat);
$("new").addEventListener("click", newChat);
$("logout").addEventListener("click", async () => {
  await post("/api/logout", {});
  location.reload();
});

const problem = PROBLEMS[new URLSearchParams(location.search).get("problem")];
if (problem) {
  $("problem").textContent = problem;
  $("problem").hidden = false;
  history.replaceState(null, "", "/");
}
$("who").hidden = info.signIn;
if (info.signIn && !info.user) {
  $("login").hidden = false;
  $("examples").hidden = $("form").hidden = $("new").hidden = true;
} else {
  $("me").hidden = $("logout").hidden = !info.signIn;
  if (info.user) $("me").textContent = info.user.name;
  await newChat();
}
