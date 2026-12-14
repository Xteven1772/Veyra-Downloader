const palette = document.getElementById("command-palette");
const paletteInput = document.getElementById("command-palette-input");
const paletteItems = [...document.querySelectorAll(".command-item")];
const sidebarToggle = document.getElementById("sidebar-collapse-btn");
const SIDEBAR_KEY = "veyra-sidebar-collapsed";

function setSidebarCollapsed(collapsed) {
  document.body.classList.toggle("sidebar-collapsed", collapsed);
  sidebarToggle?.setAttribute("aria-pressed", String(collapsed));
  sidebarToggle?.setAttribute("aria-label", collapsed ? "Expandir barra lateral" : "Contraer barra lateral");
  if (sidebarToggle) {
    sidebarToggle.textContent = collapsed ? "›" : "‹";
    sidebarToggle.title = collapsed ? "Expandir barra lateral" : "Contraer barra lateral";
  }
  try { localStorage.setItem(SIDEBAR_KEY, String(collapsed)); } catch { /* almacenamiento opcional */ }
}

try { setSidebarCollapsed(localStorage.getItem(SIDEBAR_KEY) === "true"); }
catch { setSidebarCollapsed(false); }
sidebarToggle?.addEventListener("click", () => setSidebarCollapsed(!document.body.classList.contains("sidebar-collapsed")));

function openPalette() {
  if (!palette) return;
  if (!palette.open) palette.showModal();
  if (paletteInput) { paletteInput.value = ""; filterPalette(""); requestAnimationFrame(() => paletteInput.focus()); }
}
function filterPalette(query) {
  const normalized = String(query || "").trim().toLocaleLowerCase("es");
  for (const item of paletteItems) {
    item.hidden = normalized && !item.textContent.toLocaleLowerCase("es").includes(normalized);
  }
}
document.getElementById("command-palette-open")?.addEventListener("click", openPalette);
paletteInput?.addEventListener("input", () => filterPalette(paletteInput.value));
palette?.addEventListener("click", (event) => { if (event.target === palette) palette.close(); });
paletteItems.forEach((item) => item.addEventListener("click", () => {
  const target = item.dataset.paletteTarget;
  if (target) document.getElementById(target)?.click();
  if (item.dataset.paletteAction === "settings") document.getElementById("settings-btn")?.click();
  palette?.close();
}));

// Keyboard support, without interfering with normal text editing.
document.addEventListener("keydown", (event) => {
  const key = event.key.toLowerCase();
  if ((event.ctrlKey || event.metaKey) && key === "k") {
    event.preventDefault(); openPalette(); return;
  }
  if ((event.ctrlKey || event.metaKey) && key === ",") {
    event.preventDefault(); document.getElementById("settings-btn")?.click(); return;
  }
  if (palette?.open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
    event.preventDefault();
    const visible = paletteItems.filter((item) => !item.hidden);
    const active = visible.indexOf(document.activeElement);
    const next = event.key === "ArrowDown" ? (active + 1) % visible.length : (active <= 0 ? visible.length - 1 : active - 1);
    visible[next]?.focus();
  }
  if (palette?.open && event.key === "Enter" && document.activeElement?.classList.contains("command-item")) {
    event.preventDefault(); document.activeElement.click();
  }
  if (event.altKey && event.shiftKey && key === "b") {
    event.preventDefault(); setSidebarCollapsed(!document.body.classList.contains("sidebar-collapsed"));
  }
});

// Animación de entrada basada en eventos explícitos.
// Importante: NO observar el atributo class con MutationObserver aquí.
// La clase animada también modifica class y una observación genérica provocaba
// un ciclo infinito de quitar/agregar la clase, bloqueando toda la navegación.
const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
let viewAnimationTimer = 0;

function animateView(viewName) {
  const view = document.getElementById(`view-${viewName}`);
  if (!view || view.classList.contains("hidden")) return;
  if (reducedMotion?.matches) {
    view.classList.remove("veyra-view-enter");
    return;
  }

  window.clearTimeout(viewAnimationTimer);
  view.classList.remove("veyra-view-enter");
  // Fuerza el reinicio de la animación solo una vez por navegación.
  void view.offsetWidth;
  view.classList.add("veyra-view-enter");
  viewAnimationTimer = window.setTimeout(() => {
    view.classList.remove("veyra-view-enter");
  }, 300);
}

window.addEventListener("veyra:viewchange", (event) => {
  const viewName = event?.detail?.view;
  if (typeof viewName === "string") requestAnimationFrame(() => animateView(viewName));
});

// Sincroniza la vista inicial sin instalar observers ni ciclos permanentes.
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => animateView("home"), { once: true });
} else {
  requestAnimationFrame(() => animateView("home"));
}
