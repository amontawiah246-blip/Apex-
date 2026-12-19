import React from 'react';

/** The "straighten" button: a corner with its angle marked. */
export const AngleIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.7}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M20 5 4 19h17" />
    <path d="M12.5 11.6c1.9 1.7 3 4.4 3 7.4" />
  </svg>
);
