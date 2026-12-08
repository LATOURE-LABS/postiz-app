import {
  condition,
  continueAsNew,
  proxyActivities,
  setHandler,
  sleep,
} from '@temporalio/workflow';
import { Email, emailSignal } from '@gitroom/orchestrator/signals/email.signal';
import { EmailActivity } from '@gitroom/orchestrator/activities/email.activity';

const { digestEmails, sendEmailAsync } = proxyActivities<EmailActivity>({
  startToCloseTimeout: '10 minute',
  taskQueue: 'main',
  cancellationType: 'ABANDON',
  retry: {
    maximumAttempts: 3,
    backoffCoefficient: 1,
    initialInterval: '2 minutes',
  },
});

// The hourly digest of an organization, as digestEmailWorkflow, except that
// an e-mail about a channel only goes to the members who see that channel:
// the activity writes the digest of each member.
export async function digestEmailWorkflowV2({
  organizationId,
  queue = [],
}: {
  organizationId: string;
  queue?: Email[];
}) {
  setHandler(emailSignal, (data) => {
    queue.push(...data);
  });

  while (true) {
    await condition(() => queue.length > 0);
    await sleep(3600000);

    // Take a snapshot batch and immediately clear queue.
    const batch = queue.splice(0, queue.length);
    queue = [];

    for (const email of await digestEmails(organizationId, batch)) {
      await sendEmailAsync(email.to, email.subject, email.html, 'bottom');
    }

    return await continueAsNew({
      organizationId,
      queue,
    });
  }
}
