import type { CSSProperties } from "react";

/** The Tally mark: four uprights and a slash. Reads as a tally, not a letter. */
export function TallyMark({
  className,
  style,
}: {
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <svg
      className={className}
      style={style}
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <g fill="currentColor">
        <rect x="4.4" y="4.5" width="2.6" height="19" rx="1.3" />
        <rect x="9.9" y="4.5" width="2.6" height="19" rx="1.3" />
        <rect x="15.4" y="4.5" width="2.6" height="19" rx="1.3" />
        <rect x="20.9" y="4.5" width="2.6" height="19" rx="1.3" />
        <rect
          x="2.2"
          y="13.4"
          width="2.6"
          height="22"
          rx="1.3"
          transform="rotate(-47 3.5 24.4)"
        />
      </g>
    </svg>
  );
}
