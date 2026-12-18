/**
 * Socket.IO server with:
 * - JWT authentication during the handshake
 * - One room per contract (`contract:<id>`), strictly two-party authorized
 * - Persisted chat messages + read receipts
 * - In-memory presence & typing state
 * - In-memory sliding-window message rate limiting
 * - Real-time push hook for persisted in-app notifications
 *
 * SINGLE-INSTANCE LIMITATION:
 * `onlineUsers`, `typingByContract`, and `messageTimestamps` are stored in
 * process memory (JS `Map`). This works ONLY on a single Node.js server
 * instance. Horizontal scaling across multiple instances would require sticky
 * sessions and a shared pub/sub adapter (excluded by project constraints).
 */
import { Server as HttpServer } from 'http';
import jwt from 'jsonwebtoken';
import { Server as SocketServer, Socket } from 'socket.io';
import { z } from 'zod';
import { env } from '../config/env';
import { logger } from '../config/logger';
import {
  messageContractIdParamSchema,
  messageReadParamSchema,
  sendMessageBodySchema,
} from '../modules/messages/message.validation';
import { messageService } from '../modules/messages/message.service';
import { setNotificationPushHandler } from '../modules/notifications/notification.module';
import { JwtPayload } from '../types';
import { HttpError } from '../utils/HttpError';

export interface SocketServerOptions {
  messageRateLimitMax?: number;
  messageRateLimitWindowMs?: number;
}

interface AckResponse {
  ok: boolean;
  code?: string;
  error?: string;
  [key: string]: unknown;
}

function extractTokenFromHandshake(socket: Socket): string | null {
  const authToken = socket.handshake.auth?.['token'];
  if (typeof authToken === 'string' && authToken.trim().length > 0) {
    return authToken.startsWith('Bearer ') ? authToken.slice(7) : authToken;
  }
  const authHeader = socket.handshake.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7);
  }
  return null;
}

function contractRoom(contractId: string): string {
  return `contract:${contractId}`;
}

function userRoom(userId: string): string {
  return `user:${userId}`;
}

export function createSocketServer(
  httpServer: HttpServer,
  options: SocketServerOptions = {},
): SocketServer {
  const maxMsgs = options.messageRateLimitMax ?? 20;
  const windowMs = options.messageRateLimitWindowMs ?? 10_000;

  const io = new SocketServer(httpServer, {
    cors: {
      origin: env.CLIENT_ORIGIN,
      methods: ['GET', 'POST'],
      credentials: true,
    },
  });

  // In-memory single-instance state maps
  const onlineUsers = new Map<string, Set<string>>();
  const typingByContract = new Map<string, Set<string>>();
  const joinedContractsBySocket = new Map<string, Set<string>>();
  const messageTimestamps = new Map<string, number[]>();

  const isUserOnline = (userId: string): boolean =>
    (onlineUsers.get(userId)?.size ?? 0) > 0;

  const checkMessageRateLimit = (userId: string): boolean => {
    const now = Date.now();
    const cutoff = now - windowMs;
    const recent = (messageTimestamps.get(userId) ?? []).filter((ts) => ts > cutoff);
    if (recent.length >= maxMsgs) {
      messageTimestamps.set(userId, recent);
      return false;
    }
    recent.push(now);
    messageTimestamps.set(userId, recent);
    return true;
  };

  // Wire live notification pushes to user rooms
  setNotificationPushHandler((userId, notification) => {
    io.to(userRoom(userId)).emit('notification:new', notification.toObject());
  });

  // ── Handshake JWT authentication ───────────────────────────────────────────
  io.use((socket, next) => {
    const token = extractTokenFromHandshake(socket);
    if (!token) {
      return next(new Error('UNAUTHORIZED: missing token'));
    }
    try {
      const payload = jwt.verify(token, env.JWT_SECRET) as JwtPayload;
      (socket.data as { user: JwtPayload }).user = payload;
      return next();
    } catch {
      return next(new Error('UNAUTHORIZED: invalid or expired token'));
    }
  });

  io.on('connection', (socket) => {
    const user = (socket.data as { user: JwtPayload }).user;
    const userId = user.sub;

    // Track presence & join personal notification room
    const sockets = onlineUsers.get(userId) ?? new Set<string>();
    sockets.add(socket.id);
    onlineUsers.set(userId, sockets);
    joinedContractsBySocket.set(socket.id, new Set<string>());
    void socket.join(userRoom(userId));

    logger.info({ socketId: socket.id, userId }, 'socket authenticated & connected');

    const respondError = (
      ack: ((res: AckResponse) => void) | undefined,
      err: unknown,
    ): void => {
      if (err instanceof HttpError) {
        const code = err.statusCode === 403 ? 'FORBIDDEN' : err.statusCode === 404 ? 'NOT_FOUND' : 'ERROR';
        ack?.({ ok: false, code, error: err.message });
        return;
      }
      if (err instanceof z.ZodError) {
        ack?.({ ok: false, code: 'VALIDATION_ERROR', error: 'Validation failed' });
        return;
      }
      ack?.({ ok: false, code: 'INTERNAL_ERROR', error: 'Internal server error' });
    };

    // ── Join contract room (two parties only) ────────────────────────────────
    socket.on(
      'contract:join',
      async (payload: unknown, ack?: (res: AckResponse) => void) => {
        try {
          const { contractId } = messageContractIdParamSchema.parse(payload);
          const contract = await messageService.assertContractParty(contractId, user);

          await socket.join(contractRoom(contractId));
          joinedContractsBySocket.get(socket.id)?.add(contractId);

          io.to(contractRoom(contractId)).emit('presence:update', {
            contractId,
            userId,
            online: true,
          });

          const clientId = contract.clientId.toString();
          const freelancerId = contract.freelancerId.toString();
          ack?.({
            ok: true,
            contractId,
            presence: {
              [clientId]: isUserOnline(clientId),
              [freelancerId]: isUserOnline(freelancerId),
            },
          });
        } catch (err) {
          respondError(ack, err);
        }
      },
    );

    // ── Send persisted message (rate-limited) ────────────────────────────────
    socket.on(
      'message:send',
      async (payload: unknown, ack?: (res: AckResponse) => void) => {
        try {
          if (!checkMessageRateLimit(userId)) {
            ack?.({
              ok: false,
              code: 'TOO_MANY_REQUESTS',
              error: 'Message rate limit exceeded',
            });
            return;
          }

          const { contractId, body } = sendMessageBodySchema.parse(payload);
          const message = await messageService.sendMessage(contractId, user, body);

          // Clear typing state on send
          const typingSet = typingByContract.get(contractId);
          if (typingSet?.delete(userId)) {
            socket.to(contractRoom(contractId)).emit('typing:update', {
              contractId,
              userId,
              isTyping: false,
            });
          }

          const messageObj = message.toObject();
          io.to(contractRoom(contractId)).emit('message:new', messageObj);
          ack?.({ ok: true, message: messageObj });
        } catch (err) {
          respondError(ack, err);
        }
      },
    );

    // ── Read receipt ─────────────────────────────────────────────────────────
    socket.on(
      'message:read',
      async (payload: unknown, ack?: (res: AckResponse) => void) => {
        try {
          const { contractId, messageId } = messageReadParamSchema.parse(payload);
          const updated = await messageService.markAsRead(contractId, messageId, user);

          const receipt = updated.readBy.find((r) => r.userId.toString() === userId);
          io.to(contractRoom(contractId)).emit('message:read_receipt', {
            contractId,
            messageId,
            userId,
            readAt: receipt?.readAt ?? new Date(),
          });
          ack?.({ ok: true, message: updated.toObject() });
        } catch (err) {
          respondError(ack, err);
        }
      },
    );

    // ── Typing indicator (in-memory) ─────────────────────────────────────────
    const handleTyping = async (payload: unknown, isTyping: boolean): Promise<void> => {
      try {
        const { contractId } = messageContractIdParamSchema.parse(payload);
        await messageService.assertContractParty(contractId, user);

        const typingSet = typingByContract.get(contractId) ?? new Set<string>();
        if (isTyping) {
          typingSet.add(userId);
        } else {
          typingSet.delete(userId);
        }
        typingByContract.set(contractId, typingSet);

        socket.to(contractRoom(contractId)).emit('typing:update', {
          contractId,
          userId,
          isTyping,
        });
      } catch {
        // Ignore unauthorized/malformed typing pings silently
      }
    };

    socket.on('typing:start', (payload: unknown) => {
      void handleTyping(payload, true);
    });

    socket.on('typing:stop', (payload: unknown) => {
      void handleTyping(payload, false);
    });

    // ── Disconnect cleanup ───────────────────────────────────────────────────
    socket.on('disconnect', () => {
      const userSockets = onlineUsers.get(userId);
      userSockets?.delete(socket.id);
      const stillOnline = (userSockets?.size ?? 0) > 0;
      if (!stillOnline) {
        onlineUsers.delete(userId);
      }

      const joinedContracts = joinedContractsBySocket.get(socket.id) ?? new Set<string>();
      joinedContractsBySocket.delete(socket.id);

      if (!stillOnline) {
        for (const contractId of joinedContracts) {
          const typingSet = typingByContract.get(contractId);
          if (typingSet?.delete(userId)) {
            io.to(contractRoom(contractId)).emit('typing:update', {
              contractId,
              userId,
              isTyping: false,
            });
          }
          io.to(contractRoom(contractId)).emit('presence:update', {
            contractId,
            userId,
            online: false,
          });
        }
      }

      logger.info({ socketId: socket.id, userId }, 'socket disconnected');
    });
  });

  return io;
}
