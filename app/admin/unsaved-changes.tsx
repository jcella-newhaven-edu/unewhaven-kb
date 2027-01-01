"use client";

import { AlertDialog, Button } from "@heroui/react";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ComponentType } from "react";
import { editorNavigationEvent } from "@/lib/editor-navigation";
import { adminStyles } from "./admin-styles";

function leavesEditor(destination: URL) {
  return destination.origin !== location.origin
    || destination.pathname !== location.pathname
    || destination.search !== location.search;
}

/** Records why a form should start fresh the next time its page is shown. */
type FreshStart = { discarded: () => void; saving: (underWay: boolean) => void };
const FreshStartContext = createContext<FreshStart | null>(null);

/**
 * Wraps a form so that it starts fresh after it's left for good. Next.js keeps the last few pages
 * mounted but hidden (React's <Activity>) and shows them again as they were, so without this a form
 * reopened later still holds what was typed in it. That stays so when someone left with changes
 * without choosing to lose them, such as a browser Back the page couldn't stop. But when the
 * changes were discarded in UnsavedChangesWarning, or a save took the person to another page, the
 * form is remounted as its page is hidden, so it opens again with the saved values, a new editor
 * body and no old messages, and without the warning.
 */
export function startsFreshAfterLeaving<Props extends object>(Form: ComponentType<Props>) {
  function FreshForm(props: Props) {
    const [generation, setGeneration] = useState(0);
    const reasons = useRef({ discarded: false, saving: false });
    const [fresh] = useState<FreshStart>(() => ({
      discarded: () => { reasons.current.discarded = true; },
      saving: (underWay) => { reasons.current.saving = underWay; },
    }));
    // The cleanup runs as Activity hides the page (or it unmounts), as in Next.js's guide to
    // preserving UI state.
    useLayoutEffect(() => {
      const now = reasons.current;
      return () => {
        if (!now.discarded && !now.saving) return;
        now.discarded = false;
        now.saving = false;
        setGeneration((count) => count + 1);
      };
    }, []);
    return (
      <FreshStartContext value={fresh}>
        <Form key={generation} {...props} />
      </FreshStartContext>
    );
  }
  FreshForm.displayName = `StartsFreshAfterLeaving(${Form.displayName ?? Form.name})`;
  return FreshForm;
}

/**
 * Tells startsFreshAfterLeaving when a save is under way. A save that fails leaves the form on its
 * page with a new result, and it's kept as it is; one that works goes on to another page, or shows
 * this one again with a new key from its saved values.
 */
export function useFreshAfterSave(saving: boolean, result: object) {
  const fresh = useContext(FreshStartContext);
  const settled = useRef(result);
  useEffect(() => {
    if (result !== settled.current) {
      settled.current = result;
      fresh?.saving(false);
    } else if (saving) {
      fresh?.saving(true);
    }
  }, [fresh, saving, result]);
}

export default function UnsavedChangesWarning({ active }: { active: boolean }) {
  const router = useRouter();
  const fresh = useContext(FreshStartContext);
  const [pending, setPending] = useState<{ leave: () => void } | null>(null);
  const allowUnload = useRef(false);

  useEffect(() => {
    if (!active) return;
    const navigation = window.navigation;
    let approvedSignOut: HTMLFormElement | null = null;
    let approvedHistoryKey: string | null = null;

    function beforeUnload(event: BeforeUnloadEvent) {
      if (allowUnload.current) {
        allowUnload.current = false;
        return;
      }
      event.preventDefault();
      event.returnValue = "";
    }

    function checkLink(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(anchor instanceof HTMLAnchorElement) || anchor.hasAttribute("download") || (anchor.target && anchor.target !== "_self")) return;
      const url = new URL(anchor.href);
      if ((url.protocol !== "https:" && url.protocol !== "http:") || !leavesEditor(url)) return;

      event.preventDefault();
      setPending({
        leave: () => {
          if (url.origin === location.origin) {
            router.push(url.pathname + url.search + url.hash);
          } else {
            allowUnload.current = true;
            location.assign(url.href);
          }
        },
      });
    }

    function checkSignOut(event: SubmitEvent) {
      const form = event.target;
      if (!(form instanceof HTMLFormElement) || form === approvedSignOut) return;
      const action = new URL(form.action);
      if (action.origin !== location.origin || action.pathname !== "/api/admin/auth/logout") return;

      event.preventDefault();
      setPending({
        leave: () => {
          approvedSignOut = form;
          allowUnload.current = true;
          form.requestSubmit();
          approvedSignOut = null;
        },
      });
    }

    function checkTraversal(event: NavigateEvent) {
      if (event.navigationType !== "traverse" || !event.destination.sameDocument) return;
      const { key, url } = event.destination;
      if (approvedHistoryKey === key) {
        approvedHistoryKey = null;
        return;
      }
      // The browser controls whether a history traversal can be canceled.
      if (!event.cancelable || !leavesEditor(new URL(url))) return;

      event.preventDefault();
      setPending({
        leave: () => {
          approvedHistoryKey = key;
          const traversal = navigation.traverseTo(key);
          void traversal.committed?.catch(() => { approvedHistoryKey = null; });
          void traversal.finished?.catch(() => { approvedHistoryKey = null; });
        },
      });
    }

    function checkAppNavigation(event: Event) {
      const { detail } = event as CustomEvent<() => void>;
      event.preventDefault();
      setPending({ leave: detail });
    }

    window.addEventListener("beforeunload", beforeUnload);
    window.addEventListener(editorNavigationEvent, checkAppNavigation);
    document.addEventListener("click", checkLink, true);
    document.addEventListener("submit", checkSignOut, true);
    navigation?.addEventListener("navigate", checkTraversal);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      window.removeEventListener(editorNavigationEvent, checkAppNavigation);
      document.removeEventListener("click", checkLink, true);
      document.removeEventListener("submit", checkSignOut, true);
      navigation?.removeEventListener("navigate", checkTraversal);
      allowUnload.current = false;
    };
  }, [active, router]);

  return (
    <AlertDialog>
      <AlertDialog.Backdrop
        isOpen={active && pending !== null}
        onOpenChange={(open) => { if (!open) setPending(null); }}
        isKeyboardDismissDisabled={false}
      >
        <AlertDialog.Container>
          <AlertDialog.Dialog>
            <AlertDialog.Header>
              <AlertDialog.Heading className={adminStyles.dialogHeading}>Discard unsaved changes?</AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body>
              <p>Your edits will be lost if you leave this page.</p>
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button type="button" variant="secondary" autoFocus onPress={() => setPending(null)}>Stay on page</Button>
              <Button type="button" variant="danger" onPress={() => {
                fresh?.discarded();
                setPending(null);
                pending?.leave();
              }}>
                Discard changes
              </Button>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
    </AlertDialog>
  );
}
