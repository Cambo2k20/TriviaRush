(() => {
  const $ = id => document.getElementById(id);
  const { packs, clips, label } = JSON.parse($("deck").textContent);
  $("deck").remove();
  let set, pos, score, current, deadline, timer, line, speaking, muted = false, generation = 0;
  const storageKey = "triviaRush.flags.v1." + label;
  const flags = new Set();
  const ids = new Set(packs.flat().map(c => c.id));
  try {
    for (const id of JSON.parse(localStorage.getItem(storageKey) || "[]")) if (ids.has(id)) flags.add(id);
  } catch { /* Optional local storage. */ }
  function renderFlags() {
    $("flagCount").textContent = flags.size + " flagged for review";
    $("flags").textContent = [...flags].join("\n") || "No flagged questions yet.";
    $("flag").setAttribute("aria-pressed", String(flags.has(current?.id)));
    $("flag").textContent = flags.has(current?.id) ? "Unflag" : "Flag";
  }
  $("flag").onclick = () => {
    if (flags.has(current.id)) flags.delete(current.id);
    else flags.add(current.id);
    renderFlags();
    try { localStorage.setItem(storageKey, JSON.stringify([...flags])); } catch { /* Session only. */ }
  };
  function stop() {
    clearTimeout(speaking);
    if (line) { line.onended = null; line.pause(); line = null; }
  }
  function narrate([file, ...rest]) {
    if (!file || muted || !deadline || document.hidden) return;
    line = new Audio("data:audio/mpeg;base64," + clips[file]);
    line.onended = () => { speaking = setTimeout(() => narrate(rest), 340); };
    line.play().catch(() => { $("voice").textContent = "Replay audio"; });
  }
  $("voice").hidden = !Object.keys(clips).length;
  $("voice").onclick = () => {
    stop();
    muted = $("voice").textContent === "Leda on";
    $("voice").textContent = muted ? "Leda off" : "Leda on";
    if (deadline) narrate([current.file, ...current.options.map(o => o.file)]);
  };
  function view(name) {
    clearInterval(timer);
    stop();
    deadline = 0;
    generation++;
    for (const pane of ["stage", "menu", "end"]) $(pane).hidden = pane !== name;
  }
  function tick() {
    const left = Math.max(0, (deadline - Date.now()) / 1000);
    $("time").textContent = Math.ceil(left) + "s";
    $("bar").value = left;
    if (!left) reveal();
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop();
    if (deadline) tick();
  });
  function ask() {
    view("stage");
    current = packs[set][pos];
    $("place").textContent = "Set " + (set + 1) + " · " + (pos + 1) + " / " + packs[set].length;
    $("score").textContent = "Score " + score;
    $("question").textContent = current.question;
    $("feedback").textContent = "";
    $("pass").hidden = false;
    $("next").hidden = true;
    for (let i = current.options.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [current.options[i], current.options[j]] = [current.options[j], current.options[i]];
    }
    $("choices").replaceChildren(...current.options.map((option, i) => {
      const button = document.createElement("button");
      button.textContent = "ABC"[i] + "   " + option.text;
      button.onclick = () => reveal(i);
      return button;
    }));
    renderFlags();
    deadline = Date.now() + 15000;
    timer = setInterval(tick, 80);
    tick();
    narrate([current.file, ...current.options.map(o => o.file)]);
  }
  async function reveal(choice) {
    if (!deadline) return;
    const expired = Date.now() >= deadline;
    if (expired) choice = undefined;
    const token = generation;
    deadline = 0;
    clearInterval(timer);
    stop();
    $("pass").hidden = true;
    const buttons = [...$("choices").children];
    buttons.forEach(b => b.disabled = true);
    const hashes = await Promise.all(current.options.map(async option => {
      const bytes = new TextEncoder().encode(current.id + "|" + option.text);
      return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map(x => x.toString(16).padStart(2, "0")).join("");
    }));
    if (generation !== token) return;
    const index = hashes.indexOf(current.digest);
    buttons[index].className = "ok";
    if (choice === index) score++;
    else if (choice !== undefined) buttons[choice].className = "bad";
    $("feedback").textContent = (expired ? "Time’s up" : choice === index ? "Correct" : choice === undefined ? "Passed" : "Incorrect") +
      " · " + current.options[index].text + " · " + current.id;
    $("score").textContent = "Score " + score;
    $("next").textContent = pos + 1 === packs[set].length ? "Results" : "Next";
    $("next").hidden = false;
  }
  function start(i) { set = i; pos = score = 0; ask(); }
  $("next").onclick = () => {
    if (++pos < packs[set].length) return ask();
    view("end");
    $("summary").textContent = "Set " + (set + 1) + " · " + score + " / " + pos;
    $("more").hidden = set + 1 === packs.length;
  };
  $("quit").onclick = $("back").onclick = () => view("menu");
  $("pass").onclick = () => reveal();
  $("replay").onclick = () => start(set);
  $("more").onclick = () => start(set + 1);
  packs.forEach((pack, i) => {
    const b = document.createElement("button"), sub = document.createElement("small");
    b.textContent = "Set " + (i + 1);
    sub.textContent = pack.length + " questions";
    b.append(sub);
    b.onclick = () => start(i);
    $("sets").append(b);
  });
  renderFlags();
})();
