#!/usr/bin/env node
/**
 * Nightly backup: iterate hosts, pull tgz over SSH, pg_dump admin DB,
 * prune files older than 7 days.
 *
 * Invoked by cron (see install.sh).
 */
import { runNightlyBackup } from '../src/lib/backup';

runNightlyBackup()
  .then(() => {
    console.log('[backup] done');
    process.exit(0);
  })
  .catch((err) => {
    console.error('[backup] fatal', err);
    process.exit(1);
  });
