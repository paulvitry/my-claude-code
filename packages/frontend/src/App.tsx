import { Routes, Route } from "react-router-dom";
import { ChatContainer } from "./components/Chat/ChatContainer";
import { TopNav } from "./components/Nav/TopNav";
import { EvolveRoute } from "./routes/EvolveRoute";

export default function App() {
  return (
    <div className="flex h-screen flex-col">
      <TopNav />
      <div className="flex-1 overflow-auto">
        <Routes>
          <Route path="/" element={<ChatContainer />} />
          <Route path="/evolve" element={<EvolveRoute />} />
        </Routes>
      </div>
    </div>
  );
}
