import {
  continueAsNew,
  proxyActivities,
  sleep,
  workflowInfo,
} from '@temporalio/workflow';
import type { IntegrationsActivity } from '@gitroom/orchestrator/activities/integrations.activity';

const { saveDailyStats } = proxyActivities<IntegrationsActivity>({
  startToCloseTimeout: '30 minute',
  retry: {
    maximumAttempts: 3,
    backoffCoefficient: 1,
    initialInterval: '2 minutes',
  },
});

// The hour (UTC) of the nightly run
const RUN_HOUR = 2;

// Time left until the next run, the workflow clock is replay safe
function untilNextRun() {
  const now = new Date();
  const next = new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate(),
      RUN_HOUR
    )
  );
  if (next.getTime() <= now.getTime()) {
    next.setUTCDate(next.getUTCDate() + 1);
  }
  return next.getTime() - now.getTime();
}

// Each night: the statistics of every channel are saved day by day, the
// days the platform still gives and that are not saved yet
export async function dailyStatsWorkflow() {
  let loops = 0;
  while (true) {
    await sleep(untilNextRun());

    // one page of channels an activity; a failed night is tried again the
    // next one, the workflow keeps going
    try {
      let cursor: string | null = null;
      do {
        cursor = await saveDailyStats({ cursor: cursor || undefined });
      } while (cursor);
    } catch (err) {
      /** the next night **/
    }

    // keep the history small
    if (++loops >= 30 || workflowInfo().continueAsNewSuggested) {
      return await continueAsNew<typeof dailyStatsWorkflow>();
    }
  }
}
