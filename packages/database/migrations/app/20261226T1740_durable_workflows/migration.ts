#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/0d19162f1c32663fed215ff218eb0d7f536618e64a28a9a45881f7a9e86028e2/contract';
import startContract from '../../snapshots/0d19162f1c32663fed215ff218eb0d7f536618e64a28a9a45881f7a9e86028e2/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/7e5cfe5e94b01a1c11b2ab23a686f544adb51e868148a7842fd6e6f64275508a/contract';
import endContract from '../../snapshots/7e5cfe5e94b01a1c11b2ab23a686f544adb51e868148a7842fd6e6f64275508a/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  col,
  fn,
  lit,
  primaryKey,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'Reminder',
        columns: [
          col('conversation', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('due', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('initial', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('reason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('sent', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('status', 'text', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('tenant', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addColumn({
        schema: 'public',
        table: 'ActionExecution',
        column: col('checks', 'int4', {
          notNull: true,
          default: lit(0),
          codecRef: { codecId: 'pg/int4@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'ActionExecution',
        column: col('deadline', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'ActionExecution',
        column: col('dispatched', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'ActionExecution',
        column: col('nextCheck', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'ActionExecution',
        column: col('reason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'ActionExecution',
        column: col('verified', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Escalation',
        column: col('active', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Escalation',
        column: col('evidence', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Escalation',
        column: col('owner', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Escalation',
        column: col('updated', 'timestamptz(3)', {
          notNull: true,
          default: fn(sql`now()`),
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Job',
        column: col('failures', 'int4', {
          notNull: true,
          default: lit(0),
          codecRef: { codecId: 'pg/int4@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Job',
        column: col('maximum', 'int4', {
          notNull: true,
          default: lit(5),
          codecRef: { codecId: 'pg/int4@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Job',
        column: col('priority', 'int4', {
          notNull: true,
          default: lit(0),
          codecRef: { codecId: 'pg/int4@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Message',
        column: col('accepted', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Message',
        column: col('delivery', 'text', {
          notNull: true,
          default: lit('VISIBLE'),
          codecRef: { codecId: 'pg/text@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Message',
        column: col('receipt', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Tenant',
        column: col('blocked', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Tenant',
        column: col('heartbeat', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Tenant',
        column: col('stale', 'int4', {
          notNull: true,
          default: lit(0),
          codecRef: { codecId: 'pg/int4@1' },
        }),
      }),
      this.addUnique({
        schema: 'public',
        table: 'Escalation',
        constraint: 'Escalation_tenant_conversation_active_key',
        columns: ['tenant', 'conversation', 'active'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Message',
        constraint: 'Message_tenant_conversation_id_key',
        columns: ['tenant', 'conversation', 'id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Reminder',
        constraint: 'Reminder_tenant_initial_key',
        columns: ['tenant', 'initial'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ActionExecution',
        index: 'ActionExecution_tenant_status_nextCheck_idx_185780d1',
        columns: ['tenant', 'status', 'nextCheck'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Job',
        index: 'Job_status_available_priority_idx_51db0f5d',
        columns: ['status', 'available', 'priority'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Job',
        index: 'Job_status_expires_idx_97707b9d',
        columns: ['status', 'expires'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Reminder',
        index: 'Reminder_tenant_conversation_initial_idx_d975af3f',
        columns: ['tenant', 'conversation', 'initial'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Reminder',
        index: 'Reminder_tenant_status_due_idx_88149914',
        columns: ['tenant', 'status', 'due'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Reminder',
        foreignKey: {
          name: 'Reminder_tenant_conversation_initial_fkey',
          columns: ['tenant', 'conversation', 'initial'],
          references: {
            schema: 'public',
            table: 'Message',
            columns: ['tenant', 'conversation', 'id'],
          },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
