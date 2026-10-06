/** Filters a streaming answer for the voice: the special blocks (<<<HARNESS:EDIT …>>> … <<<END>>>,
 *  commands, the card of questions) are for the screen, not to be read aloud. Feed it the pieces as
 *  they arrive; a marker split between two pieces is held back until it is whole. */
export const speakable = () => {
  const OPEN = "<<<HARNESS:";
  const CLOSE = "<<<END>>>";
  let rest = "";
  let inside = false;
  return (piece: string): string => {
    rest += piece;
    let out = "";
    for (;;) {
      if (inside) {
        const end = rest.indexOf(CLOSE);
        if (end < 0) {
          rest = rest.slice(-(CLOSE.length - 1));  // only what could still become the closing marker
          return out;
        }
        rest = rest.slice(end + CLOSE.length);
        inside = false;
        continue;
      }
      const start = rest.indexOf(OPEN);
      if (start >= 0) {
        out += rest.slice(0, start);
        rest = rest.slice(start + OPEN.length);
        inside = true;
        continue;
      }
      // Hold back a tail that may be the start of a marker ("<<<HA").
      let keep = 0;
      for (let k = Math.min(OPEN.length - 1, rest.length); k > 0; k--) {
        if (OPEN.startsWith(rest.slice(-k))) {
          keep = k;
          break;
        }
      }
      out += rest.slice(0, rest.length - keep);
      rest = rest.slice(rest.length - keep);
      return out;
    }
  };
};
