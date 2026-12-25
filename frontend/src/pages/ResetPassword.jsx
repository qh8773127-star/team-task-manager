import { useState } from "react";
import { useSearchParams, Link } from "react-router-dom";
import api from "../lib/axios";

const ResetPassword = () => {
  const [params] = useSearchParams();
  const token = params.get("token");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      await api.post("/auth/reset-password", { token, newPassword: password });
      setDone(true);
    } catch (err) {
      setError(err.response?.data?.error || "Could not reset password.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen flex items-center justify-center bg-slate-100 p-4">
      <form onSubmit={submit} className="w-full max-w-md bg-white border rounded-xl p-6">
        <h1 className="text-xl font-bold">Reset password</h1>
        {!token ? <p className="mt-4 text-red-600">Missing reset token.</p> : done ? <p className="mt-4 text-green-700">Password reset successfully.</p> :
          <>
            {error && <p role="alert" className="mt-3 text-red-600 text-sm">{error}</p>}
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={10} maxLength={128} required placeholder="New password" className="mt-4 w-full border rounded-lg px-3 py-2" />
            <button disabled={loading} className="mt-4 w-full bg-blue-600 text-white rounded-lg px-4 py-2.5 disabled:opacity-50">{loading ? "Resetting..." : "Reset password"}</button>
          </>}
        <Link to="/login" className="block mt-5 text-center text-sm text-blue-600">Back to login</Link>
      </form>
    </main>
  );
};

export default ResetPassword;
