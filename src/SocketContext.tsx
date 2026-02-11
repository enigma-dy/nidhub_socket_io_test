import React, { createContext, useContext, useState } from "react";
import { io, Socket } from "socket.io-client";

export interface SocketContextType {
  socialSocket: Socket | null;
  groupsSocket: Socket | null;
  isConnected: { social: boolean; groups: boolean };
  connect: (token: string, userId?: string) => void;
  disconnect: () => void;
  token: string | null;
  userId: string | null;
}

const SocketContext = createContext<SocketContextType | undefined>(undefined);

export const SocketProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [socialSocket, setSocialSocket] = useState<Socket | null>(null);
  const [groupsSocket, setGroupsSocket] = useState<Socket | null>(null);
  const [isConnected, setIsConnected] = useState({
    social: false,
    groups: false,
  });
  const [token, setToken] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);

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

      // Auto-register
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
  };

  const disconnect = () => {
    if (socialSocket) socialSocket.disconnect();
    if (groupsSocket) groupsSocket.disconnect();
    setSocialSocket(null);
    setGroupsSocket(null);
    setToken(null);
    setUserId(null);
    setIsConnected({ social: false, groups: false });
  };

  return (
    <SocketContext.Provider
      value={{
        socialSocket,
        groupsSocket,
        isConnected,
        connect,
        disconnect,
        token,
        userId,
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
