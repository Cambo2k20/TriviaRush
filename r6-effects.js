// Original mono effects. All times in the recipes are milliseconds.
// Target RMS is before the existing Effects bus. Peak limiting is per clip.
const rows = [
  // Event, display name, duration, RMS, A, B
  ["estimate.question", "Question arrival", 205, .056, "Flip card", "Glass ripple"],
  ["estimate.move", "Slider movement", 45, .037, "Felt notch", "Crystal bead"],
  ["estimate.lock", "Estimate locked", 154, .069, "Brass latch", "Magnetic seal"],
  ["estimate.peer", "Another player locks", 85, .036, "Desk tap", "Distant drop"],
  ["estimate.tick", "Final countdown", 92, .034, "Watch escapement", "Soft pulse"],
  ["estimate.guesses", "Estimates appear", 319, .047, "Three pegs", "Bubble trail"],
  ["estimate.truth", "Answer reveal", 435, .072, "Stamp & ring", "Glass sweep"],
  ["estimate.closest", "Closest guess", 396, .062, "Double tap", "Bright lift"],
  ["estimate.bullseye", "Bullseye", 540, .068, "Target bell", "Starburst"],
  ["estimate.exact", "Exact answer", 699, .068, "Centre strike", "Diamond flash"],
  ["estimate.wild", "Way off", 400, .047, "Loose spring", "Squeaky slide"],
  ["estimate.score", "Score count-up", 338, .044, "Counter wheel", "Rising beads"],
  ["estimate.rank", "Leaderboard move", 222, .043, "Page flick", "Quick glide"],
  ["estimate.win", "Victory", 872, .069, "Prize bell", "Spotlight"],
  ["estimate.shared", "Shared victory", 889, .069, "Twin bells", "Two comets"],
  ["estimate.rematch", "Rematch", 292, .052, "Rewind & snap", "Fresh spin"],
  ["reward.purchase", "Shop purchase", 347, .062, "Coin tray", "Till sparkle"],
  ["reward.equip", "Cosmetic equipped", 180, .056, "Clasp", "Silk snap"],
  ["reward.achievement", "Achievement unlocked", 635, .066, "Medal drop", "Ribbon burst"],
  ["reward.portrait", "New profile picture", 369, .054, "Shutter", "Instant print"],
  ["reward.rare", "Rare item", 514, .060, "Velvet case", "Blue glint"],
  ["reward.legendary", "Legendary item", 947, .068, "Vault opens", "Crown of light"],
  ["reward.entrance", "Lobby entrance", 415, .044, "Curtain swish", "Portal pop"],
  ["reward.correct", "Correct celebration", 361, .058, "Confetti snap", "Shooting star"],
  ["reward.victory", "Victory celebration", 919, .065, "Trophy spin", "Firework bloom"]
];

// Both takes use the lower attainable RMS from a peak-capped render.
const ceiling = {
  "estimate.lock": .049, "estimate.truth": .052, "estimate.win": .043, "estimate.shared": .060,
  "reward.equip": .046, "reward.portrait": .038, "reward.correct": .045, "reward.victory": .041
};
export const library = rows.map(([id, name, ms, rms, A, B]) => ({ id, name, ms, rms: ceiling[id] ?? rms, A, B }));
export const byId = new Map(library.map(entry => [entry.id, entry]));
export const firstListen = ["estimate.move", "estimate.lock", "estimate.truth", "estimate.bullseye",
  "reward.purchase", "reward.equip", "reward.legendary"];
const suggestedB = new Set(["estimate.question", "estimate.guesses", "estimate.bullseye", "estimate.exact",
  "estimate.rank", "reward.rare", "reward.legendary", "reward.correct", "reward.victory"]);
export const suggestedTake = id => suggestedB.has(id) ? "B" : "A";

const tau = Math.PI * 2;
export const sampleRate = 24000;
export function renderEffect(id, take = "A", position = .5) {
  const meta = byId.get(id);
  if (!meta || !["A", "B"].includes(take)) throw new RangeError("Unknown sound");
  const data = new Float32Array(meta.ms * sampleRate / 1000);
  const glass = take === "B";
  let seed = 1 + rows.findIndex(row => row[0] === id) * 314159 + Number(glass) * 13217;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2147483648 - 1;
  };

  // Short damped resonances and glides. Integrate the instantaneous frequency
  // to avoid a phase jump at the end of a sweep.
  function partial(at, hz, length, level, to = hz, decay = 5, attack = 1.8, wobble = 0) {
    const start = Math.round(at * 24), size = Math.round(length * 24);
    let phase = 0;
    for (let i = 0; i < size && i + start < data.length; i++) {
      const t = i / size;
      const env = Math.min(1, i / (24 * attack)) * Math.exp(-decay * t) * Math.min(1, (1 - t) * 9);
      const f = to + (hz - to) * (1 - t) ** 3 + wobble * Math.sin(tau * t * 3.7) * (1 - t);
      phase += tau * f / sampleRate;
      data[start + i] += Math.sin(phase) * env * level;
    }
  }

  // A swept band of air for cloth, small mechanical impacts and bright tails.
  function air(at, length, level, low, high, lift = false) {
    const start = Math.round(at * 24), size = Math.round(length * 24);
    let a = 0, b = 0;
    for (let i = 0; i < size && i + start < data.length; i++) {
      const t = i / size, freq = low + (high - low) * t;
      const k = 1 - Math.exp(-tau * freq / sampleRate);
      a += (random() - a) * k;
      b += (a - b) * k * .37;
      const env = lift ? Math.sin(Math.PI * t) ** 2 : Math.min(1, i / 17) * Math.exp(-6 * t);
      data[start + i] += (a - b) * env * level;
    }
  }

  function peg(at, hz, level = 1, length = 70) {
    partial(at, hz * 1.13, length, level, hz, 5.8, .65);
    partial(at, hz * 2.74, length * .58, .28 * level, hz * 2.59, 5, .4);
    air(at, 21, level * .91, 4700, 800);
  }
  function bell(at, hz, length, level = 1) {
    const overtones = glass ? [[1, 1], [2.01, .28], [3.97, .14], [5.3, .06]]
      : [[1, 1], [1.496, .22], [2.72, .18], [4.15, .06]];
    for (const [i, [ratio, weight]] of overtones.entries()) {
      partial(at, hz * ratio, length / (1 + i * .32), level * weight, hz * ratio, 4.35,
        glass ? 4 : 1.6);
    }
    partial(at + 2, hz * 1.006, length * .95, .27 * level);
    air(at, 36, level * .51, 5300, 1200);
  }
  const drop = (at, hz, length, amp = 1) => partial(at, hz * .55, length, amp, hz, 4.8, 2.2);
  const thud = (at, amp = 1) => partial(at, 242, 156, amp, 118, 5, 1.7);
  function glitter(at, count, span, level) {
    for (let i = 0; i < count; i++) {
      const n = i / count;
      const hz = [1320, 1760, 2200, 2640][Math.floor((random() + 1) * 2)];
      partial(at + span * n, hz * (1 + random() * .006), 129, level * (1 - n * .68), hz, 5, 4);
    }
  }

  switch (id) {
    case "estimate.question":
      if (glass) { drop(0, 682, 102); bell(53, 880, 150, .59); }
      else { air(0, 92, .8, 600, 4200, true); peg(7, 354); peg(72, 488, .87, 118); }
      break;
    case "estimate.move": {
      // The only input is the local thumb position, never closeness to an answer.
      const p = Number.isFinite(position) ? Math.min(1, Math.max(0, position)) : .5;
      const f = (glass ? 720 : 440) * (1 + .54 * p);
      if (glass) { drop(0, f, 43); partial(0, 2 * f, 29, .19); }
      else { peg(0, f, 1, 43); air(3, 23, .6, 2100, 610); }
      break;
    }
    case "estimate.lock":
      if (glass) { partial(0, 1030, 66, .68, 440); drop(42, 550, 108); peg(40, 249, .71); }
      else {
        air(0, 47, 1.45, 5430, 1530); peg(0, 798, .5, 34);
        air(8, 45, 1.1, 950, 4200, true); peg(29, 1482, .24, 25);
        peg(42, 364, .77, 86); air(41, 60, 1.3, 4100, 1910);
        partial(43, 178, 109, .56, 144); partial(45, 789, 100, .22);
      }
      break;
    case "estimate.peer":
      if (glass) drop(0, 712, 85);
      else peg(0, 384, 1, 76);
      break;
    case "estimate.tick":
      if (glass) partial(0, 526, 91, 1, 479, 4.7, 5);
      else { air(0, 38, 1, 3250, 850); peg(2, 622, .59, 78); peg(20, 443, .31, 62); }
      break;
    case "estimate.guesses":
      for (const [i, at] of [0, 96, 188].entries()) {
        if (glass) drop(at, 558 + i * 150, 126, 1 - i * .08);
        else peg(at, 358 + i * 82, 1 - i * .07, 111);
      }
      break;
    case "estimate.truth":
      if (glass) {
        partial(0, 317, 138, .48, 898, 1.6, 75);
        air(0, 155, 1, 700, 4000, true); bell(95, 880, 338);
        bell(105, 440, 310, .75);
      } else {
        thud(0); peg(0, 291, .82, 130); air(1, 120, .98, 3800, 490);
        bell(42, 659.25, 390, .82); bell(46, 329.63, 382, .6);
      }
      break;
    case "estimate.closest":
      if (glass) { drop(0, 720, 132); bell(74, 987.77, 320); }
      else { peg(0, 553, .79, 110); bell(91, 830.61, 302); }
      break;
    case "estimate.bullseye":
    case "estimate.exact": {
      const exact = id === "estimate.exact";
      if (glass) { air(0, 120, .86, 3500, 1250); glitter(55, 6, 253, .36); }
      else { peg(0, 459, .83, 144); thud(2, .53); }
      bell(glass ? 3 : 34, glass ? 880 : 659.25, 409, .9);
      bell(glass ? 72 : 106, glass ? 1320 : 987.77, 430, .71);
      if (exact) { bell(223, 1318.51, 475, .72); glitter(255, 5, 222, .18); }
      break;
    }
    case "estimate.wild":
      if (glass) {
        partial(0, 759, 302, .87, 204, 2.2, 9, 44);
        drop(279, 289, 119, .74);
      } else {
        peg(0, 314, .66); partial(8, 516, 323, 1, 167, 2.85, 2, 81);
        partial(11, 1026, 202, .19, 379, 4, 2, 134); peg(299, 260, .63, 91);
      }
      break;
    case "estimate.score":
      for (const [i, at] of [0, 83, 150, 205].entries()) {
        if (glass) drop(at, 627 + 121 * i, i === 3 ? 129 : 66);
        else peg(at, 417 + 62 * i, .75 + i * .08, i === 3 ? 129 : 61);
      }
      break;
    case "estimate.rank":
      if (glass) partial(0, 350, 220, .9, 812, 3.8, 27);
      else { air(0, 156, 1.4, 540, 3800, true); peg(118, 511, .53, 98); }
      break;
    case "estimate.win":
    case "estimate.shared": {
      const both = id === "estimate.shared";
      if (glass) {
        air(0, 198, .91, 430, 3980, true); drop(7, 845, 166, .67);
        glitter(151, 10, 402, .25);
      } else { thud(0); peg(14, 332); peg(78, 480, .61); }
      bell(126, glass ? 659.25 : 440, 672);
      bell(both ? 285 : 133, glass ? 987.77 : 659.25, 595, .76);
      bell(both ? 290 : 147, glass ? 1318.51 : 880, 575, .43);
      break;
    }
    case "estimate.rematch":
      if (glass) { partial(0, 700, 132, .7, 304); drop(112, 884, 180); }
      else { air(0, 170, 1, 4953, 701, true); peg(70, 624, .64); peg(160, 411, .8, 125); }
      break;
    case "reward.purchase":
      if (glass) { drop(0, 788, 130); bell(68, 1174.66, 275); glitter(102, 4, 116, .21); }
      else { bell(0, 1088, 214); bell(60, 1371, 211, .76); peg(131, 380, .83, 194); peg(197, 498, .3); }
      break;
    case "reward.equip":
      if (glass) { air(0, 113, 1.5, 502, 4240, true); drop(65, 812, 114); }
      else { peg(0, 391, .66); peg(55, 708, 1, 122); air(52, 61, .9, 4540, 918); }
      break;
    case "reward.achievement":
      if (glass) { air(0, 170, 1.5, 441, 3770, true); glitter(88, 9, 321, .35); }
      else { bell(0, 550, 241); peg(98, 267, .77, 155); }
      bell(133, glass ? 1108.73 : 830.61, 501); bell(140, 554.37, 452, .58);
      break;
    case "reward.portrait":
      if (glass) { air(0, 238, 1.35, 3800, 950, true); drop(135, 768, 219, .78); }
      else {
        for (const [i, at] of [0, 19, 93, 130].entries()) {
          air(at, 78, 1.3, 5900, 1111); peg(at, i % 2 ? 388 : 605, .61);
        }
        bell(146, 880, 219, .38);
      }
      break;
    case "reward.rare":
      if (glass) { drop(0, 864, 144); glitter(69, 7, 228, .36); }
      else { peg(0, 358); air(5, 151, 1.23, 1200, 3730, true); }
      bell(88, glass ? 1174.66 : 739.99, 424); bell(95, 493.88, 377, .58);
      break;
    case "reward.legendary":
      if (glass) {
        drop(0, 385, 165, .62); bell(65, 1320, 283, .29);
        air(15, 335, .73, 530, 3900, true); glitter(114, 19, 747, .39);
        bell(347, 1760, 416, .33); bell(473, 2200, 460, .21);
      } else {
        peg(0, 284, .96, 155); peg(63, 490, .65); thud(152, .88);
        air(5, 246, 1.2, 670, 2900, true); glitter(261, 6, 232, .17);
      }
      bell(187, glass ? 440 : 329.63, 756);
      bell(215, glass ? 659.25 : 493.88, 677, .74);
      bell(262, glass ? 880 : 987.77, 678, .46);
      break;
    case "reward.entrance":
      air(0, 302, 1.07, glass ? 4121 : 740, glass ? 950 : 3310, true);
      if (glass) drop(188, 657, 226, .64);
      else { peg(75, 416, .36); peg(209, 584, .6, 187); }
      break;
    case "reward.correct":
      if (glass) { drop(0, 903, 162); glitter(38, 4, 151, .31); }
      else { air(0, 76, 1.45, 5100, 1103); peg(0, 552, .76, 113); }
      bell(61, glass ? 1108.73 : 830.61, 298, .83);
      break;
    case "reward.victory":
      if (glass) {
        partial(0, 436, 238, .5, 1270, 1.8, 106); air(192, 388, 1.49, 5412, 696);
        glitter(217, 17, 561, .38);
      } else {
        for (const [i, at] of [0, 96, 162, 208].entries()) peg(at, 385 + 102 * i, .78);
        thud(237, .86);
      }
      bell(232, glass ? 880 : 440, 682); bell(256, 659.25, 642, .79);
      bell(294, glass ? 1320 : 1108.73, 616, .36);
      break;
  }

  let power = 0, peak = 0;
  for (let i = 0; i < data.length; i++) {
    data[i] *= Math.min(1, (data.length - 1 - i) / 120);
    power += data[i] ** 2;
    peak = Math.max(peak, Math.abs(data[i]));
  }
  const gain = Math.min(meta.rms / Math.sqrt(power / data.length), .35 / peak);
  for (let i = 0; i < data.length; i++) data[i] *= gain;
  return data;
}
