import { continueAsNew, proxyActivities, sleep, workflowInfo } from '@temporalio/workflow';
import { IntegrationsActivity } from '@gitroom/orchestrator/activities/integrations.activity';

const { expirePlans } = proxyActivities<IntegrationsActivity>({
  startToCloseTimeout: '10 minute',
  retry: {
    maximumAttempts: 3,
    backoffCoefficient: 1,
    initialInterval: '2 minutes',
  },
});

// Every hour, removes the plans given by hand that are over
export async function expirePlansWorkflow() {
  let loops = 0;
  await expirePlans();
  while (true) {
    await sleep('1 hour');

    // Keep the history small, the new run checks immediately so the cadence is kept
    if (++loops >= 20 || workflowInfo().historyLength > 1000) {
      return await continueAsNew<typeof expirePlansWorkflow>();
    }

    await expirePlans();
  }
}
