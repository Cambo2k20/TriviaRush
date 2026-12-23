const repo = "Cambo2k20/TriviaRush";
const cacheKey = "triviarush.studio.bank.v1";
const isRevision = (sha) => typeof sha === "string" && /^[a-f0-9]{40}$/.test(sha);
async function fetchJSON(url, signal) {
  const response = await fetch(url, {
    signal,
    credentials: "omit",
    cache: "no-store",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw Error("Could not read the question bank");
  return response.json();
}
async function restore() {
  try {
    const cached = JSON.parse(localStorage.getItem(cacheKey));
    // Never let another version of Studio override a newer embedded bank.
    if (cached?.base !== payload.revision || !isRevision(cached.revision)) return;
    const bank = await readBank((file) => cached.files[file]);
    setBank(bank);
    revision = cached.revision;
  } catch {
    /* The embedded copy works without browser storage. */
  }
}
async function refresh() {
  $("refresh").disabled = true;
  $("sync").textContent = "Checking GitHub…";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const {
      object: { sha },
    } = await fetchJSON("https://api.github.com/repos/" + repo + "/git/ref/heads/main", controller.signal);
    if (!isRevision(sha)) throw Error("Invalid revision");
    let cached = true;
    if (sha !== revision) {
      const files = {};
      const bank = await readBank(async (file) => {
        const url = "https://raw.githubusercontent.com/" + repo + "/" + sha + "/data/" + file;
        files[file] = await fetchJSON(url, controller.signal);
        return files[file];
      });
      setBank(bank);
      revision = sha;
      try {
        localStorage.setItem(cacheKey, JSON.stringify({ base: payload.revision, revision, files }));
      } catch {
        cached = false;
      }
    }
    $("sync").textContent = "GitHub · " + revision.slice(0, 7) + (cached ? " · Up to date" : " · Session only");
  } catch {
    controller.abort();
    $("sync").textContent = "Update failed · Using " + revision.slice(0, 7);
  } finally {
    clearTimeout(timer);
    $("refresh").disabled = false;
  }
}
async function startStudio() {
  setBank(payload.bank);
  if (mode === "github") {
    $("refresh").disabled = true;
    await restore();
    $("refresh").onclick = refresh;
    await refresh();
  } else {
    $("refresh").hidden = true;
    $("sync").textContent = mode === "snapshot" ? "Offline selection" : "Local data";
    if (mode === "snapshot") {
      $("review").hidden =
        $("reviews").parentElement.hidden =
        $("listen").hidden =
        $("withNotes").parentElement.hidden =
          true;
      $("export").title = "Export this selection";
    }
  }
}
startStudio();
