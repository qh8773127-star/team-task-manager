import { useState, useEffect, useRef } from "react";
import NotificationBell from "./NotificationBell";
import { Link } from "react-router-dom";

const Navbar = ({ onLogout, onTeamAccepted, isLoggingOut }) => {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menuRef = useRef(null);

  const [userName] = useState(() => {
    return localStorage.getItem("userName") || "User";
  });

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setIsMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const initial = userName.charAt(0).toUpperCase();

  return (
    <nav className="bg-white shadow-sm px-4 py-3 md:px-6 sticky top-0 z-50">
      <div className="max-w-6xl mx-auto flex justify-between items-center">

        <div className="flex items-center gap-5">
          <h1 className="text-lg md:text-xl font-bold text-blue-600">TeamTask</h1>
          <Link to="/dashboard" className="hidden text-sm font-medium text-slate-600 hover:text-blue-600 md:block">Dashboard</Link>
          <Link to="/my-tasks" className="text-sm font-bold text-blue-700 hover:text-blue-800">My Tasks</Link>
        </div>
        <div className="relative" ref={menuRef}>
          <div className="inline-flex mr-2 align-middle">
            <NotificationBell onTeamAccepted={onTeamAccepted} />
          </div>
          <button
            onClick={() => setIsMenuOpen(!isMenuOpen)}
            className="flex items-center gap-3 hover:bg-gray-50 p-1.5 rounded-full transition-colors focus:outline-none"
          >
       
            <div className="w-8 h-8 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center font-bold text-sm">
              {initial}
            </div>
            <span className="hidden sm:block text-sm font-medium text-gray-700">
              {userName}
            </span>
          
            <svg className={`w-4 h-4 text-gray-400 transition-transform ${isMenuOpen ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
            </svg>
          </button>

          {isMenuOpen && (
            <div className="absolute right-0 mt-2 w-48 bg-white border border-gray-100 rounded-lg shadow-lg py-1 animate-in fade-in slide-in-from-top-2 duration-200">
              <div className="px-4 py-2 border-b border-gray-100 sm:hidden">
                <p className="text-sm font-medium text-gray-900">{userName}</p>
              </div>
              <Link to="/invites" onClick={() => setIsMenuOpen(false)} className="block w-full text-left px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">
                Pending Invites
              </Link>
              <button
                onClick={onLogout}
                disabled={isLoggingOut}
                className="w-full text-left px-4 py-2 text-sm text-red-600 hover:bg-red-50 font-medium transition-colors disabled:opacity-50"
              >
                Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </nav>
  );
};

export default Navbar;