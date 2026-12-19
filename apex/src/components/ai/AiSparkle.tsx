import React from 'react';

/** The animated AI button: a softly spinning gradient ring with a sparkle. */
export const AiSparkle: React.FC<{ onClick: () => void; size?: number; className?: string }> = ({ onClick, size = 34, className = '' }) => (
  <button
    type="button"
    title="AI assistant"
    aria-label="AI assistant"
    onClick={onClick}
    className={`ai-orb relative shrink-0 rounded-full ${className}`}
    style={{ width: size, height: size }}
  >
    <span className="ai-orb-ring" />
    <svg viewBox="0 0 24 24" className="ai-orb-star" width={size * 0.5} height={size * 0.5} fill="currentColor" aria-hidden>
      <path d="M12 2c.6 4.9 2.6 7.4 8 8-5.4.6-7.4 3.1-8 8-.6-4.9-2.6-7.4-8-8 5.4-.6 7.4-3.1 8-8z" />
      <path d="M19 14c.3 2.2 1.1 3 3 3.3-1.9.3-2.7 1.1-3 3.3-.3-2.2-1.1-3-3-3.3 1.9-.3 2.7-1.1 3-3.3z" opacity=".8" />
    </svg>
  </button>
);
