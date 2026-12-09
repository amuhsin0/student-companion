import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { Queue, Worker } from 'bullmq';
import { CONFIG, type Config } from '../config.js';
import { PlannerService } from './planner.service.js';

const QUEUE = 'planner';
const SWEEP = 'sweep';

/**
 * Hourly roll-forward: at five past every hour, replans each student whose day has turned
 * over in their own time zone, so missed sessions move and the plan always starts today.
 * Runs only when REDIS_URL is set. Without it, a plan still rolls forward when it is opened
 * (PlannerService.view) and after any change.
 */
@Injectable()
export class PlannerQueue implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('PlannerQueue');
  private queue?: Queue;
  private worker?: Worker;

  constructor(@Inject(CONFIG) private readonly config: Config, private readonly planner: PlannerService) {}

  async onModuleInit() {
    if (!this.config.REDIS_URL) {
      if (this.config.NODE_ENV !== 'test') this.log.warn('REDIS_URL is not set: the hourly planner roll-forward is off');
      return;
    }
    const { Queue, Worker } = await import('bullmq');
    const connection = { url: this.config.REDIS_URL };
    this.queue = new Queue(QUEUE, { connection });
    // One scheduler however many API instances start; BullMQ keeps it unique by id.
    await this.queue.upsertJobScheduler('planner-hourly', { pattern: '5 * * * *' }, { name: SWEEP, opts: { removeOnComplete: 50, removeOnFail: 200 } });
    this.worker = new Worker(
      QUEUE,
      async (job) => {
        if (job.name !== SWEEP) return;
        const r = await this.planner.sweep();
        this.log.log(`Planner sweep: ${r.replanned} replanned, ${r.failed} failed, ${r.checked} checked`);
        return r;
      },
      { connection, concurrency: 1 },
    );
    this.worker.on('failed', (job, err) => this.log.error(`Planner job ${job?.id} failed: ${err.message}`));
  }

  async onModuleDestroy() {
    await this.worker?.close();
    await this.queue?.close();
  }
}
