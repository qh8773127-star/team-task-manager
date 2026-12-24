import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import api from "../lib/axios";

const VerificationBanner = ({ user }) => {
  const [cooldown, setCooldown] = useState(0);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => setCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  if (user?.emailVerified) return null;

  const resend = async () => {
    setLoading(true);
    try {
      const { data } = await api.post("/auth/resend-verification");
      toast.success(data.message || "Verification email sent.");
      setCooldown(60);
    } catch (error) {
      const data = error.response?.data;
      toast.error(data?.error || "Failed to resend verification email.");
      if (data?.retryAfterSeconds) setCooldown(data.retryAfterSeconds);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-amber-50 border-b border-amber-200 px-4 py-3 text-sm text-amber-900">
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <span><strong>Verify your email.</strong> Pending team invitations remain blocked until verification.</span>
        <button
          type="button"
          onClick={resend}
          disabled={loading || cooldown > 0}
          className="font-semibold text-amber-900 underline disabled:no-underline disabled:opacity-60"
        >
          {cooldown > 0 ? `Resend in ${cooldown}s` : loading ? "Sending..." : "Resend verification email"}
        </button>
      </div>
    </div>
  );
};

export default VerificationBanner;
