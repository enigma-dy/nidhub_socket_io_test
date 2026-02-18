import { SocketProvider } from "../SocketContext.js";
import { ConnectionManager } from "./ConnectionManager.js";
import { PrivateChat } from "./PrivateChat.js";
import { GroupChat } from "./GroupChat.js";
import { StatusWidget } from "./StatusWidget.js";

interface ChatWidgetProps {
  title: string;
  color: "indigo" | "emerald" | "amber";
}

const colorMap = {
  indigo: {
    header: "bg-indigo-600",
    badge: "bg-indigo-100 text-indigo-700",
  },
  emerald: {
    header: "bg-emerald-600",
    badge: "bg-emerald-100 text-emerald-700",
  },
  amber: {
    header: "bg-amber-600",
    badge: "bg-amber-100 text-amber-700",
  },
};

export const ChatWidget: React.FC<ChatWidgetProps> = ({ title, color }) => {
  const colors = colorMap[color];

  return (
    <SocketProvider>
      <div className="flex flex-col h-full bg-white rounded-xl shadow-md overflow-hidden border border-gray-200/50">
        {/* Column Header */}
        <div
          className={`${colors.header} text-white px-4 py-3 flex items-center justify-between`}
        >
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-white/50" />
            <span className="font-semibold text-sm tracking-wide">{title}</span>
          </div>
          <span
            className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${colors.badge}`}
          >
            Test Client
          </span>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <StatusWidget />
          <ConnectionManager />
          <PrivateChat />
          <GroupChat />
        </div>
      </div>
    </SocketProvider>
  );
};
