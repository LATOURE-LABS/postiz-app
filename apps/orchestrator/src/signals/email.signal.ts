import { defineSignal } from '@temporalio/workflow';

export type Email = {
  message: string;
  title?: string;
  type: 'success' | 'fail' | 'info';
  // the channel it is about: only the members who see it get it
  integrationId?: string;
};

export const emailSignal = defineSignal<[Email[]]>('email');
