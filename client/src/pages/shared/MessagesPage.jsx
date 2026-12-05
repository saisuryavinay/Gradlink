import { useState, useEffect, useRef, useCallback } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
  Send, Paperclip, FileText, Download, Check, CheckCheck, MessageSquare,
  Search, ArrowLeft, X, Lock, ChevronUp, Users,
} from 'lucide-react';
import { conversationsApi, getErrorMessage } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useSocket } from '../../context/SocketContext';
import Avatar from '../../components/Avatar';
import { EmptyState, LoadingSpinner } from '../../components/ui';
import { formatRelativeTime, downloadBlob } from '../../utils/helpers';

const MAX_ATTACHMENT_SIZE = 10 * 1024 * 1024; // 10 MB
const ALLOWED_EXTS = ['.pdf', '.doc', '.docx', '.txt', '.png', '.jpg', '.jpeg'];
const ALLOWED_MIMES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'image/png',
  'image/jpeg',
];

function formatBytes(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function makeClientTempId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export default function MessagesPage() {
  const { user } = useAuth();
  const {
    socket,
    isUserOnline,
    refreshUnreadCount,
    setActiveConversationId,
  } = useSocket();
  const [searchParams, setSearchParams] = useSearchParams();

  const [conversations, setConversations] = useState([]);
  const [loadingConvs, setLoadingConvs] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState(searchParams.get('conversation') || null);

  const [messages, setMessages] = useState([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMore, setHasMore] = useState(false);

  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [attachment, setAttachment] = useState(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [downloadingMsgId, setDownloadingMsgId] = useState(null);

  const fileInputRef = useRef(null);
  const messagesEndRef = useRef(null);
  const scrollToBottomOnNextRef = useRef(false);
  const refreshUnreadRef = useRef(refreshUnreadCount);
  refreshUnreadRef.current = refreshUnreadCount;

  const isAlumni = user?.role === 'alumni';
  const selectedConv = conversations.find((c) => c._id === selectedId) || null;
  const alumniLockedFirstMessage = Boolean(isAlumni && selectedConv && !selectedConv.firstMessageSent);

  const fetchConversations = useCallback(async () => {
    try {
      const res = await conversationsApi.getAll();
      const list = res.data.conversations || [];
      setConversations(list);
      setSelectedId((prev) => {
        if (prev && list.some((c) => c._id === prev)) return prev;
        const paramId = new URLSearchParams(window.location.search).get('conversation');
        if (paramId && list.some((c) => c._id === paramId)) return paramId;
        return null;
      });
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setLoadingConvs(false);
    }
  }, []);

  useEffect(() => {
    fetchConversations();
  }, [fetchConversations]);

  // Track active conversation in SocketContext so unread badge does not increment for open thread
  useEffect(() => {
    setActiveConversationId(selectedId);
    return () => setActiveConversationId(null);
  }, [selectedId, setActiveConversationId]);

  const markSelectedRead = useCallback(async (convId) => {
    if (!convId) return;
    try {
      await conversationsApi.markRead(convId);
      setConversations((prev) =>
        prev.map((c) => (c._id === convId ? { ...c, unreadCount: 0 } : c))
      );
      refreshUnreadRef.current?.();
    } catch {
      // silent
    }
  }, []);

  // Load messages whenever selected conversation changes
  useEffect(() => {
    if (!selectedId) {
      setMessages([]);
      setHasMore(false);
      return;
    }

    let cancelled = false;
    setLoadingMsgs(true);
    scrollToBottomOnNextRef.current = true;

    conversationsApi.getMessages(selectedId, { limit: 30 })
      .then((res) => {
        if (cancelled) return;
        setMessages(res.data.messages || []);
        setHasMore(Boolean(res.data.hasMore));
        markSelectedRead(selectedId);
      })
      .catch((err) => {
        if (!cancelled) toast.error(getErrorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoadingMsgs(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedId, markSelectedRead]);

  // Join Socket.IO conversation room when selected conversation or socket changes
  useEffect(() => {
    if (selectedId && socket) {
      socket.emit('join_conversation', { conversationId: selectedId });
    }
  }, [selectedId, socket]);

  // Auto-scroll when messages arrive/send
  useEffect(() => {
    if (scrollToBottomOnNextRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      scrollToBottomOnNextRef.current = false;
    }
  }, [messages]);

  // Socket.IO live event listeners
  useEffect(() => {
    if (!socket) return;

    const handleReceive = ({ conversationId, message } = {}) => {
      if (!message) return;
      const isActive = conversationId === selectedId;
      const isFromPeer = message.senderId?.toString() !== user?._id?.toString();

      setConversations((prev) => {
        const updated = prev.map((c) => {
          if (c._id !== conversationId) return c;
          return {
            ...c,
            firstMessageSent: true,
            lastMessageAt: message.createdAt,
            lastMessagePreview:
              message.messageType === 'file'
                ? `Attachment: ${message.fileName}`
                : message.content,
            unreadCount: isActive || !isFromPeer ? 0 : (c.unreadCount || 0) + 1,
          };
        });
        return [...updated].sort(
          (a, b) =>
            new Date(b.lastMessageAt || b.updatedAt) -
            new Date(a.lastMessageAt || a.updatedAt)
        );
      });

      if (isActive) {
        scrollToBottomOnNextRef.current = true;
        setMessages((prev) => {
          if (prev.some((m) => m._id === message._id)) return prev;
          return [...prev, message];
        });
        if (isFromPeer) {
          socket.emit('message_read', { conversationId });
          markSelectedRead(conversationId);
        }
      }
    };

    const handleDelivered = ({ conversationId, messageIds, deliveredAt } = {}) => {
      if (conversationId !== selectedId || !messageIds?.length) return;
      const idSet = new Set(messageIds);
      setMessages((prev) =>
        prev.map((m) => (idSet.has(m._id) ? { ...m, deliveredAt: m.deliveredAt || deliveredAt } : m))
      );
    };

    const handleRead = ({ conversationId, messageIds, readAt } = {}) => {
      if (conversationId !== selectedId || !messageIds?.length) return;
      const idSet = new Set(messageIds);
      setMessages((prev) =>
        prev.map((m) =>
          idSet.has(m._id)
            ? { ...m, deliveredAt: m.deliveredAt || readAt, readAt }
            : m
        )
      );
    };

    const handleConnect = () => {
      if (selectedId) {
        socket.emit('join_conversation', { conversationId: selectedId });
      }
      fetchConversations();
    };

    socket.on('receive_message', handleReceive);
    socket.on('message_delivered', handleDelivered);
    socket.on('message_read', handleRead);
    socket.on('connect', handleConnect);

    return () => {
      socket.off('receive_message', handleReceive);
      socket.off('message_delivered', handleDelivered);
      socket.off('message_read', handleRead);
      socket.off('connect', handleConnect);
    };
  }, [socket, selectedId, user?._id, markSelectedRead, fetchConversations]);

  const loadOlderMessages = async () => {
    if (!selectedId || !messages.length || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const oldest = messages[0].createdAt;
      const res = await conversationsApi.getMessages(selectedId, { before: oldest, limit: 30 });
      const older = res.data.messages || [];
      setMessages((prev) => {
        const existingIds = new Set(prev.map((m) => m._id));
        return [...older.filter((m) => !existingIds.has(m._id)), ...prev];
      });
      setHasMore(Boolean(res.data.hasMore));
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setLoadingOlder(false);
    }
  };

  const selectConversation = (convId) => {
    setSelectedId(convId);
    setSearchParams({ conversation: convId }, { replace: true });
    setAttachment(null);
    setText('');
  };

  const handleFileSelect = (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;

    const ext = '.' + f.name.split('.').pop().toLowerCase();
    if (!ALLOWED_EXTS.includes(ext) || (f.type && !ALLOWED_MIMES.includes(f.type))) {
      toast.error('Supported formats: PDF, DOC, DOCX, TXT, PNG, JPG.');
      return;
    }
    if (f.size === 0) {
      toast.error('The selected file is empty.');
      return;
    }
    if (f.size > MAX_ATTACHMENT_SIZE) {
      toast.error('File size must be 10 MB or less.');
      return;
    }
    setAttachment(f);
  };

  const handleSend = async (e) => {
    e?.preventDefault();
    if (!selectedId || sending || alumniLockedFirstMessage) return;

    const trimmed = text.trim();
    if (!attachment && !trimmed) return;

    setSending(true);
    setUploadProgress(0);
    const clientTempId = makeClientTempId();

    try {
      let savedMessage = null;

      if (attachment) {
        const fd = new FormData();
        fd.append('file', attachment);
        if (trimmed) fd.append('content', trimmed);
        fd.append('clientTempId', clientTempId);

        const res = await conversationsApi.uploadAttachment(selectedId, fd, (evt) => {
          if (evt.total) {
            setUploadProgress(Math.round((evt.loaded * 100) / evt.total));
          }
        });
        savedMessage = res.data.message;
        setAttachment(null);
        setText('');
      } else if (socket?.connected) {
        savedMessage = await new Promise((resolve, reject) => {
          socket.emit(
            'send_message',
            { conversationId: selectedId, content: trimmed, clientTempId },
            (ack) => {
              if (ack?.ok) resolve(ack.message);
              else reject(new Error(ack?.message || 'Failed to send message.'));
            }
          );
        });
        setText('');
      } else {
        const res = await conversationsApi.sendMessage(selectedId, {
          content: trimmed,
          clientTempId,
        });
        savedMessage = res.data.message;
        setText('');
      }

      if (savedMessage) {
        scrollToBottomOnNextRef.current = true;
        setMessages((prev) => {
          if (prev.some((m) => m._id === savedMessage._id)) return prev;
          return [...prev, savedMessage];
        });
        setConversations((prev) =>
          prev.map((c) =>
            c._id === selectedId
              ? {
                  ...c,
                  firstMessageSent: true,
                  lastMessageAt: savedMessage.createdAt,
                  lastMessagePreview:
                    savedMessage.messageType === 'file'
                      ? `Attachment: ${savedMessage.fileName}`
                      : savedMessage.content,
                }
              : c
          )
        );
      }
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSending(false);
      setUploadProgress(0);
    }
  };

  const handleDownloadAttachment = async (msg) => {
    setDownloadingMsgId(msg._id);
    try {
      const res = await conversationsApi.downloadAttachment(selectedId, msg._id);
      downloadBlob(res.data, msg.fileName || 'attachment');
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setDownloadingMsgId(null);
    }
  };

  const filteredConversations = conversations.filter((c) =>
    !search.trim() || c.peer?.name?.toLowerCase().includes(search.trim().toLowerCase())
  );

  const connectionsLink =
    user?.role === 'student' ? '/dashboard/student/connections' : '/dashboard/alumni/connections';

  if (loadingConvs) {
    return <div className="flex justify-center py-20"><LoadingSpinner size="lg" /></div>;
  }

  if (conversations.length === 0) {
    return (
      <div className="space-y-4">
        <h1 className="page-title">Messages</h1>
        <div className="card p-6">
          <EmptyState
            icon={MessageSquare}
            title="No conversations yet"
            description={
              user?.role === 'student'
                ? 'Connect with alumni and wait for acceptance to start a private conversation.'
                : 'Accept a student connection request to open a private conversation.'
            }
            action={
              <Link to={connectionsLink} className="btn-primary">
                <Users className="h-4 w-4" /> Go to Connections
              </Link>
            }
          />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="page-title">Messages</h1>
          <p className="page-subtitle">Private 1-on-1 conversations with your accepted connections.</p>
        </div>
      </div>

      <div className="card overflow-hidden grid md:grid-cols-[320px_1fr] h-[calc(100vh-13rem)] min-h-[500px]">
        {/* Left Sidebar — Connected users */}
        <div
          className={`border-r border-slate-200 dark:border-slate-700 flex flex-col min-h-0 ${
            selectedId ? 'hidden md:flex' : 'flex'
          }`}
        >
          <div className="p-3 border-b border-slate-200 dark:border-slate-700">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="input pl-9 text-sm"
                placeholder="Search connections…"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto scrollbar-thin divide-y divide-slate-100 dark:divide-slate-700/60">
            {filteredConversations.map((conv) => {
              const peer = conv.peer;
              const online = isUserOnline(peer?._id) || conv.peerOnline;
              const active = conv._id === selectedId;

              return (
                <button
                  key={conv._id}
                  type="button"
                  onClick={() => selectConversation(conv._id)}
                  className={`w-full text-left p-3.5 flex items-start gap-3 transition-colors ${
                    active
                      ? 'bg-brand-50 dark:bg-brand-900/20'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-700/40'
                  }`}
                >
                  <div className="relative flex-shrink-0">
                    <Avatar user={peer} size="md" />
                    <span
                      className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-white dark:border-slate-800 ${
                        online ? 'bg-green-500' : 'bg-slate-400'
                      }`}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-800 dark:text-slate-200 truncate">
                        {peer?.name}
                      </p>
                      {conv.lastMessageAt && (
                        <span className="text-[11px] text-slate-400 flex-shrink-0">
                          {formatRelativeTime(conv.lastMessageAt)}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {conv.lastMessagePreview ||
                          (isAlumni ? 'Waiting for first message' : 'Say hello to start chatting')}
                      </p>
                      {conv.unreadCount > 0 && (
                        <span className="h-5 min-w-[1.25rem] px-1.5 rounded-full bg-brand-600 text-white text-[11px] font-bold flex items-center justify-center flex-shrink-0">
                          {conv.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Pane — Active conversation */}
        <div className={`flex flex-col min-h-0 ${!selectedId ? 'hidden md:flex' : 'flex'}`}>
          {!selectedConv ? (
            <div className="flex-1 flex items-center justify-center p-6">
              <EmptyState
                icon={MessageSquare}
                title="Select a conversation"
                description="Choose a connected user on the left to view messages or send a message."
              />
            </div>
          ) : (
            <>
              {/* Chat Header */}
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700 flex items-center gap-3 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  className="btn-ghost p-1.5 md:hidden"
                  aria-label="Back to conversations"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>

                <div className="relative flex-shrink-0">
                  <Avatar user={selectedConv.peer} size="md" />
                  <span
                    className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-white dark:border-slate-800 ${
                      isUserOnline(selectedConv.peer?._id) ? 'bg-green-500' : 'bg-slate-400'
                    }`}
                  />
                </div>

                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-sm text-slate-800 dark:text-slate-200 truncate">
                    {selectedConv.peer?.name}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 truncate">
                    <span
                      className={
                        isUserOnline(selectedConv.peer?._id)
                          ? 'text-green-600 dark:text-green-400 font-medium'
                          : 'text-slate-400'
                      }
                    >
                      {isUserOnline(selectedConv.peer?._id) ? 'Online' : 'Offline'}
                    </span>
                    {selectedConv.peer?.currentCompany && (
                      <span>· {selectedConv.peer.currentCompany}</span>
                    )}
                    {selectedConv.peer?.department && (
                      <span>· {selectedConv.peer.department}</span>
                    )}
                  </p>
                </div>
              </div>

              {/* Message History */}
              <div className="flex-1 overflow-y-auto scrollbar-thin p-4 space-y-3">
                {hasMore && (
                  <div className="flex justify-center pb-2">
                    <button
                      type="button"
                      onClick={loadOlderMessages}
                      disabled={loadingOlder}
                      className="btn-secondary text-xs py-1 px-3"
                    >
                      {loadingOlder ? <LoadingSpinner size="sm" /> : <><ChevronUp className="h-3.5 w-3.5" /> Load older messages</>}
                    </button>
                  </div>
                )}

                {loadingMsgs ? (
                  <div className="flex justify-center py-12"><LoadingSpinner size="lg" /></div>
                ) : messages.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-full text-center py-8">
                    <MessageSquare className="h-10 w-10 text-slate-300 dark:text-slate-600 mb-2" />
                    <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                      {isAlumni
                        ? 'Waiting for the student to send the first message'
                        : 'Start the conversation'}
                    </p>
                    <p className="text-xs text-slate-400 mt-1 max-w-xs">
                      {isAlumni
                        ? 'Per GradLink guidelines, students initiate private conversations first. You can reply as soon as they message you.'
                        : 'Send your first message or attach a PDF/document below.'}
                    </p>
                  </div>
                ) : (
                  messages.map((m) => {
                    const isMine = m.senderId?.toString() === user?._id?.toString();
                    return (
                      <div
                        key={m._id}
                        className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-[78%] rounded-2xl px-4 py-2.5 shadow-sm ${
                            isMine
                              ? 'bg-brand-600 text-white rounded-br-sm'
                              : 'bg-slate-100 dark:bg-slate-700 text-slate-800 dark:text-slate-100 rounded-bl-sm'
                          }`}
                        >
                          {m.messageType === 'file' && (
                            <div
                              className={`flex items-center justify-between gap-3 p-2.5 rounded-lg mb-1.5 ${
                                isMine
                                  ? 'bg-brand-700/60 text-white'
                                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-600'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <FileText className="h-4 w-4 flex-shrink-0" />
                                <div className="min-w-0">
                                  <p className="text-xs font-medium truncate">{m.fileName}</p>
                                  <p className={`text-[11px] ${isMine ? 'text-brand-100' : 'text-slate-400'}`}>
                                    {formatBytes(m.fileSize)}
                                  </p>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleDownloadAttachment(m)}
                                disabled={downloadingMsgId === m._id}
                                className={`p-1.5 rounded-md flex-shrink-0 transition-colors ${
                                  isMine
                                    ? 'hover:bg-brand-800 text-white'
                                    : 'hover:bg-slate-100 dark:hover:bg-slate-700 text-brand-600 dark:text-brand-400'
                                }`}
                                title={`Download ${m.fileName}`}
                                aria-label={`Download ${m.fileName}`}
                              >
                                {downloadingMsgId === m._id
                                  ? <LoadingSpinner size="sm" />
                                  : <Download className="h-4 w-4" />
                                }
                              </button>
                            </div>
                          )}

                          {m.content && (
                            <p className="text-sm whitespace-pre-wrap break-words">{m.content}</p>
                          )}

                          <div
                            className={`flex items-center justify-end gap-1 mt-1 text-[10px] ${
                              isMine ? 'text-brand-100' : 'text-slate-400'
                            }`}
                          >
                            <span>
                              {new Date(m.createdAt).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                            {isMine && (
                              m.readAt ? (
                                <CheckCheck className="h-3.5 w-3.5 text-sky-200" title="Read" />
                              ) : m.deliveredAt ? (
                                <CheckCheck className="h-3.5 w-3.5" title="Delivered" />
                              ) : (
                                <Check className="h-3.5 w-3.5" title="Sent" />
                              )
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Input / Alumni First-Message Guard */}
              <div className="p-3 border-t border-slate-200 dark:border-slate-700 flex-shrink-0">
                {alumniLockedFirstMessage ? (
                  <div className="flex items-center gap-2.5 px-4 py-3 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300">
                    <Lock className="h-4 w-4 flex-shrink-0" />
                    <span>
                      Waiting for the student to send the first message. Once they start the conversation, you can reply freely.
                    </span>
                  </div>
                ) : (
                  <form onSubmit={handleSend} className="space-y-2">
                    {attachment && (
                      <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-700/50 border border-slate-200 dark:border-slate-600">
                        <div className="flex items-center gap-2 min-w-0">
                          <FileText className="h-4 w-4 text-brand-600 flex-shrink-0" />
                          <span className="text-xs font-medium truncate">{attachment.name}</span>
                          <span className="text-xs text-slate-400 flex-shrink-0">
                            ({formatBytes(attachment.size)})
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setAttachment(null)}
                          disabled={sending}
                          className="text-slate-400 hover:text-red-500"
                          aria-label="Remove attachment"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    )}

                    {sending && attachment && uploadProgress > 0 && (
                      <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-brand-600 transition-all duration-150"
                          style={{ width: `${uploadProgress}%` }}
                        />
                      </div>
                    )}

                    <div className="flex items-center gap-2">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".pdf,.doc,.docx,.txt,.png,.jpg,.jpeg"
                        onChange={handleFileSelect}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={sending}
                        className="btn-secondary p-2.5"
                        title="Attach PDF or document (max 10 MB)"
                        aria-label="Attach file"
                      >
                        <Paperclip className="h-4 w-4" />
                      </button>

                      <input
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                        className="input flex-1"
                        placeholder={
                          !selectedConv.firstMessageSent
                            ? 'Send the first message to start chatting…'
                            : 'Type a message…'
                        }
                        maxLength={4000}
                        disabled={sending}
                      />

                      <button
                        type="submit"
                        disabled={sending || (!text.trim() && !attachment)}
                        className="btn-primary px-4 py-2"
                        aria-label="Send message"
                      >
                        {sending ? <LoadingSpinner size="sm" /> : <Send className="h-4 w-4" />}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
