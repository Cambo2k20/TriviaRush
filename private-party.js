// Admission only. The existing party controller owns the seat and game.
window.createPrivateParty = function ({ getContext, admit, enter }) {
  const panel = document.getElementById("privateParty");
  const form = panel.querySelector("form");
  const field = form.elements.code;
  const status = panel.querySelector("[role=status]");
  const resume = form.querySelector('[value="resume"]');
  const account = panel.querySelector("[data-account]");
  const create = form.querySelector('[value="create"]');
  const controls = [...form.querySelectorAll("button[value], input")];
  let owner, generation = 0, requestId, saved;
  const available = () => {
    const { sdk, user, embedded } = getContext();
    if (!user?.id) return false;
    if (!embedded && !sdk) return true;
    // In Discord, codes are reached through a signed-in server lobby.
    return Boolean(sdk?.guildId && sdk.instanceId && !user.is_anonymous);
  };
  const eligible = () => {
    const { user } = getContext();
    return available() && !user.is_anonymous ? user.id : null;
  };
  const storageKey = id => "tr.private." + id;
  function busy(value) {
    for (const node of controls) node.disabled = value;
  }
  function reset() {
    generation++;
    owner = saved = requestId = null;
    field.value = status.textContent = "";
    busy(false);
    if (panel.open) panel.close();
  }
  function open(fromServer = false) {
    reset();
    panel.querySelector(".private-switch").hidden = !fromServer;
    owner = eligible();
    if (!available()) return;
    account.hidden = !!owner;
    for (const element of [...controls, form.querySelector("label")]) element.hidden = !owner;
    if (!owner) {
      panel.showModal();
      return;
    }
    try { saved = sessionStorage.getItem(storageKey(owner)); } catch {}
    resume.hidden = !saved;
    panel.showModal();
  }
  panel.addEventListener("cancel", reset);
  panel.querySelector("[data-close]").onclick = reset;
  account.onclick = () => {
    reset();
    document.getElementById("accountButton").click();
  };
  create.onclick = () => submit("create");
  resume.onclick = () => submit("resume");
  form.onsubmit = event => {
    event.preventDefault();
    void submit("join");
  };
  async function submit(action) {
    const code = action === "create" ? null : action === "resume" ? saved :
      field.value.toUpperCase().replace(/[\s-]/g,"");
    if (code !== null && !/^[A-F0-9]{12}$/.test(code)) {
      status.textContent = "Enter the 12 characters from your friend’s party.";
      field.focus();
      return;
    }
    if (!owner || eligible() !== owner || field.disabled) return;
    const ticket = ++generation;
    requestId ??= crypto.randomUUID();
    busy(true);
    status.textContent = "Opening private party…";
    try {
      const { data, error } = await admit({ p_request: requestId, p_code: code });
      if (ticket !== generation || owner !== eligible() || !panel.open) return;
      if (error) {
        status.textContent = error.code === "PT403" || error.code === "P0001"
          ? "Sign in and set a nickname first." : "Couldn’t connect. Check your sign-in and try again.";
        return;
      }
      if (!/^private:[0-9a-f-]{36}$/i.test(data?.scope) || !/^[0-9A-F]{12}$/.test(data?.code)) {
        status.textContent = data?.status === "slow" ? "Please wait a minute before trying again." :
          "Party unavailable. Check the code or ask for a new party.";
        if (action === "resume" && data?.status === "unavailable") resume.hidden = true;
        return;
      }
      try { sessionStorage.setItem(storageKey(owner),data.code); } catch {}
      reset();
      enter(data);
    } catch {
      if (ticket === generation) status.textContent = "Connection lost. Please try again.";
    } finally {
      if (ticket === generation) busy(false);
    }
  }
  return { open, reset, eligible, available };
};
