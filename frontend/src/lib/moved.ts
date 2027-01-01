// The conversation became a project's: the phone's shell slides to it.
const EVENT = "lumna:moved";
export const conversationMoved = () => window.dispatchEvent(new Event(EVENT));
export const onMoved = (f: () => void) => {
  window.addEventListener(EVENT, f);
  return () => window.removeEventListener(EVENT, f);
};
