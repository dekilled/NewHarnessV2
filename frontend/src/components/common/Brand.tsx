/** LUMNA crystal (public/lumna-crystal.webp) with a soft glow; `glow` tints it with the current mode. */
export const Crystal = ({ size = 28, glow = "#8b78ff" }: { size?: number; glow?: string }) => (
  <img src={`${process.env.PUBLIC_URL || ""}/lumna-crystal.webp`} alt="" width={size} height={size} draggable={false}
    className="shrink-0 select-none object-contain" style={{ width: size, height: size, filter: `drop-shadow(0 0 ${Math.round(size / 3)}px ${glow}66)` }} />
);

/** The LUMNA wordmark: thin, widely spaced capitals, like the startup screen. */
export const Wordmark = ({ className = "" }: { className?: string }) => (
  <span className={`font-light uppercase tracking-[0.32em] ${className}`}>Lumna</span>
);
