const reasons = { duplicate: "Possible duplicate", incorrect: "Incorrect answer", difficulty: "Difficulty issue" };
const reviewKey = "triviarush.studio.reviews.v1";
const reviews = new Map();
const checks = new Map();
let editing;
for (const [id, title] of Object.entries(reasons)) {
  const label = elem("label", "check"),
    input = elem("input");
  input.type = "checkbox";
  input.value = id;
  label.append(input, title);
  $("issues").append(label);
  checks.set(id, input);
}
function readReviews() {
  try {
    const stored = JSON.parse(localStorage.getItem(reviewKey) || "[]");
    for (const [id, review] of stored) {
      if (
        typeof id !== "string" ||
        typeof review.note !== "string" ||
        !Array.isArray(review.flags) ||
        !review.flags.every((k) => Object.hasOwn(reasons, k))
      )
        throw Error("Invalid review");
      reviews.set(id, review);
    }
  } catch {
    $("privacy").textContent =
      "Browser storage is unavailable or unreadable. Export reviews before closing this window.";
    return false;
  }
  return true;
}
const persistent = mode !== "snapshot" && readReviews();
function matchesReview(id, filter) {
  if (!filter) return true;
  const review = reviews.get(id);
  if (filter === "notes") return !!review?.note;
  return filter === "flagged" ? !!review?.flags.length : review?.flags.includes(filter);
}
function displayReview(id) {
  const review = reviews.get(id);
  $("review").classList.toggle("marked", !!review);
  $("review").querySelector("span").textContent = review
    ? review.flags.length
      ? "Flagged · " + review.flags.length
      : "Edit note"
    : "Flag or note";
}
$("review").onclick = () => {
  stopAudio();
  const q = current();
  editing = q[6];
  const review = reviews.get(editing);
  $("reviewPrompt").textContent = q[2];
  for (const [id, box] of checks) box.checked = !!review?.flags.includes(id);
  $("note").value = review?.note || "";
  $("reviewError").textContent = "";
  $("editor").showModal();
};
$("clear").onclick = () => {
  for (const box of checks.values()) box.checked = false;
  $("note").value = "";
};
$("save").onclick = () => {
  const flags = [...checks.keys()].filter((key) => checks.get(key).checked);
  const note = $("note").value.trim();
  if (note || flags.length) reviews.set(editing, { flags, note });
  else reviews.delete(editing);
  try {
    if (!persistent) throw Error("Storage unavailable");
    localStorage.setItem(reviewKey, JSON.stringify([...reviews]));
  } catch {
    $("reviewError").textContent =
      "Kept for this session only. Close this window and export with private reviews to keep a copy.";
    filter(editing);
    return;
  }
  $("editor").close();
  filter(editing);
};
