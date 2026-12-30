// CetiMind's current reply for the speech-bubble widget, sent over WebSocket (lib/live.js).
// Follows CetiMind's /events (MiraCeti apps/cetimind, app/chat_wire.py) only while a widget is connected.
// Only the reply leaves this file: no user lines, tool results, memory, or error text.

const BASE = (process.env.CETIMIND_URL || "http://127.0.0.1:56773").replace(/\/+$/, "");
const RETRY_MS = 3000;
const LOAD_TIMEOUT_MS = 10000;

// phase: idle | thinking | writing | done | stopped. speaking: MiraSpeak has lines of this turn left to say.
const IDLE = { turn: "", phase: "idle", text: "", sensitive: false, speaking: false };

const clients = new Map(); // client -> whether it may have sensitive replies
let state = { online: false, name: "", ...IDLE };
let speakingTurn = null;
let replyId = 0; // record id of the shown reply, to match a later "sensitive" mark
let upstream = null; // AbortController of the running connection
let stopTimer = null;

const view = (showSensitive) => (state.sensitive && !showSensitive ? { ...state, text: "" } : state);

function set(change) {
  const next = { ...state, ...change };
  next.speaking = !!next.turn && next.turn === speakingTurn;
  if (Object.keys(next).every((k) => next[k] === state[k])) return;
  state = next;
  for (const [client, showSensitive] of clients) client.send(view(showSensitive));
}

const startTurn = (change) => { replyId = 0; set({ ...IDLE, ...change }); };

function apply({ type, data }) {
  if (type === "persona") return set({ name: data.name ?? "" });
  if (data?.thread !== "chat") return;
  const current = data.turn === state.turn;
  switch (type) {
    case "turn":
      if (data.state === "running") {
        // A reminder or an outing may end without a reply, so only a typed turn shows the dots.
        if (data.source === "user") startTurn({ turn: data.turn, phase: "thinking" });
      } else if (current && (state.phase === "thinking" || state.phase === "writing")) {
        set({ phase: data.state === "done" ? "done" : "stopped" });
      }
      return;
    case "reply_text":
    case "reply": {
      const change = {
        turn: data.turn, text: data.text ?? "", sensitive: !!data.sensitive,
        phase: type === "reply" ? "done" : "writing",
      };
      return current ? set(change) : startTurn(change);
    }
    case "follow_up": // a second line after a tool ran
      if (!current) startTurn({ turn: data.turn });
      replyId = data.reply_id;
      return set({
        phase: "done",
        text: [state.text, data.text].filter(Boolean).join("\n\n"),
        sensitive: state.sensitive || !!data.sensitive,
      });
    case "done":
      if (current) replyId = data.reply_id;
      return;
    case "failed":
      if (current) set({ phase: "stopped" });
      return;
    case "speech":
      speakingTurn = data.turn;
      return set({});
    case "sensitive":
      if (replyId && data.id === replyId) set({ sensitive: !!data.sensitive });
  }
}

// Event ids start again when CetiMind restarts, so every connection loads /chat first.
async function follow(signal) {
  const res = await fetch(`${BASE}/chat`, { signal: AbortSignal.any([signal, AbortSignal.timeout(LOAD_TIMEOUT_MS)]) });
  if (!res.ok) throw new Error(`/chat answered ${res.status}`);
  const chat = await res.json();
  speakingTurn = chat.speaking;
  const run = chat.running;
  const shown = run && (run.text || run.source === "user");
  startTurn({
    online: true,
    name: chat.persona_name ?? "",
    ...(shown && { turn: run.turn, text: run.text, sensitive: !!run.sensitive, phase: run.text ? "writing" : "thinking" }),
  });

  const events = await fetch(`${BASE}/events?after=${chat.last_event_id}`, { signal });
  if (!events.ok) throw new Error(`/events answered ${events.status}`);
  let buf = "";
  const utf8 = new TextDecoder();
  for await (const chunk of events.body) {
    buf += utf8.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const row = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (row.startsWith("data: ")) apply(JSON.parse(row.slice(6)));
    }
  }
}

async function run() {
  if (upstream) return;
  const mine = upstream = new AbortController();
  let logged = "";
  while (!mine.signal.aborted) {
    let why = "the stream ended";
    try {
      await follow(mine.signal);
    } catch (e) {
      why = e.cause?.code ?? e.message;
    }
    if (mine.signal.aborted) return;
    if (state.online) logged = "";
    if (why !== logged) console.log(`speech-bubble: no CetiMind at ${BASE} (${why}), retrying`);
    logged = why;
    speakingTurn = null;
    startTurn({ online: false });
    await new Promise((r) => setTimeout(r, RETRY_MS));
  }
}

export function cetimindStream(client, params) {
  const showSensitive = params.get("sensitive") === "show";
  client.send(view(showSensitive));
  clients.set(client, showSensitive);
  clearTimeout(stopTimer);
  run();
  client.onClose(() => {
    clients.delete(client);
    if (clients.size) return;
    clearTimeout(stopTimer);
    stopTimer = setTimeout(() => {
      upstream?.abort();
      upstream = null;
      speakingTurn = null;
      startTurn({ online: false });
    }, 3000);
  });
}
