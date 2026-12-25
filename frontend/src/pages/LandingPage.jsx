import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getAuthMe } from "../lib/authMe";

const LandingPage = () => {
  const [authenticated, setAuthenticated] = useState(false);

  useEffect(() => {
    getAuthMe()
      .then(() => setAuthenticated(true))
      .catch((error) => {
        if (error.response?.status === 401) setAuthenticated(false);
      });
  }, []);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur">
        <nav className="mx-auto flex max-w-7xl items-center justify-between px-5 py-4" aria-label="Main navigation">
          <Link to="/" className="flex items-center gap-2 font-bold text-slate-900">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 text-white" aria-hidden="true">
              <svg viewBox="0 0 24 24" className="h-5 w-5 fill-current"><path d="M4 5.5A2.5 2.5 0 016.5 3h11A2.5 2.5 0 0120 5.5v13a2.5 2.5 0 01-2.5 2.5h-11A2.5 2.5 0 014 18.5v-13zm4 2.5v2h8V8H8zm0 4v2h5v-2H8z"/></svg>
            </span>
            <span>Team Task Manager</span>
          </Link>
          <div className="hidden items-center gap-7 md:flex">
            <a href="#features" className="text-sm font-medium text-slate-600 hover:text-blue-600">Features</a>
            <a href="#how-it-works" className="text-sm font-medium text-slate-600 hover:text-blue-600">How It Works</a>
            <a href="#workflow" className="text-sm font-medium text-slate-600 hover:text-blue-600">Workflow</a>
          </div>
          <Link to={authenticated ? "/dashboard" : "/login"} className="rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700">
            {authenticated ? "Go to Dashboard" : "Sign In"}
          </Link>
        </nav>
      </header>

      <main>
        <section className="mx-auto max-w-7xl px-5 pb-16 pt-20 text-center md:pt-28">
          <div className="mx-auto inline-flex rounded-full border border-blue-200 bg-blue-50 px-4 py-1.5 text-sm font-semibold text-blue-700">
            One shared workspace for every team
          </div>
          <h1 className="mx-auto mt-6 max-w-4xl text-4xl font-bold tracking-tight text-slate-950 md:text-6xl">
            Plan, collaborate, and deliver
            <span className="block text-blue-600">with your whole team.</span>
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-base leading-7 text-slate-600 md:text-lg">
            Create team workspaces, invite members, assign clear roles, track task progress,
            and stay aligned with real-time updates.
          </p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <Link to={authenticated ? "/dashboard" : "/register"} className="rounded-lg bg-blue-600 px-6 py-3 font-semibold text-white shadow-sm hover:bg-blue-700">
              {authenticated ? "Open Dashboard" : "Get Started"} <span aria-hidden="true">→</span>
            </Link>
            <a href="#how-it-works" className="rounded-lg border border-slate-300 bg-white px-6 py-3 font-semibold text-slate-700 hover:border-blue-300 hover:text-blue-700">
              See How It Works
            </a>
          </div>

          <div className="relative mx-auto mt-14 max-w-5xl rounded-2xl border border-slate-200 bg-white p-3 shadow-xl shadow-slate-200/60">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-left md:p-6">
              <div className="flex items-center justify-between border-b border-slate-200 pb-4">
                <div>
                  <p className="text-sm text-slate-500">Active workspace</p>
                  <p className="font-bold text-slate-900">Product Team</p>
                </div>
                <div className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white">Add Task</div>
              </div>
              <div className="mt-4 grid gap-3 md:grid-cols-3">
                {[
                  ["To Do", "Prepare launch brief", "High"],
                  ["In Progress", "Review dashboard UI", "Medium"],
                  ["Done", "Invite design team", "Completed"],
                ].map(([status, title, label]) => (
                  <div key={title} className="rounded-xl border border-slate-200 bg-white p-4">
                    <p className="text-xs font-bold uppercase tracking-wide text-slate-400">{status}</p>
                    <p className="mt-3 font-semibold text-slate-800">{title}</p>
                    <p className="mt-4 inline-flex rounded-full bg-slate-100 px-2 py-1 text-xs text-slate-600">{label}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section id="features" className="mx-auto max-w-7xl px-5 py-20">
          <div className="text-center">
            <p className="text-sm font-bold uppercase tracking-widest text-blue-600">Features</p>
            <h2 className="mt-3 text-3xl font-bold text-slate-950">Everything your team needs to move together</h2>
          </div>
          <div className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
            {[
              ["Team Workspaces & Roles", "Create focused team workspaces and organize access by owner, admin, and member roles."],
              ["Instant Member Invitations", "Invite registered teammates and manage pending, accepted, rejected, and revoked invitations."],
              ["Task Assignment", "Create tasks, assign teammates, and update status as work progresses."],
              ["Live Updates", "Receive notifications and keep your workspace synchronized across open tabs."],
            ].map(([title, copy]) => (
              <article key={title} className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
                <h3 className="font-bold text-slate-900">{title}</h3>
                <p className="mt-3 text-sm leading-6 text-slate-600">{copy}</p>
              </article>
            ))}
          </div>
        </section>

        <section id="how-it-works" className="border-y border-slate-200 bg-white py-20">
          <div className="mx-auto max-w-7xl px-5">
            <div className="text-center">
              <p className="text-sm font-bold uppercase tracking-widest text-blue-600">How It Works</p>
              <h2 className="mt-3 text-3xl font-bold text-slate-950">From workspace to delivery in three steps</h2>
            </div>
            <div className="mt-10 grid gap-6 md:grid-cols-3">
              {[
                ["1", "Create your workspace", "Set up a team and choose who should help manage it."],
                ["2", "Invite teammates", "Send member or admin invitations and assign clear roles."],
                ["3", "Manage tasks together", "Assign work, update status, and track progress in one place."],
              ].map(([number, title, copy]) => (
                <article key={number} className="rounded-xl border border-slate-200 p-6">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-600 font-bold text-white">{number}</div>
                  <h3 className="mt-5 font-bold text-slate-900">{title}</h3>
                  <p className="mt-2 text-sm leading-6 text-slate-600">{copy}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="workflow" className="mx-auto max-w-7xl px-5 py-20">
          <div className="rounded-2xl bg-slate-900 px-6 py-10 text-center text-white md:px-12">
            <h2 className="text-3xl font-bold">Give your team a clearer way to work</h2>
            <p className="mx-auto mt-3 max-w-xl text-slate-300">Create a workspace and turn team discussions into clear, assigned action.</p>
            <Link to={authenticated ? "/dashboard" : "/register"} className="mt-7 inline-block rounded-lg bg-white px-6 py-3 font-semibold text-slate-900">
              {authenticated ? "Go to Dashboard" : "Create Your Account"}
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white px-5 py-8">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 text-sm text-slate-500 sm:flex-row">
          <span className="font-bold text-slate-800">Team Task Manager</span>
          <span>© {new Date().getFullYear()} Team Task Manager</span>
        </div>
      </footer>
    </div>
  );
};

export default LandingPage;
