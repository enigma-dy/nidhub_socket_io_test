import { useEffect, useRef, useState, useCallback } from "react";
import { useSocket } from "../SocketContext";
import axios from "axios";
import debounce from "lodash.debounce";

const EMOJI_OPTIONS = ["👍", "❤️", "😂", "😮", "😢", "🔥"];

interface Reaction {
  emoji: string;
  userId: string;
}

interface GroupMessage {
  id?: string;
  tempId?: string;
  senderId: string;
  content: string;
  groupId: string;
  createdAt: string;
  type?: string;
  mediaUrl?: string;
  reactions?: Reaction[];
  status?: "SENT" | "DELIVERED" | "READ";
}

export const GroupChat: React.FC = () => {
  const { groupsSocket, token, userId } = useSocket();
  const [groupId, setGroupId] = useState("");
  const [message, setMessage] = useState("");
  const [logs, setLogs] = useState<GroupMessage[]>([]);
  // ... (keep existing state)
  const [joinedGroups, setJoinedGroups] = useState<string[]>([]);
  const [typingUsers, setTypingUsers] = useState<Set<string>>(new Set());
  const [userMap, setUserMap] = useState<Record<string, string>>({});

  const [activeEmojiPicker, setActiveEmojiPicker] = useState<string | null>(
    null,
  );
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const [hasMore, setHasMore] = useState(true);

  // Helper to fetch user details if unknown
  const fetchUser = async (uId: string) => {
    if (userMap[uId] || uId === "Me" || uId === userId) return;
    try {
      const res = await axios.get(`http://localhost:3000/api/v1/users/${uId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const name = res.data.username || res.data.email || "Unknown";
      setUserMap((prev) => ({ ...prev, [uId]: name }));
    } catch (e) {
      console.error("Failed to fetch user name", e);
      setUserMap((prev) => ({ ...prev, [uId]: "Unknown" }));
    }
  };

  useEffect(() => {
    // Collect unique user IDs from logs and typing users
    const userIds = new Set<string>();
    logs.forEach((l) => {
      if (l.senderId !== "Me" && l.senderId !== userId) userIds.add(l.senderId);
    });
    typingUsers.forEach((u) => userIds.add(u));

    // Fetch missing
    userIds.forEach((uid) => fetchUser(uid));
  }, [logs, typingUsers, userId]);

  // ... (keep getTypingText)
  const getTypingText = () => {
    if (typingUsers.size === 0) return null;
    const names = Array.from(typingUsers).map(
      (uid) => userMap[uid] || "Someone",
    );

    if (names.length === 1) return `${names[0]} is typing...`;
    if (names.length === 2) return `${names[0]} and ${names[1]} are typing...`;
    return `${names[0]}, ${names[1]} and ${names.length - 2} others are typing...`;
  };

  useEffect(() => {
    // Only scroll if we are not looking at history or just started
    if (
      !uploading &&
      logs.length > 0 &&
      logs[logs.length - 1].createdAt >
        new Date(Date.now() - 5000).toISOString()
    ) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [logs, typingUsers]);

  const loadMoreMessages = () => {
    if (!groupsSocket || !groupId || logs.length === 0) {
      console.warn(
        "loadMoreMessages aborted: missing socket, groupId, or logs",
        {
          socket: !!groupsSocket,
          groupId,
          logsLength: logs.length,
        },
      );
      return;
    }

    // FIND OLDEST VALID UUID (not a tempId/timestamp)
    const oldestMessage = logs.find(
      (m) => m.id && m.id.length > 20 && !m.id.match(/^\d+$/),
    );
    const oldestMessageId = oldestMessage ? oldestMessage.id : undefined;

    console.log("Loading more messages...", {
      groupId,
      oldestMessageId,
      topLogId: logs[0].id,
    });

    if (!oldestMessageId && logs.length > 0) {
      console.warn(
        "Only local/temp messages found. Cannot load history relative to them.",
      );
      // Optional: Could fall back to loading from 'latest' if we assume local msgs are newest?
      // But for now, let's just abort or try to load latest if weird state.
      // Actually, if we have local messages, we probably just joined or sent them.
      // We should skip local messages and find the last real one.
    }

    groupsSocket.emit(
      "sync_messages",
      {
        groupId,
        limit: 20,
        lastMessageId: oldestMessageId,
      },
      (response: any) => {
        console.log("sync_messages response:", response);
        if (response.event === "history") {
          const newMessages = response.data;
          console.log(`Received ${newMessages.length} older messages`);
          if (newMessages.length < 20) setHasMore(false);

          // Convert to local format
          const formatted = newMessages.map((m: any) => ({
            id: m.id,
            content: m.content,
            senderId: m.senderId,
            groupId: m.groupId,
            type: m.type,
            mediaUrl: m.mediaUrl,
            reactions: m.reactions,
            createdAt: m.createdAt,
          }));

          setLogs((prev) => {
            // Filter out duplicates just in case
            const existIds = new Set(prev.map((p) => p.id));
            const uniqueNew = formatted.filter((n: any) => !existIds.has(n.id));
            return [...uniqueNew, ...prev];
          });
        } else {
          console.error("Failed to load history:", response);
        }
      },
    );
  };

  useEffect(() => {
    if (!groupsSocket) return;

    const handleGroupMessage = (payload: any) => {
      console.log("New Group Message:", payload);
      const msg: GroupMessage = {
        id: payload.id || payload.tempId,
        content: payload.content || JSON.stringify(payload),
        senderId: payload.senderId || "Unknown",
        groupId: payload.groupId || "Unknown",
        type: payload.type,
        mediaUrl: payload.mediaUrl,
        reactions: payload.reactions,
        createdAt: payload.createdAt || new Date().toISOString(),
        tempId: payload.tempId,
      };

      setLogs((prev) => {
        // Check if we have an optimistic message with this tempId
        if (msg.tempId) {
          const paramsIndex = prev.findIndex((m) => m.tempId === msg.tempId);
          if (paramsIndex !== -1) {
            const newLogs = [...prev];
            newLogs[paramsIndex] = {
              ...msg,
              senderId: prev[paramsIndex].senderId, // Keep local sender (Me/UserId)
            };
            return newLogs;
          }
        }
        // Deduplicate by ID if it exists
        if (msg.id && prev.some((m) => m.id === msg.id)) {
          return prev;
        }
        return [...prev, msg];
      });
    };

    const handleMemberOnline = (payload: any) => {
      console.log("Member Online:", payload);
    };

    const handleGroupTyping = (data: {
      userId: string;
      groupId: string;
      isTyping: boolean;
    }) => {
      if (data.groupId !== groupId) return;
      setTypingUsers((prev) => {
        const next = new Set(prev);
        if (data.isTyping) next.add(data.userId);
        else next.delete(data.userId);
        return next;
      });
      // Fetch user name if typing
      if (data.isTyping && data.userId !== userId) fetchUser(data.userId);
    };

    const handleGroupReaction = (data: {
      messageId: string;
      userId: string;
      emoji: string;
    }) => {
      setLogs((prev) =>
        prev.map((msg) => {
          const msgId = msg.id || msg.tempId;
          if (msgId !== data.messageId) return msg;

          // Remove existing reaction from this user (if any)
          const reactions = (msg.reactions || []).filter(
            (r) => r.userId !== data.userId && r.userId !== "Me", // cleanup "Me" if it matches
          );

          // If the reaction is from ME (the real user), we might have an optimistic "Me" reaction.
          // The filter above removes r.userId !== data.userId.
          // If data.userId === myUserId, we want to ensure we don't have a specific "Me" duplicate.
          // Ideally, we replace "Me" with the real userId.

          if (data.userId === userId) {
            // This is my reaction coming back from server.
            // We should have cleared "Me" above? No, r.userId !== "Me".
            // Actually, the optimistic add puts userId="Me".
            // The server event has userId="UUID".
            // We need to remove the "Me" one if we receive a reaction from our real UUID.
            const isMyReaction = (r: Reaction) =>
              r.userId === "Me" || r.userId === userId;
            const others = (msg.reactions || []).filter(
              (r) => !isMyReaction(r),
            );
            others.push({ emoji: data.emoji, userId: data.userId });
            return { ...msg, reactions: others };
          } else {
            reactions.push({ emoji: data.emoji, userId: data.userId });
            return { ...msg, reactions };
          }
        }),
      );
    };

    const handleReactionRemoved = (data: {
      messageId: string;
      userId: string;
    }) => {
      setLogs((prev) =>
        prev.map((msg) => {
          const msgId = msg.id || msg.tempId;
          if (msgId !== data.messageId) return msg;

          let reactions = msg.reactions || [];
          if (data.userId === userId) {
            // Remove "Me" and real ID
            reactions = reactions.filter(
              (r) => r.userId !== "Me" && r.userId !== userId,
            );
          } else {
            reactions = reactions.filter((r) => r.userId !== data.userId);
          }
          return { ...msg, reactions };
        }),
      );
    };

    // Handle message confirmation: update tempId messages with real DB UUID
    const handleMessageConfirmed = (data: {
      tempId: string;
      messageId: string;
      createdAt: string;
    }) => {
      console.log("Message confirmed:", data);
      setLogs((prev) =>
        prev.map((msg) => {
          if (msg.tempId === data.tempId) {
            return {
              ...msg,
              id: data.messageId,
              createdAt: data.createdAt || msg.createdAt,
            };
          }
          return msg;
        }),
      );
    };

    // Handle auto-sync history sent on join (reconcile optimistic state)
    const handleAutoHistory = (payload: { groupId: string; data: any[] }) => {
      if (payload.groupId !== groupId) return;
      console.log(
        `Auto-sync: received ${payload.data?.length} messages for group ${payload.groupId}`,
      );
      if (!payload.data || payload.data.length === 0) return;

      setLogs((prev) => {
        // Build a set of real IDs from server messages
        const serverMsgs = payload.data.map((m: any) => ({
          id: m.id,
          content: m.content,
          senderId: m.senderId,
          groupId: m.groupId,
          type: m.type,
          mediaUrl: m.mediaUrl,
          reactions: m.reactions,
          createdAt: m.createdAt,
        }));
        const serverIds = new Set(serverMsgs.map((m: GroupMessage) => m.id));

        // Keep local optimistic messages that aren't yet confirmed (no matching server ID)
        // Drop local messages that now exist on the server (reconcile)
        const unresolvedLocal = prev.filter(
          (local) => !local.id || !serverIds.has(local.id),
        );

        // Filter out unresolvedLocal items whose content+sender match a server msg (temp→confirmed)
        const reconciled = unresolvedLocal.filter(
          (local) =>
            !serverMsgs.some(
              (s: GroupMessage) =>
                s.senderId === userId &&
                (local.senderId === "Me" || local.senderId === userId) &&
                s.content === local.content,
            ),
        );

        // Merge: server messages + any remaining unresolved local messages
        const existIds = new Set(serverMsgs.map((m: GroupMessage) => m.id));
        const finalLocal = reconciled.filter(
          (m) => !m.id || !existIds.has(m.id),
        );
        return [...serverMsgs, ...finalLocal];
      });
    };

    groupsSocket.on("group_message", handleGroupMessage);
    groupsSocket.on("member_online", handleMemberOnline);
    groupsSocket.on("group_typing", handleGroupTyping);
    groupsSocket.on("group_reaction", handleGroupReaction);
    groupsSocket.on("reaction_removed", handleReactionRemoved);
    groupsSocket.on("message_confirmed", handleMessageConfirmed);
    groupsSocket.on("history", handleAutoHistory);

    return () => {
      groupsSocket.off("group_message", handleGroupMessage);
      groupsSocket.off("member_online", handleMemberOnline);
      groupsSocket.off("group_typing", handleGroupTyping);
      groupsSocket.off("group_reaction", handleGroupReaction);
      groupsSocket.off("reaction_removed", handleReactionRemoved);
      groupsSocket.off("message_confirmed", handleMessageConfirmed);
      groupsSocket.off("history", handleAutoHistory);
    };
  }, [groupsSocket, groupId, userId]);

  useEffect(() => {
    setTypingUsers(new Set());
  }, [groupId]);

  const emitTyping = useCallback(
    debounce((isTyping: boolean, gId: string, socket: any) => {
      if (!gId || !socket) return;
      socket.emit("typing", { groupId: gId, isTyping });
    }, 500),
    [],
  );

  // ─── Join Group ─────────────────────────────────────
  const joinGroup = async () => {
    if (!groupsSocket || !groupId || !token) return;

    try {
      // 1. Join via REST API (DB Membership)
      await axios.post(
        `http://localhost:3000/api/v1/groups/${groupId}/join`,
        {},
        { headers: { Authorization: `Bearer ${token}` } },
      );
      console.log("Joined group via REST");

      // 2. Join Socket Room
      groupsSocket.emit("join_group", { groupId }, (response: any) => {
        console.log("Join Group Socket Response:", response);
        if (response?.status === "joined") {
          setJoinedGroups((prev) =>
            prev.includes(groupId) ? prev : [...prev, groupId],
          );
        } else {
          alert("Failed to join group socket: " + JSON.stringify(response));
        }
      });
    } catch (error: any) {
      console.error("Failed to join group:", error);
      // If error is 400 (likely "Already a member"), proceed to socket join
      if (error.response?.status === 400) {
        console.log(
          "REST join failed (likely already member), attempting socket join...",
        );
        groupsSocket.emit("join_group", { groupId }, (response: any) => {
          console.log("Socket join response:", response);
          if (response?.status === "joined") {
            setJoinedGroups((prev) =>
              prev.includes(groupId) ? prev : [...prev, groupId],
            );
          } else {
            alert(
              "Failed to join socket (after REST error): " +
                JSON.stringify(response),
            );
          }
        });
      } else {
        alert(
          `Failed to join group: ${error.response?.data?.message || error.message}`,
        );
      }
    }
  };

  const handleInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    setMessage(e.target.value);
    if (groupId && groupsSocket) {
      emitTyping(true, groupId, groupsSocket);
      setTimeout(() => emitTyping(false, groupId, groupsSocket), 2000);
    }
  };

  // ─── File Upload ─────────────────────────────────────
  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !token || !groupId) return;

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

      const payload = {
        groupId,
        content: fileName || file.name,
        type,
        mediaUrl: url,
        tempId: Date.now().toString(),
      };

      groupsSocket?.emit("send_message", payload, (response: any) => {
        console.log("File message ack:", response);
      });

      setLogs((prev) => [
        ...prev,
        { ...payload, senderId: "Me", createdAt: new Date().toISOString() },
      ]);
    } catch (error: any) {
      console.error("File upload failed:", error);
      alert(`Upload failed: ${error.response?.data?.message || error.message}`);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const sendMessage = () => {
    if (!groupsSocket || !groupId || !message) return;
    const payload = {
      groupId,
      content: message,
      tempId: Date.now().toString(),
    };
    groupsSocket.emit("send_message", payload, (response: any) => {
      console.log("Send Message Ack:", response);
    });
    setLogs((prev) => [
      ...prev,
      { ...payload, senderId: "Me", createdAt: new Date().toISOString() },
    ]);
    setMessage("");
    emitTyping(false, groupId, groupsSocket);
  };
  // ─── Reactions ─────────────────────────────────────
  const addReaction = (messageId: string, emoji: string) => {
    if (!groupsSocket) return;
    groupsSocket.emit("add_reaction", { messageId, emoji }, (res: any) => {
      console.log("Reaction ack:", res);
    });
    // Optimistic update
    setLogs((prev) =>
      prev.map((msg) => {
        const msgId = msg.id || msg.tempId;
        if (msgId !== messageId) return msg;

        // Remove my existing reactions
        const reactions = (msg.reactions || []).filter(
          (r) => r.userId !== "Me" && r.userId !== userId,
        );
        reactions.push({ emoji, userId: userId || "Me" }); // Use real ID if available
        return { ...msg, reactions };
      }),
    );
    setActiveEmojiPicker(null);
  };

  const isMe = (msg: GroupMessage) =>
    msg.senderId === "Me" || msg.senderId === userId;

  const groupReactions = (reactions?: Reaction[]) => {
    if (!reactions || reactions.length === 0) return [];
    const map: Record<string, number> = {};
    for (const r of reactions) {
      map[r.emoji] = (map[r.emoji] || 0) + 1;
    }
    return Object.entries(map).map(([emoji, count]) => ({ emoji, count }));
  };

  const renderAttachment = (msg: GroupMessage) => {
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
    <div className="rounded-xl border border-gray-200 bg-white overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 bg-gradient-to-r from-emerald-50 to-white border-b border-gray-100">
        <div className="flex items-center gap-2">
          <svg
            className="w-4 h-4 text-emerald-500"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={2}
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M18 18.72a9.094 9.094 0 0 0 3.741-.479 3 3 0 0 0-4.682-2.72m.94 3.198.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0 1 12 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 0 1 6 18.719m12 0a5.971 5.971 0 0 0-.941-3.197m0 0A5.995 5.995 0 0 0 12 12.75a5.995 5.995 0 0 0-5.058 2.772m0 0a3 3 0 0 0-4.681 2.72 8.986 8.986 0 0 0 3.74.477m.94-3.197a5.971 5.971 0 0 0-.94 3.197M15 6.75a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm6 3a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0Zm-13.5 0a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0Z"
            />
          </svg>
          <h3 className="text-sm font-semibold text-gray-700">Group Chat</h3>
        </div>
      </div>

      <div className="p-4 space-y-3">
        {/* Group ID + Join */}
        <div className="flex gap-2">
          <input
            type="text"
            placeholder="Enter Group ID..."
            value={groupId}
            onChange={(e) => setGroupId(e.target.value)}
            className="flex-1 px-3 py-2 text-xs border border-gray-300 rounded-lg bg-white placeholder-gray-400"
          />
          <button
            onClick={joinGroup}
            disabled={!groupId || !groupsSocket}
            className="px-3 py-2 bg-emerald-500 text-white text-xs font-medium rounded-lg hover:bg-emerald-600 disabled:opacity-40 disabled:cursor-not-allowed shadow-sm"
          >
            Join
          </button>
        </div>

        {/* Joined Groups Tags */}
        {joinedGroups.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {joinedGroups.map((gid) => (
              <span
                key={gid}
                className="inline-flex items-center gap-1 px-2 py-0.5 bg-emerald-50 text-emerald-700 text-[10px] font-medium rounded-full border border-emerald-200"
              >
                <div className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                {gid.slice(0, 8)}…
              </span>
            ))}
          </div>
        )}

        {/* Messages Area */}
        <div className="h-56 rounded-lg border border-gray-200 bg-gray-50/50 overflow-y-auto p-3 space-y-2">
          {hasMore && logs.length > 0 && (
            <div className="flex justify-center py-2">
              <button
                onClick={loadMoreMessages}
                className="text-xs text-emerald-500 hover:text-emerald-700 bg-emerald-50 px-3 py-1 rounded-full transition-colors"
                disabled={uploading}
              >
                Load older messages
              </button>
            </div>
          )}
          {logs.length === 0 && (
            <div className="flex flex-col items-center justify-center h-full text-gray-400">
              <svg
                className="w-8 h-8 mb-2 opacity-50"
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth={1.5}
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M18 18.72a9.094 9.094 0 0 0 3.741-.479 3 3 0 0 0-4.682-2.72m.94 3.198.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0 1 12 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 0 1 6 18.719m12 0a5.971 5.971 0 0 0-.941-3.197m0 0A5.995 5.995 0 0 0 12 12.75a5.995 5.995 0 0 0-5.058 2.772m0 0a3 3 0 0 0-4.681 2.72 8.986 8.986 0 0 0 3.74.477m.94-3.197a5.971 5.971 0 0 0-.94 3.197M15 6.75a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm6 3a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0Zm-13.5 0a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0Z"
                />
              </svg>
              <span className="text-xs">No group messages</span>
            </div>
          )}
          {logs.map((log, i) => {
            const msgId = log.id || log.tempId || String(i);
            return (
              <div
                key={i}
                className={`flex ${isMe(log) ? "justify-end" : "justify-start"} group`}
              >
                <div className="relative max-w-[80%]">
                  <div
                    className={`px-3 py-2 rounded-2xl ${
                      isMe(log)
                        ? "bg-emerald-500 text-white rounded-br-md"
                        : "bg-white text-gray-800 border border-gray-200 rounded-bl-md shadow-sm"
                    }`}
                  >
                    {!isMe(log) && (
                      <div className="text-[10px] font-semibold text-emerald-600 mb-0.5">
                        {userMap[log.senderId] ||
                          (log.senderId
                            ? log.senderId.slice(0, 8) + "..."
                            : "Unknown")}
                      </div>
                    )}
                    {renderAttachment(log)}
                    {!(log.type === "IMAGE" && log.mediaUrl) && (
                      <div className="text-sm leading-relaxed">
                        {log.content}
                      </div>
                    )}
                    <div
                      className={`text-[10px] mt-1 flex items-center gap-1 ${isMe(log) ? "text-emerald-200" : "text-gray-400"}`}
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

                  {/* Emoji picker toggle */}
                  {msgId && (
                    <button
                      onClick={() =>
                        setActiveEmojiPicker(
                          activeEmojiPicker === msgId ? null : msgId,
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
                  {activeEmojiPicker === msgId && (
                    <div
                      className={`absolute z-10 ${isMe(log) ? "right-0" : "left-0"} -bottom-8 flex gap-1 bg-white border border-gray-200 rounded-full px-2 py-1 shadow-lg`}
                    >
                      {EMOJI_OPTIONS.map((emoji) => (
                        <button
                          key={emoji}
                          onClick={() => addReaction(msgId, emoji)}
                          className="hover:scale-125 transition-transform text-sm"
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {typingUsers.size > 0 && (
            <div className="text-xs text-gray-500 italic animate-pulse px-2 pb-2">
              {getTypingText()}
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Input */}
        <div className="flex gap-2">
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
            disabled={uploading || !groupId || !token}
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
            placeholder="Type a group message..."
            value={message}
            onChange={handleInput}
            onKeyDown={(e) => e.key === "Enter" && sendMessage()}
            className="flex-1 px-3 py-2.5 text-sm border border-gray-300 rounded-xl bg-white placeholder-gray-400"
          />
          <button
            onClick={sendMessage}
            disabled={!message || !groupId}
            className="px-4 py-2.5 bg-emerald-600 text-white rounded-xl hover:bg-emerald-700 disabled:opacity-40 disabled:cursor-not-allowed shadow-sm"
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
