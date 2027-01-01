import { useState, type SyntheticEvent } from "react";
import { Button } from "../../../ui/Button";
import { Dialog } from "../../../ui/Dialog";
import { Icon } from "../../../ui/Icon";

export type PollDraft = { question: string; answers: string[]; allowMulti: boolean; durationMinutes: number };

export function PollDialog({ open, onClose, onCreate }: { open: boolean; onClose: () => void; onCreate: (poll: PollDraft) => Promise<unknown> }) {
  const [question, setQuestion] = useState("");
  const [answers, setAnswers] = useState(["", ""]);
  const [allowMulti, setAllowMulti] = useState(false);
  const [durationMinutes, setDurationMinutes] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  const updateAnswer = (index: number, value: string) => setAnswers((items) => items.map((item, i) => (i === index ? value : item)));
  const addAnswer = () => setAnswers((items) => items.length < 10 ? [...items, ""] : items);
  const removeAnswer = (index: number) => setAnswers((items) => items.length > 2 ? items.filter((_, i) => i !== index) : items);
  const [error, setError] = useState("");
  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanQuestion = question.trim();
    const cleanAnswers = answers.map((answer) => answer.trim());
    if (!cleanQuestion || cleanAnswers.length < 2 || cleanAnswers.some((answer) => !answer)) return;
    setSubmitting(true);
    setError("");
    try {
      await onCreate({ question: cleanQuestion, answers: cleanAnswers, allowMulti, durationMinutes });
      setQuestion("");
      setAnswers(["", ""]);
      setAllowMulti(false);
      setDurationMinutes(0);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "couldn't create poll");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Create a poll" width={520}>
      <form className="poll-form" onSubmit={(event) => void submit(event)}>
        <label className="poll-field">
          <span>Question</span>
          <input autoFocus maxLength={300} value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Ask a question" required />
        </label>
        <fieldset className="poll-options">
          <legend>Answer options</legend>
          {answers.map((answer, index) => (
            <div className="poll-option-edit" key={index}>
              <input aria-label={`Answer ${index + 1}`} maxLength={100} value={answer} onChange={(event) => updateAnswer(index, event.target.value)} placeholder={`Option ${index + 1}`} required />
              {answers.length > 2 && <button type="button" aria-label={`Remove answer ${index + 1}`} onClick={() => removeAnswer(index)}><Icon name="x" size={16} /></button>}
            </div>
          ))}
          {answers.length < 10 && <button className="poll-add-option" type="button" onClick={addAnswer}><Icon name="plus" size={15} /> Add an option</button>}
        </fieldset>
        <label className="poll-field">
          <span>Poll duration</span>
          <select value={durationMinutes} onChange={(event) => setDurationMinutes(Number(event.target.value))}>
            <option value={0}>No time limit</option>
            <option value={60}>1 hour</option>
            <option value={1440}>1 day</option>
            <option value={4320}>3 days</option>
            <option value={10080}>1 week</option>
          </select>
        </label>
        <label className="poll-multi-choice">
          <input type="checkbox" checked={allowMulti} onChange={(event) => setAllowMulti(event.target.checked)} />
          <span>Allow multiple answers</span>
        </label>
        {error && <p className="poll-error" role="alert">{error}</p>}
        <div className="poll-form-actions">
          <Button onClick={onClose} disabled={submitting}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={submitting || !question.trim() || answers.some((answer) => !answer.trim())}>{submitting ? "Creating…" : "Create poll"}</Button>
        </div>
      </form>
    </Dialog>
  );
}
