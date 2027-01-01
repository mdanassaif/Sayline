// The progress page: figures, sentences a day, hard words, and the languages practiced on this device.
const $ = id => document.getElementById(id);
const DAYS = 30;
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const svg = (tag, at = {}, text) => { const e = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const k in at) e.setAttribute(k, at[k]); if (text != null) e.textContent = text; return e; };
const parse = d => { const [y, m, n] = d.split("-").map(Number); return new Date(y, m - 1, n); };
const back = (d, n) => { const x = parse(d); x.setDate(x.getDate() - n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
const nice = d => parse(d).toLocaleDateString("en", { day: "numeric", month: "short" });
const total = p => Object.values(p.days || {}).reduce((a, b) => a + b, 0);

// days in a row with at least one sentence; today still counts as open when nothing was read yet
export function daysInRow(days, today) {
  let n = 0;
  for (let i = days[today] ? 0 : 1; days[back(today, i)]; i++) n++;
  return n;
}

export function drawProgress({ lang, P, pace, goal, today, hard, hardTiles, others, choose }) {
  $("p-lang").textContent = lang.name;
  const rows = Array.from({ length: DAYS }, (_, i) => { const d = back(today, DAYS - 1 - i), [r, t] = P.right[d] || [0, 0]; return { d, n: P.days[d] || 0, acc: t ? Math.round(100 * r / t) + "%" : "–" }; });
  const [r, t] = rows.reduce((a, x) => { const w = P.right[x.d] || [0, 0]; return [a[0] + w[0], a[1] + w[1]]; }, [0, 0]);
  const now = P.days[today] || 0, row = daysInRow(P.days, today);
  $("p-today").textContent = now; $("p-goal").textContent = now >= goal ? `sentences. Goal of ${goal} met` : `of ${goal} sentences`;
  $("p-bar").style.width = Math.min(100, 100 * now / goal) + "%";
  // the last seven days: full when the goal was met, a ring when something was read
  $("p-week").replaceChildren(...rows.slice(-7).map(x => {
    const li = el("li", null, (x.n >= goal ? "met" : x.n ? "some" : "") + (x.d === today ? " today" : "")), day = parse(x.d).toLocaleDateString("en", { weekday: "short" });
    li.title = `${nice(x.d)}: ${x.n} ${x.n === 1 ? "sentence" : "sentences"}`; li.ariaLabel = li.title;
    li.append(el("i"), el("span", day)); return li;
  }));
  $("p-row").textContent = row > 1 ? `${row} days in a row.` : now ? "First day of a new row." : "Read one sentence today to start a row of days.";
  $("p-figures").replaceChildren(...[["Sentences understood", total(P)], ["Words right at first try", t ? Math.round(100 * r / t) + "%" : "–"], ["Best streak", P.best], ["Pace", pace]]
    .map(([k, v]) => { const d = el("div"); d.append(el("dt", k), el("dd", v)); return d; }));

  chart(rows, goal);
  table($("chart-table"), ["Day", "Sentences", "Words right at first try"], rows.filter(x => x.n || x.acc !== "–").reverse().map(x => [nice(x.d), x.n, x.acc]), "Nothing read in the last 30 days.");

  $("p-hard").replaceChildren(...hardTiles(hard));
  $("p-hard-note").textContent = hard.length ? "Missed at the first try. A word leaves this list once you have got it right a few times." : "None yet. Words you miss at the first try are kept here to practice.";
  $("p-focus").hidden = !hard.length;

  table($("p-langs"), ["Language", "Level", "Sentences", "Last read"], others.map(({ l, p }) => {
    const b = el("button", l.name, "link"); b.type = "button"; b.onclick = () => choose(l.id);
    const last = Object.keys(p.days || {}).filter(d => p.days[d]).sort().pop();
    return [b, (p.level || 0) + 1, total(p), last ? nice(last) : "–"];
  }));
}

function table(at, head, rows, none) {
  const h = el("tr"); h.append(...head.map(x => { const c = el("th", x); c.scope = "col"; return c; }));
  const thead = el("thead"), body = el("tbody"); thead.append(h);
  body.append(...rows.map(cells => { const tr = el("tr"); tr.append(...cells.map(c => { const td = el("td"); td.append(c); return td; })); return tr; }));
  if (!rows.length && none) { const tr = el("tr"), td = el("td", none); td.colSpan = head.length; tr.append(td); body.append(tr); }
  at.replaceChildren(thead, body);
}

// one column a day, and the daily goal as a line across
function chart(rows, goal) {
  const box = $("chart"), W = Math.max(300, Math.min(1200, box.clientWidth || 800)), H = 200, L = 34, T = 22, B = 26, base = H - B;
  const top = Math.max(goal, ...rows.map(x => x.n)), step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500].find(s => top / s <= 4) || 1000, max = Math.ceil(top / step) * step;
  const y = v => base - (base - T) * v / max, band = (W - L) / rows.length, w = Math.min(24, Math.max(3, band - 4));
  const s = svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "group", "aria-label": "Sentences understood on each of the last 30 days" });
  for (let v = 0; v <= max; v += step) s.append(svg("line", { class: "grid", x1: L, x2: W, y1: y(v), y2: y(v) }), svg("text", { x: L - 8, y: y(v) + 4, "text-anchor": "end" }, v));
  const tip = el("div", null, "tip"); tip.hidden = true;
  rows.forEach((x, i) => {
    const cx = L + band * (i + .5), words = `${x.n} ${x.n === 1 ? "sentence" : "sentences"}`;
    const hit = svg("rect", { class: "hit", x: L + band * i, y: T, width: band, height: base - T, tabindex: x.n ? 0 : -1, role: "img", "aria-label": `${nice(x.d)}: ${words}, ${x.acc} of words right at first try` });
    const show = () => {
      tip.replaceChildren(el("b", words), `${nice(x.d)} · ${x.acc === "–" ? "no words yet" : x.acc + " right at first try"}`);
      tip.hidden = false;
      const half = tip.offsetWidth / 2, k = box.clientWidth / W;
      tip.style.left = Math.max(half, Math.min(box.clientWidth - half, cx * k)) + "px"; tip.style.top = (y(x.n) - 8) * k + "px";
    };
    hit.onpointerenter = hit.onfocus = show; hit.onpointerleave = hit.onblur = () => { tip.hidden = true; };
    s.append(hit);
    if (x.n) { const h = base - y(x.n), r = Math.min(4, h, w / 2), a = cx - w / 2, b = cx + w / 2; s.append(svg("path", { class: "bar", d: `M${a} ${base}V${y(x.n) + r}Q${a} ${y(x.n)} ${a + r} ${y(x.n)}H${b - r}Q${b} ${y(x.n)} ${b} ${y(x.n) + r}V${base}Z` })); }
    if ((rows.length - 1 - i) % 7 === 0) s.append(svg("text", { x: cx, y: H - 7, "text-anchor": "middle" }, i === rows.length - 1 ? "Today" : nice(x.d)));
  });
  s.append(svg("line", { class: "aim", x1: L, x2: W, y1: y(goal), y2: y(goal) }), svg("text", { x: L + 4, y: y(goal) - 6 }, `Goal ${goal}`));
  box.replaceChildren(s, tip);
}
