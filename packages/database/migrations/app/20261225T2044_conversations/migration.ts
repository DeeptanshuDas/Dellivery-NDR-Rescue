#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/0d19162f1c32663fed215ff218eb0d7f536618e64a28a9a45881f7a9e86028e2/contract';
import endContract from '../../snapshots/0d19162f1c32663fed215ff218eb0d7f536618e64a28a9a45881f7a9e86028e2/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/7ed0153e7335a6cd31a4c7d9ae5c46ab88ecb973bc3987c9838120670fe0d89d/contract';
import startContract from '../../snapshots/7ed0153e7335a6cd31a4c7d9ae5c46ab88ecb973bc3987c9838120670fe0d89d/contract.json' with { type: 'json' };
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
        table: 'Conversation',
        columns: [
          col('channel', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('closed', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('context', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('expires', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('fence', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('language', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('owner', 'text', {
            notNull: true,
            default: lit('BOT'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('rescue', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('revision', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('sequence', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('state', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('tenant', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('turns', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('version', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'ConversationTurn',
        columns: [
          col('completed', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('conversation', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('expected', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('generation', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('inbound', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('lease', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('ordinal', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('outbound', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('outcome', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('source', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('tenant', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'CustomerOptOut',
        columns: [
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('recorded', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('shipment', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('source', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('synced', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('tenant', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'Escalation',
        columns: [
          col('conversation', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('fence', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('reason', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', {
            notNull: true,
            default: lit('OPEN'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('tenant', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'Message',
        columns: [
          col('conversation', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('direction', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('encrypted', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('language', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('redacted', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('sequence', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('tenant', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'ResolutionPlan',
        columns: [
          col('confirmed', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('consent', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('conversation', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('digest', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('evidence', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('fence', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('payload', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('revision', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('tenant', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'ResolutionStep',
        columns: [
          col('execution', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('ordinal', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('plan', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('tenant', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('verified', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addUnique({
        schema: 'public',
        table: 'ActionExecution',
        constraint: 'ActionExecution_tenant_id_key',
        columns: ['tenant', 'id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Conversation',
        constraint: 'Conversation_tenant_id_key',
        columns: ['tenant', 'id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Conversation',
        constraint: 'Conversation_tenant_rescue_key',
        columns: ['tenant', 'rescue'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'ConversationTurn',
        constraint: 'ConversationTurn_tenant_conversation_ordinal_key',
        columns: ['tenant', 'conversation', 'ordinal'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'ConversationTurn',
        constraint: 'ConversationTurn_tenant_conversation_source_key',
        columns: ['tenant', 'conversation', 'source'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'ConversationTurn',
        constraint: 'ConversationTurn_tenant_id_key',
        columns: ['tenant', 'id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'CustomerOptOut',
        constraint: 'CustomerOptOut_tenant_shipment_key',
        columns: ['tenant', 'shipment'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Escalation',
        constraint: 'Escalation_tenant_conversation_fence_key',
        columns: ['tenant', 'conversation', 'fence'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Message',
        constraint: 'Message_tenant_conversation_sequence_key',
        columns: ['tenant', 'conversation', 'sequence'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'RescueCase',
        constraint: 'RescueCase_tenant_id_key',
        columns: ['tenant', 'id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'ResolutionPlan',
        constraint: 'ResolutionPlan_tenant_conversation_revision_key',
        columns: ['tenant', 'conversation', 'revision'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'ResolutionPlan',
        constraint: 'ResolutionPlan_tenant_id_key',
        columns: ['tenant', 'id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'ResolutionStep',
        constraint: 'ResolutionStep_tenant_execution_key',
        columns: ['tenant', 'execution'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'ResolutionStep',
        constraint: 'ResolutionStep_tenant_plan_ordinal_key',
        columns: ['tenant', 'plan', 'ordinal'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ConversationTurn',
        index: 'ConversationTurn_status_lease_idx_3fca84ca',
        columns: ['status', 'lease'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ConversationTurn',
        index: 'ConversationTurn_tenant_conversation_idx_ce341bac',
        columns: ['tenant', 'conversation'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Escalation',
        index: 'Escalation_tenant_conversation_idx_ce341bac',
        columns: ['tenant', 'conversation'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Message',
        index: 'Message_tenant_conversation_idx_ce341bac',
        columns: ['tenant', 'conversation'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ResolutionPlan',
        index: 'ResolutionPlan_tenant_conversation_idx_ce341bac',
        columns: ['tenant', 'conversation'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ResolutionPlan',
        index: 'ResolutionPlan_tenant_evidence_idx_9c8b150d',
        columns: ['tenant', 'evidence'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ResolutionStep',
        index: 'ResolutionStep_tenant_plan_idx_34f41366',
        columns: ['tenant', 'plan'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Conversation',
        foreignKey: {
          name: 'Conversation_tenant_rescue_fkey',
          columns: ['tenant', 'rescue'],
          references: { schema: 'public', table: 'RescueCase', columns: ['tenant', 'id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ConversationTurn',
        foreignKey: {
          name: 'ConversationTurn_tenant_conversation_fkey',
          columns: ['tenant', 'conversation'],
          references: { schema: 'public', table: 'Conversation', columns: ['tenant', 'id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'CustomerOptOut',
        foreignKey: {
          name: 'CustomerOptOut_tenant_shipment_fkey',
          columns: ['tenant', 'shipment'],
          references: { schema: 'public', table: 'Shipment', columns: ['tenant', 'id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Escalation',
        foreignKey: {
          name: 'Escalation_tenant_conversation_fkey',
          columns: ['tenant', 'conversation'],
          references: { schema: 'public', table: 'Conversation', columns: ['tenant', 'id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Message',
        foreignKey: {
          name: 'Message_tenant_conversation_fkey',
          columns: ['tenant', 'conversation'],
          references: { schema: 'public', table: 'Conversation', columns: ['tenant', 'id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ResolutionPlan',
        foreignKey: {
          name: 'ResolutionPlan_tenant_conversation_fkey',
          columns: ['tenant', 'conversation'],
          references: { schema: 'public', table: 'Conversation', columns: ['tenant', 'id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ResolutionPlan',
        foreignKey: {
          name: 'ResolutionPlan_tenant_evidence_fkey',
          columns: ['tenant', 'evidence'],
          references: { schema: 'public', table: 'ConversationTurn', columns: ['tenant', 'id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ResolutionStep',
        foreignKey: {
          name: 'ResolutionStep_tenant_plan_fkey',
          columns: ['tenant', 'plan'],
          references: { schema: 'public', table: 'ResolutionPlan', columns: ['tenant', 'id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ResolutionStep',
        foreignKey: {
          name: 'ResolutionStep_tenant_execution_fkey',
          columns: ['tenant', 'execution'],
          references: { schema: 'public', table: 'ActionExecution', columns: ['tenant', 'id'] },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
