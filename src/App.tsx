import { ChatWidget } from './components/ChatWidget.js';

function App() {
  return (
    <div className="h-screen flex flex-col bg-[#f0f2f5]">
      {/* Header */}
      <header className="px-6 py-4 bg-gradient-to-r from-indigo-600 via-indigo-500 to-purple-600 text-white shadow-lg">
        <h1 className="text-lg font-bold text-center tracking-tight">
          NidHub WebSocket Test Environment
        </h1>
        <p className="text-center text-xs text-indigo-200 mt-1 font-medium">
          Simulate up to 3 users simultaneously — Connect each column with a
          different token
        </p>
      </header>

      {/* Chat Columns */}
      <div className="flex-1 grid grid-cols-1 md:grid-cols-3 gap-3 p-3 overflow-hidden">
        <ChatWidget title="User A" color="indigo" />
        <ChatWidget title="User B" color="emerald" />
        <ChatWidget title="User C" color="amber" />
      </div>
    </div>
  );
}

export default App;
