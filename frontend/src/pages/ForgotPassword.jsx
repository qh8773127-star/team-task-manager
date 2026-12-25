import { useState } from "react";
import { Link } from "react-router-dom";
import api from "../lib/axios";

const ForgotPassword = () => {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event) => {
    event.preventEvent?.();
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      await api.post("/auth/forgot-password", { email });
      setSent(true);
    } catch (err) {
      setError(err.response?.data?.error || "Could not request password reset.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen flex items-center justify-center bg-slate-100 p-4">
      <form onSubmit={submit} className="w-full max-w-md bg-white border rounded-xl p-6">
        <h1 className="text-xl font-bold">Forgot password</h1>
        {sent ? <p className="mt-4 text-slate-600">If an account exists, a reset link has been sent.</p> :
          <>
            {error && <p role="alert" className="mt-3 text-red-600 text-sm">{error}</p>}
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="Email" className="mt-4 w-full border rounded-lg px-3 py-2" />
            <button disabled={loading} className="mt-4 w-full bg-blue-600 text-white rounded-lg px-4 py-2.5 disabled:opacity-50">{loading ? "Sending..." : "Send reset link"}</button>
          </>}
        <Link to="/login" className="block mt-5 text-center text-sm text-blue-600">Back to login</Link>
      </form>
    </main>
  );
};

export default ForgotPassword;
