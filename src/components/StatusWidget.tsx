import React, {
  useState,
  useEffect,
  useCallback,
  useRef,
  useMemo,
} from "react";
import axios from "axios";
import { useSocket } from "../SocketContext.js";

interface Story {
  id: string;
  authorId: string;
  type: string;
  mediaUrl?: string;
  textContent?: string;
  isViewed: boolean;
  author?: {
    firstName: string;
    lastName: string;
    profilePictureUrl?: string;
  };
  createdAt: string;
}

export const StatusWidget: React.FC = () => {
  const { token, isConnected, onNotification, connectWithSSEToken } =
    useSocket();
  const [stories, setStories] = useState<Story[]>([]);
  const [isUploading, setIsUploading] = useState(false);

  const [uploadText, setUploadText] = useState("");
  const [selectedStory, setSelectedStory] = useState<Story | null>(null);

  // Status State
  const [statusText, setStatusText] = useState("");
  const [statusEmoji, setStatusEmoji] = useState("💬");
  const [isSettingStatus, setIsSettingStatus] = useState(false);
  const hasInitializedSSE = useRef(false);

  // Reset initialization flag when token changes (disconnect/reconnect)
  useEffect(() => {
    hasInitializedSSE.current = false;
  }, [token]);

  const fetchFeed = useCallback(async () => {
    if (!token) return;
    try {
      const response = await axios.get(
        "http://localhost:3000/api/v1/stories/feed",
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      setStories(response.data);
    } catch (e) {
      console.error("Failed to fetch stories feed", e);
    }
  }, [token]);

  // Fetch initial status and connect SSE (runs once per token)
  useEffect(() => {
    if (!token || hasInitializedSSE.current) return;
    hasInitializedSSE.current = true;

    const initStatus = async () => {
      try {
        const response = await axios.get(
          "http://localhost:3000/api/v1/stories/status",
          {
            headers: { Authorization: `Bearer ${token}` },
          },
        );
        const { status, streamToken } = response.data;

        if (status) {
          setStatusText(status.text || "");
          setStatusEmoji(status.emoji || "💬");
        }

        if (streamToken) {
          console.log("Using bundled stream token for SSE connection");
          connectWithSSEToken(token, streamToken);
        }
      } catch (e) {
        console.error("Failed to fetch status", e);
        hasInitializedSSE.current = false; // Allow retry on failure
      }
    };

    initStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    if (isConnected.sse) {
      fetchFeed();
      const cleanup = onNotification((data) => {
        console.log("socket context received notification:", data);
        if (data.type === "STORY_CREATED") {
          console.log("New story notification received!", data.payload);
          fetchFeed();
        }
        if (data.type === "STATUS_UPDATED") {
          console.log("Status update received!", data.payload);
          // Optional: Add a visual indicator or toast
          alert(
            `Status Update from ${data.payload.userId}: ${data.payload.emoji || ""} ${data.payload.text || ""}`,
          );
        }
      });
      return cleanup;
    }
  }, [isConnected.sse, fetchFeed, onNotification]);

  const handleUpload = async () => {
    if (!uploadText || !token) return;
    setIsUploading(true);
    try {
      await axios.post(
        "http://localhost:3000/api/v1/stories",
        {
          type: "TEXT",
          textContent: uploadText,
          visibility: "FOLLOWERS_ONLY",
        },
        { headers: { Authorization: `Bearer ${token}` } },
      );
      setUploadText("");
      fetchFeed();
    } catch (e) {
      console.error("Failed to upload story", e);
    } finally {
      setIsUploading(false);
    }
  };

  const handleSetStatus = async () => {
    if (!token) return;
    try {
      await axios.post(
        "http://localhost:3000/api/v1/stories/status",
        {
          text: statusText,
          emoji: statusEmoji,
        },
        { headers: { Authorization: `Bearer ${token}` } },
      );
      alert("User Status Updated!");
      setIsSettingStatus(false);
      setStatusText("");
    } catch (e: any) {
      console.error("Failed to set status", e);
      alert(`Failed: ${e.response?.data?.message || e.message}`);
    }
  };

  const handleViewStory = async (story: Story) => {
    setSelectedStory(story);
    if (!story.isViewed && token) {
      try {
        await axios.post(
          `http://localhost:3000/api/v1/stories/${story.id}/view`,
          {},
          { headers: { Authorization: `Bearer ${token}` } },
        );
        // Refresh local state to mark as viewed
        setStories((prev) =>
          prev.map((s) => (s.id === story.id ? { ...s, isViewed: true } : s)),
        );
      } catch (e) {
        console.error("Failed to log view", e);
      }
    }
  };

  // Group stories by author for WhatsApp-like circle display
  const authorGroups = useMemo(() => {
    const groups = new Map<
      string,
      { author: Story["author"]; stories: Story[]; allViewed: boolean }
    >();
    for (const story of stories) {
      const authorId = story.authorId;
      if (!groups.has(authorId)) {
        groups.set(authorId, {
          author: story.author,
          stories: [],
          allViewed: true,
        });
      }
      const group = groups.get(authorId)!;
      group.stories.push(story);
      if (!story.isViewed) group.allViewed = false;
    }
    return Array.from(groups.values());
  }, [stories]);

  if (!token) return null;

  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden flex flex-col">
      <div className="p-3 border-b border-gray-100 flex items-center justify-between">
        <h3 className="text-sm font-bold text-gray-800">Stories</h3>
        <button
          onClick={() => fetchFeed()}
          className="text-[10px] text-indigo-600 hover:underline"
        >
          Refresh
        </button>
      </div>

      {/* Stories List */}
      <div className="p-3 flex gap-3 overflow-x-auto no-scrollbar bg-gray-50/50">
        <div
          className="flex flex-col items-center gap-1 cursor-pointer group"
          onClick={() => setIsUploading(!isUploading)}
        >
          <div className="w-12 h-12 rounded-full border-2 border-dashed border-indigo-400 flex items-center justify-center bg-white group-hover:bg-indigo-50 transition-colors">
            <svg
              className="w-6 h-6 text-indigo-500"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 4v16m8-8H4"
              />
            </svg>
          </div>
          <span className="text-[10px] font-medium text-gray-500">Post</span>
        </div>

        <div
          className="flex flex-col items-center gap-1 cursor-pointer group"
          onClick={() => setIsSettingStatus(!isSettingStatus)}
        >
          <div className="w-12 h-12 rounded-full border-2 border-dashed border-emerald-400 flex items-center justify-center bg-white group-hover:bg-emerald-50 transition-colors">
            <span className="text-xl">🙂</span>
          </div>
          <span className="text-[10px] font-medium text-gray-500">Status</span>
        </div>

        {authorGroups.map((group) => (
          <div
            key={group.stories[0].authorId}
            className="flex flex-col items-center gap-1 cursor-pointer shrink-0"
            onClick={() => handleViewStory(group.stories[0])}
          >
            <div
              className={`w-12 h-12 rounded-full p-0.5 border-2 ${
                group.allViewed ? "border-gray-300" : "border-indigo-500"
              }`}
            >
              <div className="w-full h-full rounded-full bg-gray-200 flex items-center justify-center text-xs font-bold text-gray-500 overflow-hidden">
                {group.author?.profilePictureUrl ? (
                  <img
                    src={group.author.profilePictureUrl}
                    alt="avatar"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span>{group.author?.firstName?.[0] || "U"}</span>
                )}
              </div>
            </div>
            <span className="text-[10px] font-medium text-gray-600 truncate w-14 text-center">
              {group.author?.firstName || "User"}
              {group.stories.length > 1 && (
                <span className="text-indigo-500 ml-0.5">
                  ({group.stories.length})
                </span>
              )}
            </span>
          </div>
        ))}

        {stories.length === 0 && (
          <div className="flex-1 flex items-center justify-center py-2">
            <span className="text-[10px] text-gray-400 italic">
              No stories from friends
            </span>
          </div>
        )}
      </div>

      {/* Upload Section */}
      {isUploading && (
        <div className="p-3 bg-indigo-50 border-t border-indigo-100 space-y-2">
          <textarea
            value={uploadText}
            onChange={(e) => setUploadText(e.target.value)}
            placeholder="What's on your mind?"
            className="w-full p-2 text-xs border border-indigo-200 rounded-lg focus:ring-1 focus:ring-indigo-400 outline-none h-16 resize-none"
          />
          <div className="flex justify-end gap-2">
            <button
              onClick={() => setIsUploading(false)}
              className="px-3 py-1 text-[10px] font-medium text-gray-600 hover:text-gray-800"
            >
              Cancel
            </button>
            <button
              onClick={handleUpload}
              className="px-3 py-1 bg-indigo-600 text-white text-[10px] font-bold rounded-lg hover:bg-indigo-700 shadow-sm"
            >
              Share Story
            </button>
          </div>
        </div>
      )}

      {/* Status Setting Section */}
      {isSettingStatus && (
        <div className="p-3 bg-emerald-50 border-t border-emerald-100 space-y-2">
          <div className="flex gap-2">
            <input
              type="text"
              value={statusEmoji}
              onChange={(e) => setStatusEmoji(e.target.value)}
              placeholder="Emoji"
              className="w-12 p-2 text-center text-xs border border-emerald-200 rounded-lg focus:ring-1 focus:ring-emerald-400 outline-none"
              maxLength={2}
            />
            <input
              type="text"
              value={statusText}
              onChange={(e) => setStatusText(e.target.value)}
              placeholder="What's your status?"
              className="flex-1 p-2 text-xs border border-emerald-200 rounded-lg focus:ring-1 focus:ring-emerald-400 outline-none"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              onClick={() => setIsSettingStatus(false)}
              className="px-3 py-1 text-[10px] font-medium text-gray-600 hover:text-gray-800"
            >
              Cancel
            </button>
            <button
              onClick={handleSetStatus}
              className="px-3 py-1 bg-emerald-600 text-white text-[10px] font-bold rounded-lg hover:bg-emerald-700 shadow-sm"
            >
              Set Status
            </button>
          </div>
        </div>
      )}

      {/* Story Viewer Modal */}
      {selectedStory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="relative w-full max-w-sm bg-gradient-to-b from-indigo-900 to-black rounded-2xl overflow-hidden aspect-[9/16] flex flex-col shadow-2xl">
            {/* Header */}
            <div className="absolute top-0 left-0 right-0 p-4 flex items-center gap-3 bg-gradient-to-b from-black/60 to-transparent z-10">
              <div className="w-8 h-8 rounded-full bg-indigo-500 border border-white/20 flex items-center justify-center text-white text-xs font-bold">
                {selectedStory.author?.firstName?.[0]}
              </div>
              <div className="flex-1">
                <p className="text-white text-xs font-bold">
                  {selectedStory.author?.firstName}{" "}
                  {selectedStory.author?.lastName}
                </p>
                <p className="text-white/60 text-[10px]">
                  {new Date(selectedStory.createdAt).toLocaleTimeString()}
                </p>
              </div>
              <button
                onClick={() => setSelectedStory(null)}
                className="text-white/80 hover:text-white"
              >
                <svg
                  className="w-5 h-5"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </button>
            </div>

            {/* Content */}
            <div className="flex-1 flex items-center justify-center p-8">
              {selectedStory.type === "TEXT" ? (
                <p className="text-white text-xl font-medium text-center leading-relaxed">
                  {selectedStory.textContent}
                </p>
              ) : (
                <img
                  src={selectedStory.mediaUrl}
                  alt="Story"
                  className="max-w-full max-h-full object-contain"
                />
              )}
            </div>

            {/* Overlay Progress Bar (Simulation) */}
            <div className="absolute top-0 left-0 right-0 h-1 bg-white/20">
              <div className="h-full bg-indigo-500 animate-[progress_5s_linear_forwards]" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
