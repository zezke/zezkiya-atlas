// Research order (research.json from the game files; universities and workdays from the wiki, research.* facts).
// Used by the Research page and by the overview's "What this microdistrict adds".
import { esc, fmt, factLink } from "./common.js";
import { scalePlan, researchOrder } from "./calc.js";

const UNI = { TECHNICAL: ["Technical university", "university_technical"], SOVIET: ["Party headquarters", "university_soviet_v2"], MEDICAL: ["Medical university", "university_medical"] };
const BY_TYPE = { secretpolice: "secret_police", distribution_office_small: "distribution_office", distribution_office_medium: "distribution_office",
  distribution_office_rail: "railway_distribution_office", control_tower: "air_traffic_study", production_vehicle: "road_production_line" };  // research.type_codes

export function researchModel({ B, RS }) {
  const bldOf = new Map(B.buildings.map(b => [b.id, b]));
  /** Research a building needs before it works: production unlocks from the game files (not style flags), or the type codes. */
  const needsResearch = ref => [...new Set([...(bldOf.get(ref)?.research || []).filter(r => !r.tag.includes("STYLE")).map(r => r.research), ...(BY_TYPE[ref] ? [BY_TYPE[ref]] : [])])];
  const rName = id => RS.research.find(r => r.id === id)?.name || id;
  return { bldOf, needsResearch, rName };
}

/** The research order as HTML. params: the plan's parameters (scalePlan); nMax: most microdistricts; mdRes: residents per microdistrict. */
export function researchHtml({ D, B, RS, params, nMax, mdRes, base = "" }) {
  const { bldOf, needsResearch, rName } = researchModel({ B, RS });
  const at = new Map();                           // first microdistrict count that has each building (the plan only grows)
  for (let n = 1; n <= nMax; n++) for (const d of scalePlan(n * mdRes, D.districts, params).districts)
    for (const g of d.groups) if (g.count * d.copies > 0 && !at.has(g.ref)) at.set(g.ref, n);
  const goals = [];

  for (const ref of new Set(D.districts.flatMap(d => d.buildings.map(b => b.ref)))) for (const r of needsResearch(ref)) goals.push({ research: r, what: (bldOf.get(ref)?.name || ref).trim(), at: at.get(ref) ?? null });
  if (at.has("airport_terminal_small")) goals.push({ research: "international_air_traffic", what: "flights beyond the borders", at: at.get("airport_terminal_small") });
  const order = researchOrder(RS.research, goals), sum = l => l.reduce((t, r) => t + r.cost, 0);
  const table = cat => { const l = order[cat] || [];
    return `<h3>${UNI[cat][0]} <span class="sub">from microdistrict ${at.get(UNI[cat][1]) ?? "—"}; ${fmt(sum(l), 0)} workdays in all</span></h3>${l.length ? `<div class="table-wrap"><table class="data"><thead><tr><th class="num">#</th><th>Research</th><th class="num">Workdays</th><th>For</th></tr></thead><tbody>
      ${l.map((r, i) => `<tr><td class="num">${i + 1}</td><td>${esc(r.name)}</td><td class="num">${fmt(r.cost, 0)}</td><td>${r.for.length ? `${esc([...new Set(r.for)].join(", "))}${r.at ? ` <span class="sub">from microdistrict ${r.at}</span>` : ` <span class="sub">not in the plan yet</span>`}` : `<span class="sub">needed for ${esc(rName(r.before))}</span>`}</td></tr>`).join("")}
      </tbody></table></div>` : `<p>Nothing in the plan needs its research; it is there for its graduates ${factLink("city.university")}.</p>`}`; };
    return `${["TECHNICAL", "SOVIET", "MEDICAL"].map(table).join("")}
    <details class="how"><summary>How this is worked out</summary><p>Research is done at three buildings ${factLink("research.buildings")}; the Party headquarters is the "Soviet university" ${factLink("research.party_hq")}.
      Each research costs workdays ${factLink("research.workdays")}; how long it takes depends on how many professors work on research ${factLink("research.speed")}, so days are not given <a href="${base}missing.html#m-research.days">(missing data)</a>.
      Suggested order: what the plan builds first comes first, each with the research it needs before it. The universities come right after food, the Party headquarters first: the distribution offices are not researched at the start ${factLink("my.no_distribution_at_start")} (decisions 25 and 31). How many days the research takes is not known, so the distribution offices are drawn from microdistrict 1 on: until their research is done, run the logistics trucks and trains on lines set to wait until loaded / unloaded ${factLink("dist.wait_until_loaded")}.</p>
    <p>From the game files (<code>research.ini</code>): costs, which university, and what each research unlocks. Some buildings are unlocked by a type number; which building each number means is read from the research descriptions ${factLink("research.type_codes")}.
      Not counted: research that only changes building styles. Whether research with a year in the game files is already done in a 1970 start is not in docs/ <a href="${base}missing.html#m-research.done_at_start">(missing data)</a>.
      Where the wiki screenshots differ from the game files (two pairs of swapped costs, three colours, a few arrows; none of them in the order above), the game files are used; the list is with the transcription in <code>docs/ingame/</code>.</p></details>`;
}
