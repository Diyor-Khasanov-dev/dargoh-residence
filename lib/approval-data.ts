import "server-only";

import type { ClientSession } from "mongodb";
import { getDatabase, getDatabaseClient } from "./database";
import type { ApprovalStatus, ApprovalTarget } from "./approvals";
import type { MessageKey } from "./messages";

export type Approval = ApprovalTarget & {
  _id: string;
  actor: string;
  actorName: string;
  title: string;
  reason?: string;
  details?: { label: MessageKey; value: string }[];
  status: ApprovalStatus;
  requestedAt: Date;
  decidedAt?: Date;
  usedAt?: Date;
  supplierReadAt?: Date;
};

export function approvals() {
  return getDatabase().collection<Approval>("operation_approvals");
}

export function approvalId(actor: string, target: ApprovalTarget) {
  return JSON.stringify([actor, target.scope, target.productId ?? "", target.id, target.revision, target.operation]);
}

export async function approvalStatus(actor: string, target: ApprovalTarget) {
  const record = await approvals().findOne({ _id: approvalId(actor, target) }, { projection: { status: 1 } });
  return record?.status;
}

export async function approvedMutation(
  actor: string,
  target: ApprovalTarget,
  mutate: (session: ClientSession) => Promise<MessageKey | undefined>,
): Promise<MessageKey | undefined> {
  const _id = approvalId(actor, target);
  return getDatabaseClient().withSession((session) => session.withTransaction(async () => {
    const filter = { _id, status: "approved" as const };
    if (!await approvals().findOne(filter, { session, projection: { _id: 1 } })) return "approvalRequired";
    const error = await mutate(session);
    if (error) return error;

    const { matchedCount } = await approvals().updateOne(filter, { $set: { status: "used", usedAt: new Date() } }, { session });
    if (!matchedCount) throw new Error("Approval changed during mutation");
  }));
}
