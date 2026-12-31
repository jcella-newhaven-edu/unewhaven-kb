import type { ReactNode } from "react";
import { Alert } from "@heroui/react";
import { unstable_rethrow } from "next/navigation";
import { ClearNoticeQuery } from "./clear-notice-query";

type FormState = { error?: string; fieldErrors?: Record<string, string>; signInRequired?: boolean };

const signInPath = "/api/admin/auth/login";

// Turns a failed request (network drop, server error, oversized body) into the form's
// normal error so the form and its unsaved input stay on screen. Redirects still go through.
export function keepFormOnFailure(action: (previous: FormState, form: FormData) => Promise<FormState>) {
  return async (previous: FormState, form: FormData): Promise<FormState> => {
    try {
      return await action(previous, form);
    } catch (error) {
      unstable_rethrow(error);
      console.error(error);
      return { error: "Couldn’t reach the server. Your changes are still here — try again." };
    }
  };
}

/** True when the action said the session expired or is missing. */
export function needsSignIn(state: object) {
  return "signInRequired" in state && state.signInRequired === true;
}

// Signing in again in this tab would leave the page and lose what's on screen, so the
// link opens a new tab and the form stays put for the retry.
export function SignInAgain({ state, retry = "save again", keepsChanges = true }: {
  state: object;
  retry?: string;
  keepsChanges?: boolean;
}) {
  if (!needsSignIn(state)) return null;
  return (
    <span className="mt-1.5 block">
      <a href={signInPath} target="_blank" rel="noopener" className="font-semibold text-link underline underline-offset-4 kb-focus">
        Sign in again
      </a>
      {` in a new tab, then ${retry}.`}
      {keepsChanges && " Your changes are still here."}
    </span>
  );
}

/**
 * A message in a form or at the top of an admin page: HeroUI's Alert on the site's panel. Success
 * and accent (information, such as "Showing activity for one topic") are polite status messages;
 * danger and warning interrupt, unless `role="status"` says a warning is only part of the page, such
 * as a list that's full.
 */
export default function AdminFeedback({
  status,
  children,
  className = "",
  id,
  role,
}: {
  status: "danger" | "success" | "warning" | "accent";
  children: ReactNode;
  className?: string;
  id?: string;
  role?: "alert" | "status";
}) {
  return (
    <Alert
      id={id}
      status={status}
      role={role ?? (status === "danger" || status === "warning" ? "alert" : "status")}
      className={`min-w-0 items-start gap-2 rounded-xl border border-kb-line bg-kb-panel px-3 py-2.5 shadow-none ${className}`}
    >
      <Alert.Indicator aria-hidden="true" className="shrink-0" />
      <Alert.Content className="min-w-0">
        <Alert.Description className="leading-6 text-kb-heading wrap-anywhere">
          {children}
        </Alert.Description>
      </Alert.Content>
    </Alert>
  );
}

/**
 * A failed action's error, with a link to sign in again when the session expired. `retry` and
 * `keepsChanges` go to SignInAgain: a form keeps its changes; a button in a list or dialog doesn't
 * have any.
 */
export function ActionError({ state, retry, keepsChanges }: {
  state: { error?: string; signInRequired?: boolean };
  retry?: string;
  keepsChanges?: boolean;
}) {
  if (!state.error) return null;
  return (
    <AdminFeedback status="danger">
      {state.error}
      <SignInAgain state={state} retry={retry} keepsChanges={keepsChanges} />
    </AdminFeedback>
  );
}

/**
 * The message for a ?saved= notice, such as ?saved=created after a save, or undefined for a value
 * that isn't one of `messages`' own keys, so ?saved=__proto__ or ?saved=toString shows nothing.
 */
export function savedNotice(value: string | string[] | undefined, messages: Readonly<Record<string, string>>) {
  return typeof value === "string" && Object.hasOwn(messages, value) ? messages[value] : undefined;
}

/** The success message for a list page's ?saved= notice, which then leaves the address. */
export function SavedNotice({ value, messages }: {
  value: string | string[] | undefined;
  messages: Readonly<Record<string, string>>;
}) {
  const message = savedNotice(value, messages);
  return (
    <>
      {message && <AdminFeedback status="success" className="mb-5 max-w-3xl">{message}</AdminFeedback>}
      <ClearNoticeQuery names={["saved"]} />
    </>
  );
}
