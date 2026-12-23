// Look up the same content-addressed files as the game. No speech API is involved.
const audioRoot = "https://triviarush.cameron-brown00.workers.dev/audio/leda/";
let playing;
async function clip(text) {
  const request = JSON.stringify({ ...voice, input: { text } });
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(request));
  return audioRoot + Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("") + ".mp3";
}
function stopAudio(message = "") {
  if (playing) {
    playing.onended = playing.onerror = null;
    playing.pause();
    playing.removeAttribute("src");
    playing.load();
    playing = null;
  }
  $("listen").innerHTML = safeIcon("listen") + "<span>Play Leda</span>";
  $("sound").textContent = message;
}
$("listen").onclick = async () => {
  if (playing) {
    stopAudio();
    return;
  }
  const player = (playing = new Audio());
  const row = current();
  const queue = [row[2], ...order.map((n) => row[n])];
  $("listen").innerHTML = safeIcon("stop") + "<span>Stop Leda</span>";
  const failed = () => {
    if (playing === player) stopAudio("Recording unavailable. Check your connection or try again later.");
  };
  player.onerror = failed;
  let i = 0;
  const next = async () => {
    if (playing !== player) return;
    if (i === queue.length) {
      stopAudio();
      return;
    }
    $("sound").textContent = i === 0 ? "Question" : "Choice " + "ABC"[i - 1];
    try {
      const url = await clip(queue[i++]);
      if (playing !== player) return;
      player.src = url;
      await player.play();
    } catch {
      failed();
    }
  };
  player.onended = next;
  await next();
};
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopAudio();
});
window.addEventListener("pagehide", () => stopAudio());
