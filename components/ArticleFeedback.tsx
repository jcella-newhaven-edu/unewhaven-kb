"use client";

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { HandThumbDownIcon, HandThumbUpIcon } from "@heroicons/react/20/solid";
import { submitArticleFeedback } from "@/app/articles/feedback-actions";
import { feedbackReasons, type ArticleFeedbackResult, type FeedbackReason } from "@/lib/article-feedback";

type Step = "ask" | "reasons" | "done";

const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";
const button = `inline-flex min-h-10 items-center gap-1.5 rounded-[0.625rem] border border-kb-line bg-background px-3.5 text-[0.8125rem] font-[650] text-kb-heading hover:border-link hover:bg-kb-hover disabled:cursor-not-allowed disabled:opacity-60 motion-safe:transition-colors ${focusRing}`;

const thanks = {
  helpful: "Thank you for your feedback.",
  notHelpful: "Thank you. Your feedback helps us improve this article.",
  alreadyAnswered: "You already answered for this article today. Thank you.",
};
const failed = "Your answer couldn’t be sent. Try again.";

// Whether this browser already answered for an article today is kept in the browser, one key per
// article holding the UTC day of the answer, so the server never has to tell people apart and
// readers who share a campus address can each answer. Storage can be missing or refuse access
// (private modes, blocked cookies); then the widget just asks.
export const ANSWERED_KEY_PREFIX = "kb-article-feedback:";

function utcDay() {
  return new Date().toISOString().slice(0, 10);
}

function answeredToday(slug: string) {
  try {
    return window.localStorage.getItem(`${ANSWERED_KEY_PREFIX}${slug}`) === utcDay();
  } catch {
    return false;
  }
}

function rememberAnswer(slug: string) {
  try {
    window.localStorage.setItem(`${ANSWERED_KEY_PREFIX}${slug}`, utcDay());
  } catch {
    // Nothing to remember it in; the visitor may be asked again.
  }
}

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
  const [thanksMessage, setThanksMessage] = useState("");
  const [error, setError] = useState("");
  const noRef = useRef<HTMLButtonElement>(null);
  const askRef = useRef<HTMLDivElement>(null);
  const reasonsRef = useRef<HTMLFieldSetElement>(null);
  const thanksRef = useRef<HTMLParagraphElement>(null);
  const movedFocus = useRef(false);
  // An answer sent from another tab removes the Yes and No buttons here; if one of them had focus,
  // the thank-you that replaces them takes it.
  const focusThanks = useRef(false);
  const subscribeToStorage = useCallback((onChange: () => void) => {
    const changed = (event: StorageEvent) => {
      // Only this article's key, or the whole storage being cleared (key null): an answer to
      // another article mustn't move focus here.
      if (event.key !== null && event.key !== `${ANSWERED_KEY_PREFIX}${slug}`) return;
      focusThanks.current = !!askRef.current?.contains(document.activeElement);
      onChange();
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, [slug]);
  // False on the server and during hydration, so the server HTML and the first client render
  // match; the stored answer is read right after. Only used while asking: someone choosing a
  // reason or reading the thank-you here keeps it when another tab answers.
  const answeredElsewhere = useSyncExternalStore(subscribeToStorage, () => answeredToday(slug), () => false);
  const alreadyAnswered = step === "ask" && answeredElsewhere;

  // Keep keyboard and screen reader users where the content changed: on the reasons after
  // "No", back on "No" after Cancel, and on the thank-you once the buttons they used are gone.
  // The thank-you is not a live region: focusing it reads it once, where a live region would
  // read it a second time.
  useEffect(() => {
    if (!movedFocus.current) return;
    movedFocus.current = false;
    // After Cancel, the buttons may be gone if another tab answered meanwhile.
    if (step === "ask") (noRef.current ?? thanksRef.current)?.focus();
    if (step === "reasons") reasonsRef.current?.focus();
    if (step === "done") thanksRef.current?.focus();
  }, [step]);

  useEffect(() => {
    if (!focusThanks.current || !alreadyAnswered) return;
    focusThanks.current = false;
    thanksRef.current?.focus();
  }, [alreadyAnswered]);

  async function send(helpful: boolean, chosen: FeedbackReason | null) {
    setSending(true);
    setError("");
    let result: ArticleFeedbackResult;
    try {
      result = await submitArticleFeedback({ slug, helpful, reason: chosen });
    } catch {
      result = { status: "error" };
    }
    setSending(false);
    if (result.status === "error") {
      setError(failed);
      return;
    }
    rememberAnswer(slug);
    setThanksMessage(helpful ? thanks.helpful : thanks.notHelpful);
    movedFocus.current = true;
    setStep("done");
  }

  function chooseNo() {
    setError("");
    movedFocus.current = true;
    setStep("reasons");
  }

  function cancelReasons() {
    setReason(null);
    setError("");
    movedFocus.current = true;
    setStep("ask");
  }

  function submitReasons(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send(false, reason);
  }

  // An answer sent from this page wins; otherwise one sent earlier today from this browser.
  const finished = step === "done" ? thanksMessage : alreadyAnswered ? thanks.alreadyAnswered : null;

  return (
    <section
      aria-labelledby={headingId}
      className={`rounded-[0.875rem] border border-kb-line px-5 py-4 text-sm leading-[1.5] text-kb-muted max-[33.125rem]:p-3.5 ${className}`}
    >
      <h2 id={headingId} className="text-base leading-[1.3] font-[700] text-kb-heading">Was this article helpful?</h2>

      {finished !== null && (
        <p ref={thanksRef} tabIndex={-1} className={`mt-2.5 rounded-sm font-[650] text-kb-heading ${focusRing}`}>
          {finished}
        </p>
      )}

      {finished === null && step === "ask" && (
        <div ref={askRef} role="group" aria-labelledby={headingId} className="mt-2.5 flex flex-wrap gap-2">
          <button type="button" className={button} disabled={sending} onClick={() => void send(true, null)}>
            <HandThumbUpIcon aria-hidden="true" className="size-4 flex-none" /> Yes
          </button>
          <button ref={noRef} type="button" className={button} disabled={sending} onClick={chooseNo}>
            <HandThumbDownIcon aria-hidden="true" className="size-4 flex-none" /> No
          </button>
        </div>
      )}

      {finished === null && step === "reasons" && (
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
              onClick={cancelReasons}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Always rendered, so screen readers announce a failure put in it. */}
      <p role="status" className={error ? "mt-2.5 font-[650] text-kb-heading" : "sr-only"}>
        {error}
      </p>
    </section>
  );
}
