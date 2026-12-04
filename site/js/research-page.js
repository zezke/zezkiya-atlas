// Research page: the suggested research order for the whole plan (maths in calc.js, HTML in research.js).
import { $, load } from "./common.js";
import { planModel } from "./plan.js";
import { researchHtml } from "./research.js";

const [D, F, B, RS] = await Promise.all([load("data/districts.json"), load("data/facts.json"), load("data/buildings.json"), load("data/research.json")]);
const v = id => F.facts.find(f => f.id === id).value;
const MD = D.districts.find(d => d.id === "microdistrict"), MD_RES = MD.buildings.reduce((t, b) => t + (b.residents || 0), 0);
const nMax = Math.min(MD.instances.length, Math.ceil(v("my.slider.range")[1] / MD_RES));
$("#research").innerHTML = researchHtml({ D, B, RS, params: planModel({ D, F, B }).defaults(), nMax, mdRes: MD_RES });
