(() => {
  "use strict";
  const audio = window.TriviaRushAudio;
  const dialog = document.querySelector("#soundDialog");
  if (!audio || !dialog) return;
  const host = document.querySelector("#hostToggle");
  const rows = [...dialog.querySelectorAll("[data-channel]")].map(row => ({
    channel: row.dataset.channel, input: row.querySelector("input"),
    output: row.querySelector("output"), toggle: row.querySelector("button")
  }));
  const loungeButtons = document.querySelectorAll("[data-solo-music], [data-lounge]");
  const options = dialog.querySelector("#ledaOptions");
  const content = dialog.querySelector("#ledaContent");
  const speed = dialog.querySelector("#ledaSpeed");

  // The page and voice host can update separately during a deployment.
  options?.addEventListener("change", () => {
    window.TriviaRushVoice?.configure?.(content.value, Number(speed.value));
  });
  dialog.querySelector("#replayLeda")?.addEventListener("click", () => {
    dialog.close();
    window.TriviaRushVoice?.replay?.();
  });

  function render() {
    const narration = options && window.TriviaRushVoice?.settings?.();
    if (options) options.hidden = !narration;
    if (narration) {
      content.value = narration.content;
      speed.value = String(narration.rate);
    }
    for (const { channel, toggle, input, output } of rows) {
      const on = audio.enabled[channel], value = on ? audio.level[channel] : 0;
      input.value = value;
      input.style.setProperty("--fill", value + "%");
      output.value = value + "%";
      input.setAttribute("aria-valuetext", on ? value + "%" : "Muted");
      toggle.textContent = on ? "On" : "Off";
      toggle.setAttribute("aria-pressed", String(on));
    }
    const lounge = audio.lounge();
    for (const button of loungeButtons) {
      button.setAttribute("aria-pressed", String(lounge));
      button.title = !audio.enabled.music ? "Turn on Music and Lounge" :
        lounge ? "Turn off Lounge music" : "Turn on Lounge music";
      const state = button.querySelector("[data-lounge-state]");
      if (state) state.textContent = lounge ? "On" : "Off";
      else button.textContent = lounge ? "♫ Lounge on" : "♫ Lounge off";
    }
  }

  function adjust(channel, on, level) {
    audio.setChannel(channel, on, level);
    if (channel === "voice" && on !== (host.getAttribute("aria-pressed") === "true")) host.click();
    render();
  }

  for (const { channel, input, toggle } of rows) {
    toggle.addEventListener("click", () => adjust(channel, !audio.enabled[channel]));
    input.addEventListener("input", () => adjust(channel, input.valueAsNumber > 0, input.valueAsNumber || undefined));
    const sample = () => {
      if (channel === "effects" && audio.enabled.effects) audio.cue("lock", .7);
    };
    input.addEventListener("change", sample);
    toggle.addEventListener("click", sample);
  }

  for (const button of loungeButtons) {
    button.addEventListener("click", () => { audio.toggleLounge(); render(); });
  }
  for (const trigger of document.querySelectorAll("[data-audio-settings]")) {
    trigger.addEventListener("click", () => {
      if (dialog.open) return;
      render();
      dialog.showModal();
    });
  }
  dialog.addEventListener("click", event => {
    if (event.target === dialog) dialog.close();
  });
  render();
})();
