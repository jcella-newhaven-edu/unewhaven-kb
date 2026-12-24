"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { HandThumbDownIcon, HandThumbUpIcon } from "@heroicons/react/20/solid";
import { submitArticleFeedback } from "@/app/articles/feedback-actions";
import { feedbackReasons, type ArticleFeedbackResult, type FeedbackReason } from "@/lib/article-feedback";

type Step = "ask" | "reasons" | "done";

const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";
const button = `inline-flex min-h-10 items-center gap-1.5 rounded-[0.625rem] border border-kb-line bg-background px-3.5 text-[0.8125rem] font-[650] text-kb-heading hover:border-link hover:bg-kb-hover disabled:cursor-not-allowed disabled:opacity-60 motion-safe:transition-colors ${focusRing}`;

const thanks = {
  helpful: "Thank you for your feedback.",
  notHelpful: "Thank you. Your feedback helps us improve this article.",
  duplicate: "You already answered for this article today. Thank you.",
};
const failed = "Your answer couldn’t be sent. Try again.";

/**
 * "Was this article helpful?" under an article. The page around it is cached, so this sends the
 * answer with a server action and keeps everything else in the browser. A "No" offers fixed
 * reasons only: there is no text box, so nobody pastes a password or student details here.
 */
export default function ArticleFeedback({ slug, className = "" }: { slug: string; className?: string }) {
  const id = useId();
  const headingId = `${id}-heading`;
  const [step, setStep] = useState<Step>("ask");
  const [reason, setReason] = useState<FeedbackReason | null>(null);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState("");
  const reasonsRef = useRef<HTMLFieldSetElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const movedFocus = useRef(false);

  // Keep keyboard and screen reader users where the content changed: on the reasons after
  // "No", and on the thank-you once the buttons they used are gone.
  useEffect(() => {
    if (!movedFocus.current) return;
    movedFocus.current = false;
    if (step === "reasons") reasonsRef.current?.focus();
    if (step === "done") statusRef.current?.focus();
  }, [step]);

  async function send(helpful: boolean, chosen: FeedbackReason | null) {
    setSending(true);
    setMessage("");
    let result: ArticleFeedbackResult;
    try {
      result = await submitArticleFeedback({ slug, helpful, reason: chosen });
    } catch {
      result = { status: "error" };
    }
    setSending(false);
    if (result.status === "error") {
      setMessage(failed);
      return;
    }
    setMessage(result.status === "duplicate" ? thanks.duplicate : helpful ? thanks.helpful : thanks.notHelpful);
    movedFocus.current = true;
    setStep("done");
  }

  function chooseNo() {
    setMessage("");
    movedFocus.current = true;
    setStep("reasons");
  }

  function submitReasons(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send(false, reason);
  }

  return (
    <section
      aria-labelledby={headingId}
      className={`rounded-[0.875rem] border border-kb-line px-5 py-4 text-sm leading-[1.5] text-kb-muted max-[33.125rem]:p-3.5 ${className}`}
    >
      <h2 id={headingId} className="text-base leading-[1.3] font-[700] text-kb-heading">Was this article helpful?</h2>

      {step === "ask" && (
        <div role="group" aria-labelledby={headingId} className="mt-2.5 flex flex-wrap gap-2">
          <button type="button" className={button} disabled={sending} onClick={() => void send(true, null)}>
            <HandThumbUpIcon aria-hidden="true" className="size-4 flex-none" /> Yes
          </button>
          <button type="button" className={button} disabled={sending} onClick={chooseNo}>
            <HandThumbDownIcon aria-hidden="true" className="size-4 flex-none" /> No
          </button>
        </div>
      )}

      {step === "reasons" && (
        <form onSubmit={submitReasons} aria-busy={sending} className="mt-2.5 grid justify-items-start gap-3">
          <fieldset ref={reasonsRef} tabIndex={-1} disabled={sending} className={`grid gap-1.5 rounded-sm ${focusRing}`}>
            <legend className="mb-1.5 font-[650] text-kb-heading">What went wrong? Choose one, or send without a reason.</legend>
            {feedbackReasons.map(({ id: value, label }) => (
              <label key={value} className="flex min-h-8 cursor-pointer items-center gap-2.5 text-kb-heading">
                <input
                  type="radio"
                  name={`${id}-reason`}
                  value={value}
                  checked={reason === value}
                  onChange={() => setReason(value)}
                  className={`size-4 flex-none accent-[var(--link)] ${focusRing}`}
                />
                {label}
              </label>
            ))}
          </fieldset>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={button} disabled={sending}>
              {sending ? "Sending…" : "Send feedback"}
            </button>
            <button
              type="button"
              className={button}
              disabled={sending}
              onClick={() => {
                setReason(null);
                setMessage("");
                setStep("ask");
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Always rendered, so screen readers announce what is put in it. */}
      <p
        ref={statusRef}
        role="status"
        tabIndex={-1}
        className={message ? `mt-2.5 rounded-sm font-[650] text-kb-heading ${focusRing}` : "sr-only"}
      >
        {message}
      </p>
    </section>
  );
}
