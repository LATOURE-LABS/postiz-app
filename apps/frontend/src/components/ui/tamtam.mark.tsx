import React, { FC } from 'react';

// Tamtam brand mark: a talking drum with two sound arcs.
export const TamtamMark: FC<{ size?: number; className?: string }> = ({
  size = 48,
  className,
}) => {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path d="M8 10h18l-4.5 14L26 38H8l4.5-14z" fill="#0297b2" />
      <rect x="6" y="7" width="22" height="4" rx="2" fill="#027186" />
      <rect x="6" y="37" width="22" height="4" rx="2" fill="#027186" />
      <path
        d="M10.5 11l5 13-5 13M23.5 11l-5 13 5 13M17 11v26"
        stroke="#fff"
        strokeOpacity=".55"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
      <path
        d="M32 18a8 8 0 0 1 0 12"
        stroke="#0297b2"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d="M37 13a13 13 0 0 1 0 22"
        stroke="#00b9e2"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
};
