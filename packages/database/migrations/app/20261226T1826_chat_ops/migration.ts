#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/4ced31053a3d1be80956781dcc2026c0e9336f65df0a25a3ae30557e29355aa1/contract';
import endContract from '../../snapshots/4ced31053a3d1be80956781dcc2026c0e9336f65df0a25a3ae30557e29355aa1/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/7e5cfe5e94b01a1c11b2ab23a686f544adb51e868148a7842fd6e6f64275508a/contract';
import startContract from '../../snapshots/7e5cfe5e94b01a1c11b2ab23a686f544adb51e868148a7842fd6e6f64275508a/contract.json' with { type: 'json' };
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
        table: 'Assignment',
        columns: [
          col('actor', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('conversation', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('ended', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('started', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('tenant', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('version', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'CaseNote',
        columns: [
          col('actor', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('conversation', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('encrypted', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('tenant', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'Outcome',
        columns: [
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('observed', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('occurred', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('shipment', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('tenant', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'PortalChange',
        columns: [
          col('aggregate', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('conversation', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('created', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('tenant', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('topic', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('version', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'PortalGrant',
        columns: [
          col('actor', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('conversation', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('expires', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('purpose', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('revoked', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('role', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('seen', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('tenant', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addColumn({
        schema: 'public',
        table: 'Conversation',
        column: col('assignee', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Message',
        column: col('actor', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Message',
        column: col('clientId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Shipment',
        column: col('brand', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Tenant',
        column: col('environment', 'text', {
          notNull: true,
          default: lit('operational'),
          codecRef: { codecId: 'pg/text@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Tenant',
        column: col('publication', 'int4', {
          notNull: true,
          default: lit(0),
          codecRef: { codecId: 'pg/int4@1' },
        }),
      }),
      this.addUnique({
        schema: 'public',
        table: 'Assignment',
        constraint: 'Assignment_tenant_conversation_version_key',
        columns: ['tenant', 'conversation', 'version'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Message',
        constraint: 'Message_tenant_conversation_clientId_key',
        columns: ['tenant', 'conversation', 'clientId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Outcome',
        constraint: 'Outcome_tenant_shipment_kind_occurred_key',
        columns: ['tenant', 'shipment', 'kind', 'occurred'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'PortalChange',
        constraint: 'PortalChange_tenant_version_key',
        columns: ['tenant', 'version'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Assignment',
        index: 'Assignment_tenant_conversation_idx_ce341bac',
        columns: ['tenant', 'conversation'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'CaseNote',
        index: 'CaseNote_tenant_conversation_created_idx_818c0de7',
        columns: ['tenant', 'conversation', 'created'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'CaseNote',
        index: 'CaseNote_tenant_conversation_idx_ce341bac',
        columns: ['tenant', 'conversation'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'NDREvent',
        index: 'NDREvent_tenant_occurred_id_idx_d4e96d53',
        columns: ['tenant', 'occurred', 'id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Outcome',
        index: 'Outcome_tenant_shipment_idx_933593ba',
        columns: ['tenant', 'shipment'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'PortalChange',
        index: 'PortalChange_tenant_conversation_version_idx_e29624f3',
        columns: ['tenant', 'conversation', 'version'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'PortalChange',
        index: 'PortalChange_tenant_idx_5ab6396c',
        columns: ['tenant'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'PortalGrant',
        index: 'PortalGrant_tenant_actor_seen_idx_7f07ed88',
        columns: ['tenant', 'actor', 'seen'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'PortalGrant',
        index: 'PortalGrant_tenant_conversation_idx_ce341bac',
        columns: ['tenant', 'conversation'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'PortalGrant',
        index: 'PortalGrant_tenant_idx_5ab6396c',
        columns: ['tenant'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'RescueCase',
        index: 'RescueCase_tenant_created_id_idx_b58ca3a7',
        columns: ['tenant', 'created', 'id'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Assignment',
        foreignKey: {
          name: 'Assignment_tenant_conversation_fkey',
          columns: ['tenant', 'conversation'],
          references: { schema: 'public', table: 'Conversation', columns: ['tenant', 'id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'CaseNote',
        foreignKey: {
          name: 'CaseNote_tenant_conversation_fkey',
          columns: ['tenant', 'conversation'],
          references: { schema: 'public', table: 'Conversation', columns: ['tenant', 'id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Outcome',
        foreignKey: {
          name: 'Outcome_tenant_shipment_fkey',
          columns: ['tenant', 'shipment'],
          references: { schema: 'public', table: 'Shipment', columns: ['tenant', 'id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'PortalChange',
        foreignKey: {
          name: 'PortalChange_tenant_fkey',
          columns: ['tenant'],
          references: { schema: 'public', table: 'Tenant', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'PortalGrant',
        foreignKey: {
          name: 'PortalGrant_tenant_conversation_fkey',
          columns: ['tenant', 'conversation'],
          references: { schema: 'public', table: 'Conversation', columns: ['tenant', 'id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'PortalGrant',
        foreignKey: {
          name: 'PortalGrant_tenant_fkey',
          columns: ['tenant'],
          references: { schema: 'public', table: 'Tenant', columns: ['id'] },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
