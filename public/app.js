// Controles nativos de ventana (Tauri 2): se usa la API oficial con permisos explícitos.
const veyraNativeWindow = window.__TAURI__?.window?.getCurrentWindow?.();
const veyraNativeInvoke = window.__TAURI__?.core?.invoke;
if (veyraNativeWindow) {
  document.body.classList.add("is-tauri-desktop");
  const reportWindowError = (action, error) => {
    console.error(`Veyra: no se pudo ${action}:`, error);
    const message = error instanceof Error ? error.message : String(error);
    const region = document.getElementById("toast-region");
    if (region) {
      const toast = document.createElement("div");
      toast.className = "toast toast-error";
      toast.textContent = `No se pudo ${action}: ${message}`;
      region.appendChild(toast);
      window.setTimeout(() => toast.remove(), 6500);
    }
  };
  const runWindowAction = async (action, operation) => {
    try { await operation(); }
    catch (error) { reportWindowError(action, error); }
  };
  document.getElementById("desktop-minimize-btn")?.addEventListener("click", (event) => {
    event.stopPropagation(); void runWindowAction("minimizar la ventana", () => veyraNativeWindow.minimize());
  });
  document.getElementById("desktop-tray-btn")?.addEventListener("click", (event) => {
    event.stopPropagation(); void runWindowAction("ocultar Veyra en la bandeja", () => veyraNativeWindow.hide());
  });
  const maximizeButton = document.getElementById("desktop-maximize-btn");
  const syncNativeMaximizeState = async () => {
    if (!maximizeButton) return;
    try {
      const maximized = await veyraNativeWindow.isMaximized();
      maximizeButton.textContent = maximized ? "❐" : "□";
      maximizeButton.title = maximized ? "Restaurar ventana" : "Maximizar ventana";
      maximizeButton.setAttribute("aria-label", maximizeButton.title);
    } catch (error) { console.debug("No se pudo consultar el estado de la ventana:", error); }
  };
  maximizeButton?.addEventListener("click", (event) => {
    event.stopPropagation();
    void runWindowAction("maximizar/restaurar la ventana", async () => {
      await veyraNativeWindow.toggleMaximize(); await syncNativeMaximizeState();
    });
  });
  document.getElementById("desktop-fullscreen-btn")?.addEventListener("click", (event) => {
    event.stopPropagation();
    void runWindowAction("alternar pantalla completa", async () => {
      const fullscreen = await veyraNativeWindow.isFullscreen();
      await veyraNativeWindow.setFullscreen(!fullscreen);
    });
  });
  document.getElementById("desktop-close-btn")?.addEventListener("click", (event) => {
    event.stopPropagation();
    if (document.body.classList.contains("is-closing")) return;
    document.body.classList.add("is-closing");
    window.setTimeout(() => void runWindowAction("cerrar Veyra", () => veyraNativeWindow.close()), 125);
  });

  // En Windows, el arrastre manual funciona también cuando se pulsa sobre los textos/logotipo hijos.
  const dragRegion = document.querySelector(".desktop-titlebar-drag");
  dragRegion?.addEventListener("mousedown", (event) => {
    if (event.button !== 0 || event.target.closest("button, a, input, select, textarea")) return;
    if (event.detail === 2) {
      void runWindowAction("maximizar/restaurar la ventana", async () => {
        await veyraNativeWindow.toggleMaximize(); await syncNativeMaximizeState();
      });
      return;
    }
    void runWindowAction("mover la ventana", () => veyraNativeWindow.startDragging());
  });
  void syncNativeMaximizeState();
  window.addEventListener("resize", () => window.setTimeout(syncNativeMaximizeState, 100));
  // Si la X oculta la ventana en la bandeja, al recuperarla hay que retirar
  // el estado visual de cierre para que la interfaz vuelva a estar interactiva.
  window.addEventListener("focus", () => document.body.classList.remove("is-closing"));
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) document.body.classList.remove("is-closing");
  });
} else if (typeof veyraNativeInvoke === "function") {
  // Degradación compatible para versiones de WebView/Tauri donde no se exponga window API global.
  document.body.classList.add("is-tauri-desktop");
  const fallback = (id, command) => document.getElementById(id)?.addEventListener("click", async (event) => {
    event.stopPropagation();
    try { await veyraNativeInvoke(command); }
    catch (error) { console.error("Control de ventana no disponible:", error); alert(`No se pudo ejecutar ${command}: ${error}`); }
  });
  fallback("desktop-minimize-btn", "minimize_veyra");
  fallback("desktop-tray-btn", "hide_veyra");
  fallback("desktop-maximize-btn", "toggle_maximize_veyra");
  fallback("desktop-fullscreen-btn", "toggle_fullscreen_veyra");
  document.getElementById("desktop-close-btn")?.addEventListener("click", (event) => {
    event.stopPropagation();
    if (document.body.classList.contains("is-closing")) return;
    document.body.classList.add("is-closing");
    window.setTimeout(() => { try { Promise.resolve(veyraNativeInvoke("close_veyra")).catch((error) => console.error("No se pudo cerrar Veyra:", error)); } catch (error) { console.error("No se pudo cerrar Veyra:", error); } }, 125);
  });
  document.querySelector(".desktop-titlebar-drag")?.addEventListener("mousedown", (event) => {
    if (event.button === 0 && !event.target.closest("button")) {
      veyraNativeInvoke("start_dragging_veyra").catch((error) => console.error(error));
    }
  });
  window.addEventListener("focus", () => document.body.classList.remove("is-closing"));
  document.addEventListener("visibilitychange", () => { if (!document.hidden) document.body.classList.remove("is-closing"); });
}

// Migración transparente de preferencias de Neon Matrix Studio a Veyra.
for (const oldKey of [
  "neon-favorites", "neon-user-presets", "neon-workflow-presets", "neon-compact-mode",
  "neon-auto-refresh-library", "neon-notify-complete", "neon-rain-enabled",
]) {
  const newKey = oldKey.replace(/^neon-/, "veyra-");
  if (localStorage.getItem(newKey) === null && localStorage.getItem(oldKey) !== null) {
    localStorage.setItem(newKey, localStorage.getItem(oldKey));
  }
}

const APPEARANCE_DEFAULTS = Object.freeze({ theme: "violet", accent: "#9d76ff", density: "comfortable", scale: 100, ambient: true, companion: true, backgroundMode: "theme", gradientCount: 2, bgColor1: "#100b20", bgColor2: "#21143c", bgColor3: "#080711", gradientAngle: 135, characterImage: "" });
const WORKSPACE_PREFERENCES_KEY = "veyra-workspace-preferences";
const WORKSPACE_DEFAULTS = Object.freeze({ startView: "home", rememberLastView: false, sidebarCollapsed: false, showHero: true, showInsights: true, showQuickAccess: true, showActivity: true, showQueue: true, showLibrary: true, showStudio: true, showAutomation: true, showGiphy: true, showSystem: true, reducedMotion: false });
const WORKSPACE_VIEWS = new Set(["home", "queue", "library", "studio", "giphy", "automation", "system"]);
function isWorkspaceViewVisible(view, preferences = workspacePreferences) {
  const key = ({ queue: "showQueue", library: "showLibrary", studio: "showStudio", automation: "showAutomation", giphy: "showGiphy", system: "showSystem" })[view];
  return !key || preferences[key] !== false;
}
function readWorkspacePreferences() {
  try {
    const saved = JSON.parse(localStorage.getItem(WORKSPACE_PREFERENCES_KEY) || "{}");
    const merged = { ...WORKSPACE_DEFAULTS, ...(saved && typeof saved === "object" ? saved : {}) };
    if (!WORKSPACE_VIEWS.has(merged.startView)) merged.startView = WORKSPACE_DEFAULTS.startView;
    for (const key of ["rememberLastView", "sidebarCollapsed", "showHero", "showInsights", "showQuickAccess", "showActivity", "showQueue", "showLibrary", "showStudio", "showAutomation", "showGiphy", "showSystem", "reducedMotion"]) merged[key] = Boolean(merged[key]);
    return merged;
  } catch { return { ...WORKSPACE_DEFAULTS }; }
}
let workspacePreferences = readWorkspacePreferences();
function applyWorkspacePreferences() {
  const p = workspacePreferences;
  document.body.classList.toggle("sidebar-collapsed", p.sidebarCollapsed);
  document.body.classList.toggle("workspace-hide-hero", !p.showHero);
  document.body.classList.toggle("workspace-hide-insights", !p.showInsights);
  document.body.classList.toggle("workspace-hide-quick", !p.showQuickAccess);
  document.body.classList.toggle("workspace-hide-activity", !p.showActivity);
  document.body.classList.toggle("workspace-reduced-motion", p.reducedMotion);
  const navVisibility = {
    "nav-queue": p.showQueue, "nav-library": p.showLibrary, "nav-studio": p.showStudio,
    "nav-automation": p.showAutomation, "nav-giphy": p.showGiphy, "nav-system": p.showSystem,
  };
  for (const [id, visible] of Object.entries(navVisibility)) {
    const item = document.getElementById(id);
    item?.classList.toggle("workspace-nav-hidden", !visible);
  }
  const toolsVisible = p.showStudio || p.showAutomation || p.showGiphy;
  document.querySelectorAll(".nav-section-tools").forEach((item) => item.classList.toggle("workspace-nav-hidden", !toolsVisible));
  document.querySelectorAll(".nav-section-system").forEach((item) => item.classList.toggle("workspace-nav-hidden", !p.showSystem));
  if (typeof state !== "undefined" && state.activeView && !isWorkspaceViewVisible(state.activeView, p)) {
    switchView("home");
  }
  const button = document.getElementById("sidebar-collapse-btn");
  if (button) {
    button.setAttribute("aria-pressed", String(p.sidebarCollapsed));
    button.setAttribute("aria-label", p.sidebarCollapsed ? "Expandir barra lateral" : "Contraer barra lateral");
    button.title = p.sidebarCollapsed ? "Expandir barra lateral" : "Contraer barra lateral";
  }
}
function syncWorkspacePreferenceControls() {
  const map = {
    "workspace-start-view": "startView", "workspace-remember-view": "rememberLastView",
    "workspace-sidebar-collapsed": "sidebarCollapsed", "workspace-show-hero": "showHero",
    "workspace-show-insights": "showInsights", "workspace-show-quick": "showQuickAccess",
    "workspace-show-activity": "showActivity", "workspace-show-queue": "showQueue", "workspace-show-library": "showLibrary",
    "workspace-show-studio": "showStudio", "workspace-show-automation": "showAutomation", "workspace-show-giphy": "showGiphy",
    "workspace-show-system": "showSystem", "workspace-reduced-motion": "reducedMotion",
  };
  for (const [id, key] of Object.entries(map)) {
    const control = document.getElementById(id);
    if (!control) continue;
    if (control.type === "checkbox") control.checked = Boolean(workspacePreferences[key]);
    else control.value = workspacePreferences[key];
  }
}
function saveWorkspacePreferences(changes = {}) {
  workspacePreferences = { ...workspacePreferences, ...changes };
  if (!WORKSPACE_VIEWS.has(workspacePreferences.startView) || !isWorkspaceViewVisible(workspacePreferences.startView, workspacePreferences)) workspacePreferences.startView = "home";
  try { localStorage.setItem(WORKSPACE_PREFERENCES_KEY, JSON.stringify(workspacePreferences)); }
  catch (error) { console.warn("Veyra: no se pudo guardar el espacio personal:", error); }
  applyWorkspacePreferences();
  syncWorkspacePreferenceControls();
  const status = document.getElementById("workspace-preference-status");
  if (status) status.textContent = "Guardado automáticamente en este equipo · " + new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
function resolveWorkspaceStartView() {
  if (workspacePreferences.rememberLastView) {
    const last = localStorage.getItem("veyra-last-view");
    if (WORKSPACE_VIEWS.has(last)) return last;
  }
  return isWorkspaceViewVisible(workspacePreferences.startView) ? workspacePreferences.startView : "home";
}


// Perfiles del espacio personal: incluyen diseño y distribución, nunca credenciales.
const WORKSPACE_PROFILES_KEY = "veyra-workspace-profiles";
const WORKSPACE_EXPORT_SCHEMA = "veyra-workspace";
function readWorkspaceProfiles() {
  try {
    const value = JSON.parse(localStorage.getItem(WORKSPACE_PROFILES_KEY) || "[]");
    return Array.isArray(value) ? value.filter((item) => item && typeof item.name === "string" && item.preferences && typeof item.preferences === "object") : [];
  } catch { return []; }
}
function syncWorkspaceProfiles() {
  const select = document.getElementById("workspace-profile-select");
  if (!select) return;
  const selected = select.value;
  select.replaceChildren(new Option("Selecciona un espacio…", ""));
  readWorkspaceProfiles().forEach((profile, index) => select.add(new Option(profile.name.slice(0, 48), String(index))));
  if (selected && Number.isInteger(Number(selected)) && readWorkspaceProfiles()[Number(selected)]) select.value = selected;
}
function safeWorkspacePreferences(value) {
  const source = value && typeof value === "object" ? value : {};
  const next = { ...WORKSPACE_DEFAULTS, ...source };
  if (!WORKSPACE_VIEWS.has(next.startView)) next.startView = WORKSPACE_DEFAULTS.startView;
  for (const key of ["rememberLastView", "sidebarCollapsed", "showHero", "showInsights", "showQuickAccess", "showActivity", "showQueue", "showLibrary", "showStudio", "showAutomation", "showGiphy", "showSystem", "reducedMotion"]) next[key] = Boolean(next[key]);
  return next;
}
function safeAppearancePreferences(value) {
  const source = value && typeof value === "object" ? value : {};
  const allowedThemes = new Set(["violet", "aurora", "rose"]);
  const allowedDensity = new Set(["comfortable", "compact"]);
  const color = (v, fallback) => /^#[0-9a-f]{6}$/i.test(String(v || "")) ? String(v) : fallback;
  return {
    theme: allowedThemes.has(source.theme) ? source.theme : APPEARANCE_DEFAULTS.theme,
    accent: color(source.accent, APPEARANCE_DEFAULTS.accent),
    density: allowedDensity.has(source.density) ? source.density : APPEARANCE_DEFAULTS.density,
    scale: [90, 95, 100, 105, 110].includes(Number(source.scale)) ? Number(source.scale) : APPEARANCE_DEFAULTS.scale,
    ambient: typeof source.ambient === "boolean" ? source.ambient : APPEARANCE_DEFAULTS.ambient,
    companion: typeof source.companion === "boolean" ? source.companion : APPEARANCE_DEFAULTS.companion,
    backgroundMode: ["theme", "solid", "linear", "radial"].includes(source.backgroundMode) ? source.backgroundMode : APPEARANCE_DEFAULTS.backgroundMode,
    gradientCount: [1, 2, 3].includes(Number(source.gradientCount)) ? Number(source.gradientCount) : APPEARANCE_DEFAULTS.gradientCount,
    bgColor1: color(source.bgColor1, APPEARANCE_DEFAULTS.bgColor1),
    bgColor2: color(source.bgColor2, APPEARANCE_DEFAULTS.bgColor2),
    bgColor3: color(source.bgColor3, APPEARANCE_DEFAULTS.bgColor3),
    gradientAngle: Number.isFinite(Number(source.gradientAngle)) ? Math.max(0, Math.min(360, Number(source.gradientAngle))) : APPEARANCE_DEFAULTS.gradientAngle,
    // Las ilustraciones grandes permanecen en IndexedDB y nunca salen en perfiles/exportaciones.
  };
}
function saveWorkspaceProfile(name) {
  const cleanName = String(name || "").trim().slice(0, 48);
  if (!cleanName) throw new Error("Escribe un nombre para el espacio.");
  const profiles = readWorkspaceProfiles();
  const profile = {
    name: cleanName,
    updatedAt: new Date().toISOString(),
    preferences: {
      workspace: safeWorkspacePreferences(workspacePreferences),
      appearance: safeAppearancePreferences(appearancePreferences),
    },
  };
  const existing = profiles.findIndex((item) => item.name.toLocaleLowerCase() === cleanName.toLocaleLowerCase());
  if (existing >= 0) profiles[existing] = profile;
  else profiles.push(profile);
  const kept = profiles.slice(-30);
  localStorage.setItem(WORKSPACE_PROFILES_KEY, JSON.stringify(kept));
  syncWorkspaceProfiles();
  const select = document.getElementById("workspace-profile-select");
  if (select) select.value = String(kept.findIndex((item) => item.name.toLocaleLowerCase() === cleanName.toLocaleLowerCase()));
}
function applyWorkspaceProfile(index) {
  const profile = readWorkspaceProfiles()[index];
  if (!profile) throw new Error("Selecciona un perfil válido.");
  const bundle = profile.preferences || {};
  saveWorkspacePreferences(safeWorkspacePreferences(bundle.workspace));
  updateAppearance({ ...safeAppearancePreferences(bundle.appearance), characterImage: appearancePreferences.characterImage });
}
function exportWorkspaceSettings() {
  const payload = {
    schema: WORKSPACE_EXPORT_SCHEMA,
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    workspace: safeWorkspacePreferences(workspacePreferences),
    appearance: safeAppearancePreferences(appearancePreferences),
    appearancePresets: readAppearancePresets().slice(0, 30).map((item) => ({ name: String(item.name).slice(0, 48), preferences: safeAppearancePreferences(item.preferences) })),
    workspaceProfiles: readWorkspaceProfiles().slice(0, 30).map((item) => ({
      name: item.name.slice(0, 48),
      preferences: {
        workspace: safeWorkspacePreferences(item.preferences.workspace),
        appearance: safeAppearancePreferences(item.preferences.appearance),
      },
    })),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `veyra-mi-espacio-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(anchor); anchor.click(); anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
async function importWorkspaceSettings(file) {
  if (!file || file.size > 1024 * 1024) throw new Error("El archivo debe ser JSON y no superar 1 MB.");
  const payload = JSON.parse(await file.text());
  if (payload?.schema !== WORKSPACE_EXPORT_SCHEMA || payload?.schemaVersion !== 1) throw new Error("El archivo no es una exportación compatible de Mi espacio.");
  saveWorkspacePreferences(safeWorkspacePreferences(payload.workspace));
  updateAppearance({ ...safeAppearancePreferences(payload.appearance), characterImage: appearancePreferences.characterImage });
  if (Array.isArray(payload.appearancePresets)) {
    const presets = payload.appearancePresets.slice(0, 30).filter((item) => item && typeof item.name === "string").map((item) => ({ name: item.name.slice(0, 48), preferences: safeAppearancePreferences(item.preferences) }));
    localStorage.setItem("veyra-appearance-presets", JSON.stringify(presets));
    syncAppearancePresets();
  }
  if (Array.isArray(payload.workspaceProfiles)) {
    const profiles = payload.workspaceProfiles.slice(0, 30).filter((item) => item && typeof item.name === "string" && item.preferences).map((item) => ({ name: item.name.slice(0, 48), updatedAt: new Date().toISOString(), preferences: { workspace: safeWorkspacePreferences(item.preferences.workspace), appearance: { ...safeAppearancePreferences(item.preferences.appearance), characterImage: "" } } }));
    localStorage.setItem(WORKSPACE_PROFILES_KEY, JSON.stringify(profiles));
    syncWorkspaceProfiles();
  }
}
let appearancePreferences = { ...APPEARANCE_DEFAULTS };
let refreshMatrixRain = () => {};
let customCharacterObjectUrl = "";
const CHARACTER_IMAGE_DB = "veyra-custom-assets";
const CHARACTER_IMAGE_STORE = "images";

function openCharacterImageDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(CHARACTER_IMAGE_DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(CHARACTER_IMAGE_STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function storeCharacterImage(blob) {
  const db = await openCharacterImageDB();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(CHARACTER_IMAGE_STORE, "readwrite");
    tx.objectStore(CHARACTER_IMAGE_STORE).put(blob, "custom-character");
    tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
  });
  db.close();
}
async function loadCharacterImage() {
  const db = await openCharacterImageDB();
  const blob = await new Promise((resolve, reject) => {
    const request = db.transaction(CHARACTER_IMAGE_STORE, "readonly").objectStore(CHARACTER_IMAGE_STORE).get("custom-character");
    request.onsuccess = () => resolve(request.result || null); request.onerror = () => reject(request.error);
  });
  db.close();
  if (customCharacterObjectUrl) URL.revokeObjectURL(customCharacterObjectUrl);
  customCharacterObjectUrl = blob ? URL.createObjectURL(blob) : "";
  return customCharacterObjectUrl;
}
async function removeCharacterImage() {
  const db = await openCharacterImageDB();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(CHARACTER_IMAGE_STORE, "readwrite");
    tx.objectStore(CHARACTER_IMAGE_STORE).delete("custom-character");
    tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
  });
  db.close();
  if (customCharacterObjectUrl) URL.revokeObjectURL(customCharacterObjectUrl);
  customCharacterObjectUrl = "";
}

function readAppearancePreferences() {
  try {
    const stored = JSON.parse(localStorage.getItem("veyra-appearance") || "{}");
    const allowedThemes = new Set(["violet", "aurora", "rose"]);
    const allowedDensity = new Set(["comfortable", "compact"]);
    return {
      theme: allowedThemes.has(stored.theme) ? stored.theme : APPEARANCE_DEFAULTS.theme,
      accent: /^#[0-9a-f]{6}$/i.test(stored.accent || "") ? stored.accent : APPEARANCE_DEFAULTS.accent,
      density: allowedDensity.has(stored.density) ? stored.density : APPEARANCE_DEFAULTS.density,
      scale: [90, 95, 100, 105, 110].includes(Number(stored.scale)) ? Number(stored.scale) : APPEARANCE_DEFAULTS.scale,
      ambient: typeof stored.ambient === "boolean" ? stored.ambient : APPEARANCE_DEFAULTS.ambient,
      companion: typeof stored.companion === "boolean" ? stored.companion : APPEARANCE_DEFAULTS.companion,
      backgroundMode: ["theme", "solid", "linear", "radial"].includes(stored.backgroundMode) ? stored.backgroundMode : APPEARANCE_DEFAULTS.backgroundMode,
      gradientCount: [1, 2, 3].includes(Number(stored.gradientCount)) ? Number(stored.gradientCount) : APPEARANCE_DEFAULTS.gradientCount,
      bgColor1: /^#[0-9a-f]{6}$/i.test(stored.bgColor1 || "") ? stored.bgColor1 : APPEARANCE_DEFAULTS.bgColor1,
      bgColor2: /^#[0-9a-f]{6}$/i.test(stored.bgColor2 || "") ? stored.bgColor2 : APPEARANCE_DEFAULTS.bgColor2,
      bgColor3: /^#[0-9a-f]{6}$/i.test(stored.bgColor3 || "") ? stored.bgColor3 : APPEARANCE_DEFAULTS.bgColor3,
      gradientAngle: Number.isFinite(Number(stored.gradientAngle)) && Number(stored.gradientAngle) >= 0 && Number(stored.gradientAngle) <= 360 ? Number(stored.gradientAngle) : APPEARANCE_DEFAULTS.gradientAngle,
      characterImage: stored.characterImage === "indexeddb-image" || (typeof stored.characterImage === "string" && stored.characterImage.startsWith("data:image/") && stored.characterImage.length <= 2800000) ? stored.characterImage : "",
    };
  } catch { return { ...APPEARANCE_DEFAULTS }; }
}

function saveAppearancePreferences() {
  localStorage.setItem("veyra-appearance", JSON.stringify(appearancePreferences));
}

function applyAppearancePreferences() {
  const root = document.documentElement;
  root.dataset.veyraTheme = appearancePreferences.theme;
  root.style.setProperty("--user-accent", appearancePreferences.accent);
  root.style.setProperty("--ui-scale", String(appearancePreferences.scale / 100));
  const bg = appearancePreferences;
  const stops = bg.gradientCount === 1 ? [bg.bgColor1] : bg.gradientCount === 2 ? [bg.bgColor1, bg.bgColor2] : [bg.bgColor1, bg.bgColor2, bg.bgColor3];
  let customBackground = "";
  if (bg.backgroundMode === "solid") customBackground = stops[0];
  else if (bg.backgroundMode === "linear") customBackground = `linear-gradient(${bg.gradientAngle}deg, ${stops.join(", ")})`;
  else if (bg.backgroundMode === "radial") customBackground = `radial-gradient(ellipse at 50% 15%, ${stops.join(", ")})`;
  root.style.setProperty("--veyra-custom-background", customBackground || "none");
  root.dataset.veyraBackground = bg.backgroundMode;
  const avatar = document.querySelector(".hero-user-art");
  const heroVisual = document.querySelector(".hero-visual");
  const customArt = bg.characterImage === "indexeddb-image" ? customCharacterObjectUrl : bg.characterImage;
  if (avatar && heroVisual) {
    if (customArt) { avatar.src = customArt; heroVisual.classList.add("has-user-art"); }
    else { avatar.removeAttribute("src"); heroVisual.classList.remove("has-user-art"); }
  }
  document.body.classList.toggle("compact-mode", appearancePreferences.density === "compact");
  document.body.classList.toggle("hide-companion", !appearancePreferences.companion);
  document.body.classList.toggle("calm-effects", !appearancePreferences.ambient);
  state.rainEnabled = appearancePreferences.ambient;
  if (els.toggleRainBtn) {
    els.toggleRainBtn.style.opacity = state.rainEnabled ? "1" : "0.55";
    els.toggleRainBtn.title = state.rainEnabled ? "Desactivar ambiente visual" : "Activar ambiente visual";
  }
  if (els.miniModeBtn) els.miniModeBtn.title = appearancePreferences.density === "compact" ? "Cambiar a espacio cómodo" : "Cambiar a espacio compacto";
  localStorage.setItem("veyra-compact-mode", String(appearancePreferences.density === "compact"));
  localStorage.setItem("veyra-rain-enabled", String(appearancePreferences.ambient));
  refreshMatrixRain();
}

function syncAppearanceControls() {
  els.appearanceTheme.value = appearancePreferences.theme;
  els.appearanceAccent.value = appearancePreferences.accent;
  els.appearanceDensity.value = appearancePreferences.density;
  els.appearanceScale.value = String(appearancePreferences.scale);
  els.appearanceScaleValue.value = `${appearancePreferences.scale}%`;
  els.appearanceScaleValue.textContent = `${appearancePreferences.scale}%`;
  els.appearanceAmbient.checked = appearancePreferences.ambient;
  els.appearanceCompanion.checked = appearancePreferences.companion;
  els.appearanceBackgroundMode.value = appearancePreferences.backgroundMode;
  els.appearanceGradientCount.value = String(appearancePreferences.gradientCount);
  els.appearanceBgColor1.value = appearancePreferences.bgColor1;
  els.appearanceBgColor2.value = appearancePreferences.bgColor2;
  els.appearanceBgColor3.value = appearancePreferences.bgColor3;
  els.appearanceGradientAngle.value = String(appearancePreferences.gradientAngle);
  els.appearanceGradientAngleValue.textContent = `${appearancePreferences.gradientAngle}°`;
  els.appearanceBgStop2.classList.toggle("hidden", appearancePreferences.gradientCount < 2);
  els.appearanceBgStop3.classList.toggle("hidden", appearancePreferences.gradientCount < 3);
  els.appearanceGradientAngleWrap.classList.toggle("hidden", !["linear", "radial"].includes(appearancePreferences.backgroundMode));
  els.appearanceBackgroundPreview.style.background = appearancePreferences.backgroundMode === "theme" ? "var(--bg-void)" : getAppearanceBackground();
  els.appearanceCharacterStatus.textContent = appearancePreferences.characterImage ? "Ilustración personalizada activa" : "Motivo abstracto de Veyra";
  syncAppearancePresets();
}

function getAppearanceBackground() {
  const p = appearancePreferences;
  const stops = p.gradientCount === 1 ? [p.bgColor1] : p.gradientCount === 2 ? [p.bgColor1, p.bgColor2] : [p.bgColor1, p.bgColor2, p.bgColor3];
  if (p.backgroundMode === "solid") return stops[0];
  if (p.backgroundMode === "linear") return `linear-gradient(${p.gradientAngle}deg, ${stops.join(", ")})`;
  if (p.backgroundMode === "radial") return `radial-gradient(ellipse at 50% 15%, ${stops.join(", ")})`;
  return "var(--bg-void)";
}
function readAppearancePresets() { try { const data = JSON.parse(localStorage.getItem("veyra-appearance-presets") || "[]"); return Array.isArray(data) ? data.filter(x => x && typeof x.name === "string" && x.preferences) : []; } catch { return []; } }
function syncAppearancePresets() {
  if (!els.appearancePresetList) return;
  const selected = els.appearancePresetList.value;
  const presets = readAppearancePresets();
  els.appearancePresetList.innerHTML = '<option value="">Selecciona un tema…</option>';
  presets.forEach((preset, index) => { const option = document.createElement("option"); option.value = String(index); option.textContent = preset.name; els.appearancePresetList.append(option); });
  if (selected && presets[Number(selected)]) els.appearancePresetList.value = selected;
}

function updateAppearance(changes) {
  appearancePreferences = { ...appearancePreferences, ...changes };
  saveAppearancePreferences();
  applyAppearancePreferences();
  syncAppearanceControls();
}

const state = {
  profiles: [],
  selectedProfile: "video_1080p60",
  deliveryMode: "individual", // "individual" | "zip"
  activeView: "home", // home | queue | library | studio | system
  inspected: null,
  selectedEntryIndexes: new Set(),
  jobs: [],
  files: [],
  selectedLibraryFiles: new Set(),
  queuePaused: false,
  rainEnabled: true,
  ws: null,
  autoTriggeredZipGroups: new Set(),
  favoriteFiles: new Set(),
  userPresets: [],
  studioResults: [],
  workflowPresets: [],
  detailFile: "",
  automations: [],
  giphyType: "gifs",
  giphyFavoriteView: false,
  giphyResults: [],
  giphyOffset: 0,
  giphyMode: "category",
  giphyQuery: "",
  giphyCategory: "anime",
  giphyLoading: false,
};

try {
  state.favoriteFiles = new Set(JSON.parse(localStorage.getItem("veyra-favorites") || "[]"));
} catch {
  state.favoriteFiles = new Set();
}
try {
  const presets = JSON.parse(localStorage.getItem("veyra-user-presets") || "[]");
  state.userPresets = Array.isArray(presets) ? presets.filter((item) => item && typeof item.name === "string" && typeof item.profile === "string") : [];
} catch {
  state.userPresets = [];
}
try {
  const stored = JSON.parse(localStorage.getItem("veyra-workflow-presets") || "[]");
  state.workflowPresets = Array.isArray(stored) ? stored.filter((item) => item && typeof item.name === "string" && Array.isArray(item.steps)) : [];
} catch { state.workflowPresets = []; }

const els = {
  canvas: document.getElementById("matrix-canvas"),
  wsBadge: document.getElementById("ws-badge"),
  wsLabel: document.getElementById("ws-label"),
  toggleRainBtn: document.getElementById("toggle-rain-btn"),
  navHome: document.getElementById("nav-home"),
  navQueue: document.getElementById("nav-queue"),
  navLibrary: document.getElementById("nav-library"),
  navStudio: document.getElementById("nav-studio"),
  navSystem: document.getElementById("nav-system"),
  navAutomation: document.getElementById("nav-automation"),
  navGiphy: document.getElementById("nav-giphy"),
  navSettings: document.getElementById("nav-settings"),
  miniWindowBtn: document.getElementById("mini-window-btn"),
  miniModeBtn: document.getElementById("mini-mode-btn"),
  viewHome: document.getElementById("view-home"),
  viewQueue: document.getElementById("view-queue"),
  viewLibrary: document.getElementById("view-library"),
  viewStudio: document.getElementById("view-studio"),
  viewSystem: document.getElementById("view-system"),
  viewAutomation: document.getElementById("view-automation"),
  viewGiphy: document.getElementById("view-giphy"),
  viewSettings: document.getElementById("view-settings"),
  automationForm: document.getElementById("automation-form"),
  automationName: document.getElementById("automation-name"),
  automationUrl: document.getElementById("automation-url"),
  automationProfile: document.getElementById("automation-profile"),
  automationType: document.getElementById("automation-type"),
  automationOnceRow: document.getElementById("automation-once-row"),
  automationRunAt: document.getElementById("automation-runat"),
  automationTimeRow: document.getElementById("automation-time-row"),
  automationTime: document.getElementById("automation-time"),
  automationDaysRow: document.getElementById("automation-days-row"),
  automationIntervalRow: document.getElementById("automation-interval-row"),
  automationInterval: document.getElementById("automation-interval"),
  automationFormStatus: document.getElementById("automation-form-status"),
  automationList: document.getElementById("automation-list"),
  automationEmpty: document.getElementById("automation-empty"),
  automationCount: document.getElementById("automation-count"),
  refreshAutomationsBtn: document.getElementById("refresh-automations-btn"),
  metadataFile: document.getElementById("metadata-file"),
  metadataTitle: document.getElementById("metadata-title"),
  metadataArtist: document.getElementById("metadata-artist"),
  metadataAlbum: document.getElementById("metadata-album"),
  metadataGenre: document.getElementById("metadata-genre"),
  metadataDate: document.getElementById("metadata-date"),
  metadataComment: document.getElementById("metadata-comment"),
  metadataReadBtn: document.getElementById("metadata-read-btn"),
  metadataSaveBtn: document.getElementById("metadata-save-btn"),
  metadataCoverFile: document.getElementById("metadata-cover-file"),
  metadataCoverBtn: document.getElementById("metadata-cover-btn"),
  metadataStatus: document.getElementById("metadata-status"),
  metadataOutputLink: document.getElementById("metadata-output-link"),
  giphySearchForm: document.getElementById("giphy-search-form"),
  giphySearch: document.getElementById("giphy-search"),
  giphyCategories: document.getElementById("giphy-categories"),
  giphyTrendingBtn: document.getElementById("giphy-trending-btn"),
  giphyGifsTab: document.getElementById("giphy-gifs-tab"),
  giphyStickersTab: document.getElementById("giphy-stickers-tab"),
  giphyFavoritesBtn: document.getElementById("giphy-favorites-btn"),
  giphyStatus: document.getElementById("giphy-status"),
  giphyGrid: document.getElementById("giphy-grid"),
  giphyLoadMore: document.getElementById("giphy-load-more"),
  giphyEmpty: document.getElementById("giphy-empty"),
  queueCountBadge: document.getElementById("queue-count-badge"),
  libraryCountBadge: document.getElementById("library-count-badge"),
  inspectForm: document.getElementById("inspect-form"),
  urlInput: document.getElementById("url-input"),
  pasteBtn: document.getElementById("paste-btn"),
  inspectBtn: document.getElementById("inspect-btn"),
  enqueueBtn: document.getElementById("enqueue-btn"),
  enqueueBtnText: document.getElementById("enqueue-btn-text"),
  inspectFeedback: document.getElementById("inspect-feedback"),
  profilesGrid: document.getElementById("profiles-grid"),
  saveProfileBtn: document.getElementById("save-profile-btn"),
  savedProfilesGrid: document.getElementById("saved-profiles-grid"),
  deliverySwitchWrap: document.getElementById("delivery-switch-wrap"),
  deliveryIndividualBtn: document.getElementById("delivery-individual-btn"),
  deliveryZipBtn: document.getElementById("delivery-zip-btn"),
  proToggleBtn: document.getElementById("pro-toggle-btn"),
  proDrawer: document.getElementById("pro-drawer"),
  previewCard: document.getElementById("preview-card"),
  previewThumb: document.getElementById("preview-thumb"),
  previewExtractor: document.getElementById("preview-extractor"),
  previewDuration: document.getElementById("preview-duration"),
  previewKind: document.getElementById("preview-kind"),
  previewTitle: document.getElementById("preview-title"),
  previewUploader: document.getElementById("preview-uploader"),
  previewClearBtn: document.getElementById("preview-clear-btn"),
  previewDownloadBtn: document.getElementById("preview-download-btn"),
  previewDownloadLabel: document.getElementById("preview-download-label"),
  playlistBox: document.getElementById("playlist-box"),
  playlistCountLabel: document.getElementById("playlist-count-label"),
  playlistSelectedLabel: document.getElementById("playlist-selected-label"),
  playlistFilter: document.getElementById("playlist-filter"),
  selectAllBtn: document.getElementById("select-all-btn"),
  selectNoneBtn: document.getElementById("select-none-btn"),
  playlistEntries: document.getElementById("playlist-entries"),
  homeLiveStrip: document.getElementById("home-live-strip"),
  optResolution: document.getElementById("opt-resolution"),
  optClipStart: document.getElementById("opt-clip-start"),
  optClipEnd: document.getElementById("opt-clip-end"),
  optMetadata: document.getElementById("opt-metadata"),
  optOrganize: document.getElementById("opt-organize"),
  optArchive: document.getElementById("opt-archive"),
  optSponsorblock: document.getElementById("opt-sponsorblock"),
  optSubtitles: document.getElementById("opt-subtitles"),
  optSplitChapters: document.getElementById("opt-split-chapters"),
  optAllowPlaylist: document.getElementById("opt-allow-playlist"),
  pauseQueueBtn: document.getElementById("pause-queue-btn"),
  clearQueueBtn: document.getElementById("clear-queue-btn"),
  queueGroupsBar: document.getElementById("queue-groups-bar"),
  queueList: document.getElementById("queue-list"),
  queueEmpty: document.getElementById("queue-empty"),
  librarySearch: document.getElementById("library-search"),
  libraryKindFilter: document.getElementById("library-kind-filter"),
  librarySort: document.getElementById("library-sort"),
  libraryCollectionFilter: document.getElementById("library-collection-filter"),
  libraryTagsInput: document.getElementById("library-tags-input"),
  libraryCollectionInput: document.getElementById("library-collection-input"),
  libraryNotesInput: document.getElementById("library-notes-input"),
  libraryApplyLabelsBtn: document.getElementById("library-apply-labels-btn"),
  librarySelectionCount: document.getElementById("library-selection-count"),
  libZipSelectedBtn: document.getElementById("lib-zip-selected-btn"),
  refreshLibraryBtn: document.getElementById("refresh-library-btn"),
  libraryFoldersBar: document.getElementById("library-folders-bar"),
  libraryList: document.getElementById("library-list"),
  libraryEmpty: document.getElementById("library-empty"),
  consoleStatus: document.getElementById("console-status"),
  consoleLog: document.getElementById("console-log"),
  playerBar: document.getElementById("player-bar"),
  playerKindIcon: document.getElementById("player-kind-icon"),
  playerTitle: document.getElementById("player-title"),
  playerSub: document.getElementById("player-sub"),
  audioPlayer: document.getElementById("audio-player"),
  videoPlayer: document.getElementById("video-player"),
  playerDownloadLink: document.getElementById("player-download-link"),
  playerCloseBtn: document.getElementById("player-close-btn"),
  settingsBtn: document.getElementById("settings-btn"),
  settingsDialog: document.getElementById("view-settings"),
  settingsCloseBtn: document.getElementById("settings-close-btn"),
  settingsCancelBtn: document.getElementById("settings-cancel-btn"),
  setTabSpace: document.getElementById("set-tab-space"),
  setPanelSpace: document.getElementById("set-panel-space"),
  workspaceResetBtn: document.getElementById("workspace-reset-btn"),
  workspacePreferenceStatus: document.getElementById("workspace-preference-status"),
  sidebarCollapseBtn: document.getElementById("sidebar-collapse-btn"),
  setTabGeneral: document.getElementById("set-tab-general"),
  setTabTelegram: document.getElementById("set-tab-telegram"),
  setTabAppearance: document.getElementById("set-tab-appearance"),
  setTabDesktop: document.getElementById("set-tab-desktop"),
  setPanelGeneral: document.getElementById("set-panel-general"),
  setPanelTelegram: document.getElementById("set-panel-telegram"),
  setPanelAppearance: document.getElementById("set-panel-appearance"),
  setPanelDesktop: document.getElementById("set-panel-desktop"),
  desktopCloseToTray: document.getElementById("desktop-close-to-tray"),
  desktopStartWithWindows: document.getElementById("desktop-start-with-windows"),
  desktopStartMinimized: document.getElementById("desktop-start-minimized"),
  desktopStartupStatus: document.getElementById("desktop-startup-status"),
  workspaceStartView: document.getElementById("workspace-start-view"),
  workspaceRememberView: document.getElementById("workspace-remember-view"),
  workspaceSidebarCollapsed: document.getElementById("workspace-sidebar-collapsed"),
  workspaceShowHero: document.getElementById("workspace-show-hero"),
  workspaceShowInsights: document.getElementById("workspace-show-insights"),
  workspaceShowQuick: document.getElementById("workspace-show-quick"),
  workspaceShowActivity: document.getElementById("workspace-show-activity"),
  workspaceShowQueue: document.getElementById("workspace-show-queue"),
  workspaceShowLibrary: document.getElementById("workspace-show-library"),
  workspaceShowStudio: document.getElementById("workspace-show-studio"),
  workspaceShowAutomation: document.getElementById("workspace-show-automation"),
  workspaceShowGiphy: document.getElementById("workspace-show-giphy"),
  workspaceShowSystem: document.getElementById("workspace-show-system"),
  workspaceReducedMotion: document.getElementById("workspace-reduced-motion"),
  desktopPreferenceStatus: document.getElementById("desktop-preference-status"),
  desktopNotificationStatus: document.getElementById("desktop-notification-status"),
  titlebarLibrarySearch: document.getElementById("titlebar-library-search"),
  titlebarLibrarySearchInput: document.getElementById("titlebar-library-search-input"),
  appearanceTheme: document.getElementById("appearance-theme"),
  appearanceAccent: document.getElementById("appearance-accent"),
  appearanceDensity: document.getElementById("appearance-density"),
  appearanceScale: document.getElementById("appearance-scale"),
  appearanceScaleValue: document.getElementById("appearance-scale-value"),
  appearanceAmbient: document.getElementById("appearance-ambient"),
  appearanceCompanion: document.getElementById("appearance-companion"),
  appearanceBackgroundMode: document.getElementById("appearance-background-mode"),
  appearanceGradientCount: document.getElementById("appearance-gradient-count"),
  appearanceBgColor1: document.getElementById("appearance-bg-color1"),
  appearanceBgColor2: document.getElementById("appearance-bg-color2"),
  appearanceBgColor3: document.getElementById("appearance-bg-color3"),
  appearanceBgStop2: document.getElementById("appearance-bg-stop2"),
  appearanceBgStop3: document.getElementById("appearance-bg-stop3"),
  appearanceGradientAngle: document.getElementById("appearance-gradient-angle"),
  appearanceGradientAngleValue: document.getElementById("appearance-gradient-angle-value"),
  appearanceGradientAngleWrap: document.getElementById("appearance-gradient-angle-wrap"),
  appearanceBackgroundPreview: document.getElementById("appearance-background-preview"),
  appearanceCharacterFile: document.getElementById("appearance-character-file"),
  appearanceCharacterReset: document.getElementById("appearance-character-reset"),
  appearanceCharacterStatus: document.getElementById("appearance-character-status"),
  appearancePresetName: document.getElementById("appearance-preset-name"),
  appearancePresetSave: document.getElementById("appearance-preset-save"),
  appearancePresetList: document.getElementById("appearance-preset-list"),
  appearancePresetApply: document.getElementById("appearance-preset-apply"),
  appearancePresetDelete: document.getElementById("appearance-preset-delete"),
  homeCustomizeBtn: document.getElementById("home-customize-btn"),
  homeQueueStat: document.getElementById("home-queue-stat"),
  homeLibraryStat: document.getElementById("home-library-stat"),
  homeCompletedStat: document.getElementById("home-completed-stat"),
  homeActivityFeed: document.getElementById("home-activity-feed"),
  homeOpenQueue: document.getElementById("home-open-queue"),
  tgTabDot: document.getElementById("tg-tab-dot"),
  settingsForm: document.getElementById("settings-form"),
  setDownloadsDir: document.getElementById("set-downloads-dir"),
  setConcurrent: document.getElementById("set-concurrent"),
  setDownloadRate: document.getElementById("set-download-rate"),
  setDefaultRes: document.getElementById("set-default-res"),
  setCookiesBrowser: document.getElementById("set-cookies-browser"),
  cookiesFileRow: document.getElementById("cookies-file-row"),
  setCookiesFile: document.getElementById("set-cookies-file"),
  cookiesProfileRow: document.getElementById("cookies-profile-row"),
  setCookiesProfile: document.getElementById("set-cookies-profile"),
  setTgEnabled: document.getElementById("set-tg-enabled"),
  setTgToken: document.getElementById("set-tg-token"),
  tgTokenHint: document.getElementById("tg-token-hint"),
  setTgIds: document.getElementById("set-tg-ids"),
  setTgMode: document.getElementById("set-tg-mode"),
  setTgProfile: document.getElementById("set-tg-profile"),
  setTgProgress: document.getElementById("set-tg-progress"),
  setTgPlaylists: document.getElementById("set-tg-playlists"),
  setTgMaxPl: document.getElementById("set-tg-max-pl"),
  setTgKeep: document.getElementById("set-tg-keep"),
  setGiphyKey: document.getElementById("set-giphy-key"),
  clearGiphyKeyBtn: document.getElementById("clear-giphy-key-btn"),
  tgStatusBadge: document.getElementById("tg-status-badge"),
  clearTgTokenBtn: document.getElementById("clear-tg-token-btn"),
  engineVersions: document.getElementById("engine-versions"),
  updateYtdlpBtn: document.getElementById("update-ytdlp-btn"),
  updateYtdlpResult: document.getElementById("update-ytdlp-result"),
  studioFile: document.getElementById("studio-file"),
  studioOperation: document.getElementById("studio-operation"),
  studioRunBtn: document.getElementById("studio-run-btn"),
  studioCompressionOptions: document.getElementById("studio-compression-options"),
  studioCompressionProfile: document.getElementById("studio-compression-profile"),
  studioTargetSizeRow: document.getElementById("studio-target-size-row"),
  studioTargetSize: document.getElementById("studio-target-size"),
  studioMaxHeight: document.getElementById("studio-max-height"),
  studioStatus: document.getElementById("studio-status"),
  studioOutputLink: document.getElementById("studio-output-link"),
  studioOutputPreview: document.getElementById("studio-output-preview"),
  studioHistory: document.getElementById("studio-history"),
  studioEmpty: document.getElementById("studio-empty"),
  workflowName: document.getElementById("workflow-name"),
  workflowPresets: document.getElementById("workflow-presets"),
  workflowSavePresetBtn: document.getElementById("workflow-save-preset-btn"),
  workflowRunBtn: document.getElementById("workflow-run-btn"),
  workflowStatus: document.getElementById("workflow-status"),
  refreshSystemBtn: document.getElementById("refresh-system-btn"),
  storageSummary: document.getElementById("storage-summary"),
  storageBreakdown: document.getElementById("storage-breakdown"),
  storageDuplicates: document.getElementById("storage-duplicates"),
  scanDuplicatesBtn: document.getElementById("scan-duplicates-btn"),
  diagnosticsList: document.getElementById("diagnostics-list"),
  systemStatus: document.getElementById("system-status"),
  autoRefreshLibrary: document.getElementById("auto-refresh-library"),
  notifyOnComplete: document.getElementById("notify-on-complete"),
  mediaDetailsDialog: document.getElementById("media-details-dialog"),
  mediaDetailsTitle: document.getElementById("media-details-title"),
  mediaDetailsFile: document.getElementById("media-details-file"),
  mediaDetailsMeta: document.getElementById("media-details-meta"),
  mediaDetailsStudio: document.getElementById("media-details-studio"),
};

// ---------------- Dialog Fallbacks ----------------
function setupDialogFallbacks() {
  if (!("commandForElement" in HTMLButtonElement.prototype)) {
    document.querySelectorAll("[command][commandfor]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const targetId = btn.getAttribute("commandfor");
        const cmd = btn.getAttribute("command");
        const target = targetId ? document.getElementById(targetId) : null;
        if (!(target instanceof HTMLDialogElement)) return;
        if (cmd === "show-modal" && !target.open) target.showModal();
        if (cmd === "close" && target.open) target.close();
      });
    });
  }

  document.querySelectorAll("[data-close-dialog]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-close-dialog");
      const dlg = id ? document.getElementById(id) : null;
      if (dlg instanceof HTMLDialogElement && dlg.open) dlg.close();
    });
  });

  if (!("closedBy" in HTMLDialogElement.prototype)) {
    const outside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
      let pressedOutside = false;
      dialog.addEventListener("pointerdown", (e) => {
        pressedOutside = outside(e, dialog);
      });
      dialog.addEventListener("pointerup", (e) => {
        if (pressedOutside && outside(e, dialog)) dialog.close();
      });
    }
  }
}

// ---------------- Settings Workspace ----------------
let closeSettingsDrawer = () => {};
let settingsReturnView = "home";

function setupSettingsDrawer() {
  const workspace = els.settingsDialog;
  const openButton = els.settingsBtn;
  if (!workspace || !openButton || !els.navSettings) {
    console.error("Veyra: no se pudo inicializar el espacio de configuración.");
    return;
  }

  let activeSettingsTab = "space";
  const settingsTabs = {
    space: [els.setTabSpace, els.setPanelSpace, "Mi espacio", "Organiza el inicio, la navegación y la cantidad de información que quieres ver."],
    general: [els.setTabGeneral, els.setPanelGeneral, "General", "Ajusta descargas, compatibilidad y comportamiento general."],
    appearance: [els.setTabAppearance, els.setPanelAppearance, "Apariencia", "Personaliza el ambiente visual y la identidad de tu espacio."],
    telegram: [els.setTabTelegram, els.setPanelTelegram, "Telegram y servicios", "Administra las integraciones y las credenciales de servicios externos."],
    desktop: [els.setTabDesktop, els.setPanelDesktop, "Escritorio", "Controla la ventana, la bandeja del sistema y el comportamiento de Veyra en Windows."],
  };

  const switchSettingsTab = (tab) => {
    if (!settingsTabs[tab]) tab = "space";
    activeSettingsTab = tab;
    for (const [name, [button, panel]] of Object.entries(settingsTabs)) {
      const active = name === tab;
      button?.classList.toggle("is-active", active);
      button?.setAttribute("aria-selected", String(active));
      panel?.classList.toggle("hidden", !active);
    }
    const selected = settingsTabs[tab];
    if (selected) {
      const title = document.getElementById("settings-current-title");
      const description = document.getElementById("settings-current-description");
      if (title) title.textContent = selected[2];
      if (description) description.textContent = selected[3];
    }
    const saveButton = workspace.querySelector('.drawer-foot button[type="submit"]');
    if (saveButton) saveButton.textContent = ["general", "telegram"].includes(activeSettingsTab) ? "Guardar ajustes" : "Listo";
  };

  function openSettings(tab = "space") {
    if (state.activeView !== "settings") settingsReturnView = state.activeView || "home";
    switchSettingsTab(tab);
    switchView("settings");
    openButton.setAttribute("aria-expanded", "true");
    requestAnimationFrame(() => {
      const activePanel = workspace.querySelector('[role="tabpanel"]:not(.hidden)');
      activePanel?.querySelector("input,select,button,textarea")?.focus({ preventScroll: true });
    });
  }

  function returnToPreviousView() {
    openButton.setAttribute("aria-expanded", "false");
    switchView(settingsReturnView === "settings" ? "home" : settingsReturnView);
  }

  closeSettingsDrawer = returnToPreviousView;
  openButton.addEventListener("click", () => openSettings("space"));
  els.navSettings.addEventListener("click", () => openSettings("space"));
  els.settingsCloseBtn.addEventListener("click", returnToPreviousView);
  els.settingsCancelBtn.addEventListener("click", returnToPreviousView);
  els.setTabSpace.addEventListener("click", () => switchSettingsTab("space"));
  els.setTabGeneral.addEventListener("click", () => switchSettingsTab("general"));
  els.setTabAppearance.addEventListener("click", () => switchSettingsTab("appearance"));
  els.setTabTelegram.addEventListener("click", () => switchSettingsTab("telegram"));
  els.setTabDesktop.addEventListener("click", () => switchSettingsTab("desktop"));

  // Preferencias del espacio personal: locales e independientes de Telegram.
  syncWorkspacePreferenceControls();
  applyWorkspacePreferences();
  const workspaceControlIds = [
    "workspace-start-view", "workspace-remember-view", "workspace-sidebar-collapsed",
    "workspace-show-hero", "workspace-show-insights", "workspace-show-quick",
    "workspace-show-activity", "workspace-show-queue", "workspace-show-library", "workspace-show-studio",
    "workspace-show-automation", "workspace-show-giphy", "workspace-show-system", "workspace-reduced-motion",
  ];
  const readWorkspaceControls = () => saveWorkspacePreferences({
    startView: els.workspaceStartView?.value || "home",
    rememberLastView: Boolean(els.workspaceRememberView?.checked),
    sidebarCollapsed: Boolean(els.workspaceSidebarCollapsed?.checked),
    showHero: Boolean(els.workspaceShowHero?.checked),
    showInsights: Boolean(els.workspaceShowInsights?.checked),
    showQuickAccess: Boolean(els.workspaceShowQuick?.checked),
    showActivity: Boolean(els.workspaceShowActivity?.checked),
    showQueue: Boolean(els.workspaceShowQueue?.checked),
    showLibrary: Boolean(els.workspaceShowLibrary?.checked),
    showStudio: Boolean(els.workspaceShowStudio?.checked),
    showAutomation: Boolean(els.workspaceShowAutomation?.checked),
    showGiphy: Boolean(els.workspaceShowGiphy?.checked),
    showSystem: Boolean(els.workspaceShowSystem?.checked),
    reducedMotion: Boolean(els.workspaceReducedMotion?.checked),
  });
  for (const id of workspaceControlIds) {
    document.getElementById(id)?.addEventListener("change", readWorkspaceControls);
  }
  els.workspaceResetBtn?.addEventListener("click", () => saveWorkspacePreferences({ ...WORKSPACE_DEFAULTS }));
  syncWorkspaceProfiles();
  document.getElementById("workspace-profile-save")?.addEventListener("click", () => {
    try {
      saveWorkspaceProfile(document.getElementById("workspace-profile-name")?.value || "");
      const status = document.getElementById("workspace-profile-status");
      if (status) status.textContent = "Espacio guardado en este equipo.";
      const name = document.getElementById("workspace-profile-name"); if (name) name.value = "";
    } catch (error) { showToast(error instanceof Error ? error.message : String(error), "error"); }
  });
  document.getElementById("workspace-profile-apply")?.addEventListener("click", () => {
    try {
      const index = Number(document.getElementById("workspace-profile-select")?.value);
      if (!Number.isInteger(index)) throw new Error("Selecciona un espacio guardado.");
      applyWorkspaceProfile(index);
      const status = document.getElementById("workspace-profile-status"); if (status) status.textContent = "Espacio aplicado correctamente.";
    } catch (error) { showToast(error instanceof Error ? error.message : String(error), "error"); }
  });
  document.getElementById("workspace-profile-delete")?.addEventListener("click", () => {
    const select = document.getElementById("workspace-profile-select");
    const index = Number(select?.value);
    if (!Number.isInteger(index)) return;
    const profiles = readWorkspaceProfiles();
    if (!profiles[index]) return;
    profiles.splice(index, 1); localStorage.setItem(WORKSPACE_PROFILES_KEY, JSON.stringify(profiles)); syncWorkspaceProfiles();
    const status = document.getElementById("workspace-profile-status"); if (status) status.textContent = "Espacio eliminado.";
  });
  document.getElementById("workspace-export-btn")?.addEventListener("click", () => {
    try { exportWorkspaceSettings(); const status = document.getElementById("workspace-profile-status"); if (status) status.textContent = "Exportación creada. No incluye tokens ni credenciales."; }
    catch (error) { showToast(error instanceof Error ? error.message : String(error), "error"); }
  });
  const workspaceImportInput = document.getElementById("workspace-import-file");
  document.getElementById("workspace-import-btn")?.addEventListener("click", () => workspaceImportInput?.click());
  workspaceImportInput?.addEventListener("change", async () => {
    const file = workspaceImportInput.files?.[0]; if (!file) return;
    try { await importWorkspaceSettings(file); const status = document.getElementById("workspace-profile-status"); if (status) status.textContent = "Mi espacio se importó correctamente. Las credenciales no se modificaron."; }
    catch (error) { showToast(error instanceof Error ? error.message : String(error), "error", 7000); }
    finally { workspaceImportInput.value = ""; }
  });

  // La preferencia de bandeja se guarda en un archivo separado, fuera de los
  // ajustes de descargas y Telegram.
  const nativeInvoke = window.__TAURI__?.core?.invoke;
  if (typeof nativeInvoke === "function") {
    void nativeInvoke("get_desktop_preferences").then((preferences) => {
      if (els.desktopCloseToTray) els.desktopCloseToTray.checked = Boolean(preferences?.closeToTray);
      if (els.desktopStartWithWindows) els.desktopStartWithWindows.checked = Boolean(preferences?.startWithWindows);
      if (els.desktopStartMinimized) els.desktopStartMinimized.checked = Boolean(preferences?.startMinimized);
      if (els.desktopPreferenceStatus) els.desktopPreferenceStatus.textContent = preferences?.closeToTray
        ? "Activado: al cerrar, Veyra permanece en la bandeja del sistema."
        : "Desactivado: al cerrar, Veyra termina su backend y sale completamente.";
      if (els.desktopStartupStatus) els.desktopStartupStatus.textContent = preferences?.startWithWindows
        ? "Veyra está configurada para iniciar con Windows."
        : "Inicio automático desactivado.";
    }).catch((error) => {
      console.error("Veyra: no se pudieron leer las preferencias de escritorio:", error);
      if (els.desktopPreferenceStatus) els.desktopPreferenceStatus.textContent = `No se pudieron leer las preferencias nativas. Comprueba que Veyra esté actualizada: ${error}`;
      if (els.desktopCloseToTray) els.desktopCloseToTray.disabled = true;
      if (els.desktopStartWithWindows) els.desktopStartWithWindows.disabled = true;
      if (els.desktopStartMinimized) els.desktopStartMinimized.disabled = true;
    });
    els.desktopCloseToTray?.addEventListener("change", async () => {
      els.desktopCloseToTray.disabled = true;
      try {
        const preferences = await nativeInvoke("set_close_to_tray", { enabled: els.desktopCloseToTray.checked });
        els.desktopCloseToTray.checked = Boolean(preferences?.closeToTray);
        els.desktopPreferenceStatus.textContent = els.desktopCloseToTray.checked
          ? "Activado: al pulsar ×, Veyra se ocultará y seguirá disponible desde la bandeja."
          : "Desactivado: al pulsar ×, Veyra cerrará también su backend.";
      } catch (error) {
        els.desktopCloseToTray.checked = !els.desktopCloseToTray.checked;
        els.desktopPreferenceStatus.textContent = `No se pudo guardar la preferencia: ${error}`;
      } finally { els.desktopCloseToTray.disabled = false; }
    });
    els.desktopStartWithWindows?.addEventListener("change", async () => {
      els.desktopStartWithWindows.disabled = true;
      try {
        const preferences = await nativeInvoke("set_start_with_windows", { enabled: els.desktopStartWithWindows.checked });
        els.desktopStartWithWindows.checked = Boolean(preferences?.startWithWindows);
        if (els.desktopStartupStatus) els.desktopStartupStatus.textContent = els.desktopStartWithWindows.checked ? "Veyra iniciará automáticamente al iniciar sesión en Windows." : "Inicio automático desactivado.";
      } catch (error) {
        els.desktopStartWithWindows.checked = !els.desktopStartWithWindows.checked;
        if (els.desktopStartupStatus) els.desktopStartupStatus.textContent = `No se pudo cambiar el inicio automático: ${error}`;
      } finally { els.desktopStartWithWindows.disabled = false; }
    });
    els.desktopStartMinimized?.addEventListener("change", async () => {
      els.desktopStartMinimized.disabled = true;
      try {
        const preferences = await nativeInvoke("set_start_minimized", { enabled: els.desktopStartMinimized.checked });
        els.desktopStartMinimized.checked = Boolean(preferences?.startMinimized);
        if (els.desktopStartupStatus) els.desktopStartupStatus.textContent = els.desktopStartMinimized.checked
          ? "Veyra se abrirá oculta en la bandeja. Necesitas mantener visible el icono de Veyra para restaurarla."
          : "Veyra se abrirá mostrando la pantalla de inicio.";
      } catch (error) {
        els.desktopStartMinimized.checked = !els.desktopStartMinimized.checked;
        if (els.desktopStartupStatus) els.desktopStartupStatus.textContent = `No se pudo guardar la preferencia: ${error}`;
      } finally { els.desktopStartMinimized.disabled = false; }
    });
  } else if (els.desktopCloseToTray) {
    els.desktopCloseToTray.disabled = true;
    if (els.desktopPreferenceStatus) els.desktopPreferenceStatus.textContent = "Esta opción está disponible en la aplicación de escritorio Tauri.";
  }
}

// ---------------- Veyra ambience (low resource) ----------------
// Se sustituyó la lluvia de caracteres por una capa ambiental CSS. No mantiene
// requestAnimationFrame ni repinta un canvas en segundo plano.
function initMatrixRain() {
  if (els.canvas) els.canvas.hidden = true;
  const syncAmbientState = () => {
    document.body.classList.toggle("ambient-effects", Boolean(state.rainEnabled));
    document.body.classList.toggle("calm-effects", !state.rainEnabled);
  };
  refreshMatrixRain = syncAmbientState;
  els.toggleRainBtn?.addEventListener("click", () => updateAppearance({ ambient: !state.rainEnabled }));
  syncAmbientState();
}

// ---------------- API & WebSocket ----------------
function explainError(raw, status = 0) {
  const message = String(raw || "").trim();
  const lower = message.toLowerCase();
  if (!navigator.onLine) return "No hay conexión de red. Comprueba tu conexión e inténtalo de nuevo.";
  if (lower.includes("filter not found") || lower.includes("error opening output files")) return "FFmpeg no pudo procesar la miniatura o el archivo. La operación se detuvo; revisa que FFmpeg esté instalado y actualizado.";
  if (lower.includes("sign in to confirm") || lower.includes("not a bot")) return "La plataforma solicita verificar tu sesión. Configura las cookies de tu navegador en Ajustes y vuelve a intentarlo.";
  if (lower.includes("private video") || lower.includes("video unavailable") || lower.includes("content is not available")) return "El contenido es privado, fue eliminado o ya no está disponible.";
  if (lower.includes("unsupported url")) return "Este enlace todavía no es compatible con los extractores instalados.";
  if (lower.includes("429") || lower.includes("too many requests") || lower.includes("rate limit")) return "La plataforma limitó temporalmente las solicitudes. Espera un poco antes de reintentar.";
  if (lower.includes("cookies") || lower.includes("login required") || lower.includes("authentication")) return "Este contenido requiere una sesión iniciada. Configura las cookies en Ajustes.";
  if (lower.includes("ffmpeg") || lower.includes("ffprobe")) return "Hay un problema con FFmpeg/FFprobe. Comprueba su instalación desde Diagnóstico del sistema.";
  if (status === 413) return "El archivo o la petición supera el tamaño permitido.";
  if (status >= 500) return "Veyra encontró un problema interno. Revisa el diagnóstico y el registro de actividad.";
  return message || `No se pudo completar la operación (HTTP ${status || "desconocido"}).`;
}

function showToast(message, type = "info", duration = 4600) {
  const region = document.getElementById("toast-region");
  if (!region) return;
  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  const mark = document.createElement("span");
  mark.className = "toast-mark";
  mark.textContent = type === "success" ? "✓" : type === "error" ? "!" : "i";
  const copy = document.createElement("span");
  copy.textContent = message;
  const close = document.createElement("button");
  close.type = "button"; close.className = "toast-close"; close.setAttribute("aria-label", "Cerrar aviso"); close.textContent = "×";
  close.addEventListener("click", () => toast.remove());
  toast.append(mark, copy, close); region.append(toast);
  while (region.children.length > 4) region.firstElementChild.remove();
  window.setTimeout(() => toast.remove(), duration);
}

async function apiFetch(path, options = {}) {
  const { timeoutMs, signal: externalSignal, ...fetchOptions } = options;
  const method = String(fetchOptions.method || "GET").toUpperCase();
  // Las lecturas de pantalla no deben quedarse esperando indefinidamente.
  // Las operaciones que modifican/procesan archivos conservan un margen mayor.
  const requestTimeout = Number.isFinite(timeoutMs)
    ? Math.max(1000, timeoutMs)
    : (["GET", "HEAD"].includes(method) ? 20000 : 5 * 60 * 1000);
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort(externalSignal?.reason);
  if (externalSignal) {
    if (externalSignal.aborted) abortFromCaller();
    else externalSignal.addEventListener("abort", abortFromCaller, { once: true });
  }
  const timer = window.setTimeout(
    () => controller.abort(new DOMException("Tiempo de espera agotado", "TimeoutError")),
    requestTimeout,
  );

  try {
    const res = await fetch(path, {
      ...fetchOptions,
      signal: controller.signal,
      headers: { "content-type": "application/json", ...(fetchOptions.headers ?? {}) },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(explainError(data.error || data.message, res.status));
    return data;
  } catch (error) {
    if (externalSignal?.aborted) throw error;
    if (controller.signal.aborted) {
      throw new Error(`El servicio local tardó demasiado en responder (${Math.round(requestTimeout / 1000)} s). Comprueba el backend y vuelve a intentarlo.`, { cause: error });
    }
    if (error instanceof Error && !/Failed to fetch|NetworkError|fetch/i.test(error.message)) throw error;
    throw new Error("No se pudo conectar con el servicio local de Veyra. Comprueba que la aplicación siga abierta.", { cause: error });
  } finally {
    window.clearTimeout(timer);
    externalSignal?.removeEventListener("abort", abortFromCaller);
  }
}

let wsReconnectTimer = 0;
let wsReconnectAttempt = 0;
let wsExpectedClose = false;
const notifiedJobIds = new Set();

function applyQueueSnapshot(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.jobs)) return;
  state.jobs = snapshot.jobs;
  state.queuePaused = Boolean(snapshot.paused);
  renderQueue();
  renderHomeLiveStrip();
  renderHomeDashboard();
}

async function loadQueueSnapshot() {
  try { applyQueueSnapshot(await apiFetch("/api/queue", { timeoutMs: 12000 })); }
  catch (error) { console.warn("Veyra: no se pudo obtener la cola inicial:", error); }
}

function connectWebSocket() {
  if (wsExpectedClose || (state.ws && [WebSocket.CONNECTING, WebSocket.OPEN].includes(state.ws.readyState))) return;
  if (wsReconnectTimer) { window.clearTimeout(wsReconnectTimer); wsReconnectTimer = 0; }
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  let ws;
  try { ws = new WebSocket(`${proto}//${location.host}/ws`); }
  catch (error) { scheduleWebSocketReconnect(); return; }
  state.ws = ws;
  els.wsBadge.className = "ws-dot is-connecting";
  els.wsBadge.title = "Conectando…";
  els.wsLabel.textContent = "Conectando…";

  ws.addEventListener("open", () => {
    wsReconnectAttempt = 0;
    els.wsBadge.className = "ws-dot is-online";
    els.wsBadge.title = "Conectado en vivo";
    els.wsLabel.textContent = "Conectado";
  });
  ws.addEventListener("message", (event) => {
    try {
      const msg = JSON.parse(event.data);
      if (msg.type === "snapshot") applyQueueSnapshot(msg);
      else if (msg.type === "job_update" && msg.job) {
        const idx = state.jobs.findIndex((j) => j.id === msg.job.id);
        if (idx >= 0) state.jobs[idx] = msg.job;
        else state.jobs.unshift(msg.job);
        renderQueue(); renderHomeLiveStrip(); renderHomeDashboard();
        if (msg.job.status === "completed") {
          if (localStorage.getItem("veyra-auto-refresh-library") !== "false") void loadLibrary();
          if (!notifiedJobIds.has(msg.job.id)) { notifiedJobIds.add(msg.job.id); maybeNotifyCompletion(msg.job); }
        }
      } else if (msg.type === "queue_state") {
        state.queuePaused = Boolean(msg.paused); updateQueueToolbar();
      } else if (msg.type === "log") appendConsoleLine(msg.line, msg.level);
    } catch (error) { console.debug("Veyra: evento WebSocket ignorado:", error); }
  });
  ws.addEventListener("close", () => {
    if (state.ws === ws) state.ws = null;
    els.wsBadge.className = "ws-dot is-offline";
    els.wsBadge.title = "Sin conexión en vivo";
    els.wsLabel.textContent = "Reconectando…";
    scheduleWebSocketReconnect();
  });
  ws.addEventListener("error", () => { try { ws.close(); } catch {} });
}

function scheduleWebSocketReconnect() {
  if (wsExpectedClose || wsReconnectTimer || document.visibilityState === "hidden") return;
  wsReconnectAttempt = Math.min(wsReconnectAttempt + 1, 8);
  const delay = Math.min(30000, 1000 * (2 ** (wsReconnectAttempt - 1)));
  wsReconnectTimer = window.setTimeout(() => { wsReconnectTimer = 0; connectWebSocket(); }, delay);
}

document.addEventListener("visibilitychange", () => {
  if (!document.hidden && (!state.ws || state.ws.readyState === WebSocket.CLOSED)) connectWebSocket();
});
window.addEventListener("beforeunload", () => {
  wsExpectedClose = true;
  if (wsReconnectTimer) window.clearTimeout(wsReconnectTimer);
  try { state.ws?.close(); } catch {}
});

// ---------------- Rendering ----------------
function renderProfiles() {
  const icons = {
    video_1080p60: "🎬",
    music_mp3: "🎵",
    music_flac: "💎",
    music_m4a: "🎧",
    music_opus: "🔊",
  };

  const audioSource = Boolean(state.inspected && (state.inspected.audioOnly || state.inspected.isMusic));
  const strip = els.profilesGrid.closest(".strip-row");
  const savedTools = document.querySelector(".saved-profile-tools");
  strip?.classList.toggle("hidden", !audioSource);
  savedTools?.classList.toggle("hidden", !audioSource);
  els.optResolution.value = "best";
  if (!audioSource) state.selectedProfile = "video_1080p60";
  els.profilesGrid.replaceChildren();
  const visibleProfiles = state.profiles.filter((profile) => audioSource ? profile.kind === "audio" : false);
  for (const profile of visibleProfiles) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `profile-pill${state.selectedProfile === profile.id ? " is-selected" : ""}`;
    btn.setAttribute("role", "radio");
    btn.setAttribute("aria-checked", String(state.selectedProfile === profile.id));
    btn.title = profile.description;
    btn.textContent = `${icons[profile.id] ?? "◈"} ${profile.shortLabel}`;

    btn.addEventListener("click", () => {
      state.selectedProfile = profile.id;
      renderProfiles();
      updateActionLabels();
    });
    els.profilesGrid.append(btn);
  }
}

function getCurrentDownloadPreset() {
  return {
    profile: state.selectedProfile,
    resolution: els.optResolution.value,
    metadata: els.optMetadata.checked,
    organize: els.optOrganize.checked,
    archive: els.optArchive.checked,
    sponsorBlock: els.optSponsorblock.checked,
    subtitles: els.optSubtitles.checked,
    splitChapters: els.optSplitChapters.checked,
    allowPlaylist: els.optAllowPlaylist.checked,
    deliveryMode: state.deliveryMode,
  };
}

function applyDownloadPreset(preset) {
  const validProfile = state.profiles.some((profile) => profile.id === preset.profile);
  if (validProfile) state.selectedProfile = preset.profile;
  // Old saved presets remain importable, but video quality is always extractor-selected.
  els.optResolution.value = "best";
  els.optMetadata.checked = Boolean(preset.metadata);
  els.optOrganize.checked = Boolean(preset.organize);
  els.optArchive.checked = Boolean(preset.archive);
  els.optSponsorblock.checked = Boolean(preset.sponsorBlock);
  els.optSubtitles.checked = Boolean(preset.subtitles);
  els.optSplitChapters.checked = Boolean(preset.splitChapters);
  els.optAllowPlaylist.checked = Boolean(preset.allowPlaylist);
  setDeliveryMode(preset.deliveryMode === "zip" ? "zip" : "individual");
  renderProfiles();
  updateActionLabels();
  els.proDrawer.classList.remove("hidden");
  els.proToggleBtn.setAttribute("aria-expanded", "true");
}

function renderUserPresets() {
  els.savedProfilesGrid.replaceChildren();
  for (const preset of state.userPresets) {
    const group = document.createElement("span");
    group.className = "saved-profile-item";
    const apply = makeMiniBtn(`◈ ${preset.name}`, () => applyDownloadPreset(preset));
    apply.title = "Aplicar esta configuración";
    const remove = makeMiniBtn("×", () => {
      state.userPresets = state.userPresets.filter((item) => item.id !== preset.id);
      localStorage.setItem("veyra-user-presets", JSON.stringify(state.userPresets));
      renderUserPresets();
    });
    remove.title = `Eliminar perfil ${preset.name}`;
    remove.setAttribute("aria-label", `Eliminar perfil ${preset.name}`);
    group.append(apply, remove);
    els.savedProfilesGrid.append(group);
  }
  els.savedProfilesGrid.classList.toggle("hidden", state.userPresets.length === 0);
}

function saveCurrentDownloadPreset() {
  const name = window.prompt("Nombre para este perfil personalizado:");
  if (!name || !name.trim()) return;
  const cleanName = name.trim().slice(0, 32);
  const existing = state.userPresets.find((item) => item.name.toLowerCase() === cleanName.toLowerCase());
  const preset = {
    id: existing?.id || (crypto.randomUUID?.() ?? `preset-${Date.now()}`),
    name: cleanName,
    ...getCurrentDownloadPreset(),
  };
  state.userPresets = existing
    ? state.userPresets.map((item) => item.id === existing.id ? preset : item)
    : [...state.userPresets, preset].slice(-12);
  localStorage.setItem("veyra-user-presets", JSON.stringify(state.userPresets));
  renderUserPresets();
  appendConsoleLine(`Perfil personalizado guardado: ${cleanName}`, "success");
}

function setDeliveryMode(mode) {
  state.deliveryMode = mode === "zip" ? "zip" : "individual";
  els.deliveryIndividualBtn.classList.toggle("is-active", state.deliveryMode === "individual");
  els.deliveryZipBtn.classList.toggle("is-active", state.deliveryMode === "zip");
  updateActionLabels();
}

function updateDeliverySwitchVisibility() {
  const isMultiPlaylist = Boolean(state.inspected?.isPlaylist && state.selectedEntryIndexes.size > 1);
  const canMultiFile = isMultiPlaylist || els.optSplitChapters.checked || els.optAllowPlaylist.checked;
  els.deliverySwitchWrap.classList.toggle("hidden", !canMultiFile);
  if (!canMultiFile && state.deliveryMode !== "individual") {
    setDeliveryMode("individual");
  }
}

function updateActionLabels() {
  updateDeliverySwitchVisibility();
  const profile = state.profiles.find((p) => p.id === state.selectedProfile);
  const label = profile?.shortLabel ?? "descargar";
  const isMulti = !els.deliverySwitchWrap.classList.contains("hidden");
  const suffix = isMulti && state.deliveryMode === "zip" ? " • .zip" : "";

  if (state.inspected?.isPlaylist && state.inspected.entries.length > 0) {
    const count = state.selectedEntryIndexes.size;
    els.previewDownloadBtn.disabled = count === 0;
    els.previewDownloadLabel.textContent = count > 0
      ? `descargar ${count} elemento(s) (${label}${suffix})`
      : "selecciona al menos 1 elemento";
    els.enqueueBtn.disabled = count === 0;
  } else {
    els.previewDownloadBtn.disabled = false;
    els.previewDownloadLabel.textContent = `enviar a la cola (${label}${suffix})`;
    els.enqueueBtn.disabled = false;
  }
}

function renderPreview() {
  const info = state.inspected;
  if (!info) {
    els.previewCard.classList.add("hidden");
    updateActionLabels();
    return;
  }

  els.previewCard.classList.remove("hidden");
  els.previewThumb.src = info.thumbnail || "/icon.svg";
  els.previewExtractor.textContent = info.isMusic ? "YouTube Music" : info.extractor;
  els.previewDuration.textContent = info.duration
    ? formatDuration(info.duration)
    : (info.isPlaylist ? `${info.entryCount} elementos` : "auto");
  els.previewKind.textContent = info.downloadEngine === "gallery-dl"
    ? `Publicación completa · ${info.entryCount} medios`
    : info.downloadEngine === "direct-media"
    ? `Medio directo · ${info.entryCount} archivo(s)`
    : info.isPlaylist ? "Playlist" : "Individual";
  els.previewTitle.textContent = info.title;
  els.previewUploader.textContent = info.uploader;
  if (info.compatibilityWarning) {
    els.inspectFeedback.textContent = info.compatibilityWarning;
    els.inspectFeedback.classList.remove("hidden");
  }

  if (info.downloadEngine === "gallery-dl") {
    els.playlistBox.classList.add("hidden");
  } else if (info.isPlaylist && info.entries.length > 0) {
    els.playlistBox.classList.remove("hidden");
    renderPlaylistEntries();
  } else {
    els.playlistBox.classList.add("hidden");
  }
  updateActionLabels();
}

function renderPlaylistEntries() {
  const info = state.inspected;
  if (!info) return;

  const query = els.playlistFilter.value.trim().toLowerCase();
  const filtered = info.entries.filter((e) => !query || e.title.toLowerCase().includes(query));

  els.playlistCountLabel.textContent = `${info.entries.length} elementos`;
  els.playlistSelectedLabel.textContent = `${state.selectedEntryIndexes.size} seleccionados`;

  els.playlistEntries.replaceChildren();
  for (const entry of filtered) {
    const li = document.createElement("li");
    li.className = "playlist-entry";

    const label = document.createElement("label");
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = state.selectedEntryIndexes.has(entry.index);
    cb.addEventListener("change", () => {
      if (cb.checked) state.selectedEntryIndexes.add(entry.index);
      else state.selectedEntryIndexes.delete(entry.index);
      els.playlistSelectedLabel.textContent = `${state.selectedEntryIndexes.size} seleccionadas`;
      updateActionLabels();
    });

    const num = document.createElement("span");
    num.className = "muted";
    num.textContent = String(entry.index).padStart(2, "0");

    const title = document.createElement("span");
    title.className = "playlist-entry-title";
    title.textContent = entry.title;

    const dur = document.createElement("span");
    dur.className = "muted";
    dur.textContent = entry.duration ? formatDuration(entry.duration) : "";

    label.append(cb, num, title, dur);
    li.append(label);
    els.playlistEntries.append(li);
  }
}

function renderHomeLiveStrip() {
  const activeOrRecent = state.jobs.filter((j) =>
    j.status === "queued" || j.status === "analyzing" || j.status === "downloading" || j.status === "processing"
  ).slice(0, 3);

  const completedLatest = activeOrRecent.length === 0
    ? state.jobs.filter((j) => j.status === "completed" && j.outputFile).slice(0, 2)
    : [];

  // Detect finished ZIP-requested groups to surface a 1-click ZIP button directly on Home
  const zipGroups = new Map();
  for (const j of state.jobs) {
    if (!j.groupLabel || j.options?.deliveryMode !== "zip") continue;
    if (!zipGroups.has(j.groupLabel)) zipGroups.set(j.groupLabel, { files: [], pending: 0 });
    const g = zipGroups.get(j.groupLabel);
    if (j.status === "queued" || j.status === "analyzing" || j.status === "downloading" || j.status === "processing") {
      g.pending++;
    } else if (j.status === "completed" && j.outputFile) {
      g.files.push(j.outputFile);
    }
  }
  const readyZipGroups = [...zipGroups.entries()].filter(([, g]) => g.pending === 0 && g.files.length > 0).slice(0, 2);

  const toShow = [...activeOrRecent, ...completedLatest];
  if (toShow.length === 0 && readyZipGroups.length === 0) {
    els.homeLiveStrip.classList.add("hidden");
    els.homeLiveStrip.replaceChildren();
    return;
  }

  els.homeLiveStrip.classList.remove("hidden");
  els.homeLiveStrip.replaceChildren();

  for (const [groupName, g] of readyZipGroups) {
    const zipRow = document.createElement("div");
    zipRow.className = "live-mini-row";
    const top = document.createElement("div");
    top.className = "live-mini-top";
    const title = document.createElement("span");
    title.className = "live-mini-title";
    title.textContent = `📦 ${groupName} (${g.files.length} archivos listos)`;
    const btn = makeMiniBtn("⬇ descargar .zip", () => downloadZipFiles(g.files, groupName));
    top.append(title, btn);
    zipRow.append(top);
    els.homeLiveStrip.append(zipRow);
  }

  for (const job of toShow) {
    const row = document.createElement("div");
    row.className = "live-mini-row";

    const top = document.createElement("div");
    top.className = "live-mini-top";

    const title = document.createElement("span");
    title.className = "live-mini-title";
    title.textContent = job.title;

    const right = document.createElement("div");
    right.className = "toolbar-actions";

    if (job.status === "completed" && job.outputFile) {
      const isAudio = /\.(mp3|flac|m4a|m4b|opus|aac|ogg|oga|wav|aiff|aif|wma|amr|ape|wv|tta|ac3|eac3|dts|caf|au|ra)$/i.test(job.outputFile);
      const isImage = /\.(jpg|jpeg|jfif|png|webp|gif|bmp|tif|tiff|heic|heif|avif|jxl)$/i.test(job.outputFile);
      const preview = isImage
        ? makeMiniBtn("▧", () => window.open(`/api/files/stream?file=${encodeURIComponent(job.outputFile)}`, "_blank", "noopener"))
        : makeMiniBtn("▶", () => openPlayer(job.title, job.outputFile, isAudio ? "audio" : "video"));
      right.append(preview);
      const dl = document.createElement("a");
      dl.className = "btn-mini";
      dl.href = `/api/files/download?file=${encodeURIComponent(job.outputFile)}`;
      dl.textContent = "⬇";
      right.append(dl);
    } else {
      const metric = document.createElement("span");
      metric.className = "muted";
      metric.textContent = `${job.progress.toFixed(0)}% • ${job.speed}`;
      right.append(metric, makeMiniBtn("✕", () => apiAction(`/api/queue/${job.id}/cancel`, "POST"), "btn-danger"));
    }

    top.append(title, right);
    row.append(top);

    if (job.status !== "completed") {
      const track = document.createElement("div");
      track.className = "progress-track";
      const fill = document.createElement("div");
      fill.className = "progress-fill";
      fill.style.width = `${Math.max(0, Math.min(100, Math.round(job.progress)))}%`;
      track.setAttribute("role", "progressbar");
      track.setAttribute("aria-label", `Progreso de ${job.title}`);
      track.setAttribute("aria-valuemin", "0");
      track.setAttribute("aria-valuemax", "100");
      track.setAttribute("aria-valuenow", String(Math.round(job.progress)));
      track.append(fill);
      row.append(track);
    }

    els.homeLiveStrip.append(row);
  }
}

function renderHomeDashboard() {
  const activeCount = state.jobs.filter((job) => ["queued", "analyzing", "downloading", "processing"].includes(job.status)).length;
  els.homeQueueStat.textContent = String(activeCount);
  els.homeLibraryStat.textContent = String(state.files.length);
  els.homeCompletedStat.textContent = String(state.jobs.filter((job) => job.status === "completed").length);

  els.homeActivityFeed.replaceChildren();
  const recent = state.jobs.slice(0, 4);
  if (!recent.length) {
    const empty = document.createElement("div");
    empty.className = "activity-empty";
    const icon = document.createElement("span"); icon.className = "activity-empty-icon"; icon.textContent = "◈";
    const title = document.createElement("strong"); title.textContent = "Tu espacio está en calma";
    const note = document.createElement("small"); note.textContent = "Cuando inicies una tarea, aparecerá aquí.";
    empty.append(icon, title, note);
    els.homeActivityFeed.append(empty);
    return;
  }

  for (const job of recent) {
    const row = document.createElement("div"); row.className = "activity-row";
    const mark = document.createElement("span");
    mark.className = `activity-mark activity-${job.status || "queued"}`;
    mark.textContent = job.status === "completed" ? "✓" : job.status === "failed" ? "!" : job.status === "processing" ? "⚙" : "↗";
    const copy = document.createElement("div"); copy.className = "activity-copy";
    const title = document.createElement("strong"); title.textContent = job.title || "Tarea multimedia";
    const detail = document.createElement("small");
    detail.textContent = job.status === "completed" ? "Completado" : job.status === "failed" ? "Necesita atención" : job.status === "processing" ? (job.phase || "Procesando archivo") : job.status === "downloading" ? `${Math.round(job.progress || 0)}% · ${job.speed || "Descargando"}` : job.status === "analyzing" ? "Analizando fuente" : "En cola";
    copy.append(title, detail);
    row.append(mark, copy);
    els.homeActivityFeed.append(row);
  }
}

function updateQueueToolbar() {
  els.pauseQueueBtn.textContent = state.queuePaused ? "▶ reanudar" : "⏸ pausar";
  const activeCount = state.jobs.filter((j) =>
    j.status === "queued" || j.status === "analyzing" || j.status === "downloading" || j.status === "processing"
  ).length;
  els.queueCountBadge.textContent = String(activeCount || state.jobs.length);
}

function renderQueueGroupsBar() {
  const groups = new Map();
  for (const job of state.jobs) {
    if (!job.groupLabel) continue;
    if (!groups.has(job.groupLabel)) {
      groups.set(job.groupLabel, { files: [], total: 0, pending: 0, wantZip: false });
    }
    const g = groups.get(job.groupLabel);
    g.total++;
    if (job.options?.deliveryMode === "zip") g.wantZip = true;
    if (job.status === "queued" || job.status === "analyzing" || job.status === "downloading" || job.status === "processing") {
      g.pending++;
    }
    if (job.status === "completed" && job.outputFile) {
      g.files.push(job.outputFile);
    }
  }

  const readyGroups = [...groups.entries()].filter(([, g]) => g.files.length >= 2);
  els.queueGroupsBar.replaceChildren();
  if (readyGroups.length === 0) {
    els.queueGroupsBar.classList.add("hidden");
    return;
  }

  els.queueGroupsBar.classList.remove("hidden");
  const lbl = document.createElement("span");
  lbl.className = "muted";
  lbl.textContent = "paquetes .zip listos:";
  els.queueGroupsBar.append(lbl);

  for (const [groupName, g] of readyGroups) {
    const btn = makeMiniBtn(`📦 ${groupName} (${g.files.length})`, () =>
      downloadZipFiles(g.files, groupName)
    );
    els.queueGroupsBar.append(btn);
  }
}

async function decideProcessedOutput(input, output, action, onDone = () => {}) {
  if (!input || !output) return;
  const labels = { keep: "conservar ambas versiones", replace: "reemplazar el original (con respaldo automático)", discard: "eliminar el resultado procesado" };
  if (!window.confirm(`¿Confirmas ${labels[action]}?`)) return;
  try {
    const result = await apiFetch("/api/studio/resolve-output", { method: "POST", body: JSON.stringify({ input, output, action }) });
    onDone(result);
    await loadLibrary();
  } catch (error) {
    window.alert(error instanceof Error ? error.message : String(error));
  }
}

function renderQueue() {
  updateQueueToolbar();
  renderQueueGroupsBar();
  els.queueList.replaceChildren();

  if (state.jobs.length === 0) {
    els.queueEmpty.classList.remove("hidden");
    return;
  }
  els.queueEmpty.classList.add("hidden");

  for (const job of state.jobs) {
    const card = document.createElement("article");
    card.className = "job-card";

    const top = document.createElement("div");
    top.className = "job-top";

    const left = document.createElement("div");
    left.className = "job-head-left";

    const img = document.createElement("img");
    img.className = "job-thumb";
    img.src = job.thumbnail || "/icon.svg";
    img.alt = "";

    const titleWrap = document.createElement("div");
    titleWrap.className = "job-title-wrap";

    const title = document.createElement("p");
    title.className = "job-title";
    title.textContent = job.title;

    const sub = document.createElement("div");
    sub.className = "job-sub";
    const profileObj = state.profiles.find((p) => p.id === job.options?.profile);
    const taskLabel = job.taskType === "direct_media_download"
      ? `🌐 Medio directo · ${job.extension || "archivo"}`
      : job.taskType === "gallery_download"
      ? "🖼 Publicación / carrusel"
      : job.taskType === "video_compression"
      ? `🎬 Compresión · ${job.compressionOptions?.profile || "balanced"}`
      : job.taskType === "studio_operation"
      ? `🛠 Studio · ${job.studioOperation || "operación"}`
      : job.taskType === "workflow"
      ? `⛓ Workflow · ${(job.workflowSteps || []).length} pasos`
      : (profileObj?.shortLabel ?? job.options?.profile);
    const batchLabel = job.batchTotal > 1 ? `Lote ${job.batchIndex}/${job.batchTotal}` : "";
    sub.textContent = [taskLabel, batchLabel, job.groupLabel, job.phase]
      .filter(Boolean)
      .join(" • ");

    titleWrap.append(title, sub);
    left.append(img, titleWrap);

    const statusBadge = document.createElement("span");
    statusBadge.className = `job-status is-${job.status}`;
    statusBadge.textContent = formatStatusBadge(job.status);

    top.append(left, statusBadge);
    card.append(top);

    if (job.status === "downloading" || job.status === "processing" || job.status === "analyzing") {
      const track = document.createElement("div");
      track.className = "progress-track";
      const fill = document.createElement("div");
      fill.className = "progress-fill";
      fill.style.width = `${Math.max(0, Math.min(100, Math.round(job.progress)))}%`;
      track.setAttribute("role", "progressbar");
      track.setAttribute("aria-label", `Progreso de ${job.title}`);
      track.setAttribute("aria-valuemin", "0");
      track.setAttribute("aria-valuemax", "100");
      track.setAttribute("aria-valuenow", String(Math.round(job.progress)));
      track.append(fill);
      card.append(track);

      const phase = document.createElement("p");
      phase.className = "job-phase-label";
      phase.textContent = job.status === "analyzing" ? "Analizando la fuente…" : job.status === "processing" ? (job.phase || "Procesando el archivo…") : (job.phase || "Descargando contenido…");
      card.append(phase);

      const metrics = document.createElement("div");
      metrics.className = "job-metrics";
      const leftM = document.createElement("span");
      leftM.textContent = `${job.progress.toFixed(1)}% • ${job.totalSize}`;
      const rightM = document.createElement("span");
      rightM.textContent = `${job.speed} • ETA ${job.eta}`;
      metrics.append(leftM, rightM);
      card.append(metrics);
    }

    if (job.error) {
      const errP = document.createElement("p");
      errP.className = "error-text";
      errP.textContent = explainError(job.error);
      card.append(errP);
      if (job.errorCauses?.length) {
        const why = document.createElement("p");
        why.className = "muted small-note";
        why.textContent = "Posibles motivos: " + job.errorCauses.join(" • ");
        card.append(why);
      }
      if (job.errorTips?.length) {
        const tip = document.createElement("p");
        tip.className = "muted small-note";
        tip.textContent = "Prueba: " + job.errorTips.join(" • ");
        card.append(tip);
      }
    }

    const actions = document.createElement("div");
    actions.className = "job-actions";

    if (job.status === "queued") {
      actions.append(makeMiniBtn("↑ priorizar", () => apiAction(`/api/queue/${job.id}/prioritize`, "POST")));
    }
    if (job.status === "queued" || job.status === "analyzing" || job.status === "downloading" || job.status === "processing") {
      actions.append(makeMiniBtn("✕ cancelar", () => apiAction(`/api/queue/${job.id}/cancel`, "POST"), "btn-danger"));
    }
    if (job.status === "failed" || job.status === "cancelled") {
      actions.append(
        makeMiniBtn("↻ reintentar", () => apiAction(`/api/queue/${job.id}/retry`, "POST")),
        makeMiniBtn("🗑 quitar", () => apiAction(`/api/queue/${job.id}`, "DELETE")),
      );
    }
    if (job.status === "completed") {
      if (!job.taskType || job.taskType === "download") {
        actions.append(makeMiniBtn("↻ repetir descarga", () => repeatDownloadJob(job)));
      }
      if (job.outputFiles && job.outputFiles.length > 1) {
        actions.append(makeMiniBtn(`📦 .zip (${job.outputFiles.length})`, () =>
          downloadZipFiles(job.outputFiles, job.title)
        ));
      }
      if (job.outputFile) {
        const isAudio = /\.(mp3|flac|m4a|m4b|opus|aac|ogg|oga|wav|aiff|aif|wma|amr|ape|wv|tta|ac3|eac3|dts|caf|au|ra)$/i.test(job.outputFile);
        const isImage = /\.(jpg|jpeg|jfif|png|webp|gif|bmp|tif|tiff|heic|heif|avif|jxl)$/i.test(job.outputFile);
        const dlLink = document.createElement("a");
        dlLink.className = "btn-mini";
        dlLink.href = `/api/files/download?file=${encodeURIComponent(job.outputFile)}`;
        dlLink.textContent = "⬇ individual";
        const previewAction = isImage
          ? makeMiniBtn("▧ ver imagen", () => window.open(`/api/files/stream?file=${encodeURIComponent(job.outputFile)}`, "_blank", "noopener"))
          : makeMiniBtn("▶ reproducir", () => openPlayer(job.title, job.outputFile, isAudio ? "audio" : "video"));
        actions.append(previewAction, dlLink);
      }
      if (job.sourceFile && job.outputFile && ["studio_operation", "video_compression", "workflow"].includes(job.taskType)) {
        if (!job.outputDecision) {
          actions.append(
            makeMiniBtn("✓ conservar ambas", () => decideProcessedOutput(job.sourceFile, job.outputFile, "keep", () => { job.outputDecision = "keep"; renderQueue(); })),
            makeMiniBtn("↻ reemplazar original", () => decideProcessedOutput(job.sourceFile, job.outputFile, "replace", (result) => { job.outputDecision = "replace"; job.outputFile = result.output; renderQueue(); })),
            makeMiniBtn("🗑 descartar resultado", () => decideProcessedOutput(job.sourceFile, job.outputFile, "discard", () => { job.outputDecision = "discard"; job.outputFile = undefined; renderQueue(); }), "btn-danger"),
          );
        } else {
          const decision = document.createElement("span");
          decision.className = "muted small-note";
          decision.textContent = job.outputDecision === "keep" ? "Ambas versiones conservadas." : job.outputDecision === "replace" ? "Original reemplazado; respaldo guardado en Estudio/Respaldo/." : "Resultado procesado eliminado.";
          actions.append(decision);
        }
      }
      actions.append(makeMiniBtn("✕ ocultar", () => apiAction(`/api/queue/${job.id}`, "DELETE")));
    }

    if (actions.childNodes.length > 0) card.append(actions);
    els.queueList.append(card);
  }
}

function renderLibrary() {
  const query = els.librarySearch.value.trim().toLowerCase();
  const kindFilter = els.libraryKindFilter.value;
  let collectionFilter = els.libraryCollectionFilter.value;
  const collections = [...new Set(state.files.map((file) => file.collection).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
  els.libraryCollectionFilter.replaceChildren(new Option("todas las colecciones", "all"));
  for (const collection of collections) els.libraryCollectionFilter.add(new Option(collection, collection));
  if ([...els.libraryCollectionFilter.options].some((option) => option.value === collectionFilter)) {
    els.libraryCollectionFilter.value = collectionFilter;
  } else {
    collectionFilter = "all";
    els.libraryCollectionFilter.value = "all";
  }
  const filtered = state.files.filter((f) => {
    const searchable = `${f.relativePath} ${(f.tags || []).join(" ")} ${f.collection || ""} ${f.notes || ""}`.toLowerCase();
    const matchesQuery = !query || searchable.includes(query);
    const matchesKind = kindFilter === "all" || (kindFilter === "favorites" ? state.favoriteFiles.has(f.relativePath) : f.kind === kindFilter);
    const matchesCollection = collectionFilter === "all" || (f.collection || "") === collectionFilter;
    return matchesQuery && matchesKind && matchesCollection;
  });
  const sort = els.librarySort.value;
  filtered.sort((a, b) => {
    if (sort === "oldest") return a.modifiedAt - b.modifiedAt;
    if (sort === "largest") return b.size - a.size;
    if (sort === "name") return a.name.localeCompare(b.name, "es", { sensitivity: "base" });
    return b.modifiedAt - a.modifiedAt;
  });

  els.libraryCountBadge.textContent = String(state.files.length);
  els.libraryList.replaceChildren();

  // Folder quick ZIP chips (only for folders with more than 1 file)
  const folders = new Map();
  for (const f of state.files) {
    const slash = f.relativePath.indexOf("/");
    if (slash > 0) {
      const folder = f.relativePath.slice(0, slash);
      folders.set(folder, (folders.get(folder) ?? 0) + 1);
    }
  }
  const multiFileFolders = [...folders.entries()].filter(([, count]) => count > 1);
  els.libraryFoldersBar.replaceChildren();
  if (multiFileFolders.length > 0) {
    els.libraryFoldersBar.classList.remove("hidden");
    const lbl = document.createElement("span");
    lbl.className = "muted";
    lbl.textContent = "carpetas en .zip:";
    els.libraryFoldersBar.append(lbl);
    for (const [folder, count] of multiFileFolders) {
      const a = document.createElement("a");
      a.className = "chip chip-accent";
      a.href = `/api/files/zip?folder=${encodeURIComponent(folder)}`;
      a.textContent = `📦 ${folder} (${count})`;
      els.libraryFoldersBar.append(a);
    }
  } else {
    els.libraryFoldersBar.classList.add("hidden");
  }

  updateSelectedZipButton();

  if (filtered.length === 0) {
    els.libraryEmpty.classList.remove("hidden");
    return;
  }
  els.libraryEmpty.classList.add("hidden");

  for (const file of filtered) {
    const card = document.createElement("article");
    card.className = "file-card";

    const leftWrap = document.createElement("div");
    leftWrap.className = "file-check-wrap";

    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = state.selectedLibraryFiles.has(file.relativePath);
    cb.setAttribute("aria-label", `Seleccionar ${file.name} para ZIP`);
    cb.addEventListener("change", () => {
      if (cb.checked) state.selectedLibraryFiles.add(file.relativePath);
      else state.selectedLibraryFiles.delete(file.relativePath);
      if (cb.checked && state.selectedLibraryFiles.size === 1) {
        els.libraryTagsInput.value = (file.tags || []).join(", ");
        els.libraryCollectionInput.value = file.collection || "";
        els.libraryNotesInput.value = file.notes || "";
      } else if (!state.selectedLibraryFiles.size) {
        els.libraryTagsInput.value = "";
        els.libraryCollectionInput.value = "";
        els.libraryNotesInput.value = "";
      }
      updateSelectedZipButton();
    });

    const info = document.createElement("div");
    info.className = "file-info";

    const name = document.createElement("p");
    name.className = "file-name";
    name.textContent = `${file.kind === "audio" ? "🎵" : file.kind === "video" ? "🎬" : "🖼️"} ${file.name}`;

    const meta = document.createElement("div");
    meta.className = "file-meta";
    meta.textContent = `${file.ext} • ${formatBytes(file.size)} • ${file.relativePath}`;

    info.append(name, meta);
    if (file.collection || (file.tags || []).length) {
      const labels = document.createElement("div");
      labels.className = "library-labels";
      if (file.collection) { const collection = document.createElement("span"); collection.className = "chip chip-accent"; collection.textContent = `▣ ${file.collection}`; labels.append(collection); }
      for (const tag of (file.tags || []).slice(0, 8)) { const chip = document.createElement("span"); chip.className = "chip"; chip.textContent = `#${tag}`; labels.append(chip); }
      info.append(labels);
    }
    if (file.notes) { const note = document.createElement("p"); note.className = "library-note"; note.textContent = file.notes; info.append(note); }
    leftWrap.append(cb, info);

    const actions = document.createElement("div");
    actions.className = "file-actions";

    const playBtn = makeMiniBtn(file.kind === "image" ? "▧" : "▶", () => {
      if (file.kind === "image") window.open(`/api/files/stream?file=${encodeURIComponent(file.relativePath)}`, "_blank", "noopener");
      else openPlayer(file.name, file.relativePath, file.kind);
    });
    playBtn.title = file.kind === "image" ? "Ver imagen" : "Reproducir";

    const dl = document.createElement("a");
    dl.className = "btn-mini";
    dl.href = `/api/files/download?file=${encodeURIComponent(file.relativePath)}`;
    dl.textContent = "⬇";
    dl.title = "Descargar individual";

    const detailsBtn = makeMiniBtn("ⓘ", () => void showMediaDetails(file));
    detailsBtn.title = "Ver metadatos y detalles";

    const studioBtn = makeMiniBtn("⚡ Studio", () => {
      switchView("studio");
      els.studioFile.value = file.relativePath;
      updateStudioOperationAvailability();
    });
    studioBtn.title = "Abrir este archivo en Studio";

    const favoriteBtn = makeMiniBtn(state.favoriteFiles.has(file.relativePath) ? "★" : "☆", () => {
      if (state.favoriteFiles.has(file.relativePath)) state.favoriteFiles.delete(file.relativePath);
      else state.favoriteFiles.add(file.relativePath);
      localStorage.setItem("veyra-favorites", JSON.stringify([...state.favoriteFiles]));
      renderLibrary();
    }, `favorite-btn${state.favoriteFiles.has(file.relativePath) ? " is-favorite" : ""}`);
    favoriteBtn.title = state.favoriteFiles.has(file.relativePath) ? "Quitar de favoritos" : "Añadir a favoritos";

    const delBtn = makeMiniBtn("🗑", async () => {
      state.selectedLibraryFiles.delete(file.relativePath);
      state.favoriteFiles.delete(file.relativePath);
      localStorage.setItem("veyra-favorites", JSON.stringify([...state.favoriteFiles]));
      await apiAction(`/api/files?file=${encodeURIComponent(file.relativePath)}`, "DELETE");
      await loadLibrary();
    }, "btn-danger");
    delBtn.title = "Eliminar archivo";

    actions.append(playBtn, detailsBtn, studioBtn, favoriteBtn, dl, delBtn);
    card.append(leftWrap, actions);
    els.libraryList.append(card);
  }
}

async function applyLibraryAnnotations() {
  const files = [...state.selectedLibraryFiles];
  if (!files.length) return;
  const tags = els.libraryTagsInput.value.split(",").map((tag) => tag.trim()).filter(Boolean).slice(0, 20);
  els.libraryApplyLabelsBtn.disabled = true;
  try {
    await apiFetch("/api/library/annotations", { method: "POST", body: JSON.stringify({ files, tags, collection: els.libraryCollectionInput.value.trim(), notes: els.libraryNotesInput.value.trim() }) });
    await loadLibrary();
    appendConsoleLine(`Biblioteca: organización aplicada a ${files.length} archivo(s).`, "success");
  } catch (error) {
    appendConsoleLine(error instanceof Error ? error.message : String(error), "error");
  } finally {
    els.libraryApplyLabelsBtn.disabled = false;
    updateSelectedZipButton();
  }
}

function getWorkflowSteps() {
  return [...document.querySelectorAll("[data-workflow-step]")].map((select) => select.value).filter(Boolean);
}

function populateWorkflowPresets() {
  els.workflowPresets.replaceChildren(new Option("seleccionar plantilla…", ""));
  const builtins = [
    { name: "Vídeo · convertir y comprimir", steps: ["to_mp4", "compress_mp4"] },
    { name: "Audio · normalizar y convertir OPUS", steps: ["normalize_mp3", "to_opus"] },
    { name: "Miniatura · generar WebP", steps: ["thumbnail", "to_webp"] },
  ];
  const all = [...builtins, ...state.workflowPresets];
  all.forEach((preset, index) => els.workflowPresets.add(new Option(preset.name, String(index))));
  els.workflowPresets.dataset.presets = JSON.stringify(all);
}

async function runWorkflowBatch() {
  const files = getSelectedStudioFiles();
  const steps = getWorkflowSteps();
  const name = els.workflowName.value.trim() || "Workflow personal";
  if (!files.length) { els.workflowStatus.textContent = "Selecciona al menos un archivo en la biblioteca de Studio."; return; }
  if (steps.length < 2 || steps.length > 4) { els.workflowStatus.textContent = "Define entre 2 y 4 operaciones."; return; }
  els.workflowRunBtn.disabled = true;
  els.workflowStatus.textContent = `Validando y añadiendo ${files.length} workflow(s) a la cola…`;
  try {
    const result = await apiFetch("/api/queue/workflow-batch", { method: "POST", body: JSON.stringify({ files, name, steps }) });
    els.workflowStatus.textContent = `${result.count} workflow(s) añadidos · ${steps.length} pasos por archivo. El avance aparecerá en la cola.`;
    appendConsoleLine(`Workflow «${name}»: ${result.count} archivo(s), ${steps.length} pasos.`, "success");
    switchView("queue");
  } catch (error) {
    els.workflowStatus.textContent = error instanceof Error ? error.message : String(error);
  } finally { els.workflowRunBtn.disabled = false; }
}

function saveWorkflowPreset() {
  const name = els.workflowName.value.trim();
  const steps = getWorkflowSteps();
  if (!name || steps.length < 2 || steps.length > 4) {
    els.workflowStatus.textContent = "Escribe un nombre y define entre 2 y 4 pasos para guardar la plantilla.";
    return;
  }
  const preset = { name: name.slice(0, 60), steps };
  state.workflowPresets = [...state.workflowPresets.filter((item) => item.name.toLowerCase() !== preset.name.toLowerCase()), preset].slice(-30);
  localStorage.setItem("veyra-workflow-presets", JSON.stringify(state.workflowPresets));
  populateWorkflowPresets();
  els.workflowStatus.textContent = `Plantilla «${preset.name}» guardada en este navegador.`;
}

function updateSelectedZipButton() {
  const count = state.selectedLibraryFiles.size;
  els.libZipSelectedBtn.classList.toggle("hidden", count < 2);
  els.libZipSelectedBtn.textContent = `📦 descargar selección (${count}) .zip`;
  if (els.librarySelectionCount) els.librarySelectionCount.textContent = `${count} seleccionado(s)`;
  if (els.libraryApplyLabelsBtn) els.libraryApplyLabelsBtn.disabled = count === 0;
}

function appendConsoleLine(line, level = "info") {
  els.consoleStatus.textContent = line.slice(0, 48);
  const div = document.createElement("div");
  div.className = `log-line is-${level}`;
  div.textContent = line;
  els.consoleLog.append(div);
  while (els.consoleLog.children.length > 140) {
    els.consoleLog.removeChild(els.consoleLog.firstChild);
  }
  els.consoleLog.scrollTop = els.consoleLog.scrollHeight;
}

function openPlayer(title, relativePath, kind) {
  const src = `/api/files/stream?file=${encodeURIComponent(relativePath)}`;
  els.playerBar.classList.remove("hidden");
  els.playerTitle.textContent = title;
  els.playerSub.textContent = relativePath;
  els.playerDownloadLink.href = `/api/files/download?file=${encodeURIComponent(relativePath)}`;

  if (kind === "video") {
    els.playerKindIcon.textContent = "🎬";
    els.audioPlayer.pause();
    els.audioPlayer.classList.add("hidden");
    els.videoPlayer.classList.remove("hidden");
    els.videoPlayer.src = src;
    void els.videoPlayer.play().catch(() => {});
  } else {
    els.playerKindIcon.textContent = "🎵";
    els.videoPlayer.pause();
    els.videoPlayer.classList.add("hidden");
    els.audioPlayer.classList.remove("hidden");
    els.audioPlayer.src = src;
    void els.audioPlayer.play().catch(() => {});
  }
}

// ---------------- Actions ----------------
async function downloadZipFiles(files, archiveName) {
  if (!files || files.length === 0) return;
  try {
    appendConsoleLine(`Creando ZIP por streaming (${files.length} archivos)…`, "info");
    const result = await apiFetch("/api/files/zip", {
      method: "POST",
      body: JSON.stringify({ files, archiveName }),
    });
    const link = document.createElement("a");
    link.href = `/api/files/download?file=${encodeURIComponent(result.output)}`;
    link.download = result.output.split("/").at(-1);
    document.body.append(link);
    link.click();
    link.remove();
    appendConsoleLine(`ZIP creado: ${result.output} · ${formatBytes(result.outputSize)}`, "success");
    await loadLibrary();
  } catch (err) {
    appendConsoleLine(err instanceof Error ? err.message : String(err), "error");
  }
}

async function captureClipboardLink() {
  try {
    const text = await navigator.clipboard.readText();
    const url = text.trim().split(/\r?\n/).find((line) => /^https?:\/\//i.test(line));
    if (url) {
      els.urlInput.value = url;
      await inspectCurrentUrl();
      return;
    }
  } catch {
    // Clipboard access can be unavailable outside a secure context or without permission.
  }
  els.urlInput.focus();
  els.inspectFeedback.textContent = "Pega el enlace con Ctrl + V o concede permiso al portapapeles.";
  els.inspectFeedback.classList.remove("hidden");
}

async function inspectCurrentUrl() {
  const url = els.urlInput.value.trim();
  if (!url) return;

  els.inspectFeedback.classList.add("hidden");
  els.inspectBtn.disabled = true;

  try {
    const result = await apiFetch("/api/inspect", {
      method: "POST",
      body: JSON.stringify({ url }),
    });
    state.inspected = result;
    state.selectedEntryIndexes = new Set(result.entries.map((e) => e.index));
    if ((result.isMusic || result.audioOnly) && !state.selectedProfile.startsWith("music_")) {
      state.selectedProfile = "music_mp3";
      els.optOrganize.checked = true;
    }
    if (!result.isMusic && !result.audioOnly) state.selectedProfile = "video_1080p60";
    els.optResolution.value = "best";
    renderProfiles();
    renderPreview();
  } catch (err) {
    state.inspected = null;
    renderPreview();
    els.inspectFeedback.textContent = err instanceof Error ? err.message : String(err);
    els.inspectFeedback.classList.remove("hidden");
  } finally {
    els.inspectBtn.disabled = false;
  }
}

async function enqueueCurrent() {
  const rawUrl = els.urlInput.value.trim();
  if (!rawUrl) {
    els.inspectFeedback.textContent = "pega primero un enlace válido.";
    els.inspectFeedback.classList.remove("hidden");
    return;
  }
  els.inspectFeedback.classList.add("hidden");

  const options = {
    profile: (state.inspected?.audioOnly || state.inspected?.isMusic) ? state.selectedProfile : "video_1080p60",
    resolutionCap: "best",
    clipStart: els.optClipStart.value.trim(),
    clipEnd: els.optClipEnd.value.trim(),
    sponsorBlock: els.optSponsorblock.checked,
    subtitles: els.optSubtitles.checked,
    splitChapters: els.optSplitChapters.checked,
    embedMetadata: els.optMetadata.checked,
    embedThumbnail: els.optMetadata.checked,
    squareCover: els.optMetadata.checked,
    organizeByArtist: els.optOrganize.checked,
    useArchive: els.optArchive.checked,
    allowPlaylist: els.optAllowPlaylist.checked,
    deliveryMode: state.deliveryMode,
  };

  let items = [];
  if (state.inspected?.downloadEngine === "gallery-dl") {
    items = [{
      url: rawUrl,
      title: state.inspected?.title || rawUrl,
      extractor: "gallery-dl",
      engine: "gallery-dl",
    }];
  } else if (state.inspected?.downloadEngine === "direct-media" && state.inspected.entries.length > 0) {
    items = state.inspected.entries
      .filter((entry) => state.selectedEntryIndexes.has(entry.index))
      .map((entry) => ({
        url: entry.url,
        title: entry.title,
        extractor: state.inspected.extractor,
        engine: "direct-media",
        extension: entry.extension,
        mediaKind: entry.mediaKind,
        referer: state.inspected.url,
      }));
  } else if (state.inspected?.isPlaylist && state.inspected.entries.length > 0) {
    items = state.inspected.entries
      .filter((e) => state.selectedEntryIndexes.has(e.index))
      .map((e) => ({
        url: e.url,
        title: e.title,
        thumbnail: e.thumbnail || state.inspected.thumbnail,
        extractor: state.inspected.extractor,
        groupLabel: state.inspected.title,
      }));
  } else {
    items = [{
      url: rawUrl,
      title: state.inspected?.title || rawUrl,
      thumbnail: state.inspected?.thumbnail,
      extractor: state.inspected?.extractor,
    }];
  }

  try {
    await apiFetch("/api/queue", {
      method: "POST",
      body: JSON.stringify({ items, options }),
    });
    els.urlInput.value = "";
    state.inspected = null;
    renderPreview();
  } catch (err) {
    els.inspectFeedback.textContent = err instanceof Error ? err.message : String(err);
    els.inspectFeedback.classList.remove("hidden");
  }
}

async function apiAction(path, method) {
  try {
    await apiFetch(path, { method });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    appendConsoleLine(message, "error");
    showToast(message, "error");
  }
}

async function repeatDownloadJob(job) {
  if (!job || (job.taskType && job.taskType !== "download")) {
    showToast("La repetición directa está disponible para descargas de enlaces. Para operaciones de Studio, vuelve a seleccionar el archivo y su herramienta.", "info");
    return;
  }
  try {
    const result = await apiFetch("/api/queue", {
      method: "POST",
      body: JSON.stringify({
        items: [{ url: job.url, title: job.title, thumbnail: job.thumbnail, extractor: job.extractor }],
        options: job.options,
      }),
    });
    showToast(`«${job.title}» se añadió de nuevo a la cola.`, "success");
    switchView("queue");
    appendConsoleLine(`Repetición añadida: ${job.title}`, "success");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    appendConsoleLine(message, "error");
    showToast(message, "error");
  }
}

async function loadAppInfo() {
  const info = await apiFetch("/api/info", { timeoutMs: 30000 });
  state.profiles = info.profiles ?? [];
  state.selectedProfile = info.settings?.defaultProfile ?? "video_1080p60";

  els.setDownloadsDir.value = info.settings.downloadsDir;
  els.setDownloadsDir.readOnly = true;
  els.setDownloadsDir.title = "La carpeta se cambia localmente en data/settings.json con Veyra cerrado.";
  els.setConcurrent.value = String(info.settings.maxConcurrent);
  els.setDownloadRate.value = info.settings.downloadRateLimit || "";
  els.setDefaultRes.value = "best";
  els.optResolution.value = "best";
  els.setCookiesBrowser.value = info.settings.cookiesBrowser;
  els.setCookiesFile.value = info.settings.cookiesFilePath || "";
  els.cookiesFileRow.classList.toggle("hidden", info.settings.cookiesBrowser !== "file");
  els.setCookiesProfile.value = info.settings.cookiesProfile || "";
  els.cookiesProfileRow.classList.toggle(
    "hidden",
    info.settings.cookiesBrowser === "none" || info.settings.cookiesBrowser === "file",
  );
  els.setTgEnabled.checked = info.settings.telegramBotEnabled ?? true;
  els.setTgToken.value = "";
  els.setTgIds.value = info.settings.telegramAllowedIds || "";
  els.setTgMode.value = info.settings.telegramMode || "buttons";
  els.setTgProfile.value = info.settings.telegramDefaultProfile || "music_mp3";
  els.setTgProgress.checked = info.settings.telegramShowProgress ?? true;
  els.setTgPlaylists.checked = info.settings.telegramAllowPlaylists ?? true;
  els.setTgMaxPl.value = String(info.settings.telegramMaxPlaylistItems || 15);
  els.setTgKeep.checked = info.settings.telegramKeepFiles ?? false;
  els.setGiphyKey.value = "";
  els.setGiphyKey.placeholder = info.settings.hasGiphyApiKey ? "clave guardada · escribe otra para reemplazarla" : "pega tu API key de GIPHY";
  els.clearGiphyKeyBtn.classList.toggle("hidden", !info.settings.hasGiphyApiKey);
  els.clearTgTokenBtn.classList.toggle("hidden", !info.settings.hasTelegramToken);
  els.tgTokenHint.textContent = info.settings.hasTelegramToken
    ? "token guardado. Déjalo vacío para mantenerlo o escribe uno nuevo."
    : "crea un bot con @BotFather y pega aquí el token.";

  const tg = info.telegram;
  els.tgTabDot.className = "tg-dot";
  if (!tg?.enabled) {
    els.tgStatusBadge.textContent = "inactivo";
  } else if (tg.connected) {
    els.tgStatusBadge.textContent = `✓ conectado como @${tg.username || "bot"}`;
    els.tgTabDot.classList.add("is-online");
  } else {
    els.tgStatusBadge.textContent = `⚠ ${tg.error || "conectando…"}`;
    els.tgTabDot.classList.add("is-error");
  }

  els.engineVersions.textContent = `yt-dlp ${info.engines.ytDlp} • FFmpeg ${info.engines.ffmpeg} • gallery-dl ${info.engines.galleryDl || "opcional"}`;

  renderProfiles();
  updateActionLabels();
}

let libraryRequestId = 0;
let libraryRequestController = null;
async function loadLibrary() {
  const requestId = ++libraryRequestId;
  libraryRequestController?.abort();
  const controller = new AbortController();
  libraryRequestController = controller;
  try {
    const data = await apiFetch("/api/files", { timeoutMs: 60000, signal: controller.signal });
    if (requestId !== libraryRequestId) return false;
    state.files = Array.isArray(data.files) ? data.files : [];
    renderLibrary(); renderStudioFileOptions(); renderHomeDashboard();
    return true;
  } catch (error) {
    if (controller.signal.aborted || requestId !== libraryRequestId) return false;
    const message = error instanceof Error ? error.message : String(error);
    if (!state.files.length && els.studioFile) els.studioFile.replaceChildren(new Option("No se pudo cargar la biblioteca. Vuelve a entrar o reintenta.", ""));
    if (["studio", "library"].includes(state.activeView)) showToast(`Biblioteca no disponible: ${message}`, "error", 6500);
    console.warn("Veyra: no se pudo actualizar la biblioteca:", error);
    return false;
  } finally {
    if (requestId === libraryRequestId) libraryRequestController = null;
  }
}


function maybeNotifyCompletion(job) {
  if (!els.notifyOnComplete.checked) return;
  const body = `${job.title || "Descarga"} terminó correctamente.`;
  const nativeNotify = window.__TAURI__?.notification?.sendNotification;
  if (typeof nativeNotify === "function") {
    try { nativeNotify({ title: "Veyra", body }); return; } catch (error) { console.debug("Veyra: notificación nativa no disponible:", error); }
  }
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  try { new Notification("Veyra", { body, icon: "/icon.svg" }); }
  catch { /* algunos entornos bloquean las notificaciones del WebView */ }
}

async function showMediaDetails(file) {
  state.detailFile = file.relativePath;
  els.mediaDetailsTitle.textContent = "detalles multimedia";
  els.mediaDetailsFile.textContent = `${file.name} · ${formatBytes(file.size)}`;
  els.mediaDetailsMeta.replaceChildren();
  addSystemRow(els.mediaDetailsMeta, "Estado", "Leyendo metadatos con FFprobe…");
  els.mediaDetailsDialog.showModal();
  try {
    const metadata = await apiFetch(`/api/files/metadata?file=${encodeURIComponent(file.relativePath)}`, { timeoutMs: 60000 });
    els.mediaDetailsMeta.replaceChildren();
    const rows = [
      ["Formato", metadata.format || "Desconocido"],
      ["Duración", metadata.duration ? formatDuration(metadata.duration) : "No disponible"],
      ["Tamaño", formatBytes(metadata.size)],
      ["Bitrate", metadata.bitrate ? `${Math.round(metadata.bitrate / 1000)} kbps` : "No disponible"],
      ["Título", metadata.title || "—"],
      ["Artista", metadata.artist || "—"],
      ["Álbum", metadata.album || "—"],
      ["Género", metadata.genre || "—"],
      ["Fecha", metadata.date || "—"],
      ["Vídeo", metadata.video ? `${metadata.video.codec || "codec desconocido"} · ${metadata.video.width || "?"}×${metadata.video.height || "?"}` : "No contiene vídeo"],
      ["Audio", metadata.audio ? `${metadata.audio.codec || "codec desconocido"} · ${metadata.audio.sampleRate || "?"} Hz · ${metadata.audio.channels || "?"} canales` : "No contiene audio"],
      ["Portada incrustada", metadata.embeddedCover ? "Sí" : "No"],
    ];
    for (const [label, value] of rows) addSystemRow(els.mediaDetailsMeta, label, String(value));
  } catch (error) {
    els.mediaDetailsMeta.replaceChildren();
    addSystemRow(els.mediaDetailsMeta, "Metadatos", error instanceof Error ? error.message : String(error));
  }
}

function getSelectedStudioFiles() {
  return [...els.studioFile.selectedOptions].map((option) => option.value).filter(Boolean);
}

function renderStudioFileOptions() {
  const current = new Set(getSelectedStudioFiles());
  els.studioFile.replaceChildren();
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.disabled = true;
  placeholder.textContent = state.files.length ? "selecciona uno o varios archivos…" : "no hay archivos multimedia";
  els.studioFile.append(placeholder);
  for (const file of state.files) {
    const option = document.createElement("option");
    option.value = file.relativePath;
    option.textContent = `${file.kind === "audio" ? "🎵" : file.kind === "video" ? "🎬" : "🖼️"} ${file.name} · ${formatBytes(file.size)}`;
    option.selected = current.has(file.relativePath);
    els.studioFile.append(option);
  }
  populateMetadataOptions();
  updateStudioOperationAvailability();
}

function populateMetadataOptions() {
  if (!els.metadataFile || !els.metadataCoverFile) return;
  const oldFiles = new Set([...els.metadataFile.selectedOptions].map((option) => option.value));
  const oldCover = els.metadataCoverFile.value;
  els.metadataFile.replaceChildren(new Option("selecciona un archivo…", ""));
  els.metadataCoverFile.replaceChildren(new Option("selecciona una imagen…", ""));
  for (const file of state.files) {
    if (file.kind === "audio" || file.kind === "video") {
      els.metadataFile.add(new Option(`${file.name} · ${formatBytes(file.size)}`, file.relativePath));
    }
    if (file.kind === "image" && [".jpg", ".jpeg", ".png", ".webp", ".bmp"].includes(String(file.ext || "").toLowerCase())) {
      els.metadataCoverFile.add(new Option(`${file.name} · ${formatBytes(file.size)}`, file.relativePath));
    }
  }
  for (const option of els.metadataFile.options) option.selected = oldFiles.has(option.value);
  if ([...els.metadataCoverFile.options].some((option) => option.value === oldCover)) els.metadataCoverFile.value = oldCover;
}

function syncStudioToolShortcuts() {
  const selected = els.studioOperation.value;
  document.querySelectorAll("[data-studio-operation]").forEach((button) => {
    const active = button.dataset.studioOperation === selected;
    button.classList.toggle("is-selected", active);
    button.setAttribute("aria-pressed", String(active));
  });
}

function updateStudioOperationAvailability() {
  const selected = getSelectedStudioFiles()
    .map((path) => state.files.find((item) => item.relativePath === path))
    .filter(Boolean);
  const videoOnly = new Set(["to_mp4", "compress_mp4", "video_to_gif", "to_webm"]);
  const gifOnly = new Set(["gif_to_mp4"]);
  const imageOnly = new Set(["to_jpg", "to_png", "to_webp"]);
  const allVideo = selected.length > 0 && selected.every((item) => item.kind === "video");
  const allGif = selected.length > 0 && selected.every((item) => item.ext === ".gif");
  const allImage = selected.length > 0 && selected.every((item) => item.kind === "image");
  const allAudioOrVideo = selected.length > 0 && selected.every((item) => item.kind === "audio" || item.kind === "video");
  for (const option of els.studioOperation.options) {
    if (!option.value || !selected.length) { option.disabled = false; continue; }
    if (videoOnly.has(option.value)) option.disabled = !allVideo;
    else if (gifOnly.has(option.value)) option.disabled = !allGif;
    else if (imageOnly.has(option.value)) option.disabled = !allImage;
    else if (option.value === "thumbnail") option.disabled = !allAudioOrVideo;
    else option.disabled = !allAudioOrVideo;
  }
  if (els.studioOperation.selectedOptions[0]?.disabled) {
    const fallback = [...els.studioOperation.options].find((option) => option.value && !option.disabled);
    if (fallback) els.studioOperation.value = fallback.value;
  }
  const compressing = els.studioOperation.value === "compress_mp4";
  els.studioCompressionOptions.classList.toggle("hidden", !compressing);
  els.studioTargetSizeRow.classList.toggle("hidden", !compressing || els.studioCompressionProfile.value !== "telegram");
  const count = selected.length;
  els.studioRunBtn.textContent = compressing
    ? `⚡ añadir ${count || "selección"} compresión(es) a la cola`
    : `⚡ procesar ${count || "selección"} archivo(s)`;
  syncStudioToolShortcuts();
}

async function readMetadataEditor() {
  const file = [...els.metadataFile.selectedOptions].map((option) => option.value).filter(Boolean)[0] || "";
  if (!file) { els.metadataStatus.textContent = "Selecciona primero un archivo."; return; }
  els.metadataStatus.textContent = "Leyendo etiquetas con FFprobe…";
  try {
    const data = await apiFetch(`/api/files/metadata?file=${encodeURIComponent(file)}`);
    els.metadataTitle.value = data.title || "";
    els.metadataArtist.value = data.artist || "";
    els.metadataAlbum.value = data.album || "";
    els.metadataGenre.value = data.genre || "";
    els.metadataDate.value = data.date || "";
    els.metadataComment.value = data.comment || "";
    els.metadataStatus.textContent = `Etiquetas leídas · ${data.format || "formato desconocido"}${data.embeddedCover ? " · tiene portada" : " · sin portada incrustada"}`;
  } catch (error) {
    els.metadataStatus.textContent = error instanceof Error ? error.message : String(error);
  }
}

async function saveMetadataEditor() {
  const files = [...els.metadataFile.selectedOptions].map((option) => option.value).filter(Boolean);
  if (!files.length) { els.metadataStatus.textContent = "Selecciona al menos un archivo."; return; }
  const tags = {
    title: els.metadataTitle.value, artist: els.metadataArtist.value, album: els.metadataAlbum.value,
    genre: els.metadataGenre.value, date: els.metadataDate.value, comment: els.metadataComment.value,
  };
  if (!Object.values(tags).some((value) => value.trim())) {
    els.metadataStatus.textContent = "Introduce al menos una etiqueta antes de guardar.";
    return;
  }
  els.metadataSaveBtn.disabled = true;
  els.metadataStatus.textContent = "Creando una copia con las nuevas etiquetas…";
  try {
    const result = await apiFetch("/api/files/metadata", { method: "POST", body: JSON.stringify({ files, tags }) });
    const output = result.results?.[0];
    els.metadataStatus.textContent = `${result.results?.length || 0} copia(s) creada(s) en Estudio, dentro de su categoría. Elige qué hacer con cada original:`;
    if (output) {
      els.metadataOutputLink.href = `/api/files/download?file=${encodeURIComponent(output.output)}`;
      els.metadataOutputLink.textContent = `descargar ${output.output.split("/").at(-1)}`;
      els.metadataOutputLink.classList.remove("hidden");
    }
    els.metadataStatus.parentElement.querySelectorAll(".metadata-output-actions").forEach((node) => node.remove());
    for (const item of result.results || []) {
      const row = document.createElement("div");
      row.className = "job-actions metadata-output-actions";
      const name = document.createElement("span");
      name.className = "muted small-note";
      name.textContent = item.input.split("/").at(-1);
      row.append(name,
        makeMiniBtn("✓ conservar ambas", () => decideProcessedOutput(item.input, item.output, "keep", () => { row.textContent = "Ambas versiones conservadas."; })),
        makeMiniBtn("↻ reemplazar original", () => decideProcessedOutput(item.input, item.output, "replace", (value) => { row.textContent = `Original reemplazado. Respaldo: ${value.backup}`; els.metadataOutputLink.href = `/api/files/download?file=${encodeURIComponent(value.output)}`; })),
        makeMiniBtn("🗑 descartar copia", () => decideProcessedOutput(item.input, item.output, "discard", () => { row.textContent = "Copia procesada descartada."; els.metadataOutputLink.classList.add("hidden"); }), "btn-danger"));
      els.metadataStatus.after(row);
    }
    await loadLibrary();
  } catch (error) {
    els.metadataStatus.textContent = error instanceof Error ? error.message : String(error);
  } finally {
    els.metadataSaveBtn.disabled = false;
  }
}

async function attachMetadataCover() {
  const file = [...els.metadataFile.selectedOptions].map((option) => option.value).filter(Boolean)[0] || "";
  const coverFile = els.metadataCoverFile.value;
  if (!file || !coverFile) { els.metadataStatus.textContent = "Selecciona el audio y la imagen de portada."; return; }
  els.metadataCoverBtn.disabled = true;
  els.metadataStatus.textContent = "Incrustando la portada en una copia del audio…";
  try {
    const result = await apiFetch("/api/files/cover", { method: "POST", body: JSON.stringify({ file, coverFile }) });
    els.metadataStatus.textContent = `Portada añadida: ${result.output} · ${formatBytes(result.outputSize)}`;
    els.metadataOutputLink.href = `/api/files/download?file=${encodeURIComponent(result.output)}`;
    els.metadataOutputLink.textContent = `descargar ${result.output.split("/").at(-1)}`;
    els.metadataOutputLink.classList.remove("hidden");
    els.metadataStatus.parentElement.querySelectorAll(".metadata-output-actions").forEach((node) => node.remove());
    const row = document.createElement("div");
    row.className = "job-actions metadata-output-actions";
    row.append(
      makeMiniBtn("✓ conservar ambas", () => decideProcessedOutput(result.input, result.output, "keep", () => { row.textContent = "Ambas versiones conservadas."; })),
      makeMiniBtn("↻ reemplazar original", () => decideProcessedOutput(result.input, result.output, "replace", (value) => { row.textContent = `Original reemplazado. Respaldo: ${value.backup}`; els.metadataOutputLink.href = `/api/files/download?file=${encodeURIComponent(value.output)}`; })),
      makeMiniBtn("🗑 descartar copia", () => decideProcessedOutput(result.input, result.output, "discard", () => { row.textContent = "Copia procesada descartada."; els.metadataOutputLink.classList.add("hidden"); }), "btn-danger"),
    );
    els.metadataStatus.after(row);
    await loadLibrary();
  } catch (error) {
    els.metadataStatus.textContent = error instanceof Error ? error.message : String(error);
  } finally {
    els.metadataCoverBtn.disabled = false;
  }
}

async function runStudioOperation() {
  const files = getSelectedStudioFiles();
  const operation = els.studioOperation.value;
  if (!files.length) {
    els.studioStatus.textContent = "Selecciona al menos un archivo de la biblioteca.";
    return;
  }
  if (files.length > 100) {
    els.studioStatus.textContent = "El lote admite un máximo de 100 archivos.";
    return;
  }
  els.studioRunBtn.disabled = true;
  els.studioOutputLink.classList.add("hidden");
  els.studioOutputPreview.classList.add("hidden");
  els.studioOutputPreview.removeAttribute("src");
  const body = { files, operation };
  if (operation === "compress_mp4") {
    const profile = els.studioCompressionProfile.value;
    const targetSizeMb = Math.max(8, Math.min(48, Number(els.studioTargetSize.value) || 48));
    const maxHeight = Number(els.studioMaxHeight.value) || undefined;
    body.options = { profile, ...(profile === "telegram" ? { targetSizeMb } : {}), ...(maxHeight ? { maxHeight } : {}) };
  }
  els.studioStatus.textContent = `Añadiendo ${files.length} archivo(s) al motor de procesamiento…`;
  try {
    const result = await apiFetch("/api/queue/studio-batch", {
      method: "POST",
      body: JSON.stringify(body),
    });
    const batchLabel = result.batchId ? ` · lote ${result.batchId.slice(0, 8)}` : "";
    els.studioStatus.textContent = `${result.count} trabajo(s) añadidos correctamente${batchLabel}. El progreso estará disponible en la cola.`;
    appendConsoleLine(`Studio Batch: ${result.count} archivo(s) · ${operation}.`, "success");
    switchView("queue");
  } catch (error) {
    els.studioStatus.textContent = error instanceof Error ? error.message : String(error);
    appendConsoleLine(`Studio Batch: ${els.studioStatus.textContent}`, "error");
  } finally {
    els.studioRunBtn.disabled = false;
  }
}

function renderStudioHistory() {
  els.studioHistory.replaceChildren();
  els.studioEmpty.classList.toggle("hidden", state.studioResults.length > 0);
  for (const result of state.studioResults) {
    const row = document.createElement("article");
    row.className = "file-card";
    const info = document.createElement("div");
    info.className = "file-info";
    const title = document.createElement("p");
    title.className = "file-name";
    title.textContent = result.output.split("/").at(-1);
    const meta = document.createElement("div");
    meta.className = "file-meta";
    meta.textContent = `${result.operation} · ${formatBytes(result.outputSize)}`;
    info.append(title, meta);
    const link = document.createElement("a");
    link.className = "btn-mini";
    link.href = `/api/files/download?file=${encodeURIComponent(result.output)}`;
    link.textContent = "⬇ descargar";
    row.append(info, link);
    els.studioHistory.append(row);
  }
}

function scheduleDescription(rule) {
  if (rule.type === "once") return `Una vez · ${rule.runAt ? new Date(rule.runAt).toLocaleString() : "fecha sin definir"}`;
  if (rule.type === "daily") return `Cada día · ${rule.time || "hora no definida"}`;
  if (rule.type === "weekly") {
    const names = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
    return `Semanal · ${(rule.weekdays || []).map((day) => names[day]).join(", ")} · ${rule.time || ""}`;
  }
  return `Cada ${rule.intervalMinutes} minutos` ;
}

let automationsRequestId = 0;
let automationsRequestController = null;
async function loadAutomations() {
  const requestId = ++automationsRequestId;
  automationsRequestController?.abort();
  const controller = new AbortController();
  automationsRequestController = controller;
  try {
    const data = await apiFetch("/api/automations", { timeoutMs: 15000, signal: controller.signal });
    if (requestId !== automationsRequestId || controller.signal.aborted) return;
    state.automations = Array.isArray(data.rules) ? data.rules : [];
    renderAutomations();
  } catch (error) {
    if (!controller.signal.aborted && requestId === automationsRequestId) els.automationFormStatus.textContent = error instanceof Error ? error.message : String(error);
  } finally {
    if (requestId === automationsRequestId) automationsRequestController = null;
  }
}

function renderAutomations() {
  els.automationList.replaceChildren();
  els.automationEmpty.classList.toggle("hidden", state.automations.length > 0);
  const active = state.automations.filter((rule) => rule.enabled).length;
  els.automationCount.textContent = `${active} activas · ${state.automations.length} total` ;
  for (const rule of state.automations) {
    const card = document.createElement("article");
    card.className = "file-card automation-card";
    const info = document.createElement("div"); info.className = "file-info";
    const title = document.createElement("p"); title.className = "file-name"; title.textContent = rule.name;
    const details = document.createElement("div"); details.className = "file-meta";
    details.textContent = `${scheduleDescription(rule)} · ${rule.profile} · ${rule.enabled ? "activa" : "pausada"}`;
    const next = document.createElement("div"); next.className = "file-meta";
    next.textContent = rule.nextRunAt ? `Próxima ejecución: ${new Date(rule.nextRunAt).toLocaleString()}` : "Sin próxima ejecución";
    const last = document.createElement("div"); last.className = "file-meta";
    last.textContent = rule.lastRunStatus ? `Último resultado: ${rule.lastRunStatus}` : "Todavía no se ha ejecutado";
    info.append(title, details, next, last);
    const actions = document.createElement("div"); actions.className = "file-actions";
    const run = makeMiniBtn("▶ ejecutar", () => void automationAction(`/api/automations/${encodeURIComponent(rule.id)}/run`, "POST"));
    const toggle = makeMiniBtn(rule.enabled ? "⏸ pausar" : "▶ activar", () => void automationAction(`/api/automations/${encodeURIComponent(rule.id)}`, "PATCH", { enabled: !rule.enabled }));
    const remove = makeMiniBtn("✕ eliminar", () => { if (confirm(`¿Eliminar la automatización «${rule.name}»?`)) void automationAction(`/api/automations/${encodeURIComponent(rule.id)}`, "DELETE"); }, "danger-btn");
    actions.append(run, toggle, remove);
    card.append(info, actions);
    els.automationList.append(card);
  }
}

async function automationAction(path, method, body) {
  try {
    await apiFetch(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
    await loadAutomations();
    if (method === "POST") els.automationFormStatus.textContent = "La tarea se añadió a la cola.";
  } catch (error) {
    els.automationFormStatus.textContent = error instanceof Error ? error.message : String(error);
  }
}

function updateAutomationScheduleFields() {
  const type = els.automationType.value;
  els.automationOnceRow.classList.toggle("hidden", type !== "once");
  els.automationTimeRow.classList.toggle("hidden", !["daily", "weekly"].includes(type));
  els.automationDaysRow.classList.toggle("hidden", type !== "weekly");
  els.automationIntervalRow.classList.toggle("hidden", type !== "interval");
}

async function createAutomation(event) {
  event.preventDefault();
  const type = els.automationType.value;
  const body = { name: els.automationName.value.trim(), url: els.automationUrl.value.trim(), profile: els.automationProfile.value, type };
  if (type === "once") {
    const runAt = new Date(els.automationRunAt.value).getTime();
    if (!Number.isFinite(runAt)) { els.automationFormStatus.textContent = "Selecciona una fecha y hora válidas."; return; }
    body.runAt = runAt;
  } else if (type === "daily") { body.time = els.automationTime.value; }
  else if (type === "weekly") {
    body.time = els.automationTime.value;
    body.weekdays = [...document.querySelectorAll(".automation-weekday:checked")].map((item) => Number(item.value));
  } else { body.intervalMinutes = Number(els.automationInterval.value); }
  const button = document.getElementById("automation-create-btn");
  button.disabled = true;
  els.automationFormStatus.textContent = "Guardando programación…";
  try {
    await apiFetch("/api/automations", { method: "POST", body: JSON.stringify(body) });
    els.automationName.value = "";
    els.automationUrl.value = "";
    els.automationFormStatus.textContent = "Programación creada correctamente.";
    await loadAutomations();
  } catch (error) {
    els.automationFormStatus.textContent = error instanceof Error ? error.message : String(error);
  } finally { button.disabled = false; }
}

let giphyRequestId = 0;
let giphyRequestController = null;
async function loadGiphy(query = "", mode = "search", append = false, category = "") {
  // Una nueva categoría/búsqueda sustituye la anterior; la respuesta vieja nunca pisa la nueva.
  const requestId = ++giphyRequestId;
  giphyRequestController?.abort();
  const controller = new AbortController();
  giphyRequestController = controller;
  if (!append) {
    state.giphyOffset = 0; state.giphyQuery = query; state.giphyMode = mode;
    state.giphyCategory = mode === "category" ? category : ""; state.giphyResults = [];
    els.giphyGrid.replaceChildren();
  }
  const requestState = { type: state.giphyType, query: state.giphyQuery, mode: state.giphyMode, category: state.giphyCategory, offset: state.giphyOffset };
  if (state.giphyFavoriteView) {
    state.giphyLoading = false;
    giphyRequestController = null;
    els.giphyLoadMore.classList.add("hidden");
    els.giphyLoadMore.disabled = false;
    els.giphyLoadMore.textContent = "cargar más";
    await renderGiphyFavorites();
    return;
  }
  state.giphyLoading = true;
  els.giphyLoadMore.disabled = true;
  els.giphyLoadMore.textContent = "cargando…";
  els.giphyStatus.textContent = append ? "Cargando más resultados…" : "Conectando con GIPHY desde Veyra…";
  els.giphyEmpty.classList.add("hidden");
  try {
    const config = await apiFetch("/api/giphy/config", { timeoutMs: 12000, signal: controller.signal });
    if (requestId !== giphyRequestId || controller.signal.aborted) return;
    if (!config.configured) throw new Error("Añade una clave API de GIPHY en Ajustes → Telegram.");
    const params = new URLSearchParams({ type: requestState.type, mode: requestState.mode, offset: String(requestState.offset) });
    if (requestState.mode === "search") params.set("q", requestState.query);
    if (requestState.mode === "category") params.set("category", requestState.category);
    const result = await apiFetch(`/api/giphy/search?${params.toString()}`, { timeoutMs: 25000, signal: controller.signal });
    if (requestId !== giphyRequestId || controller.signal.aborted) return;
    const page = Array.isArray(result.data) ? result.data : [];
    state.giphyResults = append ? [...state.giphyResults, ...page] : page;
    renderGiphyResults(state.giphyResults);
    state.giphyOffset = requestState.offset + page.length;
    const total = Number(result.pagination?.total_count ?? 0);
    const canLoadMore = page.length === 24 && (!total || state.giphyOffset < total);
    els.giphyLoadMore.classList.toggle("hidden", !canLoadMore);
    const categoryLabel = requestState.category ? ({ anime: "Anime", anime_reactions: "Anime reactions", anime_memes: "Anime memes", anime_characters: "Personajes anime", anime_scenes: "Escenas anime", gaming: "Gaming", gaming_reactions: "Gaming reactions" })[requestState.category] : "";
    els.giphyStatus.textContent = `${state.giphyResults.length} resultados${categoryLabel ? ` · ${categoryLabel}` : requestState.mode === "trending" ? " · tendencias" : " · búsqueda"} · clasificación G · consulta desde el servidor local`;
    if (state.giphyResults.length === 0) els.giphyEmpty.classList.remove("hidden");
  } catch (error) {
    if (controller.signal.aborted || requestId !== giphyRequestId) return;
    els.giphyStatus.textContent = error instanceof Error ? error.message : String(error);
    if (!state.giphyResults.length) els.giphyEmpty.classList.remove("hidden");
    els.giphyLoadMore.classList.add("hidden");
  } finally {
    if (requestId === giphyRequestId) {
      state.giphyLoading = false; giphyRequestController = null;
      els.giphyLoadMore.disabled = false; els.giphyLoadMore.textContent = "cargar más";
    }
  }
}

function renderGiphyResults(items) {
  els.giphyGrid.replaceChildren();
  els.giphyEmpty.classList.toggle("hidden", items.length > 0);
  for (const gif of items) {
    const original = gif.images?.original?.url || gif.images?.fixed_width?.url;
    const preview = gif.images?.fixed_width_small?.url || gif.images?.fixed_width?.url || original;
    if (!original || !preview) continue;
    const card = document.createElement("article"); card.className = "giphy-card";
    const img = document.createElement("img"); img.src = preview; img.alt = gif.title || "GIF de GIPHY"; img.loading = "lazy";
    const title = document.createElement("p"); title.textContent = gif.title || gif.slug || "GIF";
    const actions = document.createElement("div"); actions.className = "giphy-card-actions";
    const favIds = readGiphyFavorites();
    const fav = makeMiniBtn(favIds.has(gif.id) ? "★" : "☆", () => toggleGiphyFavorite(gif.id));
    const copy = makeMiniBtn("copiar URL", async () => {
      try { await navigator.clipboard.writeText(original); els.giphyStatus.textContent = "URL del GIF copiada."; }
      catch { els.giphyStatus.textContent = "No se pudo acceder al portapapeles en este navegador."; }
    });
    const send = makeMiniBtn("Telegram", async () => {
      send.disabled = true;
      try { const result = await apiFetch("/api/giphy/send", { method: "POST", body: JSON.stringify({ url: original }) }); els.giphyStatus.textContent = `GIF enviado a ${result.sent} chat(s)${result.failed ? ` · ${result.failed} fallidos` : ""}.`; }
      catch (error) { els.giphyStatus.textContent = error instanceof Error ? error.message : String(error); }
      finally { send.disabled = false; }
    });
    actions.append(fav, copy, send);
    card.append(img, title, actions);
    els.giphyGrid.append(card);
  }
}

function readGiphyFavorites() {
  try {
    const raw = JSON.parse(localStorage.getItem("veyra-giphy-favorites") || "[]");
    return new Set(Array.isArray(raw) ? raw.filter((item) => typeof item === "string") : []);
  } catch { return new Set(); }
}

function toggleGiphyFavorite(id) {
  const values = readGiphyFavorites();
  values.has(id) ? values.delete(id) : values.add(id);
  localStorage.setItem("veyra-giphy-favorites", JSON.stringify([...values]));
  if (state.giphyFavoriteView) renderGiphyFavorites(); else renderGiphyResults(state.giphyResults);
}

async function renderGiphyFavorites() {
  try {
    const ids = [...readGiphyFavorites()];
    if (!ids.length) { els.giphyGrid.replaceChildren(); els.giphyEmpty.classList.remove("hidden"); els.giphyStatus.textContent = "Aún no guardas GIF favoritos."; return; }
    const params = new URLSearchParams({ ids: ids.slice(0, 100).join(",") });
    const result = await apiFetch(`/api/giphy/favorites?${params.toString()}`);
    renderGiphyResults(result.data || []);
    els.giphyStatus.textContent = `${result.data?.length || 0} GIF favoritos.`;
  } catch (error) { els.giphyStatus.textContent = error instanceof Error ? error.message : String(error); }
}

function addSystemMetric(label, value) {
  const card = document.createElement("div");
  card.className = "metric-card";
  const strong = document.createElement("strong");
  strong.textContent = value;
  const caption = document.createElement("span");
  caption.textContent = label;
  card.append(strong, caption);
  els.storageSummary.append(card);
}

function addSystemRow(parent, label, value) {
  const row = document.createElement("div");
  row.className = "system-row";
  const left = document.createElement("span");
  left.textContent = label;
  const right = document.createElement("strong");
  right.textContent = value;
  row.append(left, right);
  parent.append(row);
}

function renderSystemInfo(storage, diagnostics) {
  els.storageSummary.replaceChildren();
  addSystemMetric("espacio contabilizado", formatBytes(storage.totalBytes));
  addSystemMetric("archivos", String(storage.totalFiles));
  addSystemMetric("audio", String(storage.audioFiles));
  addSystemMetric("vídeo", String(storage.videoFiles));
  addSystemMetric("imágenes", String(storage.imageFiles || 0));

  els.storageBreakdown.replaceChildren();
  for (const item of (storage.byExtension || []).slice(0, 8)) {
    addSystemRow(els.storageBreakdown, item.extension.toUpperCase(), `${item.count} · ${formatBytes(item.bytes)}`);
  }
  for (const item of (storage.byFolder || []).slice(0, 6)) {
    addSystemRow(els.storageBreakdown, `📁 ${item.folder}`, `${item.count} · ${formatBytes(item.bytes)}`);
  }
  if (!els.storageBreakdown.childElementCount) addSystemRow(els.storageBreakdown, "Biblioteca", "Vacía");

  els.storageDuplicates.replaceChildren();
  addSystemRow(els.storageDuplicates, "Estado", "Escaneo SHA-256 pendiente. Usa el botón para verificar duplicados exactos.");

  els.diagnosticsList.replaceChildren();
  const checks = [
    ["yt-dlp", diagnostics.engines.ytDlp.available, diagnostics.engines.ytDlp.version],
    ["FFmpeg", diagnostics.engines.ffmpeg.available, diagnostics.engines.ffmpeg.version],
    ["FFprobe", diagnostics.engines.ffprobe.available, diagnostics.engines.ffprobe.version],
    ["gallery-dl (publicaciones y carruseles)", diagnostics.engines.galleryDl.available, diagnostics.engines.galleryDl.version],
    ["Carpeta de descargas", diagnostics.folders.downloadsWritable, "lectura y escritura"],
    ["Carpeta de datos", diagnostics.folders.dataWritable, "lectura y escritura"],
  ];
  for (const [label, ok, detail] of checks) {
    const row = document.createElement("div");
    row.className = "diagnostic-row";
    const name = document.createElement("span");
    name.textContent = label;
    const status = document.createElement("strong");
    status.className = ok ? "is-good" : "is-bad";
    status.textContent = `${ok ? "✓" : "⚠"} ${detail}`;
    row.append(name, status);
    els.diagnosticsList.append(row);
  }
  if (diagnostics.storage) {
    const storageRows = [
      ["Preferencias", diagnostics.storage.settingsFilePresent],
      ["Historial de cola", diagnostics.storage.historyFilePresent],
      ["Automatizaciones", diagnostics.storage.automationsFilePresent],
      ["Índice de biblioteca", diagnostics.storage.libraryIndexPresent],
      ["Almacén local de credenciales", diagnostics.storage.secretsFilePresent],
    ];
    for (const [label, exists] of storageRows) {
      const row = document.createElement("div"); row.className = "diagnostic-row";
      const name = document.createElement("span"); name.textContent = label;
      const status = document.createElement("strong"); status.className = exists ? "is-good" : "is-neutral";
      status.textContent = exists ? "✓ disponible" : "— todavía no creado";
      row.append(name, status); els.diagnosticsList.append(row);
    }
    if (diagnostics.storage.backups) {
      const backupCount = Object.values(diagnostics.storage.backups).filter(Boolean).length;
      addSystemRow(els.diagnosticsList, "Copias de seguridad", `${backupCount}/5 archivos con .bak`);
    }
    if (diagnostics.storage.preservedCorruptFiles > 0) {
      addSystemRow(els.diagnosticsList, "Archivos preservados para recuperación", String(diagnostics.storage.preservedCorruptFiles));
    }
  }
  if (diagnostics.credentials) {
    addSystemRow(els.diagnosticsList, "Telegram", diagnostics.credentials.telegramConfigured ? "Credenciales configuradas (valores ocultos)" : "Sin configurar");
    addSystemRow(els.diagnosticsList, "GIPHY", diagnostics.credentials.giphyConfigured ? "Clave configurada (valor oculto)" : "Sin configurar");
    addSystemRow(els.diagnosticsList, "Privacidad", diagnostics.localOnly ? "Servicio limitado a este equipo" : "Revisar configuración de red");
    addSystemRow(els.diagnosticsList, "Protección de credenciales", diagnostics.credentials.encrypted ? "Cifrado" : "Archivo local sin cifrado DPAPI (pendiente 5.0)");
  }
  addSystemRow(els.diagnosticsList, "Entorno", `${diagnostics.runtime} · ${diagnostics.platform}`);
  els.systemStatus.textContent = `Analizado: ${new Date(diagnostics.checkedAt).toLocaleString()}`;
}

async function scanExactDuplicates() {
  els.scanDuplicatesBtn.disabled = true;
  els.storageDuplicates.textContent = "Calculando hashes SHA-256…";
  try {
    const result = await apiFetch("/api/storage/duplicates", { timeoutMs: 5 * 60 * 1000 });
    els.storageDuplicates.replaceChildren();
    if (!result.groups?.length) addSystemRow(els.storageDuplicates, "Resultado", "No se encontraron duplicados exactos.");
    for (const group of (result.groups || []).slice(0, 20)) {
      const row = document.createElement("div");
      row.className = "system-row";
      const label = document.createElement("span");
      label.textContent = `${group.count} copias · ${formatBytes(group.size)} · ${group.files[0]?.name || "archivo"}`;
      const btn = makeMiniBtn("ver", () => {
        els.librarySearch.value = group.files[0]?.name || "";
        els.libraryKindFilter.value = "all";
        switchView("library");
        renderLibrary();
      });
      row.append(label, btn);
      els.storageDuplicates.append(row);
    }
    const notes = [`Hash SHA-256: ${result.scanned} archivos analizados.`];
    if (result.skippedLarge) notes.push(`${result.skippedLarge} archivos mayores de 128 MiB omitidos.`);
    if (result.truncated) notes.push("Escaneo limitado a 400 candidatos; vuelve a ejecutarlo para otro tramo después de revisar la biblioteca.");
    addSystemRow(els.storageDuplicates, "Escaneo", notes.join(" "));
  } catch (error) {
    els.storageDuplicates.textContent = error instanceof Error ? error.message : String(error);
  } finally {
    els.scanDuplicatesBtn.disabled = false;
  }
}

let systemInfoRequestId = 0;
let systemInfoController = null;
async function loadSystemInfo() {
  const requestId = ++systemInfoRequestId;
  systemInfoController?.abort();
  const controller = new AbortController(); systemInfoController = controller;
  els.systemStatus.textContent = "Analizando almacenamiento y dependencias…";
  try {
    const [storage, diagnostics] = await Promise.all([
      apiFetch("/api/storage", { timeoutMs: 60000, signal: controller.signal }),
      apiFetch("/api/diagnostics", { timeoutMs: 30000, signal: controller.signal }),
    ]);
    if (requestId === systemInfoRequestId) renderSystemInfo(storage, diagnostics);
  } catch (error) {
    if (!controller.signal.aborted && requestId === systemInfoRequestId) els.systemStatus.textContent = error instanceof Error ? error.message : String(error);
  } finally { if (requestId === systemInfoRequestId) systemInfoController = null; }
}

async function loadLocalPreferences() {
  appearancePreferences = readAppearancePreferences();
  // Aplica y refleja los ajustes síncronos primero: nunca bloquea la interfaz
  // mientras IndexedDB migra o recupera una ilustración pesada.
  if (localStorage.getItem("veyra-appearance") === null && localStorage.getItem("veyra-compact-mode") === "true") {
    appearancePreferences.density = "compact";
  }
  if (localStorage.getItem("veyra-rain-enabled") !== null && localStorage.getItem("veyra-appearance") === null) {
    appearancePreferences.ambient = localStorage.getItem("veyra-rain-enabled") !== "false";
  }
  applyAppearancePreferences();
  syncAppearanceControls();
  els.miniModeBtn.title = appearancePreferences.density === "compact" ? "Cambiar a espacio cómodo" : "Cambiar a espacio compacto";
  els.autoRefreshLibrary.checked = localStorage.getItem("veyra-auto-refresh-library") !== "false";
  els.notifyOnComplete.checked = localStorage.getItem("veyra-notify-complete") === "true";

  // Migra imágenes antiguas guardadas como data URL hacia IndexedDB, que admite archivos grandes.
  if (appearancePreferences.characterImage.startsWith("data:image/")) {
    try {
      const response = await fetch(appearancePreferences.characterImage);
      await storeCharacterImage(await response.blob());
      appearancePreferences.characterImage = "indexeddb-image";
      saveAppearancePreferences();
    } catch (error) { console.warn("No se pudo migrar la ilustración personalizada a IndexedDB:", error); }
  }
  if (appearancePreferences.characterImage === "indexeddb-image") {
    let imageTimeout = 0;
    try {
      await Promise.race([
        loadCharacterImage(),
        new Promise((_, reject) => { imageTimeout = window.setTimeout(() => reject(new Error("La lectura de la ilustración tardó demasiado.")), 6000); }),
      ]);
    } catch (error) {
      console.warn("No se pudo cargar la ilustración personalizada:", error);
      // No borramos la preferencia guardada: se podrá recuperar en otro intento.
    } finally { window.clearTimeout(imageTimeout); }
  }
  applyAppearancePreferences();
  syncAppearanceControls();
}

function switchView(view) {
  const views = {
    home: [els.navHome, els.viewHome],
    queue: [els.navQueue, els.viewQueue],
    library: [els.navLibrary, els.viewLibrary],
    studio: [els.navStudio, els.viewStudio],
    system: [els.navSystem, els.viewSystem],
    automation: [els.navAutomation, els.viewAutomation],
    giphy: [els.navGiphy, els.viewGiphy],
    settings: [els.navSettings, els.viewSettings],
  };
  if (!Object.hasOwn(views, view)) {
    console.warn(`Veyra: se ignoró una sección desconocida: ${view}`);
    return;
  }
  if (!isWorkspaceViewVisible(view)) {
    showToast("Esta sección está oculta en Mi espacio. Puedes volver a activarla desde Configuración.", "info", 4500);
    return;
  }

  state.activeView = view;
  if (view !== "giphy" && giphyRequestController) { giphyRequestController.abort(); giphyRequestController = null; state.giphyLoading = false; }
  if (view !== "system" && systemInfoController) { systemInfoController.abort(); systemInfoController = null; }
  if (!(["library", "studio"].includes(view)) && libraryRequestController) { libraryRequestController.abort(); libraryRequestController = null; }
  if (view !== "automation" && automationsRequestController) { automationsRequestController.abort(); automationsRequestController = null; }
  if (view !== "settings" && WORKSPACE_VIEWS.has(view) && workspacePreferences.rememberLastView) {
    try { localStorage.setItem("veyra-last-view", view); } catch (error) { console.warn("No se pudo recordar la última sección:", error); }
  }
  els.settingsBtn?.setAttribute("aria-expanded", String(view === "settings"));
  for (const [name, [nav, panel]] of Object.entries(views)) {
    if (nav) {
      nav.classList.toggle("is-active", name === view);
      if (name === view) nav.setAttribute("aria-current", "page");
      else nav.removeAttribute("aria-current");
    }
    panel?.classList.toggle("hidden", name !== view);
  }

  // Notifica el cambio de vista para la animación de entrada. Este evento es
  // unidireccional: no observa mutaciones de class y no puede generar bucles.
  window.dispatchEvent(new CustomEvent("veyra:viewchange", { detail: { view } }));
  document.querySelectorAll("[data-media-route]").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.mediaRoute === view);
  });

  // La vista se muestra de inmediato; su contenido se actualiza en segundo plano.
  // Ninguna petición de red puede impedir cambiar a otra sección.
  if (view === "library" || view === "studio") void loadLibrary();
  else if (view === "system") void loadSystemInfo();
  else if (view === "automation") void loadAutomations();
  else if (view === "giphy") {
    state.giphyFavoriteView = false;
    els.giphySearch.value = "";
    els.giphyCategories.querySelectorAll("[data-giphy-category]").forEach((button) => button.classList.toggle("is-active", button.dataset.giphyCategory === "anime"));
    // Se conserva la categoría Anime como vista inicial solicitada.
    void loadGiphy("", "category", false, "anime");
  }
}

// ---------------- Helpers ----------------
function makeMiniBtn(text, onClick, extraClass = "") {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = `btn-mini ${extraClass}`.trim();
  btn.textContent = text;
  btn.addEventListener("click", onClick);
  return btn;
}

function formatStatusBadge(status) {
  const map = {
    queued: "⏳ en cola",
    analyzing: "🔎 analizando",
    downloading: "⚡ descargando",
    processing: "⚙ ffmpeg",
    completed: "✓ listo",
    failed: "✗ error",
    cancelled: "⊘ cancelada",
  };
  return map[status] ?? status;
}

function formatDuration(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  return `${m}:${String(sec).padStart(2, "0")}`;
}

function formatBytes(bytes) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let val = bytes;
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i++;
  }
  return `${val.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

// ---------------- Events ----------------
function wireEvents() {
  els.navHome.addEventListener("click", () => switchView("home"));
  els.navQueue.addEventListener("click", () => switchView("queue"));
  els.navLibrary.addEventListener("click", () => switchView("library"));
  els.navStudio.addEventListener("click", () => switchView("studio"));
  els.navSystem.addEventListener("click", () => switchView("system"));
  els.navAutomation.addEventListener("click", () => switchView("automation"));
  els.navGiphy.addEventListener("click", () => switchView("giphy"));
  els.sidebarCollapseBtn?.addEventListener("click", () => {
    const next = !workspacePreferences.sidebarCollapsed;
    saveWorkspacePreferences({ sidebarCollapsed: next });
  });
  document.querySelectorAll("[data-media-route]").forEach((button) => {
    button.addEventListener("click", () => switchView(button.dataset.mediaRoute));
  });
  els.titlebarLibrarySearch?.addEventListener("submit", (event) => {
    event.preventDefault();
    const query = els.titlebarLibrarySearchInput?.value.trim() || "";
    switchView("library");
    els.librarySearch.value = query;
    renderLibrary();
    els.librarySearch.focus({ preventScroll: true });
  });
  els.miniWindowBtn.addEventListener("click", () => {
    const popup = window.open("/mini", "veyra-mini", "popup=yes,width=420,height=620,resizable=yes,scrollbars=no");
    if (popup) popup.focus(); else appendConsoleLine("El navegador bloqueó la ventana emergente de Veyra Mini.", "error");
  });
  els.saveProfileBtn.addEventListener("click", saveCurrentDownloadPreset);

  els.miniModeBtn.addEventListener("click", () => {
    const density = appearancePreferences.density === "compact" ? "comfortable" : "compact";
    updateAppearance({ density });
    localStorage.setItem("veyra-compact-mode", String(density === "compact"));
    els.miniModeBtn.title = density === "compact" ? "Cambiar a espacio cómodo" : "Cambiar a espacio compacto";
  });

  els.homeCustomizeBtn.addEventListener("click", () => els.settingsBtn.click());
  els.homeOpenQueue.addEventListener("click", () => switchView("queue"));
  document.querySelectorAll("[data-home-view]").forEach((button) => {
    button.addEventListener("click", () => switchView(button.dataset.homeView));
  });

  els.appearanceTheme.addEventListener("change", () => {
    const themeDefaults = { violet: "#9d76ff", aurora: "#55d6d0", rose: "#e99bc5" };
    updateAppearance({ theme: els.appearanceTheme.value, accent: themeDefaults[els.appearanceTheme.value] || APPEARANCE_DEFAULTS.accent });
  });
  els.appearanceAccent.addEventListener("input", () => updateAppearance({ accent: els.appearanceAccent.value }));
  els.appearanceDensity.addEventListener("change", () => {
    updateAppearance({ density: els.appearanceDensity.value });
    localStorage.setItem("veyra-compact-mode", String(els.appearanceDensity.value === "compact"));
  });
  els.appearanceScale.addEventListener("input", () => updateAppearance({ scale: Number(els.appearanceScale.value) }));
  els.appearanceAmbient.addEventListener("change", () => {
    updateAppearance({ ambient: els.appearanceAmbient.checked });
    localStorage.setItem("veyra-rain-enabled", String(els.appearanceAmbient.checked));
  });
  els.appearanceCompanion.addEventListener("change", () => updateAppearance({ companion: els.appearanceCompanion.checked }));
  const updateBackground = () => updateAppearance({ backgroundMode: els.appearanceBackgroundMode.value, gradientCount: Number(els.appearanceGradientCount.value), bgColor1: els.appearanceBgColor1.value, bgColor2: els.appearanceBgColor2.value, bgColor3: els.appearanceBgColor3.value, gradientAngle: Number(els.appearanceGradientAngle.value) });
  [els.appearanceBackgroundMode, els.appearanceGradientCount].forEach(control => control.addEventListener("change", updateBackground));
  [els.appearanceBgColor1, els.appearanceBgColor2, els.appearanceBgColor3].forEach(control => control.addEventListener("input", updateBackground));
  els.appearanceGradientAngle.addEventListener("input", () => { els.appearanceGradientAngleValue.textContent = `${els.appearanceGradientAngle.value}°`; updateBackground(); });
  els.appearanceCharacterFile.addEventListener("change", async () => {
    const file = els.appearanceCharacterFile.files?.[0]; if (!file) return;
    if (!file.type.startsWith("image/") || file.size > 50 * 1024 * 1024) { alert("Elige una imagen válida de hasta 50 MB."); els.appearanceCharacterFile.value = ""; return; }
    try {
      await storeCharacterImage(file);
      await loadCharacterImage();
      updateAppearance({ characterImage: "indexeddb-image" });
    } catch (error) { alert(`No se pudo guardar la imagen: ${error instanceof Error ? error.message : String(error)}`); }
  });
  els.appearanceCharacterReset.addEventListener("click", async () => { try { await removeCharacterImage(); } catch (error) { console.warn("No se pudo eliminar la imagen personalizada:", error); } updateAppearance({ characterImage: "" }); els.appearanceCharacterFile.value = ""; });
  els.appearancePresetSave.addEventListener("click", () => {
    const name = els.appearancePresetName.value.trim(); if (!name) { alert("Escribe un nombre para el perfil."); return; }
    const presets = readAppearancePresets(); presets.push({ name, preferences: { ...appearancePreferences, characterImage: "" } });
    localStorage.setItem("veyra-appearance-presets", JSON.stringify(presets)); els.appearancePresetName.value = ""; syncAppearancePresets(); els.appearancePresetList.value = String(presets.length - 1);
  });
  els.appearancePresetApply.addEventListener("click", () => { const preset = readAppearancePresets()[Number(els.appearancePresetList.value)]; if (preset) updateAppearance({ ...APPEARANCE_DEFAULTS, ...preset.preferences, characterImage: appearancePreferences.characterImage }); });
  els.appearancePresetDelete.addEventListener("click", () => { const index = Number(els.appearancePresetList.value); if (!Number.isInteger(index) || !readAppearancePresets()[index]) return; const presets = readAppearancePresets(); presets.splice(index, 1); localStorage.setItem("veyra-appearance-presets", JSON.stringify(presets)); syncAppearancePresets(); });

  const reloadAppButton = document.getElementById("reload-app-btn");
  const autoReloadButton = document.getElementById("auto-reload-btn");
  const restartAppButton = document.getElementById("restart-app-btn");
  const AUTO_RELOAD_KEY = "veyra-dev-auto-reload";
  let autoReloadEnabled = localStorage.getItem(AUTO_RELOAD_KEY) !== "false";
  let knownAssetSignature = "";
  let knownBackendSignature = "";
  let devWatchStarted = false;
  let reloadInProgress = false;
  const syncAutoReloadControl = () => {
    if (!autoReloadButton) return;
    autoReloadButton.classList.toggle("is-active", autoReloadEnabled);
    autoReloadButton.setAttribute("aria-pressed", String(autoReloadEnabled));
    autoReloadButton.setAttribute("aria-label", autoReloadEnabled ? "Desactivar recarga automática" : "Activar recarga automática");
    autoReloadButton.title = autoReloadEnabled ? "La recarga automática está activa" : "La recarga automática está desactivada";
  };
  syncAutoReloadControl();
  autoReloadButton?.addEventListener("click", () => {
    autoReloadEnabled = !autoReloadEnabled;
    localStorage.setItem(AUTO_RELOAD_KEY, String(autoReloadEnabled));
    syncAutoReloadControl();
    if (autoReloadEnabled) void checkDevAssetChanges(true);
  });
  reloadAppButton?.addEventListener("click", () => { reloadInProgress = true; window.location.reload(); });

  async function checkDevAssetChanges(seed = false) {
    if (!autoReloadEnabled || reloadInProgress || document.visibilityState === "hidden") return;
    try {
      const response = await fetch(`/api/dev/changes?_=${Date.now()}`, { cache: "no-store" });
      if (!response.ok) return;
      const data = await response.json();
      if (typeof data.assets !== "string" || typeof data.backend !== "string") return;
      if (!knownAssetSignature || !knownBackendSignature || seed) {
        knownAssetSignature = data.assets; knownBackendSignature = data.backend; devWatchStarted = true; return;
      }
      if (data.backend !== knownBackendSignature && devWatchStarted) {
        knownBackendSignature = data.backend; knownAssetSignature = data.assets; reloadInProgress = true;
        const invoke = window.__TAURI__?.core?.invoke;
        if (typeof invoke === "function") {
          try { await invoke("restart_veyra"); } catch { reloadInProgress = false; window.location.reload(); }
        } else { window.location.reload(); }
        return;
      }
      if (data.assets !== knownAssetSignature && devWatchStarted) {
        knownAssetSignature = data.assets; reloadInProgress = true; window.location.reload();
      }
    } catch { /* El backend puede estar iniciando o reiniciándose; se reintentará. */ }
  }
  void checkDevAssetChanges(true);
  window.setInterval(() => void checkDevAssetChanges(), 2200);

  restartAppButton?.addEventListener("click", async () => {
    const confirmed = window.confirm("¿Reiniciar Veyra completamente? Tus ajustes y datos persistentes se conservarán.");
    if (!confirmed) return;
    const tauriInvoke = window.__TAURI__?.core?.invoke;
    if (typeof tauriInvoke !== "function") {
      alert("El reinicio completo requiere la versión de escritorio Tauri. En esta ventana puedes recargar la interfaz con Ctrl + R.");
      return;
    }
    try { await tauriInvoke("restart_veyra"); }
    catch (error) { alert(`No se pudo reiniciar Veyra: ${error instanceof Error ? error.message : String(error)}`); }
  });

  document.addEventListener("keydown", (event) => {
    // Atajo coherente con aplicaciones de escritorio: Ctrl+, abre Mi espacio.
    if ((event.ctrlKey || event.metaKey) && (event.key === "," || event.code === "Comma")) {
      event.preventDefault();
      els.navSettings?.click();
      return;
    }
    // Ctrl+Shift+R pide reinicio completo; Ctrl+R solo refresca la interfaz.
    if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "r") {
      event.preventDefault();
      restartAppButton?.click();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "r") {
      event.preventDefault();
      reloadInProgress = true;
      window.location.reload();
      return;
    }
    if (event.key === "F11" && typeof window.__TAURI__?.core?.invoke === "function") {
      event.preventDefault();
      if (veyraNativeWindow) {
        void veyraNativeWindow.isFullscreen().then((active) => veyraNativeWindow.setFullscreen(!active)).catch((error) => console.error(error));
      } else {
        void window.__TAURI__.core.invoke("toggle_fullscreen_veyra");
      }
      return;
    }
    if (event.altKey && event.shiftKey && event.key.toLowerCase() === "d") {
      event.preventDefault();
      void captureClipboardLink();
    }
  });

  for (const eventName of ["dragenter", "dragover"]) {
    els.inspectForm.addEventListener(eventName, (event) => { event.preventDefault(); els.inspectForm.classList.add("is-dragging"); });
  }
  for (const eventName of ["dragleave", "drop"]) {
    els.inspectForm.addEventListener(eventName, (event) => { event.preventDefault(); els.inspectForm.classList.remove("is-dragging"); });
  }
  els.inspectForm.addEventListener("drop", (event) => {
    const raw = event.dataTransfer?.getData("text/uri-list") || event.dataTransfer?.getData("text/plain") || "";
    const url = raw.split(/\r?\n/).find((line) => /^https?:\/\//i.test(line.trim()));
    if (url) { els.urlInput.value = url.trim(); void inspectCurrentUrl(); }
  });

  els.inspectForm.addEventListener("submit", (e) => {
    e.preventDefault();
    void inspectCurrentUrl();
  });

  els.pasteBtn.addEventListener("click", () => void captureClipboardLink());

  els.urlInput.addEventListener("paste", () => {
    setTimeout(() => {
      const val = els.urlInput.value.trim();
      if (val.startsWith("http://") || val.startsWith("https://")) {
        void inspectCurrentUrl();
      }
    }, 30);
  });

  els.enqueueBtn.addEventListener("click", () => void enqueueCurrent());
  els.previewDownloadBtn.addEventListener("click", () => void enqueueCurrent());
  els.previewClearBtn.addEventListener("click", () => {
    state.inspected = null;
    renderPreview();
  });

  els.deliveryIndividualBtn.addEventListener("click", () => setDeliveryMode("individual"));
  els.deliveryZipBtn.addEventListener("click", () => setDeliveryMode("zip"));
  els.optSplitChapters.addEventListener("change", updateActionLabels);
  els.optAllowPlaylist.addEventListener("change", updateActionLabels);

  els.proToggleBtn.addEventListener("click", () => {
    const open = els.proDrawer.classList.toggle("hidden") === false;
    els.proToggleBtn.setAttribute("aria-expanded", String(open));
  });

  els.playlistFilter.addEventListener("input", renderPlaylistEntries);

  els.selectAllBtn.addEventListener("click", () => {
    if (!state.inspected) return;
    state.selectedEntryIndexes = new Set(state.inspected.entries.map((e) => e.index));
    renderPlaylistEntries();
    updateActionLabels();
  });

  els.selectNoneBtn.addEventListener("click", () => {
    state.selectedEntryIndexes.clear();
    renderPlaylistEntries();
    updateActionLabels();
  });

  els.pauseQueueBtn.addEventListener("click", () => {
    void apiAction(state.queuePaused ? "/api/queue/resume" : "/api/queue/pause", "POST");
  });
  els.clearQueueBtn.addEventListener("click", () => void apiAction("/api/queue/clear", "POST"));

  els.librarySearch.addEventListener("input", renderLibrary);
  els.libraryKindFilter.addEventListener("change", renderLibrary);
  els.librarySort.addEventListener("change", renderLibrary);
  els.libraryCollectionFilter.addEventListener("change", renderLibrary);
  els.libraryApplyLabelsBtn.addEventListener("click", () => void applyLibraryAnnotations());
  els.refreshLibraryBtn.addEventListener("click", () => void loadLibrary());
  els.studioFile.addEventListener("change", () => {
    updateStudioOperationAvailability();
    syncStudioToolShortcuts();
  });
  els.studioOperation.addEventListener("change", updateStudioOperationAvailability);
  els.studioCompressionProfile.addEventListener("change", updateStudioOperationAvailability);
  document.querySelectorAll("[data-studio-operation]").forEach((button) => {
    button.addEventListener("click", () => {
      const operation = button.dataset.studioOperation;
      updateStudioOperationAvailability();
      const option = [...els.studioOperation.options].find((item) => item.value === operation);
      if (!option || (els.studioFile.value && option.disabled)) {
        els.studioStatus.textContent = "El archivo seleccionado no es compatible con esta herramienta. Elige otro archivo.";
        els.studioFile.focus();
        return;
      }
      els.studioOperation.value = operation;
      updateStudioOperationAvailability();
      syncStudioToolShortcuts();
      if (!els.studioFile.value) {
        els.studioStatus.textContent = "Ahora selecciona el archivo de origen y ejecuta la operación.";
        els.studioFile.focus();
      } else {
        els.studioStatus.textContent = `Herramienta seleccionada: ${option.textContent.trim()}. Puedes ejecutar la operación.`;
      }
    });
  });
  els.studioRunBtn.addEventListener("click", () => void runStudioOperation());
  els.workflowRunBtn.addEventListener("click", () => void runWorkflowBatch());
  els.workflowSavePresetBtn.addEventListener("click", saveWorkflowPreset);
  els.workflowPresets.addEventListener("change", () => {
    if (!els.workflowPresets.value) return;
    const index = Number(els.workflowPresets.value);
    const presets = JSON.parse(els.workflowPresets.dataset.presets || "[]");
    const preset = presets[index];
    if (!preset) return;
    els.workflowName.value = preset.name;
    document.querySelectorAll("[data-workflow-step]").forEach((select, stepIndex) => { select.value = preset.steps[stepIndex] || ""; });
    els.workflowStatus.textContent = `Plantilla «${preset.name}» cargada. Selecciona archivos compatibles.`;
  });
  els.metadataFile.addEventListener("change", () => void readMetadataEditor());
  els.metadataReadBtn.addEventListener("click", () => void readMetadataEditor());
  els.metadataSaveBtn.addEventListener("click", () => void saveMetadataEditor());
  els.metadataCoverBtn.addEventListener("click", () => void attachMetadataCover());
  els.automationType.addEventListener("change", updateAutomationScheduleFields);
  els.automationForm.addEventListener("submit", (event) => void createAutomation(event));
  els.refreshAutomationsBtn.addEventListener("click", () => void loadAutomations());
  els.giphySearchForm.addEventListener("submit", (event) => {
    event.preventDefault();
    state.giphyFavoriteView = false;
    els.giphyCategories.querySelectorAll("[data-giphy-category]").forEach((button) => button.classList.remove("is-active"));
    void loadGiphy(els.giphySearch.value.trim(), "search");
  });
  els.giphyCategories.querySelectorAll("[data-giphy-category]").forEach((button) => {
    button.addEventListener("click", () => {
      state.giphyFavoriteView = false;
      els.giphySearch.value = "";
      els.giphyCategories.querySelectorAll("[data-giphy-category]").forEach((item) => item.classList.toggle("is-active", item === button));
      void loadGiphy("", "category", false, button.dataset.giphyCategory);
    });
  });
  els.giphyTrendingBtn.addEventListener("click", () => {
    state.giphyFavoriteView = false;
    els.giphyCategories.querySelectorAll("[data-giphy-category]").forEach((button) => button.classList.remove("is-active"));
    void loadGiphy("", "trending");
  });
  els.giphyGifsTab.addEventListener("click", () => {
    state.giphyType = "gifs"; state.giphyFavoriteView = false;
    els.giphyGifsTab.classList.add("is-active"); els.giphyStickersTab.classList.remove("is-active");
    void loadGiphy(state.giphyQuery, state.giphyMode, false, state.giphyCategory);
  });
  els.giphyStickersTab.addEventListener("click", () => {
    state.giphyType = "stickers"; state.giphyFavoriteView = false;
    els.giphyStickersTab.classList.add("is-active"); els.giphyGifsTab.classList.remove("is-active");
    void loadGiphy(state.giphyQuery, state.giphyMode, false, state.giphyCategory);
  });
  els.giphyLoadMore.addEventListener("click", () => void loadGiphy(state.giphyQuery, state.giphyMode, true, state.giphyCategory));
  els.giphyFavoritesBtn.addEventListener("click", () => { state.giphyFavoriteView = true; els.giphyLoadMore.classList.add("hidden"); void renderGiphyFavorites(); });
  els.mediaDetailsStudio.addEventListener("click", () => {
    if (!state.detailFile) return;
    switchView("studio");
    els.studioFile.value = state.detailFile;
    els.studioOperation.value = "thumbnail";
    updateStudioOperationAvailability();
    if (els.mediaDetailsDialog.open) els.mediaDetailsDialog.close();
  });
  els.refreshSystemBtn.addEventListener("click", () => void loadSystemInfo());
  els.scanDuplicatesBtn.addEventListener("click", () => void scanExactDuplicates());

  els.autoRefreshLibrary.addEventListener("change", () => {
    localStorage.setItem("veyra-auto-refresh-library", String(els.autoRefreshLibrary.checked));
  });
  els.notifyOnComplete.addEventListener("change", async () => {
    localStorage.setItem("veyra-notify-complete", String(els.notifyOnComplete.checked));
    if (els.notifyOnComplete.checked && "Notification" in window && Notification.permission === "default") {
      try {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          els.notifyOnComplete.checked = false;
          localStorage.setItem("veyra-notify-complete", "false");
          if (els.desktopNotificationStatus) els.desktopNotificationStatus.textContent = "Permiso no concedido. Puedes activarlo más tarde desde la configuración del sistema.";
        } else if (els.desktopNotificationStatus) {
          els.desktopNotificationStatus.textContent = "Notificaciones activadas para las descargas completadas.";
        }
      } catch (error) {
        els.notifyOnComplete.checked = false;
        localStorage.setItem("veyra-notify-complete", "false");
        if (els.desktopNotificationStatus) els.desktopNotificationStatus.textContent = `Este entorno bloqueó las notificaciones: ${error instanceof Error ? error.message : String(error)}`;
      }
    } else if (!("Notification" in window)) {
      els.notifyOnComplete.checked = false;
      localStorage.setItem("veyra-notify-complete", "false");
      if (els.desktopNotificationStatus) els.desktopNotificationStatus.textContent = "Este entorno no ofrece notificaciones de escritorio.";
    } else if (els.notifyOnComplete.checked && Notification.permission === "denied") {
      els.notifyOnComplete.checked = false;
      localStorage.setItem("veyra-notify-complete", "false");
      if (els.desktopNotificationStatus) els.desktopNotificationStatus.textContent = "Las notificaciones están bloqueadas en Windows/WebView. Revisa los permisos de notificación de Veyra en la configuración del sistema.";
    } else if (els.notifyOnComplete.checked && Notification.permission === "granted" && els.desktopNotificationStatus) {
      els.desktopNotificationStatus.textContent = "Notificaciones activadas para las descargas completadas.";
    }
  });
  els.libZipSelectedBtn.addEventListener("click", () => {
    const files = [...state.selectedLibraryFiles];
    void downloadZipFiles(files, "veyra-seleccion");
  });

  els.playerCloseBtn.addEventListener("click", () => {
    els.audioPlayer.pause();
    els.videoPlayer.pause();
    els.playerBar.classList.add("hidden");
  });

  els.setCookiesBrowser.addEventListener("change", () => {
    els.cookiesFileRow.classList.toggle("hidden", els.setCookiesBrowser.value !== "file");
    els.cookiesProfileRow.classList.toggle(
      "hidden",
      els.setCookiesBrowser.value === "none" || els.setCookiesBrowser.value === "file",
    );
  });

  els.settingsForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const activeTab = document.querySelector(".settings-nav-item.is-active")?.id || "set-tab-space";
    if (!["set-tab-general", "set-tab-telegram"].includes(activeTab)) {
      closeSettingsDrawer();
      return;
    }
    try {
      await apiFetch("/api/settings", {
        method: "PUT",
        body: JSON.stringify({
          maxConcurrent: Number(els.setConcurrent.value),
          downloadRateLimit: els.setDownloadRate.value.trim(),
          defaultResolutionCap: els.setDefaultRes.value,
          cookiesBrowser: els.setCookiesBrowser.value,
          cookiesFilePath: els.setCookiesFile.value.trim(),
          cookiesProfile: els.setCookiesProfile.value.trim(),
          telegramBotEnabled: els.setTgEnabled.checked,
          telegramBotToken: els.setTgToken.value.trim(),
          telegramAllowedIds: els.setTgIds.value.trim(),
          telegramMode: els.setTgMode.value,
          telegramDefaultProfile: els.setTgProfile.value,
          telegramShowProgress: els.setTgProgress.checked,
          telegramAllowPlaylists: els.setTgPlaylists.checked,
          telegramKeepFiles: els.setTgKeep.checked,
          giphyApiKey: els.setGiphyKey.value.trim(),
          telegramMaxPlaylistItems: Number(els.setTgMaxPl.value),
        }),
      });
      closeSettingsDrawer();
      await loadAppInfo();
      await loadLibrary();
    } catch (err) {
      appendConsoleLine(err instanceof Error ? err.message : String(err), "error");
    }
  });

  els.clearTgTokenBtn.addEventListener("click", async () => {
    try {
      await apiFetch("/api/settings", {
        method: "PUT",
        body: JSON.stringify({ clearTelegramToken: true }),
      });
      await loadAppInfo();
    } catch (err) {
      appendConsoleLine(err instanceof Error ? err.message : String(err), "error");
    }
  });

  els.clearGiphyKeyBtn.addEventListener("click", async () => {
    try {
      await apiFetch("/api/settings", {
        method: "PUT",
        body: JSON.stringify({ clearGiphyApiKey: true }),
      });
      await loadAppInfo();
      els.giphyStatus.textContent = "Clave GIPHY eliminada.";
    } catch (err) {
      appendConsoleLine(err instanceof Error ? err.message : String(err), "error");
    }
  });

  els.updateYtdlpBtn.addEventListener("click", async () => {
    els.updateYtdlpBtn.disabled = true;
    els.updateYtdlpResult.classList.remove("hidden");
    els.updateYtdlpResult.textContent = "buscando actualizaciones de yt-dlp…";
    try {
      const res = await apiFetch("/api/update-ytdlp", { method: "POST" });
      els.updateYtdlpResult.textContent = res.output || `versión: ${res.ytDlpVersion}`;
      await loadAppInfo();
    } catch (err) {
      els.updateYtdlpResult.textContent = err instanceof Error ? err.message : String(err);
    } finally {
      els.updateYtdlpBtn.disabled = false;
    }
  });


}

async function bootstrapSession() {
  // La conexión en vivo no depende de que los endpoints REST terminen primero.
  try { connectWebSocket(); }
  catch (error) { console.warn("Veyra: no se pudo abrir la conexión en vivo:", error); }

  const infoTask = loadAppInfo().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    console.warn("Veyra: no se pudo cargar la configuración del servidor:", error);
    showToast(`El backend aún no responde: ${message}`, "error", 7000);
  });
  // Si la vista inicial ya lanzó su propia carga, no duplicamos la petición.
  const libraryTask = ["library", "studio"].includes(state.activeView) ? Promise.resolve() : loadLibrary();
  const queueTask = loadQueueSnapshot();
  updateAutomationScheduleFields();
  await Promise.allSettled([infoTask, libraryTask, queueTask]);
}

// La interfaz debe seguir siendo navegable aunque una preferencia local o
// IndexedDB tarde en responder. Antes se esperaba aquí, bloqueando wireEvents()
// y dejando todos los botones sin manejadores hasta terminar la lectura.
setupDialogFallbacks();
setupSettingsDrawer();
initMatrixRain();
renderHomeDashboard();
renderUserPresets();
populateWorkflowPresets();
wireEvents();
applyWorkspacePreferences();
syncWorkspacePreferenceControls();
const preferredStartupView = resolveWorkspaceStartView();
if (preferredStartupView !== "home") switchView(preferredStartupView);
void loadLocalPreferences().catch((error) => {
  console.error("Veyra: no se pudieron cargar algunas preferencias locales:", error);
  showToast("La interfaz está lista, pero algunas preferencias no pudieron cargarse.", "warning", 7000);
});
void bootstrapSession();
