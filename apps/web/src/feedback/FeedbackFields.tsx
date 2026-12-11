import { FEEDBACK_LIMITS, type FeedbackForm } from "@afd/economy";
import "./feedback.css";

export interface FeedbackValues {
  category: string;
  message: string;
  rating: number | null;
  answers: string[];
}

/** Os campos do formulário: os mesmos no jogo e na prévia do painel. */
export function FeedbackFields({
  form,
  values,
  onChange,
}: {
  form: FeedbackForm;
  values: FeedbackValues;
  onChange: (next: FeedbackValues) => void;
}) {
  const set = (patch: Partial<FeedbackValues>) => onChange({ ...values, ...patch });
  return (
    <>
      <div className="fdb__chips" role="radiogroup" aria-label="Assunto">
        {form.categories.map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={values.category === c}
            className={`fdb__chip${values.category === c ? " is-on" : ""}`}
            data-sfx="select"
            onClick={() => set({ category: c })}
          >
            {c}
          </button>
        ))}
      </div>
      <label className="fdb__field">
        <span className="fdb__label">{form.messageLabel}</span>
        <textarea
          className="fdb__input fdb__input--area"
          value={values.message}
          maxLength={FEEDBACK_LIMITS.message}
          onChange={(e) => set({ message: e.target.value })}
        />
        <span className="fdb__count">
          {values.message.length}/{FEEDBACK_LIMITS.message}
        </span>
      </label>
      {form.questions.map((q, i) => (
        <label className="fdb__field" key={`${i}:${q}`}>
          <span className="fdb__label">{q} · opcional</span>
          <input
            className="fdb__input"
            value={values.answers[i] ?? ""}
            maxLength={FEEDBACK_LIMITS.answer}
            onChange={(e) => {
              const answers = form.questions.map((_, k) => values.answers[k] ?? "");
              answers[i] = e.target.value;
              set({ answers });
            }}
          />
        </label>
      ))}
      {form.ratingEnabled ? (
        <div className="fdb__field">
          <span className="fdb__label">{form.ratingLabel} · opcional</span>
          <div className="fdb__rating" role="radiogroup" aria-label={form.ratingLabel}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={values.rating === n}
                className={`fdb__star${values.rating !== null && n <= values.rating ? " is-on" : ""}`}
                data-sfx="select"
                onClick={() => set({ rating: values.rating === n ? null : n })}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </>
  );
}
