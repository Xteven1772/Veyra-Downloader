const $ = (id) => document.getElementById(id);
let paused = false;
let socket;

async function api(path, options = {}) {
  const response = await fetch(path, { ...options, headers: { "content-type": "application/json", ...(options.headers || {}) } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

function statusLabel(status) {
  return ({ queued: "en cola", analyzing: "analizando", downloading: "descargando", processing: "procesando", completed: "completada", failed: "fallida", cancelled: "cancelada" })[status] || status;
}

function render(data) {
  paused = Boolean(data.paused);
  const jobs = data.jobs || [];
  const active = jobs.filter((job) => ["analyzing", "downloading", "processing"].includes(job.status));
  const queued = jobs.filter((job) => job.status === "queued");
  const done = jobs.filter((job) => job.status === "completed");
  $("active-count").textContent = active.length;
  $("queue-count").textContent = queued.length;
  $("done-count").textContent = done.length;
  $("pause-btn").textContent = paused ? "▶ reanudar cola" : "⏸ pausar cola";
  const container = $("jobs"); container.replaceChildren();
  const visible = jobs.filter((job) => !["completed", "failed", "cancelled"].includes(job.status)).slice(0, 12);
  $("empty").hidden = visible.length > 0;
  for (const job of visible) {
    const article = document.createElement("article"); article.className = "job";
    const head = document.createElement("div"); head.className = "job-head";
    const title = document.createElement("span"); title.className = "job-title"; title.textContent = job.title || job.url;
    const status = document.createElement("span"); status.className = "job-status"; status.textContent = statusLabel(job.status);
    head.append(title, status);
    const meta = document.createElement("div"); meta.className = "job-meta";
    const speed = document.createElement("span"); speed.textContent = job.speed || "—";
    const pct = document.createElement("span"); pct.textContent = `${Math.round(job.progress || 0)}% · ${job.eta || "—"}`;
    meta.append(speed, pct);
    const bar = document.createElement("div"); bar.className = "bar";
    const fill = document.createElement("span"); fill.style.width = `${Math.max(0, Math.min(100, job.progress || 0))}%`; bar.append(fill);
    article.append(head, meta, bar);
    if (["queued", "analyzing", "downloading", "processing"].includes(job.status)) {
      const actions = document.createElement("div"); actions.className = "job-actions";
      const cancel = document.createElement("button"); cancel.type = "button"; cancel.textContent = "cancelar";
      cancel.addEventListener("click", async () => { cancel.disabled = true; try { await api(`/api/queue/${encodeURIComponent(job.id)}/cancel`, { method: "POST" }); await refresh(); } catch (error) { $("notice").textContent = error.message; cancel.disabled = false; } });
      actions.append(cancel); article.append(actions);
    }
    container.append(article);
  }
  $("updated").textContent = new Date().toLocaleTimeString();
}

async function refresh() {
  try { render(await api("/api/queue")); $("connection").textContent = "● conectado"; $("connection").classList.add("ok"); }
  catch (error) { $("connection").textContent = "● sin conexión"; $("connection").classList.remove("ok"); $("notice").textContent = error.message; }
}

function connectSocket() {
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  socket = new WebSocket(`${protocol}//${location.host}/ws`);
  socket.addEventListener("message", () => void refresh());
  socket.addEventListener("close", () => { $("connection").textContent = "● reconectando"; setTimeout(connectSocket, 2500); });
  socket.addEventListener("error", () => socket.close());
}

$("pause-btn").addEventListener("click", async () => {
  $("pause-btn").disabled = true;
  try { await api(paused ? "/api/queue/resume" : "/api/queue/pause", { method: "POST" }); await refresh(); }
  catch (error) { $("notice").textContent = error.message; }
  finally { $("pause-btn").disabled = false; }
});
$("refresh-btn").addEventListener("click", () => void refresh());
void refresh();
connectSocket();
setInterval(() => void refresh(), 5000);
