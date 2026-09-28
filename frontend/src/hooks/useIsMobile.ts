import { useEffect, useState } from "react";

const Q = "(max-width: 767px)";

export const useIsMobile = () => {
  const [m, setM] = useState(() => window.matchMedia(Q).matches);
  useEffect(() => {
    const mq = window.matchMedia(Q);
    const f = () => setM(mq.matches);
    mq.addEventListener("change", f);
    return () => mq.removeEventListener("change", f);
  }, []);
  return m;
};
