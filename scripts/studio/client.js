const $ = (id) => document.getElementById(id);
// Capture the shell before adding questions, filters or private review text to the DOM.
const rawPayload = $("data").textContent;
const template = "<!DOCTYPE html>\n" + document.documentElement.outerHTML;
const payload = JSON.parse(rawPayload);
const { icons, mode, voice } = payload;
let revision = payload.revision;
let definitions, qs, cats, added, categories, full;
const colours = { dragon: "#ff8995", wand: "#bd97ff", thunderbolt: "#ffcc56", shield: "#ff7b7b", cpu: "#a7aeff" };
const safeIcon = (id) => '<svg aria-hidden="true"><use href="#i-' + id + '"/></svg>';
const normal = (t) =>
  t
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[’‘]/g, "'")
    .replace(/[–—]/g, "-");
const label = (t) => t[0].toUpperCase() + t.slice(1);
const fmt = (n) => n.toLocaleString("en-GB");
const when = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const day = (s) => when.format(new Date(s + "T00:00:00Z"));
const device = matchMedia("(max-width:800px)");
const filters = ["category", "difficulty", "edition", "reviews"].map($);
let selected = 0,
  matches = [],
  study = false,
  show = false,
  answer = null,
  order = [],
  size = 40;
function shuffled() {
  const v = [3, 4, 5];
  for (let i = 2; i > 0; i--) {
    let j = Math.floor(Math.random() * (i + 1));
    [v[i], v[j]] = [v[j], v[i]];
  }
  return v;
}
function elem(tag, cls, txt) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (txt != null) el.textContent = txt;
  return el;
}
function setBank(bank) {
  const keep = current()?.[6],
    category = $("category").value;
  definitions = bank.definitions;
  qs = bank.qs;
  cats = bank.cats;
  added = new Set(bank.newids);
  categories = new Map(
    cats.map(([name, key, color]) => [
      name,
      {
        icon: Object.hasOwn(icons, key) ? icons[key] : icons.brain,
        color: Object.hasOwn(colours, key) ? colours[key] : color,
      },
    ]),
  );
  full = qs.map((r) => normal([r[0], ...r.slice(2, 7), r[9]].join(" ")));
  $("category").replaceChildren(new Option("All categories", ""));
  for (const [name] of cats)
    $("category").add(new Option(name + " (" + qs.filter((q) => q[0] === name).length + ")", name));
  if (categories.has(category)) $("category").value = category;
  $("edition").options[1].textContent = "Latest · " + fmt(added.size);
  $("edition").options[2].textContent = "Earlier · " + fmt(qs.length - added.size);
  $("edition").options[2].disabled = qs.length === added.size;
  if ($("edition").value === "old" && qs.length === added.size) $("edition").value = "";
  statistics();
  filter(keep);
}
function current() {
  return matches.length ? qs[matches[selected]] : null;
}
function statistics() {
  const totals = levels.map((level) => qs.filter((q) => q[1] === level).length);
  $("summary").textContent =
    cats.length + " categories   ·   " + levels.map((l, i) => fmt(totals[i]) + " " + l).join("   ·   ");
  $("counts").replaceChildren();
  for (const [name] of cats) {
    const rows = qs.filter((q) => q[0] === name);
    const tr = elem("tr"),
      th = elem("th"),
      b = elem("button", "", name);
    b.onclick = () => {
      $("breakdown").close();
      reset(name);
    };
    th.append(b);
    tr.append(th);
    for (const level of levels) tr.append(elem("td", "", fmt(rows.filter((q) => q[1] === level).length)));
    tr.append(elem("td", "", fmt(rows.length)));
    $("counts").append(tr);
  }
  const tr = elem("tr");
  tr.append(elem("th", "", "All categories"));
  for (const n of [...totals, qs.length]) tr.append(elem("td", "", fmt(n)));
  $("totals").replaceChildren(tr);
}
$("stats").onclick = () => {
  stopAudio();
  $("breakdown").showModal();
};
for (const b of document.querySelectorAll("[data-close]")) b.onclick = () => b.closest("dialog").close();

function reset(category = "") {
  $("search").value = "";
  filters.forEach((f) => (f.value = ""));
  $("category").value = category;
  filter();
  $("search").focus();
}
function filter(keep) {
  stopAudio();
  const [cat, diff, edition, review] = filters.map((f) => f.value);
  const term = normal($("search").value.trim()),
    words = term ? term.split(/\s+/) : [];
  matches = [];
  qs.forEach((r, i) => {
    if ((cat && cat !== r[0]) || (diff && diff !== r[1]) || (edition && (edition === "new") !== added.has(r[6])))
      return;
    if (matchesReview(r[6], review) && words.every((w) => full[i].includes(w))) matches.push(i);
  });
  $("reset").disabled = !term && !cat && !diff && !edition && !review;
  $("export").disabled = !matches.length;
  $("random").disabled = matches.length === 0;
  $("total").textContent = fmt(matches.length);
  $("paging").hidden = !matches.length;
  $("detail").hidden = !matches.length;
  $("none").hidden = !!matches.length;
  const retain = keep ? matches.findIndex((i) => qs[i][6] === keep) : -1;
  if (retain < 0) document.body.classList.remove("reading");
  $("jump").replaceChildren();
  const pages = Math.ceil(matches.length / size);
  for (let i = 0; i < pages; i++) $("jump").add(new Option("Page " + (i + 1) + " of " + pages, i));
  if (matches.length) {
    go(Math.max(0, retain), false, true);
    return;
  }
  const msg = elem("div", "empty");
  msg.append(elem("h2", null, "No matches"), elem("p", null, "Try a shorter search or choose another category."));
  const clear = elem("button", "btn", "Clear filters");
  clear.onclick = () => reset();
  msg.append(clear);
  $("results").replaceChildren(msg);
}
function categoryImage(cat) {
  const image = new Image();
  image.alt = "";
  image.src = cat.icon;
  return image;
}
function list() {
  const start = Math.floor(selected / size) * size,
    end = Math.min(start + size, matches.length);
  const box = $("results"),
    frag = document.createDocumentFragment();
  for (let i = start; i < end; i++) {
    const q = qs[matches[i]],
      cat = categories.get(q[0]);
    const b = elem("button", "result");
    b.dataset.pos = i;
    b.style.setProperty("--accent", cat.color);
    const icon = elem("span", "symbol");
    icon.append(categoryImage(cat));
    const text = elem("span", "details"),
      meta = elem("span", "meta");
    meta.append(elem("span", "cat", q[0]), elem("span", "", label(q[1])));
    if (reviews.has(q[6]))
      meta.append(elem("span", "marked", reviews.get(q[6]).flags.length ? "Flagged" : "Note"));
    if (added.has(q[6])) meta.append(elem("span", "", "New"));
    text.append(meta, elem("span", "question", q[2]));
    b.append(icon, text);
    b.insertAdjacentHTML("beforeend", safeIcon("next"));
    b.onclick = () => go(i, true);
    frag.append(b);
  }
  box.replaceChildren(frag);
  box.scrollTop = 0;
  $("jump").value = String(start / size);
  $("range").textContent = fmt(start + 1) + "–" + fmt(end) + " of " + fmt(matches.length);
  $("earlier").disabled = start === 0;
  $("later").disabled = end === matches.length;
}
function highlight() {
  const box = $("results");
  box.querySelector("[aria-current]")?.removeAttribute("aria-current");
  const sel = box.querySelector('[data-pos="' + selected + '"]');
  if (!sel) return;
  sel.setAttribute("aria-current", "true");
  const rect = sel.getBoundingClientRect(),
    p = box.getBoundingClientRect();
  if (rect.top < p.top) box.scrollTop += rect.top - p.top;
  else if (rect.bottom > p.bottom) box.scrollTop += rect.bottom - p.bottom;
}
function go(i, open = false, redraw = false) {
  if (i < 0 || i >= matches.length) return;
  stopAudio();
  const changed = redraw || Math.floor(i / size) !== Math.floor(selected / size);
  selected = i;
  if (changed) list();
  highlight();
  if (open && device.matches) {
    document.body.classList.add("reading");
    $("back").focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  if (open && !device.matches) document.body.classList.add("reading");
  const q = qs[matches[i]],
    cat = categories.get(q[0]);
  $("view").style.setProperty("--accent", cat.color);
  $("symbol").replaceChildren(categoryImage(cat));
  $("subject").textContent = q[0];
  $("qid").textContent = q[6];
  $("level").className = "level " + q[1];
  $("level").innerHTML = '<i aria-hidden="true"><b></b><b></b><b></b></i>' + label(q[1]);
  $("prompt").textContent = q[2];
  displayReview(q[6]);
  $("prev").disabled = !i;
  $("next").disabled = i === matches.length - 1;
  $("reference").href = q[10];
  $("reference").textContent = q[9];
  $("reference").insertAdjacentHTML("beforeend", safeIcon("out"));
  $("added").textContent = "Added " + day(q[7]);
  $("verified").textContent = "Verified " + day(q[8]);
  order = shuffled();
  show = false;
  answer = null;
  drawChoices();
  $("view").scrollTop = 0;
}
function drawChoices() {
  if (!matches.length) return;
  const q = qs[matches[selected]],
    hide = study && !show;
  $("options").replaceChildren();
  order.forEach((j, k) => {
    const correct = j === 3,
      chosen = answer === j;
    const item = elem(
      hide ? "button" : "div",
      "choice" + (hide ? "" : correct ? " correct" : chosen ? " wrong" : ""),
    );
    item.append(elem("span", "letter", "ABC"[k]), elem("span", "word", q[j]));
    if (hide)
      item.onclick = () => {
        answer = j;
        show = true;
        drawChoices();
      };
    else if (correct || chosen) {
      const b = elem("span", "badge");
      b.setAttribute("aria-label", correct ? "Correct answer" : "Your answer");
      b.innerHTML = safeIcon(correct ? "tick" : "wrong");
      b.append(elem("span", "", correct ? "Correct" : "Your pick"));
      item.append(b);
    }
    $("options").append(item);
  });
  $("feedback").hidden = !study;
  $("source").hidden = hide;
  $("reveal").hidden = !hide;
  $("hint").textContent = hide
    ? "Choose an answer."
    : answer == null
      ? "Answer revealed."
      : answer === 3
        ? "Correct!"
        : "The correct answer is " + q[3] + ".";
}
function back() {
  stopAudio();
  document.body.classList.remove("reading");
  highlight();
  $("results").querySelector("[aria-current]")?.focus({ preventScroll: true });
}
$("back").onclick = back;
$("mode").onclick = () => {
  stopAudio();
  study = !study;
  show = false;
  answer = null;
  $("mode").setAttribute("aria-pressed", String(study));
  const msg = study ? "Show answers" : "Hide answers";
  $("mode").setAttribute("aria-label", msg);
  $("mode").title = msg;
  $("mode").innerHTML = safeIcon(study ? "eye" : "hide") + "<span>" + msg + "</span>";
  order = shuffled();
  drawChoices();
};
$("random").onclick = () => {
  let i = Math.floor(Math.random() * (matches.length - 1));
  go(matches.length <= 1 ? 0 : i >= selected ? i + 1 : i, true);
};
$("reveal").onclick = () => {
  show = true;
  drawChoices();
};
$("prev").onclick = () => go(selected - 1);
$("next").onclick = () => go(selected + 1);
$("earlier").onclick = () => go((Math.floor(selected / size) - 1) * size);
$("later").onclick = () => go((Math.floor(selected / size) + 1) * size);
$("jump").onchange = () => go(Number($("jump").value) * size);
$("reset").onclick = () => reset();
$("search").oninput = () => filter();
filters.forEach((f) => (f.onchange = () => filter()));
document.addEventListener("keydown", (e) => {
  if (document.querySelector("dialog[open]")) return;
  if (e.key === "Escape" && document.body.classList.contains("reading") && device.matches) {
    back();
    return;
  }
  if (e.target.matches("input,select") || e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.key === "/") {
    e.preventDefault();
    back();
    $("search").focus();
    return;
  }
  if (!matches.length || (device.matches && !document.body.classList.contains("reading"))) return;
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
    e.preventDefault();
    go(selected + (e.key === "ArrowLeft" ? -1 : 1));
  }
  if (study && !show && /^[123abc]$/i.test(e.key)) {
    const i = "123abc".indexOf(e.key.toLowerCase()) % 3;
    $("options").children[i]?.click();
  }
});
device.addEventListener("change", () => {
  if (!device.matches) document.body.classList.remove("reading");
  highlight();
});
