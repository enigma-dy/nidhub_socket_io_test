import { useState } from "react";
import { useSocket } from "../SocketContext.js";

export const ConnectionManager: React.FC = () => {
  const { connect, disconnect, isConnected } = useSocket();
  const [inputToken, setInputToken] = useState("");
  const [userId, setUserId] = useState<string | null>(null);

  const handleConnect = () => {
    if (inputToken) {
      try {
        const payload = JSON.parse(atob(inputToken.split(".")[1]));
        const uId = payload.userId || payload.sub;
        setUserId(uId);
        connect(inputToken, uId);
      } catch (e) {
        console.error("Failed to decode token", e);
        setUserId("Invalid Token");
        // Still try to connect even if decode fails (though likely will fail auth)
        connect(inputToken);
      }
    }
  };

  const handleDisconnect = () => {
    disconnect();
    setUserId(null);
  };

  return (
    <div className="rounded-xl border border-gray-200 bg-gray-50/50 p-4 space-y-3">
      {/* Section Title */}
      <div className="flex items-center gap-2 mb-1">
        <svg
          className="w-4 h-4 text-gray-500"
          fill="none"
          viewBox="0 0 24 24"
          strokeWidth={2}
          stroke="currentColor"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M13.19 8.688a4.5 4.5 0 0 1 1.242 7.244l-4.5 4.5a4.5 4.5 0 0 1-6.364-6.364l1.757-1.757m9.686-5.514a4.5 4.5 0 0 0-1.242-7.244l-4.5-4.5a4.5 4.5 0 0 0-6.364 6.364L4.343 8.757"
          />
        </svg>
        <h3 className="text-xs font-semibold text-gray-600 uppercase tracking-wider">
          Connection
        </h3>
      </div>

      {/* Token Input */}
      <div className="flex gap-2">
        <input
          type="text"
          placeholder="Paste JWT Token..."
          value={inputToken}
          onChange={(e) => setInputToken(e.target.value)}
          className="flex-1 px-3 py-2 text-xs border border-gray-300 rounded-lg bg-white placeholder-gray-400 focus:ring-2 focus:ring-indigo-200"
        />
        {!isConnected.social ? (
          <button
            onClick={handleConnect}
            disabled={!inputToken}
            className="px-4 py-2 bg-indigo-600 text-white text-xs font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed shadow-sm"
          >
            Connect
          </button>
        ) : (
          <button
            onClick={handleDisconnect}
            className="px-4 py-2 bg-red-500 text-white text-xs font-medium rounded-lg hover:bg-red-600 shadow-sm"
          >
            Disconnect
          </button>
        )}
      </div>

      {/* Status Pills */}
      <div className="flex items-center gap-2">
        <StatusPill label="Social" connected={isConnected.social} />
        <StatusPill label="Groups" connected={isConnected.groups} />
        <StatusPill label="SSE" connected={isConnected.sse} />
      </div>

      {/* User ID Display */}
      {userId && (
        <div className="flex items-center gap-2 px-3 py-2 bg-indigo-50 rounded-lg border border-indigo-100">
          <svg
            className="w-3.5 h-3.5 text-indigo-500 shrink-0"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={2}
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M15.75 6a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0ZM4.501 20.118a7.5 7.5 0 0 1 14.998 0"
            />
          </svg>
          <code className="text-[11px] font-mono text-indigo-700 select-all break-all leading-tight">
            {userId}
          </code>
        </div>
      )}
    </div>
  );
};

const StatusPill: React.FC<{ label: string; connected: boolean }> = ({
  label,
  connected,
}) => (
  <div
    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium ${
      connected
        ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
        : "bg-gray-100 text-gray-500 border border-gray-200"
    }`}
  >
    <div
      className={`w-1.5 h-1.5 rounded-full ${connected ? "bg-emerald-500 animate-pulse-dot" : "bg-gray-400"}`}
    />
    {label}
  </div>
);
