import { ClientSession } from 'mongoose';
import { z } from 'zod';
import { HttpError } from '../../utils/HttpError';
import { isMongoDuplicateKeyError, runInTransaction } from '../../utils/runInTransaction';
import { Contract } from '../contracts/contract.model';
import { contractRepository } from '../contracts/contract.repository';
import { Notification } from '../jobs/jobEffects.model';
import { Milestone } from '../milestones/milestone.model';
import { emitNotificationPush } from '../notifications/notification.module';
import { Project } from '../projects/project.model';
import { projectListCache } from '../projects/projectListCache';
import { Gig } from './gig.model';
import type { orderInput } from './gig.validation';

export async function placeOrder(clientId: string, input: z.infer<typeof orderInput>) {
  async function replay(session?: ClientSession) {
    const contract = await Contract.findOne({ clientId, 'gigOrder.requestId': input.requestId })
      .session(session ?? null);
    const order = contract?.gigOrder;
    if (contract && (order?.gigId.toString() !== input.gigId || order.revision !== input.revision ||
      order.brief !== input.brief || contract.agreedPaise !== input.expectedPaise)) {
      throw new HttpError(409, 'This request ID already belongs to another order');
    }
    return contract;
  }

  try {
    const result = await runInTransaction(async (session) => {
      const existing = await replay(session);
      if (existing) return { contract: existing };
      // Updating the listing serializes purchases with seller edits and pauses.
      const gig = await Gig.findOneAndUpdate({
        _id: input.gigId, active: true, pricePaise: input.expectedPaise, revision: input.revision,
        freelancerId: { $ne: clientId },
      }, { $inc: { orderCount: 1 } }, { session, new: true });
      if (!gig) throw new HttpError(409, 'This gig changed or was paused. Review the listing again.');

      const dueAt = new Date(Date.now() + gig.deliveryDays * 86400000);
      // Only public listing text belongs on the project. The brief stays on the private contract.
      const project = await new Project({
        clientId, title: gig.title, description: gig.description, category: gig.category,
        requiredSkills: [], budgetMinPaise: gig.pricePaise, budgetMaxPaise: gig.pricePaise,
        deadline: dueAt, status: 'in_progress',
      }).save({ session });
      const contract = await contractRepository.createActive({
        projectId: project.id, clientId, freelancerId: gig.freelancerId.toString(),
        agreedPaise: gig.pricePaise, actorId: clientId, actorRole: 'client',
        gigOrder: {
          gigId: gig._id, revision: gig.revision, requestId: input.requestId,
          title: gig.title, brief: input.brief, dueAt,
        },
      }, session);
      await new Milestone({
        contractId: contract._id, order: 1, title: gig.title,
        description: gig.description, amountPaise: gig.pricePaise,
      }).save({ session });
      const notification = await new Notification({
        userId: gig.freelancerId, type: 'gig_order', title: 'New gig order', body: gig.title,
        dedupKey: 'gig-order:' + contract.id, metadata: { contractId: contract.id },
      }).save({ session });
      return { contract, notification };
    });
    if (result.notification) {
      projectListCache.invalidate();
      emitNotificationPush(result.contract.freelancerId.toString(), result.notification);
    }
    return result.contract;
  } catch (error) {
    if (isMongoDuplicateKeyError(error)) {
      const existing = await replay();
      if (existing) return existing;
    }
    throw error;
  }
}
