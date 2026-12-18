/**
 * Message service — enforces strict two-party contract authorization for
 * joining rooms, sending messages, reading paginated history, and read receipts.
 */
import { JwtPayload } from '../../types';
import { HttpError } from '../../utils/HttpError';
import { assertParticipant } from '../../utils/ownership';
import { IContract } from '../contracts/contract.model';
import { contractRepository } from '../contracts/contract.repository';
import { IMessage } from './message.model';
import { messageRepository } from './message.repository';
import { ListMessagesQuery } from './message.validation';

export interface PaginatedMessagesResult {
  messages: IMessage[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
}

export const messageService = {
  /**
   * Verifies contract exists and actor is strictly one of the two parties
   * (client or freelancer).
   */
  async assertContractParty(contractId: string, actor: JwtPayload): Promise<IContract> {
    const contract = await contractRepository.findById(contractId);
    if (!contract) {
      throw new HttpError(404, 'Contract not found');
    }

    assertParticipant([contract.clientId, contract.freelancerId], actor, {
      allowAdmin: false,
      message: 'Only the two parties on this contract may access its messages',
    });

    return contract;
  },

  async sendMessage(
    contractId: string,
    actor: JwtPayload,
    body: string,
  ): Promise<IMessage> {
    await this.assertContractParty(contractId, actor);
    return messageRepository.create(contractId, actor.sub, body);
  },

  async getHistory(
    contractId: string,
    actor: JwtPayload,
    query: ListMessagesQuery,
  ): Promise<PaginatedMessagesResult> {
    await this.assertContractParty(contractId, actor);

    const { messages, total } = await messageRepository.findPaginatedByContract(
      contractId,
      query.page,
      query.limit,
      query.afterId,
      query.q,
    );

    const totalPages = Math.max(1, Math.ceil(total / query.limit));
    return {
      messages,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages,
        hasNext: query.page * query.limit < total,
        hasPrev: query.page > 1 && total > 0,
      },
    };
  },

  async markAsRead(
    contractId: string,
    messageId: string,
    actor: JwtPayload,
  ): Promise<IMessage> {
    await this.assertContractParty(contractId, actor);

    const message = await messageRepository.addReadReceipt(
      contractId,
      messageId,
      actor.sub,
    );
    if (!message) {
      throw new HttpError(404, 'Message not found in this contract');
    }
    return message;
  },
};
