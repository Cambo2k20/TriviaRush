import { randomInt, createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { deal, recording } from "../voice/pack.mjs";
import { root } from "./bank.mjs";

const encode = value => JSON.stringify(value).replaceAll("<", "\\u003c");
const esc = s => String(s ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const shell = (deck, title, body) => `<!doctype html><html lang="en-GB"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; media-src data:; base-uri 'none'">
<title>Trivia Rush · ${esc(title)}</title><style>
:root{color-scheme:dark;--mint:#68efcc;--purple:#9581ff}
*{box-sizing:border-box}body{margin:0;min-height:100vh;background:radial-gradient(ellipse at 15% 0,#302057,transparent 57%),#0d0d21;color:#f8f6ff;font:16px/1.45 'Segoe UI',sans-serif}
main{width:min(720px,94%);margin:auto;padding:clamp(12px,4vh,42px) 0 36px;overflow-wrap:anywhere}
header,nav{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px}header{margin-bottom:18px}img{width:138px}
small,summary{color:#cdc8ec}header small,b,a{color:var(--mint)}header small{letter-spacing:1.7px;font-weight:700}
h1,h2,p{margin:0 0 12px}h1{font-size:clamp(28px,6vw,44px);line-height:1.1}h2{font-size:clamp(19px,4vw,26px);line-height:1.24}
section,article,details{background:#1a1933e8;border:1px solid #373357;border-radius:22px;padding:clamp(14px,4vw,28px);margin:12px 0}
button{font:inherit;font-weight:650;border:1px solid #514c78;padding:12px 16px;color:inherit;background:#302c50;border-radius:14px;text-align:left;cursor:pointer;overflow-wrap:anywhere}
button:enabled:hover,button:focus-visible{outline:2px solid var(--purple)}button[aria-pressed=true],.ok,.go{background:var(--mint);color:#11122c}.bad{background:#ff89a2;color:#1b1325}
#sets{display:grid;grid-template-columns:repeat(auto-fit,minmax(132px,1fr));gap:10px;margin:18px 0}#sets button{background:linear-gradient(140deg,#40356f,#29264a)}#sets small{display:block;margin-top:5px}
#choices{display:grid;gap:9px}#choices button{min-height:52px}progress{accent-color:var(--mint);width:100%;height:10px;margin:12px 0 18px}
#feedback{margin:12px 0;color:var(--mint)}#flags{white-space:pre-wrap}summary{cursor:pointer}pre{white-space:pre-wrap;font:inherit}a{text-underline-offset:3px}
@media(max-width:420px){header{margin-bottom:10px}header small{font-size:10px}img{width:110px}nav button{font-size:14px;padding:10px 12px}}
</style></head><body><main><header><img alt="Trivia Rush" src="data:image/png;base64,${readFileSync(join(root, "icons/trivia-rush-header-logo.png"),"base64")}"><small>PRIVATE PLAYTEST</small></header>
${body}
${deck.some(c => c.source?.name?.includes("The Trivia API")) ?
  '<footer><small>Some questions adapted from <a target="_blank" rel="noreferrer" href="https://the-trivia-api.com/">The Trivia API</a> under <a target="_blank" rel="noreferrer" href="https://creativecommons.org/licenses/by-nc/4.0/">CC BY-NC 4.0</a>.</small></footer>' : ""}
</main></body></html>`;

export function answers(label, deck, report) {
  return shell(deck, label + " · Answers", `<h1>${esc(label)}</h1><p>${deck.length} questions · Answer and source sheet</p>
  <details><summary>Coverage, checks and review notes</summary><pre>${esc(JSON.stringify(report, null, 2))}</pre></details>` +
  deal(deck).map((set, i) => `<h2>Set ${i + 1}</h2>` + set.map(c => `<article>
  <small>${esc([c.id,c.difficulty,c.subtopic].filter(Boolean).join(" · "))}</small>
  <h2>${esc(c.question)}</h2><p><b>${esc(c.correct)}</b> · ${esc(c.choices.slice(1).join(" · "))}</p>
  ${c.evidence ? "<p>" + esc(c.evidence) + "</p>" : ""}
  <a target="_blank" rel="noreferrer" href="${esc(c.source.url)}">${esc(c.source.name)}</a> · ${esc(c.source.verified_at || c.source.added_on)}
  </article>`).join("")).join(""));
}

export function quiz(label, deck, audio = new Map()) {
  const packs = deal(deck).map(set => set.map(c => {
    const options = c.choices.map(text => ({ text, file: audio.size ? recording(text).file : undefined }));
    for (let i = options.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [options[i], options[j]] = [options[j], options[i]];
    }
    return { id: c.id, question: c.question, options, file: audio.size ? recording(c.question).file : undefined,
      digest: createHash("sha256").update(c.id + "|" + c.correct).digest("hex") };
  }));
  const clips = Object.fromEntries([...audio].map(([file, bytes]) => [file, bytes.toString("base64")]));
  const client = readFileSync(join(import.meta.dirname, "play.js"), "utf8");
  return shell(deck, label, `<nav><h1>${esc(label)}</h1><button hidden id="voice">Leda on</button></nav>
  <section id="menu"><h2>Choose a set</h2><small>${deck.length} questions · 15 seconds each · Flag a card to review it later</small><div id="sets"></div></section>
  <section hidden id="stage"><nav><b id="place"></b><span id="score"></span><span id="time"></span></nav>
  <progress max="15" aria-label="Time remaining" id="bar"></progress><h2 id="question"></h2>
  <div id="choices"></div><p id="feedback" role="status"></p><nav><button id="quit">All sets</button>
  <button id="flag">Flag</button><button id="pass">Pass</button><button hidden class="go" id="next">Next</button></nav></section>
  <section hidden id="end"><h2 id="summary"></h2><nav><button id="back">All sets</button><button id="replay">Replay</button><button id="more" class="go">Next set</button></nav></section>
  <details><summary id="flagCount"></summary><p id="flags"></p></details>
  <script type="application/json" id="deck">${encode({ packs, clips, label })}</script><script>${client}</script>`);
}
