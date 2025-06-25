import IndexPage from "@/pages/index";
import { useLocation } from "./atoms.js";
import SettingsDialog from "./components/SettingsDialog.js";
import ChatPage from "./pages/chat.js";
import DocumentContentsPage from "./pages/contents.js";
import DashboardPage from "./pages/dashboard.js";

export default function Page() {
  const location = useLocation();

  return (
    <div className="relative min-h-screen">
      {import.meta.env.VITE_ENABLE_SETTINGS === "true" ? (
        <div className="absolute bottom-2 left-4 z-20">
          <SettingsDialog />
        </div>
      ) : null}

      {location.path === "/" && <IndexPage />}
      {location.path === "/contents" && <DocumentContentsPage />}
      {location.path === "/chat" && <ChatPage />}
      {location.path === "/dashboard" && <DashboardPage />}
    </div>
  );
}
