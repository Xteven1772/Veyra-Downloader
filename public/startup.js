(() => {
  "use strict";

  const tauri = window.__TAURI__;
  const invoke = tauri?.core?.invoke;
  const nativeWindow = tauri?.window?.getCurrentWindow?.();
  const listen = tauri?.event?.listen;
  const phaseLabels = {
    checking: "PREPARANDO EL ENTORNO",
    backend: "INICIANDO BACKEND",
    waiting: "PREPARANDO SERVICIOS",
    connecting: "CONECTANDO VEYRA",
    ready: "ESPACIO PREPARADO",
    failed: "INICIO INTERRUMPIDO",
  };
  const phaseOrder = ["checking", "backend", "waiting", "connecting", "ready"];
  const phaseIndex = (phase) => phaseOrder.indexOf(phase);
  const startedAt = Date.now();

  const $ = (id) => document.getElementById(id);
  const progressBar = $("startup-progress-bar");
  const progressLabel = $("startup-progress-label");
  const phaseLabel = $("startup-phase-label");
  const message = $("startup-message");
  const errorPanel = $("startup-error");
  const errorMessage = $("startup-error-message");
  const retryButton = $("startup-retry");
  const logsButton = $("startup-logs");

  function render(snapshot) {
    if (!snapshot || typeof snapshot !== "object") return;
    const phase = String(snapshot.phase || "checking");
    const progress = Math.max(0, Math.min(100, Number(snapshot.progress) || 0));
    phaseLabel.textContent = phaseLabels[phase] || "INICIANDO VEYRA";
    progressLabel.textContent = `${progress}%`;
    progressBar.style.width = `${progress}%`;
    message.textContent = String(snapshot.message || "Preparando el entorno local…");
    document.querySelectorAll("[data-step]").forEach((node) => {
      const nodePhase = node.getAttribute("data-step");
      const nodeIndex = phaseIndex(nodePhase);
      const currentIndex = phaseIndex(phase);
      node.classList.toggle("is-current", nodePhase === phase || (phase === "failed" && nodePhase === "waiting"));
      node.classList.toggle("is-done", phase !== "failed" && nodeIndex >= 0 && currentIndex >= 0 && nodeIndex < currentIndex);
    });
    if (snapshot.failed || phase === "failed") {
      errorPanel.hidden = false;
      errorMessage.textContent = String(snapshot.message || "Comprueba los registros e inténtalo de nuevo.");
      retryButton.disabled = false;
    } else {
      errorPanel.hidden = true;
    }
  }

  async function retry() {
    if (typeof invoke !== "function") return;
    retryButton.disabled = true;
    render({ phase: "checking", progress: 8, message: "Reintentando el inicio del backend…" });
    try {
      await invoke("retry_backend_veyra");
    } catch (error) {
      retryButton.disabled = false;
      render({ phase: "failed", progress: 100, failed: true, message: error instanceof Error ? error.message : String(error) });
    }
  }

  async function runWindowAction(action, fn) {
    try { await fn(); }
    catch (error) {
      console.error(`Veyra: no se pudo ${action}:`, error);
      message.textContent = `No se pudo ${action}: ${error instanceof Error ? error.message : String(error)}`;
    }
  }

  if (nativeWindow) {
    $("startup-minimize").addEventListener("click", () => void runWindowAction("minimizar", () => nativeWindow.minimize()));
    $("startup-maximize").addEventListener("click", () => void runWindowAction("maximizar/restaurar", async () => {
      await nativeWindow.toggleMaximize(); await syncStartupMaximize();
    }));
    $("startup-close").addEventListener("click", () => {
      if (document.body.classList.contains("is-closing")) return;
      document.body.classList.add("is-closing");
      window.setTimeout(() => void runWindowAction("cerrar Veyra", () => nativeWindow.close()), 125);
    });
    const startupDrag = document.querySelector(".startup-topbar");
    startupDrag?.addEventListener("mousedown", (event) => {
      if (event.button !== 0 || event.target.closest("button")) return;
      if (event.detail === 2) {
        void runWindowAction("maximizar/restaurar", async () => { await nativeWindow.toggleMaximize(); await syncStartupMaximize(); });
      } else {
        void runWindowAction("mover la ventana", () => nativeWindow.startDragging());
      }
    });
  } else if (typeof invoke === "function") {
    $("startup-minimize").addEventListener("click", () => void invoke("minimize_veyra"));
    $("startup-maximize").addEventListener("click", async () => {
      try { await invoke("toggle_maximize_veyra"); await syncStartupMaximize(); } catch (error) { console.error(error); }
    });
    $("startup-close").addEventListener("click", () => {
      if (document.body.classList.contains("is-closing")) return;
      document.body.classList.add("is-closing");
      window.setTimeout(() => void invoke("close_veyra"), 125);
    });
  }

  async function syncStartupMaximize() {
    try {
      const maximized = nativeWindow ? await nativeWindow.isMaximized() : await invoke("is_maximized_veyra");
      $("startup-maximize").textContent = maximized ? "❐" : "□";
      $("startup-maximize").title = maximized ? "Restaurar ventana" : "Maximizar ventana";
    } catch { /* sin cambios */ }
  }
  void syncStartupMaximize();
  window.addEventListener("resize", () => window.setTimeout(syncStartupMaximize, 100));

  retryButton.addEventListener("click", () => void retry());
  logsButton.addEventListener("click", async () => {
    if (typeof invoke !== "function") return;
    try { await invoke("open_veyra_logs"); }
    catch (error) { errorMessage.textContent = `${errorMessage.textContent} · ${error instanceof Error ? error.message : String(error)}`; }
  });

  window.setInterval(() => {
    const seconds = Math.floor((Date.now() - startedAt) / 1000);
    $("startup-elapsed").textContent = `INICIANDO · ${seconds} S`;
  }, 1000);

  async function connect() {
    if (typeof invoke !== "function" || typeof listen !== "function") {
      render({ phase: "failed", progress: 100, failed: true, message: "No se detectó el entorno nativo de Veyra. Abre la aplicación con iniciar-veyra.vbs." });
      return;
    }
    try {
      await listen("veyra-startup", (event) => render(event.payload));
      const current = await invoke("get_startup_status");
      render(current);
    } catch (error) {
      render({ phase: "failed", progress: 100, failed: true, message: `No se pudo consultar el estado de inicio: ${error instanceof Error ? error.message : String(error)}` });
    }
  }

  void connect();
})();
