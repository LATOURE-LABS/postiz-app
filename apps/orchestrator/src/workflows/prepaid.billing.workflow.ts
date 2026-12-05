import {
  continueAsNew,
  proxyActivities,
  sleep,
  workflowInfo,
} from '@temporalio/workflow';
import type { BillingActivity } from '@gitroom/orchestrator/activities/billing.activity';

const {
  reconcilePendingPayments,
  sendRenewalReminders,
  expirePrepaidSubscriptions,
} = proxyActivities<BillingActivity>({
  startToCloseTimeout: '30 minute',
  retry: {
    maximumAttempts: 3,
    backoffCoefficient: 1,
    initialInterval: '2 minutes',
  },
});

// Prepaid billing (FeexPay), every 6 hours: pending payments are checked,
// then renewal reminders (each one is sent once) and expired subscriptions.
// Payments are confirmed first so that a customer who just paid neither gets
// a reminder nor loses the plan.
export async function prepaidBillingWorkflow() {
  let loops = 0;
  while (true) {
    for (const step of [
      reconcilePendingPayments,
      sendRenewalReminders,
      expirePrepaidSubscriptions,
    ]) {
      try {
        await step();
      } catch (err) {
        /** the next run **/
      }
    }

    await sleep('6 hours');

    // keep the history small
    if (++loops >= 60 || workflowInfo().continueAsNewSuggested) {
      return await continueAsNew<typeof prepaidBillingWorkflow>();
    }
  }
}
