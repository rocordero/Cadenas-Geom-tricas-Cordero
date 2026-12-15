import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const PARAM_DEFS = [
  { key: "a", label: "a", min: -5, max: 5, step: 0.1, defVal: 0, defMode: "const", defVel: 0.5, isInt: false },
  { key: "b", label: "b", min: -5, max: 5, step: 0.1, defVal: 0, defMode: "const", defVel: 0.5, isInt: false },
  { key: "r1", label: "r1", min: 0.5, max: 3.0, step: 0.1, defVal: 2.0, defMode: "const", defVel: 0.5, isInt: false },
  { key: "beta", label: "beta (°)", min: 8, max: 75, step: 0.5, defVal: 24, defMode: "var", defVel: 0.85, isInt: false },
  { key: "P", label: "P (°)", min: 0, max: 360, step: 1, defVal: 30, defMode: "var", defVel: 1.0, isInt: false },
  { key: "n", label: "n", min: 4, max: 18, step: 1, defVal: 12, defMode: "var", defVel: 0.25, isInt: true },
];

const PALETAS = {
  plasma: ["#0d0887", "#5302a3", "#8b0aa5", "#b83289", "#db5c68", "#f48849", "#febd2a", "#f0f921"],
  viridis: ["#440154", "#482878", "#3e4989", "#31688e", "#26828e", "#1f9e89", "#6ece58", "#fde725"],
  magma: ["#000004", "#2c115f", "#721f81", "#b63679", "#f1605d", "#feaf77", "#fcfdbf"],
  cool: ["#00ffff", "#2ad4ff", "#55aaff", "#8080ff", "#aa55ff", "#d42aff", "#ff00ff"],
};

const STORAGE_KEY = "cordero_disenos_guardados_v1";
let ultimaSemilla = null;

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function hexToRgb(hex) {
  const clean = hex.replace("#", "");
  const num = parseInt(clean, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

function colorDePaleta(nombre, t) {
  const stops = PALETAS[nombre] || PALETAS.plasma;
  const clamped = clamp(t, 0, 1);
  const scaled = clamped * (stops.length - 1);
  const i0 = Math.floor(scaled);
  const i1 = Math.min(stops.length - 1, i0 + 1);
  const frac = scaled - i0;
  const c0 = hexToRgb(stops[i0]);
  const c1 = hexToRgb(stops[i1]);
  const r = Math.round(c0.r + (c1.r - c0.r) * frac);
  const g = Math.round(c0.g + (c1.g - c0.g) * frac);
  const b = Math.round(c0.b + (c1.b - c0.b) * frac);
  return `rgb(${r}, ${g}, ${b})`;
}

function calcularCordero(k, r1, pRad, betaRad, a, b) {
  const senB = Math.sin(betaRad);
  const senP = Math.sin(pRad);
  const cosP = Math.cos(pRad);

  let factorDesp;
  if (Math.abs(senB) < 1e-12) {
    factorDesp = k - 1;
  } else {
    const mas = Math.pow(1 + senB, k - 1);
    const menos = Math.pow(1 - senB, k - 1);
    factorDesp = (mas - menos) / (senB * mas);
  }

  const desp = r1 * factorDesp;
  const xc = a + desp * senP;
  const yc = b + desp * cosP;
  const razon = (1 - senB) / (1 + senB);
  const radio = Math.abs(r1) * Math.pow(Math.abs(razon), k - 1);

  return { xc, yc, radio };
}

const contenedorParams = document.getElementById("controles-parametros");
const escena3dEl = document.getElementById("escena-3d");
const canvas2dEl = document.getElementById("escena-2d");
const resumenEl = document.getElementById("resumen-diseno");
const opacidadInput = document.getElementById("opacidad");
const opacidadVal = document.getElementById("opacidad-val");

function construirControles() {
  contenedorParams.innerHTML = "";
  for (const def of PARAM_DEFS) {
    const card = document.createElement("div");
    card.className = "param-card";
    card.innerHTML = `
      <div class="param-head">
        <span class="param-name">${def.label}</span>
        <select data-role="${def.key}">
          <option value="const" ${def.defMode === "const" ? "selected" : ""}>Constante</option>
          <option value="var" ${def.defMode === "var" ? "selected" : ""}>Variable</option>
        </select>
      </div>
      <div class="param-controls">
        <label>
          Valor (${def.min}..${def.max})
          <input type="number" data-val="${def.key}" min="${def.min}" max="${def.max}" step="${def.step}" value="${def.defVal}" />
        </label>
        <label>
          Velocidad (0..1)
          <input type="number" data-vel="${def.key}" min="0" max="1" step="0.05" value="${def.defVel}" />
        </label>
      </div>
    `;
    contenedorParams.appendChild(card);
  }
}

function leerConfiguracion() {
  const cfg = {};
  for (const def of PARAM_DEFS) {
    const rol = contenedorParams.querySelector(`[data-role="${def.key}"]`).value;
    const rawVal = parseFloat(contenedorParams.querySelector(`[data-val="${def.key}"]`).value);
    const rawVel = parseFloat(contenedorParams.querySelector(`[data-vel="${def.key}"]`).value);
    const valor = clamp(Number.isFinite(rawVal) ? rawVal : def.defVal, def.min, def.max);
    const vel = clamp(Number.isFinite(rawVel) ? rawVel : def.defVel, 0, 1);
    cfg[def.key] = {
      rol,
      valor: def.isInt ? Math.round(valor) : valor,
      vel,
      min: def.min,
      max: def.max,
      isInt: def.isInt,
    };
  }
  return cfg;
}

function sortearRolesAlAzar(rng) {
  const roles = PARAM_DEFS.map(() => (rng() < 0.5 ? "const" : "var"));
  if (roles.every((r) => r === "var")) roles[Math.floor(rng() * roles.length)] = "const";
  if (roles.every((r) => r === "const")) roles[Math.floor(rng() * roles.length)] = "var";

  PARAM_DEFS.forEach((def, idx) => {
    const rolSel = contenedorParams.querySelector(`[data-role="${def.key}"]`);
    const valInp = contenedorParams.querySelector(`[data-val="${def.key}"]`);
    rolSel.value = roles[idx];
    if (roles[idx] === "const") {
      const m = def.min + rng() * (def.max - def.min);
      valInp.value = def.isInt ? Math.round(m) : Number(m.toFixed(2));
    }
  });
}

function generarFamilias(cfg, numFamilias, rng) {
  const actual = { a: null, b: null, r1: null, beta: null, P: null, n: null };
  const familias = [];

  for (let idx = 0; idx < numFamilias; idx++) {
    for (const def of PARAM_DEFS) {
      const p = cfg[def.key];
      if (p.rol === "const") {
        actual[def.key] = p.valor;
      } else {
        const objetivo = p.min + rng() * (p.max - p.min);
        if (actual[def.key] === null) {
          actual[def.key] = objetivo;
        } else {
          actual[def.key] = actual[def.key] + p.vel * (objetivo - actual[def.key]);
        }
        actual[def.key] = clamp(actual[def.key], p.min, p.max);
      }
    }

    const nCount = Math.max(1, Math.round(actual.n));
    const pRad = (actual.P * Math.PI) / 180;
    const betaRad = (actual.beta * Math.PI) / 180;
    const elementos = [];

    for (let k = 1; k <= nCount; k++) {
      const item = calcularCordero(k, actual.r1, pRad, betaRad, actual.a, actual.b);
      if (item.radio >= 0.015) {
        elementos.push({ k, ...item });
      }
    }

    familias.push({
      idx,
      params: {
        a: Number(actual.a.toFixed(2)),
        b: Number(actual.b.toFixed(2)),
        r1: Number(actual.r1.toFixed(2)),
        beta: Number(actual.beta.toFixed(1)),
        P: Number(actual.P.toFixed(1)),
        n: nCount,
      },
      elementos,
    });
  }

  return familias;
}

// --- Render 2D ---
function dibujar2D(familias, paleta, opacidadBase) {
  const rect = canvas2dEl.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas2dEl.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas2dEl.height = Math.max(1, Math.floor(rect.height * dpr));

  const ctx = canvas2dEl.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, rect.width, rect.height);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, rect.width, rect.height);

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const fam of familias) {
    for (const el of fam.elementos) {
      minX = Math.min(minX, el.xc - el.radio);
      maxX = Math.max(maxX, el.xc + el.radio);
      minY = Math.min(minY, el.yc - el.radio);
      maxY = Math.max(maxY, el.yc + el.radio);
    }
  }
  if (!Number.isFinite(minX)) return;

  const span = Math.max(1, maxX - minX, maxY - minY) * 1.2;
  const cx = 0.5 * (minX + maxX);
  const cy = 0.5 * (minY + maxY);
  const scale = Math.min(rect.width, rect.height) / span;

  const total = Math.max(1, familias.length - 1);
  for (const fam of familias) {
    const color = colorDePaleta(paleta, fam.idx / total);
    for (const el of fam.elementos) {
      const px = rect.width * 0.5 + (el.xc - cx) * scale;
      const py = rect.height * 0.5 - (el.yc - cy) * scale;
      const pr = el.radio * scale;

      ctx.save();
      ctx.globalAlpha = Math.max(0.08, opacidadBase * Math.pow(0.94, el.k - 1));
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = Math.min(0.95, ctx.globalAlpha + 0.25);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.25;
      ctx.stroke();
      ctx.restore();
    }
  }
}

// --- Render 3D (solo esferas, sin ejes ni cuadrícula) ---
let renderer3d, scene3d, camera3d, controls3d, grupoEsferas3d;

function iniciar3D() {
  scene3d = new THREE.Scene();
  scene3d.background = new THREE.Color(0xffffff);

  const w = Math.max(1, escena3dEl.clientWidth);
  const h = Math.max(1, escena3dEl.clientHeight);
  camera3d = new THREE.PerspectiveCamera(45, w / h, 0.1, 500);
  camera3d.position.set(0, 0, 14);

  renderer3d = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer3d.setSize(w, h);
  renderer3d.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  escena3dEl.innerHTML = "";
  escena3dEl.appendChild(renderer3d.domElement);

  controls3d = new OrbitControls(camera3d, renderer3d.domElement);
  controls3d.enableDamping = true;

  const ambient = new THREE.AmbientLight(0xffffff, 1.35);
  const dir1 = new THREE.DirectionalLight(0xffffff, 1.1);
  dir1.position.set(8, 12, 10);
  const dir2 = new THREE.DirectionalLight(0xffffff, 0.6);
  dir2.position.set(-8, -6, -8);
  scene3d.add(ambient, dir1, dir2);

  grupoEsferas3d = new THREE.Group();
  scene3d.add(grupoEsferas3d);

  function animar() {
    requestAnimationFrame(animar);
    controls3d.update();
    renderer3d.render(scene3d, camera3d);
  }
  animar();
}

function dibujar3D(familias, paleta, opacidadBase) {
  if (!renderer3d) iniciar3D();

  while (grupoEsferas3d.children.length > 0) {
    const child = grupoEsferas3d.children[0];
    child.geometry.dispose();
    child.material.dispose();
    grupoEsferas3d.remove(child);
  }

  const total = Math.max(1, familias.length - 1);
  const box = new THREE.Box3();

  for (const fam of familias) {
    const color = new THREE.Color(colorDePaleta(paleta, fam.idx / total));
    for (const el of fam.elementos) {
      const mat = new THREE.MeshStandardMaterial({
        color,
        transparent: true,
        opacity: Math.max(0.14, opacidadBase * Math.pow(0.93, el.k - 1)),
        roughness: 0.35,
        metalness: 0.05,
        depthWrite: false,
      });
      const geo = new THREE.SphereGeometry(el.radio, 28, 20);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(el.xc, el.yc, 0);
      grupoEsferas3d.add(mesh);
      box.expandByObject(mesh);
    }
  }

  if (!box.isEmpty()) {
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z, 2);
    controls3d.target.copy(center);
    camera3d.position.set(center.x, center.y, center.z + maxDim * 2.1);
    controls3d.update();
  }
}

function renderizarTodo() {
  const modo = document.getElementById("modo-vista").value;
  const numFamilias = clamp(parseInt(document.getElementById("num-familias").value, 10) || 7, 1, 20);
  const paleta = document.getElementById("paleta").value;
  const opacidad = parseFloat(opacidadInput.value);
  opacidadVal.textContent = opacidad.toFixed(2);

  const semillaRaw = document.getElementById("semilla").value.trim();
  const semilla = semillaRaw !== "" ? Number(semillaRaw) || [...semillaRaw].reduce((acc, ch) => acc + ch.charCodeAt(0) * 31, 0) : Math.floor(Math.random() * 1e9);
  ultimaSemilla = semilla;
  document.getElementById("semilla").value = String(semilla);

  const rng = mulberry32(semilla);
  const cfg = leerConfiguracion();
  const familias = generarFamilias(cfg, numFamilias, rng);

  const fijos = PARAM_DEFS.filter((d) => cfg[d.key].rol === "const").map((d) => `${d.key}=${cfg[d.key].valor}`);
  const vars = PARAM_DEFS.filter((d) => cfg[d.key].rol === "var").map((d) => `${d.key}(v=${cfg[d.key].vel})`);
  resumenEl.textContent = `Semilla: ${semilla} | Constantes: ${fijos.join(", ") || "ninguna"} | Variables: ${vars.join(", ") || "ninguna"}`;

  if (modo === "3d") {
    escena3dEl.classList.remove("hidden");
    canvas2dEl.classList.add("hidden");
    dibujar3D(familias, paleta, opacidad);
  } else {
    escena3dEl.classList.add("hidden");
    canvas2dEl.classList.remove("hidden");
    dibujar2D(familias, paleta, opacidad);
  }
}

function obtenerDataUrlActual() {
  const modo = document.getElementById("modo-vista").value;
  if (modo === "3d") {
    if (!renderer3d) return "";
    renderer3d.render(scene3d, camera3d);
    return renderer3d.domElement.toDataURL("image/png");
  }
  return canvas2dEl.toDataURL("image/png");
}

function guardarPng() {
  const modo = document.getElementById("modo-vista").value;
  const semilla = ultimaSemilla ?? "diseno";
  const dataUrl = obtenerDataUrlActual();
  if (!dataUrl) return;

  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = `cordero_${modo}_semilla_${semilla}.png`;
  link.click();
}

function leerGuardados() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function escribirGuardados(lista) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(lista));
}

function capturarEstadoActual() {
  const cfg = leerConfiguracion();
  return {
    id: `${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    fecha: new Date().toLocaleString(),
    modo: document.getElementById("modo-vista").value,
    numFamilias: clamp(parseInt(document.getElementById("num-familias").value, 10) || 7, 1, 20),
    paleta: document.getElementById("paleta").value,
    opacidad: parseFloat(opacidadInput.value),
    semilla: ultimaSemilla,
    cfg,
    miniatura: obtenerDataUrlActual(),
  };
}

function aplicarEstadoGuardado(item) {
  document.getElementById("modo-vista").value = item.modo || "3d";
  document.getElementById("num-familias").value = item.numFamilias || 7;
  document.getElementById("paleta").value = item.paleta || "plasma";
  opacidadInput.value = item.opacidad ?? 0.38;
  document.getElementById("semilla").value = item.semilla ?? "";

  for (const def of PARAM_DEFS) {
    const p = item.cfg?.[def.key];
    if (!p) continue;
    contenedorParams.querySelector(`[data-role="${def.key}"]`).value = p.rol;
    contenedorParams.querySelector(`[data-val="${def.key}"]`).value = p.valor;
    contenedorParams.querySelector(`[data-vel="${def.key}"]`).value = p.vel;
  }

  renderizarTodo();
}

function renderizarGuardados() {
  const listaEl = document.getElementById("lista-guardados");
  const guardados = leerGuardados();
  listaEl.innerHTML = "";

  if (guardados.length === 0) {
    listaEl.innerHTML = `<p class="saved-empty">Aún no has guardado diseños. Usa "Guardar diseño" para conservar los que más te gusten.</p>`;
    return;
  }

  for (const item of guardados) {
    const card = document.createElement("div");
    card.className = "saved-card";

    const fijos = PARAM_DEFS.filter((d) => item.cfg?.[d.key]?.rol === "const").map((d) => d.key);
    const vars = PARAM_DEFS.filter((d) => item.cfg?.[d.key]?.rol === "var").map((d) => d.key);

    card.innerHTML = `
      <img class="saved-thumb" src="${item.miniatura || ""}" alt="Vista previa" />
      <div class="saved-meta">
        <div class="saved-title">${(item.modo || "3d").toUpperCase()} · Semilla ${item.semilla ?? "-"}</div>
        <div class="saved-sub">C: ${fijos.join(",") || "-"} | V: ${vars.join(",") || "-"}</div>
        <div class="saved-actions">
          <button type="button" class="btn-cargar">Cargar</button>
          <button type="button" class="btn-del">Borrar</button>
        </div>
      </div>
    `;

    card.querySelector(".btn-cargar").addEventListener("click", () => aplicarEstadoGuardado(item));
    card.querySelector(".btn-del").addEventListener("click", () => {
      const filtrados = leerGuardados().filter((g) => g.id !== item.id);
      escribirGuardados(filtrados);
      renderizarGuardados();
    });

    listaEl.appendChild(card);
  }
}

window.addEventListener("resize", () => {
  const modo = document.getElementById("modo-vista").value;
  if (modo === "3d" && renderer3d) {
    const w = Math.max(1, escena3dEl.clientWidth);
    const h = Math.max(1, escena3dEl.clientHeight);
    camera3d.aspect = w / h;
    camera3d.updateProjectionMatrix();
    renderer3d.setSize(w, h);
  } else if (modo === "2d") {
    renderizarTodo();
  }
});

document.getElementById("btn-generar").addEventListener("click", renderizarTodo);
document.getElementById("btn-sortear").addEventListener("click", () => {
  sortearRolesAlAzar(Math.random);
  renderizarTodo();
});
document.getElementById("btn-guardar-png").addEventListener("click", guardarPng);
document.getElementById("btn-guardar-diseno").addEventListener("click", () => {
  const estado = capturarEstadoActual();
  const actual = leerGuardados();
  actual.unshift(estado);
  escribirGuardados(actual.slice(0, 30));
  renderizarGuardados();
});
document.getElementById("btn-exportar-json").addEventListener("click", () => {
  const data = leerGuardados();
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "disenos_cordero_favoritos.json";
  a.click();
  URL.revokeObjectURL(url);
});
document.getElementById("input-importar-json").addEventListener("change", (ev) => {
  const file = ev.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const importados = JSON.parse(String(reader.result));
      if (!Array.isArray(importados)) return;
      const combinados = [...importados, ...leerGuardados()];
      escribirGuardados(combinados.slice(0, 30));
      renderizarGuardados();
    } catch {
      alert("El archivo JSON no tiene un formato válido.");
    }
  };
  reader.readAsText(file);
  ev.target.value = "";
});
opacidadInput.addEventListener("input", renderizarTodo);
document.getElementById("modo-vista").addEventListener("change", renderizarTodo);
document.getElementById("paleta").addEventListener("change", renderizarTodo);

construirControles();
renderizarTodo();
renderizarGuardados();
