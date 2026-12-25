#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/7ed0153e7335a6cd31a4c7d9ae5c46ab88ecb973bc3987c9838120670fe0d89d/contract';
import endContract from '../../snapshots/7ed0153e7335a6cd31a4c7d9ae5c46ab88ecb973bc3987c9838120670fe0d89d/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  col,
  fn,
  lit,
  primaryKey,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<never, End> {
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createSchema({ schema: 'public' }),
      this.createTable({
        schema: 'public',
        table: 'ActionExecution',
        columns: [
          col('attempts', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('authorization', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('baseline', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('created', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('digest', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('evidence', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('operation', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('payload', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('revision', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('shipment', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('tenant', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'IngestionReceipt',
        columns: [
          col('attempts', 'int4', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('digest', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('identity', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('received', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('source', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('tenant', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'Job',
        columns: [
          col('attempts', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('available', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('dedupe', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('error', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('expires', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('generation', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('owner', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('ref', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', {
            notNull: true,
            default: lit('READY'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('tenant', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'NDREvent',
        columns: [
          col('category', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('occurred', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('reason', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('shipment', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('source', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('tenant', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'RateLimitReservation',
        columns: [
          col('cooldown', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('slots', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'RescueCase',
        columns: [
          col('created', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('event', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('shipment', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('tenant', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'Shipment',
        columns: [
          col('awb', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('tenant', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('verified', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'SyncRun',
        columns: [
          col('error', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('filter', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('finished', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('pages', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('started', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('tenant', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('total', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'Tenant',
        columns: [
          col('credential', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'TimelineEvent',
        columns: [
          col('dedupe', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('occurred', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('recorded', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('ref', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('shipment', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('source', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('tenant', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addUnique({
        schema: 'public',
        table: 'ActionExecution',
        constraint: 'ActionExecution_tenant_key_key',
        columns: ['tenant', 'key'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'ActionExecution',
        constraint: 'ActionExecution_tenant_operation_revision_key',
        columns: ['tenant', 'operation', 'revision'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'IngestionReceipt',
        constraint: 'IngestionReceipt_tenant_source_identity_key',
        columns: ['tenant', 'source', 'identity'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Job',
        constraint: 'Job_tenant_dedupe_key',
        columns: ['tenant', 'dedupe'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'NDREvent',
        constraint: 'NDREvent_tenant_id_key',
        columns: ['tenant', 'id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'NDREvent',
        constraint: 'NDREvent_tenant_source_key',
        columns: ['tenant', 'source'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'RescueCase',
        constraint: 'RescueCase_tenant_event_key',
        columns: ['tenant', 'event'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Shipment',
        constraint: 'Shipment_tenant_awb_key',
        columns: ['tenant', 'awb'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Shipment',
        constraint: 'Shipment_tenant_id_key',
        columns: ['tenant', 'id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'TimelineEvent',
        constraint: 'TimelineEvent_tenant_dedupe_key',
        columns: ['tenant', 'dedupe'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ActionExecution',
        index: 'ActionExecution_tenant_idx_5ab6396c',
        columns: ['tenant'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ActionExecution',
        index: 'ActionExecution_tenant_shipment_idx_933593ba',
        columns: ['tenant', 'shipment'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ActionExecution',
        index: 'ActionExecution_tenant_shipment_status_idx_2e9cbf69',
        columns: ['tenant', 'shipment', 'status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'IngestionReceipt',
        index: 'IngestionReceipt_tenant_idx_5ab6396c',
        columns: ['tenant'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Job',
        index: 'Job_tenant_expires_idx_4969084c',
        columns: ['tenant', 'expires'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Job',
        index: 'Job_tenant_idx_5ab6396c',
        columns: ['tenant'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Job',
        index: 'Job_tenant_status_available_idx_402b3eb3',
        columns: ['tenant', 'status', 'available'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'NDREvent',
        index: 'NDREvent_tenant_idx_5ab6396c',
        columns: ['tenant'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'NDREvent',
        index: 'NDREvent_tenant_shipment_idx_933593ba',
        columns: ['tenant', 'shipment'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'RescueCase',
        index: 'RescueCase_tenant_idx_5ab6396c',
        columns: ['tenant'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'RescueCase',
        index: 'RescueCase_tenant_shipment_idx_933593ba',
        columns: ['tenant', 'shipment'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'RescueCase',
        index: 'RescueCase_tenant_status_idx_38fe572c',
        columns: ['tenant', 'status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Shipment',
        index: 'Shipment_tenant_idx_5ab6396c',
        columns: ['tenant'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'SyncRun',
        index: 'SyncRun_tenant_idx_5ab6396c',
        columns: ['tenant'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'TimelineEvent',
        index: 'TimelineEvent_tenant_idx_5ab6396c',
        columns: ['tenant'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'TimelineEvent',
        index: 'TimelineEvent_tenant_shipment_idx_933593ba',
        columns: ['tenant', 'shipment'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'TimelineEvent',
        index: 'TimelineEvent_tenant_shipment_recorded_id_idx_b9f9da4a',
        columns: ['tenant', 'shipment', 'recorded', 'id'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ActionExecution',
        foreignKey: {
          name: 'ActionExecution_tenant_fkey',
          columns: ['tenant'],
          references: { schema: 'public', table: 'Tenant', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ActionExecution',
        foreignKey: {
          name: 'ActionExecution_tenant_shipment_fkey',
          columns: ['tenant', 'shipment'],
          references: { schema: 'public', table: 'Shipment', columns: ['tenant', 'id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'IngestionReceipt',
        foreignKey: {
          name: 'IngestionReceipt_tenant_fkey',
          columns: ['tenant'],
          references: { schema: 'public', table: 'Tenant', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Job',
        foreignKey: {
          name: 'Job_tenant_fkey',
          columns: ['tenant'],
          references: { schema: 'public', table: 'Tenant', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'NDREvent',
        foreignKey: {
          name: 'NDREvent_tenant_fkey',
          columns: ['tenant'],
          references: { schema: 'public', table: 'Tenant', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'NDREvent',
        foreignKey: {
          name: 'NDREvent_tenant_shipment_fkey',
          columns: ['tenant', 'shipment'],
          references: { schema: 'public', table: 'Shipment', columns: ['tenant', 'id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'RescueCase',
        foreignKey: {
          name: 'RescueCase_tenant_fkey',
          columns: ['tenant'],
          references: { schema: 'public', table: 'Tenant', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'RescueCase',
        foreignKey: {
          name: 'RescueCase_tenant_shipment_fkey',
          columns: ['tenant', 'shipment'],
          references: { schema: 'public', table: 'Shipment', columns: ['tenant', 'id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'RescueCase',
        foreignKey: {
          name: 'RescueCase_tenant_event_fkey',
          columns: ['tenant', 'event'],
          references: { schema: 'public', table: 'NDREvent', columns: ['tenant', 'id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Shipment',
        foreignKey: {
          name: 'Shipment_tenant_fkey',
          columns: ['tenant'],
          references: { schema: 'public', table: 'Tenant', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'SyncRun',
        foreignKey: {
          name: 'SyncRun_tenant_fkey',
          columns: ['tenant'],
          references: { schema: 'public', table: 'Tenant', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'TimelineEvent',
        foreignKey: {
          name: 'TimelineEvent_tenant_fkey',
          columns: ['tenant'],
          references: { schema: 'public', table: 'Tenant', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'TimelineEvent',
        foreignKey: {
          name: 'TimelineEvent_tenant_shipment_fkey',
          columns: ['tenant', 'shipment'],
          references: { schema: 'public', table: 'Shipment', columns: ['tenant', 'id'] },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
