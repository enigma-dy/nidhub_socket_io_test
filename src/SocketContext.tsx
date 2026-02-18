import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  useCallback,
} from "react";
import { io, Socket } from "socket.io-client";
import axios from "axios";

export interface SocketContextType {
  socialSocket: Socket | null;
  groupsSocket: Socket | null;
  isConnected: { social: boolean; groups: boolean; sse: boolean };
  connect: (token: string, userId?: string) => void;
  connectWithSSEToken: (
    token: string,
    sseToken: string,
    userId?: string,
  ) => void;
  disconnect: () => void;
  token: string | null;
  userId: string | null;
  onNotification: (callback: (data: any) => void) => () => void;
}

const SocketContext = createContext<SocketContextType | undefined>(undefined);

export const SocketProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [socialSocket, setSocialSocket] = useState<Socket | null>(null);
  const [groupsSocket, setGroupsSocket] = useState<Socket | null>(null);
  const [sseSource, setSseSource] = useState<EventSource | null>(null);
  const [isConnected, setIsConnected] = useState({
    social: false,
    groups: false,
    sse: false,
  });
  const [token, setToken] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);

  // Use a ref for notification callbacks to avoid stale closures
  // and prevent re-renders when callbacks are added/removed
  const notificationCallbacksRef = useRef<Set<(data: any) => void>>(new Set());

  const onNotification = useCallback((callback: (data: any) => void) => {
    notificationCallbacksRef.current.add(callback);
    return () => {
      notificationCallbacksRef.current.delete(callback);
    };
  }, []);

  const connectSSE = async (jwt: string, preFetchedToken?: string) => {
    try {
      let streamToken = preFetchedToken;

      if (!streamToken) {
        const response = await axios.get(
          "http://localhost:3000/api/v1/social/notifications/stream-token",
          {
            headers: { Authorization: `Bearer ${jwt}` },
          },
        );
        streamToken = response.data.token;
      }

      const source = new EventSource(
        `http://localhost:3000/api/v1/social/notifications/stream?token=${streamToken}`,
      );

      source.onopen = () => {
        console.log("SSE Connected");
        setIsConnected((prev) => ({ ...prev, sse: true }));
      };

      source.onerror = (err) => {
        console.error("SSE Error:", err);
        setIsConnected((prev) => ({ ...prev, sse: false }));
        source.close();
      };

      source.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          // Read from ref to always get current callbacks (no stale closure)
          notificationCallbacksRef.current.forEach((cb) => cb(data));
        } catch (e) {
          console.error("Error parsing SSE data:", e);
        }
      };

      setSseSource(source);
    } catch (e) {
      console.error("Failed to connect to SSE:", e);
    }
  };

  const connect = (jwt: string, uId?: string) => {
    setToken(jwt);
    if (uId) setUserId(uId);

    // Connect to Social Namespace
    const sSocket = io("http://localhost:3000/social", {
      auth: { token: jwt },
      transports: ["websocket"],
    });

    sSocket.on("connect", () => {
      console.log("Connected to Social Namespace");
      setIsConnected((prev) => ({ ...prev, social: true }));
      sSocket.emit("register");
    });

    sSocket.on("disconnect", () => {
      console.log("Disconnected from Social Namespace");
      setIsConnected((prev) => ({ ...prev, social: false }));
    });

    setSocialSocket(sSocket);

    // Connect to Groups Namespace
    const gSocket = io("http://localhost:3000/groups", {
      auth: { token: jwt },
      transports: ["websocket"],
    });

    gSocket.on("connect", () => {
      console.log("Connected to Groups Namespace");
      setIsConnected((prev) => ({ ...prev, groups: true }));
    });

    gSocket.on("disconnect", () => {
      console.log("Disconnected from Groups Namespace");
      setIsConnected((prev) => ({ ...prev, groups: false }));
    });

    setGroupsSocket(gSocket);

    // SSE is connected by StatusWidget via connectWithSSEToken
    // using the bundled stream token from GET /stories/status
  };

  const connectWithSSEToken = (
    jwt: string,
    sseToken: string,
    _uId?: string,
  ) => {
    // Only connect SSE using the pre-fetched token
    // WebSocket connections are handled by ConnectionManager's connect()
    connectSSE(jwt, sseToken);
  };

  const disconnect = () => {
    if (socialSocket) socialSocket.disconnect();
    if (groupsSocket) groupsSocket.disconnect();
    if (sseSource) sseSource.close();
    setSocialSocket(null);
    setGroupsSocket(null);
    setSseSource(null);
    setToken(null);
    setUserId(null);
    setIsConnected({ social: false, groups: false, sse: false });
  };

  // Separate cleanup effects to prevent one connection update from killing others
  useEffect(() => {
    return () => {
      if (socialSocket) {
        console.log("Cleaning up social socket");
        socialSocket.disconnect();
      }
    };
  }, [socialSocket]);

  useEffect(() => {
    return () => {
      if (groupsSocket) {
        console.log("Cleaning up groups socket");
        groupsSocket.disconnect();
      }
    };
  }, [groupsSocket]);

  useEffect(() => {
    return () => {
      if (sseSource) {
        console.log("Cleaning up SSE source");
        sseSource.close();
      }
    };
  }, [sseSource]);

  return (
    <SocketContext.Provider
      value={{
        socialSocket,
        groupsSocket,
        isConnected,
        connect,
        connectWithSSEToken,
        disconnect,
        token,
        userId,
        onNotification,
      }}
    >
      {children}
    </SocketContext.Provider>
  );
};

export const useSocket = () => {
  const context = useContext(SocketContext);
  if (!context)
    throw new Error("useSocket must be used within a SocketProvider");
  return context;
};
