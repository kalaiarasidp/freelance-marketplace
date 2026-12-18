import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, CheckCheck, MessageSquare, Send, Wifi, WifiOff } from 'lucide-react';
import { apiClient, unwrapApiResponse } from '../../api/client';
import type { ChatMessage } from '../../api/types';
import { useAuth } from '../../context/AuthContext';
import { useSocket } from '../../context/SocketContext';
import { Badge } from '../ui/Badge';
import { EmptyState } from '../ui/EmptyState';
import { ErrorState } from '../ui/ErrorState';
import { LoadingState } from '../ui/LoadingState';

interface ContractChatPanelProps {
  contractId: string;
  clientId: string;
  freelancerId: string;
}

interface AckResult {
  ok: boolean;
  code?: string;
  error?: string;
  message?: ChatMessage;
  presence?: Record<string, boolean>;
}

function mergeMessages(existing: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();
  for (const m of existing) byId.set(m._id, m);
  for (const m of incoming) byId.set(m._id, m);
  return Array.from(byId.values()).sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );
}

export function ContractChatPanel({
  contractId,
  clientId,
  freelancerId,
}: ContractChatPanelProps): React.ReactElement {
  const { user } = useAuth();
  const { socket, connectionState, reconnectCount } = useSocket();
  const currentUserId = user?._id ?? '';
  const counterpartyId = currentUserId === clientId ? freelancerId : clientId;

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [presence, setPresence] = useState<Record<string, boolean>>({});
  const [counterpartyTyping, setCounterpartyTyping] = useState(false);
  const [draft, setDraft] = useState('');
  const [sendError, setSendError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [searchPage, setSearchPage] = useState(1);
  const term = search.trim();
  const results = useQuery({
    queryKey: ['message-search', contractId, term, searchPage, messages.length],
    enabled: Boolean(term),
    staleTime: 0,
    queryFn: async ({ signal }) => {
      const response = await apiClient.GET('/contracts/{contractId}/messages', {
        params: { path: { contractId }, query: { q: term, page: searchPage, limit: 10 } },
        signal,
      });
      return unwrapApiResponse(response);
    },
  });

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);
  const lastSeenIdRef = useRef<string | undefined>(undefined);

  // Initial paginated history load
  const historyQuery = useQuery({
    queryKey: ['contract-messages', contractId, page],
    queryFn: async () => {
      const res = await apiClient.GET('/contracts/{contractId}/messages', {
        params: { path: { contractId }, query: { page, limit: 50 } },
      });
      return unwrapApiResponse(res);
    },
  });

  useEffect(() => {
    if (!historyQuery.data) return;
    setMessages((prev) => mergeMessages(prev, historyQuery.data.data));
  }, [historyQuery.data]);

  useEffect(() => {
    if (messages.length > 0) {
      lastSeenIdRef.current = messages[messages.length - 1]?._id;
    }
  }, [messages]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length]);

  const emitReadReceipt = useCallback(
    (messageId: string) => {
      if (!socket || !socket.connected) return;
      socket.emit('message:read', { contractId, messageId });
    },
    [socket, contractId],
  );

  // Mark any unread incoming messages as read once socket is connected
  useEffect(() => {
    if (!socket || connectionState !== 'connected' || !currentUserId) return;
    for (const msg of messages) {
      const fromOther = msg.senderId !== currentUserId;
      const alreadyRead = msg.readBy.some((r) => r.userId === currentUserId);
      if (fromOther && !alreadyRead) {
        emitReadReceipt(msg._id);
      }
    }
  }, [socket, connectionState, messages, currentUserId, emitReadReceipt]);

  // Join contract room & listen for live messages, read receipts, presence, and typing
  useEffect(() => {
    if (!socket || connectionState !== 'connected') return;

    socket.emit('contract:join', { contractId }, (ack: AckResult) => {
      if (ack?.ok && ack.presence) {
        setPresence(ack.presence);
      }
    });

    const handleNewMessage = (incoming: ChatMessage): void => {
      if (incoming.contractId !== contractId) return;
      setMessages((prev) => mergeMessages(prev, [incoming]));
      if (incoming.senderId !== currentUserId) {
        emitReadReceipt(incoming._id);
      }
    };

    const handleReadReceipt = (payload: {
      contractId: string;
      messageId: string;
      userId: string;
      readAt: string;
    }): void => {
      if (payload.contractId !== contractId) return;
      setMessages((prev) =>
        prev.map((m) => {
          if (m._id !== payload.messageId) return m;
          if (m.readBy.some((r) => r.userId === payload.userId)) return m;
          return {
            ...m,
            readBy: [...m.readBy, { userId: payload.userId, readAt: payload.readAt }],
          };
        }),
      );
    };

    const handlePresence = (payload: {
      contractId: string;
      userId: string;
      online: boolean;
    }): void => {
      if (payload.contractId !== contractId) return;
      setPresence((prev) => ({ ...prev, [payload.userId]: payload.online }));
    };

    const handleTyping = (payload: {
      contractId: string;
      userId: string;
      isTyping: boolean;
    }): void => {
      if (payload.contractId !== contractId || payload.userId === currentUserId) return;
      setCounterpartyTyping(payload.isTyping);
    };

    socket.on('message:new', handleNewMessage);
    socket.on('message:read_receipt', handleReadReceipt);
    socket.on('presence:update', handlePresence);
    socket.on('typing:update', handleTyping);

    return () => {
      socket.off('message:new', handleNewMessage);
      socket.off('message:read_receipt', handleReadReceipt);
      socket.off('presence:update', handlePresence);
      socket.off('typing:update', handleTyping);
    };
  }, [socket, connectionState, contractId, currentUserId, emitReadReceipt]);

  // Catch up missed messages automatically after a Socket.IO reconnect
  useEffect(() => {
    if (reconnectCount === 0 || connectionState !== 'connected') return;
    void (async () => {
      try {
        const res = await apiClient.GET('/contracts/{contractId}/messages', {
          params: {
            path: { contractId },
            query: { page: 1, limit: 100, afterId: lastSeenIdRef.current },
          },
        });
        const missed = unwrapApiResponse(res).data;
        if (missed.length > 0) {
          setMessages((prev) => mergeMessages(prev, missed));
        }
      } catch {
        // Ignore transient catch-up failures; manual retry remains available
      }
    })();
  }, [reconnectCount, connectionState, contractId]);

  const handleDraftChange = (value: string): void => {
    setDraft(value);
    if (!socket || connectionState !== 'connected') return;

    socket.emit('typing:start', { contractId });
    if (typingTimerRef.current) {
      window.clearTimeout(typingTimerRef.current);
    }
    typingTimerRef.current = window.setTimeout(() => {
      socket.emit('typing:stop', { contractId });
    }, 1500);
  };

  const handleSend = (e: React.FormEvent): void => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || !socket || connectionState !== 'connected') return;

    setSendError(null);
    setSending(true);
    socket.emit('message:send', { contractId, body: trimmed }, (ack: AckResult) => {
      setSending(false);
      if (!ack?.ok) {
        setSendError(ack?.error ?? 'Failed to send message');
        return;
      }
      setDraft('');
      if (ack.message) {
        setMessages((prev) => mergeMessages(prev, [ack.message!]));
      }
    });
  };

  const counterpartyOnline = Boolean(presence[counterpartyId]);
  const pagination = historyQuery.data?.pagination;

  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-5 w-5 text-indigo-600" aria-hidden="true" />
          <h2 className="text-lg font-semibold text-slate-900">Contract Chat</h2>
          <Badge tone={counterpartyOnline ? 'emerald' : 'neutral'}>
            {counterpartyOnline ? 'Counterparty online' : 'Counterparty offline'}
          </Badge>
        </div>

        <div className="flex items-center gap-1.5 text-xs">
          {connectionState === 'connected' ? (
            <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
              <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
              Live
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 font-medium text-amber-700">
              <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
              {connectionState === 'reconnecting' ? 'Reconnecting...' : 'Connecting...'}
            </span>
          )}
        </div>
      </div>

      {connectionState === 'reconnecting' && (
        <div
          role="status"
          className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
        >
          Realtime connection interrupted. Reconnecting automatically and syncing missed messages...
        </div>
      )}

      <input
        type="search"
        value={search}
        aria-label="Search chat history"
        placeholder="Search chat history"
        maxLength={100}
        onChange={(event) => {
          setSearch(event.target.value);
          setSearchPage(1);
        }}
        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
      />
      {term && (
        <div className="space-y-2 rounded-lg bg-indigo-50 p-3 text-sm">
          <div className="flex items-center justify-between text-indigo-800">
            <span role="status">
              {results.isLoading ? 'Searching…' : results.data && (
                results.data.pagination.total === 1 ? '1 match' : results.data.pagination.total + ' matches'
              )}
            </span>
            <button type="button" onClick={() => setSearch('')}>Clear search</button>
          </div>
          {results.isError && <ErrorState title="Search failed" error={results.error} />}
          {results.data?.data.map((message) => (
            <div key={message._id} className="break-words rounded-md bg-white p-2">
              <p className="text-xs text-slate-500">
                {message.senderId === currentUserId ? 'You' : 'Counterparty'} · {new Date(message.createdAt).toLocaleString()}
              </p>
              {message.body}
            </div>
          ))}
          {results.data && results.data.pagination.totalPages > 1 && (
            <div className="flex justify-between">
              <button disabled={searchPage === 1} onClick={() => setSearchPage(searchPage - 1)}>Previous</button>
              <span>{searchPage} / {results.data.pagination.totalPages}</span>
              <button disabled={!results.data.pagination.hasNext} onClick={() => setSearchPage(searchPage + 1)}>Next</button>
            </div>
          )}
        </div>
      )}

      {historyQuery.isLoading ? (
        <LoadingState message="Loading conversation history..." />
      ) : historyQuery.isError ? (
        <ErrorState
          title="Could not load message history"
          error={historyQuery.error}
          onRetry={() => void historyQuery.refetch()}
        />
      ) : (
        <div className="space-y-3">
          {pagination && pagination.hasNext && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => setPage((p) => p + 1)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                Load more history (page {page + 1} of {pagination.totalPages})
              </button>
            </div>
          )}

          {messages.length === 0 ? (
            <EmptyState
              title="No messages yet"
              description="Start a conversation about milestones, deliverables, or acceptance tests."
            />
          ) : (
            <div className="max-h-96 space-y-2.5 overflow-y-auto rounded-lg bg-slate-50 p-4">
              {messages.map((msg) => {
                const isMine = msg.senderId === currentUserId;
                const readByCounterparty = msg.readBy.some((r) => r.userId === counterpartyId);

                return (
                  <div
                    key={msg._id}
                    className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[80%] rounded-xl px-3.5 py-2.5 text-sm shadow-sm ${
                        isMine
                          ? 'bg-indigo-600 text-white'
                          : 'border border-slate-200 bg-white text-slate-800'
                      }`}
                    >
                      <p className="whitespace-pre-wrap break-words">{msg.body}</p>
                      <div
                        className={`mt-1 flex items-center justify-end gap-1 text-[10px] ${
                          isMine ? 'text-indigo-100' : 'text-slate-400'
                        }`}
                      >
                        <span>
                          {new Date(msg.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        {isMine &&
                          (readByCounterparty ? (
                            <span className="inline-flex items-center gap-0.5" title="Read">
                              <CheckCheck className="h-3 w-3" aria-hidden="true" />
                              Read
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5" title="Sent">
                              <Check className="h-3 w-3" aria-hidden="true" />
                              Sent
                            </span>
                          ))}
                      </div>
                    </div>
                  </div>
                );
              })}
              <div ref={listEndRef} />
            </div>
          )}

          {counterpartyTyping && (
            <p className="text-xs italic text-indigo-600">Counterparty is typing...</p>
          )}
        </div>
      )}

      {sendError && (
        <p className="text-xs font-medium text-rose-600" role="alert">
          {sendError}
        </p>
      )}

      <form onSubmit={handleSend} className="flex gap-2">
        <input
          type="text"
          value={draft}
          maxLength={2000}
          disabled={connectionState !== 'connected'}
          onChange={(e) => handleDraftChange(e.target.value)}
          placeholder={
            connectionState === 'connected'
              ? 'Write a message...'
              : 'Waiting for live socket connection...'
          }
          className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:bg-slate-100"
        />
        <button
          type="submit"
          disabled={sending || connectionState !== 'connected' || draft.trim().length === 0}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          <Send className="h-4 w-4" aria-hidden="true" />
          Send
        </button>
      </form>
    </section>
  );
}
