import { useEffect, useRef, useState, useCallback } from "react";
import { useSocket } from "../SocketContext.js";
import axios from "axios";
import debounce from "lodash.debounce";

const EMOJI_OPTIONS = ["👍", "❤️", "😂", "😮", "😢", "🔥"];

interface Sender {
  id: string;
  firstName?: string;
  lastName?: string;
  username?: string;
  email: string;
}

interface Reaction {
  emoji: string;
  userId: string;
}

interface Message {
  id: string;
  senderId: string;
  sender?: Sender;
  content: string;
  createdAt: string;
  type?: string;
  mediaUrl?: string;
  fileName?: string;
  reactions?: Reaction[];
  status?: "SENT" | "DELIVERED" | "READ";
}

export const PrivateChat: React.FC = () => {
  const { socialSocket, token, userId } = useSocket();
  const [recipientId, setRecipientId] = useState("");
  const [conversationId, setConversationId] = useState("");
  const [message, setMessage] = useState("");
  const [logs, setLogs] = useState<Message[]>([]);
  const [isTyping, setIsTyping] = useState(false);
  const [activeEmojiPicker, setActiveEmojiPicker] = useState<string | null>(
    null,
  );
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const [hasMore, setHasMore] = useState(true);

  // Auto-scroll only when sending/receiving new messages, not loading old ones
  useEffect(() => {
    // We'll manually control scroll when loading old messages
    if (
      !uploading &&
      logs.length > 0 &&
      logs[logs.length - 1].createdAt >
        new Date(Date.now() - 5000).toISOString()
    ) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [logs, isTyping]);

  const loadMoreMessages = async () => {
    if (!token || !conversationId || logs.length === 0) return;
    const oldestMessageId = logs[0].id;

    try {
      const res = await axios.get(
        `http://localhost:3000/api/v1/messages/conversations/${conversationId}`,
        {
          params: { limit: 20, before: oldestMessageId },
          headers: { Authorization: `Bearer ${token}` },
        },
      );

      const newMessages = res.data;
      if (newMessages.length < 20) setHasMore(false);

      // Prepend messages (backend returns chronological order)
      setLogs((prev) => [...newMessages, ...prev]);
    } catch (error) {
      console.error("Failed to load more:", error);
    }
  };

  // Handle incoming messages & reactions
  useEffect(() => {
    if (!socialSocket) return;

    // Handler sends ack callback for reliable delivery confirmation
    const handleNewMessage = (msg: Message, ackCallback?: () => void) => {
      console.log("New Private Message:", msg);
      setLogs((prev) => {
        // Deduplicate: skip if message already exists (e.g., from file upload REST response)
        if (prev.some((m) => m.id === msg.id)) return prev;
        return [...prev, msg];
      });
      // Acknowledge receipt to server (ack-based delivery)
      if (typeof ackCallback === "function") ackCallback();
    };

    let typingTimeout: ReturnType<typeof setTimeout> | null = null;
    const handleTyping = (data: {
      userId: string;
      conversationId: string;
      isTyping: boolean;
    }) => {
      if (data.conversationId === conversationId && data.userId !== "Me") {
        setIsTyping(data.isTyping);
        // Auto-clear typing indicator after 5s (handles disconnect-mid-typing)
        if (data.isTyping) {
          if (typingTimeout) clearTimeout(typingTimeout);
          typingTimeout = setTimeout(() => setIsTyping(false), 5000);
        } else {
          if (typingTimeout) clearTimeout(typingTimeout);
        }
      }
    };

    const handleReaction = (data: {
      messageId: string;
      userId: string;
      emoji: string;
    }) => {
      setLogs((prev) =>
        prev.map((msg) => {
          if (msg.id !== data.messageId) return msg;
          const reactions = msg.reactions || [];
          const filtered = reactions.filter((r) => r.userId !== data.userId);
          filtered.push({ emoji: data.emoji, userId: data.userId });
          return { ...msg, reactions: filtered };
        }),
      );
    };

    const handleReactionRemoved = (data: {
      messageId: string;
      userId: string;
    }) => {
      setLogs((prev) =>
        prev.map((msg) => {
          if (msg.id !== data.messageId) return msg;
          const reactions = (msg.reactions || []).filter(
            (r) => r.userId !== data.userId,
          );
          return { ...msg, reactions };
        }),
      );
    };

    // Handle read receipt updates
    const handleMessagesRead = (data: {
      conversationId: string;
      readAt: string;
    }) => {
      if (data.conversationId !== conversationId) return;
      setLogs((prev) =>
        prev.map((msg) =>
          (msg.senderId === "Me" || msg.senderId === userId) &&
          msg.status !== "READ"
            ? { ...msg, status: "READ" as const }
            : msg,
        ),
      );
    };

    // Handle delivery confirmation
    const handleMessageDelivered = (data: {
      conversationId: string;
      messageId?: string;
    }) => {
      if (data.conversationId !== conversationId) return;
      setLogs((prev) =>
        prev.map((msg) =>
          (msg.senderId === "Me" || msg.senderId === userId) &&
          msg.status === "SENT"
            ? { ...msg, status: "DELIVERED" as const }
            : msg,
        ),
      );
    };

    // Handle message unsent (delete-for-everyone real-time update)
    const handleMessageUnsent = (data: { messageId: string }) => {
      setLogs((prev) => prev.filter((msg) => msg.id !== data.messageId));
    };

    // Handle batch delivery confirmations (offline messages delivered on reconnect)
    const handleDeliveredBatch = (data: { messageIds: string[] }) => {
      setLogs((prev) =>
        prev.map((msg) =>
          data.messageIds.includes(msg.id) &&
          (msg.senderId === "Me" || msg.senderId === userId) &&
          msg.status === "SENT"
            ? { ...msg, status: "DELIVERED" as const }
            : msg,
        ),
      );
    };

    socialSocket.on("new_message", handleNewMessage);
    socialSocket.on("typing", handleTyping);
    socialSocket.on("message_reaction", handleReaction);
    socialSocket.on("reaction_removed", handleReactionRemoved);
    socialSocket.on("messages_read", handleMessagesRead);
    socialSocket.on("message_delivered", handleMessageDelivered);
    socialSocket.on("message_unsent", handleMessageUnsent);
    socialSocket.on("messages_delivered_batch", handleDeliveredBatch);

    return () => {
      socialSocket.off("new_message", handleNewMessage);
      socialSocket.off("typing", handleTyping);
      socialSocket.off("message_reaction", handleReaction);
      socialSocket.off("reaction_removed", handleReactionRemoved);
      socialSocket.off("messages_read", handleMessagesRead);
      socialSocket.off("message_delivered", handleMessageDelivered);
      socialSocket.off("message_unsent", handleMessageUnsent);
      socialSocket.off("messages_delivered_batch", handleDeliveredBatch);
      if (typingTimeout) clearTimeout(typingTimeout);
    };
  }, [socialSocket, conversationId]);

  const followUser = async () => {
    if (!token || !recipientId) return;
    try {
      await axios.post(
        `http://localhost:3000/api/v1/connections/follow/${recipientId}`,
        {},
        { headers: { Authorization: `Bearer ${token}` } },
      );
      alert(`Successfully followed user ${recipientId}`);
    } catch (error: any) {
      console.error("Failed to follow user:", error);
      alert(
        `Failed to follow: ${error.response?.data?.message || error.message}`,
      );
    }
  };

  const handlePostStory = async () => {
    if (!token) return;
    const text = window.prompt("Enter your status/story:");
    if (!text) return;

    try {
      await axios.post(
        "http://localhost:3000/api/v1/stories",
        {
          type: "TEXT",
          textContent: text,
          visibility: "FOLLOWERS_ONLY",
        },
        { headers: { Authorization: `Bearer ${token}` } },
      );
      alert("Status posted!");
    } catch (error: any) {
      console.error("Failed to post status:", error);
      alert(
        `Failed to post: ${error.response?.data?.message || error.message}`,
      );
    }
  };

  // Fetch/Create conversation ID when recipient changes
  const initConversation = async () => {
    if (!token || !recipientId) return;
    try {
      const res = await axios.post(
        "http://localhost:3000/api/v1/messages/conversations",
        { recipientId },
        { headers: { Authorization: `Bearer ${token}` } },
      );
      const convId = res.data.id;
      setConversationId(convId);
      socialSocket?.emit("joinConversation", { conversationId: convId });
      console.log("Joined conversation:", convId);
    } catch (error) {
      console.error("Failed to init conversation:", error);
    }
  };

  // Debounced typing emitter
  const emitTyping = useCallback(
    debounce((typing: boolean, convId: string, socket: any) => {
      if (!convId || !socket) return;
      socket.emit("typing", { conversationId: convId, isTyping: typing });
    }, 500),
    [],
  );

  const handleInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    setMessage(e.target.value);
    if (conversationId && socialSocket) {
      emitTyping(true, conversationId, socialSocket);
      setTimeout(() => emitTyping(false, conversationId, socialSocket), 2000);
    }
  };

  // ─── File Upload ─────────────────────────────────────
  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !token || !recipientId) return;

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);

      const uploadRes = await axios.post(
        "http://localhost:3000/api/v1/messages/upload",
        formData,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "multipart/form-data",
          },
        },
      );

      const { url, fileName, mimeType } = uploadRes.data;
      const type = mimeType.startsWith("image/") ? "IMAGE" : "FILE";

      // Send the message with the attachment
      const res = await axios.post(
        "http://localhost:3000/api/v1/messages",
        {
          recipientId,
          content: fileName || file.name,
          type,
          mediaUrl: url,
        },
        { headers: { Authorization: `Bearer ${token}` } },
      );

      console.log("File message sent:", res.data);
      setLogs((prev) => [
        ...prev,
        {
          id: Date.now().toString(),
          senderId: userId || "Me",
          content: fileName || file.name,
          type,
          mediaUrl: url,
          createdAt: new Date().toISOString(),
        },
      ]);
    } catch (error: any) {
      console.error("File upload failed:", error);
      alert(`Upload failed: ${error.response?.data?.message || error.message}`);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  // ─── Reactions ─────────────────────────────────────
  const addReaction = (messageId: string, emoji: string) => {
    if (!socialSocket) return;
    socialSocket.emit("add_reaction", { messageId, emoji }, (res: any) => {
      console.log("Reaction ack:", res);
    });
    // Optimistic update
    setLogs((prev) =>
      prev.map((msg) => {
        if (msg.id !== messageId) return msg;
        const reactions = (msg.reactions || []).filter(
          (r) => r.userId !== "Me" && r.userId !== userId,
        );
        reactions.push({ emoji, userId: userId || "Me" });
        return { ...msg, reactions };
      }),
    );
    setActiveEmojiPicker(null);
  };

  const sendMessage = async () => {
    if (!token || !recipientId || !message) return;
    try {
      const res = await axios.post(
        "http://localhost:3000/api/v1/messages",
        { recipientId, content: message, type: "TEXT" },
        { headers: { Authorization: `Bearer ${token}` } },
      );
      console.log("Message sent:", res.data);
      const newMessage = res.data;
      setLogs((prev) => [
        ...prev,
        {
          id: newMessage.id,
          senderId: userId || "Me",
          sender: { id: userId || "me", firstName: "Me", email: "" },
          content: newMessage.content,
          type: newMessage.type,
          mediaUrl: newMessage.mediaUrl,
          createdAt: newMessage.createdAt,
          reactions: [],
          status: newMessage.status || "SENT",
        },
      ]);
      setMessage("");
      if (conversationId && socialSocket) {
        emitTyping(false, conversationId, socialSocket);
      }
    } catch (error: any) {
      console.error("Failed to send message:", error);
      alert(
        `Failed to send: ${error.response?.data?.message || error.message}`,
      );
    }
  };

  const getSenderName = (msg: Message) => {
    if (msg.senderId === "Me") return "You";
    if (msg.sender) {
      const parts = [msg.sender.firstName, msg.sender.lastName].filter(Boolean);
      if (parts.length > 0) return parts.join(" ");
      return msg.sender.username || msg.sender.email || "Unknown";
    }
    return msg.senderId.slice(0, 8) + "…";
  };

  const isMe = (msg: Message) =>
    msg.senderId === "Me" || msg.senderId === userId;

  // Group reactions by emoji for display
  const groupReactions = (reactions?: Reaction[]) => {
    if (!reactions || reactions.length === 0) return [];
    const map: Record<string, number> = {};
    for (const r of reactions) {
      map[r.emoji] = (map[r.emoji] || 0) + 1;
    }
    return Object.entries(map).map(([emoji, count]) => ({ emoji, count }));
  };

  // ─── Render attachment ─────────────────────────────
  const renderAttachment = (msg: Message) => {
    if (!msg.mediaUrl) return null;
    if (msg.type === "IMAGE") {
      return (
        <img
          src={msg.mediaUrl}
          alt={msg.content}
          className="max-w-[200px] rounded-lg mt-1 cursor-pointer hover:opacity-90"
          onClick={() => window.open(msg.mediaUrl, "_blank")}
        />
      );
    }
    return (
      <a
        href={msg.mediaUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-center gap-1.5 mt-1 px-2 py-1 bg-white/20 rounded-lg text-xs hover:bg-white/30 transition-colors"
      >
        <svg
          className="w-3.5 h-3.5"
          fill="none"
          viewBox="0 0 24 24"
          strokeWidth={2}
          stroke="currentColor"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="m18.375 12.739-7.693 7.693a4.5 4.5 0 0 1-6.364-6.364l10.94-10.94A3 3 0 1 1 19.5 7.372L8.552 18.32m.009-.01-.01.01m5.699-9.941-7.81 7.81a1.5 1.5 0 0 0 2.112 2.13"
          />
        </svg>
        {msg.content || "Download file"}
      </a>
    );
  };

  return (
    <div className="rounded-xl border border-gray-200 bg-white overflow-hidden flex flex-col h-full">
      {/* Header */}
      <div className="px-4 py-3 bg-gradient-to-r from-indigo-50 to-white border-b border-gray-100 flex-shrink-0">
        <div className="flex items-center gap-2">
          <svg
            className="w-4 h-4 text-indigo-500"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={2}
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M8.625 12a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0H8.25m4.125 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0H12m4.125 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0h-.375M21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 0 1-2.555-.337A5.972 5.972 0 0 1 5.41 20.97a5.969 5.969 0 0 1-.474-.065 4.48 4.48 0 0 0 .978-2.025c.09-.457-.133-.901-.467-1.226C3.93 16.178 3 14.189 3 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25Z"
            />
          </svg>
          <h3 className="text-sm font-semibold text-gray-700">Private Chat</h3>
        </div>
      </div>

      <div className="p-4 space-y-3 flex-1 flex flex-col min-h-0">
        {/* Recipient Input */}
        <div className="flex gap-2 flex-shrink-0">
          <input
            type="text"
            placeholder="Recipient User ID"
            value={recipientId}
            onChange={(e) => setRecipientId(e.target.value)}
            onBlur={initConversation}
            className="flex-1 px-3 py-2 text-xs border border-gray-300 rounded-lg bg-white placeholder-gray-400 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 outline-none"
          />
          <button
            onClick={initConversation}
            className="px-3 py-2 bg-gray-100 text-gray-600 text-xs font-medium rounded-lg hover:bg-gray-200"
          >
            Start
          </button>
          <button
            onClick={followUser}
            className="px-3 py-2 bg-emerald-50 text-emerald-600 text-xs font-medium rounded-lg hover:bg-emerald-100 border border-emerald-200"
          >
            Follow
          </button>
          <button
            onClick={handlePostStory}
            className="px-3 py-2 bg-indigo-50 text-indigo-600 text-xs font-medium rounded-lg hover:bg-indigo-100 border border-indigo-200"
          >
            Post Status
          </button>
        </div>

        {/* Messages Area */}
        <div className="flex-1 rounded-lg border border-gray-200 bg-gray-50/50 overflow-y-auto p-3 space-y-2 min-h-0">
          {hasMore && logs.length > 0 && (
            <div className="flex justify-center py-2">
              <button
                onClick={loadMoreMessages}
                className="text-xs text-indigo-500 hover:text-indigo-700 bg-indigo-50 px-3 py-1 rounded-full transition-colors"
                disabled={uploading}
              >
                Load older messages
              </button>
            </div>
          )}
          {logs.length === 0 && (
            <div className="flex flex-col items-center justify-center h-full text-gray-400">
              <span className="text-xs">No messages yet</span>
            </div>
          )}
          {logs.map((log, i) => (
            <div
              key={i}
              className={`flex ${isMe(log) ? "justify-end" : "justify-start"} group`}
            >
              <div className="relative max-w-[85%]">
                <div
                  className={`px-3 py-2 rounded-2xl ${
                    isMe(log)
                      ? "bg-indigo-500 text-white rounded-br-md"
                      : "bg-white text-gray-800 border border-gray-200 rounded-bl-md shadow-sm"
                  }`}
                >
                  {!isMe(log) && (
                    <div className="text-[10px] font-semibold text-indigo-500 mb-0.5">
                      {getSenderName(log)}
                    </div>
                  )}
                  {/* Attachment */}
                  {renderAttachment(log)}
                  {/* Text content (skip if it's just a filename for IMAGE) */}
                  {!(log.type === "IMAGE" && log.mediaUrl) && (
                    <div className="text-sm leading-relaxed break-words">
                      {log.content}
                    </div>
                  )}
                  <div
                    className={`text-[10px] mt-1 flex items-center gap-1 ${isMe(log) ? "text-indigo-200" : "text-gray-400"}`}
                  >
                    {new Date(log.createdAt).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                    {isMe(log) && log.status && (
                      <span
                        className={`ml-0.5 ${
                          log.status === "READ" ? "text-blue-400" : ""
                        }`}
                        title={log.status}
                      >
                        {log.status === "SENT" && "✓"}
                        {log.status === "DELIVERED" && "✓✓"}
                        {log.status === "READ" && "✓✓"}
                      </span>
                    )}
                  </div>
                </div>

                {/* Reaction display */}
                {log.reactions && log.reactions.length > 0 && (
                  <div className="flex gap-1 mt-0.5 flex-wrap">
                    {groupReactions(log.reactions).map((r) => (
                      <span
                        key={r.emoji}
                        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-gray-100 rounded-full text-xs border border-gray-200"
                      >
                        {r.emoji}{" "}
                        {r.count > 1 && (
                          <span className="text-[10px] text-gray-500">
                            {r.count}
                          </span>
                        )}
                      </span>
                    ))}
                  </div>
                )}

                {/* Emoji picker toggle — only for real messages with IDs */}
                {log.id && log.id !== "temp" && (
                  <button
                    onClick={() =>
                      setActiveEmojiPicker(
                        activeEmojiPicker === log.id ? null : log.id,
                      )
                    }
                    className={`absolute -bottom-1 ${isMe(log) ? "-left-6" : "-right-6"} opacity-0 group-hover:opacity-100 transition-opacity text-gray-400 hover:text-gray-600`}
                  >
                    <svg
                      className="w-4 h-4"
                      fill="none"
                      viewBox="0 0 24 24"
                      strokeWidth={1.5}
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M15.182 15.182a4.5 4.5 0 0 1-6.364 0M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM9.75 9.75c0 .414-.168.75-.375.75S9 10.164 9 9.75 9.168 9 9.375 9s.375.336.375.75Zm-.375 0h.008v.015h-.008V9.75Zm5.625 0c0 .414-.168.75-.375.75s-.375-.336-.375-.75.168-.75.375-.75.375.336.375.75Zm-.375 0h.008v.015h-.008V9.75Z"
                      />
                    </svg>
                  </button>
                )}

                {/* Emoji picker dropdown */}
                {activeEmojiPicker === log.id && (
                  <div
                    className={`absolute z-10 ${isMe(log) ? "right-0" : "left-0"} -bottom-8 flex gap-1 bg-white border border-gray-200 rounded-full px-2 py-1 shadow-lg`}
                  >
                    {EMOJI_OPTIONS.map((emoji) => (
                      <button
                        key={emoji}
                        onClick={() => addReaction(log.id, emoji)}
                        className="hover:scale-125 transition-transform text-sm"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}

          {/* Typing Indicator */}
          {isTyping && (
            <div className="flex justify-start animate-fade-in">
              <div className="bg-white border border-gray-200 px-3 py-2 rounded-2xl rounded-bl-md shadow-sm flex items-center gap-1">
                <span
                  className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-bounce"
                  style={{ animationDelay: "0ms" }}
                />
                <span
                  className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-bounce"
                  style={{ animationDelay: "150ms" }}
                />
                <span
                  className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-bounce"
                  style={{ animationDelay: "300ms" }}
                />
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Message Input */}
        <div className="flex gap-2 flex-shrink-0 pt-2">
          {/* File upload button */}
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileSelect}
            className="hidden"
            accept="image/*,.pdf,.doc,.docx,.txt,.zip"
          />
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading || !recipientId || !token}
            className="px-3 py-2.5 bg-gray-100 text-gray-500 rounded-xl hover:bg-gray-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            title="Attach file"
          >
            {uploading ? (
              <svg
                className="w-4 h-4 animate-spin"
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth={2}
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182"
                />
              </svg>
            ) : (
              <svg
                className="w-4 h-4"
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth={2}
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="m18.375 12.739-7.693 7.693a4.5 4.5 0 0 1-6.364-6.364l10.94-10.94A3 3 0 1 1 19.5 7.372L8.552 18.32m.009-.01-.01.01m5.699-9.941-7.81 7.81a1.5 1.5 0 0 0 2.112 2.13"
                />
              </svg>
            )}
          </button>

          <input
            type="text"
            placeholder="Type a message..."
            value={message}
            onChange={handleInput}
            onKeyDown={(e) => e.key === "Enter" && sendMessage()}
            className="flex-1 px-3 py-2.5 text-sm border border-gray-300 rounded-xl bg-white placeholder-gray-400 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 outline-none"
          />
          <button
            onClick={sendMessage}
            disabled={!message || !recipientId || !token}
            className="px-4 py-2.5 bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed shadow-sm transition-colors"
          >
            <svg
              className="w-4 h-4"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth={2}
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M6 12 3.269 3.125A59.769 59.769 0 0 1 21.485 12 59.768 59.768 0 0 1 3.27 20.875L5.999 12Zm0 0h7.5"
              />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
};
