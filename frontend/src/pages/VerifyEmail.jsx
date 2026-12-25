import { useEffect, useState } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import api from "../lib/axios";
import { clearAuthMeCache, getAuthMe } from "../lib/authMe";

const safeReturnTo = (value) => {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return "/dashboard";
  return value;
};

const VerifyEmail = () => {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get("token");
  const returnTo = safeReturnTo(params.get("returnTo"));
  const [state, setState] = useState("ready");
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [emailInput, setEmailInput] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!token) setState("missing");
  }, [token]);

  const verify = async () => {
    if (!token || submitting) return;
    setSubmitting(true);
    setState("loading");
    try {
      const { data } = await api.post("/auth/verify-email", { token });
      setEmail(data.email);
      setState("success");
      clearAuthMeCache();
      await getAuthMe({ force: true }).catch(() => null);
    } catch (error) {
      const data = error.response?.data;
      if (error.response?.status === 410) setState("expired");
      else if (error.response?.status === 409) setState("used");
      else setState("invalid");
      setMessage(data?.error || "This verification link is invalid.");
    } finally {
      setSubmitting(false);
    }
  };

  const resend = async () => {
    setSubmitting(true);
    try {
      await api.post("/auth/resend-verification", { email: emailInput });
      setState("resent");
    } catch (error) {
      setMessage(error.response?.data?.error || "Could not resend verification email.");
    } finally {
      setSubmitting(false);
    }
  };

  if (state === "loading") return <div className="min-h-screen flex items-center justify-center">Verifying email...</div>;

  if (state === "success") {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border rounded-xl p-6 text-center">
          <h1 className="text-xl font-bold text-green-700">Email verified</h1>
          {email && <p className="mt-2 text-slate-600">{email}</p>}
          <button onClick={() => navigate(returnTo)} className="mt-5 w-full bg-blue-600 text-white rounded-lg px-4 py-2.5">Continue</button>
        </div>
      </div>
    );
  }

  if (state === "missing" || state === "invalid" || state === "expired" || state === "used") {
    const title = state === "expired" ? "Verification link expired" : state === "used" ? "Link already used" : "Verification unavailable";
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border rounded-xl p-6 text-center">
          <h1 className="text-xl font-bold">{title}</h1>
          {message && <p className="mt-2 text-slate-600">{message}</p>}
          {(state === "expired" || state === "invalid") && (
            <div className="mt-4 space-y-3">
              <input type="email" value={emailInput} onChange={(e) => setEmailInput(e.target.value)} placeholder="Email address" className="w-full border rounded-lg px-3 py-2" />
              <button onClick={resend} disabled={submitting || !emailInput} className="w-full bg-blue-600 text-white rounded-lg px-4 py-2.5 disabled:opacity-50">Resend verification email</button>
            </div>
          )}
          {state === "used" && <Link to="/" className="block mt-4 text-blue-600 underline">Sign in</Link>}
        </div>
      </div>
    );
  }

  if (state === "resent") {
    return <div className="min-h-screen flex items-center justify-center p-6 text-center"><p>Check your inbox. If an account exists, a new verification email was sent.</p></div>;
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white border rounded-xl p-6 text-center">
        <h1 className="text-xl font-bold">Verify your email</h1>
        <p className="mt-2 text-slate-600">Confirm that you control this email address.</p>
        <button onClick={verify} disabled={submitting} className="mt-5 w-full bg-blue-600 text-white rounded-lg px-4 py-2.5 disabled:opacity-50">Verify my email</button>
      </div>
    </div>
  );
};

export default VerifyEmail;
