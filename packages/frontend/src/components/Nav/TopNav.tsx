import { NavLink } from "react-router-dom";
import { MessageSquare, Sparkles } from "lucide-react";

export function TopNav() {
  const linkBase =
    "flex items-center gap-2 px-3 py-1.5 rounded-md text-sm font-medium transition-colors";
  const linkActive = "bg-gray-200 text-gray-900 dark:bg-gray-800 dark:text-gray-100";
  const linkInactive =
    "text-gray-600 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800";

  return (
    <nav className="flex items-center gap-2 border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-4 py-2">
      <span className="mr-2 font-bold text-gray-900 dark:text-gray-100">
        my-claude-code
      </span>
      <NavLink
        to="/"
        end
        className={({ isActive }) =>
          `${linkBase} ${isActive ? linkActive : linkInactive}`
        }
      >
        <MessageSquare size={16} /> Chat
      </NavLink>
      <NavLink
        to="/evolve"
        className={({ isActive }) =>
          `${linkBase} ${isActive ? linkActive : linkInactive}`
        }
      >
        <Sparkles size={16} /> Evolve
      </NavLink>
    </nav>
  );
}
