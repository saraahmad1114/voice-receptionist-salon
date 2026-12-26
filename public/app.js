// Phone-friendly chat + browser voice (Web Speech API).
// Feature-detected: speechRecognition (input) and speechSynthesis (output).
// If either is unavailable the UI falls back to text and says so.
const chatEl = document.getElementById("chat");
const form = document.getElementById("chat-form");
const input = document.getElementById("message");
const micBtn = document.getElementById("mic");
const speakToggle = document.getElementById("speak");
const voiceNote = document.getElementById("voice-note");
let sessionId = null;
let token = null;

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const canListen = Boolean(SpeechRecognition);
const canSpeak = "speechSynthesis" in window;
voiceNote.textContent = canListen
  ? "Voice input uses your browser's speech recognition; replies are spoken with your browser's voice. Booking rules run in server code."
  : "This browser doesn't support speech recognition, so voice input is unavailable here — typing works fully. Try Chrome/Edge for voice.";

function addMessage(role, text, meta) {
  const div = document.createElement("div");
  div.className = `msg ${role}`;
  div.textContent = text;
  if (meta) {
    const span = document.createElement("span");
    span.className = "meta";
    span.textContent = meta;
    div.appendChild(span);
  }
  chatEl.appendChild(div);
  chatEl.scrollTop = chatEl.scrollHeight;
}

function speak(text) {
  if (!canSpeak || !speakToggle.checked) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "en-US";
  window.speechSynthesis.speak(utterance);
}

async function send(message) {
  if (!message.trim()) return;
  addMessage("caller", message);
  input.value = "";
  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, message }),
    });
    const data = await res.json();
    if (!res.ok) { addMessage("agent", data.error || "Something went wrong. Please try again."); return; }
    sessionId = data.sessionId;
    addMessage("agent", data.reply, `${data.action} · server reply ${data.latencyMs} ms`);
    speak(data.reply);
  } catch {
    addMessage("agent", "I couldn't reach the server. Please check your connection and try again.");
  }
}

form.addEventListener("submit", (e) => { e.preventDefault(); send(input.value); });
document.querySelectorAll("[data-say]").forEach((btn) => btn.addEventListener("click", () => send(btn.dataset.say)));

if (canListen) {
  const recognition = new SpeechRecognition();
  recognition.lang = "en-US";
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;
  micBtn.addEventListener("click", () => {
    try { recognition.start(); micBtn.classList.add("listening"); micBtn.textContent = "● Listening…"; }
    catch { /* already started */ }
  });
  recognition.addEventListener("result", (event) => {
    const transcript = event.results[0][0].transcript;
    send(transcript);
  });
  recognition.addEventListener("end", () => { micBtn.classList.remove("listening"); micBtn.textContent = "🎙 Talk"; });
  recognition.addEventListener("error", () => {
    micBtn.classList.remove("listening"); micBtn.textContent = "🎙 Talk";
    addMessage("agent", "I couldn't hear that — microphone permission may be blocked. You can type instead.");
  });
} else {
  micBtn.disabled = true;
  micBtn.title = "Speech recognition not supported in this browser";
}

addMessage("agent", "Hi, thanks for contacting Lumière Locks Salon (a made-up salon for this demo). I can book, change, or cancel appointments, answer questions, or save a callback request. What would you like to do?");

// ---- Owner dashboard (demo sign-in) ----
const loginForm = document.getElementById("login-form");
const dashboardEl = document.getElementById("dashboard");
const refreshBtn = document.getElementById("refresh");

loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const res = await fetch("/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: document.getElementById("username").value, password: document.getElementById("password").value }),
  });
  const data = await res.json();
  if (!res.ok) { dashboardEl.textContent = data.error || "Sign-in failed."; return; }
  token = data.token;
  refreshBtn.hidden = false;
  await loadDashboard();
});
refreshBtn.addEventListener("click", loadDashboard);

async function loadDashboard() {
  const res = await fetch("/api/dashboard", { headers: { Authorization: `Bearer ${token}` } });
  const data = await res.json();
  if (!res.ok) { dashboardEl.textContent = data.error || "Could not load dashboard."; return; }
  const m = data.metrics;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  dashboardEl.innerHTML = `
    <p class="note">Persistence: ${esc(data.persistence)} · synthetic data only</p>
    <h3>Measured latency &amp; cost</h3>
    <p>Turns: ${m.turns} · reply latency avg ${m.latencyMs.avg} ms · p50 ${m.latencyMs.p50} ms · p95 ${m.latencyMs.p95} ms · max ${m.latencyMs.max} ms<br>
    Cost: $${m.cost.localUsd.toFixed(2)} local · Gemini fallback calls: ${m.geminiCalls} · estimate $${m.cost.estimatedUsd.toFixed(4)}<br>
    <span class="note">${esc(m.cost.note)}</span></p>
    <h3>Bookings (${data.bookings.length})</h3>
    <table><tr><th>Ref</th><th>Name</th><th>Service</th><th>When</th><th>Status</th></tr>
    ${data.bookings.map((b) => `<tr><td>${esc(b.id)}</td><td>${esc(b.name)}</td><td>${esc(b.serviceName)}</td><td>${esc(b.date)} ${esc(b.time)}–${esc(b.endTime)}</td><td>${esc(b.status)}</td></tr>`).join("")}
    </table>
    <h3>Callback requests (${data.callbacks.length})</h3>
    ${data.callbacks.length ? `<table><tr><th>Ref</th><th>Name</th><th>Phone</th><th>Reason</th><th>Status</th></tr>${data.callbacks.map((c) => `<tr><td>${esc(c.id)}</td><td>${esc(c.name)}</td><td>${esc(c.phone)}</td><td>${esc(c.reason)}</td><td>${esc(c.status)}</td></tr>`).join("")}</table>` : "<p class='note'>None yet.</p>"}
    <h3>Transcripts (${data.transcripts.length} sessions)</h3>
    ${data.transcripts.map((t) => `<details><summary>${esc(t.sessionId)} (${t.transcript.length} messages)</summary><pre>${esc(t.transcript.map((x) => `${x.role}: ${x.text}`).join("\n"))}</pre></details>`).join("") || "<p class='note'>No conversations yet.</p>"}
  `;
}
