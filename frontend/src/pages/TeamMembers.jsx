import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { teamApi } from "../lib/api";
import { normalizeArrayResponse } from "../lib/responseUtils";

const TeamMembers = () => {
  const { teamId } = useParams();
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(new Set());

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const { data } = await teamApi.membersV2(teamId);
      setItems(normalizeArrayResponse(data));
    } catch (err) {
      setError(err.response?.data?.error || "Failed to load members.");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    const timer = window.setTimeout(() => load(), 0);
    return () => window.clearTimeout(timer);
  }, [teamId]);

  const changeRole = async (member, role) => {
    setPending((value) => new Set(value).add(member.id));
    try {
      await teamApi.changeRole(teamId, member.id, role);
      await load();
      toast.success("Role updated.");
    } catch (err) {
      toast.error(err.response?.data?.error || "Failed to change role.");
    } finally {
      setPending((value) => {
        const next = new Set(value);
        next.delete(member.id);
        return next;
      });
    }
  };

  const removeMember = async (member) => {
    if (!window.confirm(`Remove ${member.name} from this team?`)) return;
    const unassign = window.confirm("Unassign this member's open tasks?");
    setPending((value) => new Set(value).add(member.id));
    try {
      await teamApi.removeMemberV2(teamId, member.id, unassign);
      await load();
      toast.success("Member removed.");
    } catch (err) {
      toast.error(err.response?.data?.error || "Failed to remove member.");
    } finally {
      setPending((value) => {
        const next = new Set(value);
        next.delete(member.id);
        return next;
      });
    }
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <main className="mx-auto max-w-5xl px-4 py-6">
        <h1 className="text-2xl font-bold text-slate-900">Team Members</h1>
        {loading ? <div className="mt-6 h-24 animate-pulse rounded-xl bg-slate-200" /> :
          error ? <div className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-red-700">{error}<button onClick={load} className="ml-3 underline">Retry</button></div> :
          <div className="mt-6 space-y-3">
            {items.map((member) => (
              <article key={member.id} className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 md:flex-row md:items-center md:justify-between">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-100 font-bold text-blue-700">{member.name.charAt(0).toUpperCase()}</span>
                  <div><p className="font-semibold text-slate-900">{member.name}</p>{member.email && <p className="text-xs text-slate-500">{member.email}</p>}<p className="text-xs text-slate-400">{member.openTaskCount} open tasks</p></div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {member.canChangeRole ? (
                    <select value={member.role} disabled={pending.has(member.id)} onChange={(e) => changeRole(member, e.target.value)} className="rounded-lg border px-3 py-2 text-sm">
                      <option value="MEMBER">MEMBER</option><option value="ADMIN">ADMIN</option>
                    </select>
                  ) : <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-bold">{member.role}</span>}
                  {member.canRemove && <button disabled={pending.has(member.id)} onClick={() => removeMember(member)} className="rounded-lg border border-red-200 px-3 py-2 text-sm text-red-600">Remove</button>}
                  {member.isSelf && <button onClick={async () => {
                    if (!window.confirm("Leave this team?")) return;
                    try {
                      await teamApi.leaveTeam(teamId, true);
                      navigate("/dashboard", { replace: true });
                      toast.success("You left the team.");
                    } catch (err) {
                      toast.error(err.response?.data?.error || "Failed to leave team.");
                    }
                  }} className="rounded-lg border px-3 py-2 text-sm">Leave Team</button>}
                </div>
              </article>
            ))}
          </div>}
      </main>
    </div>
  );
};

export default TeamMembers;
