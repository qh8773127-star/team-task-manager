import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { shareLinkApi } from "../lib/api";
import { normalizeArrayResponse } from "../lib/responseUtils";

const ShareLinkModal = ({ teamId, isOpen, onClose }) => {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [label, setLabel] = useState("Client Weekly Status");
  const [expiresInDays, setExpiresInDays] = useState("30");
  const [showProgress, setShowProgress] = useState(true);
  const [showAssignee, setShowAssignee] = useState(false);
  const [createdUrl, setCreatedUrl] = useState("");
  const [revokingId, setRevokingId] = useState("");

  const load = async () => {
    if (!teamId) return;
    setLoading(true);
    try {
      const { data } = await shareLinkApi.list(teamId);
      setItems(normalizeArrayResponse(data));
    } catch (error) {
      toast.error(error.response?.data?.error || "Failed to load share links.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setTimeout(() => load(), 0);
    return () => window.clearTimeout(timer);
  }, [isOpen, teamId]);

  const create = async (event) => {
    event.preventDefault();
    setCreating(true);
    try {
      const { data } = await shareLinkApi.create(teamId, {
        label,
        expiresInDays: expiresInDays === "never" ? null : Number(expiresInDays),
        showSubtaskProgress: showProgress,
        showAssigneeNames: showAssignee,
      });
      setCreatedUrl(data.shareUrl);
      await load();
    } catch (error) {
      toast.error(error.response?.data?.error || "Failed to create share link.");
    } finally {
      setCreating(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(createdUrl);
      toast.success("Copied!");
    } catch {
      toast.error("Could not copy automatically.");
    }
  };

  const revoke = async (linkId) => {
    if (!window.confirm("Revoke this share link?")) return;
    setRevokingId(linkId);
    try {
      await shareLinkApi.revoke(teamId, linkId);
      await load();
      toast.success("Share link revoked.");
    } catch (error) {
      toast.error(error.response?.data?.error || "Failed to revoke share link.");
    } finally {
      setRevokingId("");
    }
  };

  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/40 p-4">
      <button className="absolute inset-0" aria-label="Close share settings" onClick={onClose} />
      <section className="relative max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-5 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900">Share with Client</h2>
          <button onClick={onClose} className="rounded border px-3 py-1.5 text-sm">Close</button>
        </div>
        {createdUrl ? (
          <div className="mt-5 rounded-xl border border-blue-200 bg-blue-50 p-4">
            <p className="font-semibold text-blue-900">Copy this link now</p>
            <p className="mt-1 text-xs text-blue-800">For security, we only store a hash and cannot display this exact URL again.</p>
            <input readOnly value={createdUrl} className="mt-3 w-full rounded-lg border bg-white px-3 py-2 text-sm" />
            <div className="mt-3 flex gap-2">
              <button onClick={copy} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white">Copy Link</button>
              <button onClick={() => setCreatedUrl("")} className="rounded-lg border px-4 py-2 text-sm">Done</button>
            </div>
          </div>
        ) : (
          <form onSubmit={create} className="mt-5 space-y-4">
            <div>
              <label className="text-sm font-semibold text-slate-700">Label</label>
              <input value={label} onChange={(e) => setLabel(e.target.value)} minLength={1} maxLength={80} required className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" />
              <p className="mt-1 text-xs text-slate-400">{label.length}/80</p>
            </div>
            <label className="block text-sm font-semibold text-slate-700">Expiry
              <select value={expiresInDays} onChange={(e) => setExpiresInDays(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm">
                <option value="7">7 days</option>
                <option value="30">30 days</option>
                <option value="90">90 days</option>
                <option value="never">Never</option>
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showProgress} onChange={(e) => setShowProgress(e.target.checked)} /> Show subtask progress</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showAssignee} onChange={(e) => setShowAssignee(e.target.checked)} /> Show assignee first names</label>
            <p className="text-xs text-slate-500">Emails and internal comments are always hidden.</p>
            <button disabled={creating} className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{creating ? "Creating..." : "Create Share Link"}</button>
          </form>
        )}
        <div className="mt-6">
          <h3 className="font-bold text-slate-900">Existing links</h3>
          {loading ? <p className="mt-3 text-sm text-slate-500">Loading...</p> : items.length === 0 ? <p className="mt-3 text-sm text-slate-500">No share links yet.</p> :
            <div className="mt-3 space-y-2">
              {items.map((link) => (
                <div key={link.id} className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 p-3">
                  <div>
                    <p className="font-semibold text-slate-800">{link.label}</p>
                    <p className="text-xs text-slate-500">{link.status} · {link.viewCount} views · {link.createdBy?.name || "Deleted User"}</p>
                    {link.expiresAt && <p className="text-xs text-slate-400">Expires {new Date(link.expiresAt).toLocaleString()}</p>}
                  </div>
                  {link.status === "ACTIVE" && <button disabled={revokingId === link.id} onClick={() => revoke(link.id)} className="text-sm font-semibold text-red-600 disabled:opacity-50">{revokingId === link.id ? "Revoking..." : "Revoke"}</button>}
                </div>
              ))}
            </div>}
        </div>
      </section>
    </div>
  );
};

export default ShareLinkModal;
