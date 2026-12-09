import { continueAsNew, proxyActivities, sleep, workflowInfo } from '@temporalio/workflow';
import { IntegrationsActivity } from '@gitroom/orchestrator/activities/integrations.activity';

const { checkTokens } = proxyActivities<IntegrationsActivity>({
  startToCloseTimeout: '30 minute',
  retry: {
    maximumAttempts: 3,
    backoffCoefficient: 1,
    initialInterval: '2 minutes',
  },
});

// Every 6 hours, asks the networks whether the channels' tokens still work
export async function checkTokensWorkflow() {
  let loops = 0;
  await checkTokens();
  while (true) {
    await sleep('6 hours');

    // Keep the history small, the new run checks immediately so the cadence is kept
    if (++loops >= 20 || workflowInfo().historyLength > 1000) {
      return await continueAsNew<typeof checkTokensWorkflow>();
    }

    await checkTokens();
  }
}
