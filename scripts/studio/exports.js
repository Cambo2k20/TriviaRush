function exportTable(rows, includeReviews) {
  const header = [
    "ID",
    "Category",
    "Difficulty",
    "Question",
    "Correct answer",
    "Incorrect answer 1",
    "Incorrect answer 2",
    "Added",
    "Verified",
    "Source",
    "Source URL",
  ];
  if (includeReviews) header.push("Review flags", "Private note");
  return [
    header,
    ...rows.map(([cat, level, prompt, answer, other, last, id, added, verified, source, url]) => {
      const cells = [id, cat, label(level), prompt, answer, other, last, added, verified, source, url];
      if (includeReviews) {
        const review = reviews.get(id);
        cells.push(review?.flags.map((k) => reasons[k]).join(", ") || "", review?.note || "");
      }
      return cells;
    }),
  ];
}
function csv(table) {
  const quote = (value) => {
    // Quoting alone does not prevent spreadsheet formula evaluation.
    const start = /^[\t\r\n]|^\s*[=+@\-＝＋＠－]/u.test(value) ? "'" : "";
    return '"' + start + value.replaceAll('"', '""') + '"';
  };
  return "\ufeff" + table.map((row) => row.map(quote).join(",")).join("\r\n") + "\r\n";
}
function workbook(table) {
  const sheet = XLSX.utils.aoa_to_sheet(table);
  sheet["!cols"] = [24, 29, 13, 78, 28, 28, 28, 15, 15, 45, 58, 32, 55]
    .slice(0, table[0].length)
    .map((wch) => ({ wch }));
  sheet["!autofilter"] = { ref: sheet["!ref"] };
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "Questions");
  return XLSX.write(book, { bookType: "xlsx", type: "array", compression: true });
}
function snapshot(rows) {
  const names = new Set(rows.map((r) => r[0]));
  const bank = {
    qs: rows,
    cats: cats.filter((c) => names.has(c[0])),
    newids: rows.map((r) => r[6]).filter((id) => added.has(id)),
  };
  const data = JSON.stringify({ bank, icons, mode: "snapshot", revision }).replace(/</g, "\\u003c");
  if (!template.includes(rawPayload)) throw Error("Missing snapshot template");
  return template.replace(rawPayload, () => data);
}
function downloadFile(content, filename, type) {
  const a = elem("a");
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
let selection;
$("export").onclick = () => {
  stopAudio();
  selection = matches.map((i) => qs[i]);
  $("exportCount").textContent =
    "Export " +
    fmt(selection.length) +
    (selection.length === 1 ? " question" : " questions") +
    " matching the current filters.";
  $("withNotes").checked = false;
  $("exportError").textContent = "";
  $("download").showModal();
};
for (const kind of ["xlsx", "csv", "html"]) {
  $(kind).onclick = () => {
    try {
      if (kind === "html")
        downloadFile(snapshot(selection), "TriviaRush-Studio-Offline.html", "text/html;charset=utf-8");
      else {
        const table = exportTable(selection, $("withNotes").checked);
        if (kind === "csv") downloadFile(csv(table), "TriviaRush-Questions.csv", "text/csv;charset=utf-8");
        else
          downloadFile(
            workbook(table),
            "TriviaRush-Questions.xlsx",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          );
      }
      $("download").close();
    } catch {
      $("exportError").textContent = "Export failed. Try another format or a smaller selection.";
    }
  };
}
