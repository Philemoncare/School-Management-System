'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import { uploadFileToStorage } from '@/lib/storage';
import { useRealtime, useRealtimeEvent } from '@/hooks/use-realtime';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { EmptyState } from '@/components/ui/empty-state';
import { showFeedback } from '@/components/layout/global-feedback';
import {
  Send,
  Search,
  Plus,
  Users,
  Loader2,
  AlertCircle,
  MessageSquare,
  CheckCheck,
  Check,
  Paperclip,
  Download,
  X,
  FileText,
  Image as ImageIcon,
} from 'lucide-react';

const KIND_LABELS: Record<string, string> = {
  TEACHER: 'Teacher',
  STAFF: 'Staff',
  GUARDIAN: 'Guardian',
  STUDENT: 'Student',
  ALL: 'Everyone',
};

const KIND_FILTERS = ['ALL', 'TEACHER', 'STAFF', 'GUARDIAN', 'STUDENT'];
const MAX_ATTACHMENTS = 3;
const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024;

interface ChatAttachment {
  fileName: string;
  fileType: string;
  assetId: string;
  size: number;
}

function participantName(participant: any) {
  const user = participant?.user ?? participant;
  return `${user?.firstName ?? ''} ${user?.lastName ?? ''}`.trim();
}

function conversationTitle(conversation: any, currentUserId: string) {
  if (conversation?.title) return conversation.title;
  const others = (conversation?.participants ?? [])
    .filter(
      (participant: any) =>
        participant.userId !== currentUserId && participant.user?.id !== currentUserId,
    )
    .map(participantName)
    .filter(Boolean);
  return others.length > 0 ? others.join(', ') : 'Conversation';
}

function formatTime(value?: string | null) {
  if (!value) return '';
  const date = new Date(value);
  const today = new Date();
  const sameDay =
    date.getDate() === today.getDate() &&
    date.getMonth() === today.getMonth() &&
    date.getFullYear() === today.getFullYear();
  return sameDay
    ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function formatBytes(bytes: number) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function fileToAttachment(file: File): Promise<ChatAttachment> {
  if (file.size > MAX_ATTACHMENT_BYTES) {
    throw new Error(`${file.name} is larger than 2 MB.`);
  }
  const uploaded = await uploadFileToStorage(file, { purpose: 'MESSAGE_ATTACHMENT' });
  return {
    fileName: file.name,
    fileType: file.type || 'application/octet-stream',
    assetId: uploaded.assetId,
    size: file.size,
  };
}

export function ChatPanel({ currentUserId }: { currentUserId: string }) {
  const [conversations, setConversations] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [loading, setLoading] = useState(true);
  const [threadLoading, setThreadLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [threadError, setThreadError] = useState('');
  const [search, setSearch] = useState('');
  const [composerOpen, setComposerOpen] = useState(false);
  const { socket } = useRealtime();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    loadConversations();
  }, []);

  useEffect(() => {
    if (selectedId) {
      loadMessages(selectedId);
    } else {
      setMessages([]);
    }
  }, [selectedId]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  useRealtimeEvent(socket, 'new_message', (msg: any) => {
    loadConversations();
    if (msg?.conversationId && msg.conversationId === selectedId) {
      // Re-fetch rather than appending the socket payload so the message
      // includes its sender, attachments and delivery state.
      loadMessages(msg.conversationId);
    }
  });

  async function loadConversations() {
    setError('');
    try {
      const data = await apiFetch('/messages/conversations');
      const list = Array.isArray(data) ? data : [];
      setConversations(list);
      setSelectedId((current) => current ?? list[0]?.id ?? null);
    } catch (err: any) {
      setConversations([]);
      setError(err?.message || 'Could not load conversations.');
    } finally {
      setLoading(false);
    }
  }

  async function loadMessages(id: string) {
    setThreadLoading(true);
    setThreadError('');
    try {
      const data = await apiFetch(`/messages/conversations/${id}`);
      setMessages(Array.isArray(data) ? data : []);
      setConversations((previous) =>
        previous.map((conversation) =>
          conversation.id === id ? { ...conversation, unreadCount: 0 } : conversation,
        ),
      );
    } catch (err: any) {
      setMessages([]);
      setThreadError(err?.message || 'Could not load this conversation.');
    } finally {
      setThreadLoading(false);
    }
  }

  async function handleSendMessage(event: React.FormEvent) {
    event.preventDefault();
    if (sending || (!newMessage.trim() && attachments.length === 0) || !selectedId) return;
    setSending(true);
    try {
      const sent = await apiFetch(`/messages/conversations/${selectedId}/send`, {
        method: 'POST',
        body: JSON.stringify({
          content: newMessage.trim(),
          attachments: attachments.map((attachment) => ({
            fileName: attachment.fileName,
            fileType: attachment.fileType,
            assetId: attachment.assetId,
          })),
        }),
      });
      setMessages((previous) => [...previous, sent]);
      setNewMessage('');
      setAttachments([]);
      loadConversations();
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'Could not send the message.');
    } finally {
      setSending(false);
    }
  }

  async function handleAttach(files: FileList | null) {
    if (!files || files.length === 0) return;
    const available = MAX_ATTACHMENTS - attachments.length;
    if (available <= 0) {
      showFeedback('ERROR', 'You can attach up to 3 files to a message.');
      return;
    }
    const selected = Array.from(files).slice(0, available);
    try {
      const next = await Promise.all(selected.map(fileToAttachment));
      const total = [...attachments, ...next].reduce(
        (sum, attachment) => sum + attachment.size,
        0,
      );
      if (total > 5 * 1024 * 1024) {
        showFeedback('ERROR', 'Attachments must total 5 MB or less.');
        return;
      }
      setAttachments((previous) => [...previous, ...next]);
    } catch (err: any) {
      showFeedback('ERROR', err?.message || 'That file could not be attached.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  const visibleConversations = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return conversations;
    return conversations.filter((conversation) => {
      const title = conversationTitle(conversation, currentUserId).toLowerCase();
      const last = String(conversation.messages?.[0]?.content ?? '').toLowerCase();
      return title.includes(needle) || last.includes(needle);
    });
  }, [conversations, currentUserId, search]);

  const activeConversation = conversations.find(
    (conversation) => conversation.id === selectedId,
  );
  const activeOthers = (activeConversation?.participants ?? []).filter(
    (participant: any) =>
      participant.userId !== currentUserId && participant.user?.id !== currentUserId,
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-3 p-16 text-sm font-medium text-warm-500">
        <Loader2 className="h-5 w-5 animate-spin text-forest-700" /> Loading conversations…
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
      <div className="flex w-full shrink-0 flex-col border-b border-warm-200 bg-card md:w-80 md:border-b-0 md:border-r lg:w-96">
        <div className="flex items-center justify-between border-b border-warm-100 bg-ivory-50/50 p-5">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-charcoal-900">
              Private chats
            </h2>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-warm-400">
              {conversations.length} conversation{conversations.length === 1 ? '' : 's'}
            </p>
          </div>
        </div>
        <div className="border-b border-warm-100 bg-card p-4">
          <div className="flex items-center rounded-xl bg-warm-100 px-3 py-2">
            <Search size={16} className="mr-2 shrink-0 text-warm-400" />
            <input
              type="search"
              aria-label="Search conversations"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search conversations…"
              className="w-full border-none bg-transparent text-xs font-medium focus:outline-hidden"
            />
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="m-3 flex items-start gap-2 rounded-xl bg-danger-50 p-3 text-[11px] font-semibold text-danger-700"
          >
            <AlertCircle size={14} className="mt-0.5 shrink-0" />
            <div className="flex-1">
              <p>{error}</p>
              {error.toLowerCase().includes('subscription') && (
                <a
                  href="/dashboard/settings"
                  className="mt-1 inline-block font-bold underline hover:text-danger-900"
                >
                  Upgrade Subscription Plan &rarr;
                </a>
              )}
            </div>
          </div>
        )}

        <div className="flex-1 space-y-1 overflow-y-auto p-2">
          {visibleConversations.map((conversation) => {
            const title = conversationTitle(conversation, currentUserId);
            const lastMessage = conversation.messages?.[0];
            const unread = Number(conversation.unreadCount ?? 0);
            return (
              <button
                key={conversation.id}
                type="button"
                onClick={() => setSelectedId(conversation.id)}
                className={`flex w-full items-center gap-3 rounded-2xl p-3 text-left transition-all ${
                  selectedId === conversation.id
                    ? 'bg-forest-700 text-white shadow-xs'
                    : 'text-charcoal-900 hover:bg-ivory-50'
                }`}
              >
                <div
                  className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border font-semibold ${
                    selectedId === conversation.id
                      ? 'border-white/10 bg-white/20 text-white'
                      : 'border-warm-100 bg-warm-100 text-warm-500'
                  }`}
                >
                  {title[0]?.toUpperCase() ?? 'C'}
                  {unread > 0 && selectedId !== conversation.id && (
                    <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-terracotta-600 px-1 text-[10px] font-bold text-white">
                      {unread > 9 ? '9+' : unread}
                    </span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="mb-0.5 flex items-baseline justify-between gap-2">
                    <p className="truncate text-sm font-semibold leading-tight">{title}</p>
                    {conversation.lastMessageAt && (
                      <span
                        className={`shrink-0 text-[10px] font-bold uppercase ${
                          selectedId === conversation.id
                            ? 'text-white/60'
                            : 'text-warm-400'
                        }`}
                      >
                        {formatTime(conversation.lastMessageAt)}
                      </span>
                    )}
                  </div>
                  <p
                    className={`truncate text-xs ${
                      selectedId === conversation.id
                        ? 'text-white/80'
                        : unread > 0
                          ? 'font-semibold text-charcoal-900'
                          : 'font-medium text-warm-500'
                    }`}
                  >
                    {lastMessage?.attachments?.length > 0
                      ? `📎 ${lastMessage.attachments[0].fileName}`
                      : lastMessage?.content || 'No messages yet'}
                  </p>
                </div>
              </button>
            );
          })}
          {visibleConversations.length === 0 && (
            <div className="px-4 py-16 text-center text-[11px] font-bold uppercase tracking-wide text-warm-400">
              {conversations.length === 0
                ? 'No conversations yet'
                : 'No conversations match your search'}
            </div>
          )}
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col bg-ivory-50">
        {selectedId ? (
          <>
            <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-warm-200 bg-card px-4 sm:px-6">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sage-50 font-semibold text-forest-700">
                  {conversationTitle(activeConversation, currentUserId)[0]?.toUpperCase() ?? 'C'}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold leading-tight text-charcoal-900">
                    {conversationTitle(activeConversation, currentUserId)}
                  </p>
                  <p className="truncate text-[11px] font-semibold uppercase tracking-wide text-warm-400">
                    {activeOthers.length > 0
                      ? activeOthers.map(participantName).join(', ')
                      : `${activeConversation?.participants?.length ?? 1} participant${
                          (activeConversation?.participants?.length ?? 1) === 1 ? '' : 's'
                        }`}
                  </p>
                </div>
              </div>
              <Button
                onClick={() => setComposerOpen(true)}
                size="sm"
                variant="outline"
                leftIcon={<Plus size={14} />}
                className="font-bold border-warm-200 text-forest-800 text-xs"
              >
                New Chat
              </Button>
            </header>

            <div ref={scrollRef} className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
              {threadLoading ? (
                <div className="flex items-center justify-center gap-2 py-16 text-xs font-semibold text-warm-400">
                  <Loader2 className="h-4 w-4 animate-spin" /> Loading messages…
                </div>
              ) : threadError ? (
                <div
                  role="alert"
                  className="rounded-xl bg-danger-50 p-4 text-center text-xs font-semibold text-danger-700"
                >
                  {threadError}
                  <div className="mt-3">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => loadMessages(selectedId)}
                    >
                      Try again
                    </Button>
                  </div>
                </div>
              ) : messages.length === 0 ? (
                <div className="py-16">
                  <EmptyState
                    icon={<MessageSquare className="h-7 w-7" />}
                    title="No messages yet"
                    description="Send the first message to start this conversation."
                  />
                </div>
              ) : (
                messages.map((message) => {
                  const isMe =
                    message.senderId === currentUserId ||
                    message.sender?.id === currentUserId;
                  const readCount = Number(message.readCount ?? 0);
                  const recipientCount = Number(message.recipientCount ?? 0);
                  return (
                    <div
                      key={message.id}
                      className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}
                    >
                      <div className="max-w-[85%] sm:max-w-[70%]">
                        {!isMe && (
                          <p className="mb-1 ml-1 text-[11px] font-semibold uppercase tracking-tight text-warm-400">
                            {participantName(message.sender) || 'Member'}
                          </p>
                        )}
                        <div
                          className={`rounded-3xl p-3.5 text-sm font-medium shadow-xs ${
                            isMe
                              ? 'rounded-tr-none bg-forest-700 text-white'
                              : 'rounded-tl-none border border-warm-100 bg-card text-charcoal-800'
                          }`}
                        >
                          {message.content && (
                            <p className="whitespace-pre-wrap">{message.content}</p>
                          )}
                          {Array.isArray(message.attachments) &&
                            message.attachments.length > 0 && (
                              <div className={`space-y-2 ${message.content ? 'mt-2.5' : ''}`}>
                                {message.attachments.map((attachment: any) =>
                                  String(attachment.fileType ?? '').startsWith('image/') ? (
                                    <a
                                      key={attachment.id}
                                      href={attachment.fileUrl}
                                      download={attachment.fileName}
                                      className="block overflow-hidden rounded-xl border border-white/20"
                                      title={`Download ${attachment.fileName}`}
                                    >
                                      {/* eslint-disable-next-line @next/next/no-img-element */}
                                      <img
                                        src={attachment.fileUrl}
                                        alt={attachment.fileName}
                                        className="max-h-56 w-auto max-w-full object-contain"
                                      />
                                    </a>
                                  ) : (
                                    <a
                                      key={attachment.id}
                                      href={attachment.fileUrl}
                                      download={attachment.fileName}
                                      className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                                        isMe
                                          ? 'border-white/20 bg-white/10 text-white hover:bg-white/20'
                                          : 'border-warm-200 bg-ivory-50 text-charcoal-800 hover:bg-warm-100'
                                      }`}
                                    >
                                      <FileText size={15} className="shrink-0" />
                                      <span className="min-w-0 flex-1 truncate">
                                        {attachment.fileName}
                                      </span>
                                      <span className="shrink-0 text-[10px] opacity-60">
                                        {formatBytes(attachment.fileSize)}
                                      </span>
                                      <Download size={13} className="shrink-0" />
                                    </a>
                                  ),
                                )}
                              </div>
                            )}
                        </div>
                        <div
                          className={`mt-1 flex items-center gap-1.5 ${
                            isMe ? 'justify-end pr-1' : 'pl-1'
                          }`}
                        >
                          <span className="text-[10px] font-bold uppercase tracking-tight text-warm-400">
                            {formatTime(message.createdAt)}
                          </span>
                          {isMe &&
                            (readCount > 0 ||
                            message.deliveryStatus === 'READ' ? (
                              <span className="flex items-center gap-1 text-[10px] font-bold text-forest-600">
                                <CheckCheck size={12} />
                                {recipientCount > 1
                                  ? `${readCount}/${recipientCount} read`
                                  : 'Read'}
                              </span>
                            ) : (
                              <span className="flex items-center gap-1 text-[10px] font-bold text-warm-400">
                                <Check size={12} /> Delivered
                              </span>
                            ))}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="border-t border-warm-200 bg-card p-3 sm:p-4">
              {attachments.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-2">
                  {attachments.map((attachment, index) => (
                    <span
                      key={`${attachment.fileName}-${index}`}
                      className="flex items-center gap-2 rounded-xl border border-warm-200 bg-ivory-50 px-3 py-1.5 text-[11px] font-semibold text-charcoal-800"
                    >
                      {String(attachment.fileType).startsWith('image/') ? (
                        <ImageIcon size={13} />
                      ) : (
                        <FileText size={13} />
                      )}
                      <span className="max-w-[160px] truncate">{attachment.fileName}</span>
                      <span className="text-warm-400">{formatBytes(attachment.size)}</span>
                      <button
                        type="button"
                        aria-label={`Remove ${attachment.fileName}`}
                        onClick={() => {
                          const removed = attachments[index];
                          setAttachments((previous) =>
                            previous.filter((_, itemIndex) => itemIndex !== index),
                          );
                          if (removed?.assetId) {
                            apiFetch(`/storage/assets/${removed.assetId}`, { method: 'DELETE' }).catch(
                              () => undefined,
                            );
                          }
                        }}
                        className="rounded-full p-0.5 text-warm-400 hover:bg-warm-200 hover:text-charcoal-800"
                      >
                        <X size={12} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <form onSubmit={handleSendMessage} className="flex items-end gap-2">
                <input
                  ref={fileRef}
                  type="file"
                  multiple
                  className="hidden"
                  accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip"
                  onChange={(event) => handleAttach(event.target.files)}
                />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  disabled={sending || attachments.length >= MAX_ATTACHMENTS}
                  aria-label="Attach a file"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-warm-200 bg-card text-warm-500 transition-colors hover:border-sage-300 hover:text-forest-700 disabled:opacity-40"
                >
                  <Paperclip size={18} />
                </button>
                <input
                  type="text"
                  aria-label="Message"
                  placeholder="Type your message…"
                  value={newMessage}
                  onChange={(event) => setNewMessage(event.target.value)}
                  className="min-w-0 flex-1 rounded-2xl border border-transparent bg-ivory-50 px-4 py-3 text-sm font-medium shadow-inner transition-all focus:border-forest-600 focus:bg-card focus:outline-hidden"
                />
                <Button
                  type="submit"
                  size="icon"
                  disabled={!newMessage.trim() && attachments.length === 0}
                  isLoading={sending}
                  aria-label="Send message"
                >
                  <Send size={18} />
                </Button>
              </form>
            </div>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto p-6 sm:p-10 bg-ivory-50/60">
            <div className="w-full max-w-xl text-center space-y-6">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-forest-700 text-white shadow-lg shadow-sage-200">
                <MessageSquare size={30} />
              </div>

              <div>
                <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-charcoal-900">
                  Direct Messaging Hub
                </h2>
                <p className="mt-2 text-xs font-medium text-warm-500 max-w-md mx-auto leading-relaxed">
                  Select a conversation from the left sidebar or start a new private 1-on-1 chat with a colleague, guardian, teacher, or student.
                </p>
              </div>

              <div>
                <Button
                  onClick={() => setComposerOpen(true)}
                  leftIcon={<Plus size={18} />}
                  className="bg-forest-700 hover:bg-forest-800 text-white font-bold px-6 py-3 rounded-2xl shadow-md"
                >
                  Start New Conversation
                </Button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left pt-2">
                <div className="rounded-2xl border border-warm-200 bg-card p-4 shadow-2xs hover:border-sage-300 transition-all">
                  <div className="mb-2.5 flex h-8 w-8 items-center justify-center rounded-xl bg-sage-50 text-forest-700">
                    <Users size={16} />
                  </div>
                  <h4 className="text-xs font-bold text-charcoal-900">Reach Anyone</h4>
                  <p className="mt-1 text-[11px] font-medium text-warm-500 leading-snug">
                    Chat securely with authorized teachers, parents, and staff.
                  </p>
                </div>

                <div className="rounded-2xl border border-warm-200 bg-card p-4 shadow-2xs hover:border-sage-300 transition-all">
                  <div className="mb-2.5 flex h-8 w-8 items-center justify-center rounded-xl bg-sage-50 text-forest-700">
                    <Paperclip size={16} />
                  </div>
                  <h4 className="text-xs font-bold text-charcoal-900">Attach Files</h4>
                  <p className="mt-1 text-[11px] font-medium text-warm-500 leading-snug">
                    Share homework, reports, images, and documents up to 5MB.
                  </p>
                </div>

                <div className="rounded-2xl border border-warm-200 bg-card p-4 shadow-2xs hover:border-sage-300 transition-all">
                  <div className="mb-2.5 flex h-8 w-8 items-center justify-center rounded-xl bg-sage-50 text-forest-700">
                    <CheckCheck size={16} />
                  </div>
                  <h4 className="text-xs font-bold text-charcoal-900">Read Receipts</h4>
                  <p className="mt-1 text-[11px] font-medium text-warm-500 leading-snug">
                    Track real-time delivery and read status for every message.
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {composerOpen && (
        <NewConversationModal
          onClose={() => setComposerOpen(false)}
          onCreated={(conversationId) => {
            setComposerOpen(false);
            setSelectedId(conversationId);
            showFeedback('SUCCESS', 'Conversation started.');
            loadConversations();
          }}
        />
      )}
    </div>
  );
}

function NewConversationModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (conversationId: string) => void;
}) {
  const [recipients, setRecipients] = useState<any[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiFetch('/messages/recipients')
      .then((data) => {
        if (!cancelled) setRecipients(Array.isArray(data) ? data : []);
      })
      .catch((err: any) => {
        if (!cancelled) setError(err?.message || 'Could not load recipients.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const visible = recipients.filter((recipient) => {
    if (kind !== 'ALL' && recipient.kind !== kind) return false;
    const needle = search.trim().toLowerCase();
    if (!needle) return true;
    return `${recipient.firstName ?? ''} ${recipient.lastName ?? ''} ${recipient.email ?? ''} ${
      recipient.roleName ?? ''
    } ${recipient.subtitle ?? ''}`
      .toLowerCase()
      .includes(needle);
  });

  function toggle(id: string) {
    setSelected((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
    );
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (selected.length === 0) {
      setError('Select at least one person to message.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const conversation = await apiFetch('/messages/conversations', {
        method: 'POST',
        body: JSON.stringify({
          participantIds: selected,
          title: selected.length > 1 ? title.trim() || undefined : undefined,
        }),
      });
      onCreated(conversation.id);
    } catch (err: any) {
      setError(err?.message || 'Could not start the conversation.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="New conversation"
      size="lg"
      footerActions={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="new-conversation-form"
            isLoading={saving}
            disabled={selected.length === 0}
          >
            Start conversation
          </Button>
        </>
      }
    >
      <form id="new-conversation-form" onSubmit={submit} className="space-y-4">
        {error && (
          <p
            role="alert"
            className="rounded-lg bg-danger-50 p-3 text-xs font-semibold text-danger-700"
          >
            {error}
          </p>
        )}
        <div className="flex items-center rounded-xl border border-warm-200 bg-card px-3 py-2">
          <Search size={16} className="mr-2 shrink-0 text-warm-400" />
          <input
            type="search"
            aria-label="Search recipients"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search by name, email, role, or class…"
            className="w-full border-none bg-transparent text-sm font-medium focus:outline-hidden"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {KIND_FILTERS.map((filter) => (
            <button
              key={filter}
              type="button"
              onClick={() => setKind(filter)}
              className={`rounded-full px-3 py-1.5 text-[10px] font-bold uppercase tracking-wide transition-colors ${
                kind === filter
                  ? 'bg-forest-700 text-white'
                  : 'border border-warm-200 bg-card text-warm-500 hover:border-sage-300'
              }`}
            >
              {KIND_LABELS[filter] ?? filter}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-xs font-semibold text-warm-400">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading recipients…
          </div>
        ) : visible.length === 0 ? (
          <p className="rounded-lg border border-dashed border-warm-200 p-6 text-center text-xs font-semibold uppercase tracking-wide text-warm-400">
            {recipients.length === 0
              ? 'No recipients available to message'
              : 'No recipients match your search'}
          </p>
        ) : (
          <div className="max-h-64 space-y-1 overflow-y-auto rounded-xl border border-warm-100 p-2">
            {visible.map((recipient) => {
              const canChat = recipient.canChat !== false;
              return (
                <label
                  key={recipient.id}
                  className={`flex items-center gap-3 rounded-lg p-2.5 ${
                    canChat
                      ? 'cursor-pointer hover:bg-ivory-50'
                      : 'cursor-default opacity-70'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={selected.includes(recipient.id)}
                    disabled={!canChat}
                    onChange={() => toggle(recipient.id)}
                    className="h-4 w-4 rounded border-warm-300 text-forest-700 focus:ring-forest-600 disabled:cursor-not-allowed"
                  />
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-warm-100 text-xs font-semibold text-warm-500">
                    {recipient.firstName?.[0] ?? '?'}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold text-charcoal-900">
                        {recipient.firstName} {recipient.lastName}
                      </span>
                      <span className="flex shrink-0 items-center gap-1">
                        {!canChat && (
                          <span className="rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-700">
                            No portal account
                          </span>
                        )}
                        {recipient.kind && (
                          <span className="rounded-md bg-warm-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-warm-600">
                            {KIND_LABELS[recipient.kind] ?? recipient.kind}
                          </span>
                        )}
                      </span>
                    </span>
                    <span className="block truncate text-[11px] text-warm-400">
                      {recipient.subtitle || recipient.email}
                      {!canChat && (recipient.email || recipient.phone)
                        ? ` · ${[recipient.email, recipient.phone].filter(Boolean).join(' / ')}`
                        : ''}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        )}

        {visible.some((recipient) => recipient.canChat === false) && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] font-medium text-amber-800">
            People marked “No portal account” are real school records but cannot join a private chat yet. Use the Broadcasts &amp; Announcements tab to reach them by email or SMS, or invite them to activate an account.
          </p>
        )}

        {selected.length > 1 && (
          <div className="space-y-1.5">
            <label
              htmlFor="conversation-title"
              className="block text-xs font-semibold text-charcoal-800"
            >
              Group title (optional)
            </label>
            <input
              id="conversation-title"
              type="text"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="e.g. JHS assessment planning"
              className="w-full rounded-lg border border-warm-300 bg-card p-3 text-sm text-charcoal-900 focus:border-forest-600 focus:outline-hidden focus:ring-2 focus:ring-forest-600/20"
            />
          </div>
        )}
        <p className="text-[11px] font-medium text-warm-400">
          {selected.length} selected. You only see people this school allows you to message.
        </p>
      </form>
    </Modal>
  );
}
