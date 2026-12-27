(()=>{const goods=[{"id":"answer_effect_tartan_stamp","collection":"tartan_terror","slot":"answer_effect"},{"id":"banner_highland_sunset","collection":"tartan_terror","slot":"banner"},{"id":"entrance_off_the_lead","collection":"tartan_terror","slot":"entrance"},{"id":"frame_best_in_show","collection":"tartan_terror","slot":"frame"},{"id":"answer_effect_beat_drop","collection":"dj_capybara","slot":"answer_effect"},{"id":"banner_midnight_frequency","collection":"dj_capybara","slot":"banner"},{"id":"entrance_in_the_mix","collection":"dj_capybara","slot":"entrance"},{"id":"frame_on_air","collection":"dj_capybara","slot":"frame"},{"id":"victory_main_stage","collection":"dj_capybara","slot":"victory"},{"id":"answer_effect_bubble_bite","collection":"sharky","slot":"answer_effect"},{"id":"plate_reef_rider","collection":"sharky","slot":"plate"},{"id":"banner_glass_bottom","collection":"sharky","slot":"banner"},{"id":"entrance_fin_first","collection":"sharky","slot":"entrance"},{"id":"frame_jaws_of_fame","collection":"sharky","slot":"frame"},{"id":"answer_effect_safe_cracker","collection":"raccoon_bandit","slot":"answer_effect"},{"id":"plate_wanted","collection":"raccoon_bandit","slot":"plate"},{"id":"banner_the_getaway","collection":"raccoon_bandit","slot":"banner"},{"id":"frame_laser_grid","collection":"raccoon_bandit","slot":"frame"},{"id":"victory_clean_getaway","collection":"raccoon_bandit","slot":"victory"},{"id":"answer_effect_stone_cold","collection":"medusa","slot":"answer_effect"},{"id":"banner_temple_of_echoes","collection":"medusa","slot":"banner"},{"id":"plate_gilded_laurel","collection":"medusa","slot":"plate"},{"id":"frame_serpent_crown","collection":"medusa","slot":"frame"},{"id":"victory_a_winning_stare","collection":"medusa","slot":"victory"},{"id":"answer_effect_feather_of_truth","collection":"anubis","slot":"answer_effect"},{"id":"banner_across_the_duat","collection":"anubis","slot":"banner"},{"id":"plate_royal_cartouche","collection":"anubis","slot":"plate"},{"id":"entrance_guardian_of_the_gates","collection":"anubis","slot":"entrance"},{"id":"frame_scarab_seal","collection":"anubis","slot":"frame"},{"id":"answer_effect_trident_strike","collection":"poseidon","slot":"answer_effect"},{"id":"banner_the_sunken_city","collection":"poseidon","slot":"banner"},{"id":"entrance_part_the_waters","collection":"poseidon","slot":"entrance"},{"id":"frame_crown_of_the_deep","collection":"poseidon","slot":"frame"},{"id":"victory_king_tide","collection":"poseidon","slot":"victory"},{"id":"answer_effect_soul_spark","collection":"the_lich","slot":"answer_effect"},{"id":"plate_forbidden_tome","collection":"the_lich","slot":"plate"},{"id":"banner_the_silent_keep","collection":"the_lich","slot":"banner"},{"id":"frame_phylactery","collection":"the_lich","slot":"frame"},{"id":"victory_encore_from_below","collection":"the_lich","slot":"victory"},{"id":"answer_effect_perfect_cut","collection":"cyber_ronin","slot":"answer_effect"},{"id":"plate_swordsmith","collection":"cyber_ronin","slot":"plate"},{"id":"banner_rain_over_kyoto","collection":"cyber_ronin","slot":"banner"},{"id":"entrance_afterimage","collection":"cyber_ronin","slot":"entrance"},{"id":"frame_shogun_circuit","collection":"cyber_ronin","slot":"frame"},{"id":"answer_effect_event_horizon","collection":"the_void","slot":"answer_effect"},{"id":"banner_bent_starlight","collection":"the_void","slot":"banner"},{"id":"entrance_out_of_nowhere","collection":"the_void","slot":"entrance"},{"id":"frame_singularity","collection":"the_void","slot":"frame"},{"id":"victory_big_bang","collection":"the_void","slot":"victory"}];
const paths={
  search:"M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Zm-2 6 6 6",
  swap:"M3 7h17l-4-4m5 14H4l4 4",
  layers:"m2 7 10-5 10 5-10 5ZM2 12l10 5 10-5M2 17l10 5 10-5",
  list:"M8 5h13M8 12h13M8 19h13M3 5h.1M3 12h.1M3 19h.1",
  clock:"M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Zm-10-6v6l4 2",
  music:"M9 17V5l12-2v12M9 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm12-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  bag:"M4 7h16l2 14H2ZM8 10V6a4 4 0 1 1 8 0v4",
  star:"m12 2 3.1 6.5 7 .9-5.1 5 1.2 7L12 18l-6.2 3.4 1.2-7-5.1-5 7-.9Z",
  spark:"M10 3Q9 10 2 11q7 1 8 9 1-8 8-9-7-1-8-8Zm9-1v6m-3-3h6m-2 11v5m-2.5-2.5h5",
  check:"m4 12 5 5L20 6",x:"M5 5l14 14M5 19 19 5",next:"m9 5 7 7-7 7",prev:"m15 5-7 7 7 7",
  arrow:"M3 12h17m-7-7 7 7-7 7",back:"M21 12H4m7-7-7 7 7 7",down:"m5 9 7 7 7-7",
  lock:"M5 10h14v11H5z M8 10V7a4 4 0 1 1 8 0v3 M12 14v3",open:"M5 10h14v11H5z M8 10V7a4 4 0 1 1 8 0M12 14v3",
  portrait:"M12 22a10 10 0 1 1 0-20 10 10 0 1 1 0 20Zm0-10a3 3 0 1 1 0-6 3 3 0 1 1 0 6Zm-6 7q0-5 6-5t6 5",
  users:"M5 11a3 3 0 1 1 6 0 3 3 0 1 1-6 0Zm-3 9v-1q0-4 6-4t6 4v1m0-15a3.5 3.5 0 1 1 0 7m3 2q5 0 5 5v1",
  album:"M12 6Q8 3 2 5v15q6-2 10 1 4-3 10-1V5q-6-2-10 1Zm0 0v15",
  shop:"M4 11v10h16V11M2 8l2-5h16l2 5a3.3 3.3 0 0 1-6.6 0 3.4 3.4 0 0 1-6.8 0A3.3 3.3 0 0 1 2 8ZM10 21v-6h4v6",
  trophy:"M6 3h12v4q0 8-6 8T6 7Zm0 2H2q0 7 6 7m10-7h4q0 7-6 7m-4 3v5m-5 1h10",
  style:"M8 3a4 4 0 0 0 8 0l6 3-2 6-3-1v10H7V11l-3 1-2-6Z",
  tag:"M3 4h10l9 9-9 9-10-10ZM8 8h.1",
  pin:"M6 3h12l-1 3v4l3 4v1H4v-1l3-4V6ZM12 15v7",
  banner:"M4 22V3q5-2 9 0t8 0v12q-4 2-8 0t-9 0",plate:"M2 6h20v12H2ZM6 10h12M6 14h7",
  frame:"M12 22a10 10 0 1 1 0-20 10 10 0 1 1 0 20Zm0-4a6 6 0 1 1 0-12 6 6 0 0 1 0 12Z",
  colour:"M12 2Q4 11 4 15a8 7 0 1 0 16 0q0-4-8-13Zm-4 13q0 3 3 3",
  answer_effect:"m14 1-11 13h7l-1 9L21 9h-8Z",
  entrance:"M4 5h9m-11 7h18M4 19h9m2-13 6 6-6 6",
  victory:"M2 6 7 11 12 3l5 8 5-5-2 12H4Zm3 15h14",
  title:"M5 4h14v4m-14 0V4m7 0v16m-4 0h8",
  reset:"M4 4v6h6M4 10a8 8 0 1 1 1 7",settings:"M4 6h8m5 0h3M4 18h3m5 0h8M12 6a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M7 18a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0",
  target:"M20 10a8.5 8.5 0 1 1-6-6m1 8a4 4 0 1 1-3-4m0 4 9-9m-4 0v4h4",
  grid:"M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z",
  heart:"M12 21 3 12C-3 4 8-1 12 7c4-8 15-3 9 5Z",play:"M6 3v18l15-9Z",
  eye:"M2 12q10-16 20 0-10 16-20 0ZM9 12a3 3 0 1 1 6 0 3 3 0 1 1-6 0",
  gallery:"M7 5h14v16H7ZM3 17V2h14M11 17h6m-6-4h6",info:"M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 16v-5m0-4v.3",
  mountain:"M1 20 9 5l4 7 3-5 7 13Zm5-9 3 2 2-3",plus:"M5 12h14M12 5v14",
  sound:"M3 10v4m5-10v16M13 7v10m5-15v20m4-12v4"
};
function ico(name,solid=false){
  return `<svg class="ic" aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round" stroke-linecap="round" fill="${solid?"currentColor":"none"}"><path d="${paths[name]||paths.spark}"/></svg>`;
}
const coin='<svg class="ic coin" role="img" aria-label="Rush Coins" viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="#ed9825"/><circle cx="12" cy="11" r="10" fill="#ffdb4f" stroke="#fff0a1"/><path fill="#744411" d="m13 4-7 9h5l-2 6 9-10h-5l2-5z"/></svg>';
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const num=n=>Number(n).toLocaleString("en-GB");
const cash=n=>`<span class="cash">${coin}${num(n)}</span>`;
const repeat=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join("");

// Small vector studies of the catalogue briefs. These are local preview layers.
function scenicDetails(k,dark,light){
 const spires=(x,y,c)=>`<g transform="translate(${x} ${y})" fill="${c}">${repeat(7,i=>{
   const h=[72,115,91,178,91,115,72][i];
   return `<path d="M${i*29} 0v-${h}l12-34 12 34V0Z"/><path stroke="${light}" stroke-width="6" d="M${12+i*29} -${h-8}v22"/>`;
 })}</g>`;
 if(k==="sharky")return repeat(19,i=>`<path d="M${i*62} 452q9-46 1-88m4 47-24-25v-10m24 19 19-19v-15" stroke="${i%2?"#f78d94":"#43cecc"}" stroke-width="11" fill="none" stroke-linecap="round" transform="translate(0 ${i*23%58})"/>`)+
  '<g transform="translate(903 122) rotate(23)" stroke="#4e224f" fill="#112348" stroke-width="7"><path d="M0 0h34q-5 39-34 4ZM49 0h34q-5 39-34 4ZM33 4h15"/><path stroke="#66efff" d="M9 11l4-5m47 6 4-6"/></g>';
 if(k==="raccoon_bandit")return '<path d="M0 421V364L108 287l146 86 204-39 200 46 259-98 16 6v-34h35v47l112 33v106H0Z" fill="#141632"/><path d="M952 254q-93-19-65-91" stroke="#787084" stroke-width="32" fill="none" stroke-linecap="round"/><path d="M952 254q-93-19-65-91" stroke="#221833" stroke-width="32" fill="none" stroke-dasharray="19 16"/>';
 if(k==="medusa")return '<path fill="#242946" d="M384 99l201-69 247 63-67 6-190-51-132 51z"/>'+repeat(5,i=>`<g transform="translate(${460+i*113} 279)" fill="#806f82"><circle cy="-28" r="10"/><path d="M-8-16h16l10 56h-36zM-21 40h42v9h-42z"/><path d="M-9-12l-13-19m27 21 12-20" stroke="#806f82" stroke-width="7"/></g>`);
 if(k==="anubis")return `<path d="M0 305q360-34 736 19t359-32v148H0Z" fill="#111d46"/>${repeat(25,i=>`<path d="M${i*319%1030} ${341+i*43%96}h${18+i*33%120}" stroke="#66bcf4" stroke-width="3" opacity=".37"/>`)}<g transform="translate(774 212)" fill="#ffcd6f"><path d="M0 62q140 109 270-10-21 81-127 82T0 62"/><path d="M133 81V-38l-88 105zM144-2l53 71-53 7z"/><path d="M100 96h52V67h31v39h-83z"/></g>`;
 if(k==="poseidon")return spires(409,380,dark)+spires(808,385,dark)+'<path fill="#153863" opacity=".8" d="M713 64q107-71 214 21l79-8 32-39-5 44 34 38-56-17q-182 68-298 0-21-24 0-39"/>';
 if(k==="the_lich")return spires(771,307,"#170b27")+repeat(17,i=>`<path transform="translate(${(i*233)%1110} ${398+i*23%80})" d="M-12 0l8-64-14-38 21 19 36-46-28 53L9-50l38-13-39 25L12 0Z" fill="#150c30"/>`);
 if(k==="cyber_ronin")return `<path d="M0 4Q550 240 1080 8" stroke="#240f39" fill="none" stroke-width="5"/>${repeat(14,i=>`<g transform="translate(${30+i*79} ${29+(1-Math.pow((i-6.5)/6.5,2))*109})"><rect x="-16" width="32" height="39" rx="12" fill="#ff6e72" stroke="#ac2052" stroke-width="4"/><path d="M-9 0h20m-20 40h20" stroke-width="6" stroke="#282048"/><path d="M0 9v20" stroke="#ffd784" stroke-width="6"/></g>`)}${repeat(58,i=>`<path d="M${i*133%1080} ${i*117%412}l-12 36" stroke="#c0caff" stroke-width="2" opacity=".42"/>`)}`;
 return "";
}
function customRim(k){
 if(!["sharky","raccoon_bandit","medusa","anubis","poseidon","the_lich","cyber_ronin"].includes(k))return "";
 const ring=(colour,w,r=51)=>`<circle cx="60" cy="60" r="${r}" fill="none" stroke-width="${w}" stroke="${colour}"/>`;
 const rotate=(n,draw)=>repeat(n,i=>`<g transform="rotate(${i*360/n} 60 60)">${draw(i)}</g>`);
 const gem=(x,y,c)=>`<path transform="translate(${x} ${y})" d="M0-8l8 6-8 10-8-10Z" fill="${c}" stroke="#33173e" stroke-width="1.4"/>`;
 let body=ring("#0d1330",13);
 if(k==="sharky")return body+ring("#bd645f",10)+rotate(26,i=>`<path d="M53 6Q60 2 67 6L60 ${i%2?16:21}Z" stroke="#713a45" fill="${i===11?"#ffc03d":"#fff4d7"}" stroke-width="1.2"/>`);
 if(k==="raccoon_bandit")return body+ring("#95a4c5",9)+ring("#4f5579",6)+rotate(8,()=>'<circle cx="60" cy="9" r="2.4" fill="#111737"/><path stroke="#ff4857" d="M34 15l35-5m-28 6 30-12" stroke-width="1.5"/>')+gem(60,110,"#ffc85c");
 if(k==="medusa")return body+ring("#cea347",10)+rotate(22,()=>'<path d="M54 9v-3h9v6h-6V9h4" stroke="#29473f" stroke-width="2" fill="none"/>')+'<path d="M10 73Q-1 14 51 13M110 73Q121 14 69 13" stroke="#2bb381" fill="none" stroke-width="6"/>'+[49,71].map(x=>`<ellipse cx="${x}" cy="12" rx="8" ry="6" fill="#3bcd92" stroke="#135548"/><circle cx="${x}" cy="10" r="2" fill="#ffd561"/>`).join("");
 if(k==="anubis")return body+ring("#ebbb57",10)+ring("#137eba",6)+rotate(18,()=>'<path stroke="#ffce6b" stroke-width="2" d="M60 5v9"/>')+'<path fill="#1f5dad" stroke="#fbe18b" stroke-width="2" d="M59 9 22 8l17 10 20-2 22 2L98 8Z"/><ellipse cx="60" cy="10" rx="9" ry="11" fill="#0f4169" stroke="#ffd65e" stroke-width="3"/>'+gem(60,10,"#33e6d2");
 if(k==="poseidon")return body+ring("#b77d44",9)+ring("#6bcbbb",4)+rotate(12,()=>'<circle cx="60" cy="9" r="3.5" fill="#fff5d2" stroke="#a35f3c"/>')+'<path fill="#f9c35c" stroke="#6c422f" d="m39 4 15 8 6-15 6 15 15-8-9 16H48Z"/>'+gem(60,14,"#61eeff");
 if(k==="the_lich")return body+ring("#8244c1",6)+rotate(8,()=>'<path d="m52 2 8 8 9-8-9 17Z" fill="#3e3957" stroke="#b4a2e9" stroke-width="1.3"/>')+gem(60,12,"#dc86ff")+gem(60,110,"#dc86ff");
 return body+rotate(14,()=>'<path d="M48 4h22l3 7-20 5Z" fill="#cf3958" stroke="#341f43" stroke-width="2"/><path d="M53 7h15" stroke="#ff9a7f" stroke-width="2"/>')+'<path d="M40-2Q60 18 80-2Q60 35 40-2" fill="#ffe186" stroke="#872345"/>';
}
function effectIcon(k){
 const d={
 sharky:"M50 10a40 40 0 1 0 40 40L71 54 76 37 59 40 65 22Z M20 50q3-15 16-17",
 raccoon_bandit:"M18 18h64v64H18zM72 50a22 22 0 1 1-44 0 22 22 0 1 1 44 0ZM50 28v11m11 11h11M50 61v11M28 50h11",
 medusa:"M12 51 34 74 88 18M44 17 53 42 39 51 52 83",
 anubis:"M50 13v68M27 84h46M14 26h72M26 27 10 57h32zm48 0L58 57h32z",
 poseidon:"M50 10v80m-9-68L50 8l9 14M16 27q0 38 34 38t34-38M7 39l9-15 10 15m48 0 10-15 9 15",
 the_lich:"M50 8 76 48 50 90 24 48ZM50 8 42 48 51 89 61 48 50 8M25 48h50",
 cyber_ronin:"M26 53Q-1 13 42 29 50-7 64 24 100 7 79 48M26 70Q34 99 54 76 93 98 77 61M11 87 90 14"
 }[k];
 return d?`<svg class="effectIcon" viewBox="0 0 100 100" stroke="${accent(k)}" fill="none" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`:ico("spark");
}
function entryEffect(k){
 if(!k)return "";
 if(k==="dj_capybara")return '<i class="record"></i>';
 if(k==="anubis"||k==="poseidon")return '<i class="gate"></i><i class="gate other"></i>';
 if(k==="sharky")return '<i class="fin"></i>';
 if(k==="cyber_ronin")return '<i class="streaks"></i>';
 return "";
}
function victoryEffect(k){
 if(k==="dj_capybara")return '<i class="lights"></i>';
 if(k==="raccoon_bandit")return '<i class="rope">'+ico("trophy",true)+'</i>';
 if(k==="the_lich")return '<i class="souls">'+repeat(6,()=>effectIcon(k))+'</i>';
 if(k==="poseidon"||k==="medusa")return `<i class="winSeal ${k}">${effectIcon(k)}</i>`;
 return "";
}

// Illustrated scenery uses fixed local geometry. Portraits always come from the five original sheets.
const palettes={
 tartan_terror:["#2e307e","#fa7d75","#ffd373","#321e53","#ffbc62"],
 dj_capybara:["#150d58","#6728ad","#ed4dcd","#181046","#62efff"],
 the_void:["#080932","#26156b","#874cf7","#0a0624","#d1a1ff"],
 sharky:["#153a89","#1599bc","#80f1cd","#062856","#4aeee0"],
 raccoon_bandit:["#151332","#543777","#f49a76","#121433","#ffd574"],
 medusa:["#1c235d","#654386","#fcbf76","#112943","#61e0aa"],
 anubis:["#0c1643","#1c4381","#d69856","#141733","#f0c56e"],
 poseidon:["#13155d","#2261b5","#62f2da","#061c41","#66e6fd"],
 the_lich:["#1a103b","#4e268a","#b975fa","#150d31","#db93fb"],
 cyber_ronin:["#161144","#6a276e","#fe655c","#130f37","#ff8599"],
 midnight:["#121638","#202755","#596399","#0a1735","#8fa3ff"],
 aurora:["#0f2342","#296b75","#64edb2","#0c1e44","#7bf1dc"],
 galaxy:["#211145","#3a248a","#e179ed","#150e3a","#f9a1fb"]
};
const defaultThemes={scottish:"tartan_terror",animals:"sharky",comedy:"dj_capybara",mythology_fantasy:"medusa",prestige:"the_void"};
const theme=p=>p?(suit(p.id)?.id||defaultThemes[p.collection]):"midnight";
const accent=key=>(palettes[key]||palettes.midnight)[4];
const star=(x,y,r,c)=>`<path transform="translate(${x} ${y}) scale(${r})" fill="${c}" d="M0-1Q.1 0 .72 0Q.1 0 0 1Q-.1 0-.72 0Q-.1 0 0-1"/>`;
const scatter=(n,x,y,w,h)=>repeat(n,i=>`<circle cx="${x+((i+1)*79+i*i*11)%w}" cy="${y+(i*31+i*i*17)%h}" r="${i%6===0?1.8:.96}" fill="white" opacity="${.3+i%5*.12}"/>`);
function landscape(kind){
 const [sky,mid,light,night,glow]=palettes[kind]||palettes.midnight;
 const gradients=`<defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="${sky}"/><stop offset=".54" stop-color="${mid}"/><stop offset=".76" stop-color="${light}"/><stop offset="1" stop-color="${night}"/></linearGradient>
 <radialGradient id="haze"><stop stop-color="${light}"/><stop offset="1" stop-color="${light}" stop-opacity="0"/></radialGradient>
 <linearGradient id="sun" x2="0" y2="1"><stop stop-color="#fffde1"/><stop offset="1" stop-color="${light}"/></linearGradient>
 <linearGradient id="earth" x2="0" y2="1"><stop stop-color="${mid}"/><stop offset=".8" stop-color="${night}"/></linearGradient></defs>`;
 const sun=`<ellipse cx="637" cy="226" rx="420" ry="270" fill="url(#haze)"/><circle cx="637" cy="218" r="86" fill="url(#sun)"/>`;
 const ground=`<path d="M0 298 174 94 296 212 372 174 478 267 556 204 645 278 736 221 778 244 863 147 979 234 1080 152V440H0Z" fill="${mid}" opacity=".86"/>
 <path d="m481 268 75-64-13 39-17-2-8 19zm285-10 97-111-22 51-13-5-12 25-24 3zM372 174l44 78-33-21-20 4-32-33z" fill="${light}" opacity=".65"/>
 <path d="M0 235 126 127 218 229 276 189 391 283 466 249 552 289 661 271 733 324 805 267 883 236 971 257 1080 187V440H0Z" fill="${night}" opacity=".53"/>
 <path fill="${night}" opacity=".64" d="M0 290Q201 236 389 312T730 328Q956 279 1080 234V440H0Z"/>
 <path d="M0 351Q310 257 602 387L1080 312V440H0Z" fill="url(#earth)"/>`;
 const hill=`<path fill="${night}" d="M0 345Q183 292 321 360T653 372C761 311 866 322 954 253L1080 231V440H0Z"/>
 <path fill="#16112c" opacity=".5" d="M0 370Q253 290 518 424T1080 340V440H0Z"/>`;
 const city=repeat(32,i=>{
   const x=i*36,h=60+(i*79%123);
   return `<g transform="translate(${x} ${365-h})"><path fill="${i%2?night:sky}" d="M0 0h7v-10h16V0h10v${h}H0Z"/><path d="M0 0h30" stroke="${glow}" stroke-width="3"/>${repeat(Math.floor(h/14),j=>`<path d="M5 ${j*13+8}h8m6 0h6" opacity="${j%3?.42:.15}" stroke="${(j+i)%2?glow:light}" stroke-width="5"/>`)}</g>`;
 });
 const clouds=`<g fill="#ffd6ad" opacity=".44"><path d="M394 156l108-11 53 5 28 6-98 4zm264 26 61-9 48 9 49 4-113 2zm104-88 98-5 16-11 46 9 67 6zm-336 5 80-11 40 10zM972 153l59-16 67 18z"/><path d="M530 184h125l-103 5zm58-57 24-6 99 9z"/></g>`;
 let art=sun+ground+hill;
 if(kind==="tartan_terror"){
   const castle=`<g transform="translate(914 139)" fill="#2c1d47"><path d="M0 138v-53h7V73h8v11h6V44h-5V28h7v6h7V24h7v9h6V18h9v73h10V71h15v-9h9v-6h8v59z"/><path d="M59 99V52l13-23 13 23v44z"/><path d="M72 29V3l23 6-21 8" stroke="#302047" stroke-width="3"/><path fill="#ffbe66" d="M31 49h4v10h-4zm0 22h4v7h-4zm37-13h4v9h-4z"/></g>`;
   const birds=repeat(7,i=>`<path stroke="#473053" fill="none" stroke-width="2" d="M${480+i*30} ${133+i*63%68}q5-3 9 3 5-7 12-7"/>`);
   const trees=repeat(22,i=>`<path transform="translate(${816+i*13} ${326-i*3.9+9*(i%3)}) scale(${.45+i%5*.16})" fill="#24173d" d="M0 0h-15l9-16h-6l10-20h-5L0-54l8 20H4l9 17H7L16 0Z"/>`);
   const heather=repeat(112,i=>`<path d="M${(i*47)%1120} ${408+(i*13)%43-Math.floor((i*47)%1120/54)}l3-${6+i%19}" stroke="${["#793e91","#4c2f70","#b74888","#543080"][i%4]}" stroke-width="${3+i%5}" stroke-linecap="round"/>`);
   art=sun+clouds+ground+birds+castle+trees+hill+heather;
 }else if(kind==="the_void"||kind==="galaxy"){
   art=`<rect width="1080" height="440" fill="${sky}"/><ellipse cx="680" cy="200" rx="570" ry="315" fill="url(#haze)" opacity=".65"/>${scatter(186,0,0,1080,440)}<g transform="translate(689 216) rotate(-19)">
    ${repeat(18,i=>`<ellipse rx="${240+i*17}" ry="${72+i*6}" fill="none" stroke="${i%2?glow:"#ad76ff"}" stroke-width="${1+i%3}" opacity="${.52-.025*i}"/>`)}
    <circle r="136" fill="#0d062b" stroke="#faf4ff" stroke-width="9"/><circle r="146" fill="none" stroke="#dc98ff" stroke-width="6"/>
    <path d="M-550 31Q0-48 550 34Q0-19-550 31" fill="#fff3f1"/>
    <ellipse rx="520" ry="48" fill="none" stroke="#fea4fe" stroke-width="6"/><ellipse rx="460" ry="42" fill="none" stroke="white" stroke-width="3"/></g>
    ${repeat(26,i=>star(i*67%1070,i*179%435,4+i%7,"#fff2d4"))}`;
 }else if(kind==="dj_capybara"||kind==="cyber_ronin"||kind==="raccoon_bandit"){
   art=sun+`<path d="M470-20 820 350 537-20M1050-20 540 350 974-20M230-15 650 318 302-10" fill="${glow}" opacity=".22"/><path d="M20-30 710 345M800-50 480 345M1110 30 600 345" fill="none" stroke="${glow}" opacity=".67" stroke-width="4"/>${city}
    <path fill="${night}" d="M0 342h1080v98H0z"/><g stroke="${light}" fill="none" opacity=".55">${repeat(15,i=>`<path d="M${i*90} 342l${(i-7)*50} 98"/>`)}
    <path d="M0 362h1080M0 390h1080M0 428h1080"/></g><path d="M0 342h1080" stroke="${glow}" stroke-width="6"/>`;
   if(kind==="dj_capybara")art+=repeat(74,i=>`<rect x="${i*15}" y="${440-(i*57%70)}" width="11" height="75" fill="${i%3?glow:light}" opacity=".5"/>`);
 }else if(kind==="sharky"||kind==="poseidon"){
   art=`<ellipse cx="600" cy="0" rx="600" ry="460" fill="url(#haze)" opacity=".9"/><path d="M300 0 140 440 440 0M470 0 420 380 540 0M720 0 540 440 880 0M930 0 780 440 970 0" fill="#aeffff" opacity=".2"/>${scatter(63,0,0,1080,400)}${hill}
   ${repeat(32,i=>`<circle cx="${i*89%1060}" cy="${i*47%388}" r="${i%11+1}" fill="none" stroke="#beffff" stroke-width="2" opacity=".52"/>`)}
   ${repeat(14,i=>`<path fill="${night}" opacity=".74" transform="translate(${i*61%530+505} ${i*79%210+83}) scale(${.44+i%4*.14})" d="M0 0Q28-24 60 0 32 22 0 0l-12 8v-18Z"/>`)}`;
 }else if(["medusa","anubis","the_lich"].includes(kind)){
   art=sun+ground+`<g fill="${night}">${repeat(8,i=>`<path transform="translate(${446+82*i} ${98+i*21%67})" d="M0 0h56v16H45v221h11v12H0v-12h10V16H0Z"/>`)}</g>${hill}`;
 }
 art+=scenicDetails(kind,night,glow);
 return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 440" preserveAspectRatio="xMidYMid slice">${gradients}<rect width="1080" height="440" fill="url(#sky)"/>${scatter(55,0,0,1080,152)}${art}</svg>`;
}
const scenery=document.createElement("style");
scenery.textContent=Object.keys(palettes).map(k=>`[data-sky="${k}"]{background-image:url("data:image/svg+xml,${encodeURIComponent(landscape(k))}");--accent:${accent(k)}}`).join("");
document.head.append(scenery);
function rim(i){
 if(!i)return "";
 const k=i.collection||i.id;
 const ring=(r,stroke,w,attr="")=>`<circle r="${r}" cx="60" cy="60" fill="none" stroke="${stroke}" stroke-width="${w}" ${attr}/>`;
 let art="";
 if(k==="tartan_terror"){
   art=ring(51,"#340e28",11)+ring(51,"#ce324b",9)+ring(51,"#123d46",9,'stroke-dasharray="6 9"')+ring(51,"#10162b",9,'stroke-dasharray="2 5"')+ring(51,"#d39c3d",9,'stroke-dasharray=".8 14"')+ring(50,"#f8b25c",.75)+ring(54.5,"#f0bd6e",1.4)+ring(46.5,"#cca253",1.3)+
    '<g class="brass"><circle cx="91" cy="103" r="11" fill="#a35b26" stroke="#4c2213"/><circle cx="91" cy="102" r="9.6" fill="#ffd97e" stroke="#fda83d"/><path d="M86 100l2-4 2 2 2-4 1 4 3-2-1 5-4 3 1 5h-2v-5z" fill="#894614"/></g>';
 }else if(k==="dj_capybara"){
   art=ring(51,"#140c36",10)+repeat(36,j=>`<path transform="rotate(${j*10} 60 60)" d="M60 13V${7-j*37%7}" stroke="${["#ff85e5","#58efff","#a996ff"][j%3]}" stroke-width="4.5"/>`)+
    '<path d="M13 57a47 47 0 0 1 94 0" stroke="#d0caff" stroke-width="4" fill="none"/><rect x="3" y="42" width="14" height="31" rx="7" fill="#5943ab" stroke="#44f2ff" stroke-width="4"/><rect x="103" y="42" width="14" height="31" rx="7" fill="#813a98" stroke="#ff84e2" stroke-width="4"/>';
 }else if(k==="the_void"){
   art=ring(50,"#853ffd",7)+ring(51,"#edc0ff",2)+'<g transform="rotate(-24 60 64)" fill="none"><ellipse cx="60" cy="68" rx="64" ry="19" stroke="#ac78ff" stroke-width="4"/><ellipse cx="60" cy="68" rx="67" ry="16" stroke="#fffbcb" stroke-width="1.6"/></g>'+star(106,27,9,"white")+star(21,94,7,"white");
 }else{
   const col=({bronze:"#ec9358",royal_gold:"#ffd35a",starlight:"#abccff"})[k]||accent(k);
   art=ring(51,"#251832",9)+ring(51,col,6)+ring(51,"white",1.6,'stroke-dasharray="6 9"')+star(60,9,10,"#fff6b3");
 }
 return `<svg viewBox="0 0 120 120" class="rim" aria-hidden="true">${customRim(k)||art}</svg>`;
}

const pieces=new Map(goods.map(i=>[i.id,i]))
window.rushArt={
 goods,
 tint:id=>pieces.has(id)?accent(pieces.get(id).collection):null,
 decorate(node,slot,id){
   const piece=pieces.get(id)
   if(!piece)return false
   const key=piece.collection
   if(slot==='banner'){
     node.dataset.sky=key
     node.style.backgroundSize='cover'
     node.style.backgroundPosition='center'
   }
   if(slot==='frame'){
     node.style.position='relative'
     node.insertAdjacentHTML('beforeend',rim(piece))
   }
   if(slot==='plate'){
     node.style.background='linear-gradient(110deg,#121631,'+palettes[key][0]+')'
     node.style.borderBottom='2px solid '+accent(key)
     node.style.padding='2px 6px'
   }
   return true
 },
 effect(node,slot,id){
   const i=pieces.get(id)
   if(!i||!node)return false
   if(matchMedia('(prefers-reduced-motion: reduce)').matches)return true
   const fx=document.createElement('span')
   fx.setAttribute('aria-hidden','true')
   fx.style.cssText='position:absolute;right:8%;top:15%;pointer-events:none;z-index:3;color:'+accent(i.collection)
   const custom={tartan_terror:'<svg viewBox="0 0 32 32" fill="currentColor"><circle cx="5" cy="12" r="4"/><circle cx="12" cy="6" r="4"/><circle cx="21" cy="6" r="4"/><circle cx="27" cy="13" r="4"/><path d="M6 24Q16 3 26 24Q28 32 16 28Q4 32 6 24Z"/></svg>',
     dj_capybara:ico('music'),the_void:'<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2"><circle cx="16" cy="16" r="10" fill="#100b25"/><ellipse cx="16" cy="16" rx="15" ry="5" transform="rotate(-25 16 16)"/></svg>'}
   fx.innerHTML=custom[i.collection]||effectIcon(i.collection)
   fx.querySelector('svg').style.cssText='width:28px;height:28px'
   node.append(fx)
   const paths={
     entrance:['translateX(-26px) rotate(-16deg)','translateX(3px)','translateX(10px)'],
     answer_effect:['scale(.35) rotate(-12deg)','scale(1.14)','translateY(-12px) scale(.94)'],
     victory:['translateY(12px) scale(.4)','scale(1.3) rotate(8deg)','translateY(-18px) scale(1.08)']
   }
   const [from,peak,to]=paths[slot]||paths.answer_effect
   const motion=fx.animate([{opacity:0,transform:from},{opacity:1,transform:peak,offset:.28},
     {opacity:1,transform:'none',offset:.57},{opacity:0,transform:to}],
     {duration:slot==='victory'?1250:800,easing:'ease-out'})
   motion.onfinish=motion.oncancel=()=>fx.remove()
   return true
 }
}
})();
