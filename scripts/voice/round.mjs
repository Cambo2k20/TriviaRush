import { randomInt, randomUUID } from "node:crypto";
import { cards as demo, recording } from "./pack.mjs";

const iso = ms => new Date(ms).toISOString();

// A private in-memory substitute for the four Solo RPCs. No player accounts or writes.
export function createTrial(now = Date.now, cards = demo) {
  const runs = new Map();

  function deal(run, time) {
    const card = cards[run.stats.questions_answered];
    if (!run.question) {
      const answers = [...card.choices];
      for (let i = answers.length - 1; i; --i) {
        const j = randomInt(i + 1);
        [answers[i], answers[j]] = [answers[j], answers[i]];
      }
      run.shown = time;
      run.question = {
        position: run.stats.questions_answered + 1,
        category_id: card.category.id, category_label: card.category.label, difficulty: card.difficulty,
        question: card.question, answers,
        recordings: card.category.voice === "browser" ? [] : [card.question, ...answers].map(text => recording(text).file)
      };
    }
    return run.question;
  }

  return (method, params = {}) => {
    const time = now();
    const server_now = iso(time);
    for (const [id, run] of runs) if (time > run.end + 60000) runs.delete(id);
    if (method === "get_question_categories") {
      const categories = new Map(cards.map(({ category }) => [category.id, category]));
      return [...categories.values()].map(c => ({
        category_id: c.id, label: c.label, icon_key: c.icon_key, color: c.color,
        question_count: Object.values(c.target).reduce((a, b) => a + b, 0)
      }));
    }
    if (method === "start_solo_game") {
      if (runs.size >= 100) throw new Error("Too many trials");
      const id = randomUUID();
      const duration = params.duration === 60 ? 60 : 120;
      const run = {
        end: time + 1000 * duration, next: time, duration,
        stats: { score: 0, questions_answered: 0, correct_answers: 0, streak: 0, best_streak: 0 }
      };
      runs.set(id, run);
      return { run_id: id, duration_seconds: duration, ends_at: iso(run.end), server_now,
        ...run.stats, question: deal(run, time) };
    }
    const run = runs.get(params.p_run_id);
    const done = !run || time >= run.end || run.stats.questions_answered === cards.length;
    if (method === "get_game_recovery") {
      return { server_now, solo: done ? null : { ...run.stats, run_id: params.p_run_id, category_id: cards === demo ? "mixed" : cards[0].category.id,
        duration_seconds: run.duration, ends_at: iso(run.end) } };
    }
    if (!run) return { status: "expired", server_now };
    const stats = run.stats;
    if (method === "submit_solo_answer" && run.last && run.last.id === params.p_request_id &&
        run.last.position === params.p_position) return run.last.result;
    if (done) return { status: "completed", ...stats, server_now };
    if (method === "get_current_solo_question") {
      if (time < run.next) return { status: "waiting", server_now, available_at: iso(run.next) };
      return { status: "active", server_now, ...stats, question: deal(run, time) };
    }

    const { p_selected_index: pick, p_request_id: id, p_position: position } = params;
    if (method !== "submit_solo_answer" || !run.question || position !== run.question.position ||
        ![0, 1, 2, null].includes(pick) || typeof id !== "string" || !id) throw new Error("Invalid turn");
    const correct_answer = cards[stats.questions_answered].correct;
    const is_correct = run.question.answers[pick] === correct_answer;
    const speed = Math.max(0, 100 - Math.floor((time - run.shown) / 60));
    const multiplier = Math.min(3, 1 + Math.floor(stats.streak / 3) * 0.5);
    const points_awarded = is_correct ? Math.round((100 + speed) * multiplier) : 0;
    stats.streak = is_correct ? stats.streak + 1 : 0;
    stats.best_streak = Math.max(stats.best_streak, stats.streak);
    stats.score += points_awarded;
    stats.correct_answers += Number(is_correct);
    stats.questions_answered++;
    run.question = null;
    run.next = time + (is_correct ? 850 : 1500);
    const result = { ...stats, server_now, is_correct, correct_answer, points_awarded, next_question_at: iso(run.next) };
    run.last = { id, position, result };
    return result;
  };
}
