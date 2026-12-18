"use strict";

// Match the entire answer before interpreting a bare number as a slot.
// Retain signs, decimal points and symbols that distinguish numeric answers.
window.matchTriviaVoiceAnswer = function matchVoiceAnswer(transcript, answers) {
  const clean = value => value.normalize("NFKC").toLowerCase().trim()
    .replace(/[’']/g, "").replace(/(\S)[.,!?]+$/u, "$1").replace(/\s+/g, " ");
  const heard = clean(transcript);
  if (!heard) return null;
  const options = answers.map(clean);
  const matches = options.flatMap((text, i) => text === heard ? [i] : []);
  if (matches.length) return matches.length === 1 ? matches[0] : null;

  const positions = [["1","one","first","a"], ["2","two","second","b"], ["3","three","third","c"]];
  const command = /^(?:option|answer|number) (.+)$/.exec(heard);
  const slot = positions.findIndex(words => words.includes(command?.[1] || heard));
  if (slot < 0) return null;
  if (!command) {
    // "3" may be the transcript for an option labelled "Three".
    const [digit, word] = positions[slot];
    if (heard === digit || heard === word) {
      const numeric = options.indexOf(heard === digit ? word : digit);
      if (numeric >= 0) return numeric;
    }
    if (heard === "a") return null; // Avoid submitting an article by mistake.
  }
  return slot;
};
