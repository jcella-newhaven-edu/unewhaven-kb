import type { ReactNode } from "react";
import { Alert } from "@heroui/react";
import { unstable_rethrow } from "next/navigation";

type FormState = { error?: string; fieldErrors?: Record<string, string> };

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

export default function AdminFeedback({
  status,
  children,
  className = "",
  id,
}: {
  status: "danger" | "success" | "warning" | "accent";
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <Alert
      id={id}
      status={status}
      role={status === "danger" || status === "warning" ? "alert" : "status"}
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
