'use client';

import { EventEmitter } from 'events';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import { ChatbaseComponent } from '@gitroom/frontend/components/layout/chatbase.component';
export const supportEmitter = new EventEmitter();
// No Discord community on this install: only the Chatbase widget is kept.
export const Support = () => {
  const { isChatBase } = useVariables();
  if (isChatBase) {
    return <ChatbaseComponent />;
  }
  return null;
};
