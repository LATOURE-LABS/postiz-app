import { Connection } from '@temporalio/client';

const PAUSE = 3000;

// The workers connect once, when the app starts: if Temporal is not there yet
// (both restart together), nothing would run any task until the next restart.
// So the app only starts when Temporal answers for the namespace.
export const waitForTemporal = async (
  connect: () => Promise<Pick<Connection, 'workflowService' | 'close'>> = () =>
    Connection.connect({
      address: process.env.TEMPORAL_ADDRESS || 'localhost:7233',
      ...(process.env.TEMPORAL_TLS === 'true' ? { tls: true } : {}),
      ...(process.env.TEMPORAL_API_KEY
        ? { apiKey: process.env.TEMPORAL_API_KEY }
        : {}),
      connectTimeout: 5000,
    }),
  pause = PAUSE
) => {
  const namespace = process.env.TEMPORAL_NAMESPACE || 'default';
  for (let attempt = 1; ; attempt++) {
    try {
      const connection = await connect();
      try {
        await connection.workflowService.describeNamespace({ namespace });
      } finally {
        await connection.close();
      }
      return attempt;
    } catch (err) {
      // the first failures are normal, then one line per minute
      if (attempt === 1 || attempt % 20 === 0) {
        console.warn(
          `Waiting for Temporal (attempt ${attempt}): ${(err as Error).message}`
        );
      }
      await new Promise((resolve) => setTimeout(resolve, pause));
    }
  }
};
