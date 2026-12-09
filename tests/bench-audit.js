require('../lib/dict.js'); require('../lib/analyzer.js');
const titles = [
  "2021 Ford F-150 Lariat LED headlight bulb install",
  "My 2019 Ram 1500 Rebel gets a 6 inch lift kit",
  "TRD Pro 4Runner fog light upgrade (2020)",
  "2022 Silverado Trail Boss Z71 cold air intake install",
  "Ford Super Duty 6.7 Power Stroke LED light bar",
  "2015 Jeep Wrangler JK Rubicon winch bumper install",
  "Jeep Gladiator Mojave suspension test",
  "Bronco Badlands Sasquatch 35 inch tires",
  "Tremor vs Raptor — which F-250 should you buy?",
  "1995 OBS Ford F-350 7.3 Powerstroke restoration part 3",
  "Squarebody C10 LS swap first start",
  "2018 GMC Sierra Denali AT4? no — Denali 6.2 exhaust",
  "Toyota Tacoma TRD Off-Road bed rack and rooftop tent",
  "2023 Tundra 1794 Edition ceramic coating",
  "Nissan Frontier Pro-4X rear bumper install",
  "2020 Land Rover Defender 110 roof rack install",
  "Mercedes Sprinter 4x4 camper build — diesel heater",
  "VW Golf GTI Stage 2 tune and downpipe",
  "Subaru WRX STI Cobb accessport review",
  "Honda Civic Type R coilover install",
  "Mazda Miata ND roll bar install",
  "Polaris RZR XP 1000 LED whip lights",
  "Can-Am Defender HD10 heater kit install",
  "Kubota RTV-X1100C dump bed liner",
  "John Deere 1025R pallet forks review",
  "Yanmar YT235 vs Kioti CK2610 — compact tractor compare",
  "Skid steer stump grinder attachment on Bobcat S650",
  "Scag zero turn mower review",
  "Sea-Doo Switch pontoon trailer setup",
  "Honda Talon 1000R long travel kit",
  "Tesla Model Y roof rack and all weather mats",
  "Rivian R1T tonneau cover and bed liner",
  "2024 Tacoma TRD Pro vs Colorado ZR2 comparison",
  "Cummins 5.9 swap into a 1978 F-250",
  "Duramax 3.0 LM2 delete?? no — 3.0 Duramax oil change",
  "Wrangler JL 2.0 turbo intercooler upgrade",
  "F-150 3.5 EcoBoost catch can install",
  "My new truck! 2024 F-250 Platinum Plus",
  "Prius catalytic converter shield install",
  "Hilux vs Ranger Raptor offroad test"
];
let miss = [], ok = 0;
for (const t of titles) {
  const r = VF.analyzer.analyzeChannel({ channel:{title:"bench"}, videos:[{videoId:"v"+Math.random().toString(36).slice(2,13), title:t, url:"https://www.youtube.com/watch?v=x", publishedAt:"2024-01-01"}], details:{} });
  const v = r.vehicles[0];
  const line = v ? `${v.year} ${v.make} ${v.model} [${v.trim}] ${v.engine||""}`.replace(/\s+/g," ") : "*** 未识别 ***";
  const p = r.partsVideos.length ? r.partsVideos.map(x=>x.categoryLabel).join("/") : "无配件";
  if (!v) miss.push(t);
  else ok++;
  console.log((v?"✅":"❌") + " " + t.slice(0,52).padEnd(52) + " => " + line + "  | " + p);
}
console.log("\n命中 " + ok + "/" + titles.length + "，未识别 " + miss.length);
