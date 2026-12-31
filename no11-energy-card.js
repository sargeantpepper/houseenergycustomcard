/*
 * No. 11 Energy Card for Home Assistant
 *
 * An animated picture of the house's energy system, drawn in the same style as the
 * Garden Bar Solar Card: roof panels -> FoxESS hybrid inverter on the garage door ->
 * house, EP12 battery and the grid (Glow smart meter).
 *
 * Every figure is what the sensors report. Time left is worked out by the card from
 * the battery's charge level, its capacity and battery power.
 */

const CARD_VERSION = "1.8.0";

const DEFAULTS = {
  title: "Home energy",
  show_plan: true, // "Plan" pill in the heading that opens the Predbat plan in a pop-up
  plan_entity: "predbat.plan_html", // the pill shows only while this exists
  plan_card: { type: "custom:predbat-plan-card" }, // card shown in the card's own pop-up
  plan_navigation_path: "", // e.g. "#predbat" for a Bubble Card pop-up, or "/energy-dashboard/plan": the pill goes there instead
  plan_tap_action: null, // or any HA action (navigate, url, perform-action, fire-dom-event for browser_mod…)
  solar_power: "sensor.foxess_modbus_pv_power",
  grid_power: "sensor.glow_smart_meter_34865d13c250_smart_meter_electricity_power",
  battery_power: "sensor.battery_net_power",
  battery_level: "sensor.battery_soc",
  load_power: "sensor.load_power",
  weather: "weather.forecast_home_2",
  solar_today: "sensor.solar_energy_today", // optional daily energy sensors
  load_today: "",
  grid_import_today: "sensor.glow_smart_meter_34865d13c250_smart_meter_electricity_import_today",
  grid_export_today: "",
  cost_today: "predbat.cost_today", // Predbat: today's electricity cost in pence, net of export
  export_value_today: "", // optional: what export has earned today (pence or £)
  battery_temp: "",
  loads: [], // optional sensors, switches or lights to list underneath
  // Lights behind each front window: the window glows while any of them is on. Empty = it glows after dark.
  light_upstairs_left: [],
  light_upstairs_right: [],
  light_bay: [],
  light_entrance: [],
  downlights: [], // light(s) for the ten downlights under the canopy
  show_forecast: true, // Solcast chart for today and the next two days
  forecast_today: "sensor.solcast_pv_forecast_forecast_today",
  forecast_tomorrow: "sensor.solcast_pv_forecast_forecast_tomorrow",
  forecast_day3: "sensor.solcast_pv_forecast_forecast_day_3",
  low_soc: 15, // % where the battery counts as low
  min_soc: 10, // % the inverter keeps in reserve; time left runs down to this
  battery_capacity: 11.52, // kWh (FoxESS EP12)
  solar_peak: 5000, // W of panels (5 kW array), 0 = don't show a percentage
  flow_min: 30, // W; below this nothing is drawn as flowing
  battery_invert: false, // true if your sensor shows charging as negative
  grid_invert: false, // true if your sensor shows importing as negative
  animate: true,
  background_opacity: 100,
  glass_background: false,
  card_background: "",
};

// ---------- helpers ----------

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : null;
};
const list = (v) => (Array.isArray(v) ? v : v ? [v] : []).filter(Boolean);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fmtW = (w) => (w == null ? "–" : Math.abs(w) >= 1000 ? `${(w / 1000).toFixed(2)} kW` : `${Math.round(w)} W`);
const fmtWh = (w) => (w == null ? "–" : Math.abs(w) >= 1000 ? `${(w / 1000).toFixed(Math.abs(w) >= 10000 ? 1 : 2)} kWh` : `${Math.round(w)} Wh`);
// pence -> "84p" or "£1.84"; negative means export earned more than import cost
const fmtP = (p) => {
  if (p == null) return "–";
  const a = Math.abs(p), sign = p <= -0.5 ? "-" : "";
  return sign + (a >= 99.5 ? `£${(a / 100).toFixed(2)}` : `${Math.round(a)}p`);
};
const fmtH = (h) => {
  if (h >= 48) return `${Math.round(h / 24)} days`;
  const m = Math.round(h * 60);
  return m < 60 ? `${m} min` : h >= 10 ? `${Math.round(h)} h` : `${Math.floor(m / 60)} h ${m % 60} min`;
};

// ---------- what the system is doing ----------

const compute = (hass, cfg) => {
  const st = hass.states;
  const raw = (k) => (cfg[k] ? st[cfg[k]] : undefined);
  const val = (k) => {
    const s = raw(k);
    if (!s) return null;
    const n = num(s.state), u = s.attributes.unit_of_measurement;
    return n == null ? null : /^k(W|Wh)$/.test(u) ? n * 1000 : /^M(W|Wh)$/.test(u) ? n * 1e6 : n;
  };
  const gone = (k) => !!cfg[k] && (!raw(k) || ["unavailable", "unknown"].includes(raw(k).state));
  const m = {};
  const MIN = Number(cfg.flow_min) || 0;

  m.solar = val("solar_power");
  m.load = val("load_power");
  m.soc = val("battery_level");
  m.temp = val("battery_temp");
  m.today = { solar: val("solar_today"), load: val("load_today"), imp: val("grid_import_today"), exp: val("grid_export_today") };
  // Predbat reports pence; a sensor in pounds is converted
  const cs = raw("cost_today"), cv = cs ? num(cs.state) : null;
  m.cost = cv == null ? null : /£|gbp|eur|€|\$/i.test(cs.attributes.unit_of_measurement || "") ? cv * 100 : cv;
  const es = raw("export_value_today"), ev = es ? num(es.state) : null;
  m.expValue = ev == null ? null : /£|gbp|eur|€|\$/i.test(es.attributes.unit_of_measurement || "") ? ev * 100 : ev;
  let bat = val("battery_power"), grid = val("grid_power");
  if (bat != null && cfg.battery_invert) bat = -bat;
  if (grid != null && cfg.grid_invert) grid = -grid;
  m.bat = bat; // + charging, - discharging
  m.grid = grid; // + importing, - exporting
  m.configured = ["solar_power", "grid_power", "battery_power", "load_power", "battery_level"].some((k) => cfg[k]);
  m.offline = gone("solar_power") || gone("battery_power") || gone("battery_level");
  m.meterGone = gone("grid_power");

  const S = Math.max(0, m.solar || 0), L = Math.max(0, m.load || 0), B = bat || 0, G = grid || 0;
  const low = Number(cfg.low_soc), reserve = Number(cfg.min_soc), cap = Number(cfg.battery_capacity) * 1000;
  m.isLow = m.soc != null && m.soc <= low;
  m.stored = m.soc != null && cap > 0 ? (cap * m.soc) / 100 : null;
  m.time = null;
  if (cap > 0 && m.soc != null && Math.abs(B) >= MIN) {
    if (B < 0 && m.soc > reserve) m.time = { v: fmtH((((m.soc - reserve) / 100) * cap) / -B), l: `until ${reserve}%` };
    if (B > 0 && m.soc < 100) m.time = { v: fmtH((((100 - m.soc) / 100) * cap) / B), l: "until full" };
  }

  // Where the power goes. Solar serves the house first, then the battery, then the grid.
  const sHome = Math.min(S, L), surplus = S - sHome;
  const charging = B >= MIN, draining = B <= -MIN, importing = G >= MIN, exporting = G <= -MIN;
  const bHome = draining ? Math.min(-B, L - sHome) : 0, gHome = Math.max(0, L - sHome - bHome);
  const top = [["solar", sHome], ["bat", bHome], ["grid", gHome]].sort((a, b) => b[1] - a[1])[0][0];
  m.chargeFrom = charging ? (surplus >= B * 0.5 ? "solar" : "grid") : "";
  m.exportFrom = exporting ? (surplus - Math.max(B, 0) >= -G * 0.5 ? "solar" : "bat") : "";
  m.flow = {
    pv: { w: S >= MIN ? S : 0, c: "solar", rev: false },
    home: { w: L >= MIN ? L : 0, c: top, rev: false },
    bat: { w: Math.abs(B) >= MIN ? Math.abs(B) : 0, c: charging ? m.chargeFrom : "bat", rev: draining },
    grid: { w: Math.abs(G) >= MIN ? Math.abs(G) : 0, c: exporting ? m.exportFrom : "grid", rev: exporting },
  };
  m.dir = charging ? "up" : draining ? "down" : "";

  const soc = m.soc != null ? `${Math.round(m.soc)}%` : "";
  const left = m.time ? ` ${m.time.v} ${m.time.l}.` : "";
  let r;
  if (!m.configured) r = ["bad", "mdi:cog", "Not set up yet", "Edit the card and pick your sensors."];
  else if (m.offline) r = ["bad", "mdi:lan-disconnect", "Inverter not reporting", "The FoxESS readings are unavailable."];
  else if (m.isLow && !charging) r = ["bad", "mdi:battery-low", `Battery low at ${soc}`, importing ? `Importing ${fmtW(G)} from the grid.` : `House using ${fmtW(L)}.${left}`];
  else if (exporting) r = ["ok", "mdi:transmission-tower-export", `Exporting ${fmtW(-G)}`, `Solar ${fmtW(S)}, house using ${fmtW(L)}.${charging ? ` Battery charging at ${fmtW(B)}.` : ""}`];
  else if (charging && m.chargeFrom === "solar") r = ["ok", "mdi:solar-power", `Charging from solar`, `Battery ${soc}, taking ${fmtW(B)}.${left}`];
  else if (charging) r = ["off", "mdi:battery-charging", "Charging from the grid", `Battery ${soc}, taking ${fmtW(B)}.${left}`];
  else if (draining) r = ["wait", "mdi:home-battery", S >= MIN ? "Solar and battery sharing" : "Running on battery", `Battery ${soc}, giving ${fmtW(-B)}.${left}`];
  else if (importing) r = ["grid", "mdi:transmission-tower-import", "Importing from the grid", `${fmtW(G)} from the grid${S >= MIN ? `, ${fmtW(S)} from solar` : ""}.${soc ? ` Battery holding at ${soc}.` : ""}`];
  else if (S >= MIN) r = ["ok", "mdi:solar-power", "Running on solar", `Solar ${fmtW(S)}, house using ${fmtW(L)}.`];
  else r = ["off", "mdi:home-lightning-bolt", "All quiet", `House using ${fmtW(L)}.${soc ? ` Battery ${soc}.` : ""}`];
  [m.tone, m.icon, m.head, m.why] = r;
  return m;
};

// ---------- Solcast forecast ----------

// Each Solcast day sensor holds its total (kWh) as its state and the half-hourly
// forecast in `detailedForecast`: period_start, pv_estimate (kW), pv_estimate10, pv_estimate90.
const forecast = (hass, cfg) => {
  const keys = ["forecast_today", "forecast_tomorrow", "forecast_day3"];
  const now = Math.floor(Date.now() / 600e3) * 600e3, hod = (t) => { const d = new Date(t); return d.getHours() + d.getMinutes() / 60; };
  const days = keys.map((k, i) => {
    const s = cfg[k] && hass.states[cfg[k]];
    if (!s) return null;
    const a = s.attributes || {}, raw = a.detailedForecast || a.detailedHourly || [];
    const step = a.detailedForecast ? 0.5 : 1;
    const pts = raw.map((r) => ({ t: Date.parse(r.period_start) + (step * 3600e3) / 2, v: num(r.pv_estimate) || 0, lo: num(r.pv_estimate10), hi: num(r.pv_estimate90) }))
      .filter((r) => Number.isFinite(r.t)).sort((x, y) => x.t - y.t);
    const sum = pts.reduce((n, r) => n + r.v * step, 0);
    const date = pts.length ? new Date(pts[0].t) : new Date(now + i * 864e5);
    const name = i === 0 ? "Today" : i === 1 ? "Tomorrow" : date.toLocaleDateString(hass.locale?.language || undefined, { weekday: "long" });
    const peak = pts.reduce((b, r) => (r.v > b.v ? r : b), { v: 0, t: 0 });
    const left = i === 0 ? pts.filter((r) => r.t >= now).reduce((n, r) => n + r.v * step, 0) : null;
    return { id: cfg[k], name, kwh: num(s.state) ?? sum, pts, step, peak, left };
  });
  if (!days.some((d) => d && d.pts.length)) return null;
  // one shared daylight window and scale, so the three days compare at a glance
  let h0 = 24, h1 = 0, top = 0;
  for (const d of days) for (const r of (d && d.pts) || []) {
    if (Math.max(r.v, r.hi || 0) > 0.005) { h0 = Math.min(h0, hod(r.t) - d.step / 2); h1 = Math.max(h1, hod(r.t) + d.step / 2); }
    top = Math.max(top, r.v, r.hi || 0);
  }
  if (h0 >= h1) { h0 = 7; h1 = 17; }
  h0 = Math.floor(h0); h1 = Math.ceil(h1);
  top = top > 0 ? Math.ceil(top * 2) / 2 : 1;
  return { days, h0, h1, top, now, hod };
};

const fcChart = (f, d, isToday) => {
  const X = (t) => (((f.hod(t) - f.h0) / (f.h1 - f.h0)) * 100).toFixed(2), Y = (v) => (100 - (v / f.top) * 96).toFixed(2);
  const pts = d.pts.filter((r) => { const h = f.hod(r.t); return h >= f.h0 - 0.5 && h <= f.h1 + 0.5; });
  if (!pts.length) return `<svg viewBox="0 0 100 100" preserveAspectRatio="none"></svg>`;
  const line = pts.map((r) => `${X(r.t)},${Y(r.v)}`).join("L");
  const first = X(pts[0].t), last = X(pts[pts.length - 1].t);
  let band = "";
  if (pts.every((r) => r.hi != null && r.lo != null))
    band = `<path class="band" d="M${pts.map((r) => `${X(r.t)},${Y(r.hi)}`).join("L")}L${pts.slice().reverse().map((r) => `${X(r.t)},${Y(r.lo)}`).join("L")}Z"/>`;
  let nowL = "";
  if (isToday) {
    const h = f.hod(f.now);
    if (h > f.h0 && h < f.h1) { const x = (((h - f.h0) / (f.h1 - f.h0)) * 100).toFixed(2); nowL = `<rect class="past" x="0" y="0" width="${x}" height="100"/><path class="nowl" d="M${x},0V100"/>`; }
  }
  return `<svg viewBox="0 0 100 100" preserveAspectRatio="none"><path class="gridl" d="M0,52H100M0,4H100"/>${band}
    <path class="area" d="M${first},100L${line}L${last},100Z"/><path class="curve" d="M${line}"/>${nowL}</svg>`;
};

// ---------- drawing, in the house's own units ----------

// Cables run towards the inverter (or out of it, for the house and battery).
// A reversed flow (battery discharging, grid exporting) animates the other way.
const P = {
  pv: "M600,274L712,300V506L737,532V650H682",
  home: "M630,640H548V560H533",
  grid: "M-240,852H496L521,820V771M530,762H560V674H630",
  bat: "M650,687V712M662,687V712",
};

// [x, y, w, h, vertical bars, horizontal bars, lit at night]
const WINDOWS = [
  { id: "upstairs_left", f: [150, 316, 220, 96], sill: [148, 408, 224, 5], p: [[155, 322, 50, 22, [180], [], 1], [155, 350, 50, 56, [180], [378], 1], [213, 322, 95, 84, [232, 251, 270, 289], [343, 364, 385], 1], [316, 322, 50, 22, [341], [], 1], [316, 350, 50, 56, [341], [378], 1]] },
  { id: "upstairs_right", f: [565, 324, 114, 92], sill: [563, 413, 118, 5], p: [[570, 329, 48, 18, [594], []], [570, 354, 48, 56, [594], [382]], [626, 329, 48, 81, [650], [356, 383]]] },
  { id: "nb_up_left", f: [-208, 330, 122, 88], sill: [-210, 418, 126, 4], p: [[-203, 336, 54, 76, [-176], [361.3, 386.7], 1], [-143, 336, 52, 76, [-117], [361.3, 386.7], 1]] },
  { id: "nb_up_right", f: [858, 330, 126, 88], sill: [856, 418, 130, 4], p: [[863, 336, 56, 76, [891], [361.3, 386.7]], [925, 336, 54, 76, [952], [361.3, 386.7]]] },
  { id: "nb_down_left", f: [-212, 560, 80, 120], sill: [-214, 680, 84, 4], p: [[-207, 565, 70, 110, [-183.7, -160.3], [592.5, 620, 647.5]]] },
  { id: "nb_down_right", f: [850, 560, 104, 124], sill: [848, 684, 108, 4], p: [[855, 565, 94, 114, [878.5, 902, 925.5], [593.5, 622, 650.5], 1]] },
  { id: "bay", f: [66, 510, 286, 202], p: [[72, 514, 64, 52, [104], [540], 1], [144, 514, 134, 52, [163.1, 182.3, 201.4, 220.6, 239.7, 258.9], [540], 1], [286, 514, 60, 52, [316], [540], 1],
    [72, 574, 64, 134, [104], [607.5, 641, 674.5], 1], [144, 574, 134, 134, [170.8, 197.6, 224.4, 251.2], [607.5, 641, 674.5], 1], [286, 574, 60, 134, [], [607.5, 641, 674.5], 1]] },
  { id: "entrance", f: [390, 550, 114, 172], sill: [390, 720, 118, 5], p: [[396, 555, 102, 30, [430, 464], [], 1], [396, 592, 102, 124, [421.5, 447, 472.5], [616.8, 641.6, 666.4, 691.2], 1]] },
];

const bars = (x, y, w, h, vx, hy, cls) => `<path class="${cls}" d="${vx.map((v) => `M${v},${y}V${y + h}`).join("")}${hy.map((v) => `M${x},${v}H${x + w}`).join("")}"/>`;
const windows = () => WINDOWS.map((o) => {
  const [x, y, w, h] = o.f;
  let s = `<rect class="wsh" x="${x + 3}" y="${y + 4}" width="${w}" height="${h}"/><rect class="wf" x="${x}" y="${y}" width="${w}" height="${h}"/>`;
  for (const [px, py, pw, ph, vx, hy] of o.p) s += `<rect class="gl" x="${px}" y="${py}" width="${pw}" height="${ph}"/>${bars(px, py, pw, ph, vx, hy, "bar")}`;
  if (o.sill) s += `<rect class="sill" x="${o.sill[0]}" y="${o.sill[1]}" width="${o.sill[2]}" height="${o.sill[3]}"/>`;
  return s;
}).join("");
// Ten downlights under the white canopy edge, across the front of No. 11 (x -25 to 825)
const DL_X = Array.from({ length: 10 }, (_, i) => +(15 + i * 85.5).toFixed(1));
const downlightFittings = () => DL_X.map((x) => `<ellipse class="dlf" cx="${x}" cy="510.8" rx="5.5" ry="1.8"/>`).join("");
const downlightGlow = () => `<g class="dl">${DL_X.map((x) =>
  `<path class="cone" d="M${x - 3},511L${x + 3},511L${x + 30},600L${x - 30},600Z" fill="url(#n11-cone)"/><ellipse class="dlc" cx="${x}" cy="511" rx="4.5" ry="1.6"/><ellipse class="dlh" cx="${x}" cy="513" rx="11" ry="4"/>`).join("")}</g>`;

// One group per window. Panes marked "auto" glow after dark; a window linked to lights glows (all panes) while they are on.
const POOLS = { bay: [210, 800, 260, 40], entrance: [447, 800, 110, 26] };
const glows = () => WINDOWS.map((o) => `<g class="wg" data-w="${o.id}">${o.p.map(([x, y, w, h, vx, hy, auto]) =>
  `<g class="${auto ? "auto" : "man"}"><rect class="lw" x="${x}" y="${y}" width="${w}" height="${h}"/>${bars(x, y, w, h, vx, hy, "lwb")}</g>`).join("")}${POOLS[o.id] ?
  `<ellipse class="pool auto" cx="${POOLS[o.id][0]}" cy="${POOLS[o.id][1]}" rx="${POOLS[o.id][2]}" ry="${POOLS[o.id][3]}" fill="url(#n11-pool)"/>` : ""}</g>`).join("");

const trees = () => {
  let d = "M-240,250", x = -250, i = 0;
  while (x < 1050) {
    const side = clamp(Math.abs(x - 430) / 380, 0, 1);
    const r = 14 + 14 * side + ((i * 37) % 9), top = 244 - (10 + 34 * side + ((i * 53) % 13));
    d += `L${x},${top + r * 0.6}A${r},${r} 0 0 1 ${x + r * 1.7},${top + r * 0.6}`;
    x += r * 1.5;
    i++;
  }
  return `<path class="trees" d="${d}L1050,250Z"/>`;
};

const panels = () => {
  const poly = (pts) => `M${pts.map((p) => p.join(",")).join("L")}Z`;
  const A = [[110, 244], [383, 244], [375, 273], [52, 273]], B = [[463, 244], [640, 244], [692, 273], [470, 273]];
  const grid = "M178.2,244L132.8,273M246.5,244L213.5,273M314.8,244L294.2,273M81,258.5H379M522,244L544,273M581,244L618,273M466.5,258.5H666";
  return `<path class="pvsh" d="${poly(A.map(([x, y]) => [x + 2, y + 3]))}${poly(B.map(([x, y]) => [x + 2, y + 3]))}"/>
    <path class="pv" d="${poly(A)}${poly(B)}"/><path class="pvl" d="${grid}"/><path class="shine" d="${poly(A)}${poly(B)}"/>`;
};

const scene = (view) => {
  const rows = (x0, x1, y0, y1, step) => { let d = ""; for (let y = y0 + step; y < y1; y += step) d += `M${x0},${y}H${x1}`; return d; };
  let stars = "", rain = "";
  [[257, 161], [527, 164], [730, 126], [162, 193], [895, 131], [78, 129], [841, 179], [-99, 150], [-167, 128], [563, 192], [644, 141], [951, 163], [44, 153], [663, 170], [459, 184], [104, 188], [202, 172], [944, 118], [760, 132], [330, 140]].forEach(([x, y], i) =>
    (stars += `<circle cx="${x}" cy="${y}" r="${1.3 + (i % 3) * 0.5}" style="animation-delay:${-i * 0.7}s"/>`));
  for (let i = 0; i < 46; i++) rain += `<path d="M${-200 + ((i * 131) % 1240)},${105 + ((i * 71) % 160) - 40}l-8,26" style="animation-delay:${-((i * 0.37) % 1).toFixed(2)}s"/>`;
  const cloud = (x, y, k) => `<path d="M${x},${y}h${100 * k}a${20 * k},${20 * k} 0 0 0 ${-6 * k},${-40 * k}a${32 * k},${32 * k} 0 0 0 ${-60 * k},${-10 * k}a${26 * k},${26 * k} 0 0 0 ${-34 * k},${50 * k}Z"/>`;
  const cable = (k) => `<path class="cab" d="${P[k]}"/>`;
  const live = (k) => `<path class="live" data-k="${k}" d="${P[k]}"/><path class="dash" data-k="${k}" d="${P[k]}"/>`;
  let ribs = "";
  for (let y = 526; y < 784; y += 8) ribs += `M540,${y}H772`;

  return `<svg class="art" viewBox="${view.join(" ")}" aria-hidden="true">
  <defs>
    <linearGradient id="n11-sky" x1="0" y1="0" x2="0" y2="1"><stop class="s1" offset=".1"/><stop class="s2" offset=".3"/></linearGradient>
    <linearGradient id="n11-gl" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b7cadf"/><stop offset=".55" stop-color="#5f7189"/><stop offset="1" stop-color="#36404f"/></linearGradient>
    <linearGradient id="n11-shd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".32"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient>
    <linearGradient id="n11-cone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe2a8" stop-opacity=".55"/><stop offset="1" stop-color="#ffe2a8" stop-opacity="0"/></linearGradient>
    <radialGradient id="n11-pool"><stop offset="0" stop-color="#ffc56b" stop-opacity=".45"/><stop offset="1" stop-color="#ffc56b" stop-opacity="0"/></radialGradient>
    <pattern id="n11-brick" width="20" height="14" patternUnits="userSpaceOnUse"><rect width="20" height="14" class="brk"/><path class="mort" d="M0,.5H20M0,7.5H20M.5,0V7M10.5,7V14"/></pattern>
    <pattern id="n11-pave" width="40" height="16" patternUnits="userSpaceOnUse"><rect width="40" height="16" class="pave"/><path class="pavel" d="M0,.5H40M0,8.5H40M.5,0V8M20.5,0V8M10.5,8V16M30.5,8V16"/></pattern>
    <clipPath id="n11-cell"><rect x="633" y="736" width="46" height="28" rx="2"/></clipPath>
  </defs>
  <rect x="-240" y="0" width="1280" height="900" fill="url(#n11-sky)"/>
  <g class="stars">${stars}</g>
  <g class="sun"><circle cx="815" cy="165" r="44" opacity=".22"/><circle cx="815" cy="165" r="27"/></g>
  <path class="moon" d="M-50,140a26,26 0 1 0 22,40a22,22 0 0 1 -22,-40Z"/>
  <g class="clouds">${cloud(-120, 190, 1)}${cloud(220, 160, 0.8)}${cloud(620, 210, 1.1)}</g>
  ${trees()}
  <path class="mast" d="M426,118V166M407,124L443,132"/><path class="yagi" d="M411,118v12M417,119v12M423,121v12M429,122v12M435,124v12"/>

  <rect class="roof" x="-240" y="244" width="1280" height="49"/><path class="roofl" d="${rows(-240, 1040, 244, 292, 7)}"/>
  <rect class="chim" x="388" y="168" width="34" height="80" fill="url(#n11-brick)"/><rect class="cope" x="385" y="164" width="40" height="8"/>
  <rect class="lead" x="386" y="240" width="37" height="12"/><rect class="pot" x="397" y="146" width="16" height="20"/><rect class="potr" x="395" y="143" width="20" height="5"/>
  ${panels()}
  <rect class="gutter" x="-240" y="292" width="1280" height="5"/><rect class="fascia" x="-240" y="297" width="1280" height="20"/>

  <rect class="render2" x="-240" y="317" width="215" height="160"/><rect class="board" x="-25" y="317" width="63" height="162"/><path class="boardl" d="${rows(-25, 38, 317, 479, 9)}"/>
  <rect class="render" x="38" y="317" width="708" height="162"/><rect x="746" y="317" width="294" height="162" fill="url(#n11-brick)"/>
  <rect class="eave" x="-240" y="317" width="1280" height="26" fill="url(#n11-shd)"/>
  <rect class="canopy1" x="-240" y="477" width="1280" height="9"/><rect class="canopy2" x="-240" y="486" width="1280" height="16"/><rect class="fascia" x="-240" y="502" width="1280" height="8"/>${downlightFittings()}
  <rect class="render2" x="-240" y="510" width="215" height="280"/><rect x="-25" y="510" width="93" height="280" fill="url(#n11-brick)"/>
  <rect class="render" x="68" y="510" width="465" height="280"/><rect x="778" y="510" width="262" height="280" fill="url(#n11-brick)"/>
  <rect class="board" x="66" y="712" width="286" height="74"/><path class="boardl" d="${rows(66, 352, 712, 786, 9)}"/><rect class="board" x="568" y="418" width="111" height="59"/><path class="boardl" d="${rows(568, 679, 418, 477, 9)}"/>
  ${windows()}
  <rect class="hood" x="377" y="537" width="141" height="10"/>
  <rect class="plate" x="512" y="628" width="18" height="12" rx="1"/><text class="plt" x="521" y="637.5" text-anchor="middle">11</text>
  <rect class="wf" x="972" y="590" width="62" height="200"/><rect class="door" x="978" y="596" width="50" height="194"/><rect class="gl" x="984" y="606" width="38" height="40"/>

  <rect class="surround" x="533" y="510" width="245" height="280"/><rect class="gdoor" x="540" y="518" width="232" height="270"/><path class="rib" d="${ribs}"/>
  <path class="ribsec" d="M540,584H772M540,650H772M540,716H772"/><rect class="gshd" x="540" y="518" width="232" height="14"/><rect class="gfoot" x="540" y="782" width="232" height="6"/>
  <rect class="eave" x="-240" y="510" width="1280" height="24" fill="url(#n11-shd)"/>
  <path class="pipe" d="M-25,300V790M825,300V790"/>
  <rect y="790" x="-240" width="1280" height="110" fill="url(#n11-pave)"/><rect class="eave" x="-240" y="790" width="1280" height="14" fill="url(#n11-shd)"/>

  ${cable("pv")}${cable("home")}${cable("grid")}<path class="lead2" d="${P.bat}"/>
  <rect class="mbox" x="512" y="742" width="18" height="28" rx="1.5"/><rect class="mscr" x="515" y="747" width="12" height="7"/>
  <g class="inv"><rect class="dsh" x="633" y="630" width="52" height="61" rx="4"/><rect class="case" x="630" y="626" width="52" height="61" rx="4"/>
    <rect class="face" x="636" y="633" width="40" height="30" rx="2"/><rect class="plate2" x="633" y="677" width="46" height="8" rx="1"/><path class="gland" d="M640,681h4M650,681h4M662,681h4M672,681h4"/></g>
  <g class="ep"><rect class="dsh" x="623.5" y="716" width="71" height="64" rx="4"/><rect class="case" x="620.5" y="712" width="71" height="64" rx="4"/>
    <rect class="band" x="625.5" y="720" width="61" height="8" rx="1.5"/><rect class="well" x="633" y="736" width="46" height="28" rx="2"/><path class="feet" d="M625,776h9M678,776h9"/></g>

  <path class="dark" d="M-240,244H385V140H445V244H1040V904H-240Z"/>
  <g class="lights">${glows()}${downlightGlow()}</g>

  <g class="invl"><rect class="scr" x="642" y="637" width="28" height="12" rx="1.5"/><path class="sine" d="M645,643q2.7,-7 5.5,0t5.5,0t5.5,0t5.5,0"/>
    <circle class="led" cx="647" cy="656" r="2.2"/><circle class="led" cx="656" cy="656" r="2.2"/><circle class="led amb" cx="665" cy="656" r="2.2"/></g>
  <g class="epl">${[0, 1, 2, 3, 4].map((k) => `<rect class="seg" data-i="${k}" x="${641 + k * 6.5}" y="722.8" width="3.6" height="2.4" rx=".6"/>`).join("")}
    <g clip-path="url(#n11-cell)"><rect class="fill" x="633" y="736" width="46" height="28"/></g><path class="tick" d=""/><path class="bolt" d="M659,739l-9,12h6l-2,10l10,-13h-6Z"/></g>
  ${live("pv")}${live("home")}${live("grid")}${live("bat")}
  <g class="rain">${rain}</g>
</svg>`;
};

const STYLE = `
  :host { display:block; --n-sun:#f5b93a; --n-bat:#4fc38a; --n-grid:#ef6c7a; --n-home:#55b4e8; --n-bad:var(--error-color,#ef5350);
    --n-fg:var(--primary-text-color,#fff); --n-mut:var(--secondary-text-color,#aaa); }
  ha-card { display:block; box-sizing:border-box; padding:16px; overflow:hidden; font-size:14px; }
  [hidden] { display:none !important; }
  .t-ok { --tone:var(--n-bat); } .t-wait { --tone:var(--n-sun); } .t-bad { --tone:var(--n-bad); } .t-off { --tone:var(--n-home); } .t-grid { --tone:var(--n-grid); }
  .head { display:flex; align-items:center; gap:14px; margin-bottom:12px; }
  .badge { width:48px; height:48px; border-radius:14px; flex:none; display:flex; align-items:center; justify-content:center; --mdc-icon-size:26px;
    background:color-mix(in srgb, var(--tone) 20%, transparent); color:color-mix(in srgb, var(--tone) 65%, var(--n-fg)); }
  .ht { flex:1; min-width:0; }
  .pill { flex:none; align-self:flex-start; display:flex; align-items:center; gap:6px; padding:7px 13px; border-radius:99px; font-size:13px; font-weight:600; color:var(--n-fg);
    background:color-mix(in srgb, var(--n-fg) 9%, transparent); --mdc-icon-size:17px; } .pill ha-icon { color:var(--n-sun); }
  .pill:hover { background:color-mix(in srgb, var(--n-fg) 15%, transparent); } .title { font-size:.85em; color:var(--n-mut); line-height:1.3; }
  .hl { font-size:1.2em; font-weight:700; line-height:1.25; color:var(--n-fg); } .sub { color:var(--n-mut); line-height:1.35; }

  .stage { position:relative; border-radius:14px; overflow:hidden; }
  .art { display:block; width:100%; height:auto; }
  .s1,.s2 { transition:stop-color 2s; } .s1 { stop-color:#5fa9da; } .s2 { stop-color:#cfe6ee; }
  .dusk .s1 { stop-color:#51598f; } .dusk .s2 { stop-color:#f0a777; } .night .s1 { stop-color:#0f1631; } .night .s2 { stop-color:#2b3760; }
  .grey .s1 { stop-color:#8297a5; } .grey .s2 { stop-color:#c5d0d4; } .grey.night .s1 { stop-color:#141a2b; } .grey.night .s2 { stop-color:#2a3347; }
  .stars,.moon,.clouds,.rain { display:none; } .night:not(.grey) .stars,.night:not(.grey) .moon,.cloudy .clouds,.wet .rain { display:inline; }
  .night .sun,.grey .sun { display:none; } .sun { fill:#ffe08a; } .dusk .sun { fill:#ffc27a; transform:translateY(60px); } .moon { fill:#eef0dc; } .stars { fill:#fff; }
  .stars circle { animation:n-tw 4s ease-in-out infinite; } @keyframes n-tw { 50% { opacity:.25; } }
  .clouds { fill:#f4f8fa; opacity:.85; } .night .clouds { fill:#4a5676; opacity:.7; } .rain path { stroke:#cfe4f2; stroke-width:2; opacity:.6; animation:n-rain .8s linear infinite; }
  @keyframes n-rain { to { transform:translate(-160px,640px); } }
  .trees { fill:#6d7f55; transition:fill 2s; } .dusk .trees { fill:#4b5a47; } .night .trees { fill:#1d2630; }
  .mast,.yagi { fill:none; stroke:#4a4d52; stroke-width:2; } .yagi { stroke-width:1.3; }
  .roof { fill:#6f5446; } .roofl { stroke:#5a4339; stroke-width:1.2; } .cope { fill:#ad9f8c; } .lead { fill:#7c8186; } .pot { fill:#b6643e; } .potr { fill:#97512f; }
  .brk { fill:#a85c40; } .mort { stroke:#c9b9a2; stroke-width:1; fill:none; } .chim { stroke:none; }
  .pv { fill:#24375a; stroke:#d6dde4; stroke-width:2.2; } .pvl { stroke:#6f8db8; stroke-width:.9; } .pvsh { fill:#000; opacity:.25; }
  .shine { fill:#ffe9a8; opacity:0; transition:opacity 1.5s; } .stage.sunny .shine { opacity:calc(var(--lvl,0) * .16); }
  .gutter { fill:#232427; } .fascia { fill:#efefeb; } .render { fill:#e9dcc0; } .render2 { fill:#e3d5b8; } .board { fill:#ecece7; } .boardl { stroke:#c9c9c2; stroke-width:1.2; }
  .canopy1 { fill:#2c2e32; } .canopy2 { fill:#3a3d42; }
  .wf { fill:#f2f2ee; } .wsh { fill:#000; opacity:.18; } .gl { fill:url(#n11-gl); } .bar { stroke:#f2f2ee; stroke-width:2.2; } .sill { fill:#f7f7f3; }
  .hood { fill:#f4f4f0; } .plate { fill:#2b2c2e; } .plt { fill:#ebe7da; font:700 9px Georgia, serif; } .door { fill:#6e2a2b; }
  .surround { fill:#efefeb; } .gdoor { fill:#41464d; } .rib { stroke:#353a40; stroke-width:1.6; } .ribsec { stroke:#2a2e33; stroke-width:2.4; } .gshd { fill:#000; opacity:.3; } .gfoot { fill:#1a1b1d; }
  .pipe { fill:none; stroke:#3a3c40; stroke-width:4; } .pave { fill:#8f9193; } .pavel { stroke:#7b7d80; stroke-width:1; fill:none; }
  .mbox { fill:#f2f2ee; stroke:#b9bcbf; } .mscr { fill:#2d3b45; }
  .case { fill:#e9ebec; stroke:#a9b0b4; stroke-width:1.2; } .dsh { fill:#000; opacity:.35; } .face { fill:#2f343a; } .plate2 { fill:#5b6066; } .gland { stroke:#1f2124; stroke-width:4; }
  .band { fill:#3c4046; } .well { fill:#1b2529; } .feet { stroke:#4b4f55; stroke-width:3; }
  .dark { fill:#0a1030; opacity:0; transition:opacity 2s; pointer-events:none; } .dusk .dark { opacity:.25; } .night .dark { opacity:.6; } .grey .dark { opacity:.12; } .grey.night .dark { opacity:.64; }
  .wg .auto,.wg .man { opacity:0; transition:opacity 1.2s; }
  .dusk .wg:not(.linked) .auto { opacity:.75; } .night .wg:not(.linked) .auto { opacity:1; }
  .wg.linked.on .auto,.wg.linked.on .man { opacity:var(--lv,1); } .stage:not(.night):not(.dusk) .wg.linked.on > * { opacity:calc(var(--lv,1) * .45); }
  .stage:not(.night):not(.dusk) .wg.linked.on .pool { opacity:0; }
  .dlf { fill:#c9cdd1; stroke:#8e959b; stroke-width:.6; }
  .dl { opacity:0; transition:opacity 1s; } .dl.on { opacity:var(--dlv,1); } .dlc { fill:#fff6dc; } .dlh { fill:#ffe2a8; opacity:.45; }
  .stage:not(.night):not(.dusk) .dl .cone,.stage:not(.night):not(.dusk) .dl .dlh { display:none; } .dusk .dl .cone { opacity:.7; }
  .lw { fill:#f7c77d; } .lwb { stroke:#7c5c3c; stroke-width:2; } .pool { opacity:.9; }
  .scr { fill:#15242c; } .sine { fill:none; stroke:#7fd6ff; stroke-width:1.6; opacity:0; } .on .sine { opacity:1; }
  .led { fill:#6f787c; } .on .led { fill:#4be08f; } .led.amb { fill:#6f787c; } .lost .led { fill:var(--n-bad); }
  .seg { fill:#5d6268; } .seg.lit { fill:#5fe0a0; } .charge .seg.top { animation:n-pulse 1.8s ease-in-out infinite; }
  .fill { fill:var(--n-bat); transform-box:fill-box; transform-origin:bottom; transform:scaleY(var(--soc,0)); transition:transform 1.5s; } .low .fill { fill:var(--n-bad); }
  .tick { stroke:#fff; stroke-opacity:.65; stroke-width:1.2; stroke-dasharray:3 3; } .bolt { display:none; fill:#fff; } .charge .bolt { display:inline; animation:n-pulse 1.8s ease-in-out infinite; }
  @keyframes n-pulse { 50% { opacity:.35; } }
  .cab,.lead2,.live,.dash { fill:none; stroke-linecap:round; stroke-linejoin:round; } .cab { stroke:#59646a; stroke-width:6; } .lead2 { stroke:#3e4247; stroke-width:4; }
  .night .cab { stroke:#3c454b; }
  .live { stroke-width:6; opacity:0; transition:opacity .8s; } .live.go { opacity:.75; }
  .c-solar { stroke:var(--n-sun); } .c-bat { stroke:var(--n-bat); } .c-grid { stroke:var(--n-grid); }
  /* travelling pulses: a bright pill every 60 units, quicker as the power goes up */
  .dash { stroke-width:9; stroke-dasharray:6 54; display:none; filter:drop-shadow(0 0 3px rgba(255,255,255,.7)); }
  .dash.c-solar { stroke:#fff1bf; } .dash.c-bat { stroke:#cffbe4; } .dash.c-grid { stroke:#ffd6db; }
  .dash.go { display:inline; animation:n-flow 2.4s linear infinite; } .dash.rev { animation-name:n-back; } .dash.mid { animation-duration:1.5s; } .dash.fast { animation-duration:.9s; }
  @keyframes n-flow { from { stroke-dashoffset:0; } to { stroke-dashoffset:-60px; } } @keyframes n-back { from { stroke-dashoffset:0; } to { stroke-dashoffset:60px; } }
  .still * { animation:none !important; }

  button { all:unset; box-sizing:border-box; cursor:pointer; -webkit-tap-highlight-color:transparent; }
  button:focus-visible { outline:2px solid var(--primary-color,#03a9f4); outline-offset:2px; }
  .lb { position:absolute; transform:translate(-50%,-50%); padding:4px 9px; border-radius:10px; background:rgba(15,22,30,.74); color:#fff; font-size:12px; line-height:15px; white-space:nowrap; text-align:center; }
  .lb b { display:block; font-size:16px; line-height:20px; font-variant-numeric:tabular-nums; }
  .lb.l-solar b { color:#ffd676; } .lb.l-home b { color:#9bd8fa; } .lb.l-bat b { color:#8be8b8; } .lb.l-grid b { color:#ffadb5; } .lb.l-grid.exp b { color:#ffd676; } .low .lb.l-bat b { color:#ff9c94; }

  .meter { position:relative; height:10px; border-radius:5px; margin:14px 0 4px; background:color-mix(in srgb, var(--n-fg) 13%, transparent); }
  .meter i { position:absolute; inset:0 auto 0 0; border-radius:5px; background:var(--n-bat); transition:width 1s; } .meter.low i { background:var(--n-bad); }
  .meter u { position:absolute; top:-3px; bottom:-3px; width:2px; background:var(--n-fg); opacity:.7; }
  .marks { position:relative; height:16px; font-size:11px; color:var(--n-mut); } .marks span { position:absolute; transform:translateX(-50%); white-space:nowrap; }
  .tiles { display:grid; grid-template-columns:repeat(auto-fit,minmax(170px,1fr)); gap:8px; margin-top:8px; }
  .tile { display:flex; flex-direction:column; justify-content:flex-start; padding:10px 12px; border-radius:12px; background:color-mix(in srgb, var(--n-fg) 6%, transparent); min-width:0; }
  .tn { display:flex; align-items:center; gap:5px; font-size:12px; color:var(--n-mut); --mdc-icon-size:15px; } .tn ha-icon { color:var(--c); }
  .tv { font-size:20px; font-weight:700; line-height:27px; color:var(--n-fg); font-variant-numeric:tabular-nums; } .tv:has(.tvs) { display:flex; flex-wrap:wrap; align-items:baseline; column-gap:5px; } .tvs { display:inline-block; white-space:nowrap; font-size:13px; line-height:18px; font-weight:400; color:var(--n-mut); } .tc { font-size:13px; font-weight:600; line-height:18px; color:var(--n-fg); } .td { font-size:12px; line-height:16px; color:var(--n-mut); }
  .loads { display:flex; flex-wrap:wrap; gap:6px; margin-top:8px; }
  .load { display:flex; align-items:center; gap:6px; padding:6px 11px; border-radius:16px; font-size:13px; color:var(--n-mut); background:color-mix(in srgb, var(--n-fg) 6%, transparent); --mdc-icon-size:16px; }
  .load b { color:var(--n-fg); } .load.act ha-icon { color:var(--n-sun); }
  .fc { margin-top:14px; } .fch { display:flex; align-items:center; gap:6px; font-size:13px; color:var(--n-mut); margin-bottom:8px; --mdc-icon-size:16px; } .fch ha-icon { color:var(--n-sun); }
  .fch .peak { margin-left:auto; font-size:11px; }
  .fcd { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:8px; }
  .day { display:block; padding:10px 10px 6px; border-radius:12px; background:color-mix(in srgb, var(--n-fg) 6%, transparent); min-width:0; }
  .dn { font-size:12px; color:var(--n-mut); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; } .dv { font-size:18px; font-weight:700; line-height:24px; color:var(--n-fg); font-variant-numeric:tabular-nums; }
  .dd { font-size:11px; line-height:14px; color:var(--n-mut); min-height:14px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .cw { position:relative; margin-top:16px; } .day svg { display:block; width:100%; height:64px; overflow:visible; }
  .yl { position:absolute; left:0; transform:translateY(-110%); font-size:9px; line-height:10px; color:var(--n-mut); opacity:.85; font-variant-numeric:tabular-nums; pointer-events:none; }
  .area { fill:color-mix(in srgb, var(--n-sun) 30%, transparent); } .curve { fill:none; stroke:var(--n-sun); stroke-width:2; vector-effect:non-scaling-stroke; stroke-linejoin:round; }
  .band { fill:color-mix(in srgb, var(--n-sun) 14%, transparent); } .gridl { stroke:color-mix(in srgb, var(--n-fg) 12%, transparent); stroke-width:1; vector-effect:non-scaling-stroke; stroke-dasharray:3 3; }
  .past { fill:var(--ha-card-background, var(--card-background-color, #1c1c1c)); opacity:.55; } .nowl { stroke:var(--n-fg); stroke-width:1.5; vector-effect:non-scaling-stroke; opacity:.8; }
  .dx { display:flex; justify-content:space-between; font-size:10px; color:var(--n-mut); margin-top:3px; font-variant-numeric:tabular-nums; }
`;

// The house's own units. Phones crop in on the house itself.
const VIEWS = { wide: [-170, 140, 1140, 725], narrow: [10, 118, 890, 747] };
const LABELS_AT = { solar: [610, 196], home: [467, 398], bat: [656, 576], grid: [209, 750] };

class No11EnergyCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
  }

  static async getConfigElement() {
    if (!customElements.get("ha-form")) {
      try {
        const helpers = await window.loadCardHelpers();
        const entities = await helpers.createCardElement({ type: "entities", entities: [] });
        await entities.constructor.getConfigElement();
      } catch (e) {
        /* fall through to the wait below */
      }
      await Promise.race([customElements.whenDefined("ha-form"), new Promise((r) => setTimeout(r, 4000))]);
    }
    return document.createElement("no11-energy-card-editor");
  }

  static getStubConfig() {
    return { type: "custom:no11-energy-card" };
  }

  setConfig(config) {
    if (!config) throw new Error("Invalid configuration");
    this._config = { ...DEFAULTS, ...config };
    this._built = "";
    if (this._hass) this._update();
  }

  set hass(hass) {
    this._hass = hass;
    this._update();
    if (this._planCard) this._planCard.hass = hass;
  }

  // The pill opens the user's own pop-up if one is set, otherwise the card's built-in one
  _planTap() {
    const c = this._config;
    let a = c.plan_tap_action;
    if (!a && c.plan_navigation_path) a = { action: "navigate", navigation_path: c.plan_navigation_path };
    if (!a) return this._openPlan();
    const kind = a.action;
    if (kind === "navigate" && a.navigation_path) {
      // the same as HA's own navigate: Bubble Card pop-ups listen for this with a #hash path
      history.pushState(null, "", a.navigation_path);
      window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
    } else if (kind === "url" && a.url_path) {
      window.open(a.url_path, a.new_tab === false ? "_self" : "_blank");
    } else if (kind === "more-info") {
      const id = a.entity || c.plan_entity;
      if (id) this.dispatchEvent(new CustomEvent("hass-more-info", { bubbles: true, composed: true, detail: { entityId: id } }));
    } else if ((kind === "perform-action" || kind === "call-service") && (a.perform_action || a.service)) {
      const [dom, svc] = String(a.perform_action || a.service).split(".");
      this._hass.callService(dom, svc, a.data || a.service_data || {}, a.target);
    } else if (kind === "fire-dom-event") {
      this.dispatchEvent(new CustomEvent("ll-custom", { bubbles: true, composed: true, detail: a }));
    } else {
      this._openPlan();
    }
  }

  // The Predbat plan in a pop-up over the dashboard. It lives on <body>, outside any
  // dashboard layout, so nothing can clip it. Without the plan card, HA's own dialog opens.
  async _openPlan() {
    const c = this._config, cfg = c.plan_card && c.plan_card.type ? c.plan_card : DEFAULTS.plan_card;
    const tag = String(cfg.type).replace(/^custom:/, "");
    if (!customElements.get(tag)) {
      if (c.plan_entity) this.dispatchEvent(new CustomEvent("hass-more-info", { bubbles: true, composed: true, detail: { entityId: c.plan_entity } }));
      return;
    }
    if (this._pop) return;
    const pop = (this._pop = document.createElement("div"));
    const root = pop.attachShadow({ mode: "open" });
    root.innerHTML = `<style>
      .bg { position:fixed; inset:0; z-index:999; background:rgba(0,0,0,.55); display:flex; align-items:flex-start; justify-content:center; padding:5vh 12px; box-sizing:border-box; overflow:auto; animation:in .18s ease-out; }
      .panel { position:relative; width:100%; max-width:960px; border-radius:16px; background:var(--ha-card-background, var(--card-background-color, #1c1c1c)); box-shadow:0 18px 60px rgba(0,0,0,.5); }
      .top { display:flex; align-items:center; justify-content:space-between; padding:12px 12px 0 18px; color:var(--primary-text-color, #fff); font:600 16px/1.3 var(--paper-font-body1_-_font-family, system-ui, sans-serif); }
      button { all:unset; cursor:pointer; width:40px; height:40px; border-radius:50%; display:flex; align-items:center; justify-content:center; color:var(--primary-text-color, #fff); --mdc-icon-size:22px; font-size:22px; }
      button:hover { background:color-mix(in srgb, var(--primary-text-color, #fff) 10%, transparent); } button:focus-visible { outline:2px solid var(--primary-color, #03a9f4); }
      .body { padding:4px 4px 6px; } .body > * { display:block; }
      @keyframes in { from { opacity:0; } }
      .top { position:sticky; top:0; z-index:1; background:inherit; border-radius:inherit; }
      @media (max-width:600px) { .bg { padding:0; } .panel { border-radius:0; min-height:100%; }
        .top { padding-top:calc(12px + env(safe-area-inset-top, 0px) + var(--safe-area-inset-top, 0px)); } }
    </style><div class="bg"><div class="panel" role="dialog" aria-modal="true" aria-label="Predbat plan">
      <div class="top"><span>Predbat plan</span><button aria-label="Close"><svg viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" d="M19,6.41L17.59,5L12,10.59L6.41,5L5,6.41L10.59,12L5,17.59L6.41,19L12,13.41L17.59,19L19,17.59L13.41,12L19,6.41Z"/></svg></button></div><div class="body"></div></div></div>`;
    root.querySelector(".bg").addEventListener("click", (e) => { if (e.target === e.currentTarget) this._closePlan(); });
    root.querySelector("button").addEventListener("click", () => this._closePlan());
    this._esc = (e) => { if (e.key === "Escape") this._closePlan(); };
    window.addEventListener("keydown", this._esc);
    document.body.appendChild(pop);
    let card;
    try {
      card = window.loadCardHelpers ? await (await window.loadCardHelpers()).createCardElement(cfg) : null;
    } catch (e) {
      card = null;
    }
    if (!card) { card = document.createElement(tag); card.setConfig(cfg); }
    if (this._pop !== pop) return; // closed while loading
    card.hass = this._hass;
    this._planCard = card;
    root.querySelector(".body").appendChild(card);
    root.querySelector("button").focus();
  }

  _closePlan() {
    if (!this._pop) return;
    window.removeEventListener("keydown", this._esc);
    this._pop.remove();
    this._pop = this._planCard = null;
  }

  connectedCallback() {
    this._ro = new ResizeObserver(() => requestAnimationFrame(() => this._update()));
    this._ro.observe(this);
    this._io = new IntersectionObserver((e) => {
      this._visible = e[e.length - 1].isIntersecting;
      this._motion();
    });
    this._io.observe(this);
    this._mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    this._mqf = () => this._motion();
    this._mq.addEventListener("change", this._mqf);
  }

  disconnectedCallback() {
    this._closePlan();
    this._ro.disconnect();
    this._io.disconnect();
    this._mq.removeEventListener("change", this._mqf);
  }

  getCardSize() {
    return 9;
  }
  getGridOptions() {
    return { columns: 12, min_columns: 6 };
  }

  _update() {
    if (!this._hass || !this._config) return;
    const narrow = this.clientWidth > 0 && this.clientWidth < 520;
    const key = narrow ? "narrow" : "wide";
    if (this._built !== key) this._build(key);
    this._paint(compute(this._hass, this._config));
  }

  _build(key) {
    this._built = key;
    this._memo = {};
    const c = this._config, v = VIEWS[key];
    const at = ([x, y]) => `style="left:${(((x - v[0]) / v[2]) * 100).toFixed(2)}%;top:${(((y - v[1]) / v[3]) * 100).toFixed(2)}%"`;
    this.shadowRoot.innerHTML = `<style>${STYLE}</style><ha-card>
      <div class="head"><div class="badge"><ha-icon></ha-icon></div><div class="ht"><div class="title"></div><div class="hl"></div><div class="sub"></div></div>
        <button class="pill" data-act="plan" hidden><ha-icon icon="mdi:calendar-clock"></ha-icon>Plan</button></div>
      <div class="stage">${scene(v)}
        <button class="lb l-solar" ${at(LABELS_AT.solar)}></button><button class="lb l-home" ${at(LABELS_AT.home)}></button>
        <button class="lb l-bat" ${at(LABELS_AT.bat)}></button><button class="lb l-grid" ${at(LABELS_AT.grid)}></button></div>
      <div class="meter"><i></i><u></u><u></u></div><div class="marks"></div>
      <div class="tiles"></div><div class="fc"></div><div class="loads"></div></ha-card>`;
    const q = (this._q = (x) => this.shadowRoot.querySelector(x));
    const card = q("ha-card"), op = clamp(Number(c.background_opacity ?? 100), 0, 100);
    const base = c.card_background || "var(--ha-card-background, var(--card-background-color, #fff))";
    card.style.cssText = [
      op < 100 || c.card_background ? `background:color-mix(in srgb, ${base} ${op}%, transparent)` : "",
      c.glass_background ? "backdrop-filter:blur(16px) saturate(1.4);-webkit-backdrop-filter:blur(16px) saturate(1.4)" : "",
      op < 100 ? "box-shadow:none" : "",
    ].filter(Boolean).join(";");
    card.addEventListener("click", (ev) => {
      const b = ev.target.closest("button");
      if (b && b.dataset.act === "plan") return this._planTap();
      if (b && b.dataset.e) this.dispatchEvent(new CustomEvent("hass-more-info", { bubbles: true, composed: true, detail: { entityId: b.dataset.e } }));
    });
  }

  _html(sel, html) {
    if (this._memo[sel] === html) return;
    this._memo[sel] = html;
    this._q(sel).innerHTML = html;
  }

  _paint(m) {
    const c = this._config, st = this._hass.states, q = this._q;

    q(".head").className = `head t-${m.tone}`;
    q(".badge ha-icon").setAttribute("icon", m.icon);
    q(".title").textContent = c.title || "";
    q(".hl").textContent = m.head;
    q(".sub").textContent = m.why;
    q(".pill").hidden = !c.show_plan || !(c.plan_navigation_path || c.plan_tap_action || (c.plan_entity ? st[c.plan_entity] : customElements.get(String((c.plan_card || {}).type || "").replace(/^custom:/, ""))));

    // sky
    const sun = st["sun.sun"], el = sun ? num(sun.attributes.elevation) : null;
    const w = c.weather && st[c.weather] ? st[c.weather].state : "";
    const stage = q(".stage"), set = (k, on) => stage.classList.toggle(k, !!on);
    const night = el != null ? el < -4 : !!sun && sun.state === "below_horizon";
    set("night", night);
    set("dusk", !night && el != null && el < 5);
    set("grey", /^(cloudy|fog|rainy|pouring|lightning|hail|snowy)/.test(w));
    set("cloudy", /cloudy|rainy|pouring|lightning|hail|snowy/.test(w));
    set("wet", /rainy|pouring/.test(w));
    set("on", !m.offline && m.configured);
    set("lost", m.offline);
    set("low", m.isLow);
    set("charge", m.dir === "up");
    set("sunny", m.flow.pv.w);
    stage.style.setProperty("--lvl", Math.min(1, 0.25 + m.flow.pv.w / (Number(c.solar_peak) || 4000)).toFixed(2));
    const soc = m.soc != null ? clamp(m.soc, 0, 100) : 0;
    stage.style.setProperty("--soc", (soc / 100).toFixed(3));
    const lit = Math.ceil(soc / 20);
    stage.querySelectorAll(".seg").forEach((s, i) => { s.classList.toggle("lit", i < lit); s.classList.toggle("top", i === lit - 1); });
    // windows follow their lights; brightness sets how strongly they glow
    stage.querySelectorAll(".wg").forEach((g) => {
      const ids = list(c[`light_${g.dataset.w}`]);
      g.classList.toggle("linked", ids.length > 0);
      const on = ids.map((e) => st[e]).filter((x) => x && x.state === "on");
      g.classList.toggle("on", on.length > 0);
      const b = Math.max(0, ...on.map((x) => (x.attributes.brightness != null ? x.attributes.brightness / 255 : 1)));
      g.style.setProperty("--lv", (0.4 + 0.6 * b).toFixed(2));
    });
    const dls = list(c.downlights).map((e) => st[e]).filter((x) => x && x.state === "on"), dl = q(".dl");
    dl.classList.toggle("on", dls.length > 0);
    dl.style.setProperty("--dlv", (0.4 + 0.6 * Math.max(0, ...dls.map((x) => (x.attributes.brightness != null ? x.attributes.brightness / 255 : 1)))).toFixed(2));
    q(".tick").setAttribute("d", `M633,${(764 - 28 * clamp(Number(c.low_soc), 0, 100) / 100).toFixed(1)}h46`);

    for (const [k, f] of Object.entries(m.flow)) {
      for (const p of stage.querySelectorAll(`[data-k="${k}"]`)) {
        p.setAttribute("class", [p.classList.contains("dash") ? "dash" : "live", `c-${f.c}`, f.w > 0 ? "go" : "", f.rev ? "rev" : "",
          f.w >= 500 && f.w < 2000 ? "mid" : "", f.w >= 2000 ? "fast" : ""].filter(Boolean).join(" "));
      }
    }

    // labels on the picture
    const label = (cls, e, big, small, extra = "") => {
      const b = q(cls);
      b.hidden = !e;
      b.dataset.e = e || "";
      b.className = `lb ${cls.slice(1)} ${extra}`;
      this._html(cls, `<b>${esc(big)}</b><span>${esc(small)}</span>`);
    };
    const gone = (k) => !!c[k] && (!st[c[k]] || st[c[k]].state === "unavailable");
    label(".l-solar", c.solar_power, gone("solar_power") ? "Offline" : fmtW(m.solar), m.today.solar != null ? `${fmtWh(m.today.solar)} today` : "solar");
    label(".l-home", c.load_power, gone("load_power") ? "Offline" : fmtW(m.load), m.today.load != null ? `${fmtWh(m.today.load)} today` : "house");
    label(".l-bat", c.battery_level || c.battery_power, gone("battery_level") ? "Offline" : m.soc != null ? `${Math.round(m.soc)}%` : fmtW(m.bat),
      m.bat == null ? "battery" : m.dir ? `${m.dir === "up" ? "▲" : "▼"} ${fmtW(Math.abs(m.bat))}` : "holding");
    const exp = m.grid != null && m.grid <= -Number(c.flow_min);
    label(".l-grid", c.grid_power, m.meterGone ? "Offline" : fmtW(m.grid == null ? null : Math.abs(m.grid)),
      m.grid == null ? "grid" : exp ? "exporting" : m.grid >= Number(c.flow_min) ? "importing" : "grid idle", exp ? "exp" : "");

    // charge bar with the low and reserve levels
    const meter = q(".meter"), lo = clamp(Number(c.low_soc), 0, 100), res = clamp(Number(c.min_soc), 0, 100);
    meter.hidden = q(".marks").hidden = m.soc == null;
    meter.classList.toggle("low", m.isLow);
    meter.querySelector("i").style.width = `${soc}%`;
    const us = meter.querySelectorAll("u");
    us[0].style.left = `${lo}%`;
    us[1].style.left = `${res}%`;
    us[1].hidden = !res || res === lo;
    this._html(".marks", `${res && res !== lo ? `<span style="left:${res}%">${lo - res < 9 ? "" : `Reserve ${res}%`}</span>` : ""}<span style="left:${lo}%">Low ${lo}%</span>`);

    // two tiles: the battery in detail, and today's cost
    const tile = (e, ic, col, n, v, hi, lines) => `<button class="tile" data-e="${esc(e || "")}" style="--c:var(--n-${col})"><div class="tn"><ha-icon icon="${ic}"></ha-icon>${n}</div>
      <div class="tv">${Array.isArray(v) ? `${esc(v[0])}${v[1] ? `<span class="tvs">${esc(v[1])}</span>` : ""}` : esc(v)}</div>${hi ? `<div class="tc">${esc(hi)}</div>` : ""}${lines.filter(Boolean).map((l) => `<div class="td">${esc(l)}</div>`).join("")}</button>`;
    const t = [];
    if (c.battery_level || c.battery_power) {
      const reserve = clamp(Number(c.min_soc), 0, 100), cap = Number(c.battery_capacity) * 1000;
      const spare = m.soc != null && cap > 0 ? Math.max(0, ((m.soc - reserve) / 100) * cap) : null;
      // the level, what it is doing and the time left are already in the headline and on the picture
      t.push(tile(c.battery_level || c.battery_power, "mdi:home-battery", "bat", "Battery stored", gone("battery_level") ? "Not reporting" : [m.stored != null ? fmtWh(m.stored) : "–", m.stored != null && cap > 0 ? `of ${fmtWh(cap)}` : ""],
        "", [
        spare != null ? `${fmtWh(spare)} usable above the ${reserve}% reserve` : "",
        m.temp != null ? `${m.temp.toFixed(1)} °C` : ""]));
    }
    if (c.cost_today || c.grid_import_today || c.grid_export_today) {
      const earned = m.cost != null && m.cost <= -0.5;
      t.push(tile(c.cost_today || c.grid_import_today, "mdi:cash", earned ? "bat" : "grid", "Net Cost Today", m.cost == null ? "–" : earned ? `${fmtP(-m.cost)} earned` : fmtP(m.cost),
        m.expValue != null && m.expValue >= 0.5 ? `${fmtP(m.expValue)} from export` : "", [
        m.today.imp != null ? `${fmtWh(m.today.imp)} imported` : "",
        m.today.exp != null ? `${fmtWh(m.today.exp)} exported` : ""
      ]));
    }
    this._html(".tiles", t.join(""));

    this._html(".loads", list(c.loads).map((e) => {
      const s = st[e], a = (s && s.attributes) || {};
      const n = s ? num(s.state) : null, act = n != null ? n >= 1 : !!s && s.state === "on";
      const v = !s ? "not found" : this._hass.formatEntityState ? this._hass.formatEntityState(s) : `${s.state}${a.unit_of_measurement ? ` ${a.unit_of_measurement}` : ""}`;
      return `<button class="load ${act ? "act" : ""}" data-e="${esc(e)}"><ha-icon icon="${esc(a.icon || (e.startsWith("light.") ? "mdi:lightbulb" : "mdi:power-socket-uk"))}"></ha-icon>${esc(a.friendly_name || e)} <b>${esc(v)}</b></button>`;
    }).join(""));
    q(".loads").hidden = !list(c.loads).length;

    // Solcast forecast: today, tomorrow and the day after, on one shared scale
    const f = c.show_forecast ? forecast(this._hass, c) : null;
    q(".fc").hidden = !f;
    if (f) {
      const hh = (h) => `${String(h).padStart(2, "0")}:00`, kw = (v) => `${+v.toFixed(v < 10 ? 2 : 0)} kW`;
      const best = f.days.filter(Boolean).reduce((b, d) => (d.peak.v > b.v ? { v: d.peak.v } : b), { v: 0 });
      this._html(".fc", `<div class="fch"><ha-icon icon="mdi:weather-sunny"></ha-icon>Solar forecast</div><div class="fcd">${f.days.map((d, i) => !d ? "" :
        `<button class="day" data-e="${esc(d.id)}"><div class="dn" title="${d.peak.v > 0 ? `Peak ${d.peak.v.toFixed(1)} kW at ${new Date(d.peak.t).toTimeString().slice(0, 5)}` : ""}">${esc(d.name)}</div><div class="dv">${d.kwh != null ? `${d.kwh.toFixed(1)} kWh` : "–"}</div>
        <div class="dd">${i === 0 && d.left != null ? (d.left >= 0.05 ? `${d.left.toFixed(1)} kWh to come` : "done for today") : d.peak.v > 0 ? `${d.peak.v.toFixed(1)} kW peak` : ""}</div>
        <div class="cw">${fcChart(f, d, i === 0)}<span class="yl" style="top:4%">${kw(f.top)}</span><span class="yl" style="top:52%">${kw(f.top / 2)}</span></div><div class="dx"><span>${hh(f.h0)}</span><span>${hh(f.h1)}</span></div></button>`).join("")}</div>`);
    }
    this._motion();
  }

  // Stop animating when off screen, switched off, or the device asks for less motion
  _motion() {
    if (!this._q) return;
    this._q(".stage").classList.toggle("still", !this._config.animate || this._visible === false || !!(this._mq && this._mq.matches));
  }
}

// ---------- visual editor ----------

const LABELS = {
  title: "Title", show_plan: "Show the Predbat plan pill", plan_entity: "Predbat plan entity", plan_navigation_path: "Plan pill opens (e.g. #predbat; empty = built-in pop-up)", solar_power: "Solar power", grid_power: "Grid power (+ importing)", battery_power: "Battery power (+ charging)",
  battery_level: "Battery charge level", load_power: "House power", weather: "Weather, for the sky (optional)",
  solar_today: "Solar today (optional)", load_today: "House today (optional)", grid_import_today: "Imported today (optional)", grid_export_today: "Exported today (optional)",
  battery_temp: "Battery temperature (optional)", cost_today: "Cost today, e.g. predbat.cost_today (optional)", export_value_today: "Export earned today (optional)", loads: "Things to list underneath (optional)",
  light_upstairs_left: "Lights: upstairs, left window", light_upstairs_right: "Lights: upstairs, right window", light_bay: "Lights: bay window", light_entrance: "Lights: entrance", downlights: "Downlights under the canopy",
  show_forecast: "Show the solar forecast", forecast_today: "Solcast forecast today", forecast_tomorrow: "Solcast forecast tomorrow", forecast_day3: "Solcast forecast day 3",
  low_soc: "Low battery level", min_soc: "Battery reserve (min SoC)", battery_capacity: "Battery capacity", solar_peak: "Panel size (0 = not shown)",
  flow_min: "Ignore flows below", battery_invert: "Swap battery charging and discharging", grid_invert: "Swap grid import and export",
  animate: "Animate", background_opacity: "Background opacity", glass_background: "Frosted glass background", card_background: "Background colour (optional, e.g. #1c1c1c)",
};
const row = (name, selector) => ({ name, selector });
const number = (min, max, step, unit) => ({ number: { min, max, step, mode: "box", unit_of_measurement: unit } });
const sensor = { entity: { domain: "sensor" } };
const SCHEMA = [
  row("title", { text: {} }), row("show_plan", { boolean: {} }), row("plan_navigation_path", { text: {} }), row("plan_entity", { entity: {} }),
  row("solar_power", sensor), row("load_power", sensor), row("grid_power", sensor), row("battery_power", sensor), row("battery_level", sensor),
  row("weather", { entity: { domain: "weather" } }),
  { type: "expandable", name: "", flatten: true, title: "More readings", schema: [
    row("solar_today", sensor), row("load_today", sensor), row("grid_import_today", sensor), row("grid_export_today", sensor), row("cost_today", { entity: {} }), row("export_value_today", { entity: {} }), row("battery_temp", sensor),
    row("loads", { entity: { domain: ["sensor", "switch", "light"], multiple: true } }),
  ] },
  { type: "expandable", name: "", flatten: true, title: "Window lights", schema: [
    ...["light_upstairs_left", "light_upstairs_right", "light_bay", "light_entrance", "downlights"].map((k) => row(k, { entity: { domain: ["light", "switch", "input_boolean"], multiple: true } })),
  ] },
  { type: "expandable", name: "", flatten: true, title: "Solar forecast (Solcast)", schema: [
    row("show_forecast", { boolean: {} }), row("forecast_today", sensor), row("forecast_tomorrow", sensor), row("forecast_day3", sensor),
  ] },
  { type: "expandable", name: "", flatten: true, title: "Levels and sizes", schema: [
    row("low_soc", number(0, 100, 1, "%")), row("min_soc", number(0, 100, 1, "%")), row("battery_capacity", number(0, 100, 0.01, "kWh")),
    row("solar_peak", number(0, 30000, 50, "W")), row("flow_min", number(0, 500, 5, "W")), row("battery_invert", { boolean: {} }), row("grid_invert", { boolean: {} }),
  ] },
  { type: "expandable", name: "", flatten: true, title: "Appearance", schema: [
    row("animate", { boolean: {} }), row("background_opacity", { number: { min: 0, max: 100, step: 5, mode: "slider", unit_of_measurement: "%" } }), row("glass_background", { boolean: {} }), row("card_background", { text: {} }),
  ] },
];

class No11EnergyCardEditor extends HTMLElement {
  setConfig(config) {
    this._config = config || {};
    this._render();
  }
  set hass(hass) {
    this._hass = hass;
    this._render();
  }
  _render() {
    if (!this._config) return;
    if (!this._form) {
      if (!customElements.get("ha-form")) {
        this.textContent = "The form component could not be loaded. Edit this card in YAML, or refresh the page and try again.";
        return;
      }
      this._form = document.createElement("ha-form");
      this._form.computeLabel = (s) => LABELS[s.name] || s.title || s.name;
      this._form.schema = SCHEMA;
      this._form.addEventListener("value-changed", (ev) => {
        ev.stopPropagation();
        const out = { type: "custom:no11-energy-card", ...this._config, ...ev.detail.value };
        for (const k of Object.keys(out)) {
          const v = out[k];
          if (k in DEFAULTS && (v === undefined || JSON.stringify(v) === JSON.stringify(DEFAULTS[k]))) delete out[k];
        }
        this._config = out;
        this.dispatchEvent(new CustomEvent("config-changed", { bubbles: true, composed: true, detail: { config: out } }));
        this._render();
      });
      this.replaceChildren(this._form);
    }
    if (this._hass) this._form.hass = this._hass;
    this._form.data = { ...DEFAULTS, ...this._config };
  }
}

if (!customElements.get("no11-energy-card-editor")) customElements.define("no11-energy-card-editor", No11EnergyCardEditor);
if (!customElements.get("no11-energy-card")) customElements.define("no11-energy-card", No11EnergyCard);

window.customCards = window.customCards || [];
window.customCards.push({ type: "no11-energy-card", name: "No. 11 Energy Card", description: "Animated view of the house's solar, FoxESS inverter, EP12 battery and grid", preview: true });

console.info(`%c NO11-ENERGY-CARD %c v${CARD_VERSION} `, "background:#4fc38a;color:#10251b;font-weight:bold", "background:#333;color:#fff");
