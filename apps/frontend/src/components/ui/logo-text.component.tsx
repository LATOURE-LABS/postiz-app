import React from 'react';
import { TamtamMark } from '@gitroom/frontend/components/ui/tamtam.mark';

// Mark + "Tamtam" wordmark. The wordmark uses the current text color
// (ink on light backgrounds, white on dark ones) and the Lexend app font.
export const LogoTextComponent = () => {
  return (
    <span className="inline-flex items-center gap-[8px]">
      <TamtamMark size={36} className="min-w-[36px]" />
      <span className="text-[26px] font-[600] leading-none tracking-[-0.01em]">
        Tamtam
      </span>
    </span>
  );
};
