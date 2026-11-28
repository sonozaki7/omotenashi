// Practice doesn't need the microphone. If requested, use one utterance from
// the browser's recognizer and stop. Never silently restart after an error.
type Recognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  abort(): void;
  onresult: ((event: { resultIndex: number; results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
};

export function wireBrowserSpeech(say: (text: string) => void, status: HTMLElement) {
  const browser = window as Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  const Speech = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  const button = document.querySelector<HTMLButtonElement>("#mic")!;
  const label = document.querySelector<HTMLElement>("#mic-label")!;
  if (!Speech) {
    button.disabled = true;
    label.textContent = "Mic unavailable · type or tap instead";
    return;
  }
  let active: Recognition | undefined;
  function finish() {
    active = undefined;
    button.setAttribute("aria-pressed", "false");
    label.textContent = "Use my mic";
  }
  function cannotListen() {
    finish();
    status.textContent = "Couldn’t use the mic. You can still type or tap a phrase.";
  }
  button.addEventListener("click", () => {
    if (active) {
      const current = active;
      finish();
      current.abort();
      return;
    }
    const current = new Speech();
    active = current;
    current.continuous = false;
    current.interimResults = false;
    current.lang = "en-US";
    current.onresult = (event) => {
      const phrase = event.results[event.resultIndex]?.[0].transcript.trim();
      if (active === current && phrase) say(phrase);
    };
    current.onend = () => { if (active === current) finish(); };
    current.onerror = () => { if (active === current) cannotListen(); };
    try {
      current.start();
      button.setAttribute("aria-pressed", "true");
      label.textContent = "Listening · tap to stop";
    } catch {
      cannotListen();
    }
  });
}
