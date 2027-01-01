// A value to drag: a thick rounded track that fills up, with no knob. Underneath it is the browser's own range (keyboard, screen readers).
import { useState, type InputHTMLAttributes } from "react";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { min: number; max: number; testId?: string };

export const Bar = ({ testId, className = "", value, defaultValue, onChange, min, max, ...rest }: Props) => {
  const [own, setOwn] = useState(Number(defaultValue ?? min));
  const at = Math.min(1, Math.max(0, (Number(value ?? own) - min) / (max - min)));
  return (
    <span className={`bar ${className}`} style={{ "--at": at } as React.CSSProperties}>
      <i />
      <input {...rest} type="range" min={min} max={max} {...(value === undefined ? { defaultValue } : { value })} onChange={(e) => { setOwn(Number(e.target.value)); onChange?.(e); }} data-testid={testId} />
    </span>
  );
};
