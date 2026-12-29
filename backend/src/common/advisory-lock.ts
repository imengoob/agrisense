import { DataSource } from 'typeorm';

/**
 * Runs `task` only if no other API replica is running it, using a MySQL named lock.
 * MySQL releases the lock by itself if the process dies, so a crash cannot block the job.
 */
export async function withAdvisoryLock(
  ds: DataSource,
  name: string,
  task: () => Promise<void>,
): Promise<boolean> {
  const runner = ds.createQueryRunner();
  try {
    const [{ locked }] = await runner.query('SELECT GET_LOCK(?, 0) AS locked', [`agrisense:${name}`]);
    if (Number(locked) !== 1) return false;
    try {
      await task();
      return true;
    } finally {
      await runner.query('SELECT RELEASE_LOCK(?)', [`agrisense:${name}`]);
    }
  } finally {
    await runner.release();
  }
}
