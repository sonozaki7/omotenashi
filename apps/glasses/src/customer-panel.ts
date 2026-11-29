import { paginateText, type ReaderAdapter } from "./personal-reader";
import { curriculumText, parseCurriculum } from "./curriculum";

export type Product = "pinpoint" | "omotenashi" | (string & {});
export type DocumentRecord = { id: string; title: string; text: string; kind?: "text" | "training"; updatedAt?: string };
export type Workspace = { id: string; name: string; kind: "personal" | "venue"; role: "owner" | "staff" };

export interface CustomerSession {
  token: string;
  workspaceId?: string;
  /** True only after /me confirms an active paid venue plan. */
  teamEnabled?: boolean;
}

export interface MountOptions {
  container: HTMLElement;
  apiBase: string;
  product: Product;
  onReadContent?: (content: { title: string; text: string }) => void | { pause?: () => void; resume?: () => void };
  readerAdapter?: ReaderAdapter & { close?: () => void };
  onSessionChange?: (session: CustomerSession | undefined) => void;
  onDictationStart?: () => void;
}

export type CustomerPanelHandle = { destroy(): void; pauseReader(): void; resumeReader(): void };

export const CUSTOMER_SESSION_KEY = "omotenashi.product.session";
export const CUSTOMER_ACCOUNT_KEY = "omotenashi.product.account";
export const CUSTOMER_WORKSPACE_KEY = "omotenashi.product.workspace";

const css = `
.customer-panel{--cp-bg:#fffaf6;--cp-surface:#ffffff;--cp-surface2:#fff1e8;--cp-text:#301a17;--cp-muted:#76534a;--cp-border:#e6c7b8;--cp-accent:#bc3421;--cp-accent-ink:#ffffff;--cp-warn:#895000;--cp-bad:#b52620;color:var(--cp-text);background:var(--cp-bg);font:15px/1.5 system-ui,-apple-system,sans-serif;padding:clamp(16px,3vw,32px);min-height:280px}
.customer-panel *{box-sizing:border-box}.cp-shell{max-width:1120px;margin:auto}.cp-head{display:flex;flex-wrap:wrap;justify-content:space-between;gap:16px;align-items:flex-start;margin-bottom:24px}.cp-kicker{font:12px ui-monospace,monospace;letter-spacing:.14em;text-transform:uppercase;color:var(--cp-accent)}.customer-panel h2,.customer-panel h3,.customer-panel p{margin:0}.cp-head>.cp-actions{flex-shrink:0}.cp-head h2{font-size:clamp(24px,4vw,38px);line-height:1.05;margin-top:6px}.cp-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:18px}.cp-card{min-width:0;border:1px solid var(--cp-border);border-radius:16px;background:var(--cp-surface);padding:clamp(16px,3vw,24px);box-shadow:0 20px 55px #00000035}.cp-card h3{font-size:18px;margin-bottom:14px}.cp-form{display:grid;gap:12px}.cp-label{display:grid;gap:5px;font-weight:600}.customer-panel input,.customer-panel textarea,.customer-panel select{width:100%;border:1px solid var(--cp-border);background:var(--cp-surface2);color:var(--cp-text);border-radius:10px;padding:11px 12px;font:inherit}.customer-panel textarea{min-height:170px;resize:vertical}.customer-panel input:focus,.customer-panel textarea:focus,.customer-panel select:focus,.customer-panel button:focus-visible{outline:3px solid #bc342180;outline-offset:2px}.cp-actions{display:flex;flex-wrap:wrap;gap:8px}.cp-button{max-width:100%;min-width:0;white-space:normal;overflow-wrap:anywhere;cursor:pointer;border:1px solid var(--cp-border);border-radius:10px;padding:10px 14px;background:transparent;color:var(--cp-text);font-weight:700}.cp-button.primary{background:var(--cp-accent);color:var(--cp-accent-ink);border-color:var(--cp-accent)}.cp-button.danger{color:var(--cp-bad)}.cp-button:disabled{cursor:not-allowed;opacity:.45}.cp-tabs{display:flex;gap:4px;margin-bottom:16px}.cp-tab{background:none;border:0;color:var(--cp-muted);padding:8px 10px;border-bottom:2px solid transparent;cursor:pointer}.cp-tab[aria-selected=true]{color:var(--cp-accent);border-color:var(--cp-accent)}.cp-status{min-height:24px;margin:8px 0;color:var(--cp-muted)}.cp-status.ok{color:var(--cp-accent)}.cp-status.error{color:var(--cp-bad)}.cp-status.warn{color:var(--cp-warn)}.cp-meta{color:var(--cp-muted);font-size:13px}.cp-list{display:grid;gap:8px;padding:0;margin:0;list-style:none}.cp-document{display:flex;flex-wrap:wrap;overflow-wrap:anywhere;justify-content:space-between;gap:12px;align-items:center;border:1px solid var(--cp-border);border-radius:10px;padding:11px 12px}.cp-document strong{display:block;overflow-wrap:anywhere}.cp-document>div{min-width:0;max-width:100%}.cp-document .cp-actions{flex-shrink:1;max-width:100%}.cp-stack{display:grid;gap:18px}.cp-note{overflow-wrap:anywhere;border-left:3px solid var(--cp-accent);padding:10px 12px;color:var(--cp-muted);background:var(--cp-surface2)}.cp-reader{position:fixed;z-index:20;inset:0;background:var(--cp-bg);display:grid;grid-template-rows:auto 1fr auto;padding:20px}.cp-reader-page{max-width:760px;width:100%;margin:auto;font-size:clamp(18px,3vw,28px);line-height:1.65;white-space:pre-wrap;overflow:auto;max-height:70vh}.cp-reader-top,.cp-reader-bottom{display:flex;justify-content:space-between;gap:12px;align-items:center;max-width:900px;width:100%;margin:auto}.cp-count{color:var(--cp-muted);font:12px ui-monospace,monospace}
@media(max-width:760px){.cp-grid{grid-template-columns:1fr}.cp-head{display:block}.cp-head .cp-actions{margin-top:14px}.cp-document{align-items:flex-start;flex-direction:column}.cp-document .cp-actions{width:100%}.cp-document .cp-button{flex:1}}@media(max-width:380px){.customer-panel{padding:12px}.cp-card{padding:14px}.cp-head>.cp-actions{flex-shrink:0}.cp-head h2{font-size:26px}.cp-actions .cp-button{flex:1}.cp-reader{padding:12px}.cp-reader-bottom .cp-button{padding:9px 10px}}
`;

const ownNotes = `A personal reader is most useful when it turns a small amount of real material into a repeatable practice.

Try this routine:
1. Choose one paragraph from your own notes.
2. Split it into short pages that can be read without scrolling.
3. Read once for meaning, then once for the one action you want to remember.
4. Save the action in your notes and review it tomorrow.

Training note: write observations before conclusions. Mark uncertainty plainly, then record the next check that would reduce it. This keeps practice grounded in evidence rather than confidence alone.`;

function node<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string): HTMLElementTagNameMap[K] {
  const value = document.createElement(tag);
  if (text !== undefined) value.textContent = text;
  return value;
}

function actionButton(label: string, action: () => void, className = ""): HTMLButtonElement {
  const value = node("button", label);
  value.type = "button";
  value.className = `cp-button ${className}`.trim();
  value.addEventListener("click", action);
  return value;
}

function idempotencyKey(action: string): string {
  const random = typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `customer-${action}-${random}`;
}

function readStoredSession(): CustomerSession | undefined {
  try {
    const token = localStorage.getItem(CUSTOMER_SESSION_KEY) ?? "";
    const workspaceId = localStorage.getItem(CUSTOMER_WORKSPACE_KEY) ?? undefined;
    return token ? { token, workspaceId } : undefined;
  } catch {
    return undefined;
  }
}

/** URL overrides may control a demo, never the destination for an existing account token. */
export function trustedCustomerApiBase(product: Product, candidate: string, pageUrl: string): string {
  const canonical = `https://${product}-api.qolso.com`;
  const loopback = (host: string) => host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  try {
    const api = new URL(candidate), page = new URL(pageUrl);
    if (api.origin === canonical && api.protocol === "https:") return canonical;
    if (loopback(page.hostname) && loopback(api.hostname) && ["http:", "https:"].includes(api.protocol)) return api.origin;
  } catch { /* missing or invalid demo override */ }
  return canonical;
}

export function mountCustomerPanel(options: MountOptions): CustomerPanelHandle {
  const apiBase = trustedCustomerApiBase(options.product, options.apiBase, location.href);
  const productPath = "/api/product";
  const draftPrefix = `customer-panel:${options.product}:draft`;
  let accountId = (() => { try { return localStorage.getItem(CUSTOMER_ACCOUNT_KEY) ?? ""; } catch { return ""; } })();
  const draftKey = () => accountId ? `${draftPrefix}:${accountId}` : undefined;
  const root = node("section");
  root.className = "customer-panel";
  root.setAttribute("aria-label", "Omotenashi customer account");
  root.append(node("style", css));
  const shell = node("div");
  shell.className = "cp-shell";
  root.append(shell);
  options.container.replaceChildren(root);

  let token = readStoredSession()?.token ?? "";
  let workspaceId = readStoredSession()?.workspaceId;
  let readerPause: (() => void) | undefined;
  let readerResume: (() => void) | undefined;
  const cleanup: Array<() => void> = [];
  const status = node("p");
  status.className = "cp-status";
  status.setAttribute("role", "status");
  const setStatus = (message: string, kind: "" | "ok" | "error" | "warn" = "") => {
    status.textContent = message;
    status.className = `cp-status ${kind}`.trim();
  };

  const saveSession = (nextToken: string, nextWorkspace?: string, nextAccount?: string) => {
    if (nextAccount) accountId = nextAccount;
    token = nextToken;
    workspaceId = nextWorkspace;
    try {
      localStorage.setItem(CUSTOMER_SESSION_KEY, token);
      if (accountId) localStorage.setItem(CUSTOMER_ACCOUNT_KEY, accountId);
      if (workspaceId) localStorage.setItem(CUSTOMER_WORKSPACE_KEY, workspaceId);
      else localStorage.removeItem(CUSTOMER_WORKSPACE_KEY);
    } catch {
      setStatus("Signed in, but this browser could not save the session.", "warn");
    }
    // Detach the owner/old workspace immediately; do not wait for a slower /me request.
    options.onSessionChange?.({ token, workspaceId, teamEnabled: false });
  };
  const clearSession = () => {
    for (const stop of cleanup.splice(0)) stop();
    try {
      const key = draftKey();
      if (key) localStorage.removeItem(key);
      localStorage.removeItem(draftPrefix); // Retired unscoped draft must never appear for another user.
      localStorage.removeItem(CUSTOMER_ACCOUNT_KEY);
    } catch { /* private browsing */ }
    accountId = "";
    token = "";
    workspaceId = undefined;
    try {
      localStorage.removeItem(CUSTOMER_SESSION_KEY);
      localStorage.removeItem(CUSTOMER_WORKSPACE_KEY);
    } catch { /* private browsing */ }
    options.onSessionChange?.(undefined);
  };

  type RequestOptions = RequestInit & { idempotencyKey?: string };
  const request = async (path: string, init: RequestOptions = {}): Promise<any> => {
    const headers = new Headers(init.headers);
    if (init.body !== undefined) headers.set("Content-Type", "application/json");
    if (token) headers.set("Authorization", `Bearer ${token}`);
    if (init.idempotencyKey) headers.set("Idempotency-Key", init.idempotencyKey);
    const response = await fetch(`${apiBase}${path}`, { ...init, headers });
    let body: any = {};
    try { body = await response.json(); } catch { /* status-only response */ }
    if (!response.ok) {
      const message = typeof body?.error === "string" ? body.error : "The request could not be completed.";
      const failure = new Error(message) as Error & { code?: string; status?: number };
      failure.code = typeof body?.code === "string" ? body.code : undefined;
      failure.status = response.status;
      throw failure;
    }
    return body;
  };

  const notifySession = (teamEnabled = false) => {
    options.onSessionChange?.(token ? { token, workspaceId, teamEnabled } : undefined);
  };
  const heading = (title: string, kicker = "CUSTOMER ACCESS") => {
    const head = node("header");
    head.className = "cp-head";
    const text = node("div");
    const label = node("div", kicker);
    label.className = "cp-kicker";
    text.append(label, node("h2", title));
    head.append(text);
    return head;
  };

  const openReader = (title: string, text: string) => {
    // Keep pages short enough for the G2 text container as well as the phone.
    const pages = paginateText(text, 180);
    if (!pages.length) {
      setStatus("There is no text to read yet.", "warn");
      return;
    }
    const hooks = options.onReadContent?.({ title, text });
    readerPause = hooks?.pause;
    readerResume = hooks?.resume;
    readerPause?.();
    let index = 0;
    let closed = false;
    const overlay = node("div");
    overlay.className = "cp-reader";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", title);
    const top = node("div");
    top.className = "cp-reader-top";
    const page = node("article");
    page.className = "cp-reader-page";
    page.tabIndex = 0;
    const bottom = node("div");
    bottom.className = "cp-reader-bottom";
    const count = node("span");
    count.className = "cp-count";
    const controls = node("div");
    controls.className = "cp-actions";

    const render = () => {
      page.textContent = pages[index] ?? "";
      count.textContent = `${index + 1} / ${pages.length}`;
      previous.disabled = index === 0;
      next.disabled = index === pages.length - 1;
      options.readerAdapter?.setPage?.(index);
    };
    const close = () => {
      if (closed) return;
      closed = true;
      overlay.remove();
      options.readerAdapter?.close?.();
      readerPause = undefined;
      readerResume?.();
      readerResume = undefined;
    };
    const previous = actionButton("Previous", () => {
      index = Math.max(0, index - 1);
      render();
    });
    const next = actionButton("Next", () => {
      index = Math.min(pages.length - 1, index + 1);
      render();
    }, "primary");
    const closeButton = actionButton("Close", close);
    top.append(node("strong", title), closeButton);
    controls.append(previous, count, next);
    bottom.append(controls);
    overlay.append(top, page, bottom);
    root.append(overlay);

    // This adapter writes to the actual Even G2 when the SDK bridge is connected. The phone
    // reader remains useful when no glasses are present; it never pretends otherwise.
    options.readerAdapter?.open(pages, title, {
      next: () => { index = Math.min(pages.length - 1, index + 1); render(); },
      previous: () => { index = Math.max(0, index - 1); render(); },
      close,
    });
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight" || event.key === "ArrowDown") next.click();
      else if (event.key === "ArrowLeft" || event.key === "ArrowUp") previous.click();
      else if (event.key === "Escape") close();
    };
    const touchStart = { x: 0, y: 0 };
    overlay.addEventListener("keydown", keydown);
    overlay.addEventListener("touchstart", (event) => {
      const touch = event.touches[0];
      if (touch) { touchStart.x = touch.clientX; touchStart.y = touch.clientY; }
    }, { passive: true });
    overlay.addEventListener("touchend", (event) => {
      const touch = event.changedTouches[0];
      if (!touch) return;
      const dx = touch.clientX - touchStart.x;
      const dy = touch.clientY - touchStart.y;
      if (Math.abs(dx) < 35 || Math.abs(dx) < Math.abs(dy)) return;
      if (dx < 0) next.click(); else previous.click();
    }, { passive: true });
    render();
    page.focus();
  };

  const renderAuth = () => {
    shell.replaceChildren();
    shell.append(heading(options.product === "pinpoint" ? "Pinpoint personal access" : "Omotenashi personal access"));
    const card = node("div");
    card.className = "cp-card";
    const terms = node("p", "Free / sandbox beta. Review before entering personal or restaurant data: ");
    terms.className = "cp-meta";
    for (const [label, file] of [["Privacy", "CUSTOMER-PRIVACY.md"], ["Beta terms", "CUSTOMER-TERMS.md"]]) {
      const link = node("a", label); link.href = `https://github.com/sonozaki7/${options.product}/blob/main/docs/${file}`; link.target = "_blank"; link.rel = "noopener noreferrer"; terms.append(link, document.createTextNode(" "));
    }
    card.append(terms);
    const tabs = node("div");
    tabs.className = "cp-tabs";
    const panel = node("div");
    let mode: "login" | "signup" | "recover" = "login";
    const modes = [["login", "Sign in"], ["signup", "Create account"], ["recover", "Recover access"]] as const;
    const show = () => {
      tabs.replaceChildren();
      modes.forEach(([id, label]) => {
        const tab = actionButton(label, () => { mode = id; show(); });
        tab.className = "cp-tab";
        tab.setAttribute("aria-selected", String(mode === id));
        tabs.append(tab);
      });
      panel.replaceChildren();
      const form = node("form");
      form.className = "cp-form";
      const email = node("input");
      email.type = "email";
      email.required = true;
      email.autocomplete = "email";
      const emailLabel = node("label");
      emailLabel.className = "cp-label";
      emailLabel.append(node("span", "Email"), email);
      form.append(emailLabel);
      const password = node("input");
      password.type = "password";
      password.required = true;
      password.minLength = 12;
      password.autocomplete = mode === "login" ? "current-password" : "new-password";
      const passwordLabel = node("label");
      passwordLabel.className = "cp-label";
      passwordLabel.append(node("span", mode === "recover" ? "New password (12+ characters)" : "Password (12+ characters)"), password);
      form.append(passwordLabel);
      let recovery: HTMLInputElement | undefined;
      if (mode === "recover") {
        recovery = node("input");
        recovery.required = true;
        recovery.autocomplete = "off";
        const recoveryLabel = node("label");
        recoveryLabel.className = "cp-label";
        recoveryLabel.append(node("span", "Recovery secret"), recovery);
        form.append(recoveryLabel);
      }
      const submit = actionButton(mode === "login" ? "Sign in" : mode === "signup" ? "Create account" : "Recover access", async () => {
        setStatus("Working…");
        try {
          const body: Record<string, string> = { email: email.value, [mode === "recover" ? "newPassword" : "password"]: password.value };
          if (recovery) body.recoverySecret = recovery.value;
          const result = await request(`${productPath}/auth/${mode}`, { method: "POST", body: JSON.stringify(body), idempotencyKey: idempotencyKey(mode) });
          saveSession(String(result.sessionToken), typeof result.workspaceId === "string" ? result.workspaceId : workspaceId, String(result.accountId));
          if (result.recoverySecret) setStatus("Account created. Save the recovery secret shown below; it is not shown again.", "warn");
          else setStatus("Signed in.", "ok");
          renderAccount(result.recoverySecret);
        } catch (error) {
          setStatus(error instanceof Error ? error.message : "Unable to sign in.", "error");
        }
      }, "primary");
      form.addEventListener("submit", (event) => { event.preventDefault(); submit.click(); });
      form.append(submit);
      panel.append(form);
    };
    card.append(tabs, panel);
    shell.append(card, status);
    show();
  };

  const renderAccount = (recoverySecret?: string) => {
    const viewToken = token;
    let viewAccount = accountId;
    const stillCurrent = () => token === viewToken && accountId === viewAccount;
    shell.replaceChildren();
    const top = heading(options.product === "pinpoint" ? "Pinpoint personal workspace" : "Omotenashi personal workspace");
    const topActions = node("div");
    topActions.className = "cp-actions";
    topActions.append(actionButton("Sign out", async () => {
      try { await request(`${productPath}/logout`, { method: "POST", idempotencyKey: idempotencyKey("logout") }); } catch { /* clear the local session even if the network is gone */ }
      clearSession();
      renderAuth();
      setStatus("Signed out.", "ok");
    }, "danger"));
    top.append(topActions);
    shell.append(top, status);
    if (recoverySecret) {
      const warning = node("p", `Recovery secret: ${recoverySecret}`);
      warning.className = "cp-note";
      shell.append(warning);
    }

    const grid = node("div");
    grid.className = "cp-grid";
    const main = node("div");
    main.className = "cp-stack";
    const accountCard = node("div");
    accountCard.className = "cp-card";
    accountCard.append(node("h3", "Account"));
    const accountInfo = node("p", "Loading account details…");
    accountInfo.className = "cp-meta";
    accountCard.append(accountInfo);
    main.append(accountCard);

    const contentCard = node("div");
    contentCard.className = "cp-card";
    contentCard.append(node("h3", "Save your own menu or training text"));
    const form = node("form");
    form.className = "cp-form";
    const titleInput = node("input");
    titleInput.required = true;
    titleInput.setAttribute("aria-label", "Content title");
    titleInput.maxLength = 160;
    titleInput.placeholder = "Title, for example: Spring menu briefing";
    const kind = node("select");
    kind.innerHTML = `<option value="text">Own text</option><option value="training">Training notes</option>`;
    const kindLabel = node("label");
    kindLabel.className = "cp-label";
    kindLabel.append(node("span", "Type"), kind);
    const textInput = node("textarea");
    textInput.required = true;
    textInput.setAttribute("aria-label", "Training source text");
    textInput.maxLength = 100_000;
    textInput.placeholder = "Paste your own menu, checklist, or training material here. Unicode is kept as written.";
    const draftStatus = node("small");
    draftStatus.className = "cp-meta";
    try {
      const draft = JSON.parse((draftKey() ? localStorage.getItem(draftKey()!) : null) ?? "null") as { title?: string; text?: string; kind?: string } | null;
      if (draft) {
        titleInput.value = draft.title ?? "";
        textInput.value = draft.text ?? "";
        if (draft.kind === "training") kind.value = "training";
        draftStatus.textContent = "Restored a local draft.";
      }
    } catch { draftStatus.textContent = "Local drafts are unavailable in this browser."; }
    const persistDraft = () => {
      if (!stillCurrent()) return;
      try {
        if (!draftKey()) return;
        localStorage.setItem(draftKey()!, JSON.stringify({ title: titleInput.value, text: textInput.value, kind: kind.value }));
        draftStatus.textContent = "Draft saved locally.";
      } catch { draftStatus.textContent = "Could not save the local draft."; }
    };
    titleInput.addEventListener("input", persistDraft);
    textInput.addEventListener("input", persistDraft);
    kind.addEventListener("change", persistDraft);
    const setupActions = node("div");
    setupActions.className = "cp-actions";
    const setupHint = node("p", "Optional: dictate or paste notes, export the source for your signed-in Codex/Claude connector, then import its curriculum. Review before saving; nothing is sent to an AI automatically.");
    setupHint.className = "cp-meta";
    const exportSource = actionButton("Export source for Codex / Claude", () => {
      if (!textInput.value.trim()) { setStatus("Paste or dictate your source material first.", "warn"); return; }
      if (textInput.value.length > 30_000) { setStatus("Use up to 30,000 characters for one AI curriculum.", "warn"); return; }
      const url = URL.createObjectURL(new Blob([textInput.value], { type: "text/plain;charset=utf-8" }));
      const link = node("a"); link.href = url; link.download = "menu-source.txt"; link.click(); URL.revokeObjectURL(url);
      setStatus("Source downloaded. Run the connector on your own computer, then import curriculum.json.", "ok");
    });
    const importInput = node("input"); importInput.type = "file"; importInput.accept = ".json,application/json"; importInput.hidden = true;
    const importCurriculum = actionButton("Import AI curriculum", () => importInput.click());
    importInput.addEventListener("change", async () => {
      const file = importInput.files?.[0]; if (!file) return;
      try {
        if (file.size > 256 * 1024) throw new Error("Use a curriculum file smaller than 256 KB.");
        const raw = await file.text();
        if (!stillCurrent()) return;
        const curriculum = parseCurriculum(JSON.parse(raw));
        titleInput.value = curriculum.title; textInput.value = curriculumText(curriculum); kind.value = "training"; persistDraft();
        setStatus(`Imported ${curriculum.lessons.length} lessons from ${curriculum.provider === "codex" ? "Codex" : "Claude Code"}. Review the draft, then save.`, "ok");
      } catch (error) { setStatus(error instanceof Error ? error.message : "Could not import this curriculum.", "error"); }
      finally { importInput.value = ""; }
    });
    type Speech = { continuous: boolean; interimResults: boolean; lang: string; start(): void; abort(): void; onresult: ((event: { resultIndex: number; results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null; onerror: (() => void) | null; onend: (() => void) | null };
    const host = window as Window & { SpeechRecognition?: new () => Speech; webkitSpeechRecognition?: new () => Speech };
    const Recognizer = host.SpeechRecognition ?? host.webkitSpeechRecognition;
    let dictation: Speech | undefined;
    const stopDictation = () => { const active = dictation; dictation = undefined; active?.abort(); dictate.textContent = "Dictate training notes"; dictate.setAttribute("aria-pressed", "false"); };
    const dictate = actionButton("Dictate training notes", () => {
      if (dictation) { stopDictation(); return; }
      if (!Recognizer) return;
      options.onDictationStart?.();
      const speech = new Recognizer(); dictation = speech; speech.continuous = false; speech.interimResults = false; speech.lang = "en-US";
      speech.onresult = event => {
        if (dictation !== speech || !stillCurrent()) return;
        const text = event.results[event.resultIndex]?.[0]?.transcript.trim();
        if (text) { textInput.value = `${textInput.value}${textInput.value ? "\n" : ""}${text}`.slice(0, 100_000); kind.value = "training"; persistDraft(); setStatus("Dictation added to your draft. Review before saving or exporting.", "ok"); }
      };
      speech.onend = () => { if (dictation === speech) stopDictation(); };
      speech.onerror = () => { if (dictation === speech) { stopDictation(); setStatus("Could not use speech recognition. Type notes or import a WAV voice memo instead.", "warn"); } };
      try { speech.start(); dictate.textContent = "Listening · tap to stop"; dictate.setAttribute("aria-pressed", "true"); setStatus("Your browser may send audio to its speech provider. One utterance only; nothing is saved automatically.", "warn"); }
      catch { stopDictation(); setStatus("Microphone unavailable. You can still type or import a voice memo.", "warn"); }
    });
    dictate.disabled = !Recognizer;
    dictate.setAttribute("aria-pressed", "false");
    cleanup.push(stopDictation);
    const voiceInput = node("input"); voiceInput.type = "file"; voiceInput.accept = ".wav,audio/wav"; voiceInput.hidden = true;
    const importVoice = actionButton("Import voice memo (.wav)", () => voiceInput.click());
    voiceInput.addEventListener("change", async () => {
      const file = voiceInput.files?.[0]; if (!file) return;
      try {
        if (file.size < 3200 || file.size > 960000) throw new Error("Choose a short 16 kHz mono PCM WAV voice memo (up to about 29 seconds). The server discards audio after transcription.");
        importVoice.disabled = true; setStatus("Transcribing your voice memo. Audio is temporary; review the resulting text.", "warn");
        const response = await fetch(`${apiBase}/api/voice?purpose=ptt`, { method: "POST", headers: { "content-type": "audio/wav", "x-omotenashi-device": `curriculum-${accountId.slice(0, 32)}` }, body: file, signal: AbortSignal.timeout(70_000) });
        const result = await response.json();
        if (!stillCurrent()) return;
        if (!response.ok || typeof result.text !== "string" || !result.text.trim()) throw new Error("Could not transcribe that memo. Try a clear short 16 kHz mono PCM WAV file, or type your notes.");
        textInput.value = `${textInput.value}${textInput.value ? "\n" : ""}${result.text}`.slice(0, 100_000); kind.value = "training"; persistDraft();
        setStatus("Voice memo added to your draft. Review, then save or export for Codex / Claude.", "ok");
      } catch (error) { setStatus(error instanceof Error ? error.message : "Voice memo unavailable.", "error"); }
      finally { voiceInput.value = ""; importVoice.disabled = false; }
    });
    setupActions.append(dictate, importVoice, exportSource, importCurriculum, importInput, voiceInput);
    const setupHelp = node("a", "Codex / Claude setup (local subscription connector)");
    setupHelp.href = "https://github.com/sonozaki7/omotenashi/tree/main/tools/curriculum-connector"; setupHelp.target = "_blank"; setupHelp.rel = "noopener noreferrer";
    const save = actionButton("Save to my Free account", async () => {
      setStatus("Saving…");
      try {
        await request(`${productPath}/content`, { method: "POST", body: JSON.stringify({ title: titleInput.value, text: textInput.value, kind: kind.value }), idempotencyKey: idempotencyKey("content") });
        if (!stillCurrent()) return;
        try { if (draftKey()) localStorage.removeItem(draftKey()!); } catch { /* cloud copy is already saved */ }
        titleInput.value = "";
        textInput.value = "";
        draftStatus.textContent = "Saved to your account.";
        setStatus("Saved. Free accounts can keep personal content without payment.", "ok");
        await loadDocuments();
      } catch (error) { setStatus(error instanceof Error ? error.message : "Could not save text.", "error"); }
    }, "primary");
    form.addEventListener("submit", (event) => { event.preventDefault(); save.click(); });
    form.append(titleInput, kindLabel, textInput, draftStatus, setupHint, setupActions, setupHelp, save);
    contentCard.append(form);
    main.append(contentCard);

    const readerCard = node("div");
    readerCard.className = "cp-card";
    readerCard.append(node("h3", "Personal reader"), node("p", "Read your saved material on this phone and, when connected, on the actual Even G2. English is the default; your own Unicode text stays unchanged."));
    readerCard.append(actionButton("Read training notes", () => openReader("Personal reader training notes", ownNotes), "primary"));
    main.append(readerCard);
    grid.append(main);

    const side = node("div");
    side.className = "cp-stack";
    const docsCard = node("div");
    docsCard.className = "cp-card";
    docsCard.append(node("h3", "Saved content"));
    const list = node("ul");
    list.className = "cp-list";
    docsCard.append(list);
    side.append(docsCard);

    const manage = node("div");
    manage.className = "cp-card";
    manage.append(node("h3", "Plan, usage, and venue"));
    const plan = node("p", "Checking plan…");
    plan.className = "cp-meta";
    manage.append(plan);
    const workspaceSelect = node("select");
    workspaceSelect.setAttribute("aria-label", "Selected workspace");
    const workspaceLabel = node("label");
    workspaceLabel.className = "cp-label";
    workspaceLabel.append(node("span", "Selected workspace"), workspaceSelect);
    manage.append(workspaceLabel);
    const venueForm = node("form");
    venueForm.className = "cp-form";
    const venueName = node("input");
    venueName.placeholder = "New venue name";
    venueName.setAttribute("aria-label", "New venue name");
    venueName.maxLength = 100;
    const createVenue = actionButton("Create venue", async () => {
      try {
        setStatus("Creating venue…");
        const result = await request(`${productPath}/workspaces`, { method: "POST", body: JSON.stringify({ name: venueName.value }), idempotencyKey: idempotencyKey("workspace") });
        if (!stillCurrent()) return;
        workspaceId = String(result.workspaceId);
        saveSession(token, workspaceId);
        venueName.value = "";
        setStatus("Venue created. Select it and upgrade when billing is available.", "ok");
        await loadAccount();
      } catch (error) { setStatus(error instanceof Error ? error.message : "Could not create venue.", "error"); }
    }, "primary");
    venueForm.addEventListener("submit", (event) => { event.preventDefault(); createVenue.click(); });
    venueForm.append(venueName, createVenue);
    manage.append(venueForm);
    const billingMessage = node("p");
    billingMessage.className = "cp-note";
    manage.append(billingMessage);
    const billingAction = actionButton("Upgrade to Venue", () => undefined, "primary");
    billingAction.disabled = true;
    manage.append(billingAction);
    const usage = node("p", "Usage: checking…");
    usage.className = "cp-meta";
    manage.append(usage);
    const exportButton = actionButton("Export my content", async () => {
      try {
        const result = await request(`${productPath}/export`);
        if (!stillCurrent()) return;
        const blob = new Blob([JSON.stringify(result, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const link = node("a");
        link.href = url;
        link.download = `${options.product}-export.json`;
        link.click();
        URL.revokeObjectURL(url);
        setStatus("Export downloaded.", "ok");
      } catch (error) { setStatus(error instanceof Error ? error.message : "Export failed.", "error"); }
    });
    manage.append(exportButton);
    const deleteButton = actionButton("Delete account", async () => {
      const password = window.prompt("Enter your password to permanently delete this account.");
      if (password === null) return;
      try {
        await request(`${productPath}/account`, { method: "DELETE", body: JSON.stringify({ password }), idempotencyKey: idempotencyKey("account-delete") });
        if (!stillCurrent()) return;
        clearSession();
        renderAuth();
        setStatus("Account deleted.", "ok");
      } catch (error) { setStatus(error instanceof Error ? error.message : "Account deletion failed.", "error"); }
    }, "danger");
    manage.append(deleteButton);
    side.append(manage);
    grid.append(side);
    shell.append(grid);

    let documents: DocumentRecord[] = [];

    const loadDocuments = async () => {
      try {
        const result = await request(`${productPath}/content`);
        if (!stillCurrent()) return;
        documents = Array.isArray(result.documents) ? result.documents : [];
        list.replaceChildren();
        documents.forEach((document) => {
          const item = node("li");
          item.className = "cp-document";
          const label = node("div");
          label.append(node("strong", document.title), node("small", `${document.kind === "training" ? "Training" : "Text"}${document.updatedAt ? ` · ${new Date(document.updatedAt).toLocaleDateString()}` : ""}`));
          const actions = node("div");
          actions.className = "cp-actions";
          actions.append(actionButton("Read", () => openReader(document.title, document.text)), actionButton("Delete", async () => {
            if (!window.confirm("Delete this saved content?")) return;
            try {
              await request(`${productPath}/content/${encodeURIComponent(document.id)}`, { method: "DELETE", idempotencyKey: idempotencyKey("content-delete") });
              setStatus("Content deleted.", "ok");
              await loadDocuments();
            } catch (error) { setStatus(error instanceof Error ? error.message : "Could not delete content.", "error"); }
          }, "danger"));
          item.append(label, actions);
          list.append(item);
        });
        if (!documents.length) list.append(node("li", "No saved content yet. Add your own menu or training notes above."));
        accountInfo.textContent = accountInfo.textContent.replace(/ · \d+ saved items$/, ` · ${documents.length} saved items`);
      } catch (error) { setStatus(error instanceof Error ? error.message : "Could not load saved content.", "error"); }
    };

    const loadAccount = async () => {
      try {
        const config = await request(`${productPath}/config`);
        const me = await request(`${productPath}/me${workspaceId ? `?workspace=${encodeURIComponent(workspaceId)}` : ""}`);
        if (!stillCurrent()) return;
        accountId = String(me.account.id);
        if (!viewAccount) viewAccount = accountId;
        try { localStorage.setItem(CUSTOMER_ACCOUNT_KEY, accountId); } catch { /* optional preference */ }
        const workspaces = (Array.isArray(me.workspaces) ? me.workspaces : []) as Workspace[];
        workspaceSelect.replaceChildren();
        workspaces.forEach((workspace) => {
          const option = node("option", `${workspace.name} · ${workspace.kind === "venue" ? "venue" : "personal"}`);
          option.value = workspace.id;
          option.selected = workspace.id === workspaceId;
          workspaceSelect.append(option);
        });
        if (!workspaceId && workspaces[0]) workspaceId = workspaces[0].id;
        if (workspaceId && !workspaces.some((item) => item.id === workspaceId)) workspaceId = workspaces[0]?.id;
        try { if (workspaceId) localStorage.setItem(CUSTOMER_WORKSPACE_KEY, workspaceId); } catch { /* optional preference */ }
        const access = me.access ?? {};
        const selected = workspaces.find((item) => item.id === workspaceId);
        const activeVenue = selected?.kind === "venue" && access.planId === "venue" && ["active", "trialing"].includes(String(access.status));
        const allowance = access.allowances?.voiceSeconds;
        plan.textContent = `Plan: ${access.planId ?? "free"} · status: ${access.status ?? "free"}${activeVenue ? " · venue team enabled" : ""}`;
        usage.textContent = `Usage: ${allowance === undefined ? "Free personal practice" : `${me.usage?.voiceSeconds?.used ?? 0} of ${allowance} voice seconds used`}.`;
        if (!config.billingEnabled) {
          billingMessage.textContent = "Paid billing is unavailable while the Qolso billing account is being prepared. Free accounts and personal saved content work now.";
          billingMessage.className = "cp-note cp-status warn";
          billingAction.disabled = true;
        } else if (activeVenue) {
          billingMessage.textContent = "Your paid venue plan is active. Manage it through the secure billing portal.";
          billingAction.textContent = "Manage subscription";
          billingAction.disabled = false;
          billingAction.onclick = async () => {
            try {
              const result = await request(`${productPath}/billing/portal?workspace=${encodeURIComponent(workspaceId!)}`, { method: "POST", idempotencyKey: idempotencyKey("portal") });
              if (typeof result.url === "string") window.location.assign(result.url);
            } catch (error) { setStatus(error instanceof Error ? error.message : "Billing portal unavailable.", "error"); }
          };
        } else if (selected?.kind === "venue") {
          billingMessage.textContent = config.billingMode === "test" ? `Test payments only. No money is charged and your real plan stays Free.${me.testSubscription ? ` Test subscription: ${me.testSubscription.status}.` : ""}` : "Venue is $2.99/month. Open secure checkout to subscribe.";
          billingAction.textContent = config.billingMode === "test" ? (me.testSubscription ? "Manage test subscription" : "Test checkout · no charge") : "Upgrade · $2.99/month";
          billingAction.disabled = false;
          billingAction.onclick = async () => {
            try {
              const isTest = config.billingMode === "test";
              const path = isTest && me.testSubscription ? "/billing/portal" : "/checkout";
              const result = await request(`${productPath}${path}?workspace=${encodeURIComponent(workspaceId!)}`, { method: "POST", body: JSON.stringify({ plan: "venue", interval: "month", acknowledgeTest: isTest }), idempotencyKey: idempotencyKey("checkout") });
              if (typeof result.url === "string") window.location.assign(result.url);
            } catch (error) { setStatus(error instanceof Error ? error.message : "Upgrade page unavailable.", "error"); }
          };
        } else {
          billingMessage.textContent = "Create and select a venue to prepare team access. The paid venue plan is not active yet.";
          billingAction.disabled = true;
        }
        notifySession(activeVenue);
        accountInfo.textContent = `Signed in as ${me.account?.email ?? "your account"} · ${documents.length} saved items`;
      } catch (error) {
        const failure = error as Error & { status?: number };
        if (failure.status === 401) {
          clearSession();
          renderAuth();
          setStatus("Your session expired. Sign in again.", "warn");
          return;
        }
        setStatus(error instanceof Error ? error.message : "Could not load account.", "error");
      }
    };
    workspaceSelect.addEventListener("change", () => {
      workspaceId = workspaceSelect.value || undefined;
      saveSession(token, workspaceId);
      void loadAccount();
    });
    void loadDocuments();
    void loadAccount();
  };

  if (token) renderAccount();
  else renderAuth();

  return {
    destroy() {
      cleanup.forEach((fn) => fn());
      options.readerAdapter?.close?.();
      root.remove();
    },
    pauseReader() { readerPause?.(); },
    resumeReader() { readerResume?.(); },
  };
}

export default mountCustomerPanel;
