// What one more microdistrict asks of you, shared by the "Next step" page and the overview: the plan at n microdistricts
// (scalePlan, with the yields corrected on the overview), the lines it runs, and the difference with n − 1.
import { scalePlan, neededBuildings, stepDiff, pickYield } from "./calc.js";
import { lineMaker } from "./lines.js";
import { planModel } from "./plan.js";

export const YKEY = "zezkiya-yields";

export function stepModel({ D, F, B, V }) {
  const fact = new Map(F.facts.map(f => [f.id, f])), v = (id, k) => (k ? fact.get(id).value[k] : fact.get(id).value);
  const PM = planModel({ D, F, B }), LM = lineMaker({ D, F, V, B });
  const MD = D.districts.find(d => d.id === "microdistrict"), MD_RES = MD.buildings.reduce((t, b) => t + (b.residents || 0), 0);
  const nMdFor = pop => Math.max(1, Math.ceil(pop / MD_RES));
  const GOAL = v("my.goal.population"), [POP_MIN, POP_MAX] = v("my.slider.range");
  const N_MIN = nMdFor(POP_MIN), N_MAX = Math.min(MD.instances.length, nMdFor(POP_MAX));

  let corrected = {};
  try { corrected = JSON.parse(localStorage.getItem(YKEY)) || {}; } catch { /* unreadable: use the defaults */ }
  const Y = key => pickYield(corrected[key], PM.YDEF.get(key));
  const params = () => PM.params(Y);
  const cache = new Map();
  const planAt = n => { const k = n + JSON.stringify(corrected); if (!cache.has(k)) cache.set(k, scalePlan(n * MD_RES, D.districts, params())); return cache.get(k); };

  /** Ids of the district sites in use (plus the two border crossings). */
  function activeIds(s) {
    const act = new Set(["somhasca", "west_crossing"]);
    for (const d of D.districts) {
      const sd = s.districts.find(x => x.id === d.id);
      d.instances.forEach((inst, i) => { if (i < sd.drawn) act.add(inst.id); });
    }
    return act;
  }
  /** Bus, passenger train, freight train and truck lines for plan s. */
  function linesFor(s) {
    const { jobsAt, needAt } = LM.busInputs(s, PM.P);
    const count = ref => s.districts.reduce((n, d) => n + d.copies * d.groups.filter(g => g.ref === ref).reduce((a, g) => a + g.count, 0), 0);
    const bus = s.microdistricts ? LM.busSeries(s.microdistricts, k => scalePlan(k * MD_RES, D.districts, params()), PM.P, JSON.stringify(params())) : [];
    return { s, bus, ptrain: LM.passengerLines(jobsAt, activeIds(s)), truck: LM.truckLines(count, { workers: s.workers, mds: MD.instances.map(i => i.id).filter(id => activeIds(s).has(id)) }), train: LM.trainLines(count, activeIds(s)), needAt };
  }

  /** Buildings to add, per site: [{district, inst, i, newSite, items: [{ref, name, n}]}], and what has no room on the drawn sites. */
  function buildList(s, prev) {
    const out = [];
    for (const d of D.districts) {
      const sd = s.districts.find(x => x.id === d.id), sp = prev?.districts.find(x => x.id === d.id);
      const need = neededBuildings(d, sd), was = sp ? neededBuildings(d, sp) : null;
      d.instances.forEach((inst, i) => {
        const fresh = d.buildings.map((b, k) => need[i][k] && !was?.[i]?.[k] ? b : null).filter(Boolean);
        if (!fresh.length) return;
        const m = new Map();
        for (const b of fresh) { const k = b.ref || b.name; m.set(k, { ref: b.ref, name: b.name.trim(), n: (m.get(k)?.n || 0) + 1 }); }
        out.push({ district: d, inst, i, newSite: !was || i >= sp.drawn, whole: d.id === "microdistrict", items: [...m.values()] });
      });
    }
    // counts the plan adds but no drawn site has room for (stepDiff counts every copy)
    const placed = new Map();
    for (const x of out) for (const it of x.items) placed.set(`${x.district.id}|${it.ref || it.name}`, (placed.get(`${x.district.id}|${it.ref || it.name}`) || 0) + it.n);
    const noRoom = stepDiff(s, prev).flatMap(d => d.groups.filter(g => g.add > (placed.get(`${d.id}|${g.ref}`) || 0)).map(g => ({ id: d.id, name: d.name, building: g.name, n: g.add - (placed.get(`${d.id}|${g.ref}`) || 0) })));
    return { sites: out, noRoom };
  }

  /** Lines to build, change or delete between prev and s (bus lines keep their name from step to step). */
  function lineActions(s, prev) {
    const all = x => { if (!x) return new Map(); const L = linesFor(x); return new Map([...L.bus, ...L.ptrain, ...L.train, ...L.truck].map(l => [l.name, l])); };
    const A = all(s), Bm = all(prev);
    const stopsOf = l => l.kind === "bus" ? [...l.mds.map(m => `${m} (${l.stopAt[m]})`), ...l.works] : l.kind === "ptrain" ? [...l.stations, ...l.to] : [l.from, l.to];
    const listDiff = (now, was) => [...now.filter(x => !was.includes(x)).map(x => `+${x}`), ...was.filter(x => !now.includes(x)).map(x => `−${x}`)];
    const acts = [];
    for (const [name, l] of A) {
      const o = Bm.get(name), spec = LM.spec(l);
      if (!o) { acts.push({ kind: l.kind, act: "New", name, what: LM.route(l), spec }); continue; }
      const ds = listDiff(stopsOf(l), stopsOf(o)), was = LM.spec(o);
      if (ds.length || was !== spec) acts.push({ kind: l.kind, act: "Change", name, what: ds.length ? `stops ${ds.join(", ")}` : "same stops", spec, was: was !== spec ? was : null });
    }
    for (const [name, o] of Bm) if (!A.has(name)) {
      const to = o.kind === "bus" ? [...A.values()].filter(l => l.kind === "bus" && l.works.some(w => o.works.includes(w)) && l.mds.some(m => o.mds.includes(m))).map(l => l.name) : [];
      acts.push({ kind: o.kind, act: "Delete", name, what: to.length ? `riders move to ${to.join(", ")}` : "no longer needed", spec: `free ${LM.spec(o)}` });
    }
    const ORDER = { Delete: 0, Change: 1, New: 2 }, KORDER = { bus: 0, ptrain: 1, train: 2, truck: 3 };
    return acts.sort((x, y) => KORDER[x.kind] - KORDER[y.kind] || ORDER[x.act] - ORDER[y.act] || x.name.localeCompare(y.name));
  }

  return { PM, LM, MD, MD_RES, nMdFor, GOAL, N_MIN, N_MAX, params, planAt, activeIds, linesFor, buildList, lineActions, setYields: c => { corrected = c; } };
}
